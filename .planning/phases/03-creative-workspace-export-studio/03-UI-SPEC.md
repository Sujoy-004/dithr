---
phase: "03"
slug: "creative-workspace-export-studio"
status: approved
reviewed_at: "2026-11-27"
shadcn_initialized: false
preset: none
created: "2026-11-27"
---

# Phase 3 — UI Design Contract

> Visual and interaction contract for frontend creative workspace and export studio. Generated from CONTEXT.md and Grainrad visual design standards.

---

## Design System

| Property | Value |
|----------|-------|
| Tool | none |
| Preset | not applicable |
| Component library | Custom React + Tailwind CSS v4 |
| Icon library | lucide-react (v1.74.0) |
| Font | 'IBM Plex Mono', ui-monospace, Consolas, monospace |
| Theme | Grainrad-inspired monochrome dark palette (`bg-[#0c0d0e]`, `border-[#24272b]`, `text-[#f2f4f7]`, muted `text-[#8b949e]`, accent `text-[#e1ff00]` / `border-[#e1ff00]`) |

---

## Component Inventory

Enumerated by `Get-ChildItem -Recurse web/src/components -Filter *.tsx` — 22 components — custom@workspace — 2026-11-27.

| Component | Import path | Purpose |
|-----------|-------------|---------|
| Dropzone | `../../components/canvas/Dropzone` | Standby file drag-and-drop card and hidden file input for media ingestion |
| MaskHandles | `../../components/canvas/MaskHandles` | On-canvas SVG pointer handles for spatial vignette/box/circular mask positioning |
| ViewportHUD | `../../components/canvas/ViewportHUD` | Floating toolbar pinned bottom-center of stage; zoom, pan reset, playback, tier badge |
| CenterStage | `../../components/layout/CenterStage` | Hardware-accelerated canvas viewport with CSS pan/zoom transform and RAF visibility observer |
| LeftRail | `../../components/layout/LeftRail` | Left docked rail (260px) hosting source triggers, effect stacks, and layer deck |
| RightRail | `../../components/layout/RightRail` | Right docked rail (280px) hosting EffectInspector, ToneControls, ExportDrawer, and Queue |
| Header | `../../components/layout/Header` | Top navigation header with undo/redo buttons, project recovery status, and view toggles |
| ComparisonSlider | `../../components/canvas/ComparisonSlider` | Interactive vertical split-screen slider divider on canvas stage |
| LayerDeck | `../../components/panels/LayerDeck` | Reorderable, toggleable multi-layer stack list with opacity and blend mode controls |
| TimelineTray | `../../components/layout/TimelineTray` | Bottom-docked collapsible keyframe timeline with scrub ruler and transport controls |
| ExportQueueDrawer | `../../components/panels/ExportQueueDrawer` | Batch export job queue panel showing real-time progress, cancellation, and download buttons |
| RecoveryPromptModal | `../../components/modals/RecoveryPromptModal` | Non-intrusive dialog offering to restore or discard previous crashed/refreshed session |

---

## UI Layout & Ergonomics

### 1. Header Toolbar Additions
- **Undo / Redo Buttons:** Placed in the top Header next to project branding. Includes tooltips showing shortcuts (`Ctrl+Z` / `Ctrl+Y`). Disabled state when history stack is at index 0 or head.
- **Before/After Split Toggle:** Split comparison button in ViewportHUD and Header. Active state illuminates with cyan/lime accent badge.

### 2. Layers Panel (Docked in LeftRail)
- Dedicated "Layers" tab in LeftRail alongside "Effects".
- Each layer row displays:
  - Drag handle (icon: `GripVertical`)
  - Layer name (double-click to inline rename)
  - Visibility toggle (icon: `Eye` / `EyeOff`)
  - Lock toggle (icon: `Lock` / `Unlock`)
  - Duplicate button (`Copy`) and Delete button (`Trash2`)
  - Selected layer highlight: 1px border `border-[#e1ff00]/60` with subtle background tint `bg-[#181a1d]`.
  - Nested or contextual slider for Layer Opacity (0–100%) and Blend Mode dropdown (`Normal`, `Multiply`, `Screen`, `Add`).

### 3. Keyframe Parameter Timeline Tray
- Pinned to bottom of the viewport above the status footer, collapsible via a toggle button (`ChevronUp`/`ChevronDown`).
- **Transport Bar:** Play/Pause (`Play`/`Pause`), Loop toggle (`Repeat`), Current Timecode display (`00:00.00 / 00:05.00`), FPS toggle (`30fps` / `60fps`).
- **Track List:** Vertically scrolling track headers matching selected layer and animated parameters.
- **Ruler & Playhead:** Horizontal scrubbable time ruler with dragging yellow playhead line.
- **Keyframe Diamond Nodes:** Interactive diamond indicators on tracks at keyframe timestamps. Hover shows tooltip with value and easing; click selects; `Delete` key removes.

### 4. Before / After Split Viewport
- Full stage vertical line divider with circular dragging pill handle (`SlidersHorizontal`).
- Left side renders Raw Input; right side renders Processed Output (or user-configurable left/right).
- "Hold to Preview Original" shortcut indicator: Press `\` to momentarily show original media without moving the slider.

### 5. Export Queue Drawer / Modal
- Dedicated drawer panel accessible from the Export button.
- Item card layout:
  - Format icon (Image, Video, Text, SVG)
  - Target resolution & preset name (e.g. `1080p WebM · VHS Arcade`)
  - Progress bar with percentage and stage label (`Queued`, `Rendering Frame 42/180`, `Transcoding FFmpeg`, `Ready`)
  - Actions: Cancel (`XCircle`), Download (`Download`), Remove (`Trash2`).
  - Active worker badge: Client Worker (Max 2) or Server Worker (Single active).

---

## Keyboard Shortcuts Specification

| Shortcut | Action | Input Suppression |
|----------|--------|-------------------|
| `Ctrl+Z` / `Cmd+Z` | Undo last state change | Suppressed when typing in `<input>`, `<textarea>`, or contentEditable |
| `Ctrl+Y` / `Cmd+Shift+Z` | Redo state change | Suppressed when typing |
| `Space` | Toggle playback of timeline / media | Suppressed when typing or focusing slider |
| `Delete` / `Backspace` | Delete selected layer or keyframe diamond | Suppressed when typing |
| `Ctrl+D` / `Cmd+D` | Duplicate selected layer | Suppressed when typing |
| `\` (Hold) | Temporary hold-to-compare raw original | Global |

---

## Copywriting & States

- **Session Recovery Prompt:**
  - Header: `"Restore previous session?"`
  - Body: `"We detected an unsaved project from your previous browser session. Would you like to restore your layers and keyframes?"`
  - Actions: `[Discard and Start New]` (secondary) | `[Restore Session]` (primary)
- **Export Queue Statuses:**
  - `Queued`: `"Waiting for worker slot..."`
  - `Client Rendering`: `"Rendering frames offscreen ({progress}%)..."`
  - `Server Transcoding`: `"Encoding video with FFmpeg on server..."`
  - `Completed`: `"Ready for download"`
  - `Failed`: `"Export failed. Click for details."`
  - `Canceled`: `"Job canceled"`
