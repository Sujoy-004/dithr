# Phase 3: Creative Workspace & Export Studio - Research

**Researched:** 2026-11-27  
**Domain:** WebGPU/WebGL2 Multi-Layer Compositing, Undo/Redo State Architecture, Keyframe Animation Timeline, Split Comparison Shaders, and Isolated Offscreen Export Pipelines  
**Confidence:** HIGH  

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### 1. Undo/Redo & State Snapshot Architecture
- **D-01:** History uses structured transactional snapshots via native `structuredClone()`, capturing discrete editing actions (add/remove/reorder layers, change presets, toggle effects) immediately, and continuous slider adjustments via a 300ms debounce grouping window into a single undo step. — **Reversibility:** costly — State snapshot shape defines the serialization format across history, recovery, and persistence.
- **D-02:** History stack is bounded to a maximum depth (e.g. 50 states) with automatic FIFO pruning to prevent heap memory bloat. Raw media blobs/textures are stored by immutable reference/UUID rather than duplicated in snapshots. — **Reversibility:** reversible — Depth limit and reference pooling are internal store parameters.

#### 2. Temporary Session Recovery Strategy
- **D-03:** Autosave continuously syncs project state (layer stack, effect parameters, timeline keyframes, view settings) to browser storage (`sessionStorage` for lightweight state + temporary IndexedDB for active media blobs). — **Reversibility:** costly — Storage contracts touch media ingestion and hydration.
- **D-04:** On application reload, if an un-persisted recovery session exists, the UI surfaces a non-intrusive recovery prompt banner ("Restore previous session?") with clean discard option to avoid trapping users in corrupted states. — **Reversibility:** reversible — UI banner and hydration trigger.

#### 3. Multi-Layer Composition & Rendering Pipeline
- **D-05:** Layers are modeled as first-class entities in Zustand: each layer owns an id, name, media source, transform (position X/Y, scale, rotation), opacity [0, 1], blend mode (`normal`, `multiply`, `screen`, `add`), visibility, and an independent effect stack. — **Reversibility:** costly — Fundamental overhaul of `useStudioStore` state model from single activeStack to multi-layer graph.
- **D-06:** Multi-layer compositing is rendered inside the WebGPU/WebGL2 shader engine using `GraphCompiler` and `PassPool`. Each layer evaluates its effect passes into an intermediate `THREE.RenderTarget`, and a compositing master pass blends layers bottom-up according to their transforms and blend modes. — **Reversibility:** costly — Engine pipeline and PassPool graph topology dependency.

#### 4. Layer Deck UI & Interactions
- **D-07:** The studio UI integrates a dedicated Layers panel dockable in the LeftRail/RightRail hierarchy, providing visual thumbnails, drag reordering, eye (visibility) toggle, lock toggle, duplicate, and delete actions. — **Reversibility:** reversible — UI component layout and store action wiring.
- **D-08:** Selecting a layer binds the RightRail `EffectInspector` to that layer's specific effect stack and transform parameters, maintaining clean separation of concerns. — **Reversibility:** reversible — Selection state and inspector binding.

#### 5. Keyframe Parameter Timeline & Animation Controls
- **D-09:** Timeline supports animatable numeric properties: effect parameters, layer opacity, and layer transforms (position, scale, rotation). Keyframes store `timeMs`, `value`, and `easing` (`linear`, `easeIn`, `easeOut`, `easeInOut`). — **Reversibility:** costly — Animation evaluation engine and inspector UI keyframe toggles.
- **D-10:** Interactive timeline tray docks below the viewport, with transport controls (play/pause, loop, time scrubber, zoom, jump to keyframe), FPS control (default 60 / 30 FPS toggle), and duration settings (default matching active video media or 5-10s for static images). — **Reversibility:** reversible — Timeline UI component and scrubbing store actions.

#### 6. Animation Evaluation & Render Synchronization
- **D-11:** Keyframe values are evaluated deterministically in the RAF loop using pre-computed interpolation curves and injected into TSL uniforms directly without triggering React state re-renders. When tab visibility is hidden, rendering pauses via `contentvisibilityautostatechange` / `visibilitychange` to conserve CPU/GPU. — **Reversibility:** costly — Render loop timing contract.
- **D-12:** Audio reactivity bands and keyframes combine additively or multiplicatively with keyframe values acting as the baseline center and audio modulation applying dynamic offset. — **Reversibility:** reversible — Parameter evaluation logic.

