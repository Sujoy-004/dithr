---
phase: "03"
slug: "creative-workspace-export-studio"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-07"
---

# Phase 03 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Browser Storage → Studio State | Deserializing session state from `sessionStorage` and `IndexedDB` | JSON project/session snapshots & media references |
| User Input Sliders → History Stack | High-frequency parameter adjustments mutating undo stack | Numeric uniform values & layer/timeline deltas |
| Client State → GPU VRAM Allocation | Allocating intermediate render targets for user-created layers | Layer count, texture dimensions, WebGPU/WebGL buffers |
| Layer Transform Inputs → Shader Math | User-provided position, scale, and rotation floats entering TSL uniforms | Floating-point transform uniforms |
| DOM User Events → Store Layer Mutations | User clicks, renames, and reorders layers in the browser DOM | Layer names, ordering, visibility flags |
| RAF Animation Loop → GPU Uniforms | 60 FPS numeric updates streaming into GPU shader buffers | Timeline timestamps & interpolated parameter floats |
| Drag Events → Split Position Uniform | Mouse/touch drag coordinates normalized to GPU shader float | Normalized `[0.0, 1.0]` split coordinate |
| Client Offscreen Canvas → Target Resolution | High-resolution canvas rendering consuming GPU VRAM | Export dimensions, offscreen WebGPU/WebGL targets, Blob URLs |
| Client Queue → Backend API Server | Export transcoding jobs dispatched over HTTP | Export job payloads, progress polls, cancellation tokens |
| Window Keyboard Events → Studio Actions | Keyboard shortcuts mutating application state and layer hierarchy | Global keydown/keyup events |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-03-01 | Tampering | `web/src/services/sessionRecovery.ts` | medium | mitigate | Version field (`version: 1`) validation & safe JSON schema deserialization with fallback to clean state (`sessionRecovery.ts`) | closed |
| T-03-02 | Denial of Service | `web/src/store/historySlice.ts` | high | mitigate | Strict FIFO depth limit of 50 states and media stored by UUID reference (`historySlice.ts`) | closed |
| T-03-03 | Denial of Service | `web/src/engine/compositing/LayerCompositor.ts` | high | mitigate | Tier-budget max active layers (`low: 3`, `medium: 6`) and `PassPool` render target recycling (`LayerCompositor.ts`) | closed |
| T-03-04 | Tampering | `web/src/engine/compositing/blendModes.ts` | medium | mitigate | Non-zero scale divisor clamping (`max(scale, 0.0001)`) in affine UV transform (`blendModes.ts`) | closed |
| T-03-05 | Tampering | `web/src/components/panels/LayerDeckPanel.tsx` | low | mitigate | Sanitized inline rename stripping control chars and enforcing max length 64 (`LayerDeckPanel.tsx`) | closed |
| T-03-06 | Denial of Service | `web/src/components/panels/LayerDeckPanel.tsx` | medium | mitigate | Disabled `+ Add Layer` with capability warning when tier layer ceiling reached (`LayerDeckPanel.tsx`) | closed |
| T-03-07 | Denial of Service | `web/src/engine/timeline/KeyframeEvaluator.ts` | medium | mitigate | Bounded track counts and max 200 keyframes per track (`KeyframeEvaluator.ts`) | closed |
| T-03-08 | Denial of Service | `web/src/components/layout/CenterStage.tsx` | medium | mitigate | Halted RAF loop during `document.hidden` via `visibilitychange` listener (`CenterStage.tsx`) | closed |
| T-03-09 | Tampering | `web/src/components/canvas/ComparisonSlider.tsx` | low | mitigate | Split coordinate strictly clamped to `[0.0, 1.0]` via `clampSplitCoordinate` (`ComparisonSlider.tsx`, `splitCompare.ts`) | closed |
| T-03-10 | Denial of Service | `web/src/engine/shaders/splitCompare.ts` | low | mitigate | Shared orthographic camera matrix and render target textures without duplicating GPU geometry (`splitCompare.ts`) | closed |
| T-03-11 | Denial of Service | `web/src/export/queue/ExportQueueManager.ts` | high | mitigate | Strict single-server-job concurrency lock (`MAX_CONCURRENT_SERVER_JOBS = 1`) (`ExportQueueManager.ts`) | closed |
| T-03-12 | Denial of Service | `web/src/engine/export/OffscreenExportPipeline.ts` | high | mitigate | Explicit `dispose()` of intermediate render targets and offscreen pipeline instances (`OffscreenExportPipeline.ts`) | closed |
| T-03-13 | Repudiation / DoS | `web/src/hooks/useWorkspaceShortcuts.ts` | medium | mitigate | Input suppression check on `INPUT`/`TEXTAREA`/`SELECT`/`isContentEditable` prevents accidental mutations while typing (`useWorkspaceShortcuts.ts`) | closed |
| T-03-14 | Info Disclosure | `web/src/App.tsx` | low | mitigate | Session state recovery scoped strictly to local browser origin storage (`sessionStorage` / `IndexedDB`) (`App.tsx`) | closed |
| T-03-15 | Denial of Service | `web/src/components/panels/ExportDrawer.tsx` | medium | mitigate | `offscreen.dispose()` and cloned `THREE.Texture` disposal in `finally` block; `isObjectUrl: true` for blob URL revocation (`ExportDrawer.tsx`) | closed |
| T-03-16 | Denial of Service | `web/src/export/queue/ExportQueueManager.ts` | medium | mitigate | `resumeResolver` resolved before abort in `cancelJob`/`dispose` so `waitIfPaused()` never leaks (`ExportQueueManager.ts`) | closed |
| T-03-SC | Tampering | `web/package.json` (`idb@8.0.4`, existing deps) | high | mitigate / accept | `idb@8.0.4` audited (8 yrs registry age, 36.4M weekly downloads, 0 postinstall scripts); no unverified packages added in Phase 03 | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| R-03-01 | T-03-SC | Existing runtime dependencies (`lucide-react`, `three`, `zustand`, `react`) pre-vetted in `web/package.json`; `idb@8.0.4` passed package legitimacy audit; no unverified packages introduced in 03-03..03-08 | Phase 03 Security Audit | 2026-12-07 |

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-07 | 17 | 17 | 0 | gsd-secure-phase (L1 ASVS verification) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-07
