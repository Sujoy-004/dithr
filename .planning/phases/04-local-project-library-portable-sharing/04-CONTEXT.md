# Phase 4: Local Project Library & Portable Sharing - Context

**Gathered:** 2026-12-08
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 4 delivers durable local project management and zero-server portable look sharing for Dithr, while preserving anonymous access, the $0/month operating target, and the existing Studio UI layout.

It delivers:
1. **Named Local Projects in IndexedDB (`PERSIST-01`):** Create, open, rename, duplicate, and delete named projects stored in IndexedDB (`idb`) with automatic schema version migrations and explicit media ownership/reference tracking.
2. **Durable, Non-Blocking Debounced Autosave (`PERSIST-02`):** Automatic debounced persistence of active project modifications to IndexedDB without interrupting GPU rendering, tracking dirty media separately from state changes and protecting against stale async writes, quota exhaustion, and recovery-snapshot overwrites.
3. **Versioned JSON Preset Import/Export (`PERSIST-05`):** Export and import standalone, versioned JSON preset files (`StudioPreset`) for portable visual configurations (shader stacks, parameters, tone/processing, and custom ASCII ramps) without an account, remaining backwards-compatible with existing preset JSON.
4. **Compressed Serverless Recipe URL Sharing (`PERSIST-03`):** Share and load portable visual recipes via compressed URL hash strings (`#recipe=...` using `lz-string`) reusing the canonical `StudioPreset` schema, with zero server dependency, no embedded user media/layers/timelines, and a JSON export fallback when exceeding safe URL length limits.

**Out of scope / Deferred:**
- **Neon Serverless PostgreSQL cloud sync (`PERSIST-04`):** Deferred to a future milestone (v2.1+) until anonymous/authenticated identity, SQL schema (`projects` table), and media-vs-recipe sync are resolved.
- **Embeddable web component (`PERSIST-06`):** Deferred to v2.1 or later.
- **Preset marketplace & social/community platform:** Removed from scope (no user profiles, public galleries, likes, comments, or moderation).

</domain>

<decisions>
## Implementation Decisions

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

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project Scope & Requirements
- `.planning/PROJECT.md` — Product principles ($0/month, anonymous access, no UI redesign) and Phase 4 scope decision.
- `.planning/REQUIREMENTS.md` — `PERSIST-01`, `PERSIST-02`, `PERSIST-03`, `PERSIST-05` definitions; deferred (`PERSIST-04`, `PERSIST-06`) and removed (marketplace) boundaries.
- `.planning/ROADMAP.md` — Phase 4 goal, requirements, and success criteria.

### Existing Persistence, State & Preset Code
- `web/src/services/sessionRecovery.ts` — Existing `idb` database (`dithr_cache_db`), `media_blobs` store, `isQuotaError`, `runStartupJanitor()`, and `sessionStorage` recovery.
- `web/src/store/mediaRegistry.ts` — In-memory `Blob` and Object URL registry keyed by `mediaId` UUID, `getActiveMediaMap`, `pruneUnreferencedMedia`.
- `web/src/types/workspace.ts` — Canonical `WorkspaceProjectState_v1` serializable project schema.
- `web/src/types/studio.ts` — Canonical `StudioPreset` interface for portable visual recipes.
- `web/src/store/useStudioStore.ts` — Zustand store, `getCurrentWorkspaceState`, `restoreWorkspaceState`, `normalizePreset`, `materializeStack`, `snapshotFromState`, `importCustomPresets`, `exportCustomPresets`.
- `web/src/components/panels/PresetsPanel.tsx` — Existing preset UI with JSON import/export buttons.
- `web/src/App.tsx` — Existing `useStudioStore` autosave subscription, `hasRecoverableSession()`, and `setErrorBanner` quota/missing-media handling.
- `web/vite.config.ts` — MPA Vite entrypoints (`index.html`, `studio/index.html`, `404.html`).

### Prior Phase Context
- `.planning/phases/03-creative-workspace-export-studio/03-CONTEXT.md` — `D-03`/`D-04` crash recovery and `D-22` `WorkspaceProjectState_v1` schema contract.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `sessionRecovery.ts`: Provides `getDb()`, `isQuotaError()`, `media_blobs` IndexedDB store, and `missingMediaIds` recovery reporting.
- `mediaRegistry.ts`: Keeps `Blob`s out of Zustand/`structuredClone` history snapshots; tracks live `mediaId -> Blob` and Object URLs.
- `WorkspaceProjectState_v1` (`web/src/types/workspace.ts`): Complete typed, versioned project state ready for IndexedDB `projects` storage.
- `StudioPreset` + `normalizePreset` + `materializeStack` + `snapshotFromState`: Existing preset serialization, parameter defaulting/clamping, and JSON import/export in `useStudioStore.ts` and `PresetsPanel.tsx`.

### Established Patterns
- Single Zustand store (`useStudioStore`) with `getCurrentWorkspaceState()` / `restoreWorkspaceState()` for snapshot hydration.
- Non-blocking `setErrorBanner` notifications in `App.tsx` for storage quota and missing-media recovery.
- Monochrome Grainrad UI tokens and existing `PresetsPanel` controls.

### Integration Points
- `sessionRecovery.ts` / shared DB layer: Upgrade `dithr_cache_db` to v2 with `projects` store and project-aware janitor.
- `App.tsx`: Coordinate permanent project autosave (with dirty-media tracking and sequence guard) alongside crash recovery hydration.
- `useStudioStore.ts`: Add active project state (`currentProjectId`, project CRUD actions), versioned preset export/import, and `#recipe=` application action.
- `PresetsPanel.tsx` & Studio header: Add "Copy Recipe Link" / single-preset export and lightweight Project Library trigger.

</code_context>

<specifics>
## Specific Ideas

- **No UI redesign:** Reuse the existing Studio layout, `PresetsPanel`, and `setErrorBanner`; add only a minimal header trigger + modal/popover for project management and recipe link controls.
- **Architectural invariants:**
  1. 24-hour session janitor must never delete permanent project or active recovery media.
  2. Explicit media reference tracking prevents shared media loss on project duplication/deletion.
  3. Dirty media tracked separately from state changes — never rewrite unchanged `Blob`s on slider drags.
  4. Monotonic revision/sequence guard prevents stale async autosaves from overwriting newer state.
  5. Crash recovery and permanent projects remain independent; older recovery snapshots never silently overwrite newer saved projects.
  6. JSON presets and `#recipe=...` URLs contain visual configuration only (no user media, layers, or keyframes).
  7. 100% anonymous, $0/month operation with zero Neon or account dependencies.

</specifics>

<deferred>
## Deferred Ideas

### Future Milestones (v2.1 / v3+)
- **Neon Serverless PostgreSQL cloud sync (`PERSIST-04`):** Deferred until anonymous/authenticated identity, `projects` SQL schema, and media-vs-recipe sync are designed.
- **Embeddable web component (`PERSIST-06`):** Deferred to v2.1+ as a read-only `<dithr-embed>` player consuming the canonical recipe schema.

### Removed from Scope
- **Preset marketplace & social/community features:** User profiles, public galleries, likes, comments, and moderation are permanently removed from v2.0 scope.

</deferred>

---

*Phase: 04-Local Project Library & Portable Sharing*
