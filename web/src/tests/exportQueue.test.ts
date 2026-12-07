import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import {
  ExportQueueManager,
  exportQueueManager,
  MAX_CONCURRENT_CLIENT_JOBS,
  MAX_CONCURRENT_SERVER_JOBS,
} from '../export/queue/ExportQueueManager';
import { useStudioStore } from '../store/useStudioStore';
import ExportQueueDrawer from '../components/panels/ExportQueueDrawer';

function createDeferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ExportQueueManager (D-17, D-18, D-19, T-03-11, WORK-07)', () => {
  it('enforces client concurrency <= 2 and runs queued 3rd client job after slot frees', async () => {
    const queue = new ExportQueueManager();
    const d1 = createDeferred<{ downloadUrl: string }>();
    const d2 = createDeferred<{ downloadUrl: string }>();
    const d3 = createDeferred<{ downloadUrl: string }>();

    const j1 = queue.enqueue({
      name: 'frame-1.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: () => d1.promise,
    });
    const j2 = queue.enqueue({
      name: 'frame-2.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: () => d2.promise,
    });
    const j3 = queue.enqueue({
      name: 'frame-3.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: () => d3.promise,
    });

    expect(MAX_CONCURRENT_CLIENT_JOBS).toBe(2);
    expect(queue.getActiveCounts()).toEqual({ client: 2, server: 0 });

    let jobs = queue.getJobs();
    expect(jobs.find((j) => j.id === j1.id)?.state).toBe('rendering');
    expect(jobs.find((j) => j.id === j2.id)?.state).toBe('rendering');
    expect(jobs.find((j) => j.id === j3.id)?.state).toBe('pending');

    d1.resolve({ downloadUrl: 'blob:frame-1' });
    await vi.waitFor(() => {
      const current = queue.getJobs();
      expect(current.find((j) => j.id === j1.id)?.state).toBe('completed');
      expect(current.find((j) => j.id === j3.id)?.state).toBe('rendering');
    });

    d2.resolve({ downloadUrl: 'blob:frame-2' });
    d3.resolve({ downloadUrl: 'blob:frame-3' });

    await vi.waitFor(() => {
      expect(queue.getActiveCounts()).toEqual({ client: 0, server: 0 });
      expect(queue.getJobs().every((j) => j.state === 'completed')).toBe(true);
    });
  });

  it('strictly serializes server MP4 jobs to 1 active job in FIFO order (T-03-11)', async () => {
    const queue = new ExportQueueManager();
    const order: string[] = [];
    const s1 = createDeferred<{ downloadUrl: string }>();
    const s2 = createDeferred<{ downloadUrl: string }>();

    const j1 = queue.enqueue({
      name: 'clip-1.mp4',
      format: 'mp4',
      resolution: { width: 1920, height: 1080 },
      execute: async () => {
        order.push('start-1');
        const res = await s1.promise;
        order.push('end-1');
        return res;
      },
    });

    const j2 = queue.enqueue({
      name: 'clip-2.mp4',
      format: 'mp4',
      resolution: { width: 1920, height: 1080 },
      execute: async () => {
        order.push('start-2');
        const res = await s2.promise;
        order.push('end-2');
        return res;
      },
    });

    expect(MAX_CONCURRENT_SERVER_JOBS).toBe(1);
    expect(queue.getActiveCounts()).toEqual({ client: 0, server: 1 });
    expect(order).toEqual(['start-1']);
    expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('pending');

    s1.resolve({ downloadUrl: 'https://api.example/download/1' });
    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === j1.id)?.state).toBe('completed');
      expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('transcoding');
    });
    expect(order).toEqual(['start-1', 'end-1', 'start-2']);

    s2.resolve({ downloadUrl: 'https://api.example/download/2' });
    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('completed');
    });
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
  });

  it('terminates client worker and aborts signal on immediate cancellation (D-18)', async () => {
    const queue = new ExportQueueManager();
    const terminateSpy = vi.fn();
    const cancelHandlerSpy = vi.fn();
    let aborted = false;
    const d1 = createDeferred<{ downloadUrl: string }>();

    const job = queue.enqueue({
      name: 'anim.gif',
      format: 'gif',
      resolution: { width: 1280, height: 720 },
      execute: async (ctx) => {
        ctx.registerWorker({ terminate: terminateSpy });
        ctx.registerCancelHandler(cancelHandlerSpy);
        ctx.signal.addEventListener('abort', () => {
          aborted = true;
        });
        ctx.updateProgress(42, 'Encoding GIF frame 25/60');
        return d1.promise;
      },
    });

    await vi.waitFor(() => {
      expect(queue.getJobs()[0]?.progress).toBe(42);
    });

    await queue.cancelJob(job.id);

    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(cancelHandlerSpy).toHaveBeenCalledTimes(1);
    expect(aborted).toBe(true);
    expect(queue.getJobs()[0]?.state).toBe('canceled');
    expect(queue.getActiveCounts()).toEqual({ client: 0, server: 0 });
  });

  it('cancels active server job via backend API and advances next queued server job', async () => {
    const cancelServerExport = vi.fn().mockResolvedValue(undefined);
    const queue = new ExportQueueManager({ cancelServerExport });
    const s1 = createDeferred<{ downloadUrl: string }>();
    const s2 = createDeferred<{ downloadUrl: string }>();

    const j1 = queue.enqueue({
      name: 'server-1.mp4',
      format: 'mp4',
      resolution: { width: 1920, height: 1080 },
      execute: async (ctx) => {
        ctx.registerServerSession('srv-job-1', 'tok-1');
        return s1.promise;
      },
    });

    const j2 = queue.enqueue({
      name: 'server-2.mp4',
      format: 'mp4',
      resolution: { width: 1920, height: 1080 },
      execute: () => s2.promise,
    });

    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === j1.id)?.serverJobId).toBe('srv-job-1');
    });

    await queue.cancelJob(j1.id);

    expect(cancelServerExport).toHaveBeenCalledWith('srv-job-1', 'tok-1');
    expect(queue.getJobs().find((j) => j.id === j1.id)?.state).toBe('canceled');
    expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('transcoding');

    s2.resolve({ downloadUrl: 'https://api.example/download/2' });
    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('completed');
    });
  });

  it('captures failure errors and revokes object URLs on cleanup (D-19)', async () => {
    const revokeUrl = vi.fn();
    const queue = new ExportQueueManager({ revokeUrl });

    const failJob = queue.enqueue({
      name: 'bad.png',
      format: 'png',
      resolution: { width: 3840, height: 2160 },
      execute: async () => {
        throw new Error('VRAM exhausted');
      },
    });

    const okJob = queue.enqueue({
      name: 'good.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: async () => ({
        downloadUrl: 'blob:http://localhost/good-123',
        isObjectUrl: true,
      }),
    });

    await vi.waitFor(() => {
      const jobs = queue.getJobs();
      expect(jobs.find((j) => j.id === failJob.id)?.state).toBe('failed');
      expect(jobs.find((j) => j.id === failJob.id)?.error).toBe('VRAM exhausted');
      expect(jobs.find((j) => j.id === okJob.id)?.state).toBe('completed');
    });

    queue.clearCompletedJobs();
    expect(revokeUrl).toHaveBeenCalledWith('blob:http://localhost/good-123');
    expect(queue.getJobs()).toHaveLength(0);
  });

  it('pauses a pending job so schedule() skips it until resumeJob() restores execution', async () => {
    const queue = new ExportQueueManager({ maxClientJobs: 1 });
    const d1 = createDeferred<{ downloadUrl: string }>();
    const d2 = createDeferred<{ downloadUrl: string }>();
    let j2Started = false;

    const j1 = queue.enqueue({
      name: 'first.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: () => d1.promise,
    });
    const j2 = queue.enqueue({
      name: 'second.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: () => {
        j2Started = true;
        return d2.promise;
      },
    });

    expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('pending');
    queue.pauseJob(j2.id);
    expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('paused');
    expect(queue.getJobs().find((j) => j.id === j2.id)?.stageLabel).toBe('Paused');

    d1.resolve({ downloadUrl: 'blob:first' });
    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === j1.id)?.state).toBe('completed');
    });

    expect(j2Started).toBe(false);
    expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('paused');
    expect(queue.getActiveCounts()).toEqual({ client: 0, server: 0 });

    queue.resumeJob(j2.id);
    expect(j2Started).toBe(true);
    d2.resolve({ downloadUrl: 'blob:second' });
    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === j2.id)?.state).toBe('completed');
    });
  });

  it('pauses an active rendering job at ctx.waitIfPaused() until resumeJob() unblocks it', async () => {
    const queue = new ExportQueueManager();
    const step1 = createDeferred<void>();
    let pastPauseGate = false;

    const job = queue.enqueue({
      name: 'coop.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: async (ctx) => {
        ctx.updateProgress(25, 'Preparing');
        await step1.promise;
        await ctx.waitIfPaused();
        pastPauseGate = true;
        return { downloadUrl: 'blob:coop' };
      },
    });

    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === job.id)?.progress).toBe(25);
    });

    queue.pauseJob(job.id);
    expect(queue.getJobs().find((j) => j.id === job.id)?.state).toBe('paused');

    step1.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(pastPauseGate).toBe(false);
    expect(queue.getJobs().find((j) => j.id === job.id)?.state).toBe('paused');

    queue.resumeJob(job.id);
    await vi.waitFor(() => {
      expect(queue.getJobs().find((j) => j.id === job.id)?.state).toBe('completed');
    });
    expect(pastPauseGate).toBe(true);
  });

  it('cancelJob on a paused active job unblocks waitIfPaused() and transitions to canceled', async () => {
    const queue = new ExportQueueManager();
    const step1 = createDeferred<void>();
    let unblocked = false;

    const job = queue.enqueue({
      name: 'cancel-paused.png',
      format: 'png',
      resolution: { width: 1920, height: 1080 },
      execute: async (ctx) => {
        await step1.promise;
        await ctx.waitIfPaused();
        unblocked = true;
        return { downloadUrl: 'blob:never' };
      },
    });

    queue.pauseJob(job.id);
    step1.resolve();
    await Promise.resolve();
    expect(unblocked).toBe(false);

    await queue.cancelJob(job.id);
    await vi.waitFor(() => {
      expect(unblocked).toBe(true);
    });
    expect(queue.getJobs().find((j) => j.id === job.id)?.state).toBe('canceled');
    expect(queue.getActiveCounts()).toEqual({ client: 0, server: 0 });
  });
});

