import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { useStudioStore, MAX_HISTORY_DEPTH } from '../store/useStudioStore';
import { useWorkspaceShortcuts, isInputFocused } from '../hooks/useWorkspaceShortcuts';
import Header from '../components/layout/Header';
import RecoveryPromptModal from '../components/modals/RecoveryPromptModal';
import { createKeyframe } from '../types/timeline';
import { evaluateAllTracks } from '../engine/timeline/KeyframeEvaluator';
import { evaluateSplitComparisonCpu } from '../engine/shaders/splitCompare';
import {
  computeResolutionScaleFactor,
  scaleAsciiSettings,
} from '../engine/export/OffscreenExportPipeline';
import {
  ExportQueueManager,
  MAX_CONCURRENT_CLIENT_JOBS,
  MAX_CONCURRENT_SERVER_JOBS,
} from '../export/queue/ExportQueueManager';
import {
  SESSION_STORAGE_KEY,
  clearSession,
  hasRecoverableSession,
  loadSession,
  saveSession,
} from '../services/sessionRecovery';

function ShortcutHarness() {
  useWorkspaceShortcuts();
  return React.createElement('div', { 'data-testid': 'shortcut-harness' });
}

function resetStore() {
  useStudioStore.getState().clearHistory();
  useStudioStore.setState({
    layers: [],
    activeLayerId: null,
    activeStack: [],
    selectedPassId: null,
    tracks: [],
    selectedKeyframeId: null,
    timelineIsPlaying: false,
    isHoldingCompare: false,
    isComparisonActive: false,
    splitPosition: 0.5,
    zoom: 1,
    pan: { x: 0, y: 0 },
    mediaType: null,
    isQueueDrawerOpen: false,
    queueJobs: [],
  });
}

