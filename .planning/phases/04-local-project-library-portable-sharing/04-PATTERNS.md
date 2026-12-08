# Phase 4: Local Project Library & Portable Sharing - Pattern Map

**Mapped:** 2026-12-08
**Files analyzed:** 19
**Analogs found:** 19 / 19

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `web/package.json` | config | transform | `web/package.json` | exact (self) |
| `web/src/types/workspace.ts` | model | transform | `web/src/types/workspace.ts` | exact (self) |
| `web/src/types/studio.ts` | model | transform | `web/src/types/studio.ts` | exact (self) |
| `web/src/services/sessionRecovery.ts` | service | CRUD | `web/src/services/sessionRecovery.ts` | exact (self) |
| `web/src/services/projectStorage.ts` | service | CRUD | `web/src/services/sessionRecovery.ts` | exact |
| `web/src/store/mediaRegistry.ts` | store | CRUD | `web/src/store/mediaRegistry.ts` | exact (self) |
| `web/src/services/autosaveCoordinator.ts` | service | event-driven | `web/src/App.tsx` | role/flow-match |
| `web/src/services/presetSharing.ts` | utility | transform | `web/src/store/useStudioStore.ts` | data-flow-match |
| `web/src/store/useStudioStore.ts` | store | CRUD | `web/src/store/useStudioStore.ts` | exact (self) |
| `web/src/App.tsx` | component | event-driven | `web/src/App.tsx` | exact (self) |
| `web/src/components/layout/Header.tsx` | component | request-response | `web/src/components/layout/Header.tsx` | exact (self) |
| `web/src/components/modals/ProjectLibraryModal.tsx` | component | CRUD | `web/src/components/ui/StudioModals.tsx` | role-match |
| `web/src/components/modals/RecoveryPromptModal.tsx` | component | request-response | `web/src/components/modals/RecoveryPromptModal.tsx` | exact (self) |
| `web/src/components/panels/PresetsPanel.tsx` | component | file-I/O | `web/src/components/panels/PresetsPanel.tsx` | exact (self) |
| `web/src/tests/grainradTransform.test.ts` | test | transform | `web/src/tests/grainradTransform.test.ts` | exact (self) |
| `web/src/tests/sessionRecovery.test.ts` | test | CRUD | `web/src/tests/sessionRecovery.test.ts` | exact (self) |
| `web/src/tests/projectStorage.test.ts` | test | CRUD | `web/src/tests/sessionRecovery.test.ts` | exact |
| `web/src/tests/autosaveCoordinator.test.ts` | test | event-driven | `web/src/tests/sessionRecovery.test.ts` | role-match |
| `web/src/tests/presetSharing.test.ts` | test | transform | `web/src/tests/grainradTransform.test.ts` | exact |

## Pattern Assignments

### `web/package.json` (config, transform)

**Analog:** `web/package.json`

**Dependencies block** (lines 13-21):
```json
  "dependencies": {
    "gifenc": "^1.0.3",
    "idb": "^8.0.4",
    "lucide-react": "^1.74.0",
    "react": "^19.3.1",
    "react-dom": "^19.3.1",
    "three": "^0.187.0",
    "zustand": "^5.1.0"
  },
```
**Pattern to follow:** Promote `lz-string` (`^1.5.0`) into `dependencies` alongside `idb` and `zustand` (`npm --prefix web install lz-string`), preserving alphabetical ordering.

---

### `web/src/types/workspace.ts` (model, transform)

**Analog:** `web/src/types/workspace.ts`

**Imports pattern** (lines 6-16):
```typescript
import type {
  ActiveEffectPass,
  AsciiSettings,
  BlendMode,
  MediaType,
  PostProcessingSettings,
  ProcessingSettings,
  StudioTheme,
  ThemeMode,
  ToneSettings,
} from './studio';
```
*(Note: `web/tsconfig.json` enforces `verbatimModuleSyntax: true` — always use `import type` for type-only imports.)*

