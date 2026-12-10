---
phase: 04-local-project-library-portable-sharing
verified: 2026-12-10
status: passed
score: 4/4 success criteria verified
---

# Phase 04 Verification — Local Project Library & Portable Sharing

Verified from code evidence at HEAD (`f5e5714`), not from SUMMARY claims.
SUMMARY claims were spot-checked against the current code; one stale claim
noted: 04-03-SUMMARY says the envelope gate is `version <= 1`, but review fix
L-1 tightened it to `version === 1` (`presetSharing.ts:231-237`) — the code
behavior (future envelopes rejected, legacy arrays accepted) is what the
04-03 plan must-have requires, so this is not a gap.

Recent fix commits re-checked against current code and found intact:
`5638cba` (H-1 revalidation `autosaveCoordinator.ts:143-146`, H-2 pre-decompress
bound `presetSharing.ts:287`, M-1 in-tx revision reads
`projectStorage.ts:250-257,279-291`, M-3 immediate dirty-media snapshot
`autosaveCoordinator.ts:231-232,247`, M-4 recipe deferral `App.tsx:95,104`)
and `f5e5714` (NEW-1 clipboard-absent guard `PresetsPanel.tsx:71-72`, NEW-2
pathname-directory derivation `PresetsPanel.tsx:55-63`). See
`04-REVIEW-DISPOSITION.md` — its dispositions match the current code.

Test execution in this sandbox: the prescribed vitest run fails to start the
forks pool (`spawn EPERM`, 4 errors, no tests run). One `--pool=threads`
attempt (the executors' documented sandbox workaround) ran but jsdom is not
applied under threads here (`ReferenceError: document is not defined`,
23 passed / 32 failed of 55) — an environment limitation, not code failures.
Verdicts below therefore rest on direct code reading plus the existing test
files' asserted scenarios (11 projectStorage, 16 sessionRecovery, 11
autosaveCoordinator, 17 presetSharing, 7 projectLibraryUI, 13
workspaceIntegration tests present), not on a fresh green run.

## Criterion 1 — IndexedDB project CRUD, migrations, media refs, 24h janitor

**TRUE** (PERSIST-01; 04-01-PLAN must-haves).

- DB v2 + migration: `DB_VERSION = 2` (`sessionRecovery.ts:20`);
  `upgradeDithrDb` sequentially creates `media_blobs` (`oldVersion < 1`) then
  `projects` + `by-updatedAt` index (`oldVersion < 2`)
  (`sessionRecovery.ts:32-40`, schema `workspace.ts:125-136`);
  `blocking()` closes/resets stale handles (`sessionRecovery.ts:57-61`) and
  `blocked()` warns (`:62-67`); failed open resets `dbPromise` for retry (`:75`).
- CRUD: `listProjects` sorted by `updatedAt` desc (`projectStorage.ts:106-119`),
  `createProject` (`:227-235`), `saveProject` reading revision inside the write
  tx (`:237-267`), `renameProject` (`:269-307`), `duplicateProject` fresh
  id/revision 1 (`:309-320`), `deleteProject` (`:322-377`).
  Store actions `createNewProject/openProject/renameProjectById/
  duplicateProjectById/deleteProjectById` (`useStudioStore.ts:944-1063`);
  open applies identity in the same `set()` as restore via `projectMeta`
  spread (`useStudioStore.ts:871-894`, called at `:1001-1007`), clears history
  and root media (`:995-998`, `:853-869`).
- Explicit media reference tracking: bidirectional
  `LocalProjectRecord.mediaIds` (`workspace.ts:115-123`) /
  `CachedMediaBlob.projectIds` (`:105-112`), merged inside single
  `['projects','media_blobs']` readwrite transactions with dedup `Set`
  (`projectStorage.ts:140-177,193,250`); delete sweeps only blobs the project
  owned and strips its id from kept blobs (`:347-371`).
- 24h janitor protecting permanent assets: `MAX_BLOB_AGE_MS` 24h
  (`sessionRecovery.ts:23`); `runStartupJanitor` skips any id in
  `collectProtectedMediaIds` — permanent projects' `mediaIds` + layer ids plus
  active recovery snapshot (`:341-362,408-426`); `clearSession` never calls
  `.clear()` when the projects store exists (`:388-397`) and fails closed if
  projects cannot be read (`:347-350`). Second janitor pass returns 0 by
  construction (rows already deleted).