describe('useWorkspaceShortcuts (D-21, T-03-13)', () => {
  beforeEach(() => {
    resetStore();
  });

  afterEach(() => {
    cleanup();
    resetStore();
  });

  it('dispatches Ctrl+Z (undo) and Ctrl+Y / Ctrl+Shift+Z (redo) with preventDefault', () => {
    render(React.createElement(ShortcutHarness));

    const store = useStudioStore.getState();
    store.addLayer({ name: 'Layer A' });
    const layerBId = store.addLayer({ name: 'Layer B' });
    expect(useStudioStore.getState().layers).toHaveLength(2);
    expect(useStudioStore.getState().undoStack.length).toBeGreaterThan(0);

    // Ctrl+Z -> undo
    const undoEvent = new KeyboardEvent('keydown', {
      key: 'z',
      ctrlKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(undoEvent);
    });
    expect(undoEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(1);

    // Ctrl+Y -> redo
    const redoEvent = new KeyboardEvent('keydown', {
      key: 'y',
      ctrlKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(redoEvent);
    });
    expect(redoEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(2);
    expect(useStudioStore.getState().layers[1].id).toBe(layerBId);

    // Undo again then Ctrl+Shift+Z -> redo
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })
      );
    });
    expect(useStudioStore.getState().layers).toHaveLength(1);

    const shiftRedoEvent = new KeyboardEvent('keydown', {
      key: 'Z',
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(shiftRedoEvent);
    });
    expect(shiftRedoEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(2);
  });

  it('toggles timeline playback on Space and prevents default page scroll', () => {
    render(React.createElement(ShortcutHarness));
    expect(useStudioStore.getState().timelineIsPlaying).toBe(false);

    const spaceDown = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(spaceDown);
    });
    expect(spaceDown.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().timelineIsPlaying).toBe(true);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', cancelable: true })
      );
    });
    expect(useStudioStore.getState().timelineIsPlaying).toBe(false);
  });

  it('duplicates active layer on Ctrl+D and prevents browser bookmark default', () => {
    render(React.createElement(ShortcutHarness));
    const layerId = useStudioStore.getState().addLayer({ name: 'Base Layer' });
    useStudioStore.getState().setActiveLayerId(layerId);

    const dupEvent = new KeyboardEvent('keydown', {
      key: 'd',
      ctrlKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(dupEvent);
    });

    expect(dupEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(2);
  });

  it('deletes selected keyframe first, otherwise deletes unlocked active layer on Delete/Backspace', () => {
    render(React.createElement(ShortcutHarness));
    const store = useStudioStore.getState();
    const layerId = store.addLayer({ name: 'Target Layer' });
    const track = store.addTrack({
      layerId,
      target: 'opacity',
      paramKey: 'opacity',
      keyframes: [],
    });
    expect(track).not.toBeNull();

    const kf = createKeyframe(500, 0.5, 'linear');
    store.addKeyframe(track!.id, kf);
    store.selectKeyframe(kf.id);

    // First Delete removes the selected keyframe, keeping the layer
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
    });
    expect(useStudioStore.getState().selectedKeyframeId).toBeNull();
    expect(useStudioStore.getState().tracks[0].keyframes).toHaveLength(0);
    expect(useStudioStore.getState().layers).toHaveLength(1);

    // Locked layer is protected from Delete
    useStudioStore.getState().toggleLayerLock(layerId);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
    });
    expect(useStudioStore.getState().layers).toHaveLength(1);

    // Unlock and Delete removes the layer
    useStudioStore.getState().toggleLayerLock(layerId);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true }));
    });
    expect(useStudioStore.getState().layers).toHaveLength(0);
  });

  it('activates hold-to-compare on backslash keydown and releases on keyup', () => {
    render(React.createElement(ShortcutHarness));
    expect(useStudioStore.getState().isHoldingCompare).toBe(false);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', code: 'Backslash' }));
    });
    expect(useStudioStore.getState().isHoldingCompare).toBe(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: '\\', code: 'Backslash' }));
    });
    expect(useStudioStore.getState().isHoldingCompare).toBe(false);
  });

  it('suppresses shortcuts when typing in inputs, textareas, selects, contentEditable, combobox, or slider', () => {
    render(React.createElement(ShortcutHarness));
    const store = useStudioStore.getState();
    const layerId = store.addLayer({ name: 'Protected Layer' });
    store.setActiveLayerId(layerId);

    const elements: HTMLElement[] = [];
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editableDiv = document.createElement('div');
    editableDiv.setAttribute('contenteditable', 'true');
    const combobox = document.createElement('div');
    combobox.setAttribute('role', 'combobox');
    combobox.tabIndex = 0;
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    slider.tabIndex = 0;

    elements.push(input, textarea, select, editableDiv, combobox, slider);
    for (const el of elements) {
      document.body.appendChild(el);
      el.focus();

      const event = new KeyboardEvent('keydown', {
        key: 'Delete',
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(event);
      expect(isInputFocused(event)).toBe(true);
      expect(useStudioStore.getState().layers).toHaveLength(1);

      const spaceEvent = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(spaceEvent);
      expect(useStudioStore.getState().timelineIsPlaying).toBe(false);
      expect(spaceEvent.defaultPrevented).toBe(false);

      const undoEvent = new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(undoEvent);
      expect(useStudioStore.getState().layers).toHaveLength(1);

      el.remove();
    }
  });
});

