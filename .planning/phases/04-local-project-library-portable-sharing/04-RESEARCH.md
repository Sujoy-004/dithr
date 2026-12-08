# Phase 4: Local Project Library & Portable Sharing - Research

**Researched:** 2026-12-08
**Domain:** Browser IndexedDB (`idb`) project storage & media reference integrity, debounced non-blocking autosave, versioned JSON preset schemas, serverless URL hash compression (`lz-string`)
**Confidence:** MEDIUM-HIGH (in-repo architecture & type contracts `[VERIFIED]`; `idb@8.0.4` & `lz-string@1.5.0` declarations `[VERIFIED]`; browser storage/URL limits `[CITED]`)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
### 1. Local Project Storage & Media Ownership (`PERSIST-01`)
- **D-01:** Reuse and upgrade the existing IndexedDB database (`dithr_cache_db`, `idb`) via sequential `DB_VERSION` migrations (`openDB` `upgrade` callback) to add a `projects` object store alongside `media_blobs`, rather than creating a disconnected second database. — **Reversibility:** costly — IndexedDB store topology and migration history are persisted in user browsers.
- **D-02:** Store project metadata and `WorkspaceProjectState_v1` separately from binary `Blob`s in `media_blobs`, with explicit media ownership/reference tracking (`projectIds` / reference counting) so duplicating or deleting a project never deletes media still referenced by another project or active recovery session. — **Reversibility:** costly — Defines the referential integrity contract between `projects` and `media_blobs`.
- **D-03:** Harden `runStartupJanitor()` in `web/src/services/sessionRecovery.ts` so the 24-hour orphan cleanup **never** deletes any `mediaId` referenced by a permanent project in `projects` or an active recovery session. — **Reversibility:** one-way — Preventing silent permanent user data loss is a non-negotiable invariant.
- **D-04:** Provide a lightweight Project Library UI (modal/popover triggered from the existing Studio header) for creating, opening, renaming, duplicating, and deleting named projects without redesigning the Studio's three-column layout. — **Reversibility:** reversible — Confined to a header trigger and modal/popover component.

### 2. Durable Debounced Autosave & Crash Recovery Coexistence (`PERSIST-02`)
- **D-05:** Track dirty media (`mediaId` additions/replacements) separately from ordinary project-state changes (`WorkspaceProjectState_v1`). Debounced autosave (`~1000ms`) writes project JSON only on parameter/layer/timeline edits and never re-writes unchanged `Blob`s to IndexedDB during slider interactions. — **Reversibility:** costly — Store dirty-tracking contract and autosave pipeline.
- **D-06:** Guard asynchronous IndexedDB autosave writes with a monotonic revision/sequence counter so stale out-of-order writes cannot overwrite newer project revisions or clear newer dirty state. — **Reversibility:** reversible — Internal autosave coordinator state.
- **D-07:** Preserve temporary crash recovery (`sessionStorage` + recovery banner) independently from permanent project storage. Recovery hydration must never silently overwrite a newer saved permanent project revision; when a crash snapshot differs from saved project state, prompt the user cleanly to restore unsaved edits or discard. — **Reversibility:** costly — Startup hydration precedence and data-integrity contract.
- **D-08:** Surface IndexedDB quota exhaustion (`QuotaExceededError`) and missing `mediaId` assets non-destructively via the existing `setErrorBanner` pattern, keeping the project's effect stack and timeline intact. — **Reversibility:** reversible — Error banner messaging and fallback handling.

### 3. Versioned JSON Presets (`PERSIST-05`)
- **D-09:** Treat JSON presets as portable visual configurations only, reusing `StudioPreset` (effect stack, parameter values, blend/intensity, `tone`, `ascii` including `rampPreset`/`customChars`, `processing`, `postProcessing`, optional `studioTheme`). Do **not** embed user media, layer arrangements, or keyframe timelines. — **Reversibility:** costly — Public preset file format contract.
- **D-10:** Wrap exported preset JSON in a versioned envelope (e.g., `{ schema: "dithr-preset", version: 1, presets: StudioPreset[] }`) supporting both single-preset and multi-preset export, while keeping `importCustomPresets` backwards-compatible with existing bare `StudioPreset[]` JSON arrays. — **Reversibility:** reversible — Additive envelope with backwards-compatible parser.

### 4. Compressed Serverless URL Recipe Sharing (`PERSIST-03`)
- **D-11:** Reuse the canonical versioned `StudioPreset` payload for `#recipe=...` URL hash sharing, compressed with `lz-string` (`compressToEncodedURIComponent`). Do **not** invent a separate recipe serialization format or embed user media binaries. — **Reversibility:** costly — Published URL hash format contract.
- **D-12:** Enforce a safe URL length ceiling (e.g., `<= 4096` characters). If a recipe exceeds the limit, notify the user and offer one-click JSON preset export as the fallback. — **Reversibility:** reversible — Configurable threshold and UI fallback.
- **D-13:** Hydrate `#recipe=...` via `window.location.hash` / `hashchange` on Studio load, applying the visual recipe to the active layer/studio without overwriting user media or requiring an account, compatible with Vite's MPA build (`studio/index.html`) and Cloudflare Pages. — **Reversibility:** reversible — URL hash listener and store action.

### the agent's Discretion
- Exact IndexedDB `projects` store index names and `DB_VERSION = 2` upgrade helper structure.
- Exact UI layout of the Project Manager modal/popover (matching existing Grainrad monochrome tokens) and "Copy Recipe Link" button placement in `PresetsPanel.tsx`.
- Exact debounce window (`1000ms–1500ms`) and `pagehide` / `visibilitychange` flush behavior.
- Exact safe URL character limit (`<= 4096` chars) and toast/banner copy.