describe('Export Queue Store & ExportQueueDrawer UI (Task 3)', () => {
  beforeEach(() => {
    act(() => {
      exportQueueManager.dispose();
      useStudioStore.setState({
        queueJobs: [],
        isQueueDrawerOpen: false,
      });
    });
  });

  it('synchronizes enqueueJob, cancelJob, removeJob, and clearCompletedJobs with useStudioStore', async () => {
    const deferred = createDeferred<{ downloadUrl: string }>();

    let jobId = '';
    act(() => {
      const job = useStudioStore.getState().enqueueJob({
        name: 'render-4k.png',
        format: 'png',
        resolution: { width: 3840, height: 2160 },
        execute: () => deferred.promise,
      });
      jobId = job.id;
    });

    expect(useStudioStore.getState().queueJobs).toHaveLength(1);
    expect(useStudioStore.getState().queueJobs[0]?.state).toBe('rendering');

    deferred.resolve({ downloadUrl: 'blob:render-4k' });

    await vi.waitFor(() => {
      expect(useStudioStore.getState().queueJobs[0]?.state).toBe('completed');
    });

    act(() => {
      useStudioStore.getState().clearCompletedJobs();
    });

    expect(useStudioStore.getState().queueJobs).toHaveLength(0);
    expect(jobId).not.toBe('');
  });

  it('renders ExportQueueDrawer with worker badges, progress, cancel, download, and clear completed controls', async () => {
    const pending = createDeferred<{ downloadUrl: string }>();

    act(() => {
      useStudioStore.getState().setQueueDrawerOpen(true);
      useStudioStore.getState().enqueueJob({
        name: 'still-1080p.png',
        format: 'png',
        resolution: { width: 1920, height: 1080 },
        execute: async () => ({ downloadUrl: 'blob:still-1080p', isObjectUrl: false }),
      });
      useStudioStore.getState().enqueueJob({
        name: 'movie.mp4',
        format: 'mp4',
        resolution: { width: 1920, height: 1080 },
        execute: () => pending.promise,
      });
    });

    render(React.createElement(ExportQueueDrawer));

    await vi.waitFor(() => {
      expect(screen.getByText('Export Queue (1/2)')).toBeTruthy();
    });

    expect(screen.getByText('still-1080p.png')).toBeTruthy();
    expect(screen.getByText('movie.mp4')).toBeTruthy();
    expect(screen.getByText('Client Worker')).toBeTruthy();
    expect(screen.getByText('Server Worker · Serialized')).toBeTruthy();
    expect(screen.getByLabelText('Download still-1080p.png')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Cancel movie.mp4'));
    await vi.waitFor(() => {
      const mp4Job = useStudioStore.getState().queueJobs.find((j) => j.name === 'movie.mp4');
      expect(mp4Job?.state).toBe('canceled');
    });

    fireEvent.click(screen.getByText('Clear Completed'));
    expect(useStudioStore.getState().queueJobs).toHaveLength(0);
  });

  it('renders Pause and Resume buttons and Paused badge for queue jobs (WORK-07)', async () => {
    const deferred = createDeferred<{ downloadUrl: string }>();

    act(() => {
      useStudioStore.getState().setQueueDrawerOpen(true);
      useStudioStore.getState().enqueueJob({
        name: 'pausable.png',
        format: 'png',
        resolution: { width: 1920, height: 1080 },
        execute: () => deferred.promise,
      });
    });

    render(React.createElement(ExportQueueDrawer));

    const pauseBtn = screen.getByLabelText('Pause pausable.png');
    expect(pauseBtn).toBeTruthy();

    fireEvent.click(pauseBtn);

    await vi.waitFor(() => {
      expect(screen.getByLabelText('Resume pausable.png')).toBeTruthy();
      expect(screen.getAllByText('Paused').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByLabelText('Pause pausable.png')).toBeNull();

    fireEvent.click(screen.getByLabelText('Resume pausable.png'));

    await vi.waitFor(() => {
      expect(screen.getByLabelText('Pause pausable.png')).toBeTruthy();
    });
    expect(screen.queryByLabelText('Resume pausable.png')).toBeNull();

    deferred.resolve({ downloadUrl: 'blob:pausable' });
    await vi.waitFor(() => {
      expect(useStudioStore.getState().queueJobs[0]?.state).toBe('completed');
    });
  });
});