- UI: Header trigger + `ProjectLibraryModal` create/open/rename/duplicate/
  two-step delete with `aria-busy`, `maxLength={80}`, whitespace rejection
  (`ProjectLibraryModal.tsx:52-58,68-73,114,176-198,201-240`), mounted in
  `App.tsx:251`. Deleting the active project clears the matching recovery
  snapshot and resets identity to null/'Untitled Project'/0/'idle'
  (`useStudioStore.ts:1041-1062`).
- No server/auth in scope files: no `fetch`/XHR/WebSocket/`sendBeacon` in
  `projectStorage.ts` or `presetSharing.ts` (grep: no matches).

## Criterion 2 — Debounced autosave, dirty media, stale-write/quota/recovery guards

**TRUE** (PERSIST-02; 04-02-PLAN must-haves).

- Debounce: `AUTOSAVE_DEBOUNCE_MS = 1000` (`autosaveCoordinator.ts:24`),
  scheduled on signature change (`:103-111,223-238`); started in `App.tsx:125`.
  Signature excludes `playbackTime`/`timeline.currentTimeMs` (timeline reduced
  to duration/fps/isLooping, `:78-84`) and strips ephemeral `blob:` URLs
  (`mediaSource` normalized to durable metadata, `:48-56`), so 10Hz ticks
  neither trigger nor starve saves.
- Dirty media separate from state: `dirtyMediaIds` set with
  `markMediaDirty/isMediaDirty/getDirtyMediaMap/clearDirtyMediaIds`
  (`mediaRegistry.ts:13,70-95`); only fresh uploads register dirty
  (`useStudioStore.ts:1827`, `{ dirty: true }`), hydration registers clean
  (`:684`); autosave writes only `getDirtyMediaMap()` (`:129,149-150`) and
  clears exactly the captured batch after commit (`:153`; store `:905`).
- Stale-write protection: monotonic `writeSeq` + serialized `writeQueue`
  (`autosaveCoordinator.ts:28-29,128,191`); queued runs revalidate seq and
  live project id before writing (H-1 fix, `:143-146`), post-write sync
  re-guarded (`:156`); project switch/delete bumps `writeSeq` (`:216-218`)
  and hydration/project-change resyncs baseline without scheduling
  (`:209-221`, `useStudioStore.ts:1013-1016`), preventing spurious writes and
  revision bumps on open. Empty-workspace guard returns before any
  `saveSession`/write when `currentProjectId` is null and workspace is empty
  (`:119-126`).
- Quota: `isQuotaError` (`sessionRecovery.ts:121-130`); save failures return
  `{ ok:false, quotaExceeded:true }` without throwing (`projectStorage.ts:179-184`);
  coordinator sets `'error'` status and a non-destructive banner, leaving the
  stack/timeline intact (`autosaveCoordinator.ts:169-187`); immediate
  `saveSession` on dirty-media signature change and on pagehide shrink the
  unload window (M-3, `:231-232,241-254`, documented best-effort `:11-16`).
- Recovery-snapshot precedence: `reconcileRecoveryWithProject` returns
  `discard_stale` only for the same project when the saved revision/timestamp
  is at least as new, otherwise `prompt` (`sessionRecovery.ts:315-332`);
  `App.tsx:90-98` prompts or silently clears stale snapshots;
  `handleRestoreSession` reconciles identity atomically — matched project →
  saved identity, unrelated snapshot → null/idle (`App.tsx:150-166`) — and
  schedules a save only when restored edits differ from the saved project
  (`:188-194`). `RecoveryPromptModal` clarifies unsaved-vs-saved copy with
  semantic tokens (`RecoveryPromptModal.tsx:69-87`).

## Criterion 3 — Versioned JSON preset export/import, legacy compatible

**TRUE** (PERSIST-05; 04-03-PLAN must-haves).

- Envelope: `VersionedPresetEnvelope_v1 { schema:'dithr-preset', version:1 }`
  (`types/studio.ts:149-154`); `serializePresetsEnvelope` emits it and strips
  `builtIn` (`presetSharing.ts:207-220`). Payload is visual-only by
  construction: `sanitizeAndNormalizePreset` rebuilds exactly
  stack/tone/ascii/processing/postProcessing/optional studioTheme
  (`:194-204`) — no media, layers, or timelines keys exist to leak; ascii
  includes `rampPreset` validation and `customChars` capped at 256
  (`:182-186`).
- Import/back-compat: `extractPresetCandidates` accepts legacy bare
  `StudioPreset[]` (`:229`), v1 envelopes (`:231-237`), and single preset
  objects (`:239`); malformed JSON/future versions yield `[]` (`:226-228,241`).
  Store `importCustomPresets` sanitizes, merges idempotently by id
  (`useStudioStore.ts:1522-1537`), and returns 0 before touching state on
  invalid input (`:1526`); panel flashes "No valid presets found" (`:253`).
  Export paths: `exportCustomPresets`/`exportSinglePreset`
  (`useStudioStore.ts:1539-1553`), panel download buttons
  (`PresetsPanel.tsx:41-48,94-101,224-256`). No account or network involved.