### Deferred Ideas (OUT OF SCOPE)
- **Neon Serverless PostgreSQL cloud sync (`PERSIST-04`):** Deferred until anonymous/authenticated identity, `projects` SQL schema, and media-vs-recipe sync are designed.
- **Embeddable web component (`PERSIST-06`):** Deferred to v2.1+ as a read-only `<dithr-embed>` player consuming the canonical recipe schema.
- **Preset marketplace & social/community features:** User profiles, public galleries, likes, comments, and moderation are permanently removed from v2.0 scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| **PERSIST-01** | Create, open, rename, duplicate, and delete multiple named creative projects in local browser IndexedDB (`idb`) with automatic schema version migrations and explicit media ownership/reference tracking so shared media is never lost and the 24-hour session janitor never deletes permanent project assets. | `dithr_cache_db` v1 → v2 migration pattern (`idb@8.0.4`), `LocalProjectRecord` + `CachedMediaBlob.projectIds` atomic dual-store transactions, hardened `runStartupJanitor()` & `clearSession()`, and `ProjectLibraryModal` header trigger. |
| **PERSIST-02** | Automatically debounce and autosave active project modifications to IndexedDB without blocking GPU rendering, tracking dirty media separately from state changes and guarding against stale asynchronous writes, quota exhaustion, and overwrite of newer saved state by older recovery snapshots. | Selective Zustand subscription (excluding 10Hz playback ticks), `dirtyMediaIds` tracking in `mediaRegistry.ts`, monotonic `writeSeq` + serialized async write queue, `pagehide`/`visibilitychange` `tx.commit()` flush, recovery-vs-saved timestamp/revision precedence, `setErrorBanner` on `QuotaExceededError`. |
| **PERSIST-03** | Share and load portable visual effect recipes via compressed, URL-safe hash strings (`#recipe=...`) reusing the canonical `StudioPreset` schema with zero server dependency, no embedded user media/layers/timelines, and a JSON export fallback when exceeding safe URL length limits. | `lz-string@1.5.0` `compressToEncodedURIComponent` / `decompressFromEncodedURIComponent` with null-safety & 256 KB decompression cap, `<= 4096` total URL ceiling check (~960 chars typical for Cyberpunk 2-pass preset), JSON fallback trigger, and `/studio/#recipe=...` hash + `hashchange` hydration without clobbering layer media. |
| **PERSIST-05** | Export and import versioned, standalone JSON preset files for portable visual configurations (shader stacks, parameters, tone/processing, and custom ASCII ramps) without requiring an account, maintaining backwards compatibility with existing preset JSON. | `VersionedPresetEnvelope_v1` (`{ schema: "dithr-preset", version: 1, presets: StudioPreset[] }`), single-preset + multi-preset export, backwards-compatible `importCustomPresets` accepting envelope v1, legacy `StudioPreset[]`, or single preset, with strict field normalization & prototype-pollution hardening. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Web Studio build & type-checking:** Run `npm run build` in `web/` (`tsc --noEmit && vite build`) to type-check and bundle the frontend `[VERIFIED: GEMINI.md:18]`, `[VERIFIED: web/package.json:8]`.
- **TypeScript strictness:** `web/tsconfig.json:8-14` enforces `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"verbatimModuleSyntax": true`, and `"isolatedModules": true` `[VERIFIED: web/tsconfig.json:8-14]`.
- **Tests:** Run Vitest unit tests (`npm run test:unit` in `web/`) and pytest tests (`tests/`) when verifying changes `[VERIFIED: GEMINI.md:19]`, `[VERIFIED: web/package.json:10]`.
- **Zero-cost & UI constraints (from `04-CONTEXT.md`):** 100% anonymous, `$0/month` operation with zero server/account/Neon dependencies; preserve the existing Studio three-column layout and Grainrad monochrome theme tokens (`--bg-base`, `--bg-raised`, `--bg-active`, `--border-hairline`, `--text-highlight`, `--text-max`, `.studio-glass`) `[VERIFIED: web/src/index.css:162-252]`.

## Summary

Phase 4 builds directly on the Phase 3 persistence foundation (`web/src/services/sessionRecovery.ts`, `web/src/store/mediaRegistry.ts`, `web/src/types/workspace.ts`, `web/src/types/studio.ts`, and `web/src/store/useStudioStore.ts`). Almost all core data contracts already exist: `WorkspaceProjectState_v1` (`web/src/types/workspace.ts:87-99`) captures layers (referencing media via `mediaId` UUIDs), tone, processing, post-processing, ASCII settings, timeline keyframes, and view settings, while `StudioPreset` (`web/src/types/studio.ts:136-146`) captures only portable visual configuration (`stack`, `tone`, `ascii`, `processing`, `postProcessing`, optional `studioTheme`) with zero media or timeline coupling.

Several critical codebase invariants must be fixed as part of this phase to prevent silent data loss or subtle regressions. First, `sessionRecovery.ts` currently sets `DB_VERSION = 1` with only a `media_blobs` store, and `clearSession()` (`web/src/services/sessionRecovery.ts:274-276`) calls `tx.objectStore(STORE_NAME).clear()` — which would wipe permanent project media when a user discards a recovery prompt unless hardened to preserve blobs referenced by `projects`. Second, `App.tsx:60-84` currently subscribes to the entire Zustand store and re-writes *all* active `Blob`s on every 1000ms debounce tick; during video/timeline playback (`CenterStage.tsx:58, 963`), `timeline.currentTimeMs` and `playbackTime` update at ~10Hz, which would continually reset the debounce timer or trigger redundant serialization. Third, `lz-string@1.5.0` is already present in `web/node_modules` as a transitive dependency of `@testing-library/dom`, but must be promoted to a direct dependency in `web/package.json` for deterministic Vite production builds, and its `decompressFromEncodedURIComponent` runtime returns `null` on empty/corrupt inputs despite its `.d.ts` declaring `string`.

