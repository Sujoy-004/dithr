---
phase: 04-local-project-library-portable-sharing
reviewed_range: 0b1d696..HEAD
reviewed_commits: [527dcd0, 632147c, 99a6a26, 60a1209, bb86e37, fd4c470, 3589eaf]
reviewed_files:
  - web/src/services/projectStorage.ts
  - web/src/services/sessionRecovery.ts
  - web/src/services/autosaveCoordinator.ts
  - web/src/services/presetSharing.ts
  - web/src/store/useStudioStore.ts (changed hunks only)
  - web/src/store/mediaRegistry.ts
  - web/src/App.tsx
  - web/src/components/modals/ProjectLibraryModal.tsx
  - web/src/components/modals/RecoveryPromptModal.tsx
  - web/src/components/layout/Header.tsx
  - web/src/components/panels/PresetsPanel.tsx
  - web/src/types/workspace.ts
  - web/src/types/studio.ts
findings:
  critical: 0
  high: 2
  medium: 6
  low: 5
status: issues_found
---

# Phase 04 Code Review — Local Project Library & Portable Sharing

Scope: `git diff 0b1d696..HEAD` (phase commits 527dcd0, 632147c, 99a6a26, 60a1209, bb86e37, fd4c470, 3589eaf). Method: per-commit `git show --stat`/hunks and targeted greps in current code; SUMMARY claims spot-checked, not trusted. `useStudioStore.ts` inspected via diff hunks only. No code edited.

Verified sound (no finding): sequential v1→v2 upgrade order in `upgradeDithrDb` (sessionRecovery, media_blobs before projects+index, idempotent `contains` guards); single [`projects`,`media_blobs`] transaction in `putProjectWithMedia`/`deleteProject`; janitor/clearSession skip protected ids when the projects read succeeds; preset allow-list rebuilt from defaults/registry key sets (no input-key copying → no `__proto__` pollution via JSON.parse outputs), unknown effects skipped, stack params clamped to registry schema, blendMode/rampPreset/studioTheme enum-gated, intensity clamped 0–1, customChars ≤256, stack ≤32; `reconcileRecoveryWithProject` discard_stale only for same project with revision **and** updatedAt at least as new; empty-workspace guard present before `saveSession`/writeSeq increment.

## Critical

None.

## High

### H-1 — Queued autosave still executes after delete/switch; stale writes resurrect deleted projects and duplicate-create (04-02)
- **Location:** `web/src/services/autosaveCoordinator.ts:121-135,175`; `web/src/store/useStudioStore.ts:908` (`markProjectSynced`)
- **Evidence:** `performAutosaveNow` captures `seq`, snapshot and `projectIdAtCapture` synchronously, then defers the actual write via `writeQueue.then(run,run)`. The subscription's `writeSeq += 1` on project change (and delete) only suppresses the later `markProjectSynced` (`seq === writeSeq` check at :140) — the already-queued `run` still calls `saveProject(projectIdAtCapture, snapshot, …)`. `saveProject` (projectStorage.ts:232) treats a missing record as revision 0+1 and re-creates it, so deleting the active project with a write queued/in-flight resurrects it in IndexedDB. Same capture-before-queue flaw: two concurrent calls while `currentProjectId === null` both capture null and both `createProject` → two durable records, only the last synced. This contradicts 04-02 SUMMARY ("invalidation prevents resurrection"; "serialized queue prevents stale overwrites") — the summary's own deviation notes the null-create case but frames the queue+guard as sufficient; it is not, because the guard is after the write, not before it.
- **Fix:** Re-check at run time inside `run`: abort if `seq !== writeSeq`, if `projectIdAtCapture !== null` and that project no longer exists / is not current, or if `projectIdAtCapture === null` and store now has a currentProjectId. Ideally make `saveProject` refuse to create when `existing === null` for a non-null id (separate create path only).

### H-2 — Decompressed-size limit checked only after full decompression (04-03)
- **Location:** `web/src/services/presetSharing.ts:239-244`
- **Evidence:** `LZString.decompressFromEncodedURIComponent(token)` fully materializes the string before `decompressed.length > MAX_DECOMPRESSED_BYTES` is tested. A hostile `#recipe=` link forces arbitrary-size allocation/CPU before rejection. 04-03 SUMMARY claims the limit is "checked before JSON.parse" (true) but implies pre-parse DoS protection; the expensive step is the decompression itself.
- **Fix:** Reject tokens whose compressed length implies an over-limit payload before decompressing (bound token length, e.g. reject `token.length > ~MAX_DECOMPRESSED_BYTES` as a conservative ceiling, or stream/limit in the decoder), then keep the post-check as defense in depth.