- Hardening carried by the fix commits: allow-list rebuild (no blind spread,
  `:104-133`), unknown effects skipped + `vhs→crtVhs` canonicalized
  (`:45-47,141-143`), per-field numeric clamps (`:75-101,115-121`) and
  registry-range parameter clamps (`:148-165`).

## Criterion 4 — Compressed `#recipe=` URL sharing, zero server, JSON fallback

**TRUE** (PERSIST-03; 04-03-PLAN must-haves).

- Codec: `encodeRecipeUrl` compresses one sanitized envelope via lz-string
  `compressToEncodedURIComponent` into `<origin><base>/#recipe=...`
  (`presetSharing.ts:251-274`); `MAX_RECIPE_URL_LENGTH = 4096` measured on the
  full URL string (`:34,268-273`, JS length = UTF-16 code units).
  `decodeRecipeFromHash` bounds token length before decompression (H-2,
  `:287`) and payload after (`:296`, 256 KiB), returns null on
  empty/corrupt/null decompress (`:277-301`); empty stack `[]` survives
  sanitize (`:135-136`).
- No embedded media/layers/timelines: the encoded payload is the same
  visual-only envelope (`:259-264`); `applyRecipePreset` changes only the
  active layer's stack + tone/ascii/processing/postProcessing/studioTheme and
  explicitly never touches mediaId/mediaSource/mediaUrl/timeline
  (`useStudioStore.ts:1555-1583`).
- JSON fallback beyond safe length: panel sets the 4096 warning state with a
  one-click "Export Preset JSON" button when `!result.ok`
  (`PresetsPanel.tsx:64-81,269-284`); clipboard is awaited and required to
  exist before any success claim (NEW-1, `:69-76`); recipe base path derives
  the directory from `location.pathname`, stripping file segments (NEW-2,
  `:55-63`).
- Hydration: `App.tsx:27-44` decodes/applies with try/catch and shows the
  non-destructive "Recipe link could not be loaded" banner; applied after
  startup recovery reconciliation (`:104`), deferred while a recovery prompt
  is pending (M-4, `:94-95,197-210`), and re-applied on `hashchange`
  (`:127-131`). Zero server: pure local codec, no fetch in the service.

## Requirement traceability

| Requirement | Verdict | Key evidence |
|---|---|---|
| PERSIST-01 | TRUE | `projectStorage.ts:106-377`; `sessionRecovery.ts:20,32-40,341-426`; `useStudioStore.ts:944-1063`; `ProjectLibraryModal.tsx:111-240` |
| PERSIST-02 | TRUE | `autosaveCoordinator.ts:24,66-111,128-193,209-254`; `mediaRegistry.ts:13,70-95`; `sessionRecovery.ts:315-332`; `App.tsx:90-104,150-194` |
| PERSIST-05 | TRUE | `presetSharing.ts:178-242`; `types/studio.ts:149-154`; `useStudioStore.ts:1522-1553`; `PresetsPanel.tsx:41-48,243-256` |
| PERSIST-03 | TRUE | `presetSharing.ts:251-302`; `useStudioStore.ts:1555-1583`; `PresetsPanel.tsx:50-92,269-284`; `App.tsx:27-44,95-131` |

Out of scope and correctly absent: PERSIST-04 (cloud sync) and PERSIST-06
(embed component) — no backend/account code in the verified files.

## Gaps

None. No must-have from 04-01/04-02/04-03 frontmatter was found false in code.

## Human verification (non-blocking notes)

Code-verified, but jsdom/sandbox cannot prove these end-to-end in a real
browser; suggest a quick manual pass, they do not block `passed`:

1. Real IndexedDB v1→v2 upgrade against a pre-existing `dithr_cache_db` from
   Phase 03, plus cross-tab `blocking` behavior when two tabs hold the DB.
2. Real quota exhaustion (near-full disk profile) — banner preserves the
   stack/timeline and editing continues.
3. Pagehide/visibility flush durability in the final debounce window
   (documented best-effort at `autosaveCoordinator.ts:11-16`).
4. Clipboard permission grant/deny and opening a copied `#recipe=` link in a
   second browser profile (media intentionally not carried over).
5. Re-run the unit suites outside this sandbox (forks pool) to convert the
   code-evidence verdict into a fresh green test run; jsdom under
   `--pool=threads` here lacks `document`.