**Primary recommendation:** Upgrade `dithr_cache_db` in-place to `DB_VERSION = 2` with a typed `projects` store and dual-checked media reference counting (`LocalProjectRecord.mediaIds` + `CachedMediaBlob.projectIds`), isolate dirty-media tracking in `mediaRegistry.ts`, serialize project autosaves through a sequence-guarded write queue driven by a selective state subscription, wrap preset exports in `{ schema: "dithr-preset", version: 1, presets }` while preserving legacy `StudioPreset[]` import, and implement `#recipe=...` sharing over `lz-string` (`compressToEncodedURIComponent`) with strict payload sanitization and a 4096-character URL ceiling fallback.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| IndexedDB schema migration (`dithr_cache_db` v2), project CRUD, media ref-tracking, janitor hardening | Browser / Client (`web/src/services/`) | Store (`useStudioStore`) | Zero-server $0/month persistence; browser `idb` owns transactions and `Blob` binary storage |
| Dirty media tracking (`dirtyMediaIds`) & Object URL lifecycle | Browser / Client (`web/src/store/mediaRegistry.ts`) | Store (`useStudioStore`) | Keeps `Blob`s out of Zustand/history `structuredClone` snapshots and avoids rewriting unchanged media |
| Debounced autosave coordinator, monotonic sequence guard, `pagehide`/`visibilitychange` flush | Browser / Client (`web/src/services/` + `App.tsx`) | Store (`useStudioStore`) | Coordinates selective store subscription, serialized async IndexedDB queue, and crash recovery precedence outside the WebGPU RAF loop |
| Versioned JSON preset envelope & `#recipe=...` compression/decompression + validation | Browser / Client (`web/src/services/presetSharing.ts` + `useStudioStore`) | UI (`PresetsPanel.tsx`) | Pure deterministic JSON transformation and `lz-string` URL fragment parsing; never touches backend |
| Project Library modal & Recipe sharing controls | Browser / Client (`Header.tsx`, `ProjectLibraryModal.tsx`, `PresetsPanel.tsx`) | `CenterStage.tsx` (`errorBanner`) | Lightweight UI matching Grainrad monochrome tokens without altering three-column layout |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `idb` | `^8.0.4` *(installed)* | Promise + TypeScript `DBSchema` wrapper over browser IndexedDB `[VERIFIED: web/package.json:15]` | Already installed and used by `sessionRecovery.ts:9`; `openDB` `upgrade(db, oldVersion)` natively supports sequential schema migrations |
| `lz-string` | `^1.5.0` *(promote to direct dep)* | `compressToEncodedURIComponent` / `decompressFromEncodedURIComponent` for `#recipe=...` `[VERIFIED: web/node_modules/lz-string/typings/lz-string.d.ts:10-11]` | Locked by D-11; produces URI-safe Base64 alphabet requiring no extra `encodeURIComponent` escaping `[CITED: github.com/pieroxy/lz-string]` |
| `zustand` | `^5.1.0` *(installed)* | Studio state, selective `subscribe`, project & preset actions `[VERIFIED: web/package.json:20]` | Already powers `useStudioStore`; supports selective equality checks to ignore high-frequency playback ticks |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `lucide-react` | `^1.74.0` *(installed)* | Icons for Project Library modal & Copy Recipe Link controls `[VERIFIED: web/package.json:16]` | All UI buttons/modals in Studio |
| `vitest` + `@testing-library/react` | `^5.1.1` / `^16.3.3` *(installed)* | Unit/integration tests for DB migrations, janitor, autosave races, presets, `#recipe=` `[VERIFIED: web/package.json:26,35]` | Every module added in Phase 4 |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `idb` (`dithr_cache_db` v2) | Separate IndexedDB database | Rejected by D-01 — separate DBs prevent atomic cross-store `['projects', 'media_blobs']` transactions |
| `lz-string` (`compressToEncodedURIComponent`) | Native `CompressionStream('gzip')` + Base64url | Asynchronous API, slightly heavier boiler-plate; locked to `lz-string` by D-11 |
| `pagehide` + `visibilitychange` | `beforeunload` / `unload` | `beforeunload`/`unload` disable browser bfcache and are unreliable for async IDB commits `[CITED: developer.chrome.com/docs/web-platform/page-lifecycle-api]` |

**Installation:**
```bash
npm --prefix web install lz-string
```
*(Note: `idb@^8.0.4` is already in `web/package.json:15`.)*

**Version verification:**
- `idb`: `npm view idb version` → `8.0.4`, `time.modified = 2026-10-06T08:20:40.472Z`, `scripts.postinstall = null` `[VERIFIED: npm view]`
- `lz-string`: `npm view lz-string version` → `1.5.0`, `time.modified = 2023-03-07T03:59:54.555Z`, `scripts.postinstall = null`, `repository.url = git+https://github.com/pieroxy/lz-string.git` `[VERIFIED: npm view]`

## Package Legitimacy Audit

> Ran `gsd-tools query package-legitimacy check --ecosystem npm idb lz-string` and `npm view` checks on 2026-12-08.

| Package | Registry | Age / Modified | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|----------------|-----------|-------------|---------|-------------|
| `idb` [WARNING: flagged as suspicious — verify before using.] | npm | `2026-10-06` (`8.0.4`) | `null` (`unknown-downloads`) | `git://github.com/jakearchibald/idb.git` | `[SUS]` | Already in `web/package.json:15`; planner adds `checkpoint:human-verify` or confirms existing lockfile |
| `lz-string` [WARNING: flagged as suspicious — verify before using.] | npm | `2023-03-07` (`1.5.0`) | `null` (`unknown-downloads`) | `git+https://github.com/pieroxy/lz-string.git` | `[SUS]` | Already in `web/node_modules` (`@testing-library/dom` dep); planner gates `npm install lz-string` behind `checkpoint:human-verify` |

**Packages removed due to `[SLOP]` verdict:** none
**Packages flagged as suspicious `[SUS]`:** `idb`, `lz-string` (both flagged exclusively due to `unknown-downloads: null` from the registry telemetry probe; both have `exists: true`, `deprecated: false`, `postinstall: null`, and canonical GitHub repos).

## Architecture Patterns

### System Architecture Diagram

```text
+-----------------------+     1. Meaningful state diff      +-----------------------------+
|   useStudioStore      | --------------------------------> |  Autosave Coordinator       |
|  (layers, stack,      |   (ignores playbackTime /         |  - 1000ms debounce          |
|   tone, ascii,        |    timeline.currentTimeMs)        |  - monotonic writeSeq       |
|   timeline.tracks)    |                                   |  - serialized write queue   |
+-----------+-----------+                                   |  - pagehide/visibility      |
            |                                               +------+---------------+------+
            | upload/hydrate                                       |               |
            v                                                      | Sync JSON     | Async IDB tx
+-----------------------+   2. dirtyMediaIds only                  v               v
|   mediaRegistry.ts    | -------------------------> +----------------+   +--------------------+
|  - mediaBlobs Map     |   (never rewrites on       | sessionStorage |   | dithr_cache_db v2  |
|  - dirtyMediaIds Set  |    slider drags)           | (crash snap +  |   |  - projects store  |
+-----------------------+                            |  projId/rev)   |   |  - media_blobs     |
                                                     +-------+--------+   +---------+----------+
                                                             |                      |
                                                             +----------+-----------+
                                                                        |
                                                       Startup Hydration & Janitor
                                                  (saved revision > stale crash snapshot;
                                                   janitor never deletes project/session media)

+-----------------------+     StudioPreset JSON     +---------------------------------------+
|  PresetsPanel.tsx     | ------------------------> | presetSharing.ts                      |
|  - Export/Import JSON |   (no media/layers/keys)  | - VersionedEnvelope v1 / legacy []    |
|  - Copy Recipe Link   | <------------------------ | - lz-string #recipe=... (<=4096 chars)|
+-----------------------+     #recipe= hydration    +---------------------------------------+
```

