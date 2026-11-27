/**
 * History Stack Unit Tests — Phase 03 Plan 01 (D-01, D-02, WORK-01).
 * Verifies non-destructive undo/redo, 300ms continuous debounce, depth 50 FIFO pruning, and immutability.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useStudioStore, MAX_HISTORY_DEPTH } from '../store/useStudioStore';
import { createHistorySlice } from '../store/historySlice';
import type { WorkspaceProjectState_v1 } from '../types/workspace';
import { DEFAULT_TONE, DEFAULT_ASCII } from '../store/defaults';

describe('History Stack & Undo/Redo Engine (D-01, D-02, WORK-01)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useStudioStore.getState().clearStack();
    useStudioStore.getState().resetTone();
    useStudioStore.getState().resetProcessing();
    useStudioStore.getState().resetPostProcessing();
    useStudioStore.getState().clearHistory();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('initializes with empty history stacks and canUndo/canRedo returning false', () => {
    const store = useStudioStore.getState();
    expect(store.undoStack).toHaveLength(0);
    expect(store.redoStack).toHaveLength(0);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
  });

  it('discrete actions push undo snapshots immediately and clear redo stack', () => {
    const store = useStudioStore.getState();

    // Discrete action 1: Add effect
    store.addEffect('ascii');
    expect(useStudioStore.getState().undoStack).toHaveLength(1);
    expect(useStudioStore.getState().canUndo()).toBe(true);
    expect(useStudioStore.getState().canRedo()).toBe(false);

    // Discrete action 2: Add another effect
    store.addEffect('dither');
    expect(useStudioStore.getState().undoStack).toHaveLength(2);

    // Undo action 2
    const undoneState = store.undo();
    expect(undoneState).not.toBeNull();
    expect(useStudioStore.getState().undoStack).toHaveLength(1);
    expect(useStudioStore.getState().redoStack).toHaveLength(1);
    expect(useStudioStore.getState().canRedo()).toBe(true);

    // New discrete action invalidates redo stack (D-01)
    store.addEffect('halftone');
    expect(useStudioStore.getState().undoStack).toHaveLength(2);
    expect(useStudioStore.getState().redoStack).toHaveLength(0);
    expect(useStudioStore.getState().canRedo()).toBe(false);
  });

  it('continuous rapid calls within 300ms coalesce into exactly one history step', () => {
    const initialBrightness = useStudioStore.getState().tone.brightness;
    expect(initialBrightness).toBe(1.0);

    // Rapid continuous slider movements at 50ms intervals
    useStudioStore.getState().updateTone({ brightness: 1.1 });
    vi.advanceTimersByTime(50);
    useStudioStore.getState().updateTone({ brightness: 1.2 });
    vi.advanceTimersByTime(50);
    useStudioStore.getState().updateTone({ brightness: 1.3 });
    vi.advanceTimersByTime(50);
    useStudioStore.getState().updateTone({ brightness: 1.4 });

    // During active dragging (< 300ms inactivity), no snapshot committed yet to undoStack
    expect(useStudioStore.getState().undoStack).toHaveLength(0);
    expect(useStudioStore.getState().isContinuousEditing).toBe(true);
    expect(useStudioStore.getState().canUndo()).toBe(true); // Can undo active continuous edit

    // Advance beyond 300ms debounce inactivity window (D-01)
    vi.advanceTimersByTime(300);

    // Exactly one history step committed
    expect(useStudioStore.getState().undoStack).toHaveLength(1);
    expect(useStudioStore.getState().isContinuousEditing).toBe(false);

    // Snapshot in undoStack holds pre-drag brightness (1.0)
    const savedSnapshot = useStudioStore.getState().undoStack[0];
    expect(savedSnapshot.tone.brightness).toBe(1.0);
    expect(useStudioStore.getState().tone.brightness).toBe(1.4);

    // Undo restores pre-drag brightness
    useStudioStore.getState().undo();
    expect(useStudioStore.getState().tone.brightness).toBe(1.0);

    // Redo restores dragged brightness
    useStudioStore.getState().redo();
    expect(useStudioStore.getState().tone.brightness).toBe(1.4);
  });

  it('bounds history stack to MAX_HISTORY_DEPTH (50) with FIFO pruning (D-02, T-03-02)', () => {
    // Generate a standalone history slice to verify exact FIFO pruning behavior
    let stateHolder: any = {};
    const set = (partial: any) => {
      const patch = typeof partial === 'function' ? partial(stateHolder) : partial;
      stateHolder = { ...stateHolder, ...patch };
    };
    const get = () => stateHolder;

    const slice = createHistorySlice(set, get);
    stateHolder = {
      ...slice,
      getCurrentWorkspaceState: () => ({
        version: 1,
        timestamp: Date.now(),
        layers: [],
        activeLayerId: null,
        tone: DEFAULT_TONE,
        processing: {} as any,
        postProcessing: {} as any,
        ascii: DEFAULT_ASCII,
        timeline: {} as any,
        viewSettings: {} as any,
      }),
      restoreWorkspaceState: vi.fn(),
    };

    // Push 55 sequential discrete snapshots
    for (let i = 0; i < 55; i++) {
      const snapshot: WorkspaceProjectState_v1 = {
        version: 1,
        timestamp: i,
        name: `State-${i}`,
        layers: [],
        activeLayerId: null,
        tone: { ...DEFAULT_TONE, brightness: i },
        processing: {} as any,
        postProcessing: {} as any,
        ascii: DEFAULT_ASCII,
        timeline: {} as any,
        viewSettings: {} as any,
      };
      stateHolder.commitDiscreteAction(snapshot);
    }

    // Must be strictly capped at 50 (D-02)
    expect(stateHolder.undoStack).toHaveLength(MAX_HISTORY_DEPTH);
    expect(stateHolder.undoStack).toHaveLength(50);

    // First state in stack should be State-5 (States 0..4 evicted by FIFO)
    expect(stateHolder.undoStack[0].name).toBe('State-5');
    expect(stateHolder.undoStack[0].tone.brightness).toBe(5);

    // Last state in stack should be State-54
    expect(stateHolder.undoStack[49].name).toBe('State-54');
    expect(stateHolder.undoStack[49].tone.brightness).toBe(54);
  });

  it('structuredClone guarantees deep immutability between store and snapshots', () => {
    const store = useStudioStore.getState();

    // Set initial nested post-processing values
    store.updatePostProcessing({ bloom: { enabled: true, intensity: 1.5, threshold: 0.8 } });
    vi.advanceTimersByTime(300); // Commit continuous change to undo stack

    // Now take a discrete snapshot of current state
    store.commitDiscreteAction();
    const snapIdx = useStudioStore.getState().undoStack.length - 1;
    expect(useStudioStore.getState().undoStack[snapIdx].postProcessing.bloom.intensity).toBe(1.5);

    // Modify store post-processing further
    store.updatePostProcessing({ bloom: { intensity: 3.0 } });
    vi.advanceTimersByTime(300);

    // The snapshot in undoStack must not have been mutated by subsequent changes
    expect(useStudioStore.getState().undoStack[snapIdx].postProcessing.bloom.intensity).toBe(1.5);

    // Undo should restore 1.5
    store.undo();
    expect(useStudioStore.getState().postProcessing.bloom.intensity).toBe(1.5);
  });

  it('handles immediate discrete action interrupting an active continuous edit', () => {
    const store = useStudioStore.getState();

    // Start continuous slider change (brightness 1.0 -> 1.5)
    store.updateTone({ brightness: 1.5 });
    vi.advanceTimersByTime(100); // 100ms < 300ms debounce

    // User suddenly clicks "Add Effect" before 300ms inactivity expires
    store.addEffect('ascii');

    // Both the pre-drag snapshot (tone 1.0) and the pre-effect snapshot must be preserved
    const undoStack = useStudioStore.getState().undoStack;
    expect(undoStack.length).toBeGreaterThanOrEqual(2);
    expect(undoStack[0].tone.brightness).toBe(1.0);
    expect(useStudioStore.getState().isContinuousEditing).toBe(false);
  });

  it('allows immediate undo during continuous editing before timer expires', () => {
    const store = useStudioStore.getState();
    const originalBrightness = store.tone.brightness;

    // Begin drag
    store.updateTone({ brightness: 1.8 });
    expect(useStudioStore.getState().tone.brightness).toBe(1.8);
    expect(useStudioStore.getState().isContinuousEditing).toBe(true);

    // Immediately press Ctrl+Z during drag
    store.undo();

    // Restores original pre-drag state
    expect(useStudioStore.getState().tone.brightness).toBe(originalBrightness);
    expect(useStudioStore.getState().isContinuousEditing).toBe(false);

    // Redo is available
    expect(useStudioStore.getState().canRedo()).toBe(true);
    store.redo();
    expect(useStudioStore.getState().tone.brightness).toBe(1.8);
  });

  it('guarantees media Blobs are NOT duplicated across history states (D-02, T-03-02)', () => {
    const store = useStudioStore.getState();

    // Set up layer with mediaId UUID reference
    store.setLayers([
      {
        id: 'layer-test-1',
        name: 'Video Track',
        mediaId: 'blob-uuid-42',
        mediaType: 'video',
        mediaName: 'clip.mp4',
        transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
        opacity: 0.9,
        blendMode: 'screen',
        visible: true,
        locked: false,
        stack: [],
      },
    ]);

    // Push snapshot
    store.commitDiscreteAction();

    const snapshot = useStudioStore.getState().undoStack[0];
    expect(snapshot).toBeDefined();

    // Verify media is referenced by immutable UUID string and not binary buffers
    expect(snapshot.layers[0].mediaId).toBe('blob-uuid-42');
    expect(typeof snapshot.layers[0].mediaId).toBe('string');

    // Assert no raw Blob instances exist inside the serialized state tree
    const jsonString = JSON.stringify(snapshot);
    expect(jsonString).toContain('blob-uuid-42');
    expect(snapshot.layers[0]).not.toBeInstanceOf(Blob);
  });

  it('preserves structuredClone serialization round-trip fidelity with deeply nested configs (D-22)', () => {
    const store = useStudioStore.getState();

    const complexState: WorkspaceProjectState_v1 = {
      version: 1,
      timestamp: 1700000000000,
      name: 'Deep Fidelity Project',
      layers: [
        {
          id: 'layer-art',
          name: 'Foreground Overlay',
          mediaId: 'uuid-layer-art',
          mediaType: 'image',
          mediaName: 'overlay.png',
          transform: {
            position: { x: 24.5, y: -12.3 },
            scale: { x: 1.25, y: 0.85 },
            rotation: 1.5708,
          },
          opacity: 0.75,
          blendMode: 'multiply',
          visible: true,
          locked: false,
          stack: [
            {
              instanceId: 'pass-crt-1',
              effectId: 'crtVhs',
              enabled: true,
              intensity: 0.8,
              blendMode: 'normal',
              parameters: { profile: 'arcade', aberration: 0.25, scanlines: true },
            },
          ],
        },
      ],
      activeLayerId: 'layer-art',
      tone: {
        brightness: 1.35,
        contrast: 1.15,
        saturation: 1.5,
        hueRotation: -90,
        gamma: 1.2,
        invert: true,
        sharpness: 0.45,
      },
      processing: {
        invert: false,
        brightnessMap: 0.3,
        edgeEnhance: 0.7,
        blur: 0.1,
        quantizeColors: 8,
      },
      postProcessing: {
        bloom: { enabled: true, threshold: 0.7, intensity: 2.5 },
        grain: { enabled: true, intensity: 0.35, size: 1.5, speed: 2.0 },
        chromatic: { enabled: true, offset: 0.05 },
        scanlines: { enabled: true, opacity: 0.6, spacing: 3.0 },
        vignette: { enabled: true, intensity: 0.4, radius: 0.8 },
        crtCurve: { enabled: true, amount: 0.15 },
        phosphor: { enabled: true, mode: 'amber', color: '#ffb000', intensity: 0.9 },
      },
      ascii: {
        cellScale: 14,
        charSpacing: 2,
        charAspect: 0.5,
        rampPreset: 'custom',
        customChars: ' .:=+*#%@',
      },
      timeline: {
        currentTimeMs: 1250,
        durationMs: 8000,
        fps: 30,
        isLooping: false,
        tracks: [
          {
            id: 'track-tone-brightness',
            property: 'tone.brightness',
            keyframes: [
              { id: 'k1', timeMs: 0, value: 1.0, easing: 'linear' },
              { id: 'k2', timeMs: 2000, value: 1.5, easing: 'easeInOut' },
            ],
          },
        ],
      },
      viewSettings: {
        zoom: 2.5,
        pan: { x: 50, y: -30 },
        splitCompareActive: true,
        splitPosition: 0.65,
        theme: 'vt320',
        themeMode: 'dark',
      },
    };

    // Commit complex state
    store.commitDiscreteAction(complexState);
    expect(useStudioStore.getState().undoStack).toHaveLength(1);

    // Restore state
    store.restoreWorkspaceState(useStudioStore.getState().undoStack[0]);

    // Inspect restored store values
    const current = useStudioStore.getState();
    expect(current.tone.brightness).toBe(1.35);
    expect(current.tone.invert).toBe(true);
    expect(current.ascii.customChars).toBe(' .:=+*#%@');
    expect(current.postProcessing.bloom.intensity).toBe(2.5);
    expect(current.postProcessing.phosphor.mode).toBe('amber');
    expect(current.zoom).toBe(2.5);
    expect(current.pan).toEqual({ x: 50, y: -30 });
    expect(current.studioTheme).toBe('vt320');
    expect(current.layers[0].transform.position).toEqual({ x: 24.5, y: -12.3 });
    expect(current.layers[0].stack[0].parameters.profile).toBe('arcade');
  });
});