## Medium

### M-1 — Revision computed outside the write transaction; concurrent saves/renames can increment identically and stale-overwrite
- **Location:** `web/src/services/projectStorage.ts:232-236` (`saveProject`), `:248-261` (`renameProject`)
- **Evidence:** Both read the existing record (separate readonly tx via `getProject`) to derive `revision+1` / `createdAt`, then `putProjectWithMedia`/a new tx writes blindly. Coordinator serialization covers one tab's autosaves, but rename-vs-autosave and cross-tab writers race: both compute N+1, last writer wins regardless of recency, and `reconcileRecoveryWithProject`'s revision comparison can then misjudge staleness.
- **Fix:** Read existing revision inside the same readwrite tx that puts the record; optionally guard with expected-revision compare.

### M-2 — Settings sections sanitized for type/finiteness but never range-clamped
- **Location:** `web/src/services/presetSharing.ts:71-84` (`sanitizeSection`), used at :156-159 for tone/ascii/processing/postProcessing
- **Evidence:** Numeric fields accept any finite number (e.g. 1e9, −999) from untrusted JSON/recipe input. Only stack `parameters`/`intensity` are clamped to registry ranges. 04-03 SUMMARY's "registry-range parameter clamping" claim holds for stack passes only. Downstream shader/UI consumers may receive out-of-domain values (visual corruption, possible NaN propagation).
- **Fix:** Add per-field range tables for tone/ascii/processing/postProcessing (mirroring existing UI slider bounds) and clamp in `sanitizeSection`.

### M-3 — pagehide/visibility flush cannot actually persist; last-second edits and new media are losable
- **Location:** `web/src/services/autosaveCoordinator.ts:126,214-221`
- **Evidence:** `handlePageHide` fires `void flushPendingAutosave()` → async IDB writes the browser is free to kill on unload; the immediate `saveSession` at :126 is also `void`ed/async and only runs once the 1s debounce fires. Edits (especially a fresh upload within the debounce window, blob still only in memory/dirty) made just before tab close/navigation have no durable copy. There is no synchronous fallback (sessionStorage holds state but not the new blob).
- **Fix:** Document as best-effort, or persist the recovery snapshot synchronously to sessionStorage on pagehide and start blob writes on every dirty-media registration (not only at debounce); at minimum fire `saveSession` immediately on dirty-media changes rather than waiting for the debounce timer.

### M-4 — App startup: recipe applied while recovery prompt is pending; early rejection silently drops the recipe
- **Location:** `web/src/App.tsx:76-96` (startup effect), `:27-45` (`applyHashRecipe`)
- **Evidence:** After `loadSession`/`getProject`, a `prompt` decision opens the modal but execution falls through to `applyHashRecipe(window.location.hash)` — the recipe mutates the blank workspace before the user chooses Restore/Discard, and a later Restore overwrites it (or Discard leaves a recipe the user never confirmed). The async IIFE has no try/catch: any rejection from `loadSession`/`clearSession` skips `applyHashRecipe` with no banner. Cancellation flag covers unmount correctly, but not these paths.
- **Fix:** Apply the hash recipe only after the recovery decision is resolved (or queue it and apply on modal close); wrap the IIFE body in try/catch/finally so recipe handling and the corrupt-link banner always run.

### M-5 — `collectProtectedMediaIds` fails open when the projects store is unreadable
- **Location:** `web/src/services/sessionRecovery.ts:334-352`
- **Evidence:** The `getAll()` over `projects` is wrapped in try/catch that "falls through to recovery ids" — i.e. on read failure the protected set shrinks to recovery-only, and janitor/clearSession/delete paths may then evict permanent-project media. Protection must fail closed.
- **Fix:** On projects-read failure, abort the purge (throw / return a sentinel that callers treat as "delete nothing").

### M-6 — "Copied recipe link" shown even when clipboard write fails or is unavailable
- **Location:** `web/src/components/panels/PresetsPanel.tsx:56-60`
- **Evidence:** `navigator.clipboard?.writeText(...).catch(() => undefined)` is fire-and-forget, then `flash('Copied recipe link')` runs unconditionally. In insecure contexts / denied permissions the user believes a link was copied when it was not (and no fallback is offered for the ≤4096 case).
- **Fix:** Await the write; on failure show the recipe-warning/JSON-export fallback (or select-and-copy fallback) instead of the success message.