### Recommended Project Structure
```text
web/src/
├── services/
│   ├── sessionRecovery.ts    # Upgraded DB_VERSION = 2, DBSchema, project-safe clearSession & janitor
│   ├── projectStorage.ts     # Project CRUD, atomic media ref-tracking, serialized write queue
│   ├── autosaveCoordinator.ts# Selective store subscription, 1000ms debounce, writeSeq, pagehide flush
│   └── presetSharing.ts      # VersionedPresetEnvelope_v1, legacy import, lz-string #recipe= encode/decode
├── store/
│   ├── mediaRegistry.ts      # Add dirtyMediaIds tracking (markDirty on upload, clear on IDB commit)
│   └── useStudioStore.ts     # Add currentProjectId/Name/Revision, project CRUD actions, applyRecipePreset
├── components/
│   ├── layout/Header.tsx     # Minimal Project Library trigger button showing active project name
│   ├── modals/
│   │   ├── ProjectLibraryModal.tsx # Create, open, rename, duplicate, delete projects (Grainrad tokens)
│   │   └── RecoveryPromptModal.tsx # Clarify "unsaved edits vs saved project" when project exists
│   └── panels/
│       └── PresetsPanel.tsx  # Add "Copy Recipe Link", per-preset export/share, JSON fallback notice
└── types/
    ├── workspace.ts          # Add LocalProjectRecord, DB schema types, optional projectId/Revision on state
    └── studio.ts             # Add VersionedPresetEnvelope_v1 types
```

### Pattern 1: Sequential `idb` v2 Migration & Shared DB Connection
**What:** Upgrade `dithr_cache_db` from `DB_VERSION = 1` (`web/src/services/sessionRecovery.ts:18`) to `DB_VERSION = 2` using `openDB<DithrDbSchema>` with `oldVersion` guards and a `blocking` handler.
**When to use:** Always when opening `dithr_cache_db` from either `sessionRecovery.ts` or `projectStorage.ts`.
**Example:**
```typescript
// Adapted from idb@8.0.4 DBSchema [VERIFIED: web/node_modules/idb/build/entry.d.ts:13,44,69]
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CachedMediaBlob, WorkspaceProjectState_v1 } from '../types/workspace';

export const DB_NAME = 'dithr_cache_db';
export const DB_VERSION = 2;
export const STORE_NAME = 'media_blobs';
export const PROJECTS_STORE = 'projects';

export interface LocalProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  revision: number;
  mediaIds: string[];
  state: WorkspaceProjectState_v1;
}

export interface DithrDbSchema extends DBSchema {
  media_blobs: {
    key: string;
    value: CachedMediaBlob & { projectIds?: string[] };
  };
  projects: {
    key: string;
    value: LocalProjectRecord;
    indexes: { 'by-updatedAt': number };
  };
}

export async function openDithrDb(): Promise<IDBPDatabase<DithrDbSchema>> {
  return openDB<DithrDbSchema>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1 || !db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (oldVersion < 2 || !db.objectStoreNames.contains(PROJECTS_STORE)) {
        const projectStore = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        projectStore.createIndex('by-updatedAt', 'updatedAt');
      }
    },
    blocking() {
      // Close connection if another tab initiates DB_VERSION = 3 in future
      dbPromise = null;
      cachedDb?.close();
      cachedDb = null;
    },
  });
}
```

### Pattern 2: Atomic Media Reference Tracking & Project-Safe Cleanup
**What:** Maintain bidirectional ownership (`LocalProjectRecord.mediaIds` + `CachedMediaBlob.projectIds?: string[]`) inside single `['projects', 'media_blobs']` readwrite transactions, and compute the union of all protected `mediaId`s before deleting any blob in `deleteProject`, `runStartupJanitor()`, or `clearSession()`.
**When to use:** On project save, duplicate, delete, session discard (`clearSession`), and startup janitor (`runStartupJanitor`).
**Why:** Prevents race conditions or orphaned `projectIds` arrays from ever deleting a `Blob` shared by a duplicated project or active recovery session.
```typescript
async function collectProtectedMediaIds(
  tx: { objectStore: (name: string) => any },
  hasProjectsStore: boolean
): Promise<Set<string>> {
  const protectedIds = new Set<string>();

  if (hasProjectsStore) {
    const projects = (await tx.objectStore(PROJECTS_STORE).getAll()) as LocalProjectRecord[];
    for (const p of projects) {
      for (const id of p.mediaIds ?? []) {
        if (id) protectedIds.add(id);
      }
      for (const layer of p.state?.layers ?? []) {
        if (layer.mediaId) protectedIds.add(layer.mediaId);
      }
    }
  }

  // Also protect media referenced by active sessionStorage recovery snapshot
  for (const id of readRecoveryMediaIds()) {
    protectedIds.add(id);
  }
  return protectedIds;
}
```
*Note on test backwards-compatibility:* Existing v1 unit tests in `web/src/tests/sessionRecovery.test.ts:23-48` and `web/src/tests/layerMediaLifecycle.test.ts:206-214` inject a single-store `mockDb` without `objectStoreNames`. Checking `const hasProjectsStore = Boolean(db.objectStoreNames?.contains?.(PROJECTS_STORE));` before requesting `[STORE_NAME, PROJECTS_STORE]` keeps existing v1 mock tests passing while enabling full multi-store protection in real IndexedDB and v2 tests!

