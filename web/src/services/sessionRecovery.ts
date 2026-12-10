/**
 * Session Crash Recovery Service — Phase 03 Plan 01 (D-03, D-04, T-03-01, WORK-02).
 * Provides dual-tier persistence:
 * 1. Synchronous lightweight JSON state (WorkspaceProjectState_v1) in sessionStorage.
 * 2. Asynchronous raw media Blobs in IndexedDB (idb) keyed by immutable UUID.
 * Includes an automated startup janitor that evicts blobs older than 24 hours.
 */

import { openDB, type IDBPDatabase } from 'idb';
import type {
  CachedMediaBlob,
  DithrDbSchema,
  LocalProjectRecord,
  RecoveredSession,
  WorkspaceProjectState_v1,
} from '../types/workspace';

export const SESSION_STORAGE_KEY = 'dithr_active_session_v1';
export const DB_NAME = 'dithr_cache_db';
export const DB_VERSION = 2;
export const STORE_NAME = 'media_blobs';
export const PROJECTS_STORE = 'projects';
export const MAX_BLOB_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

let cachedDb: IDBPDatabase<any> | null = null;
let dbPromise: Promise<IDBPDatabase<any> | null> | null = null;

/**
 * Sequential v1 -> v2 upgrade (D-01): create `media_blobs` if missing, then
 * `projects` with `by-updatedAt` index. Exported for unit testing the migration.
 */
export function upgradeDithrDb(db: any, oldVersion: number): void {
  if (oldVersion < 1 || !db.objectStoreNames.contains(STORE_NAME)) {
    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
  }
  if (oldVersion < 2 || !db.objectStoreNames.contains(PROJECTS_STORE)) {
    const projectStore = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
    projectStore.createIndex('by-updatedAt', 'updatedAt');
  }
}

/**
 * Acquire or initialize the IndexedDB connection via idb.
 */
export async function getDb(): Promise<IDBPDatabase<any> | null> {
  if (cachedDb) {
    return cachedDb;
  }
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<DithrDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        upgradeDithrDb(db, oldVersion);
      },
      blocking() {
        try { cachedDb?.close(); } catch { /* ignore */ }
        cachedDb = null;
        dbPromise = null;
      },
      blocked() {
        // Review L-2: another tab holds an older connection open; this
        // openDB call stays pending until it closes. Surface it instead of
        // silently stalling every persistence caller behind the queue.
        console.warn('[SessionRecovery] IndexedDB open blocked by another tab; persistence is paused until it closes.');
      },
    })
      .then((db) => {
        cachedDb = db;
        return db;
      })
      .catch((err) => {
        console.warn('[SessionRecovery] Failed to open IndexedDB:', err);
        dbPromise = null; // allow a later call to retry (review L-2)
        return null;
      });
  }
  return dbPromise;
}

/**
 * Test utility: reset database handle for hermetic test suites.
 */
export function resetDbForTesting(db: any = null): void {
  cachedDb = db;
  dbPromise = db ? Promise.resolve(db) : null;
}

/**
 * Checks if a valid, uncorrupted recovery session exists in sessionStorage (D-04).
 */
export function hasRecoverableSession(): boolean {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return false;
  }
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    // Tamper mitigation T-03-01: validate schema version and basic shape
    return Boolean(
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.layers) &&
      typeof parsed.timestamp === 'number'
    );
  } catch {
    return false;
  }
}

export interface SaveSessionResult {
  ok: boolean;
  sessionStorageOk: boolean;
  indexedDbOk: boolean;
  quotaExceeded: boolean;
  error?: string;
}

export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    (typeof e.message === 'string' && e.message.toLowerCase().includes('quota'))
  );
}

/**
 * Media ids referenced by the active sessionStorage recovery snapshot (if any).
 * Safe on missing/corrupt snapshots: returns an empty set.
 */
export function readRecoveryMediaIds(): Set<string> {
  const ids = new Set<string>();
  if (typeof sessionStorage === 'undefined') return ids;
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return ids;
    const parsed = JSON.parse(raw);
    const layers = Array.isArray(parsed?.layers) ? parsed.layers : [];
    for (const layer of layers) {
      if (typeof layer?.mediaId === 'string' && layer.mediaId.length > 0) ids.add(layer.mediaId);
    }
  } catch {
    return new Set<string>();
  }
  return ids;
}

/**
 * Persists project state to sessionStorage and associated media Blobs to IndexedDB (D-03).
 */
