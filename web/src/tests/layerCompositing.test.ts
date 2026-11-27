import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform, vec2, vec4, float } from 'three/tsl';
import {
  buildLayerCompositeNode,
  computeLinearBlendCpu,
  transformUvCpu,
  compositeLayerCpu,
} from '../engine/compositing/blendModes';
import { LayerCompositor } from '../engine/compositing/LayerCompositor';
import { PassPool } from '../engine/graph/PassPool';
import type { WorkspaceLayer } from '../types/workspace';
import { StudioPipeline } from '../engine/Pipeline';
import { useStudioStore } from '../store/useStudioStore';

describe('Layer Compositing & Linear Blend Modes (Task 1: D-06, T-03-04, WORK-03)', () => {
  describe('Linear Light Blend Mode Mathematics (D-06)', () => {
    const black: [number, number, number] = [0.0, 0.0, 0.0];
    const white: [number, number, number] = [1.0, 1.0, 1.0];
    const midGray: [number, number, number] = [0.5, 0.5, 0.5];
    const red: [number, number, number] = [1.0, 0.0, 0.0];
    const blue: [number, number, number] = [0.0, 0.0, 1.0];

    it('evaluates normal blend mode to layer color', () => {
      expect(computeLinearBlendCpu(black, red, 'normal')).toEqual([1.0, 0.0, 0.0]);
      expect(computeLinearBlendCpu(midGray, white, 'normal')).toEqual([1.0, 1.0, 1.0]);
    });

    it('evaluates multiply blend mode to C_base * C_layer', () => {
      // White multiplied by any color preserves the color
      expect(computeLinearBlendCpu(white, midGray, 'multiply')).toEqual([0.5, 0.5, 0.5]);
      // Black multiplied by any color produces black
      expect(computeLinearBlendCpu(black, red, 'multiply')).toEqual([0.0, 0.0, 0.0]);
      // Gray * Gray = 0.25
      expect(computeLinearBlendCpu(midGray, midGray, 'multiply')).toEqual([0.25, 0.25, 0.25]);
      // Orthogonal primaries multiply to black
      expect(computeLinearBlendCpu(red, blue, 'multiply')).toEqual([0.0, 0.0, 0.0]);
    });

    it('evaluates screen blend mode to 1 - (1 - C_base) * (1 - C_layer)', () => {
      // Black screened with any color produces the color
      expect(computeLinearBlendCpu(black, red, 'screen')).toEqual([1.0, 0.0, 0.0]);
      // White screened with any color produces white
      expect(computeLinearBlendCpu(white, midGray, 'screen')).toEqual([1.0, 1.0, 1.0]);
      // 0.5 screened with 0.5 = 1 - 0.5 * 0.5 = 0.75
      expect(computeLinearBlendCpu(midGray, midGray, 'screen')).toEqual([0.75, 0.75, 0.75]);
      // Red screened with Blue = [1.0, 0.0, 1.0] (Magenta)
      expect(computeLinearBlendCpu(red, blue, 'screen')).toEqual([1.0, 0.0, 1.0]);
    });

    it('evaluates add blend mode to min(1.0, C_base + C_layer)', () => {
      // 0.5 + 0.5 = 1.0
      expect(computeLinearBlendCpu(midGray, midGray, 'add')).toEqual([1.0, 1.0, 1.0]);
      // Red + Blue = Magenta [1.0, 0.0, 1.0]
      expect(computeLinearBlendCpu(red, blue, 'add')).toEqual([1.0, 0.0, 1.0]);
      // Clamps to 1.0 when sum exceeds 1.0
      expect(computeLinearBlendCpu(white, midGray, 'add')).toEqual([1.0, 1.0, 1.0]);
    });
  });

  describe('2D Inverse Affine UV Transform with Center Pivot (0.5, 0.5)', () => {
    it('preserves center pivot coordinate (0.5, 0.5) under identity transform', () => {
      const res = transformUvCpu(
        { x: 0.5, y: 0.5 },
        { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 }
      );
      expect(res.x).toBeCloseTo(0.5, 6);
      expect(res.y).toBeCloseTo(0.5, 6);
      expect(res.inBounds).toBe(true);
    });

    it('correctly inverts position offset around center pivot', () => {
      // Layer moved by (+0.2, -0.1). Screen coordinate (0.7, 0.4) should map to layer center (0.5, 0.5).
      const res = transformUvCpu(
        { x: 0.7, y: 0.4 },
        { position: { x: 0.2, y: -0.1 }, scale: { x: 1, y: 1 }, rotation: 0 }
      );
      expect(res.x).toBeCloseTo(0.5, 6);
      expect(res.y).toBeCloseTo(0.5, 6);
      expect(res.inBounds).toBe(true);
    });

    it('correctly inverts scale around center pivot', () => {
      // 2x scale: layer is twice as large. Screen coordinate (1.0, 1.0) maps to (0.75, 0.75).
      const res = transformUvCpu(
        { x: 1.0, y: 1.0 },
        { position: { x: 0, y: 0 }, scale: { x: 2, y: 2 }, rotation: 0 }
      );
      expect(res.x).toBeCloseTo(0.75, 6);
      expect(res.y).toBeCloseTo(0.75, 6);
      expect(res.inBounds).toBe(true);
    });

    it('enforces non-zero scale divisor clamping to prevent division by zero (T-03-04)', () => {
      const resZero = transformUvCpu(
        { x: 0.6, y: 0.6 },
        { position: { x: 0, y: 0 }, scale: { x: 0, y: 0 }, rotation: 0 }
      );
      expect(Number.isFinite(resZero.x)).toBe(true);
      expect(Number.isFinite(resZero.y)).toBe(true);
      // Because scale is clamped to 0.0001, (0.6 - 0.5) / 0.0001 + 0.5 = 1000.5 (out of bounds)
      expect(resZero.inBounds).toBe(false);
    });

    it('correctly inverts rotation around center pivot', () => {
      // 90 degrees (pi/2) rotation
      const piOver2 = Math.PI / 2;
      const resCenter = transformUvCpu(
        { x: 0.5, y: 0.5 },
        { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: piOver2 }
      );
      expect(resCenter.x).toBeCloseTo(0.5, 6);
      expect(resCenter.y).toBeCloseTo(0.5, 6);

      // (0.5, 1.0) is +0.5 along Y. After rotating by -pi/2, it becomes +0.5 along X -> (1.0, 0.5)
      const resRotated = transformUvCpu(
        { x: 0.5, y: 1.0 },
        { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: piOver2 }
      );
      expect(resRotated.x).toBeCloseTo(1.0, 6);
      expect(resRotated.y).toBeCloseTo(0.5, 6);
    });

    it('detects out-of-bounds UV coordinates and sets inBounds to false', () => {
      const outLeft = transformUvCpu(
        { x: 0.1, y: 0.5 },
        { position: { x: 0.8, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 }
      );
      expect(outLeft.inBounds).toBe(false);

      const outRight = transformUvCpu(
        { x: 0.9, y: 0.5 },
        { position: { x: -0.6, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 }
      );
      expect(outRight.inBounds).toBe(false);
    });
  });

  describe('Full Layer Compositing & Opacity Attenuation', () => {
    it('returns unmodified base color when out of bounds', () => {
      const base: [number, number, number, number] = [0.2, 0.3, 0.4, 1.0];
      const layer: [number, number, number, number] = [1.0, 0.0, 0.0, 1.0];
      const res = compositeLayerCpu(base, layer, 1.0, 'normal', false);
      expect(res).toEqual([0.2, 0.3, 0.4, 1.0]);
    });

    it('replaces base color at 1.0 opacity in normal blend mode inside bounds', () => {
      const base: [number, number, number, number] = [0.2, 0.3, 0.4, 1.0];
      const layer: [number, number, number, number] = [1.0, 0.0, 0.0, 1.0];
      const res = compositeLayerCpu(base, layer, 1.0, 'normal', true);
      expect(res).toEqual([1.0, 0.0, 0.0, 1.0]);
    });

    it('leaves base color unmodified when layer opacity is 0.0', () => {
      const base: [number, number, number, number] = [0.2, 0.3, 0.4, 1.0];
      const layer: [number, number, number, number] = [1.0, 0.0, 0.0, 1.0];
      const res = compositeLayerCpu(base, layer, 0.0, 'normal', true);
      expect(res).toEqual([0.2, 0.3, 0.4, 1.0]);
    });

    it('smoothly interpolates at 0.5 opacity', () => {
      const base: [number, number, number, number] = [0.0, 0.0, 0.0, 1.0];
      const layer: [number, number, number, number] = [1.0, 1.0, 1.0, 1.0];
      const res = compositeLayerCpu(base, layer, 0.5, 'normal', true);
      expect(res[0]).toBeCloseTo(0.5, 5);
      expect(res[1]).toBeCloseTo(0.5, 5);
      expect(res[2]).toBeCloseTo(0.5, 5);
      expect(res[3]).toBeCloseTo(1.0, 5);
    });

    it('accounts for layer texture alpha transparency', () => {
      const base: [number, number, number, number] = [0.0, 0.0, 0.0, 1.0];
      const layerSemiTransparent: [number, number, number, number] = [1.0, 1.0, 1.0, 0.5];
      // opacity 0.5 * layer alpha 0.5 = 0.25 effective alpha
      const res = compositeLayerCpu(base, layerSemiTransparent, 0.5, 'normal', true);
      expect(res[0]).toBeCloseTo(0.25, 5);
      expect(res[1]).toBeCloseTo(0.25, 5);
      expect(res[2]).toBeCloseTo(0.25, 5);
      expect(res[3]).toBeCloseTo(1.0, 5);
    });
  });

  describe('TSL Node Material Compilation', () => {
    it('constructs valid TSL composite nodes for all four blend modes', () => {
      const dummyTex = new THREE.Texture();
      const baseNode = vec4(0.2, 0.3, 0.4, 1.0);
      const layerTexNode = {
        sample: (_uv: any) => vec4(1.0, 0.0, 0.0, 1.0),
      };
      const transform = {
        position: uniform(vec2(0, 0)),
        scale: uniform(vec2(1, 1)),
        rotation: uniform(float(0)),
      };
      const opacity = uniform(float(1.0));

      const blendModes: Array<'normal' | 'multiply' | 'screen' | 'add'> = [
        'normal',
        'multiply',
        'screen',
        'add',
      ];

      for (const mode of blendModes) {
        const compositeNode = buildLayerCompositeNode(
          baseNode,
          layerTexNode,
          transform,
          opacity,
          mode
        );
        expect(compositeNode).toBeDefined();

        const mat = new THREE.MeshBasicNodeMaterial();
        mat.colorNode = compositeNode;
        expect(mat.colorNode).toBeDefined();
        mat.dispose();
      }
      dummyTex.dispose();
    });
  });

  describe('LayerCompositor & PassPool Ping-Pong Pipeline (Task 2: D-06, D-19, D-20, T-03-03)', () => {
    function makeTestLayer(
      id: string,
      name: string,
      overrides: Partial<WorkspaceLayer> = {}
    ): WorkspaceLayer {
      return {
        id,
        name,
        mediaId: null,
        mediaType: 'image',
        mediaName: `${name}.png`,
        transform: {
          position: { x: 0, y: 0 },
          scale: { x: 1, y: 1 },
          rotation: 0,
        },
        opacity: 1.0,
        blendMode: 'normal',
        visible: true,
        locked: false,
        stack: [],
        ...overrides,
      };
    }

    it('enforces tier budgets and emits non-blocking warning when limits exceeded (D-20, T-03-03)', () => {
      const passPool = new PassPool();
      const warningSpy = vi.fn();
      const compositor = new LayerCompositor({
        passPool,
        onBudgetWarning: warningSpy,
      });

      const fourLayers = [
        makeTestLayer('l1', 'Layer 1'),
        makeTestLayer('l2', 'Layer 2'),
        makeTestLayer('l3', 'Layer 3'),
        makeTestLayer('l4', 'Layer 4'),
      ];

      // Low tier: limit 3
      compositor.syncLayers(fourLayers, 'low');
      const evalLow = compositor.evaluateLayerBudget('low');
      expect(evalLow.exceeded).toBe(true);
      expect(evalLow.allowedLayers.length).toBe(3);
      expect(evalLow.allowedLayers.map((l) => l.id)).toEqual(['l1', 'l2', 'l3']);
      expect(warningSpy).toHaveBeenCalled();

      // Medium tier: limit 6 (4 layers fits within budget)
      const evalMed = compositor.evaluateLayerBudget('medium');
      expect(evalMed.exceeded).toBe(false);
      expect(evalMed.allowedLayers.length).toBe(4);

      // High tier: limit 16
      const evalHigh = compositor.evaluateLayerBudget('high');
      expect(evalHigh.exceeded).toBe(false);
      expect(evalHigh.allowedLayers.length).toBe(4);

      compositor.dispose();
      passPool.disposeAll();
    });

    it('manages layer transforms and in-place uniform updates', () => {
      const passPool = new PassPool();
      const compositor = new LayerCompositor({ passPool });

      const l1 = makeTestLayer('l1', 'Layer 1');
      compositor.syncLayers([l1]);

      compositor.updateLayerTransform('l1', {
        position: { x: 0.1, y: 0.2 },
        scale: { x: 1.5, y: 1.5 },
        rotation: 0.5,
      });
      const updated = compositor.getLayers().find((l) => l.id === 'l1');
      expect(updated?.transform.position).toEqual({ x: 0.1, y: 0.2 });
      expect(updated?.transform.scale).toEqual({ x: 1.5, y: 1.5 });
      expect(updated?.transform.rotation).toBe(0.5);

      compositor.updateLayerOpacity('l1', 0.65);
      expect(compositor.getLayers().find((l) => l.id === 'l1')?.opacity).toBe(0.65);

      compositor.updateLayerBlendMode('l1', 'screen');
      expect(compositor.getLayers().find((l) => l.id === 'l1')?.blendMode).toBe('screen');

      compositor.dispose();
      passPool.disposeAll();
    });

    it('recycles intermediate targets and releases VRAM on dispose (D-19)', () => {
      const passPool = new PassPool();
      const compositor = new LayerCompositor({ passPool });

      const layers = [
        makeTestLayer('bg', 'Background'),
        makeTestLayer('fg', 'Foreground', { blendMode: 'multiply', opacity: 0.8 }),
      ];
      compositor.syncLayers(layers);
      expect(compositor.hasMultipleLayers()).toBe(true);
      expect(compositor.getLayerCount()).toBe(2);

      // Disposing one layer
      compositor.disposeLayer('fg');
      expect(compositor.getLayers().find((l) => l.id === 'fg')).toBeDefined();

      compositor.dispose();
      expect(passPool.getInUseCount()).toBe(0);
      passPool.disposeAll();
    });

    it('integrates cleanly into StudioPipeline maintaining single-stack fallback', () => {
      const canvas = document.createElement('canvas');
      const pipeline = new StudioPipeline({ canvas });

      expect(pipeline.getLayerCompositor()).toBeDefined();

      // Single layer or 0 layers: hasMultipleLayers() is false -> single-stack fallback
      expect(pipeline.getLayerCompositor().hasMultipleLayers()).toBe(false);

      const l1 = makeTestLayer('l1', 'Single Layer');
      pipeline.syncLayers([l1]);
      expect(pipeline.getLayerCompositor().hasMultipleLayers()).toBe(false);

      // Two layers: hasMultipleLayers() becomes true
      const l2 = makeTestLayer('l2', 'Second Layer');
      pipeline.syncLayers([l1, l2]);
      expect(pipeline.getLayerCompositor().hasMultipleLayers()).toBe(true);

      pipeline.dispose();
    });
  });

  describe('layersSlice State & History Integration (Task 3: D-01, D-05, WORK-01, WORK-03)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      useStudioStore.getState().clearHistory();
      useStudioStore.getState().clearStack();
      useStudioStore.getState().setLayers([]);
      useStudioStore.getState().setActiveLayerId(null);
    });

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    it('adds a new layer, sets active ID, and commits a discrete history action', () => {
      const store = useStudioStore.getState();
      expect(store.layers).toHaveLength(0);
      expect(store.undoStack).toHaveLength(0);

      const id = store.addLayer({ name: 'Background Art' });
      expect(id).toBeDefined();

      const state = useStudioStore.getState();
      expect(state.layers).toHaveLength(1);
      expect(state.layers[0].id).toBe(id);
      expect(state.layers[0].name).toBe('Background Art');
      expect(state.activeLayerId).toBe(id);
      expect(state.undoStack).toHaveLength(1);
      expect(state.canUndo()).toBe(true);
    });

    it('duplicates a layer with a unique UUID and cloned stack', () => {
      const store = useStudioStore.getState();
      const parentId = store.addLayer({
        name: 'Original Layer',
        stack: [
          {
            instanceId: 'p-1',
            effectId: 'ascii',
            enabled: true,
            intensity: 1,
            blendMode: 'normal',
            parameters: {},
          },
        ],
      });

      const cloneId = store.duplicateLayer(parentId);
      expect(cloneId).toBeDefined();
      expect(cloneId).not.toBe(parentId);

      const state = useStudioStore.getState();
      expect(state.layers).toHaveLength(2);
      expect(state.layers[1].id).toBe(cloneId);
      expect(state.layers[1].name).toBe('Original Layer Copy');
      expect(state.layers[1].stack).toHaveLength(1);
      // InstanceId of duplicated pass is refreshed
      expect(state.layers[1].stack[0].instanceId).not.toBe('p-1');
      expect(state.activeLayerId).toBe(cloneId);
    });

    it('reorders layers and commits discrete action', () => {
      const store = useStudioStore.getState();
      store.addLayer({ name: 'Bottom' });
      store.addLayer({ name: 'Middle' });
      store.addLayer({ name: 'Top' });

      expect(useStudioStore.getState().layers.map((l) => l.name)).toEqual([
        'Bottom',
        'Middle',
        'Top',
      ]);

      // Move Bottom (index 0) to Top (index 2)
      store.reorderLayers(0, 2);
      expect(useStudioStore.getState().layers.map((l) => l.name)).toEqual([
        'Middle',
        'Top',
        'Bottom',
      ]);
    });

    it('removes a layer and reassigns active layer ID cleanly', () => {
      const store = useStudioStore.getState();
      const l1 = store.addLayer({ name: 'Layer 1' });
      const l2 = store.addLayer({ name: 'Layer 2' });

      expect(useStudioStore.getState().activeLayerId).toBe(l2);

      store.removeLayer(l2);
      const state = useStudioStore.getState();
      expect(state.layers).toHaveLength(1);
      expect(state.layers[0].id).toBe(l1);
      expect(state.activeLayerId).toBe(l1);

      store.removeLayer(l1);
      expect(useStudioStore.getState().layers).toHaveLength(0);
      expect(useStudioStore.getState().activeLayerId).toBeNull();
    });

    it('debounces continuous transform adjustments over 300ms window (D-01)', () => {
      const store = useStudioStore.getState();
      const id = store.addLayer({ name: 'Transform Layer' });
      const initialUndoCount = useStudioStore.getState().undoStack.length;

      // Rapid continuous updates within 300ms
      store.updateLayerTransform(id, { position: { x: 0.1, y: 0.1 } });
      vi.advanceTimersByTime(50);
      store.updateLayerTransform(id, { position: { x: 0.2, y: 0.2 } });
      vi.advanceTimersByTime(50);
      store.updateLayerTransform(id, { position: { x: 0.3, y: 0.3 } });

      // Pending continuous action has not yet committed to undoStack
      expect(useStudioStore.getState().undoStack.length).toBe(initialUndoCount);

      // Advance past 300ms debounce window
      vi.advanceTimersByTime(300);

      // Now exactly one consolidated undo step is committed
      expect(useStudioStore.getState().undoStack.length).toBe(initialUndoCount + 1);

      // Undoing reverts to original position (0, 0)
      store.undo();
      const undoneLayer = useStudioStore.getState().layers.find((l) => l.id === id);
      expect(undoneLayer?.transform.position).toEqual({ x: 0, y: 0 });
    });

    it('debounces continuous opacity slider adjustments over 300ms window (D-01)', () => {
      const store = useStudioStore.getState();
      const id = store.addLayer({ name: 'Opacity Layer', opacity: 1.0 });
      const initialUndoCount = useStudioStore.getState().undoStack.length;

      store.setLayerOpacity(id, 0.8);
      vi.advanceTimersByTime(100);
      store.setLayerOpacity(id, 0.6);
      vi.advanceTimersByTime(100);
      store.setLayerOpacity(id, 0.4);

      expect(useStudioStore.getState().undoStack.length).toBe(initialUndoCount);

      vi.advanceTimersByTime(300);
      expect(useStudioStore.getState().undoStack.length).toBe(initialUndoCount + 1);

      store.undo();
      const undoneLayer = useStudioStore.getState().layers.find((l) => l.id === id);
      expect(undoneLayer?.opacity).toBe(1.0);
    });

    it('toggles visibility and lock, and sets blend modes', () => {
      const store = useStudioStore.getState();
      const id = store.addLayer({ name: 'Toggles Layer' });

      expect(useStudioStore.getState().layers[0].visible).toBe(true);
      store.toggleLayerVisibility(id);
      expect(useStudioStore.getState().layers[0].visible).toBe(false);

      expect(useStudioStore.getState().layers[0].locked).toBe(false);
      store.toggleLayerLock(id);
      expect(useStudioStore.getState().layers[0].locked).toBe(true);

      store.setLayerBlendMode(id, 'multiply');
      expect(useStudioStore.getState().layers[0].blendMode).toBe('multiply');

      store.updateLayerName(id, 'Renamed Layer');
      expect(useStudioStore.getState().layers[0].name).toBe('Renamed Layer');
    });

    it('supports full undo and redo of discrete layer additions and deletions', () => {
      const store = useStudioStore.getState();

      const l1 = store.addLayer({ name: 'First' });
      const l2 = store.addLayer({ name: 'Second' });
      expect(useStudioStore.getState().layers).toHaveLength(2);

      // Undo adding second layer
      store.undo();
      expect(useStudioStore.getState().layers).toHaveLength(1);
      expect(useStudioStore.getState().layers[0].id).toBe(l1);

      // Redo adding second layer
      store.redo();
      expect(useStudioStore.getState().layers).toHaveLength(2);
      expect(useStudioStore.getState().layers[1].id).toBe(l2);
    });
  });
});
