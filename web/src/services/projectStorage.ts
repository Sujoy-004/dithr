/**
 * Project Storage Service — Phase 04 Plan 01 (D-01, D-02).
 * IndexedDB project CRUD with atomic dual-store media reference tracking:
 * LocalProjectRecord.mediaIds <-> CachedMediaBlob.projectIds.
 * Never deletes media still referenced by another project or recovery session.
 */
import {
  getDb,
  isQuotaError,
  readRecoveryMediaIds,
  STORE_NAME,
  PROJECTS_STORE,
} from './sessionRecovery';
import type {
  CachedMediaBlob,
  LocalProjectRecord,
  WorkspaceProjectState_v1,
} from '../types/workspace';

export const ACTIVE_PROJECT_STORAGE_KEY = 'dithr_active_project_id_v1';

export interface ProjectListItem {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  revision: number;
  layerCount: number;
  mediaIds: string[];
}

export interface ProjectSaveResult {
  ok: boolean;
  quotaExceeded: boolean;
  error?: string;
  record?: LocalProjectRecord;
}

type MediaMapInput = Map<string, Blob> | Record<string, Blob>;

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `project-${Math.random().toString(36).slice(2, 11)}`;
}

function normalizeMediaMap(input?: MediaMapInput | null): Map<string, Blob> {
  if (!input) return new Map();
  if (input instanceof Map) return new Map(input);
  return new Map(Object.entries(input));
}

function extractMediaIds(state: WorkspaceProjectState_v1): string[] {
  const ids = new Set<string>();
  for (const layer of state?.layers ?? []) {
    if (typeof layer?.mediaId === 'string' && layer.mediaId.length > 0) ids.add(layer.mediaId);
  }
  return Array.from(ids);
}

function cloneState(state: WorkspaceProjectState_v1): WorkspaceProjectState_v1 {
  try {
    return structuredClone(state);
  } catch {
    return JSON.parse(JSON.stringify(state)) as WorkspaceProjectState_v1;
  }
}

function toListItem(record: LocalProjectRecord): ProjectListItem {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    revision: record.revision,
    layerCount: record.state?.layers?.length ?? 0,
    mediaIds: [...(record.mediaIds ?? extractMediaIds(record.state))],
  };
}

export function getLastActiveProjectId(): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY);
    }
  } catch { /* storage unavailable */ }
  return null;
}

export function setLastActiveProjectId(id: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (id) localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, id);
    else localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY);
  } catch { /* storage unavailable */ }
}

async function getAllProjects(db: any): Promise<LocalProjectRecord[]> {
  const tx = db.transaction(PROJECTS_STORE, 'readonly');
  const records = (await tx.objectStore(PROJECTS_STORE).getAll()) as LocalProjectRecord[];
  if (tx.done) await tx.done.catch?.(() => undefined);
  return Array.isArray(records) ? records : [];
}

export async function listProjects(): Promise<ProjectListItem[]> {
  const db = await getDb();
  if (!db) return [];
  try {
    const records = await getAllProjects(db);
    return records
      .filter((r) => r && typeof r.id === 'string')
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .map(toListItem);
  } catch (err) {
    if (isQuotaError(err)) throw err;
    return [];
  }
}

export async function getProject(id: string): Promise<LocalProjectRecord | null> {
  const db = await getDb();
  if (!db || !id) return null;
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const record = (await tx.objectStore(PROJECTS_STORE).get(id)) as LocalProjectRecord | undefined;
    if (tx.done) await tx.done.catch?.(() => undefined);
    return record ?? null;
  } catch {
    return null;
  }
}

/**
 * Shared atomic write path for create/save. Single ['projects','media_blobs']
 * readwrite transaction; skips redundant media_blobs.put when the blob
 * already claims this projectId; commits eagerly via tx.commit?.().
 */
/** Write a project record plus its media blobs inside an existing tx. */
async function writeProjectRecord(
  tx: any,
  record: LocalProjectRecord,
  mediaMap: Map<string, Blob>
): Promise<void> {
  const projectsStore = tx.objectStore(PROJECTS_STORE);
  const mediaStore = tx.objectStore(STORE_NAME);
  const now = Date.now();
  await projectsStore.put(record);

  // Write provided blobs, merging projectIds.
  for (const [mediaId, blob] of mediaMap.entries()) {
    if (!mediaId || !blob) continue;
    const existing = (await mediaStore.get(mediaId)) as CachedMediaBlob | undefined;
    const projectIds = Array.from(new Set([...(existing?.projectIds ?? []), record.id]));
    const mediaRecord: CachedMediaBlob = {
      id: mediaId,
      blob,
      name: (existing?.name && existing.name !== mediaId ? existing.name : (blob as any).name || mediaId),
      type: blob.type || existing?.type || 'application/octet-stream',
      updatedAt: now,
      projectIds,
    };
    await mediaStore.put(mediaRecord);
  }

  // Referenced ids not in mediaMap: only put when not already claiming this project.
  for (const mediaId of record.mediaIds) {
    if (mediaMap.has(mediaId)) continue;
    const existing = (await mediaStore.get(mediaId)) as CachedMediaBlob | undefined;
    if (existing && !existing.projectIds?.includes(record.id)) {
      await mediaStore.put({
        ...existing,
        projectIds: Array.from(new Set([...(existing.projectIds ?? []), record.id])),
      });
    }
  }
}

