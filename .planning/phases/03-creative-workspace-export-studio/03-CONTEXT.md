# Phase 3: Creative Workspace & Export Studio - Context

**Gathered:** 2026-11-27
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 3 builds the professional creative workspace and export suite for dithr, empowering digital artists with non-destructive state management, multi-track composition, parameter keyframing, real-time split visual comparison, and a preview-faithful export queue.

It delivers:
1. **Non-Destructive History & Snapshots:** An Undo/Redo history stack with debounced continuous parameter grouping, transactional compound actions, and bounded memory limits using `structuredClone()`.
2. **Session Crash Recovery:** Local session resilience surviving browser crashes, tab reloads, and refresh events, storing serialized project state with media object caching.
3. **Multi-Layer Composition Model:** Multi-layer hierarchy where each layer has independent media, transforms (scale, position, rotation), opacity, standard blend modes (Normal, Multiply, Screen, Add), and its own composable effect stack executed natively through Three.js TSL / PassPool intermediate passes.
4. **Layer Management & Interactions:** Comprehensive layer deck supporting addition, reordering, visibility/mute toggle, duplication, deletion, locking, and inspector binding.
5. **Keyframe Parameter Timeline:** Interactive timeline editor supporting keyframed effect parameters, layer transforms, and opacity with linear and Bezier/cubic easing interpolation, scrubbable transport, play/pause loop, and synchronized RAF playback.
6. **Before/After Split Comparison:** Side-by-side or draggable split-screen slider and hold-to-compare overlay comparing raw input media against final composite output with synchronized pan/zoom.
7. **Preview-Faithful Export Engine:** Offscreen high-resolution rendering pipeline ensuring 1:1 parity with the canvas HUD preview across dimensions, aspect ratios, color spaces, glyph fonts, and composited passes.
8. **Export Studio Queue & Resource Management:** Non-blocking multi-job export queue managing concurrency limits (strictly respecting backend single-job constraints), progress tracking, cancellation, and GPU/memory garbage cleanup.
9. **Studio UX & Keyboard Navigation:** Integrated Grainrad-style docking layout, responsive timeline toggle, contextual layer deck, and global keyboard shortcuts (Ctrl+Z, Ctrl+Y, Space, Delete, Ctrl+D) with input focus suppression.

**Out of scope:** Permanent named project libraries in IndexedDB, public preset sharing links (`lz-string` URL hash), Neon cloud user sync, or marketplace distribution. Those belong to Phase 4.

</domain>

<decisions>
## Implementation Decisions

### 1. Undo/Redo & State Snapshot Architecture
- **D-01:** History uses structured transactional snapshots via native `structuredClone()`, capturing discrete editing actions (add/remove/reorder layers, change presets, toggle effects) immediately, and continuous slider adjustments via a 300ms debounce grouping window into a single undo step. — **Reversibility:** costly — State snapshot shape defines the serialization format across history, recovery, and persistence.
- **D-02:** History stack is bounded to a maximum depth (e.g. 50 states) with automatic FIFO pruning to prevent heap memory bloat. Raw media blobs/textures are stored by immutable reference/UUID rather than duplicated in snapshots. — **Reversibility:** reversible — Depth limit and reference pooling are internal store parameters.

### 2. Temporary Session Recovery Strategy
- **D-03:** Autosave continuously syncs project state (layer stack, effect parameters, timeline keyframes, view settings) to browser storage (`sessionStorage` for lightweight state + temporary IndexedDB for active media blobs). — **Reversibility:** costly — Storage contracts touch media ingestion and hydration.
- **D-04:** On application reload, if an un-persisted recovery session exists, the UI surfaces a non-intrusive recovery prompt banner ("Restore previous session?") with clean discard option to avoid trapping users in corrupted states. — **Reversibility:** reversible — UI banner and hydration trigger.

