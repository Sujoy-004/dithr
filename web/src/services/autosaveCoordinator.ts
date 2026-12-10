/**
 * Debounced, serialized project autosave coordinator (04-02, PERSIST-02, D-05/D-06/D-08).
 *
 * Subscribes selectively to the studio store: high-frequency playback ticks
 * (10Hz playbackTime / timeline.currentTimeMs) and ephemeral blob: URLs from
 * media hydration never schedule writes. Meaningful workspace edits debounce
 * ~1000ms, flush on pagehide/visibilitychange, and serialize through a
 * monotonic writeSeq queue so stale async writes cannot overwrite newer
 * revisions or clear newer dirty-media state.
 *
 * Review M-3: pagehide flushes are best-effort — the browser may kill async
 * IndexedDB writes during unload, so there is no durability guarantee for
 * edits made in the final debounce window. To shrink that window, a
 * crash-recovery snapshot (with dirty blobs) fires immediately whenever
 * dirty media is present at a signature change, not only at debounce time,
 * and pagehide always attempts an immediate snapshot.
 */

import { useStudioStore } from '../store/useStudioStore';
import { createProject, saveProject } from './projectStorage';
import { saveSession } from './sessionRecovery';
import { clearDirtyMediaIds } from '../store/mediaRegistry';

export const AUTOSAVE_DEBOUNCE_MS = 1000;

type StoreState = ReturnType<typeof useStudioStore.getState>;

let writeSeq = 0;
let writeQueue: Promise<void> = Promise.resolve();
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastSignature = '';
let errorNotified = false;

function sanitizeLayer(layer: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {
    id: layer.id,
    name: layer.name,
    mediaId: layer.mediaId ?? null,
    mediaType: layer.mediaType ?? null,
    mediaName: layer.mediaName ?? null,
    transform: layer.transform,
    opacity: layer.opacity,
    blendMode: layer.blendMode,
    visible: layer.visible,
    locked: layer.locked,
    stack: layer.stack,
  };
  // Durable metadata only — never the ephemeral blob: URL (Pitfall 5).
  // Always normalized (never omitted) so adding/removing a transient-only
  // mediaSource during hydration cannot change the signature.
  out.mediaSource = {
    mediaId: layer.mediaSource?.mediaId ?? layer.mediaId ?? null,
    type: layer.mediaSource?.type ?? layer.mediaType ?? null,
    naturalWidth: layer.mediaSource?.naturalWidth ?? null,
    naturalHeight: layer.mediaSource?.naturalHeight ?? null,
  };
  return out;
}

/**
 * Deterministic structural fingerprint over durable persisted slices only.
 * Excludes playbackTime, timeline.currentTimeMs, isPlaying, renderStatus,
 * queueJobs, errorBanner, projectSaveStatus, and other transient fields so
 * 10Hz ticks and hydration blob: URLs cannot trigger/starve autosave.
 */
export function extractAutosaveSignature(state: StoreState): string {
  const s = state as any;
  const layers = Array.isArray(s.layers) ? s.layers.map(sanitizeLayer) : [];
  return JSON.stringify({
    layers,
    activeLayerId: s.activeLayerId ?? null,
    activeStack: s.activeStack,
    tone: s.tone,
    processing: s.processing,
    postProcessing: s.postProcessing,
    ascii: s.ascii,
    tracks: s.tracks,
    timeline: s.timeline
      ? {
          durationMs: s.timeline.durationMs,
          fps: s.timeline.fps,
          isLooping: s.timeline.isLooping,
        }
      : null,
    zoom: s.zoom,
    pan: s.pan,
    isComparisonActive: s.isComparisonActive,
    splitPosition: s.splitPosition,
    studioTheme: s.studioTheme,
    theme: s.theme,
    currentProjectName: s.currentProjectName,
  });
}

export function syncAutosaveBaseline(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  lastSignature = extractAutosaveSignature(useStudioStore.getState());
}

export function scheduleProjectSave(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void performAutosaveNow();
  }, AUTOSAVE_DEBOUNCE_MS);
}