describe('Phase 3 End-to-End Workspace Integration (WORK-01..07, D-01..22)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStore();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    resetStore();
    sessionStorage.clear();
  });

  it('WORK-01 & D-01/D-02: Header undo/redo buttons reflect stack state and debounce 300ms sliders within 50-depth limit', () => {
    render(React.createElement(Header));
    const undoBtn = screen.getByRole('button', { name: 'Undo' });
    const redoBtn = screen.getByRole('button', { name: 'Redo' });

    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();

    // Discrete action enables Undo
    act(() => {
      useStudioStore.getState().addLayer({ name: 'Layer 1' });
    });
    expect(undoBtn).not.toBeDisabled();

    // Continuous slider burst coalesces after 300ms
    act(() => {
      useStudioStore.getState().updateTone({ brightness: 1.1 });
      useStudioStore.getState().updateTone({ brightness: 1.3 });
      useStudioStore.getState().updateTone({ brightness: 1.5 });
      vi.advanceTimersByTime(350);
    });
    expect(useStudioStore.getState().tone.brightness).toBe(1.5);

    act(() => {
      fireEvent.click(undoBtn);
    });
    expect(useStudioStore.getState().tone.brightness).toBe(1.0);
    expect(redoBtn).not.toBeDisabled();

    act(() => {
      fireEvent.click(redoBtn);
    });
    expect(useStudioStore.getState().tone.brightness).toBe(1.5);

    // Bounded 50-depth FIFO limit
    act(() => {
      for (let i = 0; i < MAX_HISTORY_DEPTH + 10; i++) {
        useStudioStore.getState().commitDiscreteAction();
      }
    });
    expect(useStudioStore.getState().undoStack.length).toBe(MAX_HISTORY_DEPTH);
  });

  it('WORK-02, D-03/D-04 & D-22: WorkspaceProjectState_v1 saves, detects recovery on reload, and restores or discards', async () => {
    useStudioStore.getState().addLayer({ name: 'Recovered Layer', blendMode: 'screen' });
    const snapshot = useStudioStore.getState().getCurrentWorkspaceState();
    expect(snapshot.version).toBe(1);
    expect(snapshot.layers).toHaveLength(1);
    expect(typeof snapshot.timestamp).toBe('number');

    await saveSession(snapshot);
    expect(hasRecoverableSession()).toBe(true);
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).not.toBeNull();

    // Restore flow via RecoveryPromptModal
    let restored = false;
    render(
      React.createElement(RecoveryPromptModal, {
        isOpen: true,
        onRestore: async () => {
          const loaded = await loadSession();
          if (loaded?.state) {
            useStudioStore.getState().restoreWorkspaceState(loaded.state);
            restored = true;
          }
        },
        onDiscard: async () => {
          await clearSession();
        },
      })
    );

    resetStore();
    expect(useStudioStore.getState().layers).toHaveLength(0);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Restore Session/i }));
    });
    expect(restored).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(1);
    expect(useStudioStore.getState().layers[0].name).toBe('Recovered Layer');
    expect(useStudioStore.getState().layers[0].blendMode).toBe('screen');

    // Discard flow clears storage
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Discard and Start New/i }));
    });
    expect(hasRecoverableSession()).toBe(false);
  });

  it('WORK-03 & D-05/D-06: Multi-layer model supports independent transforms, opacity, blend modes, and per-layer stacks', () => {
    const store = useStudioStore.getState();
    const l1 = store.addLayer({ name: 'Base', blendMode: 'normal', opacity: 1 });
    const l2 = store.addLayer({ name: 'Overlay', blendMode: 'multiply', opacity: 0.65 });

    store.updateLayerTransform(l2, {
      position: { x: 24, y: -12 },
      scale: { x: 1.25, y: 1.25 },
      rotation: 0.5,
    });
    store.setLayerBlendMode(l2, 'screen');
    store.setLayerOpacity(l2, 0.8);
    store.setActiveLayerId(l1);
    store.addEffect('dither');

    const layers = useStudioStore.getState().layers;
    expect(layers[0].stack.length).toBe(1);
    expect(layers[1].stack.length).toBe(0);
    expect(layers[1].blendMode).toBe('screen');
    expect(layers[1].opacity).toBeCloseTo(0.8);
    expect(layers[1].transform.position).toEqual({ x: 24, y: -12 });
    expect(layers[1].transform.scale).toEqual({ x: 1.25, y: 1.25 });
    expect(layers[1].transform.rotation).toBe(0.5);

    store.setLayerBlendMode(l2, 'add');
    expect(useStudioStore.getState().layers[1].blendMode).toBe('add');
  });

  it('WORK-04 & D-09/D-11/D-12: Keyframe tracks interpolate with cubic easing and combine with audio reactivity', () => {
    const store = useStudioStore.getState();
    const layerId = store.addLayer({ name: 'Animated Layer' });
    const track = store.addTrack({
      layerId,
      target: 'opacity',
      paramKey: 'opacity',
      keyframes: [
        createKeyframe(0, 0, 'easeInOut'),
        createKeyframe(1000, 1, 'linear'),
      ],
    });
    expect(track).not.toBeNull();

    const result = evaluateAllTracks(
      [track!],
      500,
      null,
      { bass: 0.5, mid: 0.2, treble: 0.1, rms: 0.3 },
      {
        writeUniforms: false,
        getAudioModulation: () => ({
          enabled: true,
          band: 'bass',
          amount: 0.2,
          mode: 'additive',
        }),
      }
    );

    // At t=500ms, easeInOut(0.5) = 0.5, plus additive bass 0.5 * 0.2 = 0.6
    expect(result.values[track!.id]).toBeCloseTo(0.6, 4);
  });

  it('WORK-05 & D-13/D-14: Split comparison clamps divider, respects hold-to-compare, and preserves pan/zoom', () => {
    const store = useStudioStore.getState();
    store.setZoom(2.0);
    store.setPan({ x: 40, y: -20 });
    store.toggleComparison();
    store.setSplitPosition(1.5); // clamped to 1.0

    expect(useStudioStore.getState().isComparisonActive).toBe(true);
    expect(useStudioStore.getState().splitPosition).toBe(1.0);
    expect(useStudioStore.getState().zoom).toBe(2.0);
    expect(useStudioStore.getState().pan).toEqual({ x: 40, y: -20 });

    const rawColor: [number, number, number, number] = [1, 0, 0, 1];
    const processedColor: [number, number, number, number] = [0, 1, 0, 1];

    // Hold-to-compare overrides split and returns raw media
    const held = evaluateSplitComparisonCpu(0.9, 0.5, 0.002, true, rawColor, processedColor, true);
    expect(held.source).toBe('raw');
    expect(held.color).toEqual(rawColor);

    // Normal split at 0.5: left is raw, right is processed
    expect(
      evaluateSplitComparisonCpu(0.25, 0.5, 0.002, false, rawColor, processedColor, true).source
    ).toBe('raw');
    expect(
      evaluateSplitComparisonCpu(0.75, 0.5, 0.002, false, rawColor, processedColor, true).source
    ).toBe('processed');
  });

  it('WORK-06 & D-15/D-16: Offscreen export parity scales glyph parameters proportionally by S = W_export / W_preview', () => {
    const scale = computeResolutionScaleFactor(3840, 1920);
    expect(scale).toBe(2);

    const scaled = scaleAsciiSettings(
      {
        cellScale: 10,
        charSpacing: 2,
        charAspect: 0.5,
        rampPreset: 'standard',
        customChars: '',
      },
      scale
    );

    expect(scaled.cellScale).toBe(20);
    expect(scaled.charSpacing).toBe(4);
    expect(scaled.charAspect).toBe(0.5);
  });

  it('WORK-07 & D-17/D-18/D-19: Export queue enforces client<=2 and server=1 concurrency, tracks progress, and cleans up on cancel', async () => {
    vi.useRealTimers();
    expect(MAX_CONCURRENT_CLIENT_JOBS).toBe(2);
    expect(MAX_CONCURRENT_SERVER_JOBS).toBe(1);

    const queue = new ExportQueueManager();
    const cleanupSpy = vi.fn();
    let releaseServer1!: () => void;
    const server1Gate = new Promise<void>((res) => {
      releaseServer1 = res;
    });

    const serverJob1 = queue.enqueue({
      name: 'clip-1.mp4',
      format: 'mp4',
      target: 'server',
      resolution: { width: 1920, height: 1080 },
      execute: async (ctx) => {
        ctx.registerCancelHandler(cleanupSpy);
        ctx.updateProgress(50, 'Transcoding', 'transcoding');
        await server1Gate;
        return { downloadUrl: 'blob:server-1', isObjectUrl: false };
      },
    });

    const serverJob2 = queue.enqueue({
      name: 'clip-2.mp4',
      format: 'mp4',
      target: 'server',
      resolution: { width: 1920, height: 1080 },
      execute: async () => ({ downloadUrl: 'blob:server-2', isObjectUrl: false }),
    });

    await new Promise((r) => setTimeout(r, 15));
    expect(queue.getJobs().find((j) => j.id === serverJob1.id)?.state).toBe('transcoding');
    expect(queue.getJobs().find((j) => j.id === serverJob2.id)?.state).toBe('pending');

    await queue.cancelJob(serverJob1.id);
    releaseServer1();
    expect(queue.getJobs().find((j) => j.id === serverJob1.id)?.state).toBe('canceled');
    expect(cleanupSpy).toHaveBeenCalledTimes(1);

    await new Promise((r) => setTimeout(r, 15));
    expect(queue.getJobs().find((j) => j.id === serverJob2.id)?.state).toBe('completed');

    // Header Queue button toggles drawer
    render(React.createElement(Header));
    const queueBtn = screen.getByRole('button', { name: 'Toggle export queue' });
    fireEvent.click(queueBtn);
    expect(useStudioStore.getState().isQueueDrawerOpen).toBe(true);
  });
});
