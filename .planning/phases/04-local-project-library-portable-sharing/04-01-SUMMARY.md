---
phase: 04-local-project-library-portable-sharing
plan: 01
subsystem: local-project-library
tags: [indexeddb, idb, project-library, zustand, vitest, rtl]
requires:
  - phase: 03-creative-workspace-export-studio
    provides: WorkspaceProjectState_v1 schema, sessionStorage crash recovery (sessionRecovery), mediaRegistry, useStudioStore workspace actions
provides:
  - dithr_cache_db v2 IndexedDB schema with projects store (by-updatedAt index) alongside media_blobs via sequential oldVersion migration (PERSIST-01, D-01)
  - projectStorage service: atomic dual-store CRUD with bidirectional LocalProjectRecord.mediaIds <-> CachedMediaBlob.projectIds reference tracking (D-02)
  - Hardened runStartupJanitor()/clearSession() that never delete media referenced by permanent projects or active recovery snapshots (D-03)
  - Zustand project lifecycle actions (createNewProject/openProject/renameProjectById/duplicateProjectById/deleteProjectById) with atomic identity application
  - Header Project Library trigger (h-6, truncated name, Saved/Saving indicator) and Grainrad-semantic ProjectLibraryModal (create/open/rename/duplicate/delete)
affects:
  - 04-02 (autosave coordinator over project identity)
  - 04-03 (portable sharing / preset JSON export)
actuals:
  tokens: 0
  tasks: 3
  commits: 3
  plan_head_before: 0b1d696059ec10d1a158ea11002922eee4404f7b
  plan_head_after: 99a6a260009dc3c40307770ec93c583fe50f81fb
tech-stack:
  added: []
  patterns:
    - Sequential IndexedDB v2 migration in shared getDb() with blocking() handler closing stale handles for cross-tab upgrades
    - Single ['projects','media_blobs'] readwrite transactions for atomic media ownership; skip redundant media_blobs.put when blob already claims projectId; eager tx.commit?.() before tx.done
    - collectProtectedMediaIds() union (projects rows + recovery snapshot) gating all blob deletion paths
    - Atomic Zustand project switch: identity merged into the same set() as restoreWorkspaceState, setLastActiveProjectId before async media hydration
key-files:
  created:
    - web/src/services/projectStorage.ts
    - web/src/tests/projectStorage.test.ts
    - web/src/components/modals/ProjectLibraryModal.tsx
    - web/src/tests/projectLibraryUI.test.ts
  modified:
    - web/src/types/workspace.ts
    - web/src/services/sessionRecovery.ts
    - web/src/store/useStudioStore.ts
    - web/src/tests/sessionRecovery.test.ts
    - web/src/components/layout/Header.tsx
    - web/src/App.tsx
key-decisions:
  - "Upgrade dithr_cache_db in place to DB_VERSION=2 (D-01) with typed DithrDbSchema; projects metadata/state stored separately from media_blobs Blobs with explicit bidirectional reference tracking (D-02)"
  - "Harden janitor/clearSession so permanent-project and recovery-snapshot mediaIds are never deleted (D-03, one-way); clearSession uses .clear() only on legacy single-store v1 databases"
  - "Creating a project from an unsaved workspace preserves current stack/layers/media/history; opening or blank-creating detaches playback, clears registry/history and stale root media fields atomically with identity"
  - "ProjectLibraryModal uses semantic Grainrad tokens only (zero hex) with inline rename and inline two-step delete; empty create name defaults to 'Untitled Project'"
patterns-established:
  - "Never delete a media_blobs row whose id is in LocalProjectRecord.mediaIds/state layers of any remaining project or in readRecoveryMediaIds()"
  - "Project identity (currentProjectId/name/revision, projectSaveStatus:'saved') is applied in the same Zustand set() as restoreWorkspaceState(record.state, projectMeta) — never a separate set first"
  - "Deleting the active project resets identity and clears ACTIVE_PROJECT_STORAGE_KEY + matching sessionStorage snapshot so autosave cannot resurrect it"
requirements-completed: [PERSIST-01]
coverage: "projectStorage.test.ts 11/11 passed; sessionRecovery.test.ts 15/15 passed; projectLibraryUI.test.ts 7/7 passed; sibling workspaceIntegration + projectLibraryUI combined run 20/20 passed; npm --prefix web run build (tsc --noEmit && vite build) exited 0. Tests run with --pool=threads because the sandbox blocks Vitest forks-pool spawn (EPERM is sandbox infra, not a test failure)"
duration: ~25 min (across 3 task commits, interleaved reads)
completed: 2026-12-10
status: complete
---

# Phase 04 Plan 01: Local Project Library (IndexedDB v2, projectStorage, Header/Modal UI) Summary

**Delivered end-to-end local multi-project management in `dithr_cache_db` v2: typed schema and sequential migration, an atomic dual-store `projectStorage` service with bidirectional media reference tracking, hardened janitor/`clearSession` media-protection invariants, atomic Zustand project lifecycle actions, and a Grainrad-semantic Header trigger + ProjectLibraryModal — fulfilling PERSIST-01 (D-01/D-02/D-03) with no server, auth, or layout change.**

## Performance

- **Duration:** ~25 min across 3 task commits
- **Completed:** 2026-12-10
- **Tasks:** 3
- **Commits:** 527dcd0 (Task 1), 632147c (Task 2), 99a6a26 (Task 3)
- **Files modified:** 10 unique files (4 created, 6 modified)

