# Phase 3: Creative Workspace & Export Studio - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-11-27
**Phase:** 3-Creative Workspace & Export Studio
**Areas discussed:** Undo/Redo & Snapshots, Session Recovery, Multi-Layer Composition, Layer Management, Keyframe Timeline, Animation Sync, Before/After Split, Preview-Faithful Export, Export Queue & Concurrency, Resource Lifecycle, Studio UX & Shortcuts, Data Contracts

---

## 1. Undo/Redo & State Snapshot Scope

- Captured discrete actions immediately, debounced slider actions (300ms window) into transactional steps.
- Bounded depth (50 states max) with FIFO eviction.
- Media references stored immutably to prevent cloning massive binary blobs.

## 2. Temporary Session Recovery Strategy

- Lightweight state mirrored in `sessionStorage` with media blobs cached in temporary IndexedDB storage.
- Recovery prompt displayed non-intrusively upon reload with option to restore or discard cleanly.

## 3. Multi-Layer Composition & Pipeline

- Each layer owns transforms, opacity, blend modes (`normal`, `multiply`, `screen`, `add`), visibility, and an isolated effect stack.
- Rendered natively in WebGPU/WebGL2 using `GraphCompiler` and `PassPool` intermediate render targets composited bottom-up in a master pass.

## 4. Keyframe Parameter Timeline & Animation Controls

- Keyframing supported for effect parameters, layer opacity, and transforms.
- Linear and cubic-bezier easing interpolation evaluated deterministically in RAF loop.
- Synchronized with audio reactivity as dynamic offsets over keyframed base values.

## 5. Before/After Comparison

- Dual-mode support: interactive vertical split-screen slider and hold-to-compare (`\`).
- Synchronized pan/zoom between original media and processed composition.

## 6. Preview-Faithful Export Engine & Queue

- Offscreen canvas/pipeline instance ensures 1:1 parity with HUD preview without viewport downscaling.
- Queue manager batches multiple export jobs: client-side exports processed concurrently up to hardware limits; backend FFmpeg exports strictly serialized (single active job) to honor free-tier constraints.

## 7. Studio UX, Shortcuts & Suppression

- Global shortcuts (`Ctrl+Z`, `Ctrl+Y`, `Space`, `Delete`, `Ctrl+D`, `\`) with automatic suppression in active input controls.
- Versioned data model (`WorkspaceProjectState_v1`) defined for future Phase 4 persistence.

---

## the agent's Discretion

- Easing curve mathematics and UI handle visual styling.
- Layout and styling of timeline scrubber and layer deck in Grainrad monochrome theme.
- Keyframe snapping increments and toast notification styling.