#### 7. Before/After Comparison
- **D-13:** Viewport HUD includes an interactive Comparison Mode supporting both a draggable interactive vertical split-screen divider and a quick press-and-hold "View Original" shortcut/button (`\`). — **Reversibility:** reversible — Viewport overlay and shader split-coordinate uniform.
- **D-14:** Split comparison compares the raw original media against the fully processed and composited output, maintaining locked pan/zoom coordinates across both halves. — **Reversibility:** reversible — Split shader mask logic.

#### 8. Preview-Faithful Export Engine
- **D-15:** High-resolution exports (PNG, JPEG, SVG, WebM, MP4, GIF) render via an isolated offscreen canvas/pipeline instance at target dimensions (e.g. 1080p, 4K) rather than capturing the downscaled on-screen preview canvas, eliminating viewport zoom or DPI artifacts. — **Reversibility:** costly — Export rendering harness architecture.
- **D-16:** Color space math (Rec. 601 / Rec. 709 linear light compositing) and font character glyph sizes are strictly normalized to output resolution ratios so that text cells and scanlines scale proportionally. — **Reversibility:** costly — Export parity verification.

#### 9. Export Queue & Concurrency Management
- **D-17:** A unified Export Queue panel allows users to batch multiple format/resolution render jobs. Client-side exports (PNG, SVG, WebM via MediaRecorder / Web Worker) process concurrently with client thread limits; backend FFmpeg transcoding jobs are queued strictly sequentially (one active job at a time) to respect Render free-tier single-worker ceilings. — **Reversibility:** costly — Queue scheduler and backend polling lifecycle.
- **D-18:** Queue items expose status (Pending, Rendering, Transcoding, Completed, Failed, Canceled), progress percentage, download action, and cancellation controls that immediately terminate workers or call `DELETE /api/export/{id}` on backend jobs. — **Reversibility:** reversible — Queue store actions and UI components.

#### 10. Resource Lifecycle & WebGL2 Graceful Fallback
- **D-19:** Aggressive garbage collection: intermediate render targets, object URLs, audio source nodes, and Web Workers are explicitly disposed on job termination, layer deletion, or project reset. — **Reversibility:** costly — Memory leak prevention contract.
- **D-20:** On WebGL2 fallback or Low tier devices, total active layer count and complex shader passes per layer are constrained by capability budgets, with non-intrusive warnings if tier limits are exceeded. — **Reversibility:** reversible — Tier budget checks.

#### 11. Studio UX, Shortcuts & Input Suppression
- **D-21:** Global keyboard shortcuts:
  - `Ctrl+Z` / `Cmd+Z`: Undo
  - `Ctrl+Y` / `Ctrl+Shift+Z` / `Cmd+Shift+Z`: Redo
  - `Space`: Play/Pause timeline (unless media video is playing)
  - `Delete` / `Backspace`: Remove selected layer or keyframe
  - `Ctrl+D` / `Cmd+D`: Duplicate selected layer
  - `\`: Hold to preview original
  All shortcuts are suppressed when focus is inside text inputs, number sliders, or dropdowns. — **Reversibility:** reversible — Global event listener with tag filtering.

#### 12. Data Contracts & Verification Gates
- **D-22:** All workspace state (layers, transforms, stacks, keyframes, timeline) adheres to a typed, versioned TypeScript schema (`WorkspaceProjectState_v1`) suitable for future serialization and Phase 4 IndexedDB persistence. — **Reversibility:** one-way — Published state interface defining project persistence.

### the agent's Discretion
- Exact easing curve cubic-bezier mathematics and handles design.
- Visual styling and icons of the timeline scrubber and layer drag handles matching Grainrad monochrome aesthetics.
- Default keyframe snapping increments (e.g. 100ms or frame grid).
- Specific toast notifications for queue completions and recovery prompts.

### Deferred Ideas (OUT OF SCOPE)
- Permanent named project libraries in IndexedDB, public preset sharing links (`lz-string` URL hash), Neon cloud user sync, or marketplace distribution. Those belong to Phase 4.
</user_constraints>

---

## Project Constraints (from GEMINI.md)

1. **Subagent Dispatch Rule (Antigravity Runtime):**
   - Use `invoke_subagent` tool for all subagent delegations (`gsd-executor`, `gsd-planner`, `gsd-verifier`, `gsd-plan-checker`).
   - Do NOT treat the absence of a tool named `Agent` as missing subagent capabilities.
   - Subagents run asynchronously in the background; receive completion signals via incoming system messages without busy polling.
2. **Code Quality & CI Standards:**
   - **Python:** Run `ruff check src tests` and `mypy src` before committing code. All imports must be used, and types strictly sound.
   - **Web Studio:** Run `npm run build` in `web/` to type-check and bundle the frontend (`tsc --noEmit && vite build`).
   - **Tests:** All pytest tests in `tests/` and Vitest unit tests in `web/` must pass.

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| **WORK-01** | User can undo (Ctrl+Z) and redo (Ctrl+Y / Ctrl+Shift+Z) any parameter adjustment, preset switch, or layer change through a non-destructive immutable history stack. | `structuredClone()` state snapshots bounded to depth 50 with FIFO eviction. Continuous slider debounce window (300ms) groups rapid input ticks into a single atomic history state; discrete actions commit immediately. |
| **WORK-02** | User can recover from accidental tab reloads or browser crashes via automatic temporary session state snapshotting. | Continuous sync to `sessionStorage` for lightweight JSON state + temporary IndexedDB (`idb`) for raw media Blobs by UUID reference. On boot, non-blocking banner prompts user to restore or discard cleanly. |
| **WORK-03** | User can composite multiple media layers with independent transform controls, opacity, and blend modes (Normal, Multiply, Screen, Add). | Zustand layer deck data structure; Three.js TSL bottom-up compositing pipeline using `PassPool` intermediate targets with linear color space Porter-Duff math and affine UV quad transform matrices. |
| **WORK-04** | User can create and animate parameter keyframes along an interactive timeline with linear and eased interpolation. | Keyframe track schema (`timeMs`, `value`, `easing`); zero-churn RAF interpolation evaluator driving Three.js TSL `UniformNode.value` directly; additive/multiplicative Web Audio frequency modulation offset. |
| **WORK-05** | User can inspect a split-screen or swipeable before/after comparison between original input media and processed retro output. | Viewport comparison shader node branching on `uv().x` against a normalized split-coordinate uniform with locked camera transform; hold-to-compare (`\`) keyboard toggle with input suppression. |
| **WORK-06** | User can export high-resolution media where exported dimensions, aspect ratios, fonts, and colors exactly match the real-time viewport preview. | Dedicated offscreen `StudioPipeline` at target resolution (1080p, 4K); resolution scale normalization factor $S = W_{export} / W_{preview}$ proportionally scaling ASCII `cellScale`, `charSpacing`, and scanlines. |
| **WORK-07** | User can manage multiple exports in a non-blocking export queue with pause, resume, and cancellation controls. | Reactive Export Queue manager with concurrency limits (concurrent client workers $\le 2$, strictly serialized backend FFmpeg jobs $= 1$ to prevent Render 503 collisions), status telemetry, and `cancelExport` cleanup hooks. |
</phase_requirements>

---

## Summary

Phase 3 transitions dithr from a single-stack shader toy into a creative workstation and export suite. It introduces non-destructive editing history, crash-resilient session recovery, multi-layer compositing, keyframe timeline automation, real-time split comparisons, and preview-faithful high-resolution batch export.

The technical architecture builds directly on the Phase 2 Shader Engine 2.0 foundation (`StudioPipeline`, `GraphCompiler`, `PassPool`, `EffectRegistry`, and TSL nodes). To support multi-layer workflows without VRAM exhaustion, each layer's effect passes compile into intermediate `RenderTarget`s managed by `PassPool`. The master compositing pass executes bottom-up linear blending (`normal`, `multiply`, `screen`, `add`) with affine UV transforms (position, scale, rotation) evaluated in shader code.

For timeline animation, keyframes are evaluated deterministically in the requestAnimationFrame render loop and written directly into Three.js TSL `UniformNode.value`s, completely bypassing React reconciliation for zero render churn. High-resolution exports (PNG, JPEG, SVG, WebM, MP4, GIF) are rendered via an isolated offscreen canvas instance with normalized ASCII font metrics, ensuring 1:1 parity with the interactive preview. Backend transcode jobs are strictly serialized to respect Render's free-tier single-worker ceiling, while client exports run concurrently.

**Primary recommendation:** Decouple preview rendering, export rendering, and state management cleanly: drive TSL shader uniforms directly from RAF for timeline and audio without triggering React state updates; store media blobs by immutable UUID in IndexedDB (`idb`) while keeping lightweight JSON state snapshots in `sessionStorage` and Zustand history; and render exports in an isolated offscreen pipeline that proportionally scales glyph metrics.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| **Layer State Management** | Browser / Client (Zustand) | Local Storage (`sessionStorage`) | Layer hierarchy, order, selection, transforms, and effect stack settings live in memory and sync synchronously for instant UI reactivity. |
| **Media Blob Caching** | Browser / Storage (IndexedDB `idb`) | Browser / Memory (Object URLs) | Large images and video clips cannot fit in `sessionStorage` (5MB limit); IndexedDB provides asynchronous, quota-friendly blob persistence keyed by immutable UUID. |
| **Layer Pass Evaluation** | Client GPU (Three.js WebGPU / TSL) | Engine (`PassPool`) | Intermediate effect passes per layer must execute on the GPU into pooled HalfFloat/RGBA targets without allocating new VRAM per frame. |
| **Multi-Layer Compositing** | Client GPU (Compositing TSL Pass) | Client Engine (`StudioPipeline`) | Blending math and layer quad transform UV calculations execute in hardware in linear light color space. |
| **Timeline Keyframe Interpolation** | Client Engine (RAF Loop) | Client GPU (TSL Uniforms) | Interpolation math (cubic Bezier / polynomial curves) evaluates at 60 FPS in JavaScript and mutates TSL uniforms in-place without React re-renders. |
| **Before/After Comparison** | Client GPU (Split TSL Shader) | Browser / Client UI (HUD Overlay) | Shader conditionally displays raw vs. processed texture based on split coordinate uniform; HUD renders draggable divider line. |
| **Offscreen High-Res Export** | Client Engine (Offscreen Pipeline) | Client Web Workers (`gifenc`, WebM) | Isolated offscreen canvas renders at 1080p/4K; client workers handle GIF and WebM encoding without freezing the main canvas. |
| **Video Transcoding & Muxing** | Backend API (`FastAPI` + `FFmpeg`) | Client Export Queue Manager | MP4 h.264 encoding and server-side audio muxing run on backend worker; queue manager serializes jobs to respect concurrency lock. |
| **Keyboard Shortcuts & Focus Trap** | Browser / Client DOM Events | Viewport UI Components | Centralized keydown/keyup listener intercepts global shortcuts with strict filtering on active form inputs and sliders. |

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `three` (WebGPU / TSL) | `^0.187.0` [VERIFIED: web/package.json:18] | Primary GPU shader pipeline, TSL node materials, `RenderTarget` allocation | Standard 3D/shader runtime for dithr; provides cross-platform WebGPU with seamless WebGL2 fallback and node-based material shading. |
| `zustand` | `^5.1.0` [VERIFIED: web/package.json:19] | Workspace state, layer deck, timeline state, undo/redo history | Minimalist, unopinionated React state store; allows reading and mutating state outside React render loops (critical for 60 FPS RAF uniform injection). |
| `react` / `react-dom` | `^19.3.1` [VERIFIED: web/package.json:16-17] | Studio UI panels, layer deck, timeline UI, modal dialogs | Standard reactive UI layer with concurrent rendering and hooks. |
| `idb` | `8.0.4` [VERIFIED: npm registry] | Temporary session media blob caching and crash recovery | Lightweight, promise-based wrapper over raw IndexedDB (`jakearchibald/idb`), zero dependencies, tiny footprint (1.2KB), eliminates IndexedDB callback spaghetti. |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `lucide-react` | `^1.74.0` [VERIFIED: web/package.json:15] | UI iconography (layers, eye, lock, play, pause, undo, redo, split) | Consistent Grainrad monochrome aesthetics across dockable rails and transport bars. |
| `gifenc` | `^1.0.3` [VERIFIED: web/package.json:14] | High-speed client-side animated GIF quantization and encoding | Client GIF export without server overhead; runs inside Web Worker with memory bounds. |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `idb` (8.0.4) | `localforage` | `localforage` has legacy fallbacks (WebSQL, localStorage) and larger bundle weight; `idb` is modern, promise-first, and fits standard IndexedDB transactions. |
| Native `structuredClone()` | `immer` | `immer` introduces proxy overhead on large state trees and complex mutation syntax; native `structuredClone()` is built into all modern browsers, handles deep cloning of POJOs instantly, and produces 100% detached immutable snapshots. |
| In-place TSL uniform mutation | React state in RAF | Updating React state at 60 FPS triggers massive component churn, GC pauses, and dropped frames; mutating `uniformNode.value` directly in the RAF loop has 0 React re-renders and 60 FPS fluid playback. |

**Installation:**
```bash
npm install idb@8.0.4 --prefix web
```

**Version verification:**
- `idb`: version `8.0.4` verified via `npm view idb version` (published 2026-10-06).

---

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `idb` | npm | ~8 yrs | 36.4M/wk | https://github.com/jakearchibald/idb | [OK] | Approved |

- **Packages removed due to [SLOP] verdict:** none
- **Packages flagged as suspicious [SUS]:** none
- **Postinstall inspection:** `npm view idb scripts.postinstall` returned `null` [VERIFIED: npm registry]. Clean package.

---

## Architecture Patterns

### System Architecture Diagram

```
[ Media File / Camera / 3D Gen ]
               │
               ▼
   [ IndexedDB Media Store (idb) ] ── (UUID Ref) ──► [ Zustand Workspace Store ]
                                                              │
                    ┌─────────────────────────────────────────┴─────────────────────────────────────────┐
                    ▼                                                                                   ▼
    [ Layer Deck (Multi-Layer) ]                                                        [ History Manager (Undo/Redo) ]
       Layer 0: Background Media                                                           - structuredClone() snapshots
       Layer 1: Graphic / Text Mask                                                        - 300ms continuous debounce
       Layer 2: Foreground ASCII                                                           - FIFO depth limit (50)
                    │
                    ▼
   [ Layer Pass Evaluation (PassPool) ]
      Layer 0 Passes ──► Target 0 (HalfFloat)
      Layer 1 Passes ──► Target 1 (HalfFloat)
                    │
                    ▼
   [ Master Compositing Pass (TSL) ] ◄── Affine Transforms (Pos, Scale, Rot)
      - Bottom-up Porter-Duff math    ◄── Layer Opacity & Blend Mode (Normal, Multiply, Screen, Add)
      - Linear light working space
                    │
                    ▼
     [ Before/After Split Node ] ◄────── Split Position Uniform (0..1) / Hold ('\')
     (Original vs Processed Quad) ◄────── Locked Pan/Zoom Ortho Camera
                    │
                    ├─────────────────────────────────────────────────┐
                    ▼                                                 ▼
      [ Interactive Viewport Canvas ]                 [ Isolated Offscreen Export Pipeline ]
      - 60 FPS RAF loop                               - 1080p / 4K Target Backing Canvas
      - Timeline Evaluator (Zero-Churn Uniforms)      - Proportional Glyph Scaling (S = W_exp / W_prev)
      - Audio Reactivity Modulator                    - Non-Blocking Batch Export Queue
                                                        ├── Client Jobs (Concurrent <= 2)
                                                        └── Server Jobs (Strictly Serialized = 1)
```

### Recommended Project Structure

```
web/src/
├── components/
│   ├── canvas/
│   │   ├── CenterStage.tsx            # Viewport canvas & RAF loop integration
│   │   ├── ViewportHUD.tsx            # Zoom/pan, theme, comparison split handles
│   │   └── SplitDivider.tsx           # Draggable comparison divider overlay
│   ├── layout/
│   │   ├── LeftRail.tsx               # Dockable navigation (Layers, Presets)
│   │   ├── RightRail.tsx              # Dockable inspector (Layer Transform, Stack)
│   │   └── TimelineTray.tsx           # Collapsible bottom timeline dock
│   ├── panels/
│   │   ├── LayerDeckPanel.tsx         # Layer cards, reorder, eye/lock toggles
│   │   ├── LayerTransformPanel.tsx    # Position, scale, rotation, opacity, blend
│   │   ├── TimelinePanel.tsx          # Keyframe tracks, transport, scrubber, curves
│   │   └── ExportQueueDrawer.tsx      # Batch export queue list, progress, cancel
│   └── modals/
│       ├── RecoveryPromptBanner.tsx   # "Restore previous session?" banner
│       └── ExportModal.tsx            # Export setup dialog (dimensions, format)
├── engine/
│   ├── Pipeline.ts                    # Extended multi-layer studio pipeline
│   ├── compositing/
│   │   ├── LayerCompositor.ts         # Master pass ping-pong & layer evaluator
│   │   └── blendModes.ts              # TSL linear blend nodes (Normal, Mult, Screen, Add)
│   ├── timeline/
│   │   ├── KeyframeEvaluator.ts       # Deterministic RAF interpolation math
│   │   └── easing.ts                  # Linear, easeIn, easeOut, easeInOut curves
│   └── export/
│       └── OffscreenExportPipeline.ts # Isolated 1:1 parity rendering pipeline
├── export/
│   ├── queue/
│   │   ├── ExportQueueManager.ts      # Concurrency controller (client <= 2, server = 1)
│   │   └── types.ts                   # Queue job definitions and state machine
│   └── ...
├── services/
│   └── sessionRecovery.ts             # sessionStorage + IndexedDB (idb) sync engine
├── store/
│   ├── useStudioStore.ts              # Root store combining layers, timeline, queue
│   ├── historySlice.ts                # Undo/redo stack, 300ms debounce, snapshotting
│   ├── layersSlice.ts                 # Layer CRUD, reordering, transform actions
│   └── timelineSlice.ts               # Timeline transport, keyframe CRUD
└── types/
    ├── workspace.ts                   # WorkspaceProjectState_v1 schema
    └── timeline.ts                    # KeyframeTrack, Keyframe, Easing types
```

---

### Pattern 1: Multi-Layer Compositing with PassPool Ping-Pong & TSL Quad Transforms

**What:** Each layer has an independent media source, an independent effect stack, an affine transform (position $(x, y)$, scale $(s_x, s_y)$, rotation $\theta$), opacity $\alpha \in [0, 1]$, and a blend mode (`normal`, `multiply`, `screen`, `add`).  
**When to use:** Multi-track visual composition (D-05, D-06, WORK-03).  
**How it works:**
1. For each visible layer, evaluate its effect stack passes into an intermediate `THREE.RenderTarget` acquired from `PassPool`.
2. Composite layers bottom-up:
   - For layer 0 (bottom-most), render it directly into accumulator target $T_A$.
   - For subsequent layers $i \ge 1$, bind $T_A$ as the base texture and layer $i$ target as the blend texture into a compositing pass material.
   - The compositing pass applies inverse affine UV transformation:
     $$u' = (u - 0.5 - x)\cos(-\theta) - (v - 0.5 - y)\sin(-\theta)$$
     $$v' = (u - 0.5 - x)\sin(-\theta) + (v - 0.5 - y)\cos(-\theta)$$
     $$u_{layer} = \frac{u'}{s_x} + 0.5, \quad v_{layer} = \frac{v'}{s_y} + 0.5$$
     If $u_{layer} \notin [0, 1]$ or $v_{layer} \notin [0, 1]$, the layer sample has alpha 0.
   - Blend math executes in linear color space:
     - **Normal:** $C_{out} = C_{base} \cdot (1 - \alpha_{layer}) + C_{layer} \cdot \alpha_{layer}$
     - **Multiply:** $C_{blend} = C_{base} \times C_{layer}$
     - **Screen:** $C_{blend} = 1 - (1 - C_{base})(1 - C_{layer}) = C_{base} + C_{layer} - C_{base} C_{layer}$
     - **Add:** $C_{blend} = \min(1, C_{base} + C_{layer})$
     - Final color with opacity $O$: $C_{out} = C_{base} \cdot (1 - \alpha_{layer} O) + C_{blend} \cdot (\alpha_{layer} O)$
   - Render to accumulator target $T_B$, release $T_A$, and swap accumulator pointers.

---

### Pattern 2: Bounded History Stack (FIFO 50) with 300ms Debounced Continuous Sliders & `structuredClone()`

**What:** Non-destructive undo/redo history tracking that handles both discrete actions and high-frequency continuous slider dragging without heap explosion.  
**When to use:** Non-destructive history (D-01, D-02, WORK-01).  
**Rules:**
1. State snapshots use native `structuredClone()`, capturing all workspace state (layers, transforms, stacks, keyframes, tone, processing) while storing media by immutable reference/UUID.
2. Discrete actions (add/remove/reorder layer, toggle pass, apply preset) immediately create an undo snapshot and clear the redo stack.
3. Continuous actions (dragging tone brightness, cell scale, rotation slider) use a 300ms debounce timer:
   - On drag start: if no transaction is active, record a pre-drag snapshot and start 300ms timer.
   - While dragging: mutate store in-place and push uniform updates to pipeline; reset the 300ms timer.
   - When user stops dragging (timer expires): commit the pre-drag snapshot to `undoStack`, clear `redoStack`, and close transaction.
4. Bounded depth: `if (undoStack.length > 50) undoStack.shift()` (FIFO eviction).

---

### Pattern 3: Zero-Churn Timeline Interpolation & TSL Uniform Direct Mutation in RAF

**What:** Deterministic keyframe animation running at 60 FPS in the requestAnimationFrame loop, updating TSL shader uniforms directly without triggering React re-renders.  
**When to use:** Timeline animation & audio reactivity (D-09, D-11, D-12, WORK-04).  
**How it works:**
1. Keyframe tracks are stored as sorted arrays of `{ timeMs, value, easing }`.
2. In the RAF loop (inside `CenterStage.tsx`):
   - Compute current time $t = \text{playbackTimeMs}$.
   - For each active keyframe track:
     - Find bounding keyframes $K_0 (t_0, v_0)$ and $K_1 (t_1, v_1)$ such that $t_0 \le t \le t_1$.
     - Normalized time $\tau = (t - t_0) / (t_1 - t_0)$.
     - Apply easing function $f(\tau)$:
       - `linear`: $\tau$
       - `easeIn`: $\tau^3$
       - `easeOut`: $1 - (1 - \tau)^3$
       - `easeInOut`: $\tau < 0.5 \,?\, 4\tau^3 : 1 - \frac{(-2\tau + 2)^3}{2}$
     - Interpolated baseline: $V_{base} = v_0 + (v_1 - v_0) \cdot f(\tau)$.
     - If audio reactivity mapping exists for this parameter:
       $$V_{final} = \text{clamp}(V_{base} + \text{bandEnergy} \times \text{amount} \times \text{range}, \min, \max)$$
     - Call `pipeline.updateUniform(instanceId, paramKey, V_{final})`.
3. Directly mutating `uniformNode.value` updates the GPU buffer with zero object allocations and zero React re-render passes.

---

### Pattern 4: Shader Split Comparison with Locked Pan/Zoom

**What:** Real-time side-by-side or draggable split comparison comparing raw input media against final composite output.  
**When to use:** Visual inspection HUD (D-13, D-14, WORK-05).  
**How it works:**
1. A comparison TSL pass takes two inputs: `rawSourceTextureNode` and `processedCompositeTextureNode`.
2. A uniform `splitPosition` ($\in [0, 1]$, default 0.5) and `compareActive` (boolean / 0 or 1) controls the divider.
3. In TSL:
   ```typescript
   const uvCoord = uv();
   const isOriginal = uvCoord.x.lessThan(splitPositionUniform);
   const isDivider = abs(uvCoord.x.sub(splitPositionUniform)).lessThan(dividerWidthUniform);
   const color = isOriginal.select(rawSourceTextureNode, processedCompositeTextureNode);
   const finalColor = isDivider.select(vec4(1.0, 1.0, 1.0, 1.0), color);
   ```
4. For hold-to-compare (`\` key): setting `holdCompareActive` uniform to 1.0 forces display of `rawSourceTextureNode` across the entire viewport.
5. Because both inputs share the same orthographic camera and pan/zoom coordinates, alignment is pixel-locked.

---

### Pattern 5: Decoupled High-Resolution Offscreen Export Pipeline & Serialized Queue

**What:** Isolated rendering pipeline for 1080p and 4K exports with proportional glyph scaling, preventing preview canvas mutation or downscaled captures.  
**When to use:** High-fidelity media export & queue management (D-15, D-16, D-17, D-18, WORK-06, WORK-07).  
**How it works:**
1. Create an offscreen canvas: `const exportCanvas = document.createElement('canvas')`. Set `exportCanvas.width = targetWidth`, `exportCanvas.height = targetHeight`.
2. Instantiate `const exportPipeline = new StudioPipeline({ canvas: exportCanvas })`.
3. **Proportional Metric Normalization (D-16):**
   Compute scale factor $S = targetWidth / previewWidth$.
   Multiply parameter values:
   - `cellScale_export = cellScale * S`
   - `charSpacing_export = charSpacing * S`
   - `scanlineSpacing_export = scanlines.spacing * S`
   - `grainSize_export = grain.size * S`
4. **Queue Scheduler:**
   - Client jobs (PNG, JPEG, SVG, WebM via MediaRecorder, GIF via Web Worker): execute up to 2 concurrent jobs.
   - Server jobs (MP4 / high-framerate transcode): strictly queue sequentially with max 1 active job to respect Render's single-worker ceiling and avoid HTTP 503 `ServerBusyApiError`.
   - Cancellation immediately calls `DELETE /api/export/{id}` (or `cancelExport`) and terminates worker processes.

---

### Anti-Patterns to Avoid

- **Direct DOM Canvas Mutation During Export:** Mutating `canvas.width` on the active CenterStage canvas during export causes visible UI flickering, breaks user interaction, and corrupts interactive pan/zoom. Always use an isolated offscreen canvas instance.
- **Storing Raw Media Blobs in History Snapshots:** Cloning large `File` or `Blob` instances inside `structuredClone()` will exhaust browser memory within 5-10 undo steps. Always store blobs by immutable UUID in IndexedDB and keep only the UUID string in history state.
- **Updating React State in the 60 FPS Render Loop:** Calling Zustand `setState()` or React `useState()` in `requestAnimationFrame` forces re-rendering of all subscribed components 60 times a second, causing severe frame drops. Mutate TSL `uniformNode.value` directly.
- **Unchecked Parallel Backend Transcoding:** Triggering multiple concurrent backend FFmpeg exports will hit the backend concurrency lock and fail with HTTP 503. The client queue manager must serialize server transcode requests.
- **Global Shortcuts Without Focus Trapping:** Intercepting `Delete`, `Space`, or `Ctrl+Z` while a user is typing a layer name or numeric slider input leads to accidental layer deletion or unwanted timeline toggles. Always filter out events when `isInputFocused(event)` is true.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Deep Object State Cloning | Custom recursive deep copy | Native `structuredClone()` | Handles circular references, typed arrays, Maps, Sets, and Date objects natively with optimized C++ speed; built into all modern browsers. |
| IndexedDB Wrapper | Raw callback-based `indexedDB.open()` | `idb` (8.0.4) [VERIFIED: npm registry] | Raw IndexedDB requires convoluted event callbacks (`onupgradeneeded`, `onsuccess`, `onerror`) and manual transaction lifecycle handling. `idb` provides clean async/await promises in 1.2KB. |
| GIF Quantization & Encoding | Custom NeuQuant / Octree JS encoder | `gifenc` (^1.0.3) [VERIFIED: web/package.json:14] | Hand-rolled GIF encoding in JS is notoriously slow; `gifenc` is heavily optimized, handles palette quantization efficiently, and runs smoothly inside Web Workers. |
| Shader Blending Functions | Custom GLSL string concatenation | Three.js TSL (`three/tsl`) | TSL provides type-safe node-based shader composition with automatic shader compilation and dead-code elimination across WebGPU and WebGL2. |
| UUID Generation | Custom `Math.random()` string hasher | Native `crypto.randomUUID()` | Cryptographically secure, RFC 4122 compliant, built into modern browser runtimes with zero dependencies. |

---

## Common Pitfalls & Edge Cases

### Pitfall 1: WebGL/WebGPU Context Loss During High-Resolution Export
**What goes wrong:** Creating a 4K offscreen canvas while the main viewport canvas is active can exceed GPU VRAM limits, triggering `webglcontextlost` or GPU device reset.  
**Why it happens:** Mobile and integrated GPUs (Intel Iris, Apple M-series base) have tight VRAM allocations; allocating multiple 4K HalfFloat render targets simultaneously exhausts available memory.  
**How to avoid:**
1. Check tier budgets via `evaluateTierBudget` before starting export.
2. If on `low` tier or WebGL2, cap export resolution or render frame-by-frame disposing intermediate targets immediately.
3. Listen to `webglcontextlost` via `PassPool.attachContextListeners` and cleanly fail the export job without crashing the interactive session.
**Warning signs:** Console warnings about "Context Lost" or black output frames.

### Pitfall 2: Memory Leaks from Intermediate Render Targets and VideoTextures
**What goes wrong:** Repeatedly adding/deleting layers or creating offscreen pipelines leaks WebGL textures, causing browser tab crashes after 10-15 minutes of editing.  
**Why it happens:** Three.js `RenderTarget`s and `Texture`s are not automatically freed by JavaScript garbage collection; GPU texture handles remain allocated in VRAM until `.dispose()` is explicitly invoked.  
**How to avoid:**
1. All layer intermediate targets must be acquired from `PassPool` and recycled with `passPool.resetFrame()`.
2. When a layer is deleted, call `.dispose()` on its source texture and any cached pipeline materials.
3. Dispose the offscreen export pipeline explicitly in a `finally` block: `exportPipeline.dispose()`.
**Warning signs:** Steady climb in Chrome Task Manager GPU memory while editing layers.

### Pitfall 3: Keyboard Shortcut Collisions During Text/Slider Input
**What goes wrong:** Pressing `Space` while renaming a layer starts timeline playback; pressing `Backspace` deletes the entire layer instead of deleting a character.  
**Why it happens:** Global `window.addEventListener('keydown')` catches all bubbling events regardless of where focus resides.  
**How to avoid:**
Implement strict input focus filtering:
```typescript
function isInputFocused(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[role="combobox"], [role="slider"]')) return true;
  return false;
}
```
**Warning signs:** Layer name input fields losing focus or layers disappearing while typing.

### Pitfall 4: ASCII Character Density Mismatch Between Preview and Export
**What goes wrong:** A 4K export looks like tiny illegible dots because the character cell scale was kept at 10px instead of scaling up with resolution.  
**Why it happens:** Preview canvas is typically ~800x600 (80 columns of 10px characters); a 3840x2160 export with 10px cells creates 384 columns, drastically changing the retro aesthetic.  
**How to avoid:**
Scale `cellScale` and `charSpacing` by $S = W_{export} / W_{preview}$ so the column/row count matches the preview exactly (D-16).  
**Warning signs:** Exported image has 4x more characters than the interactive viewport.

### Pitfall 5: Server Export Concurrency Collisions (HTTP 503)
**What goes wrong:** Submitting two server export jobs quickly causes the second job to fail immediately with HTTP 503 `ServerBusyApiError`.  
**Why it happens:** Backend FastAPI has a strict single-worker concurrency lock to survive on Render free-tier 512MB RAM without OOM kills (`src/api/jobs.py`).  
**How to avoid:**
The client `ExportQueueManager` must enforce a FIFO queue for server jobs, executing exactly one at a time and waiting for `completed` or `failed` state before dispatching the next.  
**Warning signs:** Server error: "Server is currently busy encoding another export job."

---

## Code Examples / Implementation Signatures

### 1. In-Repo Value Verifications & Discrete Quotations

```typescript
// [VERIFIED: web/src/engine/registry/types.ts:21]
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'add';

// [VERIFIED: web/src/types/studio.ts:201]
export type ExportFormat = 'png' | 'jpeg' | 'svg' | 'txt' | 'gif' | 'webm';

// [VERIFIED: web/src/engine/capabilities.ts:8]
export type QualityTier = 'high' | 'medium' | 'low';

// [VERIFIED: web/src/services/exportApi.ts:20]
export interface ExportStatusResponse {
  job_id?: string;
  state: 'capturing' | 'uploading' | 'encoding' | 'completed' | 'failed' | 'cancelled' | 'expired';
  progress?: number;
  error?: string | null;
  download_token?: string | null;
  message?: string;
}

// [VERIFIED: src/api/routes/export.py:39-47]
EXPORT_RESPONSES: dict[int | str, dict[str, Any]] = {
  400: {"description": "Bad Request / Format Validation Failure"},
  401: {"description": "Unauthorized / Invalid Job Token"},
  403: {"description": "Forbidden / Turnstile Verification Failure"},
  404: {"description": "Job Not Found / Expired"},
  413: {"description": "Payload Too Large / Exceeds 50MB Limit"},
  429: {"description": "Rate Limit Exceeded"},
  503: {"description": "Server Busy / Concurrency Lock Active"},
}
```

---

### 2. Layer Compositing TSL Shader Node

```typescript
// Source: Three.js TSL Node Math & Linear Blending Pattern
import { Fn, uv, vec2, vec3, vec4, float, cos, sin, clamp, step } from 'three/tsl';
import type { BlendMode } from '../registry/types';

export function buildLayerCompositeNode(
  baseNode: any,
  layerTextureNode: any,
  transform: {
    position: any; // vec2(x, y)
    scale: any;    // vec2(sx, sy)
    rotation: any; // float(radians)
  },
  opacityUniform: any,
  blendMode: BlendMode
) {
  return Fn(() => {
    const st = uv();
    
    // Inverse Affine Transform around center pivot (0.5, 0.5)
    const centered = st.sub(vec2(0.5, 0.5)).sub(transform.position);
    const cosR = cos(transform.rotation.negate());
    const sinR = sin(transform.rotation.negate());
    
    const rotX = centered.x.mul(cosR).sub(centered.y.mul(sinR));
    const rotY = centered.x.mul(sinR).add(centered.y.mul(cosR));
    
    const layerUv = vec2(rotX, rotY).div(transform.scale).add(vec2(0.5, 0.5));
    
    // Out-of-bounds check (clip to [0, 1])
    const inBounds = step(0.0, layerUv.x)
      .mul(step(layerUv.x, 1.0))
      .mul(step(0.0, layerUv.y))
      .mul(step(layerUv.y, 1.0));
      
    const layerSample = layerTextureNode.sample(layerUv);
    const effectiveAlpha = layerSample.a.mul(opacityUniform).mul(inBounds);
    
    const baseCol = baseNode.rgb;
    const layerCol = layerSample.rgb;
    let blendedCol = layerCol;
    
    if (blendMode === 'multiply') {
      blendedCol = baseCol.mul(layerCol);
    } else if (blendMode === 'screen') {
      blendedCol = vec3(1.0).sub(vec3(1.0).sub(baseCol).mul(vec3(1.0).sub(layerCol)));
    } else if (blendMode === 'add') {
      blendedCol = baseCol.add(layerCol).min(1.0);
    }
    
    // Porter-Duff Over composite in linear light
    const finalRgb = baseCol.mix(blendedCol, effectiveAlpha);
    return vec4(finalRgb, baseNode.a);
  })();
}
```

---

### 3. Debounced History Stack with `structuredClone()`

```typescript
// Source: Standard Undo/Redo Slice Pattern with Bounded FIFO Eviction
import type { WorkspaceProjectState_v1 } from '../types/workspace';

export interface HistorySlice {
  undoStack: WorkspaceProjectState_v1[];
  redoStack: WorkspaceProjectState_v1[];
  isContinuousEditing: boolean;
  debounceTimer: number | null;
  pendingSnapshot: WorkspaceProjectState_v1 | null;
  
  startContinuousAction: (current: WorkspaceProjectState_v1) => void;
  updateContinuousAction: () => void;
  commitDiscreteAction: (snapshot: WorkspaceProjectState_v1) => void;
  undo: () => WorkspaceProjectState_v1 | null;
  redo: () => WorkspaceProjectState_v1 | null;
}

const MAX_HISTORY_DEPTH = 50;

export const createHistorySlice = (set: any, get: any): HistorySlice => ({
  undoStack: [],
  redoStack: [],
  isContinuousEditing: false,
  debounceTimer: null,
  pendingSnapshot: null,

  startContinuousAction: (current) => {
    const { isContinuousEditing, debounceTimer } = get();
    if (!isContinuousEditing) {
      // Clone state BEFORE continuous adjustments start
      set({
        isContinuousEditing: true,
        pendingSnapshot: structuredClone(current),
      });
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    const timer = window.setTimeout(() => {
      const { pendingSnapshot, undoStack } = get();
      if (pendingSnapshot) {
        const nextStack = [...undoStack, pendingSnapshot];
        if (nextStack.length > MAX_HISTORY_DEPTH) nextStack.shift();
        set({
          undoStack: nextStack,
          redoStack: [],
          isContinuousEditing: false,
          pendingSnapshot: null,
          debounceTimer: null,
        });
      }
    }, 300);
    set({ debounceTimer: timer });
  },

  updateContinuousAction: () => {
    const { debounceTimer, pendingSnapshot } = get();
    if (debounceTimer) clearTimeout(debounceTimer);
    const timer = window.setTimeout(() => {
      const { undoStack } = get();
      if (pendingSnapshot) {
        const nextStack = [...undoStack, pendingSnapshot];
        if (nextStack.length > MAX_HISTORY_DEPTH) nextStack.shift();
        set({
          undoStack: nextStack,
          redoStack: [],
          isContinuousEditing: false,
          pendingSnapshot: null,
          debounceTimer: null,
        });
      }
    }, 300);
    set({ debounceTimer: timer });
  },

  commitDiscreteAction: (snapshot) => {
    const { undoStack, debounceTimer, pendingSnapshot } = get();
    if (debounceTimer) clearTimeout(debounceTimer);
    const baseStack = pendingSnapshot ? [...undoStack, pendingSnapshot] : undoStack;
    const nextStack = [...baseStack, structuredClone(snapshot)];
    if (nextStack.length > MAX_HISTORY_DEPTH) nextStack.shift();
    set({
      undoStack: nextStack,
      redoStack: [],
      isContinuousEditing: false,
      pendingSnapshot: null,
      debounceTimer: null,
    });
  },

  undo: () => {
    const { undoStack, redoStack } = get();
    if (undoStack.length === 0) return null;
    const previous = undoStack[undoStack.length - 1];
    const newUndo = undoStack.slice(0, -1);
    set({
      undoStack: newUndo,
      redoStack: [structuredClone(get().getCurrentWorkspaceState()), ...redoStack],
    });
    return previous;
  },

  redo: () => {
    const { undoStack, redoStack } = get();
    if (redoStack.length === 0) return null;
    const next = redoStack[0];
    const newRedo = redoStack.slice(1);
    set({
      undoStack: [...undoStack, structuredClone(get().getCurrentWorkspaceState())],
      redoStack: newRedo,
    });
    return next;
  },
});
```

---

### 4. Deterministic Keyframe Interpolation Math

```typescript
// Source: Keyframe Timeline Animation Math
export type EasingType = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

export function evaluateEasing(tau: number, easing: EasingType): number {
  const t = Math.max(0, Math.min(1, tau));
  switch (easing) {
    case 'linear':
      return t;
    case 'easeIn':
      return t * t * t;
    case 'easeOut':
      return 1 - Math.pow(1 - t, 3);
    case 'easeInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

export function interpolateKeyframes(
  keyframes: { timeMs: number; value: number; easing: EasingType }[],
  timeMs: number
): number {
  if (keyframes.length === 0) return 0;
  if (keyframes.length === 1 || timeMs <= keyframes[0].timeMs) {
    return keyframes[0].value;
  }
  if (timeMs >= keyframes[keyframes.length - 1].timeMs) {
    return keyframes[keyframes.length - 1].value;
  }

  // Binary or linear search for surrounding keyframe bracket
  let i = 0;
  while (i < keyframes.length - 1 && keyframes[i + 1].timeMs <= timeMs) {
    i++;
  }

  const k0 = keyframes[i];
  const k1 = keyframes[i + 1];
  const span = k1.timeMs - k0.timeMs;
  if (span <= 0) return k0.value;

  const tau = (timeMs - k0.timeMs) / span;
  const factor = evaluateEasing(tau, k1.easing);
  return k0.value + (k1.value - k0.value) * factor;
}
```

---

### 5. Proportional Font Normalization in Offscreen Export

```typescript
// Source: Export Parity Pattern (D-15, D-16, WORK-06)
export async function renderOffscreenFrame(
  projectState: WorkspaceProjectState_v1,
  targetWidth: number,
  targetHeight: number,
  previewDimensions: { width: number; height: number }
): Promise<HTMLCanvasElement> {
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = targetWidth;
  exportCanvas.height = targetHeight;

  const pipeline = new StudioPipeline({ canvas: exportCanvas });
  await pipeline.init();

  // Resolution scale factor
  const scale = targetWidth / Math.max(1, previewDimensions.width);

  // Deep clone and scale resolution-dependent parameters
  const scaledAscii = {
    ...projectState.ascii,
    cellScale: projectState.ascii.cellScale * scale,
    charSpacing: projectState.ascii.charSpacing * scale,
  };

  const scaledPost = {
    ...projectState.postProcessing,
    scanlines: {
      ...projectState.postProcessing.scanlines,
      spacing: projectState.postProcessing.scanlines.spacing * scale,
    },
    grain: {
      ...projectState.postProcessing.grain,
      size: projectState.postProcessing.grain.size * scale,
    },
  };

  pipeline.updateAscii(scaledAscii);
  pipeline.updateTone(projectState.tone);
  pipeline.updateProcessing(projectState.processing);
  pipeline.updatePostProcessing(scaledPost);
  pipeline.resize(targetWidth, targetHeight);

  // Render composite
  pipeline.render(projectState.timeline.currentTimeMs * 0.001);

  pipeline.dispose();
  return exportCanvas;
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Mutating visible DOM `<canvas>` for export (`serverExport.ts`) | Isolated offscreen `StudioPipeline` instance at target resolution | Phase 3 | Eliminates viewport disruption, zoom jumping, and DPI distortion during exports. |
| Hard-coded 10px ASCII cells on export | Proportional metric normalization ($S = W_{export} / W_{preview}$) | Phase 3 | Guarantees identical ASCII grid density and scanline cadence between preview and 4K export. |
| Unbounded `setState()` in RAF loop | Direct in-place `UniformNode.value` updates | Phase 2 / Phase 3 | 0 React re-renders during 60 FPS timeline playback and Web Audio reactivity. |
| Single active effect stack | Multi-layer hierarchy with independent stacks and blend modes | Phase 3 | Professional compositing workflow with layer masks, opacity, and transforms. |
| Volatile single-session state | `sessionStorage` JSON + temporary IndexedDB (`idb`) media caching | Phase 3 | Crash and refresh resilience with non-intrusive recovery prompt. |

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Browser IndexedDB allows storing at least 500MB of temporary media Blobs across modern desktop and mobile browsers. | History & Session Recovery | Large video files might hit quota warnings on low-storage mobile browsers; handled via quota try/catch fallback. |
| A2 | Dedicated offscreen `StudioPipeline` can allocate 1080p and 4K `RenderTarget`s on desktop GPUs without WebGPU context crashes. | Export Engine | Low-end integrated GPUs might struggle at 4K; tier budget check will warn user and recommend 1080p export on `low` tier. |

---

## Open Questions (RESOLVED)

1. **How should multi-layer video playback sync across tracks?**
   - *What we know:* Video layers have HTMLVideoElement sources that can play independently.
   - *What's unclear:* Can multiple 1080p video elements play synchronously at 60 FPS without frame lag?
   - *Resolution:* RESOLVED: Limit multi-video layers to 2 active video streams simultaneously; static image and 3D point cloud layers have negligible playback cost. Tier budget guards enforce this limit automatically.
2. **Should temporary media in IndexedDB be automatically purged on clean session close?**
   - *What we know:* Tab close events (`beforeunload`) are unreliable for asynchronous IndexedDB deletes.
   - *Resolution:* RESOLVED: Run a startup janitor that purges orphaned media blobs older than 24 hours on app boot unless currently marked as the active restored session.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Web build & test | ✓ | v24.22.1 | — |
| Three.js WebGPU / WebGL2 | Client Shader Pipeline | ✓ | ^0.187.0 | WebGL2 fallback |
| FastAPI / Python | Backend Export API | ✓ | Python 3.11+ | Client-side export (WebM / GIF) |
| FFmpeg | Backend MP4 Transcoder | ✓ | Subprocess in API container | Client WebM / GIF |
| IndexedDB | Temporary session media cache | ✓ | Native in all target browsers | Memory-only session |

---

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | dithr is a friction-free studio with zero mandatory login. |
| V4 Access Control | yes | Backend single-use download tokens (`issue_download_token`, `consume_download_token`). |
| V5 Input Validation | yes | Magic byte inspection on uploaded media chunks (`validate_magic_bytes`), 50MB payload limits, and JSON schema validation. |
| V6 Cryptography | yes | `crypto.randomUUID()` for unique layer IDs and job identifiers; never hand-roll random seeds. |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Malicious SVG / Script Injection | Tampering | SVG rasterization uses isolated Canvas2D image decoding; no inline script execution or raw innerHTML insertion. |
| Memory Exhaustion DoS (Client) | Denial of Service | History stack capped strictly at 50 states via FIFO; media blobs stored by reference, not duplicated. |
| Backend Job Starvation / OOM | Denial of Service | Strict single-job serialization on backend (`ServerBusyApiError` 503) and 50MB cumulative chunk ceilings per RELY-02. |
| Session Hijacking | Information Disclosure | Session recovery storage is strictly origin-isolated to `sessionStorage` and local browser IndexedDB. |

---

## Sources

### Primary (HIGH confidence)
- `web/src/engine/Pipeline.ts` — Three.js WebGPU/WebGL2 render pipeline execution [VERIFIED: web/src/engine/Pipeline.ts:1-589]
- `web/src/engine/graph/PassPool.ts` — Reusable intermediate render target allocation and lifecycle [VERIFIED: web/src/engine/graph/PassPool.ts:1-150]
- `web/src/engine/capabilities.ts` — GPU capability tiers and budget limits [VERIFIED: web/src/engine/capabilities.ts:1-100]
- `web/src/engine/registry/types.ts` — BlendMode and effect parameter interfaces [VERIFIED: web/src/engine/registry/types.ts:1-53]
- `web/src/store/useStudioStore.ts` — Central studio state management [VERIFIED: web/src/store/useStudioStore.ts:1-260]
- `src/api/routes/export.py` — Production export endpoints and single-job FFmpeg execution lifecycle [VERIFIED: src/api/routes/export.py:1-432]
- `idb` package audit via GSD seam: `node gsd-tools.cjs query package-legitimacy check --ecosystem npm idb` [VERIFIED: npm registry]

### Secondary (MEDIUM confidence)
- Three.js WebGPU TSL Documentation — Node-based material and uniform composition patterns [CITED: threejs.org/docs]

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — Verified package dependencies in `package.json` and registry lookup for `idb`
- Architecture: HIGH — Concrete TSL compositing math, PassPool ping-pong, and zero-churn RAF uniform patterns aligned with Phase 2 engine
- Pitfalls: HIGH — Identified real-world VRAM context loss, memory leaks, and backend 503 concurrency risks

**Research date:** 2026-11-27  
**Valid until:** 2026-12-27 (30 days)  
