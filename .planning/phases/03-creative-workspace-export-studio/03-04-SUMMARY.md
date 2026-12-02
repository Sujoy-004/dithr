---
phase: 03-creative-workspace-export-studio
plan: 04
subsystem: ui
tags: [timeline, keyframes, easing, requestAnimationFrame, tsl, zustand, vitest]

requires:
  - phase: 03-creative-workspace-export-studio
    provides: "Layer composition, StudioPipeline uniforms, historySlice commitDiscreteAction, and AudioReactivityEngine"
provides:
  - "Keyframe timeline schema (EasingType, Keyframe, KeyframeTrack) with bounded track/keyframe limits (T-03-07)"
  - "Cubic polynomial easing curves (linear, easeIn, easeOut, easeInOut) with unit clamping"
  - "Zero-churn KeyframeEvaluator injecting interpolated values directly into TSL UniformNodes and LayerCompositor"
  - "Additive and multiplicative audio reactivity modulation combined on top of keyframe baselines (D-12)"
  - "timelineSlice Zustand store with transport controls, keyframe CRUD, and discrete history snapshots"
  - "Docked TimelineTray and TimelinePanel with scrub ruler, play/pause/loop, 30/60 FPS toggle, and diamond keyframe lanes"
  - "CenterStage RAF evaluation loop with throttled UI sync and visibilitychange / contentvisibilityautostatechange pausing (T-03-08)"
affects: [03-05, export-studio, presets]

actuals:
  tokens: 28170
  tasks: 3
  commits: 5
  plan_head_before: 0583635b36d0a4b7e5532ac106bb38b8fd48d17e
  plan_head_after: 49bec5af3636faf759c59a95ac902688a6b6d356

tech-stack:
  added: []
  patterns:
    - "Zero-churn RAF uniform injection: KeyframeEvaluator writes directly to pipeline/compositor without Zustand set() per frame"
    - "Throttled UI playhead mirror (100ms) in CenterStage to keep transport readouts reactive without per-frame React re-renders"
    - "Layer-scoped timeline lanes with inspector keyframe toggle buttons in ParameterSlider and LayerTransformPanel"

key-files:
  created:
    - web/src/types/timeline.ts
    - web/src/engine/timeline/easing.ts
    - web/src/engine/timeline/KeyframeEvaluator.ts
    - web/src/store/timelineSlice.ts
    - web/src/components/layout/TimelineTray.tsx
    - web/src/components/panels/TimelinePanel.tsx
    - web/src/tests/timelineAnimation.test.ts
  modified:
    - web/src/store/useStudioStore.ts
    - web/src/components/layout/CenterStage.tsx
    - web/src/components/panels/EffectInspector.tsx
    - web/src/components/panels/LayerTransformPanel.tsx
    - web/src/components/ui/ParameterSlider.tsx

key-decisions:
  - "Bounded tracks (MAX_TIMELINE_TRACKS = 64) and keyframes per track (MAX_KEYFRAMES_PER_TRACK = 200) to guarantee 60 FPS RAF evaluation budget (T-03-07)"
  - "Throttled Zustand currentTimeMs mirror every 100ms during playback while evaluating KeyframeEvaluator at full RAF cadence (D-11)"
  - "Scoped TimelinePanel track lanes to the active selected layer with inspector keyframe toggles in ParameterSlider and LayerTransformPanel"

patterns-established:
  - "Keyframe evaluation pattern: binary search bracket lookup + cubic easing + optional additive/multiplicative audio energy offset"
  - "Visibility lifecycle pattern: pause RAF loop and set renderStatus='paused' on document.hidden or contentvisibilityautostatechange skipped"

requirements-completed:
  - WORK-04

coverage:
  - id: D1
    description: "Keyframe track schema, cubic easing curves (linear, easeIn, easeOut, easeInOut), and zero-churn KeyframeEvaluator with audio modulation"
    requirement: "WORK-04"
    verification:
      - kind: unit
        ref: "web/src/tests/timelineAnimation.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "timelineSlice Zustand store, docked TimelineTray transport bar, scrubbable ruler, and keyframe diamond lanes"
    requirement: "WORK-04"
    verification:
      - kind: unit
        ref: "web/src/tests/timelineAnimation.test.ts"
        status: pass
      - kind: other
        ref: "npm --prefix web run build"
        status: pass
    human_judgment: false
  - id: D3
    description: "CenterStage RAF keyframe evaluation loop, visibilitychange/contentvisibilityautostatechange pausing, and inspector keyframe toggles"
    requirement: "WORK-04"
    verification:
      - kind: unit
        ref: "web/src/tests/timelineAnimation.test.ts"
        status: pass
      - kind: other
        ref: "npm --prefix web run build"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-02
status: complete
---

# Phase 03 Plan 04: Keyframe Parameter Timeline Summary

**Deterministic 60 FPS keyframe animation engine with cubic easing, zero-churn TSL uniform injection, audio-reactivity modulation, visibility-aware RAF pausing, and docked TimelineTray UI**

## Performance

- **Duration:** 4 min (verification & completion of pre-committed implementation)
- **Started:** 2026-12-02T14:38:52Z
- **Completed:** 2026-12-02T14:42:30Z
- **Tasks:** 3
- **Files modified:** 12