### 3. Multi-Layer Composition & Rendering Pipeline
- **D-05:** Layers are modeled as first-class entities in Zustand: each layer owns an id, name, media source, transform (position X/Y, scale, rotation), opacity [0, 1], blend mode (`normal`, `multiply`, `screen`, `add`), visibility, and an independent effect stack. — **Reversibility:** costly — Fundamental overhaul of `useStudioStore` state model from single activeStack to multi-layer graph.
- **D-06:** Multi-layer compositing is rendered inside the WebGPU/WebGL2 shader engine using `GraphCompiler` and `PassPool`. Each layer evaluates its effect passes into an intermediate `THREE.RenderTarget`, and a compositing master pass blends layers bottom-up according to their transforms and blend modes. — **Reversibility:** costly — Engine pipeline and PassPool graph topology dependency.

### 4. Layer Deck UI & Interactions
- **D-07:** The studio UI integrates a dedicated Layers panel dockable in the LeftRail/RightRail hierarchy, providing visual thumbnails, drag reordering, eye (visibility) toggle, lock toggle, duplicate, and delete actions. — **Reversibility:** reversible — UI component layout and store action wiring.
- **D-08:** Selecting a layer binds the RightRail `EffectInspector` to that layer's specific effect stack and transform parameters, maintaining clean separation of concerns. — **Reversibility:** reversible — Selection state and inspector binding.

### 5. Keyframe Parameter Timeline & Animation Controls
- **D-09:** Timeline supports animatable numeric properties: effect parameters, layer opacity, and layer transforms (position, scale, rotation). Keyframes store `timeMs`, `value`, and `easing` (`linear`, `easeIn`, `easeOut`, `easeInOut`). — **Reversibility:** costly — Animation evaluation engine and inspector UI keyframe toggles.
- **D-10:** Interactive timeline tray docks below the viewport, with transport controls (play/pause, loop, time scrubber, zoom, jump to keyframe), FPS control (default 60 / 30 FPS toggle), and duration settings (default matching active video media or 5-10s for static images). — **Reversibility:** reversible — Timeline UI component and scrubbing store actions.

### 6. Animation Evaluation & Render Synchronization
- **D-11:** Keyframe values are evaluated deterministically in the RAF loop using pre-computed interpolation curves and injected into TSL uniforms directly without triggering React state re-renders. When tab visibility is hidden, rendering pauses via `contentvisibilityautostatechange` / `visibilitychange` to conserve CPU/GPU. — **Reversibility:** costly — Render loop timing contract.
- **D-12:** Audio reactivity bands and keyframes combine additively or multiplicatively with keyframe values acting as the baseline center and audio modulation applying dynamic offset. — **Reversibility:** reversible — Parameter evaluation logic.

