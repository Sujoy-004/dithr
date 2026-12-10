---
phase: 04-local-project-library-portable-sharing
plan: 02
subsystem: local-project-library
tags: [autosave, debounce, indexeddb, session-recovery, zustand, vitest]
requires:
  - phase: 04-local-project-library-portable-sharing
    provides: Plan 04-01 project identity (currentProjectId/name/revision, projectSaveStatus), projectStorage dual-store service, hardened janitor/clearSession
provides:
  - Dirty-media tracking in mediaRegistry (dirtyMediaIds, markMediaDirty/isMediaDirty/getDirtyMediaMap/clearDirtyMediaIds); only newly uploaded media is dirty, hydrated media never re-flagged
  - autosaveCoordinator: selective Zustand subscription, 1000ms debounce, monotonic writeSeq serialized queue, pagehide/visibilitychange flush, hydration baseline sync, empty-workspace guard
  - reconcileRecoveryWithProject startup precedence (prompt/discard_stale/none) so older crash snapshots never overwrite newer saved projects (D-07)
  - Semantic-token RecoveryPromptModal (Restore Unsaved Edits / Discard Unsaved Edits) clarifying unsaved edits vs the saved Project Library project
  - App startup hydration + handleRestoreSession identity reconciliation; quota/missing-media failures surface via setErrorBanner without destroying stack/timeline (D-08)
affects:
  - 04-03 (preset sharing runs on the durable project identity/baseline)
tech-stack:
  added: []
  patterns:
    - Structural signature excludes playbackTime/timeline.currentTimeMs and blob: URLs; mediaSource normalized to durable metadata only
    - markProjectSynced is the single sync point (identity + revision + saved status + active-project key + projects list, no undo bump)
    - isHydratingProject guard + syncAutosaveBaseline() in openProject finally so hydration never schedules a spurious write
key-files:
  created:
    - web/src/services/autosaveCoordinator.ts
    - web/src/tests/autosaveCoordinator.test.ts
  modified:
    - web/src/store/mediaRegistry.ts
    - web/src/store/useStudioStore.ts
    - web/src/services/sessionRecovery.ts
    - web/src/components/modals/RecoveryPromptModal.tsx
    - web/src/App.tsx
    - web/src/tests/sessionRecovery.test.ts
    - web/src/tests/workspaceIntegration.test.ts
key-decisions:
  - "Autosave is selective by structural signature, not by reference identity: 10Hz playback ticks, timeline.currentTimeMs, and hydration blob: URLs can neither schedule nor starve the 1000ms debounce (D-05)"
  - "Writes serialize through a monotonic writeSeq queue; dirty flags clear only for the captured batch and markProjectSynced applies only when seq is still latest (D-06)"
  - "reconcileRecoveryWithProject returns discard_stale only for the same project when the saved revision/timestamp is at least as new; every other recovered snapshot prompts (D-07)"
  - "Empty-workspace edits (layers+activeStack+tracks all empty, currentProjectId null) return before saveSession and never auto-materialize an Untitled Project"
patterns-established:
  - "New uploads register with { dirty: true } exactly once (loadMediaFile); restore/open hydration uses the default dirty:false"
  - "Deleting the active project increments writeSeq via the coordinator subscription, invalidating queued/in-flight writes so deletion cannot resurrect the project"
  - "RecoveryPromptModal/Autosave quota failures use the UI-SPEC copy verbatim and keep the active stack/timeline intact"