**Core schema & IndexedDB record pattern** (lines 87-115):
```typescript
export interface WorkspaceProjectState_v1 {
  version: 1;
  timestamp: number;
  name?: string;
  layers: WorkspaceLayer[];
  activeLayerId: string | null;
  tone: ToneSettings;
  processing: ProcessingSettings;
  postProcessing: PostProcessingSettings;
  ascii: AsciiSettings;
  timeline: WorkspaceTimelineState;
  viewSettings: WorkspaceViewSettings;
}

/** Cached media blob record stored in IndexedDB (D-03). */
export interface CachedMediaBlob {
  id: string; // UUID
  blob: Blob;
  name: string;
  type: string;
  updatedAt: number; // ms timestamp for 24h janitor eviction
}
```
**Pattern to extend:** Add optional `projectId?: string | null` and `projectRevision?: number` to `WorkspaceProjectState_v1`, optional `projectIds?: string[]` to `CachedMediaBlob`, and define `LocalProjectRecord` (`id`, `name`, `createdAt`, `updatedAt`, `revision`, `mediaIds`, `state`) and `DithrDbSchema` (`DBSchema` from `'idb'`) using `import type`.

---

### `web/src/types/studio.ts` (model, transform)

**Analog:** `web/src/types/studio.ts`

**Core preset contract** (lines 135-146):
```typescript
/** A serialisable studio look used by built-in and custom presets. */
export interface StudioPreset {
  id: string;
  name: string;
  builtIn?: boolean;
  stack: Omit<ActiveEffectPass, 'instanceId'>[];
  tone: ToneSettings;
  ascii: AsciiSettings;
  processing: ProcessingSettings;
  postProcessing: PostProcessingSettings;
  studioTheme?: StudioTheme;
}
```
**Pattern to extend:** Add `VersionedPresetEnvelope_v1` (`schema: 'dithr-preset'`, `version: 1`, `exportedAt?: string`, `presets: StudioPreset[]`) right below `StudioPreset` without adding media, layer, or timeline fields (`D-09`).

---

### `web/src/services/sessionRecovery.ts` (service, CRUD)

**Analog:** `web/src/services/sessionRecovery.ts`

**Imports & DB constants pattern** (lines 9-24):
```typescript
import { openDB, type IDBPDatabase } from 'idb';
import type {
  CachedMediaBlob,
  RecoveredSession,
  WorkspaceProjectState_v1,
} from '../types/workspace';

export const SESSION_STORAGE_KEY = 'dithr_active_session_v1';
export const DB_NAME = 'dithr_cache_db';
export const DB_VERSION = 1;
export const STORE_NAME = 'media_blobs';
export const MAX_BLOB_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

let cachedDb: IDBPDatabase<any> | null = null;
let dbPromise: Promise<IDBPDatabase<any> | null> | null = null;
```

**DB initialization & testing hook pattern** (lines 28-61):
```typescript
export async function getDb(): Promise<IDBPDatabase<any> | null> {
  if (cachedDb) {
    return cachedDb;
  }
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      },
    })
      .then((db) => {
        cachedDb = db;
        return db;
      })
      .catch((err) => {
        console.warn('[SessionRecovery] Failed to open IndexedDB:', err);
        return null;
      });
  }
  return dbPromise;
}

export function resetDbForTesting(db: any = null): void {
  cachedDb = db;
  dbPromise = db ? Promise.resolve(db) : null;
}
```
**Pattern to upgrade:** Bump `DB_VERSION = 2`, export `PROJECTS_STORE = 'projects'`, upgrade `openDB<DithrDbSchema>` with `oldVersion` checks + `blocking()` handler clearing `cachedDb`/`dbPromise`, and export `isQuotaError` (lines 94-103) for reuse by `projectStorage.ts`.

**Error handling / quota detection pattern** (lines 94-103):
```typescript
function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    (typeof e.message === 'string' && e.message.toLowerCase().includes('quota'))
  );
}
```

**Cleanup & janitor pattern to harden** (lines 262-314):
```typescript
export async function clearSession(): Promise<void> {
  // ... removes SESSION_STORAGE_KEY ...
  try {
    const db = await getDb();
    if (db) {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      await tx.objectStore(STORE_NAME).clear();
      await tx.done;
    }
  } catch (err: any) {
    console.warn('[SessionRecovery] Error clearing IndexedDB media blobs:', err?.message);
  }
}

export async function runStartupJanitor(): Promise<number> {
  try {
    const db = await getDb();
    if (!db) return 0;

    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const records = (await store.getAll()) as CachedMediaBlob[];
    const now = Date.now();
    let evictedCount = 0;

    for (const record of records) {
      if (now - record.updatedAt > MAX_BLOB_AGE_MS) {
        await store.delete(record.id);
        evictedCount++;
      }
    }

    await tx.done;
    // ...
```
**Critical hardening:** Both `clearSession()` and `runStartupJanitor()` must check `Boolean(db.objectStoreNames?.contains?.(PROJECTS_STORE))` (so existing single-store mock tests in `sessionRecovery.test.ts` and `layerMediaLifecycle.test.ts` remain compatible) and skip deleting any `mediaId` referenced by `projects` (or by active `sessionStorage` recovery in `runStartupJanitor()`). Never call `store.clear()` when `projects` exists.