### Pattern 3: Dirty-Media Separation + Monotonic Sequence Guard + Serialized Write Queue
**What:** Track newly uploaded `mediaId`s in `dirtyMediaIds: Set<string>` inside `mediaRegistry.ts` (never marking hydrated blobs from `restoreSessionMedia` or `openProject` as dirty). Route debounced autosaves through a serialized promise chain with a monotonic `writeSeq` counter so out-of-order async transactions are impossible and newer in-memory dirty flags cannot be cleared by an older write finishing late.
**Example:**
```typescript
// In autosaveCoordinator.ts
let writeSeq = 0;
let writeQueue: Promise<void> = Promise.resolve();

export function scheduleProjectSave(input: {
  projectId: string;
  projectName: string;
  snapshot: WorkspaceProjectState_v1;
  dirtyMedia: Map<string, Blob>;
}): Promise<SaveProjectResult> {
  const seq = ++writeSeq;
  const run = async (): Promise<SaveProjectResult> => {
    const result = await persistProjectToIdb(input.projectId, input.projectName, input.snapshot, input.dirtyMedia);
    if (result.ok) {
      // Only clear dirty flags for the immutable mediaIds actually persisted in this batch
      clearDirtyMediaIds(input.dirtyMedia.keys());
      // Only clear project dirty indicator if no newer write was queued while awaiting IDB
      if (seq === writeSeq) {
        markProjectSynced(input.projectId, result.revision, result.updatedAt);
      }
    }
    return result;
  };
  const task = writeQueue.then(run, run);
  writeQueue = task.then(() => undefined, () => undefined);
  return task;
}
```

### Pattern 4: Versioned JSON Presets & `#recipe=...` Compression
**What:** Wrap exported presets in `VersionedPresetEnvelope_v1` and reuse the single-preset envelope for `#recipe=...` URL hash sharing via `lz-string` `compressToEncodedURIComponent`.
**Empirical benchmark (verified in Node against installed `lz-string@1.5.0`):**
- Full 2-pass `Cyberpunk` `StudioPreset` wrapped in `{ schema: "dithr-preset", version: 1, presets: [...] }`: `1132` JSON characters → `923` `lz-string` characters → `#recipe=...` hash is `931` characters (<25% of the `4096`-character ceiling).
- Always construct shareable URLs targeting `/studio/#recipe=${encoded}` (with trailing slash on `/studio/`) so Cloudflare Pages' `/studio /studio/ 301` redirect (`web/public/_redirects:2`) is never hit.

### Anti-Patterns to Avoid
- **Subscribing to full Zustand state for autosave:** `CenterStage.tsx:58, 963` updates `timeline.currentTimeMs` (~10Hz) and `playbackTime` during video/timeline playback. Subscribing unconditionally resets the 1000ms debounce timer continuously during playback, starving autosave or wasting CPU. Subscribe only to persisted slices (`layers`, `activeLayerId`, `tone`, `processing`, `postProcessing`, `ascii`, `timeline.tracks`, `timeline.durationMs`, `timeline.fps`, `timeline.isLooping`, `zoom`, `pan`, `isComparisonActive`, `splitPosition`, `studioTheme`, `theme`).
- **Writing all `mediaBlobs` on every autosave tick:** `App.tsx:68` currently calls `store.getActiveMediaMap()` on every debounce tick, re-cloning multi-megabyte video/image `Blob`s on every slider change. Use `getDirtyMediaMap(layers)` instead.
- **Blind `tx.objectStore('media_blobs').clear()` in `clearSession()`:** `web/src/services/sessionRecovery.ts:274-276` wipes the entire `media_blobs` store. Must be updated to only delete blobs not referenced by any permanent project in `projects`.
- **Trusting `lz-string.d.ts` return type:** `web/node_modules/lz-string/typings/lz-string.d.ts:11` types `decompressFromEncodedURIComponent(compressed: string): string`, whereas `web/node_modules/lz-string/libs/lz-string.js:99-103` returns `null` on `""` or corrupt input. Always check `if (!raw || typeof raw !== 'string')` before `JSON.parse`.
- **Creating a second IndexedDB database:** Forbidden by D-01; breaks atomic cross-store media ownership transactions.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| IndexedDB promise/upgrade boilerplate | Raw `indexedDB.open` event callbacks (`onupgradeneeded`, `onsuccess`) | `idb` (`openDB<DithrDbSchema>`) | Already installed (`^8.0.4`); handles transaction `.done` promises, `oldVersion` migrations, and TypeScript store typing |
| URL-safe string compression | Custom Base64 + `pako`/UTF-16 bitpacking | `lz-string` (`compressToEncodedURIComponent` / `decompressFromEncodedURIComponent`) | Locked by D-11; handles UTF-16 JSON including Unicode glyph ramps (`blocks`, `math`, `symbols`) safely in URLs |
| Browser file download | Custom hidden iframe / `data:` URI | Existing `downloadText` in `web/src/export/download.ts:18-21` | Already handles Blob creation, `<a download>`, and delayed `URL.revokeObjectURL` |
| Error / quota notifications | `window.alert` or custom toast stack | Existing `setErrorBanner` in `useStudioStore` / `CenterStage.tsx:827-846` | Non-blocking, accessible (`role="alert"`), matches Grainrad UI, required by D-08 |

**Key insight:** `dithr` already has the serialization schemas (`WorkspaceProjectState_v1`, `StudioPreset`), `idb`, `mediaRegistry`, `downloadText`, and `setErrorBanner`. Phase 4's risk is entirely in **coordination and invariants** (ownership tracking, monotonic sequence guards, hydration precedence, and backwards-compatible parsing), not missing primitives.

## Common Pitfalls

### Pitfall 1: `clearSession()` Wiping Permanent Project Media
**What goes wrong:** User opens Project A (persisted in `projects` + `media_blobs`), later sees a stale/unsaved recovery prompt, clicks "Discard and Start New", and `handleDiscardSession` calls `clearSession()` (`web/src/App.tsx:127`). Because `web/src/services/sessionRecovery.ts:274-276` runs `tx.objectStore(STORE_NAME).clear()`, every project's media blobs in IndexedDB are wiped!
**Why it happens:** Phase 3 assumed `media_blobs` belonged exclusively to temporary crash recovery.
**How to avoid:** Update `clearSession()` (and `runStartupJanitor()`) to read all `projects` in a `['media_blobs', 'projects']` transaction and delete ONLY `media_blobs` keys not referenced by any project.
**Warning signs:** Opening a saved project after discarding a recovery prompt triggers `missingMediaIds` error banner.

