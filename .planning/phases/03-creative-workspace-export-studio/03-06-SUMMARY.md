---
phase: 03-creative-workspace-export-studio
plan: 06
subsystem: export
tags: [offscreen-export, export-queue, webgpu, webgl2, zustand, react, vitest]

requires:
  - phase: 03-creative-workspace-export-studio
    provides: StudioPipeline, LayerCompositor, KeyframeEvaluator, useStudioStore, exportApi
provides:
  - Isolated `OffscreenExportPipeline` with proportional glyph, spacing, scanline, and grain scaling (`S = W_export / max(1, W_preview)`) and explicit VRAM disposal
  - Non-blocking `ExportQueueManager` with `MAX_CONCURRENT_CLIENT_JOBS = 2` and strict single-worker `MAX_CONCURRENT_SERVER_JOBS = 1` FIFO serialization
  - Queue slice in `useStudioStore` (`queueJobs`, `isQueueDrawerOpen`, `enqueueJob`, `cancelJob`, `removeJob`, `clearCompletedJobs`, `setQueueDrawerOpen`)
  - `ExportQueueDrawer` UI component wired to `ExportDrawer` with real-time progress, worker badges, cancel, download, and clear completed controls
affects: [03-07, 04-workspace-persistence]

actuals:
  tasks: 3
  commits: 3

plan_head_before: e1df24d
plan_head_after: 1622b36

tech-stack:
  added: []
  patterns:
    - "Proportional export parity scaling (`S = W_export / max(1, W_preview)`) across cellScale, charSpacing, scanlines, and grain"
    - "Client/server dual-lane export scheduler (2 concurrent client workers, 1 serialized server FFmpeg job)"

key-files:
  created:
    - web/src/engine/export/OffscreenExportPipeline.ts
    - web/src/export/queue/types.ts
    - web/src/export/queue/ExportQueueManager.ts
    - web/src/components/panels/ExportQueueDrawer.tsx
    - web/src/tests/exportParity.test.ts
    - web/src/tests/exportQueue.test.ts
  modified:
    - web/src/store/useStudioStore.ts
    - web/src/components/panels/ExportDrawer.tsx

key-decisions:
  - "Normalized WorkspaceTimelineState tracks via normalizeKeyframeTracks before calling evaluateAllTracks in OffscreenExportPipeline"
  - "Mounted ExportQueueDrawer inside ExportDrawer with a Queue toggle button so raster exports enqueue non-blockingly without disturbing App.tsx prior to 03-07"

patterns-established:
  - "Aggressive resource disposal in OffscreenExportPipeline.dispose() and ExportQueueManager URL revocation"

requirements-completed:
  - WORK-06
  - WORK-07

---

# Phase 03 Plan 06: Offscreen Export Pipeline & Export Queue Summary

**Preview-faithful `OffscreenExportPipeline` with proportional glyph/scanline scaling, unified `ExportQueueManager` (client concurrency <= 2, serialized server jobs = 1), `useStudioStore` queue slice, and `ExportQueueDrawer` UI.**

## Performance

- **Tasks:** 3/3 completed (Tasks 1 & 2 prior commits `fbb6b58`, `be94d56`; Task 3 + build fixes closed out in `1622b36`)
- **Files:** 6 created, 2 modified

## Accomplishments
- Implemented `OffscreenExportPipeline` rendering isolated high-resolution frames with proportional scaling (`S = W_export / max(1, W_preview)`) and explicit GPU resource disposal.
- Implemented `ExportQueueManager` enforcing client concurrency <= 2, strict FIFO single-job server serialization, worker/API cancellation, and object URL revocation.
- Added export queue state and actions to `useStudioStore`, created `ExportQueueDrawer`, and connected `ExportDrawer` raster exports to the non-blocking queue.

## Task Commits

1. **Task 1: Isolated OffscreenExportPipeline with proportional glyph scaling** - `fbb6b58` (feat)
2. **Task 2: ExportQueueManager with client concurrency and serialized backend jobs** - `be94d56` (feat)
3. **Task 3: ExportQueueDrawer UI component and store integration** - `1622b36` (feat)

## Verification

- `npm --prefix web run test:unit -- src/tests/exportParity.test.ts src/tests/exportQueue.test.ts`: 11 passed (4 parity, 7 queue/UI).
- `npm --prefix web run build` (`tsc --noEmit && vite build`): passed cleanly.

## Next Phase Readiness

- All dependencies for `03-07-PLAN.md` (Creative Workspace integration, global shortcuts, E2E verification) are complete.

---
*Phase: 03-creative-workspace-export-studio*
*Completed: 2026-12-07*
