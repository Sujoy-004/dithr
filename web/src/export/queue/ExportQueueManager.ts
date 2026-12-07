/**
 * ExportQueueManager — Non-blocking unified export queue with client parallelism (<= 2)
 * and strict backend FFmpeg single-job serialization (= 1) per D-17, D-18, D-19, T-03-11.
 */

import { exportApi } from '../../services/exportApi';
import type {
  EnqueueExportJobConfig,
  ExportExecutionContext,
  ExportJob,
  ExportJobState,
  ExportTarget,
  ExportWorkerHandle,
  QueueExportFormat,
} from './types';

export const MAX_CONCURRENT_CLIENT_JOBS = 2;
export const MAX_CONCURRENT_SERVER_JOBS = 1;

export interface ExportQueueManagerOptions {
  maxClientJobs?: number;
  maxServerJobs?: number;
  cancelServerExport?: (jobId: string, jobToken: string) => Promise<void>;
  revokeUrl?: (url: string) => void;
}

interface ActiveJobRuntime {
  abortController: AbortController;
  workers: Set<ExportWorkerHandle>;
  cancelHandlers: Set<() => void | Promise<void>>;
  pausedFromState?: 'rendering' | 'transcoding';
  pausePromise?: Promise<void>;
  resumeResolver?: () => void;
}

function generateJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `export-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function inferExportTarget(format: QueueExportFormat): ExportTarget {
  return format === 'mp4' ? 'server' : 'client';
}

function defaultRevokeUrl(url: string): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore in non-browser environments
    }
  }
}

export class ExportQueueManager {
  private readonly maxClientJobs: number;
  private readonly maxServerJobs: number;
  private readonly cancelServerExport: (jobId: string, jobToken: string) => Promise<void>;
  private readonly revokeUrl: (url: string) => void;

  private jobs: ExportJob[] = [];
  private configs = new Map<string, EnqueueExportJobConfig>();
  private runtimes = new Map<string, ActiveJobRuntime>();
  private activeClientIds = new Set<string>();
  private activeServerIds = new Set<string>();
  private listeners = new Set<(jobs: ExportJob[]) => void>();

  constructor(options: ExportQueueManagerOptions = {}) {
    this.maxClientJobs = Math.max(1, options.maxClientJobs ?? MAX_CONCURRENT_CLIENT_JOBS);
    this.maxServerJobs = Math.max(1, options.maxServerJobs ?? MAX_CONCURRENT_SERVER_JOBS);
    this.cancelServerExport =
      options.cancelServerExport ??
      ((jobId, jobToken) => exportApi.cancelExport(jobId, jobToken));
    this.revokeUrl = options.revokeUrl ?? defaultRevokeUrl;
  }

  getJobs(): ExportJob[] {
    return this.jobs.map((job) => ({
      ...job,
      resolution: { ...job.resolution },
    }));
  }

  getActiveCounts(): { client: number; server: number } {
    return {
      client: this.activeClientIds.size,
      server: this.activeServerIds.size,
    };
  }

  subscribe(listener: (jobs: ExportJob[]) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  enqueue(config: EnqueueExportJobConfig): ExportJob {
    const target = config.target ?? inferExportTarget(config.format);
    const job: ExportJob = {
      id: config.id ?? generateJobId(),
      name: config.name,
      format: config.format,
      target,
      resolution: { ...config.resolution },
      state: 'pending',
      progress: 0,
      stageLabel: 'Queued',
      createdAt: Date.now(),
    };

    this.jobs.push(job);
    this.configs.set(job.id, config);
    this.notify();
    this.schedule();

    return { ...job, resolution: { ...job.resolution } };
  }

  pauseJob(id: string): void {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    if (
      job.state === 'completed' ||
      job.state === 'failed' ||
      job.state === 'canceled' ||
      job.state === 'paused'
    ) {
      return;
    }

    if (job.state === 'pending') {
      job.state = 'paused';
      job.stageLabel = 'Paused';
      this.notify();
      return;
    }

    if (job.state === 'rendering' || job.state === 'transcoding') {
      const runtime = this.runtimes.get(id);
      if (runtime) {
        runtime.pausedFromState = job.state;
        if (!runtime.pausePromise) {
          runtime.pausePromise = new Promise<void>((resolve) => {
            runtime.resumeResolver = resolve;
          });
        }
      }
      job.state = 'paused';
      job.stageLabel = 'Paused';
      this.notify();
    }
  }

  resumeJob(id: string): void {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || job.state !== 'paused') return;

    const runtime = this.runtimes.get(id);
    if (runtime) {
      job.state =
        runtime.pausedFromState ??
        (job.target === 'server' ? 'transcoding' : 'rendering');
      job.stageLabel =
        job.target === 'server' ? 'Resuming server job' : 'Resuming';
      const resolve = runtime.resumeResolver;
      runtime.pausePromise = undefined;
      runtime.resumeResolver = undefined;
      runtime.pausedFromState = undefined;
      resolve?.();
      this.notify();
      return;
    }

    job.state = 'pending';
    job.stageLabel = 'Queued';
    this.notify();
    this.schedule();
  }

  async cancelJob(id: string): Promise<void> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    if (job.state === 'completed' || job.state === 'failed' || job.state === 'canceled') {
      return;
    }

    job.state = 'canceled';
    job.stageLabel = 'Canceled';
    this.revokeJobUrl(job);

    const runtime = this.runtimes.get(id);
    if (runtime) {
      const resolve = runtime.resumeResolver;
      runtime.pausePromise = undefined;
      runtime.resumeResolver = undefined;
      runtime.pausedFromState = undefined;
      resolve?.();

      runtime.abortController.abort();

      for (const worker of runtime.workers) {
        try {
          worker.terminate();
        } catch {
          // ignore worker termination errors
        }
      }
      runtime.workers.clear();

      for (const handler of runtime.cancelHandlers) {
        try {
          await handler();
        } catch {
          // ignore cancel handler errors
        }
      }
      runtime.cancelHandlers.clear();
    }

    if (job.target === 'server' && job.serverJobId) {
      try {
        await this.cancelServerExport(job.serverJobId, job.serverJobToken ?? '');
      } catch {
        // best-effort backend cancellation
      }
    }

    this.activeClientIds.delete(id);
    this.activeServerIds.delete(id);
    this.runtimes.delete(id);
    this.configs.delete(id);

    this.notify();
    this.schedule();
  }

  removeJob(id: string): void {
    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx === -1) return;

    const job = this.jobs[idx];
    if (
      job.state === 'pending' ||
      job.state === 'paused' ||
      job.state === 'rendering' ||
      job.state === 'transcoding'
    ) {
      void this.cancelJob(id);
    }

    this.revokeJobUrl(job);
    this.jobs.splice(idx, 1);
    this.configs.delete(id);
    this.notify();
  }

  clearCompletedJobs(): void {
    const remaining: ExportJob[] = [];
    let removed = false;

    for (const job of this.jobs) {
      if (job.state === 'completed' || job.state === 'failed' || job.state === 'canceled') {
        this.revokeJobUrl(job);
        this.configs.delete(job.id);
        removed = true;
      } else {
        remaining.push(job);
      }
    }

    if (removed) {
      this.jobs = remaining;
      this.notify();
    }
  }

  dispose(): void {
    for (const job of [...this.jobs]) {
      if (
        job.state === 'pending' ||
        job.state === 'paused' ||
        job.state === 'rendering' ||
        job.state === 'transcoding'
      ) {
        void this.cancelJob(job.id);
      } else {
        this.revokeJobUrl(job);
      }
    }
    this.jobs = [];
    this.configs.clear();
    this.runtimes.clear();
    this.activeClientIds.clear();
    this.activeServerIds.clear();
    this.notify();
  }

  private schedule(): void {
    for (const job of this.jobs) {
      if (job.state !== 'pending') continue;

      if (job.target === 'client') {
        if (this.activeClientIds.size >= this.maxClientJobs) continue;
        this.startJob(job);
      } else {
        // Strict single-worker serialization for server FFmpeg jobs (T-03-11, D-17)
        if (this.activeServerIds.size >= this.maxServerJobs) continue;
        this.startJob(job);
      }
    }
  }

  private startJob(job: ExportJob): void {
    const config = this.configs.get(job.id);
    if (job.target === 'client') {
      this.activeClientIds.add(job.id);
      job.state = 'rendering';
      job.stageLabel = 'Rendering';
    } else {
      this.activeServerIds.add(job.id);
      job.state = 'transcoding';
      job.stageLabel = 'Initializing server job';
    }

    const abortController = new AbortController();
    const runtime: ActiveJobRuntime = {
      abortController,
      workers: new Set(),
      cancelHandlers: new Set(),
    };
    this.runtimes.set(job.id, runtime);
    this.notify();

    if (!config?.execute) {
      // No executor provided (e.g. placeholder/test job without execute fn)
      return;
    }

    const ctx: ExportExecutionContext = {
      job,
      signal: abortController.signal,
      updateProgress: (progress: number, stageLabel: string, state?: ExportJobState) => {
        if (
          job.state === 'canceled' ||
          job.state === 'paused' ||
          abortController.signal.aborted
        ) {
          return;
        }
        job.progress = Math.max(0, Math.min(100, Math.round(progress)));
        job.stageLabel = stageLabel;
        if (state && state !== 'canceled') {
          job.state = state;
        }
        this.notify();
      },
      registerCancelHandler: (handler) => {
        if (abortController.signal.aborted) {
          void handler();
          return;
        }
        runtime.cancelHandlers.add(handler);
      },
      registerWorker: (worker) => {
        if (abortController.signal.aborted) {
          worker.terminate();
          return;
        }
        runtime.workers.add(worker);
      },
      registerServerSession: (serverJobId: string, serverJobToken?: string) => {
        job.serverJobId = serverJobId;
        job.serverJobToken = serverJobToken;
        this.notify();
      },
      waitIfPaused: async () => {
        if (abortController.signal.aborted) return;
        if (runtime.pausePromise) {
          await runtime.pausePromise;
        }
      },
    };

    void this.runExecutor(job, config, ctx, runtime);
  }

  private async runExecutor(
    job: ExportJob,
    config: EnqueueExportJobConfig,
    ctx: ExportExecutionContext,
    runtime: ActiveJobRuntime
  ): Promise<void> {
    try {
      const result = await config.execute!(ctx);
      if (job.state === 'canceled' || runtime.abortController.signal.aborted) {
        if (result.isObjectUrl && result.downloadUrl) {
          this.revokeUrl(result.downloadUrl);
        }
        return;
      }

      job.state = 'completed';
      job.progress = 100;
      job.stageLabel = 'Completed';
      job.downloadUrl = result.downloadUrl;
      job.isObjectUrl = Boolean(result.isObjectUrl);
    } catch (err) {
      if (job.state === 'canceled' || runtime.abortController.signal.aborted) {
        return;
      }
      job.state = 'failed';
      job.stageLabel = 'Failed';
      job.error = err instanceof Error ? err.message : String(err);
    } finally {
      for (const worker of runtime.workers) {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
      }
      runtime.workers.clear();
      runtime.cancelHandlers.clear();
      this.runtimes.delete(job.id);
      this.configs.delete(job.id);
      this.activeClientIds.delete(job.id);
      this.activeServerIds.delete(job.id);
      this.notify();
      this.schedule();
    }
  }

  private revokeJobUrl(job: ExportJob): void {
    if (job.isObjectUrl && job.downloadUrl) {
      this.revokeUrl(job.downloadUrl);
      job.downloadUrl = undefined;
      job.isObjectUrl = false;
    }
  }

  private notify(): void {
    const snapshot = this.getJobs();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const exportQueueManager = new ExportQueueManager();