export async function saveSession(
  state: WorkspaceProjectState_v1,
  mediaMap?: Map<string, Blob> | Record<string, Blob>
): Promise<SaveSessionResult> {
  // Validate schema version
  if (!state || state.version !== 1) {
    console.warn('[SessionRecovery] Refusing to persist invalid state schema version');
    return {
      ok: false,
      sessionStorageOk: false,
      indexedDbOk: false,
      quotaExceeded: false,
      error: 'Invalid state schema version',
    };
  }

  let sessionStorageOk = true;
  let indexedDbOk = true;
  let quotaExceeded = false;
  let errorMsg: string | undefined;

  // 1. Tier 1: Save JSON snapshot to sessionStorage
  if (typeof sessionStorage !== 'undefined') {
    try {
      const serialized = JSON.stringify(state);
      sessionStorage.setItem(SESSION_STORAGE_KEY, serialized);
    } catch (err: any) {
      sessionStorageOk = false;
      if (isQuotaError(err)) quotaExceeded = true;
      errorMsg = err?.message || 'sessionStorage write failed';
      console.warn('[SessionRecovery] Failed to save state to sessionStorage (quota?):', err?.message);
    }
  }

  // 2. Tier 2: Save active media Blobs to IndexedDB
  if (mediaMap) {
    const entries = mediaMap instanceof Map ? Array.from(mediaMap.entries()) : Object.entries(mediaMap);
    if (entries.length > 0) {
      try {
        const db = await getDb();
        if (!db) {
          indexedDbOk = false;
          errorMsg = errorMsg || 'IndexedDB is unavailable';
        } else {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);

          const now = Date.now();
          for (const [id, blob] of entries) {
            if (id && blob) {
              const record: CachedMediaBlob = {
                id,
                blob,
                name: (blob as any).name || id,
                type: blob.type || 'application/octet-stream',
                updatedAt: now,
              };
              await store.put(record);
            }
          }
          await tx.done;
        }
      } catch (err: any) {
        indexedDbOk = false;
        if (isQuotaError(err)) quotaExceeded = true;
        errorMsg = err?.message || 'IndexedDB write failed';
        console.warn('[SessionRecovery] Failed to store media blob in IndexedDB:', err?.message);
      }
    }
  }

  return {
    ok: sessionStorageOk && indexedDbOk,
    sessionStorageOk,
    indexedDbOk,
    quotaExceeded,
    error: errorMsg,
  };
}

/**
 * Loads and deserializes recoverable session from sessionStorage + IndexedDB (D-03, D-04).
 * Returns null if no session exists or if payload fails schema validation (T-03-01).
 */
