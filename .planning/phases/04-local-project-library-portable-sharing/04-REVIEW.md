---
phase: 04-local-project-library-portable-sharing
reviewed_range: 0b1d696..HEAD
reviewed_commits: [527dcd0, 632147c, 99a6a26, 60a1209, bb86e37, fd4c470, 3589eaf, 5638cba]
findings:
  critical: 0
  high: 0
  medium: 0
  low: 2
status: issues_found
---

# Phase 04 Code Review — Verification of 5638cba Fixes

## Prior findings verification

| ID | Verdict | Evidence (current code) |
|---|---|---|
| H-1 | FIXED | `autosaveCoordinator.ts:143-146` — queued `run()` re-checks `seq !== writeSeq` and live `currentProjectId` vs capture before any write; post-write sync re-guarded :156. |
| H-2 | FIXED | `presetSharing.ts:287` — `token.length > MAX_DECOMPRESSED_BYTES` returns null before `decompressFromEncodedURIComponent` (:291); post-decompress bound retained :296. |
| M-1 | FIXED | `projectStorage.ts:250-257` (saveProject) and :279-291 (renameProject) read existing record inside the same readwrite tx and derive `revision+1` from it. |
| M-2 | FIXED | `presetSharing.ts:75-101,115-118` — per-field ranges for every numeric default in `store/defaults.ts` (tone/ascii/processing/postProcessing), clamped via `clampNumber`. |
| M-3 | FIXED | `autosaveCoordinator.ts:231-232` immediate `saveSession` on signature change when dirty media present; :247 pagehide always attempts snapshot (+ :133 in performAutosaveNow). |
| M-4 | FIXED | `App.tsx:95,104` defers `#recipe=` while recovery prompt pending, applied on resolve :197-199/:206-208; decode+apply wrapped in try/catch :31-36. |
| M-5 | FIXED | `useStudioStore.ts:938-942` — `refreshProjects` try/catch sets `projectSaveStatus: 'error'`. |
| M-6 | FIXED | `PresetsPanel.tsx:59-63` — `await clipboard.writeText`, `flash('Copied…')` only inside try after await; catch flashes unavailable. (See NEW-1 for residual edge.) |
| L-1 | FIXED | `presetSharing.ts:233-234` — envelope accepted only when `version === PRESET_SCHEMA_VERSION` (1); v2 envelope has no name/stack so `isPresetLike` fallback (:239) does not admit it. |
| L-2 | FIXED | `sessionRecovery.ts:62-66` `blocked()` warns; :75 `dbPromise = null` on open failure allows retry. |
| L-3 | FIXED | `projectStorage.ts:347-370` — sweep restricted to `ownedIds`/claimants of deleted id; kept blobs have id stripped from `projectIds` :363-366. |
| L-4 | FIXED | `hooks/useFocusTrap.ts` (initial focus :27-29, Tab trap :31-44, restore :49) wired in both modals: `ProjectLibraryModal.tsx:33`, `RecoveryPromptModal.tsx:30`, refs attached to dialog elements. |
| L-5 | FIXED | `presetSharing.ts:251-267` `basePath` param normalized into URL; `PresetsPanel.tsx:53-54` passes `location.pathname`. (See NEW-2.) |

All 13 prior findings verified FIXED; no INCOMPLETE items.

## New findings (introduced by 5638cba)

### NEW-1 — low — False "Copied recipe link" when Clipboard API absent
- `web/src/components/panels/PresetsPanel.tsx:59`
- Evidence: `await navigator.clipboard?.writeText(result.url)` — when `navigator.clipboard` is undefined (insecure context / unsupported browser) the optional chain resolves `undefined`, no throw, so the "Copied recipe link" flash fires although nothing was copied. The M-6 fix still claims success on this path.
- Suggested fix: `if (!navigator.clipboard) throw new Error('clipboard unavailable')` inside the try, or check the awaited result before flashing.

### NEW-2 — low — Recipe URL breaks when pathname is a file (e.g. index.html)
- `web/src/components/panels/PresetsPanel.tsx:53` + `web/src/services/presetSharing.ts:265-267`
- Evidence: the full `location.pathname` is passed as `basePath`; normalization strips outer slashes and appends a trailing `/`, so pathname `/studio/index.html` yields `…/studio/index.html/#recipe=…` — a non-directory path static hosts typically 404.
- Suggested fix: in `encodeRecipeUrl`, drop a trailing filename segment (e.g. `index.html`) from `basePath` before normalizing, treating pathname as file-or-directory.