### Pitfall 2: Existing `grainradTransform.test.ts` Breaking on Versioned Preset Export
**What goes wrong:** `web/src/tests/grainradTransform.test.ts:237-241` calls `store.exportCustomPresets()` and asserts `expect(Array.isArray(parsed)).toBe(true)`. Changing `exportCustomPresets()` to return `{ schema: "dithr-preset", version: 1, presets: [...] }` breaks that existing assertion.
**Why it happens:** Phase 2 exported a bare `StudioPreset[]` array (`web/src/store/useStudioStore.ts:1356`).
**How to avoid:** Update `grainradTransform.test.ts:237-241` in the same plan to assert `{ schema: 'dithr-preset', version: 1, presets: [...] }`, AND add a backwards-compatibility test passing a legacy bare `StudioPreset[]` JSON string to `importCustomPresets`.
**Warning signs:** `npm run test:unit` failing on `custom presets: save, apply, export, delete, and import lifecycle`.

### Pitfall 3: `restoreWorkspaceState` Leaving Stale Media When Opening an Empty/New Project
**What goes wrong:** `restoreWorkspaceState()` (`web/src/store/useStudioStore.ts:832-845`) sets `mediaPatch = {}` when `mediaLayer?.mediaType` is falsy, and never calls `activePipeline?.clearSource()`. Switching from a project with an image to a newly created blank project leaves the previous project's image on the canvas and in root `mediaUrl`!
**Why it happens:** `restoreWorkspaceState` was written only for restoring a non-empty crash session at startup.
**How to avoid:** Add explicit project-switch cleanup (`detachMediaPlayback()`, `activePipeline?.clearSource()`, `clearMediaRegistry()`, `clearHistory()`, and reset root `mediaType/mediaUrl/mediaName/dimensions` to `null` when the target project has no media).

### Pitfall 4: Crash Recovery Overwriting Newer Saved Projects or Blocking `#recipe=...` Links
**What goes wrong:**
1. User edits Project A and autosaves to IndexedDB (`revision: 5`, `updatedAt: 2000`), then reloads later when `sessionStorage` still holds an older snapshot (`revision: 3`, `timestamp: 1000`). `hasRecoverableSession()` blindly opens `RecoveryPromptModal`, and clicking Restore reverts the newer saved project!
2. User opens `https://dithr.pages.dev/studio/#recipe=...` and also had a prior recovery session; restoring the session overwrites the shared `#recipe=` look.
**How to avoid:**
- Tag `WorkspaceProjectState_v1` with optional `projectId?: string | null` and `projectRevision?: number`. On startup, compare recovery snapshot against the saved project: if the saved project has `revision >= recovery.projectRevision && updatedAt >= recovery.timestamp` (or canonical state equality), silently discard the stale `sessionStorage` entry without prompting.
- Parse `#recipe=...` on mount and re-apply the visual recipe look *after* session/project media hydration so user media is preserved while the shared recipe takes effect (`D-13`).

### Pitfall 5: Autosave Starvation During Video/Timeline Playback
**What goes wrong:** Video playback (`onTimeUpdate` -> `setPlaybackTime`) and timeline playback (`stepTimelineTransport` -> `setTimeline({ currentTimeMs })`) mutate Zustand state every 100ms–250ms, resetting a naive `useStudioStore.subscribe` 1000ms debounce timer indefinitely.
**How to avoid:** Compute a lightweight reference/equality key or selective listener over persisted properties only; ignore `playbackTime`, `timeline.currentTimeMs`, `isPlaying`, `renderStatus`, `queueJobs`, `errorBanner`, `mobileSheetTab`. Also avoid persisting transient `blob:` URLs inside `WorkspaceLayer.mediaSource.url` if comparing state digests.

### Pitfall 6: Cloudflare Pages `/studio` 301 Redirect Stripping or Missing Hash Context
**What goes wrong:** `web/public/_redirects:2` redirects `/studio` to `/studio/` (`301`). While modern browsers generally preserve URL fragments across 301s, some messengers/in-app browsers do not, and generating `/studio#recipe=...` triggers an extra redirect.
**How to avoid:** Always generate share links with `${window.location.origin}/studio/#recipe=${encoded}` (with the trailing slash matching `studio/index.html` and `canonical` in `web/studio/index.html:13`).

### Pitfall 7: `StudioModals` / `RecoveryPromptModal` Hardcoded Hex vs Grainrad Tokens
**What goes wrong:** Notice `RecoveryPromptModal.tsx:51` uses hardcoded `#0c0d0e`/`#e1ff00`, whereas `StudioModals.tsx:63` and `Header.tsx:29` use semantic Grainrad theme tokens (`studio-glass`, `bg-base`, `bg-raised`, `bg-active`, `border-hairline`, `text-highlight`, `text-dim`, `text-max`) that adapt across all 5 studio themes (`default`, `vt320`, `cassette`, `coldwar`, `light`).
**How to avoid:** Build `ProjectLibraryModal` using the semantic tokens from `web/src/index.css:187-211` (like `StudioModals.tsx`) so it looks native across all 5 themes.

## Code Examples

### 1. Versioned Preset Envelope & Backwards-Compatible Parser
```typescript
// web/src/services/presetSharing.ts
import LZString from 'lz-string';
import type { StudioPreset } from '../types/studio';

export const PRESET_SCHEMA_ID = 'dithr-preset' as const;
export const PRESET_SCHEMA_VERSION = 1 as const;
export const MAX_RECIPE_URL_LENGTH = 4096;
const MAX_DECOMPRESSED_BYTES = 256 * 1024;

export interface VersionedPresetEnvelope_v1 {
  schema: typeof PRESET_SCHEMA_ID;
  version: typeof PRESET_SCHEMA_VERSION;
  exportedAt?: string;
  presets: StudioPreset[];
}

export function serializePresetsEnvelope(presets: StudioPreset[]): string {
  const envelope: VersionedPresetEnvelope_v1 = {
    schema: PRESET_SCHEMA_ID,
    version: PRESET_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    presets: presets.map(({ builtIn: _builtIn, ...rest }) => rest),
  };
  return JSON.stringify(envelope, null, 2);
}

export function extractPresetCandidates(rawJson: string): unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) {
    return parsed; // Legacy StudioPreset[] backwards compatibility (D-10)
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if ('schema' in obj) {
      if (obj.schema !== PRESET_SCHEMA_ID) return [];
      if (typeof obj.version !== 'number' || obj.version > PRESET_SCHEMA_VERSION) return [];
    }
    if (Array.isArray(obj.presets)) return obj.presets;
    if (typeof obj.name === 'string' && Array.isArray(obj.stack)) return [obj];
  }
  return [];
}
```