---

### `web/src/services/projectStorage.ts` (service, CRUD)

**Analog:** `web/src/services/sessionRecovery.ts`

**Imports & shared DB connection pattern** (`sessionRecovery.ts` lines 9-20):
```typescript
import {
  getDb,
  isQuotaError,
  PROJECTS_STORE,
  STORE_NAME,
  readRecoveryMediaIds,
} from './sessionRecovery';
import type {
  CachedMediaBlob,
  LocalProjectRecord,
  WorkspaceProjectState_v1,
} from '../types/workspace';
```

**IndexedDB transaction & result envelope pattern** (`sessionRecovery.ts` lines 86-92, 146-185):
```typescript
export interface SaveSessionResult {
  ok: boolean;
  sessionStorageOk: boolean;
  indexedDbOk: boolean;
  quotaExceeded: boolean;
  error?: string;
}
```
```typescript
const tx = db.transaction(STORE_NAME, 'readwrite');
const store = tx.objectStore(STORE_NAME);
// ... await store.put(...) ...
await tx.done;
```
**Pattern to follow:** For `projectStorage.ts`, open multi-store `db.transaction([PROJECTS_STORE, STORE_NAME], 'readwrite')` transactions for `saveProject`, `duplicateProject`, and `deleteProject` so `LocalProjectRecord.mediaIds` and `CachedMediaBlob.projectIds` stay consistent, and collect all protected media IDs across remaining `projects` + active `sessionStorage` recovery before deleting unreferenced blobs on `deleteProject`. Return structured `{ ok, quotaExceeded, error, ... }` results matching `SaveSessionResult` rather than throwing uncaught errors on quota exhaustion.

---

### `web/src/store/mediaRegistry.ts` (store, CRUD)

**Analog:** `web/src/store/mediaRegistry.ts`

**Module-scoped Map state & registration pattern** (lines 10-58):
```typescript
const mediaBlobs = new Map<string, Blob>();
const mediaObjectUrls = new Map<string, string>();

export function registerMediaBlob(mediaId: string, blob: Blob, existingUrl?: string): string {
  mediaBlobs.set(mediaId, blob);

  const cachedUrl = mediaObjectUrls.get(mediaId);
  if (cachedUrl) {
    return cachedUrl;
  }

  const url =
    existingUrl ??
    (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : '');

  if (url) {
    mediaObjectUrls.set(mediaId, url);
  }
  return url;
}

export function getActiveMediaMap(layers: WorkspaceLayer[]): Map<string, Blob> {
  const activeMap = new Map<string, Blob>();
  for (const layer of layers) {
    if (!layer.mediaId) continue;
    const blob = mediaBlobs.get(layer.mediaId);
    if (blob) {
      activeMap.set(layer.mediaId, blob);
    }
  }
  return activeMap;
}
```
**Cleanup pattern** (lines 74-110):
```typescript
export function pruneUnreferencedMedia(
  layers: WorkspaceLayer[],
  preserveIds?: Iterable<string>
): void {
  // ... removes unreferenced entries from mediaObjectUrls and mediaBlobs ...
}

export function clearMediaRegistry(): void {
  for (const url of mediaObjectUrls.values()) {
    safeRevokeObjectUrl(url);
  }
  mediaObjectUrls.clear();
  mediaBlobs.clear();
}
```
**Pattern to extend:** Add `const dirtyMediaIds = new Set<string>();`, mark `mediaId` dirty only when registering fresh user media (e.g., an optional `{ dirty?: boolean }` flag on `registerMediaBlob` or dedicated `markMediaDirty(mediaId)`, called from `loadMediaFile` and NOT from `restoreSessionMedia` / `openProject`), add `getDirtyMediaMap(layers)`, `clearDirtyMediaIds(ids)`, and delete from `dirtyMediaIds` in `pruneUnreferencedMedia` / `clearMediaRegistry`.

---

### `web/src/services/autosaveCoordinator.ts` (service, event-driven)

**Analog:** `web/src/App.tsx` (lines 56-89) + `web/src/services/sessionRecovery.ts`

