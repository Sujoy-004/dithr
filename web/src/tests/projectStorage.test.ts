/** Project Storage Tests — 04-01 Task 1: DB v2 migration, CRUD, ref-tracking, store atomicity. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useStudioStore } from '../store/useStudioStore';
import { clearMediaRegistry, registerMediaBlob } from '../store/mediaRegistry';
import { DEFAULT_TONE, DEFAULT_ASCII, DEFAULT_PROCESSING, DEFAULT_POST_PROCESSING } from '../store/defaults';
import { resetDbForTesting, upgradeDithrDb, DB_VERSION, PROJECTS_STORE, SESSION_STORAGE_KEY } from '../services/sessionRecovery';
import { createProject, saveProject, listProjects, getProject, loadProjectMedia, getLastActiveProjectId, ACTIVE_PROJECT_STORAGE_KEY, duplicateProject, deleteProject } from '../services/projectStorage';
import type { WorkspaceProjectState_v1 } from '../types/workspace';

function makeState(layerId: string, mediaId: string | null = null): WorkspaceProjectState_v1 {
  return {
    version: 1, timestamp: Date.now(), name: 'State', layers: [{
      id: layerId, name: 'Layer', mediaId, mediaType: mediaId ? 'image' : null, mediaName: mediaId ? 'art.png' : null,
      transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 }, opacity: 1, blendMode: 'normal', visible: true, locked: false, stack: [],
    }], activeLayerId: layerId, tone: DEFAULT_TONE, processing: DEFAULT_PROCESSING, postProcessing: DEFAULT_POST_PROCESSING, ascii: DEFAULT_ASCII,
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

function resetStore() {
  clearMediaRegistry();
  useStudioStore.setState({
    currentProjectId: null, currentProjectName: 'Untitled Project', currentProjectRevision: 0,
    projects: [], projectSaveStatus: 'idle', isProjectLibraryOpen: false,
    layers: [], activeLayerId: null, activeStack: [], undoStack: [], redoStack: [],
    mediaType: null, mediaUrl: null, mediaName: null, dimensions: null, errorBanner: null,
  } as any);
}

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  mockDb = createMockV2Db();
  resetDbForTesting(mockDb);
  resetStore();
});

describe('04-01 Task 1 projectStorage', () => {
  it('exports DB_VERSION=2 and PROJECTS_STORE, upgrade v1->v2 creates projects + index', () => {
    expect(DB_VERSION).toBe(2);
    expect(PROJECTS_STORE).toBe('projects');
    const created: string[] = []; const indexes: string[] = [];
    const db: any = {
      objectStoreNames: { contains: (n: string) => n === 'media_blobs' },
      createObjectStore: vi.fn((name: string) => { created.push(name); return { createIndex: (i: string) => indexes.push(i) }; }),
    };
    upgradeDithrDb(db, 1);
    expect(created).toEqual(['projects']);
    expect(indexes).toEqual(['by-updatedAt']);
  });

  it('createProject -> listProjects sorted desc -> loadProjectMedia round-trips blob', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const r1 = await createProject('First', makeState('l1', 'm1'), new Map([['m1', blob]]));
    expect(r1.ok).toBe(true);
    const r2 = await createProject('Second', makeState('l2'), new Map());
    mockDb._projects.get(r1.record!.id).updatedAt = 1000;
    mockDb._projects.get(r2.record!.id).updatedAt = 2000;
    const list = await listProjects();
    expect(list.map((p) => p.name)).toEqual(['Second', 'First']);
    expect(list[1].layerCount).toBe(1);
    const loaded = await loadProjectMedia((await getProject(r1.record!.id))!);
    expect(loaded.mediaMap.get('m1')).toBe(blob);
    expect(loaded.missingMediaIds).toEqual([]);
    expect(mockDb._media.get('m1').projectIds).toEqual([r1.record!.id]);
  });

  it('re-saving same id is idempotent: 1 record, revision increments, projectIds deduped, skip redundant media put', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const created = await createProject('Mine', makeState('l1', 'm1'), new Map([['m1', blob]]));
    const id = created.record!.id;
    const again = await saveProject(id, 'Mine', makeState('l1', 'm1'), new Map([['m1', blob]]));
    expect(again.record!.revision).toBe(2);
    expect(mockDb._projects.size).toBe(1);
    expect(mockDb._media.get('m1').projectIds).toEqual([id]);
    mockDb._mediaStore.put.mockClear();
    const third = await saveProject(id, 'Mine', makeState('l1', 'm1'), new Map());
    expect(third.ok).toBe(true);
    expect(third.record!.revision).toBe(3);
    expect(mockDb._mediaStore.put).not.toHaveBeenCalled();
  });

  it('QuotaExceededError returns quotaExceeded result without throwing', async () => {
    const err: any = new Error('QuotaExceededError'); err.name = 'QuotaExceededError';
    mockDb._mediaStore.put.mockRejectedValueOnce(err);
    const res = await createProject('Q', makeState('l1', 'm1'), new Map([['m1', new Blob(['x'])]]));
    expect(res.ok).toBe(false);
    expect(res.quotaExceeded).toBe(true);
  });

  it('createNewProject from unsaved workspace preserves stack, layers and media', async () => {
    const blob = new Blob(['img'], { type: 'image/png' });
    registerMediaBlob('m1', blob);
    const state = makeState('layer-1', 'm1');
    useStudioStore.setState({ layers: state.layers, activeLayerId: 'layer-1', activeStack: [], mediaType: 'image', mediaUrl: 'blob:live', mediaName: 'art.png', dimensions: { width: 10, height: 10 } } as any);
    await useStudioStore.getState().createNewProject('Kept');
    const s = useStudioStore.getState();
    expect(s.currentProjectId).not.toBeNull();
    expect(s.currentProjectName).toBe('Kept');
    expect(s.layers[0].id).toBe('layer-1');
    expect(s.mediaUrl).toBe('blob:live');
    expect(mockDb._media.get('m1').blob).toBe(blob);
    expect(s.projects).toHaveLength(1);
    expect(getLastActiveProjectId()).toBe(s.currentProjectId);
  });

  it('openProject applies identity + layers atomically in a single notification', async () => {
    const a = await createProject('Alpha', makeState('layer-a'), new Map());
    const b = await createProject('Beta', makeState('layer-b'), new Map());
    await useStudioStore.getState().openProject(a.record!.id);
    const seen: any[] = [];
    const unsub = useStudioStore.subscribe((s: any) => seen.push({ id: s.currentProjectId, layer: s.layers?.[0]?.id, name: s.currentProjectName, rev: s.currentProjectRevision, status: s.projectSaveStatus }));
    await useStudioStore.getState().openProject(b.record!.id);
    unsub();
    const firstNew = seen.find((x) => x.id === b.record!.id);
    expect(firstNew).toBeDefined();
    expect(firstNew.layer).toBe('layer-b');
    expect(firstNew.name).toBe('Beta');
    expect(firstNew.status).toBe('saved');
    expect(seen.some((x) => x.id === b.record!.id && x.layer === 'layer-a')).toBe(false);
    expect(useStudioStore.getState().undoStack).toEqual([]);
  });

  it('createNewProject blank clears stale media and undo history', async () => {
    const a = await createProject('Alpha', makeState('layer-a'), new Map());
    await useStudioStore.getState().openProject(a.record!.id);
    useStudioStore.setState({ mediaType: 'image', mediaUrl: 'blob:stale', mediaName: 'x.png', dimensions: { width: 1, height: 1 }, undoStack: [makeState('layer-a')] } as any);
    await useStudioStore.getState().createNewProject('Fresh', { blank: true });
    const s = useStudioStore.getState();
    expect(s.currentProjectName).toBe('Fresh');
    expect(s.mediaUrl).toBeNull();
    expect(s.mediaType).toBeNull();
    expect(s.undoStack).toEqual([]);
    expect(s.layers).toEqual([]);
  });

  it('renameProjectById syncs active identity, leaves inactive rename untouched', async () => {
    const a = await createProject('Alpha', makeState('layer-a'), new Map());
    const b = await createProject('Beta', makeState('layer-b'), new Map());
    await useStudioStore.getState().openProject(a.record!.id);
    await useStudioStore.getState().renameProjectById(b.record!.id, 'Beta2');
    expect(useStudioStore.getState().currentProjectName).toBe('Alpha');
    const revBefore = useStudioStore.getState().currentProjectRevision;
    await useStudioStore.getState().renameProjectById(a.record!.id, 'Alpha2');
    const s = useStudioStore.getState();
    expect(s.currentProjectName).toBe('Alpha2');
    expect(s.currentProjectRevision).toBe(revBefore + 1);
  });

  it('deleteProjectById clears matching recovery snapshot and resets active identity; leaves other snapshot intact', async () => {
    const a = await createProject('Alpha', makeState('layer-a'), new Map());
    const b = await createProject('Beta', makeState('layer-b'), new Map());
    await useStudioStore.getState().openProject(a.record!.id);
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ version: 1, timestamp: 1, layers: [], projectId: b.record!.id }));
    await useStudioStore.getState().deleteProjectById(a.record!.id);
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
    await useStudioStore.getState().openProject(b.record!.id);
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ version: 1, timestamp: 1, layers: [], projectId: b.record!.id }));
    await useStudioStore.getState().deleteProjectById(b.record!.id);
    const s = useStudioStore.getState();
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(s.currentProjectId).toBeNull();
    expect(s.currentProjectName).toBe('Untitled Project');
    expect(s.currentProjectRevision).toBe(0);
    expect(s.projectSaveStatus).toBe('idle');
    expect(getLastActiveProjectId()).toBeNull();
    expect(localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBeNull();
  });
  it('duplicate A->B then deleting A keeps shared blob for B; deleting B removes it (04-01 Task 2)', async () => {
    const blob = new Blob(['shared'], { type: 'image/png' });
    const a = await createProject('Alpha', makeState('layer-a', 'm1'), new Map([['m1', blob]]));
    const b = await duplicateProject(a.record!.id);
    expect(b).not.toBeNull();
    expect(b!.id).not.toBe(a.record!.id);
    expect(b!.name).toBe('Alpha Copy');
    expect(b!.revision).toBe(1);
    expect(b!.createdAt).toBe(b!.updatedAt);
    expect(new Set(mockDb._media.get('m1').projectIds)).toEqual(new Set([a.record!.id, b!.id]));
    await deleteProject(a.record!.id);
    expect(mockDb._projects.has(a.record!.id)).toBe(false);
    expect(mockDb._media.get('m1')?.blob).toBe(blob);
    await deleteProject(b!.id);
    expect(mockDb._media.has('m1')).toBe(false);
  });

  it('deleting a project whose blob is in active recovery snapshot preserves the blob (D-02/D-03)', async () => {
    const blob = new Blob(['shared'], { type: 'image/png' });
    const a = await createProject('Alpha', makeState('layer-a', 'm1'), new Map([['m1', blob]]));
    sessionStorage.setItem('dithr_active_session_v1', JSON.stringify({ version: 1, timestamp: 1, layers: [{ mediaId: 'm1' }], projectId: a.record!.id }));
    await deleteProject(a.record!.id);
    expect(mockDb._projects.has(a.record!.id)).toBe(false);
    expect(mockDb._media.get('m1')?.blob).toBe(blob);
  });
});