### 7. Before/After Comparison
- **D-13:** Viewport HUD includes an interactive Comparison Mode supporting both a draggable interactive vertical split-screen divider and a quick press-and-hold "View Original" shortcut/button (`\`). — **Reversibility:** reversible — Viewport overlay and shader split-coordinate uniform.
- **D-14:** Split comparison compares the raw original media against the fully processed and composited output, maintaining locked pan/zoom coordinates across both halves. — **Reversibility:** reversible — Split shader mask logic.

### 8. Preview-Faithful Export Engine
- **D-15:** High-resolution exports (PNG, JPEG, SVG, WebM, MP4, GIF) render via an isolated offscreen canvas/pipeline instance at target dimensions (e.g. 1080p, 4K) rather than capturing the downscaled on-screen preview canvas, eliminating viewport zoom or DPI artifacts. — **Reversibility:** costly — Export rendering harness architecture.
- **D-16:** Color space math (Rec. 601 / Rec. 709 linear light compositing) and font character glyph sizes are strictly normalized to output resolution ratios so that text cells and scanlines scale proportionally. — **Reversibility:** costly — Export parity verification.

### 9. Export Queue & Concurrency Management
- **D-17:** A unified Export Queue panel allows users to batch multiple format/resolution render jobs. Client-side exports (PNG, SVG, WebM via MediaRecorder / Web Worker) process concurrently with client thread limits; backend FFmpeg transcoding jobs are queued strictly sequentially (one active job at a time) to respect Render free-tier single-worker ceilings. — **Reversibility:** costly — Queue scheduler and backend polling lifecycle.
- **D-18:** Queue items expose status (Pending, Rendering, Transcoding, Completed, Failed, Canceled), progress percentage, download action, and cancellation controls that immediately terminate workers or call `DELETE /api/export/{id}` on backend jobs. — **Reversibility:** reversible — Queue store actions and UI components.

### 10. Resource Lifecycle & WebGL2 Graceful Fallback
- **D-19:** Aggressive garbage collection: intermediate render targets, object URLs, audio source nodes, and Web Workers are explicitly disposed on job termination, layer deletion, or project reset. — **Reversibility:** costly — Memory leak prevention contract.
- **D-20:** On WebGL2 fallback or Low tier devices, total active layer count and complex shader passes per layer are constrained by capability budgets, with non-intrusive warnings if tier limits are exceeded. — **Reversibility:** reversible — Tier budget checks.

### 11. Studio UX, Shortcuts & Input Suppression
- **D-21:** Global keyboard shortcuts:
  - `Ctrl+Z` / `Cmd+Z`: Undo
  - `Ctrl+Y` / `Ctrl+Shift+Z` / `Cmd+Shift+Z`: Redo
  - `Space`: Play/Pause timeline (unless media video is playing)
  - `Delete` / `Backspace`: Remove selected layer or keyframe
  - `Ctrl+D` / `Cmd+D`: Duplicate selected layer
  - `\`: Hold to preview original
  All shortcuts are suppressed when focus is inside text inputs, number sliders, or dropdowns. — **Reversibility:** reversible — Global event listener with tag filtering.

### 12. Data Contracts & Verification Gates
- **D-22:** All workspace state (layers, transforms, stacks, keyframes, timeline) adheres to a typed, versioned TypeScript schema (`WorkspaceProjectState_v1`) suitable for future serialization and Phase 4 IndexedDB persistence. — **Reversibility:** one-way — Published state interface defining project persistence.

### the agent's Discretion
- Exact easing curve cubic-bezier mathematics and handles design.
- Visual styling and icons of the timeline scrubber and layer drag handles matching Grainrad monochrome aesthetics.
- Default keyframe snapping increments (e.g. 100ms or frame grid).
- Specific toast notifications for queue completions and recovery prompts.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Architecture & Engine
- `web/src/engine/Pipeline.ts` — Three.js WebGPU/WebGL2 render pipeline execution
- `web/src/engine/graph/GraphCompiler.ts` — Multi-pass shader graph compilation and pass fusion
- `web/src/engine/graph/PassPool.ts` — Reusable intermediate render target allocation and lifecycle
- `web/src/engine/capabilities.ts` — GPU capability detection and tier budgets
- `web/src/engine/registry/index.ts` — Typed effect definitions and parameter schemas

### State & Export
- `web/src/store/useStudioStore.ts` — Central studio state management (Zustand)
- `web/src/types/studio.ts` — Studio domain types and parameter interfaces
- `web/src/export/videoExport.ts` — Client-side WebM/canvas recorder
- `web/src/export/serverExport.ts` — Backend FastAPI / FFmpeg job orchestration and cancellation
- `web/src/export/threejsExport.ts` — High-res offscreen Three.js render export
- `src/api/routes.py` — Production export endpoints and single-job FFmpeg execution lifecycle

### Standards & Context
- `.planning/phases/02-shader-engine-2-0-advanced-fx/02-CONTEXT.md` — Phase 2 shader engine decisions and color science
- `.planning/ROADMAP.md` — v2.0 milestone scope and Phase 3 requirements
- `.planning/REQUIREMENTS.md` — System-wide functional and non-functional requirements

</canonical_refs>