function toSaveFailure(err: any): ProjectSaveResult {
  if (isQuotaError(err)) {
    return { ok: false, quotaExceeded: true, error: err?.message || 'QuotaExceededError' };
  }
  return { ok: false, quotaExceeded: false, error: err?.message || 'Failed to save project' };
}

async function putProjectWithMedia(
  record: LocalProjectRecord,
  mediaMap: Map<string, Blob>
): Promise<ProjectSaveResult> {
  const db = await getDb();
  if (!db) return { ok: false, quotaExceeded: false, error: 'IndexedDB is unavailable' };
  try {
    const tx = db.transaction([PROJECTS_STORE, STORE_NAME], 'readwrite');
    await writeProjectRecord(tx, record, mediaMap);
    (tx as unknown as { commit?: () => void }).commit?.();
    await tx.done;
    return { ok: true, quotaExceeded: false, record };
  } catch (err: any) {
    return toSaveFailure(err);
  }
}

function buildRecord(
  id: string,
  name: string,
  base: Partial<Pick<LocalProjectRecord, 'createdAt' | 'revision'>>,
  state: WorkspaceProjectState_v1
): LocalProjectRecord {
  const now = Date.now();
  const revision = base.revision ?? 1;
  const mediaIds = extractMediaIds(state);
  const cleanState = cloneState(state);
  cleanState.name = name;
  cleanState.projectId = id;
  cleanState.projectRevision = revision;
  return {
    id,
    name,
    createdAt: base.createdAt ?? now,
    updatedAt: now,
    revision,
    mediaIds,
    state: cleanState,
  };
}

export async function createProject(
  name: string,
  state: WorkspaceProjectState_v1,
  mediaMap?: MediaMapInput | null
): Promise<ProjectSaveResult> {
  const resolvedName = name?.trim() ? name.trim() : 'Untitled Project';
  const record = buildRecord(newId(), resolvedName, {}, state);
  return putProjectWithMedia(record, normalizeMediaMap(mediaMap));
}

export async function saveProject(
  id: string,
  name: string,
  state: WorkspaceProjectState_v1,
  mediaMap?: MediaMapInput | null
): Promise<ProjectSaveResult> {
  const resolvedName = name?.trim() ? name.trim() : 'Untitled Project';
  const db = await getDb();
  if (!db) return { ok: false, quotaExceeded: false, error: 'IndexedDB is unavailable' };
  try {
    // Review M-1: read the existing revision inside the same readwrite tx
    // that writes, so concurrent saves/renames cannot compute identically
    // stale revision+1 values outside the transaction.
    const tx = db.transaction([PROJECTS_STORE, STORE_NAME], 'readwrite');
    const existing = (await tx.objectStore(PROJECTS_STORE).get(id)) as
      | LocalProjectRecord
      | undefined;
    const record = buildRecord(
      id,
      resolvedName,
      { createdAt: existing?.createdAt, revision: (existing?.revision ?? 0) + 1 },
      state
    );
    await writeProjectRecord(tx, record, normalizeMediaMap(mediaMap));
    (tx as unknown as { commit?: () => void }).commit?.();
    await tx.done;
    return { ok: true, quotaExceeded: false, record };
  } catch (err: any) {
    return toSaveFailure(err);
  }
}

export async function renameProject(
  id: string,
  nextName: string
): Promise<LocalProjectRecord | null> {
  const trimmed = nextName?.trim();
  if (!trimmed) return null;
  const db = await getDb();
  if (!db) return null;
  try {
    // Review M-1: derive revision from the record read inside this tx.
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const projectsStore = tx.objectStore(PROJECTS_STORE);
    const existing = (await projectsStore.get(id)) as LocalProjectRecord | undefined;
    if (!existing) {
      (tx as unknown as { commit?: () => void }).commit?.();
      await tx.done;
      return null;
    }
    const now = Date.now();
    const state = cloneState(existing.state);
    state.name = trimmed;
    state.projectId = id;
    state.projectRevision = (existing.revision ?? 0) + 1;
    const updated: LocalProjectRecord = {
      ...existing,
      name: trimmed,
      updatedAt: now,
      revision: (existing.revision ?? 0) + 1,
      state,
    };
    await projectsStore.put(updated);
    (tx as unknown as { commit?: () => void }).commit?.();
    await tx.done;
    return updated;
  } catch (err) {
    if (isQuotaError(err)) throw err;
    return null;
  }
}