**Debounced store subscription & error banner pattern** (`web/src/App.tsx` lines 57-88):
```typescript
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let lastStorageErrorNotified = false;
    const unsubscribe = useStudioStore.subscribe((state) => {
      if (state.layers.length === 0 && state.activeStack.length === 0 && state.tracks.length === 0) {
        return;
      }
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const store = useStudioStore.getState();
        const snapshot = store.getCurrentWorkspaceState();
        const mediaMap = store.getActiveMediaMap();
        void saveSession(snapshot, mediaMap).then((res) => {
          if (!res.ok && !lastStorageErrorNotified) {
            lastStorageErrorNotified = true;
            store.setErrorBanner({
              title: res.quotaExceeded ? 'Browser storage quota exceeded' : 'Session autosave failed',
              detail: res.quotaExceeded
                ? 'Could not cache all layer media in IndexedDB because browser storage is full.'
                : res.error || 'Unable to persist recovery snapshot to browser storage.',
              recovery: 'Export your work or remove unused layers to free storage space.',
            });
          } else if (res.ok) {
            lastStorageErrorNotified = false;
          }
        });
      }, 1000);
    });
```
**Pattern to refine:** Extract into `autosaveCoordinator.ts` with:
1. A selective equality check ignoring high-frequency transient fields (`playbackTime`, `timeline.currentTimeMs`, `isPlaying`, `renderStatus`, `queueJobs`, `errorBanner`, `mobileSheetTab`).
2. `getDirtyMediaMap(layers)` instead of `getActiveMediaMap()` so unchanged `Blob`s are never re-written on slider drags (`D-05`).
3. Monotonic `writeSeq` counter + serialized `writeQueue` promise chain so stale async writes cannot overwrite newer revisions or clear newer dirty flags (`D-06`).
4. `visibilitychange` (`hidden`) and `pagehide` flush listeners calling synchronous `sessionStorage` save + `tx.commit?.()` on IDB.

---

### `web/src/services/presetSharing.ts` (utility, transform)

**Analog:** `web/src/store/useStudioStore.ts` (lines 399-469, 1329-1356)

**Preset normalization & stack materialization pattern** (`useStudioStore.ts` lines 399-431):
```typescript
function isPresetLike(value: any): boolean {
  return !!value && typeof value === 'object' && typeof value.name === 'string' && Array.isArray(value.stack);
}

function normalizePreset(value: any): StudioPreset {
  return {
    id: typeof value.id === 'string' && value.id ? value.id : `custom-${generateInstanceId('preset')}`,
    name: String(value.name || 'Untitled'),
    builtIn: false,
    stack: value.stack.map((entry: any) => ({
      effectId: canonicalizeEffectId(String(entry.effectId)),
      enabled: entry.enabled !== false,
      intensity: typeof entry.intensity === 'number' ? entry.intensity : 1,
      blendMode: entry.blendMode ?? 'normal',
      parameters: { ...(entry.parameters ?? {}) },
    })),
    tone: { ...DEFAULT_TONE, ...(value.tone ?? {}) },
    ascii: { ...DEFAULT_ASCII, ...(value.ascii ?? {}) },
    processing: { ...DEFAULT_PROCESSING, ...(value.processing ?? {}) },
    postProcessing: {
      bloom: { ...DEFAULT_POST_PROCESSING.bloom, ...(value.postProcessing?.bloom ?? {}) },
      grain: { ...DEFAULT_POST_PROCESSING.grain, ...(value.postProcessing?.grain ?? {}) },
      chromatic: { ...DEFAULT_POST_PROCESSING.chromatic, ...(value.postProcessing?.chromatic ?? {}) },
      scanlines: { ...DEFAULT_POST_PROCESSING.scanlines, ...(value.postProcessing?.scanlines ?? {}) },
      vignette: { ...DEFAULT_POST_PROCESSING.vignette, ...(value.postProcessing?.vignette ?? {}) },
      crtCurve: { ...DEFAULT_POST_PROCESSING.crtCurve, ...(value.postProcessing?.crtCurve ?? {}) },
      phosphor: { ...DEFAULT_POST_PROCESSING.phosphor, ...(value.postProcessing?.phosphor ?? {}) },
    },
    studioTheme: (STUDIO_THEME_ORDER as readonly string[]).includes(value.studioTheme)
      ? (value.studioTheme as StudioTheme)
      : undefined,
  };
}
```
**Pattern to follow & harden:** Move/share `VersionedPresetEnvelope_v1` (`schema: 'dithr-preset'`, `version: 1`, `presets`), backwards-compatible `extractPresetCandidates` (accepting envelope v1, legacy `StudioPreset[]` array, or single preset object), and `lz-string` (`compressToEncodedURIComponent` / `decompressFromEncodedURIComponent`) `#recipe=...` URL encoding/decoding (`<= 4096` char URL cap, `MAX_DECOMPRESSED_BYTES` check, null-safe check on `decompressFromEncodedURIComponent`, trailing-slash `/studio/#recipe=...`, and prototype-pollution/parameter-clamping validation).

