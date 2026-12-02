---
phase: 03-creative-workspace-export-studio
plan: 05
subsystem: ui
tags: [three-tsl, webgpu, webgl2, split-comparison, zustand, react, vitest]

requires:
  - phase: 03-creative-workspace-export-studio
    provides: StudioPipeline, LayerCompositor, PassPool, CenterStage viewport, ViewportHUD, useStudioStore
provides:
  - Real-time Before/After split comparison TSL shader node (`buildSplitComparisonNode`) with 1-2px accent hairline and hold-to-compare override
  - `StudioPipeline.setSplitComparison()` uniform control and single/multi-layer split compositing pass
  - Interactive `ComparisonSlider` draggable vertical stage divider with `RAW` / `PROCESSED` drag chips
  - `ViewportHUD` Compare toggle button with `#e1ff00` active accent indicator
  - Global `\` hold-to-compare keyboard shortcut in `CenterStage` with editable-input suppression and locked pan/zoom
affects: [03-06, 03-07, 04-workspace-persistence]

actuals:
  tokens: 9938
  tasks: 3
  commits: 3

plan_head_before: 55a639157bf8582d5ab4bf5b5cc432fe397e0e39
plan_head_after: c28d78b7e407e9bb51e5b83a8784374ba642414a

tech-stack:
  added: []
  patterns:
    - "Zero-recompile split comparison via uniform-driven TSL node (`splitCoordUniform`, `dividerWidthUniform`, `holdCompareUniform`, `compareActiveUniform`)"
    - "Shared pan/zoom stage container for `ComparisonSlider` ensuring pixel-locked coordinates across raw and processed halves"

key-files:
  created:
    - web/src/engine/shaders/splitCompare.ts
    - web/src/components/canvas/ComparisonSlider.tsx
    - web/src/tests/splitComparison.test.ts
  modified:
    - web/src/engine/Pipeline.ts
    - web/src/components/canvas/ViewportHUD.tsx
    - web/src/store/useStudioStore.ts
    - web/src/components/layout/CenterStage.tsx

key-decisions:
  - "Rendered split comparison as a conditional final blit pass in StudioPipeline so inactive comparison incurs zero extra PassPool overhead"
  - "Mounted ComparisonSlider inside CenterStage's pan/zoom-transformed stage wrapper so pointer drag coordinates map 1:1 to shader UV x"

patterns-established:
  - "Split comparison uniforms mutate in-place via `setSplitComparison()` without recompiling effect graphs"

requirements-completed:
  - WORK-05

coverage:
  - id: D1
    description: "Split comparison TSL shader pass with raw/processed branching, accent divider hairline, and hold-to-compare override"
    requirement: "WORK-05"
    verification:
      - kind: unit
        ref: "web/src/tests/splitComparison.test.ts#evaluateSplitComparisonCpu boundary transitions"
        status: pass
      - kind: unit
        ref: "web/src/tests/splitComparison.test.ts#StudioPipeline split comparison uniform updates"
        status: pass
    human_judgment: false
  - id: D2
    description: "Interactive ComparisonSlider draggable vertical divider and ViewportHUD Compare toggle with #e1ff00 accent state"
    requirement: "WORK-05"
    verification:
      - kind: unit
        ref: "web/src/tests/splitComparison.test.ts#Store Actions, Drag Clamping, Hold-to-Compare & Locked Camera (Task 3)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hold-to-compare backslash (\\) shortcut with input suppression and pixel-locked pan/zoom coordinates"
    requirement: "WORK-05"
    verification:
      - kind: unit
        ref: "web/src/tests/splitComparison.test.ts#keeps camera pan and zoom coordinates strictly locked across comparison operations (D-14)"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-12-02
status: complete
---

# Phase 3 Plan 5: Before/After Split Comparison Summary

**Real-time Three.js TSL Before/After split comparison shader, draggable `ComparisonSlider` stage overlay, `ViewportHUD` accent toggle, and `\` hold-to-compare shortcut with locked pan/zoom coordinates**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-02T14:42:42Z
- **Completed:** 2026-12-02T14:50:42Z
- **Tasks:** 3
- **Files modified:** 7

## Accomplishments
- Implemented `buildSplitComparisonNode` and `evaluateSplitComparisonCpu` in `web/src/engine/shaders/splitCompare.ts` with strict `[0.0, 1.0]` UV/split clamping, `#e1ff00` 1–2px hairline divider, and hold-to-compare full-viewport raw override.
- Integrated split comparison uniforms and conditional final composite pass into `StudioPipeline` (`web/src/engine/Pipeline.ts`) for both single-layer and multi-layer `LayerCompositor` rendering paths.
- Added `isComparisonActive`, `splitPosition`, `isHoldingCompare`, and actions (`toggleComparison`, `setSplitPosition`, `setHoldingCompare`) to `useStudioStore`, wired `ComparisonSlider` onto the transformed `CenterStage` canvas, added the illuminated Compare toggle to `ViewportHUD`, and bound the `\` hold-to-compare shortcut with editable-input suppression.

## Task Commits

Each task was committed atomically:

1. **Task 1: Split comparison TSL shader pass with divider line and hold-to-compare logic** - `11a2541` (feat)
2. **Task 2: ComparisonSlider draggable stage divider and ViewportHUD integration** - `225b998` (feat)
3. **Task 3: Hold-to-compare keyboard interaction with locked camera and automated test suite** - `c28d78b` (feat)

## Files Created/Modified
- `web/src/engine/shaders/splitCompare.ts` - TSL split comparison node, coordinate clamping (`T-03-09`), and CPU reference evaluator
- `web/src/engine/Pipeline.ts` - `setSplitComparison()`, `getSplitComparisonState()`, and conditional split blit in `render()`
- `web/src/components/canvas/ComparisonSlider.tsx` - Draggable vertical hairline divider with `RAW` / `PROCESSED` chips and keyboard arrow support
- `web/src/components/canvas/ViewportHUD.tsx` - `Compare` button (`Columns2` icon) with `border-[#e1ff00]` / `text-[#e1ff00]` active state
- `web/src/store/useStudioStore.ts` - Comparison state/actions and `WorkspaceViewSettings` capture/restore integration
- `web/src/components/layout/CenterStage.tsx` - `ComparisonSlider` mount inside pan/zoom stage, pipeline sync effect, and `\` hold-to-compare listener with input suppression
- `web/src/tests/splitComparison.test.ts` - 16 unit tests covering TSL construction, CPU math, clamping, pipeline uniforms, store actions, UI components, and camera lock

## Decisions Made
- Rendered split comparison as a conditional final blit pass in `StudioPipeline` so inactive comparison incurs zero extra `PassPool` render target overhead.
- Mounted `ComparisonSlider` inside `CenterStage`'s pan/zoom-transformed stage container so pointer drag coordinates map 1:1 to shader `uv().x` without duplicating camera transforms.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- `WORK-05` Before/After Split Comparison is complete and verified (`npm --prefix web run build` passed, 17/17 test files / 279/279 Vitest tests passed).
- Ready to proceed to remaining Phase 03 plans (`03-06` / `03-07`).

## Self-Check: PASSED
- `web/src/engine/shaders/splitCompare.ts` - FOUND
- `web/src/components/canvas/ComparisonSlider.tsx` - FOUND
- `web/src/tests/splitComparison.test.ts` - FOUND
- `11a2541`, `225b998`, `c28d78b` - FOUND in `HEAD`

---
*Phase: 03-creative-workspace-export-studio*
*Completed: 2026-12-02*