## What Was Built

### Task 1 — Vertical tracer: schema → migration → projectStorage → store actions (527dcd0)
- `workspace.ts`: `LocalProjectRecord`, `DithrDbSchema` (media_blobs + projects with `by-updatedAt`), `projectId/projectRevision` on `WorkspaceProjectState_v1`, `projectIds` on `CachedMediaBlob`.
- `sessionRecovery.ts`: `DB_VERSION=2`, `PROJECTS_STORE`, exported `isQuotaError`/`readRecoveryMediaIds`, `upgrade(db, oldVersion)` creating `media_blobs`/`projects`+index, `blocking()` closing/resetting cached DB handles.
- `projectStorage.ts` (new): `listProjects/getProject/createProject/saveProject/renameProject/duplicateProject/deleteProject/loadProjectMedia` + last-active key helpers; single `['projects','media_blobs']` transactions, `projectIds` merge via `Set`, skip-put when already claiming, `tx.commit?.()` before `tx.done`, quota → `{ok:false, quotaExceeded:true}`.
- `useStudioStore.ts`: project identity state + lifecycle actions; `getCurrentWorkspaceState()` carries name/projectId/projectRevision; `restoreWorkspaceState(snapshot, projectMeta?)` merges identity into its single `set()` and clears root media/`clearSource()` when no media layer exists; `openProject` applies identity atomically and calls `setLastActiveProjectId` before `restoreSessionMedia`; create-from-unsaved preserves stack/layers/media/history; rename syncs active identity; delete clears matching recovery snapshot and resets active identity.
- `projectStorage.test.ts` (new): 9 tests incl. v1→v2 upgrade, idempotent re-save/skip-put, quota, preserve-on-create, atomic single-notification open, blank switch, rename sync, delete snapshot/identity cleanup.

### Task 2 — Janitor/clearSession hardening + duplicate/delete ownership (632147c)
- `sessionRecovery.ts`: exported `collectProtectedMediaIds(tx, hasProjectsStore)`; `clearSession()` keeps legacy `.clear()` only when no projects store exists, otherwise deletes only unprotected blobs (never `.clear()`); `runStartupJanitor()` opens dual-store tx and skips protected ids at any age.
- Verified (already correct from Task 1, no code change needed): `duplicateProject` clones with fresh id/revision 1/`createdAt=updatedAt` and merges `projectIds` for both owners; `deleteProject` deletes only owned/unprotected blobs against remaining-projects + recovery protected set.
- Tests: `sessionRecovery.test.ts` v2 suite (+4: project-protected, recovery-protected, janitor idempotency pass1/pass2, clearSession preserves project blobs without `.clear()`); `projectStorage.test.ts` (+2: duplicate→delete-original keeps shared blob→delete-copy removes it; delete with recovery-referenced blob preserves it).

### Task 3 — Project Library UI (99a6a26)
- `ProjectLibraryModal.tsx` (new): token-only Grainrad styling, dialog semantics, backdrop/Escape dismissal (Escape cancels rename first), create bar defaulting empty name to `Untitled Project`, exact empty-state copy, `updatedAt`-desc list with Active badge/layer count/timestamp, inline rename (Enter/blur commit, Escape/whitespace revert, maxLength 80), inline two-step delete with autofocused Keep Project, `aria-busy` + disabled conflicts while async ops run, `min-h-[44px]` mobile targets.
- `Header.tsx`: `h-6` Project Library trigger right of brand+Undo/Redo with `aria-expanded`, truncated current name at `max-w-[160px]`, `Saving...`/`Saved` pill; 36px header and three-column layout unchanged.
- `App.tsx`: mounts `<ProjectLibraryModal />` alongside export drawer/recovery prompt; non-blocking `refreshProjects()` on mount.
- `projectLibraryUI.test.ts` (new): 7 RTL tests covering empty state, trigger toggle/sort/Active, create-preserves-media + Header update, rename flows, duplicate, two-step delete to empty state, and `isInputFocused` shortcut suppression.

## Deviations
- Exported a small `upgradeDithrDb(db, oldVersion)` helper from `sessionRecovery.ts` (used by `getDb()`) so the v1→v2 migration is unit-testable without real IndexedDB.
- `duplicateProject`/`deleteProject` media-ownership logic was already correct as implemented in Task 1; Task 2 verified it against spec and added the ownership tests rather than changing code.
- Minor unspecified UI choices in Task 3: Open Project closes the modal after opening; the Open button's accessible name comes from its visible `Open Project` text (icon-only buttons carry `aria-label`+`title`); backdrop dismissal uses the existing `onMouseDown` target-check pattern from `StudioModals`.
- All test runs in the sandbox used `--pool=threads` (Vitest forks pool fails with spawn EPERM under sandbox pipe restrictions — infra limitation, not test failures).

## Known Issues
- None known. `clearSession()` legacy `.clear()` path remains only for v1 databases without a projects store, by design for existing-test compatibility.

## Self-Check: PASSED

- projectStorage.test.ts: 11/11 passed; sessionRecovery.test.ts: 15/15 passed; projectLibraryUI.test.ts: 7/7 passed (combined sibling run with workspaceIntegration: 20/20).
- `npm --prefix web run build` (tsc --noEmit + vite build): exit 0.
- Commits: 527dcd0 (Task 1), 632147c (Task 2), 99a6a26 (Task 3); this SUMMARY committed separately as docs(04-01).