export async function performAutosaveNow(): Promise<void> {
  const store = useStudioStore.getState();

  // Empty-workspace guard BEFORE saveSession/writeSeq: never persist the
  // synthesized default layer or auto-materialize an Untitled project from
  // blank-studio view/theme mutations, and never pass null to saveProject.
  if (
    store.currentProjectId === null &&
    store.layers.length === 0 &&
    store.activeStack.length === 0 &&
    store.tracks.length === 0
  ) {
    return;
  }

  const seq = ++writeSeq;
  const dirtyMedia = store.getDirtyMediaMap();
  const snapshot = store.getCurrentWorkspaceState();

  // Crash-recovery snapshot immediately (dirty blobs only, not every blob).
  void saveSession(snapshot, dirtyMedia).catch(() => undefined);

  const projectIdAtCapture = store.currentProjectId;
  const projectNameAtCapture = store.currentProjectName || 'Untitled Project';

  const run = async (): Promise<void> => {
    // Revalidate at execution time (review H-1): a queued write superseded
    // by a newer perform or invalidated by a project switch/delete must
    // never execute — guarding only the post-write sync allowed stale
    // writes to resurrect deleted projects and duplicate-create.
    if (seq !== writeSeq) return;
    const liveIdAtRun = useStudioStore.getState().currentProjectId;
    if (projectIdAtCapture !== null && liveIdAtRun !== projectIdAtCapture) return;
    const effectiveId = projectIdAtCapture ?? liveIdAtRun;
    const res =
      effectiveId === null
        ? await createProject(projectNameAtCapture, snapshot, dirtyMedia)
        : await saveProject(effectiveId, projectNameAtCapture, snapshot, dirtyMedia);

    if (res.ok && res.record) {
      clearDirtyMediaIds(dirtyMedia.keys());
      errorNotified = false;
      const liveNow = useStudioStore.getState().currentProjectId;
      if (seq === writeSeq && (liveNow === null || liveNow === res.record.id)) {
        store.markProjectSynced(res.record.id, res.record.revision, res.record.updatedAt);
        try {
          await saveSession({
            ...snapshot,
            projectId: res.record.id,
            projectRevision: res.record.revision,
            timestamp: res.record.updatedAt,
          });
        } catch {
          // Recovery sync is best-effort; the IndexedDB project is durable.
        }
      }
    } else {
      store.setProjectSaveStatus('error');
      if (!errorNotified) {
        errorNotified = true;
        if (res.quotaExceeded) {
          store.setErrorBanner({
            title: 'Browser storage quota exceeded',
            detail:
              'Could not save project or media because browser storage is full. Export a JSON preset or delete unused projects in the Project Library to free space.',
            recovery: 'Free space in the Project Library, then keep editing — your work stays in this session.',
          });
        } else {
          store.setErrorBanner({
            title: 'Project autosave failed',
            detail: res.error || 'Unable to persist the project to local storage.',
            recovery: 'Keep editing — autosave will retry on your next change.',
          });
        }
      }
    }
  };

  writeQueue = writeQueue.then(run, run);
  await writeQueue;
}

export async function flushPendingAutosave(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  await performAutosaveNow();
}

export function startAutosaveCoordinator(): () => void {
  lastSignature = extractAutosaveSignature(useStudioStore.getState());

  const unsubscribe = useStudioStore.subscribe((nextState, prevState) => {
    const projectChanged = nextState.currentProjectId !== prevState.currentProjectId;

    if (nextState.isHydratingProject || projectChanged) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      // Invalidate any in-flight write for the previous project so it cannot
      // resurrect/overwrite state (e.g. after deleting the active project).
      if (prevState.currentProjectId !== null && projectChanged) {
        writeSeq += 1;
      }
      lastSignature = extractAutosaveSignature(nextState);
      return;
    }

    const nextSignature = extractAutosaveSignature(nextState);
    if (nextSignature !== lastSignature) {
      lastSignature = nextSignature;
      // Review M-3: persist a crash-recovery snapshot immediately when new
      // dirty media exists, instead of leaving blobs memory-only until the
      // debounce fires (pagehide cannot rescue them afterwards).
      try {
        const dirty = nextState.getDirtyMediaMap();
        if (dirty.size > 0) {
          void saveSession(nextState.getCurrentWorkspaceState(), dirty).catch(() => undefined);
        }
      } catch {
        // Recovery snapshot is best-effort; debounced autosave still runs.
      }
      scheduleProjectSave();
    }
  });

  const handlePageHide = (): void => {
    // Review M-3: always attempt an immediate crash-recovery snapshot on
    // hide/unload (best-effort — async IDB may be killed), plus flush any
    // pending debounced project save.
    try {
      const s = useStudioStore.getState();
      void saveSession(s.getCurrentWorkspaceState(), s.getDirtyMediaMap()).catch(() => undefined);
    } catch {
      // Best-effort only; nothing synchronous can persist blobs.
    }
    if (debounceTimer !== null) {
      void flushPendingAutosave();
    }
  };
  const handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      handlePageHide();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', handlePageHide);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  return () => {
    unsubscribe();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', handlePageHide);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };
}

export function resetAutosaveForTesting(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  writeSeq = 0;
  writeQueue = Promise.resolve();
  lastSignature = '';
  errorNotified = false;
}