export async function loadSession(): Promise<RecoveredSession | null> {
  if (typeof sessionStorage === 'undefined') {
    return null;
  }

  let state: WorkspaceProjectState_v1 | null = null;
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    // T-03-01: Tampering check - fallback to clean state on parsing/version failure
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.layers)) {
      console.warn('[SessionRecovery] Corrupted or unsupported session version. Discarding.');
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    state = parsed as WorkspaceProjectState_v1;
  } catch (err: any) {
    console.warn('[SessionRecovery] Failed to parse session JSON from storage:', err?.message);
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    return null;
  }

  const mediaMap = new Map<string, Blob>();
  const missingMediaIds: string[] = [];
  const referencedIds = Array.from(
    new Set(
      (state.layers || [])
        .map((l) => l.mediaId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );

  // Fetch cached media blobs referenced in layers
  if (referencedIds.length > 0) {
    try {
      const db = await getDb();
      if (!db) {
        missingMediaIds.push(...referencedIds);
      } else {
        for (const mediaId of referencedIds) {
          const record = (await db.get(STORE_NAME, mediaId)) as CachedMediaBlob | undefined;
          const blob = record?.blob as unknown;
          const isValidBlob =
            blob instanceof Blob ||
            (Boolean(blob) && typeof blob === 'object' && typeof (blob as Blob).size === 'number');
          if (isValidBlob) {
            mediaMap.set(mediaId, blob as Blob);
          } else {
            missingMediaIds.push(mediaId);
          }
        }
      }
    } catch (err: any) {
      console.warn('[SessionRecovery] Error reading cached blobs from IndexedDB:', err?.message);
      for (const mediaId of referencedIds) {
        if (!mediaMap.has(mediaId) && !missingMediaIds.includes(mediaId)) {
          missingMediaIds.push(mediaId);
        }
      }
    }
  }

  return { state, mediaMap, missingMediaIds };
}

export type RecoveryReconciliation = 'prompt' | 'discard_stale' | 'none';

/**
 * Startup precedence between a sessionStorage crash snapshot and the saved
 * IndexedDB project (04-02, PERSIST-02, D-07): a permanent project that is
 * at least as new as the snapshot (same project) is never overwritten —
 * the stale snapshot is discarded silently. Anything else prompts the user.
 */
export function reconcileRecoveryWithProject(
  recovered: WorkspaceProjectState_v1 | null,
  savedProject: LocalProjectRecord | null
): RecoveryReconciliation {
  if (!recovered) return 'none';
  if (savedProject && recovered.projectId === savedProject.id) {
    if (
      savedProject.revision >= (recovered.projectRevision ?? 0) &&
      savedProject.updatedAt >= recovered.timestamp
    ) {
      return 'discard_stale';
    }
    return 'prompt';
  }
  // No saved project, a different saved project, or an unlinked snapshot:
  // never silently drop unsynced crash work — let the user choose.
  return 'prompt';
}

/**
 * Collect every mediaId protected from deletion (D-02, D-03): all ids in
 * permanent `projects` rows (mediaIds + layer mediaIds) when the store
 * exists, plus ids in the active sessionStorage recovery snapshot.
 * Note: clearSession() removes SESSION_STORAGE_KEY first, so it protects
 * only projects media, while runStartupJanitor() protects both.
 */
export async function collectProtectedMediaIds(
  tx: { objectStore: (name: string) => any },
  hasProjectsStore: boolean
): Promise<Set<string>> {
  const protectedIds = new Set<string>();
  if (hasProjectsStore) {
    // Fail closed (review M-5): if permanent projects cannot be read, let
    // the rejection abort the caller's transaction/purge instead of
    // shrinking the protected set to recovery-only and evicting project media.
    const records = (await tx.objectStore(PROJECTS_STORE).getAll()) ?? [];
    for (const p of records) {
      for (const id of p?.mediaIds ?? []) {
        if (typeof id === 'string' && id.length > 0) protectedIds.add(id);
      }
      for (const layer of p?.state?.layers ?? []) {
        if (typeof layer?.mediaId === 'string' && layer.mediaId.length > 0) protectedIds.add(layer.mediaId);
      }
    }
  }
  for (const id of readRecoveryMediaIds()) protectedIds.add(id);
  return protectedIds;
}

/**
 * Purges session state from sessionStorage and clears temporary cached blobs (D-04, D-19).
 * Hardened (D-03): never deletes blobs referenced by permanent projects;
 * never calls .clear() when the projects store exists (Pitfall 1).
 */
export async function clearSession(): Promise<void> {
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch (err: any) {
      console.warn('[SessionRecovery] Error clearing sessionStorage:', err?.message);
    }
  }

  try {
    const db = await getDb();
    if (db) {
      const hasProjectsStore = Boolean(db.objectStoreNames?.contains?.(PROJECTS_STORE));
      if (!hasProjectsStore) {
        // Legacy single-store v1 compatibility.
        const tx = db.transaction(STORE_NAME, 'readwrite');
        await tx.objectStore(STORE_NAME).clear();
        await tx.done;
      } else {
        const tx = db.transaction([STORE_NAME, PROJECTS_STORE], 'readwrite');
        const mediaStore = tx.objectStore(STORE_NAME);
        // SESSION_STORAGE_KEY already removed above: protects projects media only.
        const protectedIds = await collectProtectedMediaIds(tx, true);
        const records = ((await mediaStore.getAll()) ?? []) as CachedMediaBlob[];
        for (const record of records) {
          if (!protectedIds.has(record.id)) await mediaStore.delete(record.id);
        }
        await tx.done;
      }
    }
  } catch (err: any) {
    console.warn('[SessionRecovery] Error clearing IndexedDB media blobs:', err?.message);
  }
}

/**
 * Automated startup janitor: deletes cached media blobs older than 24 hours (D-03).
 * Prevents orphan accumulation when users close tabs without saving.
 */
export async function runStartupJanitor(): Promise<number> {
  try {
    const db = await getDb();
    if (!db) return 0;

    const hasProjectsStore = Boolean(db.objectStoreNames?.contains?.(PROJECTS_STORE));
    const tx = db.transaction(hasProjectsStore ? [STORE_NAME, PROJECTS_STORE] : STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const protectedIds = await collectProtectedMediaIds(tx, hasProjectsStore);
    const records = ((await store.getAll()) ?? []) as CachedMediaBlob[];
    const now = Date.now();
    let evictedCount = 0;

    for (const record of records) {
      if (!protectedIds.has(record.id) && now - record.updatedAt > MAX_BLOB_AGE_MS) {
        await store.delete(record.id);
        evictedCount++;
      }
    }

    await tx.done;
    if (evictedCount > 0) {
      console.info(`[SessionRecovery] Janitor pruned ${evictedCount} orphaned media blob(s).`);
    }
    return evictedCount;
  } catch (err: any) {
    console.warn('[SessionRecovery] Startup janitor run encountered an error:', err?.message);
    return 0;
  }
}

// Auto-run startup janitor in browser context
if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  // Fire and forget janitor on idle
  if (typeof requestIdleCallback !== 'undefined') {
    requestIdleCallback(() => {
      runStartupJanitor().catch(() => {});
    });
  } else {
    setTimeout(() => {
      runStartupJanitor().catch(() => {});
    }, 2000);
  }
}