requirements-completed: [PERSIST-02]
coverage:
  - id: 1
    description: "Dirty-media separation, 10Hz suppression, monotonic writes, hydration guard, empty-workspace guard, auto-materialize sync, delete-reset (autosaveCoordinator Task 1 tests)"
    verification:
      - path: "web/src/tests/autosaveCoordinator.test.ts"
        kind: unit
        status: pass
        evidence: "8/8 passed (--pool=threads)"
  - id: 2
    description: "Recovery precedence, semantic modal copy/tokens, quota banner preservation, visibility flush, App startup wiring"
    verification:
      - path: "web/src/tests/autosaveCoordinator.test.ts"
        kind: unit
        status: pass
        evidence: "11/11 passed incl. Task 2 reconcile/quota/visibility tests (--pool=threads)"
      - path: "web/src/tests/sessionRecovery.test.ts"
        kind: unit
        status: pass
        evidence: "16/16 passed incl. hasSavedProject modal variant"
      - path: "web/src/tests/workspaceIntegration.test.ts"
        kind: unit
        status: pass
        evidence: "13/13 passed with updated Restore/Discard Unsaved Edits queries"
      - path: "web/package.json (build)"
        kind: build
        status: pass
        evidence: "tsc --noEmit && vite build exit 0; zero hex colors in RecoveryPromptModal.tsx (grep)"
duration: inline execution (see Deviations)
completed: 2026-12-10
status: complete
actuals:
  commits: 2
  plan_head_before: 12b44f7
  plan_head_after: bb86e37
---

# Plan 04-02 Summary

**Durable debounced autosave with dirty-media separation, a monotonic write guard, pagehide/visibility flushes, and safe crash-recovery precedence over saved projects (PERSIST-02).**

## What Was Built

- **Task 1 (60a1209):** `dirtyMediaIds` tracking in mediaRegistry (only `loadMediaFile` uploads dirty; hydration never re-flagged), `isHydratingProject` + `getDirtyMediaMap` on the store, hardened `markProjectSynced` (identity + revision + saved + active key + projects list prepend/update, no undo bump), and the new `autosaveCoordinator` — structural signature excluding playback ticks/blob: URLs, 1000ms debounce, monotonic `writeSeq` serialized queue, dirty-only blob writes, empty-workspace early return before `saveSession`, post-create `sessionStorage` sync (projectId/projectRevision/timestamp), and throttled quota error banner. 8 new tests pass.
- **Task 2 (bb86e37):** `reconcileRecoveryWithProject` in sessionRecovery (discard_stale only when the same saved project is at least as new), semantic-token `RecoveryPromptModal` with `projectName`/`hasSavedProject` variants and UI-SPEC copy, and App wiring — coordinator replaces the old saveSession effect, startup opens the prompt only on a `prompt` decision (discard_stale clears the snapshot), and `handleRestoreSession` reconciles identity atomically (matched project → saved identity + active key; unrelated → null/idle + key cleared), surfaces "Project media could not be restored" non-destructively, and schedules autosave when the restored snapshot differs from the saved project. 40/40 tests across the three suites pass; build clean.

## Deviations from Plan

- **Inline execution instead of subagent dispatch:** two executor spawns for this plan (fresh agent, then the proven 04-01 executor) both ran out of context before producing any artifact — reconciled zero commits/files each time. Tasks were executed sequentially inline by the orchestrator per the workflow fallback, task-by-task with atomic commits preserved.
- **Monotonic test scenario:** the race test uses an existing project id (the D-06 stale-overwrite scenario). Two concurrent `performAutosaveNow()` calls while `currentProjectId` is still null would both capture null and create two records; the serialized queue plus `seq === writeSeq` guard prevents stale *revision* overwrites for a known project, which is what the test proves (final revision 3, single record).
- **Signature normalization:** `mediaSource` is always emitted with durable fields (null-defaulted) so transient-only source objects added during hydration cannot change the signature.
- `markProjectSynced` now also sets `currentProjectId` (required for safe auto-materialization) in addition to the plan-listed fields.

## Known Issues

None blocking. Sandbox note: Vitest forks pool fails with `spawn EPERM` in this environment; all evidence uses `--pool=threads` (same assertions). The `openProject` hydration test uses a non-image blob type because `readImageDimensions` never settles for blob: URLs under jsdom.

## Self-Check: PASSED

- Task 1: autosaveCoordinator 8/8, siblings (projectStorage/sessionRecovery/projectLibraryUI/workspaceIntegration) 46/46, build exit 0 at commit time.
- Task 2: autosaveCoordinator + sessionRecovery + workspaceIntegration 40/40, build exit 0, zero hex colors in RecoveryPromptModal.tsx.
