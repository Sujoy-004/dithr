/** Autosave Coordinator Tests — 04-02 Task 1: dirty-media separation, 10Hz suppression, monotonic writeSeq, hydration guard. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useStudioStore } from '../store/useStudioStore';
import {
  clearMediaRegistry,
  registerMediaBlob,
  isMediaDirty,
  clearDirtyMediaIds,
} from '../store/mediaRegistry';
import { DEFAULT_TONE, DEFAULT_ASCII, DEFAULT_PROCESSING, DEFAULT_POST_PROCESSING } from '../store/defaults';
import {
  resetDbForTesting,
  SESSION_STORAGE_KEY,
  hasRecoverableSession,
  reconcileRecoveryWithProject,
} from '../services/sessionRecovery';
import { createProject, ACTIVE_PROJECT_STORAGE_KEY } from '../services/projectStorage';
import {
  AUTOSAVE_DEBOUNCE_MS,
  extractAutosaveSignature,
  performAutosaveNow,
  resetAutosaveForTesting,
  startAutosaveCoordinator,
} from '../services/autosaveCoordinator';
import type { WorkspaceLayer, WorkspaceProjectState_v1 } from '../types/workspace';

function makeLayer(mediaId: string | null = 'm1'): WorkspaceLayer {
  return {
    id: 'l1',
    name: 'Layer',
    mediaId,
    mediaType: mediaId ? 'image' : null,
    mediaName: mediaId ? 'art.png' : null,
    transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
    opacity: 1,
    blendMode: 'normal',
    visible: true,
    locked: false,
    stack: [],
  } as WorkspaceLayer;
}

function makeState(layer: WorkspaceLayer): WorkspaceProjectState_v1 {
  return {
    version: 1,
    timestamp: Date.now(),
    name: 'State',
    layers: [layer],
    activeLayerId: layer.id,
    tone: DEFAULT_TONE,
    processing: DEFAULT_PROCESSING,
    postProcessing: DEFAULT_POST_PROCESSING,
    ascii: DEFAULT_ASCII,
    timeline: { currentTimeMs: 0, durationMs: 5000, fps: 60, isLooping: true, tracks: [] },
    viewSettings: { zoom: 1, pan: { x: 0, y: 0 }, splitCompareActive: false, splitPosition: 0.5, theme: 'default', themeMode: 'dark' },
  } as WorkspaceProjectState_v1;
}

function createMockV2Db() {
  const media = new Map<string, any>();
  const projects = new Map<string, any>();
  const mkStore = (map: Map<string, any>) => ({
    put: vi.fn(async (r: any) => { map.set(r.id, r); return r.id; }),
    get: vi.fn(async (id: string) => map.get(id)),
    delete: vi.fn(async (id: string) => { map.delete(id); }),
    clear: vi.fn(async () => { map.clear(); }),
    getAll: vi.fn(async () => Array.from(map.values())),
    createIndex: vi.fn(),
  });
  const mediaStore = mkStore(media);
  const projectsStore = mkStore(projects);
  const existing = new Set(['media_blobs', 'projects']);
  const db: any = {
    transaction: vi.fn((_names: any) => ({
      objectStore: (name: string) => (name === 'projects' ? projectsStore : mediaStore),
      done: Promise.resolve(), commit: vi.fn(),
    })),
    get: vi.fn(async (store: string, id: string) => (store === 'projects' ? projects.get(id) : media.get(id))),
    objectStoreNames: { contains: vi.fn((n: string) => existing.has(n)) },
    _media: media, _projects: projects, _mediaStore: mediaStore, _projectsStore: projectsStore,
  };
  return db;
}

let mockDb: ReturnType<typeof createMockV2Db>;
let stopCoordinator: (() => void) | null = null;

function resetStore(content: boolean) {
  clearMediaRegistry();
  resetAutosaveForTesting();
  useStudioStore.setState({
    currentProjectId: null,
    currentProjectName: 'Untitled Project',
    currentProjectRevision: 0,
    projects: [],
    projectSaveStatus: 'idle',
    isProjectLibraryOpen: false,
    isHydratingProject: false,
    layers: content ? [makeLayer(content ? 'm1' : null)] : [],
    activeLayerId: content ? 'l1' : null,
    activeStack: [],
    tracks: [],
    undoStack: [],
    redoStack: [],
    mediaType: null,
    mediaUrl: null,
    mediaName: null,
    dimensions: null,
    errorBanner: null,
    zoom: 1,
    pan: { x: 0, y: 0 },
  } as any);
}

function mediaPutCount(mediaId: string): number {
  return mockDb._mediaStore.put.mock.calls.filter((c: any[]) => c[0]?.id === mediaId).length;
}

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  localStorage.clear();
  mockDb = createMockV2Db();
  resetDbForTesting(mockDb);
  resetStore(true);
  stopCoordinator = null;
});

afterEach(() => {
  stopCoordinator?.();
  stopCoordinator = null;
  resetAutosaveForTesting();
  vi.useRealTimers();
});

describe('04-02 Task 1 autosaveCoordinator', () => {
  it('exports AUTOSAVE_DEBOUNCE_MS=1000 and signature ignores playback ticks and blob: URLs', () => {
    expect(AUTOSAVE_DEBOUNCE_MS).toBe(1000);
    const s1: any = { ...useStudioStore.getState() };
    const s2: any = {
      ...s1,
      playbackTime: 42,
      timeline: { ...s1.timeline, currentTimeMs: 9999 },
      layers: s1.layers.map((l: any) => ({ ...l, mediaSource: { type: 'image', url: 'blob:http://x/abc', mediaId: 'm1' } })),
    };
    expect(extractAutosaveSignature(s2)).toBe(extractAutosaveSignature(s1));
    const s3: any = { ...s1, zoom: 2 };
    expect(extractAutosaveSignature(s3)).not.toBe(extractAutosaveSignature(s1));
  });

  it('10Hz playbackTime/currentTimeMs ticks do not schedule or reset the debounce; a real edit then saves', async () => {
    stopCoordinator = startAutosaveCoordinator();
    const st = useStudioStore.getState();
    st.setPlaybackTime(0.1);
    st.setTimeline({ currentTimeMs: 100 });
    await vi.advanceTimersByTimeAsync(500);
    st.setPlaybackTime(0.2);
    st.setTimeline({ currentTimeMs: 200 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(mockDb._projects.size).toBe(0);

    useStudioStore.setState({ zoom: 1.5 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 50);
    expect(mockDb._projects.size).toBe(1);
  });

  it('dirty blob is written once; subsequent slider edits update only the project record', async () => {
    const blob = new Blob(['img'], { type: 'image/png' });
    registerMediaBlob('m1', blob, undefined, { dirty: true });
    expect(isMediaDirty('m1')).toBe(true);
    stopCoordinator = startAutosaveCoordinator();

    useStudioStore.setState({ zoom: 1.5 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 50);
    expect(mockDb._projects.size).toBe(1);
    const putsAfterFirst = mediaPutCount('m1');
    expect(putsAfterFirst).toBeGreaterThanOrEqual(1);
    expect(isMediaDirty('m1')).toBe(false);

    useStudioStore.setState({ zoom: 2 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 50);
    const record = [...mockDb._projects.values()][0];
    expect(record.revision).toBe(2);
    expect(mediaPutCount('m1')).toBe(putsAfterFirst);
  });

  it('monotonic writeSeq: a slow stale write cannot overwrite the newer revision', async () => {
    const blob = new Blob(['img'], { type: 'image/png' });
    const created = await createProject('Mine', makeState(makeLayer('m1')), new Map([['m1', blob]]));
    const id = created.record!.id;
    registerMediaBlob('m1', blob, undefined, { dirty: true });
    useStudioStore.setState({
      currentProjectId: id,
      currentProjectName: 'Mine',
      currentProjectRevision: created.record!.revision,
    } as any);

    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    mockDb._projectsStore.put.mockImplementationOnce(async (rec: any) => {
      await gate;
      mockDb._projects.set(rec.id, rec);
      return rec.id;
    });

    const p1 = performAutosaveNow();
    const p2 = performAutosaveNow();
    release();
    await Promise.all([p1, p2]);

    expect(mockDb._projects.size).toBe(1);
    const record = mockDb._projects.get(id);
    // Review H-1: seq1 is superseded before it runs and aborts at execution
    // time (no write at all); seq2 writes revision 2 and marks synced.
    expect(record.revision).toBe(2);
    expect(useStudioStore.getState().currentProjectRevision).toBe(2);
    expect(useStudioStore.getState().currentProjectId).toBe(id);
    expect(isMediaDirty('m1')).toBe(false);
  });

  it('empty workspace: zoom/pan edits never call saveSession or create a project', async () => {
    resetStore(false);
    stopCoordinator = startAutosaveCoordinator();
    useStudioStore.setState({ zoom: 2, pan: { x: 5, y: 5 } });
    await vi.advanceTimersByTimeAsync(3000);
    expect(hasRecoverableSession()).toBe(false);
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(mockDb._projects.size).toBe(0);
  });

  it('auto-materialization syncs sessionStorage + active-project key with committed identity', async () => {
    stopCoordinator = startAutosaveCoordinator();
    useStudioStore.setState({ zoom: 1.5 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 50);

    expect(mockDb._projects.size).toBe(1);
    const record = [...mockDb._projects.values()][0];
    expect(useStudioStore.getState().currentProjectId).toBe(record.id);
    expect(localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(record.id);
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!);
    expect(parsed.projectId).toBe(record.id);
    expect(parsed.projectRevision).toBe(record.revision);
    expect(parsed.timestamp).toBe(record.updatedAt);
  });

  it('deleting the active project clears pending debounce and never re-materializes Untitled Project', async () => {
    const blob = new Blob(['img'], { type: 'image/png' });
    const created = await createProject('Mine', makeState(makeLayer('m1')), new Map([['m1', blob]]));
    const id = created.record!.id;
    registerMediaBlob('m1', blob, undefined, { dirty: true });
    useStudioStore.setState({
      currentProjectId: id,
      currentProjectName: 'Mine',
      currentProjectRevision: created.record!.revision,
      layers: [makeLayer('m1')],
    } as any);
    clearDirtyMediaIds(['__none__']);
    stopCoordinator = startAutosaveCoordinator();

    useStudioStore.setState({ zoom: 1.5 }); // schedules a debounced save
    await useStudioStore.getState().deleteProjectById(id);
    expect(useStudioStore.getState().currentProjectId).toBeNull();

    await vi.advanceTimersByTimeAsync(5000);
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockDb._projects.size).toBe(0);
  });

  it('opening an unmodified project with media does not autosave or bump revision/updatedAt', async () => {
    // Non-image blob type: restoreSessionMedia then skips Image dimension
    // decoding, whose promise never settles for blob: URLs under jsdom.
    const blob = new Blob(['img'], { type: 'application/octet-stream' });
    const created = await createProject('Mine', makeState(makeLayer('m1')), new Map([['m1', blob]]));
    const id = created.record!.id;
    const before = { revision: created.record!.revision, updatedAt: created.record!.updatedAt };

    resetStore(false);
    stopCoordinator = startAutosaveCoordinator();
    // readImageDimensions inside restoreSessionMedia needs real timers to settle.
    vi.useRealTimers();
    await useStudioStore.getState().openProject(id);
    vi.useFakeTimers();
    expect(useStudioStore.getState().isHydratingProject).toBe(false);
    expect(useStudioStore.getState().currentProjectId).toBe(id);

    await vi.advanceTimersByTimeAsync(3000);
    const after = mockDb._projects.get(id);
    expect(after.revision).toBe(before.revision);
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  it('reconcileRecoveryWithProject: discard_stale only when saved project is at least as new (same id)', () => {
    const saved: any = { id: 'p1', revision: 2, updatedAt: 2000, state: {} };
    expect(reconcileRecoveryWithProject(null, saved)).toBe('none');
    expect(reconcileRecoveryWithProject({ projectId: 'p1', projectRevision: 1, timestamp: 1000 } as any, saved)).toBe('discard_stale');
    expect(reconcileRecoveryWithProject({ projectId: 'p1', projectRevision: 2, timestamp: 2000 } as any, saved)).toBe('discard_stale');
    expect(reconcileRecoveryWithProject({ projectId: 'p1', projectRevision: 5, timestamp: 1000 } as any, saved)).toBe('prompt');
    expect(reconcileRecoveryWithProject({ projectId: 'p1', projectRevision: 1, timestamp: 3000 } as any, saved)).toBe('prompt');
    expect(reconcileRecoveryWithProject({ projectId: 'other', projectRevision: 1, timestamp: 1000 } as any, saved)).toBe('prompt');
    expect(reconcileRecoveryWithProject({ projectId: null, timestamp: 1000 } as any, saved)).toBe('prompt');
    expect(reconcileRecoveryWithProject({ projectId: 'p1', timestamp: 1000 } as any, null)).toBe('prompt');
  });

  it('quota failure surfaces error banner while preserving stack and timeline', async () => {
    const blob = new Blob(['img'], { type: 'image/png' });
    registerMediaBlob('m1', blob, undefined, { dirty: true });
    const sentinelStack = [{ instanceId: 'keep-me' }] as any;
    useStudioStore.setState({ activeStack: sentinelStack } as any);
    const durationBefore = useStudioStore.getState().timeline.durationMs;

    const err: any = new Error('QuotaExceededError'); err.name = 'QuotaExceededError';
    mockDb._mediaStore.put.mockRejectedValueOnce(err);
    mockDb._mediaStore.put.mockRejectedValueOnce(err);

    await performAutosaveNow();

    const s = useStudioStore.getState();
    expect(s.projectSaveStatus).toBe('error');
    expect(s.errorBanner?.title).toBe('Browser storage quota exceeded');
    expect(s.activeStack).toEqual(sentinelStack);
    expect(s.timeline.durationMs).toBe(durationBefore);
  });

  it('visibilitychange to hidden flushes the pending debounced save', async () => {
    stopCoordinator = startAutosaveCoordinator();
    useStudioStore.setState({ zoom: 1.75 });
    const orig = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(50);
      for (let i = 0; i < 5; i++) await Promise.resolve();
      expect(mockDb._projects.size).toBe(1);
    } finally {
      Object.defineProperty(document, 'visibilityState', orig ?? { value: 'visible', configurable: true });
    }
  });
});