## Accomplishments
- Implemented `KeyframeTrack` / `Keyframe` schema (`web/src/types/timeline.ts`) with bounded track/keyframe limits (`MAX_TIMELINE_TRACKS = 64`, `MAX_KEYFRAMES_PER_TRACK = 200` per T-03-07) and cubic easing curves (`linear`, `easeIn`, `easeOut`, `easeInOut`) in `web/src/engine/timeline/easing.ts`.
- Built `KeyframeEvaluator` (`web/src/engine/timeline/KeyframeEvaluator.ts`) using binary-search bracket lookup, direct `StudioPipeline` / `LayerCompositor` uniform injection with zero React re-renders, and additive/multiplicative audio-reactivity modulation (`combineWithAudioReactivity`).
- Created `timelineSlice` (`web/src/store/timelineSlice.ts`), merged into `useStudioStore.ts`, and built the docked `TimelineTray` / `TimelinePanel` UI with transport controls, 30/60 FPS toggle, scrubbable ruler, and layer-scoped keyframe diamond lanes, plus inspector keyframe toggles in `ParameterSlider.tsx`, `EffectInspector.tsx`, and `LayerTransformPanel.tsx`.
- Wired `evaluateAllTracks` and `stepTimelineTransport` into `CenterStage.tsx`'s RAF loop with throttled 100ms UI timecode sync and `visibilitychange` / `contentvisibilityautostatechange` pausing (T-03-08).
- Verified with 55 unit tests in `web/src/tests/timelineAnimation.test.ts`, full `vitest run` (16 files, 263 tests passing), and `npm --prefix web run build` (`tsc --noEmit && vite build`).

## Task Commits

Each task was committed atomically on `main`:

1. **Task 1: Timeline track schema, cubic easing curves, and zero-churn KeyframeEvaluator** - `2e50c65` (feat)
2. **Task 2: timelineSlice Zustand store and interactive TimelineTray UI component** - `45f4b24` (feat)
3. **Task 3: CenterStage RAF evaluation integration, visibilitychange pausing, and test suite** - `f17b565` (feat), `821bd35` (fix), `49bec5a` (feat)

## Files Created/Modified
- `web/src/types/timeline.ts` - Easing types, Keyframe/KeyframeTrack schema, track/keyframe bounds, and sanitization helpers
- `web/src/engine/timeline/easing.ts` - Clamped cubic polynomial easing functions (`linear`, `easeIn`, `easeOut`, `easeInOut`)
- `web/src/engine/timeline/KeyframeEvaluator.ts` - Binary-search track evaluation, zero-churn uniform/layer injection, and audio reactivity combination
- `web/src/store/timelineSlice.ts` - Zustand timeline transport, keyframe CRUD, discrete history integration, and `stepTimelineTransport`
- `web/src/store/useStudioStore.ts` - Merged `timelineSlice` into the studio store
- `web/src/components/layout/TimelineTray.tsx` - Collapsible bottom tray with transport bar, timecode readout, and FPS/loop toggles
- `web/src/components/panels/TimelinePanel.tsx` - Scrubbable time ruler, playhead cursor, and layer-scoped keyframe diamond tracks
- `web/src/components/layout/CenterStage.tsx` - RAF timeline evaluation, throttled UI sync, and `visibilitychange` / `contentvisibilityautostatechange` pause handling
- `web/src/components/ui/ParameterSlider.tsx` - Keyframe toggle button next to animatable effect sliders
- `web/src/components/panels/EffectInspector.tsx` - Wired keyframe toggle state for effect parameters
- `web/src/components/panels/LayerTransformPanel.tsx` - Wired keyframe toggles for layer transform and opacity controls
- `web/src/tests/timelineAnimation.test.ts` - 55 unit tests covering easing, evaluator, audio combination, store transport, and RAF evaluation

## Decisions Made
- Enforced `MAX_TIMELINE_TRACKS = 64` and `MAX_KEYFRAMES_PER_TRACK = 200` (T-03-07) to bound per-frame RAF evaluation cost.
- Throttled Zustand `currentTimeMs` updates to 100ms intervals (`TIMELINE_UI_SYNC_MS`) during playback while evaluating uniforms at full RAF cadence (D-11).

## Deviations from Plan

None - plan implementation was already committed on `main` across 5 atomic commits (`2e50c65`..`49bec5a`); this run verified all tests and builds, scanned for stubs, and generated the completion summary and state updates.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Keyframe animation timeline (`WORK-04`) is complete and verified; ready for Plan `03-05` (Batch Export, Presets & Shareable Output).

## Self-Check: PASSED
- All 7 created files and 5 modified files verified present on disk.
- All 5 commits (`2e50c65`, `45f4b24`, `f17b565`, `821bd35`, `49bec5a`) verified in `git log`.
- `npm --prefix web run test:unit -- src/tests/timelineAnimation.test.ts`: 55 passed.
- `npm --prefix web run test:unit`: 16 test files, 263 passed.
- `npm --prefix web run build`: `tsc --noEmit && vite build` exited 0.

---
*Phase: 03-creative-workspace-export-studio*
*Completed: 2026-12-02*