### 2. Safe `#recipe=...` Encoding & Decoding (`lz-string@1.5.0`)
```typescript
export interface EncodedRecipeResult {
  ok: boolean;
  url: string;
  length: number;
  exceedsLimit: boolean;
}

export function encodeRecipeUrl(
  preset: StudioPreset,
  origin: string,
  maxLength = MAX_RECIPE_URL_LENGTH
): EncodedRecipeResult {
  const payload: VersionedPresetEnvelope_v1 = {
    schema: PRESET_SCHEMA_ID,
    version: PRESET_SCHEMA_VERSION,
    presets: [{ ...preset, builtIn: false }],
  };
  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
  const base = origin.replace(/\/+$/, '');
  const url = `${base}/studio/#recipe=${compressed}`;
  return {
    ok: url.length <= maxLength,
    url,
    length: url.length,
    exceedsLimit: url.length > maxLength,
  };
}

export function decodeRecipeFromHash(hash: string): unknown | null {
  if (!hash || !hash.startsWith('#recipe=')) return null;
  const token = hash.slice('#recipe='.length).trim();
  if (!token) return null;
  // lz-string typings declare string, but runtime returns null on invalid/empty input
  const decompressed = LZString.decompressFromEncodedURIComponent(token) as string | null;
  if (!decompressed || decompressed.length > MAX_DECOMPRESSED_BYTES) {
    return null;
  }
  const candidates = extractPresetCandidates(decompressed);
  return candidates[0] ?? null;
}
```

### 3. `pagehide` & `visibilitychange` Flush
```typescript
// Flush pending debounced autosave when tab is hidden or navigated away
const handleVisibilityChange = () => {
  if (document.visibilityState === 'hidden') {
    void flushPendingAutosave();
  }
};
const handlePageHide = () => {
  void flushPendingAutosave();
};
document.addEventListener('visibilitychange', handleVisibilityChange);
window.addEventListener('pagehide', handlePageHide);
```
Inside `flushPendingAutosave`, write synchronously to `sessionStorage` first, then start the IndexedDB transaction and invoke `(tx as unknown as { commit?: () => void }).commit?.()` after queuing `.put(...)` requests so browsers flush immediately before freezing `[CITED: developer.chrome.com/docs/web-platform/page-lifecycle-api]`.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `unload` / `beforeunload` async persistence | `visibilitychange` (`hidden`) + `pagehide` + `IDBTransaction.commit()` | Page Lifecycle API / Chrome & MDN guidance | Preserves bfcache and reliably flushes IDB writes before tab suspension |
| Single-session `sessionStorage` + destructive `clear()` | Dual-store `dithr_cache_db` v2 (`projects` + `media_blobs`) with explicit reference ownership | Phase 4 | Supports multi-project workflow without losing shared blobs |
| Bare `StudioPreset[]` JSON | Versioned `{ schema: "dithr-preset", version: 1, presets: [...] }` + legacy array reader | Phase 4 | Enables future preset migrations while keeping old JSON files importable |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Existing `projects` store should track `lastActiveProjectId` in `localStorage` (e.g., `dithr_active_project_id_v1`) so reloading re-opens or identifies the last active project without prompting | Architecture Patterns | Low — if `localStorage` is cleared or unavailable, falls back cleanly to creating/opening the most recently `updatedAt` project in IndexedDB or a fresh workspace |
| A2 | Most user-created presets with 1–5 shader passes compress to ~700–1800 characters under `lz-string`, well below `4096` | Summary / Standard Stack | Low — verified `1132` JSON chars -> `923` compressed chars on `Cyberpunk`; recipes with very long `customChars` or many passes cleanly hit the `> 4096` JSON fallback per D-12 |
| A3 | Updating `grainradTransform.test.ts:240` to expect the `dithr-preset` v1 envelope on `exportCustomPresets()` is acceptable and intended by D-10 | Common Pitfalls | Low — D-10 explicitly specifies wrapping exported preset JSON in the versioned envelope while keeping `importCustomPresets` backwards-compatible |

## Open Questions (RESOLVED)

1. **Auto-creating a default project vs explicit "Save as Project" for scratchpad edits** — **RESOLVED:** Per `D-04`/`D-05`, `04-01-PLAN.md` Task 1, and `04-02-PLAN.md` Task 1, `autosaveCoordinator.ts` auto-materializes `"Untitled Project"` in `projects` on the first meaningful edit when `currentProjectId === null` (`layers.length > 0 || activeStack.length > 0 || tracks.length > 0`), and `createNewProject` preserves and persists the user's active unsaved stack, layers, and media when invoked from an unsaved empty-state workspace while `sessionRecovery` remains active for crash diffs.
   - What we know: `D-01` & `D-04` require creating, opening, renaming, duplicating, and deleting named projects; `D-05` requires debounced autosave of active project modifications.
   - What's unclear: When a first-time user opens `/studio/` with zero projects in IndexedDB and drops an image, should Phase 4 automatically materialize an `"Untitled Project"` record in `projects` on first edit (so autosave immediately persists permanently), OR only autosave to `projects` once `currentProjectId !== null` while using `sessionStorage` for unnamed scratchpads?
   - Recommendation: Auto-create `"Untitled Project"` in `projects` on the first meaningful edit when `currentProjectId === null` (or on startup if `projects` is empty and user starts editing), and show its name in the Header Project Library trigger. That guarantees `PERSIST-02` ("active project modifications autosave to IndexedDB") works out of the box without requiring users to click "Create Project" first, while keeping `sessionRecovery` active for crash diffs.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Vite build, Vitest, npm scripts | ✓ | `v26.14.0` | — |
| npm | Package install & build scripts | ✓ | `11.21.3` | — |
| Vitest | Unit & integration tests (`npm run test:unit`) | ✓ | `5.1.1` | — |
| Playwright | Optional E2E verification (`npm run test:e2e`) | ✓ | `1.65.1` | — |
| `idb` | IndexedDB wrapper | ✓ | `8.0.4` (installed in `web/package.json:15`) | — |
| `lz-string` | URL hash `#recipe=` compression | Partial (transitive in `node_modules`) | `1.5.0` | Promote to direct dep in `web/package.json` via `npm --prefix web install lz-string` |