## Low

### L-1 — `markProjectSynced` leaves stale list fields and stamps "saved" over newer edits
- **Location:** `web/src/store/useStudioStore.ts:908-930`
- **Evidence:** For an existing project only `revision`/`updatedAt` are patched (name/layerCount/mediaIds go stale until `refreshProjects`); for a new project `createdAt = updatedAt` and name is read from current state at completion time, not capture time. It also unconditionally sets `currentProjectId`/`projectSaveStatus:'saved'` at completion — if the user edited during the await, status claims saved for a state that includes unsaved changes (the pending debounce will re-save, but the badge is wrong meanwhile).
- **Fix:** Patch full list-item fields from the saved record; only mark saved when store signature still matches the captured snapshot.

### L-2 — `blocking()` handling incomplete; failed open is cached forever
- **Location:** `web/src/services/sessionRecovery.ts:50-75`
- **Evidence:** `blocking` closes/resets handles (good) but there is no `blocked` callback — an upgrade blocked by another tab leaves `openDB` pending indefinitely, stalling the autosave queue behind it. Separately, the `.catch(...)` returning null leaves `dbPromise` permanently resolved-null, so a transient open failure disables persistence for the whole session with only a console warning.
- **Fix:** Add `blocked` logging/timeout; clear `dbPromise` in the catch so a later call can retry.

### L-3 — `deleteProject` never removes the deleted id from surviving blobs' `projectIds`; sweeps all ownerless blobs
- **Location:** `web/src/services/projectStorage.ts:320-331`
- **Evidence:** Shared blobs kept after deletion retain the dead project id in `projectIds` (dangling ref; harmless today because protection is recomputed from project rows, but it defeats `projectIds` as a source of truth). Also `belonged` matches any blob with empty/missing `projectIds`, so deleting any project sweeps every ownerless blob in the DB (recovery-referenced ones are protected, others are not checked against live workspace layers beyond the snapshot).
- **Fix:** In the same tx, strip the deleted id from kept blobs' `projectIds`; restrict ownerless sweep to ids in the target's owned set.

### L-4 — Modals declare `aria-modal` without focus trap, initial focus, or focus restoration
- **Location:** `web/src/components/modals/ProjectLibraryModal.tsx:87-88`; `web/src/components/modals/RecoveryPromptModal.tsx:52-53`
- **Evidence:** Both set `role="dialog" aria-modal="true"` but neither moves focus into the dialog on open (ProjectLibraryModal auto-focuses only rename/delete-confirm controls), traps Tab, or restores focus to the trigger on close. Background remains tabbable — an accessibility regression for the new modal (recovery pattern pre-existed). Keyboard Escape/backdrop handling is otherwise present.
- **Fix:** Focus first focusable element (or dialog) on open, trap Tab within, restore focus to Header trigger / invoker on close.

### L-5 — Misc: hardcoded recipe path; unhandled `refreshProjects()` rejection; loose version gate
- **Locations:** `web/src/services/presetSharing.ts:219` (URL hardcoded to `/studio/#recipe=`, wrong if deployed under another base path); `web/src/store/useStudioStore.ts:930-932` (`refreshProjects` awaits `listProjects()` which rethrows quota errors, and App calls it with `void` → unhandled rejection); `web/src/services/presetSharing.ts:195-203` (`version <= 1` accepts 0/negative/fractional versions).
- **Fix:** Derive base path from `import.meta.env.BASE_URL`/`location.pathname`; catch in `refreshProjects` (set error status); require `version === 1` (or integer ≥0 and ≤1).

## Summary-vs-code spot-checks

- 04-01: migration order, dual-store tx, protected-media union, atomic identity-in-same-set — confirmed by grep/hunks. Deviation note (duplicate/delete logic pre-verified) confirmed at projectStorage.ts:283-331.
- 04-02: dirty-only uploads (`loadMediaFile` `{dirty:true}` at useStudioStore.ts:1816; hydration at :684 correctly non-dirty), empty-workspace guard, reconcile branches — confirmed. WriteSeq/resurrection and null-create claims — **refuted** (H-1). "pagehide flush" — overstated (M-3).
- 04-03: allow-list construction, enum validation, stack clamping, 4096 ceiling on encode — confirmed. "256 KiB checked before parse" — literally true, materially misleading (H-2). Section clamping claimed more broadly than implemented (M-2).

Counts: Critical 0 · High 2 · Medium 6 · Low 5 · Total 13. Status: **issues_found**.