---

### `web/src/store/useStudioStore.ts` (store, CRUD)

**Analog:** `web/src/store/useStudioStore.ts`

**Preset application & snapshot pattern** (lines 1248-1304, 1329-1356):
```typescript
  applyBuiltInPreset: (id) => {
    const preset = BUILTIN_STUDIO_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    get().commitDiscreteAction();
    const stack = materializeStack(preset.stack);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack } : l
    );
    activePipeline?.syncLayers(nextLayers, get().activeTier);
    activePipeline?.syncStack(stack, get().activeTier);
    activePipeline?.updateTone(preset.tone);
    activePipeline?.updateProcessing(preset.processing);
    activePipeline?.updatePostProcessing(preset.postProcessing);
    activePipeline?.updateAscii(preset.ascii);
    set({
      layers: nextLayers,
      activeStack: stack,
      selectedPassId: stack[0]?.instanceId ?? null,
      effect: stack[0] ? toUiEffectMode(stack[0].effectId) : null,
      tone: { ...preset.tone },
      ascii: { ...preset.ascii },
      processing: { ...preset.processing },
      postProcessing: structuredClone(preset.postProcessing),
      activePresetId: preset.id,
    });
    if (preset.studioTheme) get().setStudioTheme(preset.studioTheme);
  },
```
**Pattern to follow for `applyRecipePreset(preset)`:** Follow `applyBuiltInPreset` / `applyCustomPreset` (materialize stack, update active layer's `stack`, sync `activePipeline`, set `tone`/`ascii`/`processing`/`postProcessing`/`studioTheme`, never touch user `mediaId`/`mediaSource`/`timeline`).

**Media restoration & workspace reset pattern** (lines 794-870, 1854-1880):
```typescript
    const mediaPatch: Partial<MediaState> = mediaLayer?.mediaType
      ? {
          mediaType: mediaLayer.mediaType,
          mediaUrl: mediaLayer.mediaSource?.url ?? null,
          mediaName: mediaLayer.mediaName,
          dimensions:
            mediaLayer.mediaSource?.naturalWidth && mediaLayer.mediaSource?.naturalHeight
              ? {
                  width: mediaLayer.mediaSource.naturalWidth,
                  height: mediaLayer.mediaSource.naturalHeight,
                }
              : get().dimensions,
        }
      : {};
```
```typescript
  clearMedia: () => {
    detachMediaPlayback();
    clearMediaRegistry();
    // ... resets layers & activePipeline?.clearSource() ...
```
**Pattern to fix on project switch / new blank project:** When restoring a project without media (or creating a blank project), call `detachMediaPlayback()`, `activePipeline?.clearSource()`, `clearMediaRegistry()`, `clearHistory()`, and reset `mediaType`, `mediaUrl`, `mediaName`, `dimensions` to `null` (unlike line 845's `{}`). Also update `loadMediaFile` (line 1600) to mark the newly registered `mediaId` dirty in `mediaRegistry.ts`, and update `exportCustomPresets` / `importCustomPresets` (lines 1329-1356) to delegate to `presetSharing.ts`.

---

### `web/src/App.tsx` (component, event-driven)

**Analog:** `web/src/App.tsx`

**Startup state & recovery hydration pattern** (lines 34-37, 91-129):
```typescript
  const [recoveryOpen, setRecoveryOpen] = useState<boolean>(() => hasRecoverableSession());
  // ...
  const handleRestoreSession = async () => {
    const store = useStudioStore.getState();
    const recovered = await loadSession();
    // ...
    store.restoreWorkspaceState(recovered.state);
    const { missingMediaIds } = await store.restoreSessionMedia(
      recovered.state.layers,
      recovered.mediaMap
    );

    const allMissing = new Set<string>([
      ...(recovered.missingMediaIds ?? []),
      ...missingMediaIds,
    ]);

    if (allMissing.size > 0) {
      store.setErrorBanner({
        title: 'Some layer media could not be restored',
        detail: `${allMissing.size} media asset(s) were missing, expired, or unavailable in browser storage.`,
        recovery: 'Select the affected layer(s) and re-upload their media files.',
      });
    }

    setRecoveryOpen(false);
  };
```
**Pattern to extend:**
1. Wire `autosaveCoordinator` (`useEffect` mount/unmount + `visibilitychange`/`pagehide`).
2. Hydrate active project from IndexedDB on startup (checking `lastActiveProjectId` vs recovery snapshot revision/timestamp before opening `RecoveryPromptModal` so older crash snapshots never overwrite newer saved projects per `D-07`).
3. Parse `window.location.hash` on mount and listen to `hashchange` for `#recipe=...` (`D-13`), applying the decoded recipe *after* project/media hydration so existing user media is preserved.
4. Render `ProjectLibraryModal` alongside `ExportQueueDrawer` and `RecoveryPromptModal`.

---

### `web/src/components/layout/Header.tsx` (component, request-response)

**Analog:** `web/src/components/layout/Header.tsx`

**Header toggle button pattern** (lines 86-109):
```tsx
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          aria-label="Toggle export queue"
          aria-pressed={isQueueDrawerOpen}
          title="Export Queue"
          onClick={() => setQueueDrawerOpen(!isQueueDrawerOpen)}
          className={`flex h-6 items-center gap-1.5 border px-2 text-[11px] transition-colors ${
            isQueueDrawerOpen
              ? 'border-highlight bg-active text-max'
              : 'border-hairline bg-raised text-highlight hover:border-border-strong hover:bg-active'
          }`}
        >
          <Layers size={12} aria-hidden />
          <span>Queue</span>
          {activeJobCount > 0 && (
            <span className="border border-hairline bg-panel px-1 text-[10px] tabular-nums text-max">
              {activeJobCount}
            </span>
          )}
        </button>

        <QualityTierBadge />
      </div>
```
**Pattern to follow:** Add a compact Project Library trigger button next to the brand/undo group or right controls using identical `h-6 border border-hairline bg-raised text-highlight hover:border-border-strong hover:bg-active` styling, displaying `currentProjectName` (truncated) and an unsaved/syncing indicator if needed.

---

### `web/src/components/modals/ProjectLibraryModal.tsx` (component, CRUD)

**Analog:** `web/src/components/ui/StudioModals.tsx` + `web/src/components/panels/PresetsPanel.tsx`

**Modal shell, Escape dismissal, & Grainrad token pattern** (`StudioModals.tsx` lines 38-82):
```tsx
  useEffect(() => {
    if (!kind) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kind, onClose]);

  if (!kind) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/60" aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={kind === 'about' ? 'About dithr studio' : 'Changelog'}
        className="studio-glass relative flex max-h-[80vh] w-full max-w-lg flex-col gap-4 overflow-y-auto p-5 text-control"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-max">
              {kind === 'about' ? 'About' : 'Changelog'}
            </h2>
            <p className="mt-1 text-[11px] text-dim">
              {kind === 'about' ? 'dithr — RGB ASCII & Retro FX Studio' : 'Notable changes'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-7 w-7 shrink-0 items-center justify-center border border-hairline text-dim hover:border-border-strong hover:text-max"
          >
            <X size={13} aria-hidden />
          </button>
        </div>
```

**List item & inline creation input pattern** (`PresetsPanel.tsx` lines 88-146):
```tsx
              <div
                key={preset.id}
                className={`flex h-8 items-center gap-1 border px-2 text-control ${
                  active
                    ? 'border-highlight bg-active text-max'
                    : 'border-hairline bg-raised text-default'
                }`}
              >
                <button
                  type="button"
                  onClick={() => applyCustomPreset(preset.id)}
                  className="min-w-0 flex-1 truncate text-left hover:text-highlight"
                  title={`Apply ${preset.name}`}
                >
                  {preset.name}
                </button>
                ...
              </div>
```
```tsx
      <div className="mt-1 flex items-center gap-1">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave();
          }}
          placeholder="Preset name"
          aria-label="New preset name"
          className="h-8 min-w-0 flex-1 border border-hairline bg-base px-2 text-control text-highlight placeholder:text-dim focus:border-border-strong focus:outline-none"
        />
        ...
      </div>
```
**Pattern to follow:** Use `StudioModals.tsx` semantic Grainrad tokens (`studio-glass`, `bg-base`, `bg-raised`, `bg-active`, `border-hairline`, `text-highlight`, `text-dim`, `text-max`) rather than hardcoded hex colors, supporting Create, Open, Rename, Duplicate, and Delete with `lucide-react` icons.

---

### `web/src/components/modals/RecoveryPromptModal.tsx` (component, request-response)

**Analog:** `web/src/components/modals/RecoveryPromptModal.tsx`

**Props & async action handler pattern** (lines 10-42):
```tsx
export interface RecoveryPromptModalProps {
  isOpen: boolean;
  onRestore: () => void | Promise<void>;
  onDiscard: () => void | Promise<void>;
}

export default function RecoveryPromptModal({
  isOpen,
  onRestore,
  onDiscard,
}: RecoveryPromptModalProps) {
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
```
**Pattern to extend:** Add optional `projectName?: string` / `hasSavedProject?: boolean` props so when a crash snapshot differs from a saved project, the copy clearly states whether the user is restoring unsaved edits over their saved project (`D-07`).

---

### `web/src/components/panels/PresetsPanel.tsx` (component, file-I/O)

**Analog:** `web/src/components/panels/PresetsPanel.tsx`

**Flash feedback & file export/import pattern** (lines 25-43, 148-184):
```tsx
  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 2400);
  };
...
  const handleExport = () => {
    downloadText(
      exportCustomPresets(),
      `dithr-presets-${Date.now()}.json`,
      'application/json;charset=utf-8'
    );
    flash('Exported presets JSON');
  };
```
```tsx
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={handleExport}
          className="flex h-7 flex-1 items-center justify-center gap-1 border border-hairline bg-raised text-[11px] text-default hover:border-border-strong hover:text-highlight"
        >
          <Download size={11} aria-hidden />
          <span>Export JSON</span>
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex h-7 flex-1 items-center justify-center gap-1 border border-hairline bg-raised text-[11px] text-default hover:border-border-strong hover:text-highlight"
        >
          <Upload size={11} aria-hidden />
          <span>Import JSON</span>
        </button>
```
**Pattern to extend:** Add a "Copy Recipe Link" button (plus optional single-preset export/copy trigger) calling `encodeRecipeUrl` + `navigator.clipboard.writeText(result.url)`. When `result.exceedsLimit` is true (`> 4096` chars per `D-12`), surface the status notice and offer a one-click "Export JSON instead" fallback button invoking `downloadText` with a single-preset `VersionedPresetEnvelope_v1`.

---

### `web/src/tests/grainradTransform.test.ts` (test, transform)

**Analog:** `web/src/tests/grainradTransform.test.ts`

**Preset lifecycle test pattern** (lines 222-258):
```typescript
  it('custom presets: save, apply, export, delete, and import lifecycle', () => {
    const store = useStudioStore.getState();

    // 1. Save custom preset
    store.applyBuiltInPreset('terminal-green');
    const customId = store.saveCustomPreset('My Green Terminal');
    expect(customId).toMatch(/^custom-/);
    ...
    // 2. Export JSON
    const json = store.exportCustomPresets();
    expect(json).toContain('My Green Terminal');
    const parsed = JSON.parse(json);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].id).toBe(customId);
```
**Pattern to update:** Update lines 239-241 to assert the v1 envelope (`{ schema: 'dithr-preset', version: 1, presets: [...] }`) and add a backwards-compatibility assertion verifying `store.importCustomPresets(JSON.stringify([legacyPreset]))` succeeds (`D-10`).

---

### `web/src/tests/sessionRecovery.test.ts` & `web/src/tests/projectStorage.test.ts` (test, CRUD)

**Analog:** `web/src/tests/sessionRecovery.test.ts`

**Mock IndexedDB & fixture pattern** (`sessionRecovery.test.ts` lines 23-48, 91-98):
```typescript
function createMockDb() {
  const records = new Map<string, any>();
  const objectStore = {
    put: vi.fn(async (record: any) => {
      records.set(record.id, record);
    }),
    get: vi.fn(async (id: string) => records.get(id)),
    delete: vi.fn(async (id: string) => {
      records.delete(id);
    }),
    clear: vi.fn(async () => {
      records.clear();
    }),
    getAll: vi.fn(async () => Array.from(records.values())),
  };

  return {
    transaction: vi.fn(() => ({
      objectStore: vi.fn(() => objectStore),
      done: Promise.resolve(),
    })),
    get: vi.fn(async (_store: string, id: string) => records.get(id)),
    _records: records,
    _store: objectStore,
  };
}
```
**Pattern to extend:** Keep the v1 `createMockDb` working for existing tests while adding a dual-store `createMockV2Db()` (`objectStoreNames: { contains: (name) => name === 'media_blobs' || name === 'projects' }`, separate `media_blobs` & `projects` Maps) for `projectStorage.test.ts` and v2 janitor/`clearSession` tests in `sessionRecovery.test.ts`.

---

### `web/src/tests/autosaveCoordinator.test.ts` (test, event-driven)

**Analog:** `web/src/tests/sessionRecovery.test.ts`

**Timer & store isolation pattern:** Follow `sessionRecovery.test.ts` (`beforeEach(() => { sessionStorage.clear(); ... resetDbForTesting(mockDb); })`) combined with `vi.useFakeTimers()` / `vi.advanceTimersByTime(1000)` to test:
- 10Hz `playbackTime` / `timeline.currentTimeMs` updates do NOT trigger or reset autosave
- Slider updates persist project JSON without rewriting unchanged `Blob`s
- Out-of-order async write resolution respects monotonic `writeSeq`
- `QuotaExceededError` sets `errorBanner` non-destructively

---

### `web/src/tests/presetSharing.test.ts` (test, transform)

**Analog:** `web/src/tests/grainradTransform.test.ts`

**Preset schema & validation test pattern:** Follow `grainradTransform.test.ts` (`useStudioStore.getState()`) to test:
- `serializePresetsEnvelope` / `extractPresetCandidates` (v1 envelope, legacy `StudioPreset[]`, invalid schema/version, `__proto__` stripping)
- `encodeRecipeUrl` / `decodeRecipeFromHash` round-trip (preserving `stack`, `tone`, `ascii`, `processing`, `postProcessing`, `studioTheme`; omitting media/layers/timelines)
- `MAX_RECIPE_URL_LENGTH` (`4096`) overflow detection + JSON fallback
- Corrupt/empty `#recipe=` token returning `null` safely (`lz-string` `null` return handling)

## Shared Patterns

### IndexedDB Connection & Quota Error Handling
**Source:** `web/src/services/sessionRecovery.ts` (lines 28-61, 94-103)
**Apply to:** `sessionRecovery.ts`, `projectStorage.ts`, `autosaveCoordinator.ts`
```typescript
function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    (typeof e.message === 'string' && e.message.toLowerCase().includes('quota'))
  );
}
```
All IndexedDB persistence paths must share `getDb()` (`dithr_cache_db`, `DB_VERSION = 2`), support `resetDbForTesting` for unit tests, and catch `isQuotaError(err)` to surface non-destructive banners via `useStudioStore.getState().setErrorBanner(...)` (`D-08`).

### Non-Destructive Error Banner Reporting
**Source:** `web/src/App.tsx` (lines 72-78, 116-120)
**Apply to:** `App.tsx`, `autosaveCoordinator.ts`, `projectStorage.ts` callers
```typescript
store.setErrorBanner({
  title: res.quotaExceeded ? 'Browser storage quota exceeded' : 'Session autosave failed',
  detail: res.quotaExceeded
    ? 'Could not cache all layer media in IndexedDB because browser storage is full.'
    : res.error || 'Unable to persist recovery snapshot to browser storage.',
  recovery: 'Export your work or remove unused layers to free storage space.',
});
```

### Grainrad Monochrome Modal & Control Styling
**Source:** `web/src/components/ui/StudioModals.tsx` (lines 50-82), `web/src/components/layout/Header.tsx` (lines 87-98)
**Apply to:** `ProjectLibraryModal.tsx`, `Header.tsx`, `PresetsPanel.tsx`, `RecoveryPromptModal.tsx`
Use semantic CSS theme classes (`studio-glass`, `bg-base`, `bg-raised`, `bg-active`, `border-hairline`, `border-border-strong`, `text-dim`, `text-default`, `text-highlight`, `text-max`) so all 5 themes (`default`, `vt320`, `cassette`, `coldwar`, `light`) render consistently.

### Strict TypeScript & File Download Utilities
**Source:** `web/tsconfig.json`, `web/src/export/download.ts` (lines 18-21)
**Apply to:** All new/modified `.ts`/`.tsx` files
- Use `import type` for all type-only imports (`verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
- Reuse `downloadText(text, filename, 'application/json;charset=utf-8')` from `web/src/export/download.ts` for all JSON preset and recipe fallback downloads.

## No Analog Found

All 19 files have verified codebase analogs or direct self-analogs (`19 / 19`).

## Metadata

**Analog search scope:** `web/src/services`, `web/src/store`, `web/src/types`, `web/src/components`, `web/src/export`, `web/src/tests`, `web/src/App.tsx`, `web/package.json`
**Files scanned:** 14 tracked files read; `git ls-files` verified across 63 files in `web/src/` + `web/package.json`
**Pattern extraction date:** 2026-12-08