**Missing dependencies with no fallback:** None.
**Missing dependencies with fallback:** `lz-string` is present in `web/node_modules` as a transitive dependency; add it explicitly to `web/package.json` `dependencies`.

## Security Domain

> `security_enforcement` is `true` in `.planning/config.json:50` (`security_asvs_level: 1`).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | 100% anonymous local client (`04-CONTEXT.md` D-13, `$0/month` zero-account constraint) |
| V3 Session Management | no | No server auth sessions; `sessionStorage` holds crash recovery snapshot only |
| V4 Access Control | no | Single-user browser origin storage (`IndexedDB` SOP-isolated) |
| V5 Input Validation | **yes** | Untrusted JSON preset files & `#recipe=...` URL hash strings must be strictly validated, bounded (`MAX_DECOMPRESSED_BYTES`), sanitized against prototype pollution, and coerced/clamped per field before entering `useStudioStore` or WebGPU shader uniforms |
| V6 Cryptography | no | `lz-string` is compression, not encryption; no secrets or credentials are stored |

### Known Threat Patterns for Client-Side Persistence & URL Sharing

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Prototype pollution / arbitrary property injection via imported JSON or `#recipe=` URL | Tampering | Explicit field allow-list picking in `normalizePreset()`, rejecting `__proto__`/`constructor`/`prototype` keys, never blindly spreading untrusted objects into Zustand state |
| Decompression bomb / oversized payload via crafted `#recipe=...` hash | Denial of Service | Enforce URL/token length cap + `MAX_DECOMPRESSED_BYTES` (256 KB) check on `decompressFromEncodedURIComponent` output before `JSON.parse`, and limit `stack.length` (e.g. `<= 32`) & `customChars.length` (e.g. `<= 256`) |
| Invalid/malicious `effectId`, NaN parameters, or out-of-range numbers crashing GPU shader compilation | Denial of Service | Filter `stack` items through `getEffectDefinition(canonicalizeEffectId(id))`, require `Number.isFinite`, clamp numeric parameters against `def.parameters` `[min, max]` |
| XSS via preset/project names or `customChars` | Spoofing / Tampering | React JSX auto-escaping for all rendered project/preset names; never pass preset fields to `dangerouslySetInnerHTML`, `eval`, or `new Function` |
| Silent data loss across multi-tab `IndexedDB` upgrades or storage quota exhaustion | Tampering / Repudiation | `blocking()` handler on `openDB`, `QuotaExceededError` catch per transaction (`isQuotaError`), non-destructive `setErrorBanner`, monotonic `writeSeq` |

## Sources

### Primary (HIGH confidence)
- In-repo files inspected directly this session:
  - `web/src/services/sessionRecovery.ts` (`DB_NAME`, `DB_VERSION = 1`, `STORE_NAME`, `runStartupJanitor`, `clearSession`, `isQuotaError`)
  - `web/src/store/mediaRegistry.ts` (`registerMediaBlob`, `getActiveMediaMap`, `pruneUnreferencedMedia`)
  - `web/src/store/useStudioStore.ts` (`normalizePreset`, `materializeStack`, `snapshotFromState`, `importCustomPresets`, `exportCustomPresets`, `getCurrentWorkspaceState`, `restoreWorkspaceState`, `loadMediaFile`)
  - `web/src/types/workspace.ts` (`WorkspaceProjectState_v1`, `CachedMediaBlob`, `WorkspaceLayer`)
  - `web/src/types/studio.ts` (`StudioPreset`, `RampPreset`, `StudioTheme`)
  - `web/src/components/layout/Header.tsx`, `web/src/components/panels/PresetsPanel.tsx`, `web/src/components/ui/StudioModals.tsx`, `web/src/components/modals/RecoveryPromptModal.tsx`, `web/src/App.tsx`
  - `web/node_modules/idb/build/entry.d.ts` (`openDB`, `DBSchema`, `OpenDBCallbacks`)
  - `web/node_modules/lz-string/typings/lz-string.d.ts` & `web/node_modules/lz-string/libs/lz-string.js`
  - `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/public/_redirects`
  - `web/src/tests/grainradTransform.test.ts`, `web/src/tests/sessionRecovery.test.ts`, `web/src/tests/layerMediaLifecycle.test.ts`

### Secondary (MEDIUM confidence)
- `github.com/jakearchibald/idb` — `DBSchema` & sequential `oldVersion` `upgrade` callback patterns (cross-checked against `web/node_modules/idb/build/entry.d.ts`)
- `github.com/pieroxy/lz-string` — `compressToEncodedURIComponent` / `decompressFromEncodedURIComponent` (cross-checked against `web/node_modules/lz-string/libs/lz-string.js`)
- `developer.mozilla.org` & `developer.chrome.com/docs/web-platform/page-lifecycle-api` — `QuotaExceededError`, `pagehide`, `visibilitychange`, and `IDBTransaction.commit()`

### Tertiary (LOW confidence)
- Cross-browser URL length behavior (`<= 4096` practical ceiling per D-12) — general web platform guidance rather than a fixed HTML spec cap.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — `idb@8.0.4` already installed, `lz-string@1.5.0` verified in `node_modules` and `npm view` (note `[SUS]` `unknown-downloads` telemetry flag requires `checkpoint:human-verify` gate)
- Architecture: HIGH — all state schemas (`WorkspaceProjectState_v1`, `StudioPreset`) and integration points (`sessionRecovery.ts`, `mediaRegistry.ts`, `useStudioStore.ts`, `App.tsx`, `PresetsPanel.tsx`, `Header.tsx`) directly inspected
- Pitfalls: HIGH — uncovered concrete codebase bugs (`clearSession` `.clear()`, `grainradTransform.test.ts:240`, 10Hz playback ticks resetting autosave, `restoreWorkspaceState` stale media, `lz-string` `null` return vs `.d.ts`)

**Research date:** 2026-12-08
**Valid until:** 2027-01-07 (stable browser APIs and pinned dependencies)