export async function duplicateProject(
  id: string,
  newName?: string
): Promise<LocalProjectRecord | null> {
  const source = await getProject(id);
  if (!source) return null;
  const name = newName?.trim() ? newName.trim() : `${source.name} Copy`;
  const copy = buildRecord(newId(), name, { revision: 1 }, source.state);
  // buildRecord resets createdAt/updatedAt to now via defaults.
  const result = await putProjectWithMedia(copy, new Map());
  return result.ok ? (result.record ?? null) : null;
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  if (!db || !id) return;
  try {
    const tx = db.transaction([PROJECTS_STORE, STORE_NAME], 'readwrite');
    const projectsStore = tx.objectStore(PROJECTS_STORE);
    const mediaStore = tx.objectStore(STORE_NAME);
    const target = (await projectsStore.get(id)) as LocalProjectRecord | undefined;
    if (!target) {
      (tx as unknown as { commit?: () => void }).commit?.();
      await tx.done;
      return;
    }
    await projectsStore.delete(id);

    // Protected = mediaIds of remaining projects + active recovery snapshot.
    const protectedIds = readRecoveryMediaIds();
    const remaining = (await projectsStore.getAll()) as LocalProjectRecord[];
    for (const p of remaining ?? []) {
      for (const mid of p.mediaIds ?? []) protectedIds.add(mid);
      for (const layer of p.state?.layers ?? []) {
        if (layer?.mediaId) protectedIds.add(layer.mediaId);
      }
    }

    const ownedIds = new Set<string>([
      ...(target.mediaIds ?? []),
      ...extractMediaIds(target.state),
    ]);
    const allMedia = (await mediaStore.getAll()) as CachedMediaBlob[];
    for (const record of allMedia ?? []) {
      // Only sweep blobs this project actually owned (review L-3): never
      // sweep unrelated ownerless blobs, and strip the deleted id from
      // blobs kept alive by remaining projects.
      const belonged = ownedIds.has(record.id) || (record.projectIds ?? []).includes(id);
      if (!belonged) continue;
      const stillClaimedByOther = (record.projectIds ?? []).some(
        (pid) => pid !== id && (remaining ?? []).some((p) => p.id === pid)
      );
      if (protectedIds.has(record.id) || stillClaimedByOther) {
        if ((record.projectIds ?? []).includes(id)) {
          await mediaStore.put({
            ...record,
            projectIds: (record.projectIds ?? []).filter((pid) => pid !== id),
          });
        }
        continue;
      }
      await mediaStore.delete(record.id);
    }
    (tx as unknown as { commit?: () => void }).commit?.();
    await tx.done;
  } catch (err: any) {
    console.warn('[ProjectStorage] Failed to delete project:', err?.message);
  }
}

export async function loadProjectMedia(
  project: LocalProjectRecord
): Promise<{ mediaMap: Map<string, Blob>; missingMediaIds: string[] }> {
  const mediaMap = new Map<string, Blob>();
  const missingMediaIds: string[] = [];
  if (!project) return { mediaMap, missingMediaIds };
  const ids = Array.from(
    new Set([
      ...extractMediaIds(project.state),
      ...(project.mediaIds ?? []),
    ])
  );
  if (ids.length === 0) return { mediaMap, missingMediaIds };
  const db = await getDb();
  if (!db) {
    missingMediaIds.push(...ids);
    return { mediaMap, missingMediaIds };
  }
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    for (const mediaId of ids) {
      const record = (await store.get(mediaId)) as CachedMediaBlob | undefined;
      const blob = record?.blob as unknown;
      const isValidBlob =
        blob instanceof Blob ||
        (Boolean(blob) && typeof blob === 'object' && typeof (blob as Blob).size === 'number');
      if (isValidBlob) mediaMap.set(mediaId, blob as Blob);
      else missingMediaIds.push(mediaId);
    }
    if (tx.done) await tx.done.catch?.(() => undefined);
  } catch {
    for (const mediaId of ids) {
      if (!mediaMap.has(mediaId) && !missingMediaIds.includes(mediaId)) missingMediaIds.push(mediaId);
    }
  }
  return { mediaMap, missingMediaIds };
}
