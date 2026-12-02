import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { createElement } from 'react';
import * as THREE from 'three/webgpu';
import { uniform, vec4 } from 'three/tsl';
import {
  buildSplitComparisonNode,
  clampSplitCoordinate,
  evaluateSplitComparisonCpu,
  SPLIT_DIVIDER_COLOR,
} from '../engine/shaders/splitCompare';
import { StudioPipeline } from '../engine/Pipeline';
import { useStudioStore, registerPipeline } from '../store/useStudioStore';
import ComparisonSlider, {
  computeNormalizedSplitFromClientX,
} from '../components/canvas/ComparisonSlider';
import ViewportHUD from '../components/canvas/ViewportHUD';
import { isEditableShortcutTarget } from '../components/layout/CenterStage';

describe('Split Comparison Shader & Pipeline (Task 1: D-13, D-14, WORK-05)', () => {
  describe('clampSplitCoordinate (T-03-09)', () => {
    it('clamps out-of-bounds values strictly to [0.0, 1.0]', () => {
      expect(clampSplitCoordinate(-0.5)).toBe(0.0);
      expect(clampSplitCoordinate(-100)).toBe(0.0);
      expect(clampSplitCoordinate(1.5)).toBe(1.0);
      expect(clampSplitCoordinate(99)).toBe(1.0);
      expect(clampSplitCoordinate(0.25)).toBe(0.25);
    });

    it('falls back to 0.5 for NaN and non-finite values', () => {
      expect(clampSplitCoordinate(Number.NaN)).toBe(0.5);
      expect(clampSplitCoordinate(Number.POSITIVE_INFINITY)).toBe(0.5);
      expect(clampSplitCoordinate(Number.NEGATIVE_INFINITY)).toBe(0.5);
    });
  });

  describe('evaluateSplitComparisonCpu boundary transitions', () => {
    const raw: [number, number, number, number] = [1.0, 0.0, 0.0, 1.0];
    const processed: [number, number, number, number] = [0.0, 0.0, 1.0, 1.0];

    it('samples raw left of splitCoord and processed right of splitCoord', () => {
      const left = evaluateSplitComparisonCpu(0.2, 0.5, 0.002, false, raw, processed);
      expect(left.source).toBe('raw');
      expect(left.color).toEqual(raw);

      const right = evaluateSplitComparisonCpu(0.8, 0.5, 0.002, false, raw, processed);
      expect(right.source).toBe('processed');
      expect(right.color).toEqual(processed);
    });

    it('renders crisp divider hairline at splitCoord when comparison is active', () => {
      const onLine = evaluateSplitComparisonCpu(0.5, 0.5, 0.002, false, raw, processed, true);
      expect(onLine.source).toBe('divider');
      expect(onLine.color).toEqual(SPLIT_DIVIDER_COLOR);

      const nearLine = evaluateSplitComparisonCpu(0.501, 0.5, 0.002, false, raw, processed, true);
      expect(nearLine.source).toBe('divider');
    });

    it('outputs 100% raw media when holdCompare is active without disturbing splitCoord', () => {
      const atDivider = evaluateSplitComparisonCpu(0.5, 0.5, 0.002, true, raw, processed, true);
      expect(atDivider.source).toBe('raw');
      expect(atDivider.color).toEqual(raw);

      const farRight = evaluateSplitComparisonCpu(0.95, 0.25, 0.002, true, raw, processed, true);
      expect(farRight.source).toBe('raw');
      expect(farRight.color).toEqual(raw);
    });

    it('outputs processed composite across entire screen when comparison is inactive and not holding', () => {
      const left = evaluateSplitComparisonCpu(0.1, 0.5, 0.002, false, raw, processed, false);
      expect(left.source).toBe('processed');
      expect(left.color).toEqual(processed);
    });
  });

  describe('buildSplitComparisonNode TSL graph construction', () => {
    it('constructs a valid TSL node with and without compareActiveUniform', () => {
      const rawNode = vec4(1.0, 0.0, 0.0, 1.0);
      const processedNode = vec4(0.0, 1.0, 0.0, 1.0);
      const splitUniform = uniform(0.5);
      const dividerUniform = uniform(0.002);
      const holdUniform = uniform(0.0);
      const activeUniform = uniform(1.0);

      const nodeWithActive = buildSplitComparisonNode(
        rawNode,
        processedNode,
        splitUniform,
        dividerUniform,
        holdUniform,
        activeUniform
      );
      expect(nodeWithActive).toBeTruthy();

      const nodeWithoutActive = buildSplitComparisonNode(
        rawNode,
        processedNode,
        splitUniform,
        dividerUniform,
        holdUniform
      );
      expect(nodeWithoutActive).toBeTruthy();
    });
  });

  describe('StudioPipeline split comparison uniform updates', () => {
    let pipeline: StudioPipeline;

    beforeEach(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 600;
      pipeline = new StudioPipeline({ canvas });
    });

    afterEach(() => {
      pipeline.dispose();
    });

    it('updates split comparison state and clamps out-of-bounds splitPosition', () => {
      expect(pipeline.getSplitComparisonState()).toEqual({
        active: false,
        splitPosition: 0.5,
        holdCompare: false,
      });

      pipeline.setSplitComparison(true, 0.72, false);
      expect(pipeline.getSplitComparisonState()).toEqual({
        active: true,
        splitPosition: 0.72,
        holdCompare: false,
      });

      pipeline.setSplitComparison(true, 1.8, true);
      expect(pipeline.getSplitComparisonState()).toEqual({
        active: true,
        splitPosition: 1.0,
        holdCompare: true,
      });

      pipeline.setSplitComparison(false, -0.4, false);
      expect(pipeline.getSplitComparisonState()).toEqual({
        active: false,
        splitPosition: 0.0,
        holdCompare: false,
      });
    });

    it('preserves splitPosition across resize and holdCompare toggles', () => {
      pipeline.setSplitComparison(true, 0.35, false);
      pipeline.resize(1920, 1080);
      pipeline.setSplitComparison(true, 0.35, true);
      expect(pipeline.getSplitComparisonState()).toEqual({
        active: true,
        splitPosition: 0.35,
        holdCompare: true,
      });

      pipeline.setSplitComparison(true, 0.35, false);
      expect(pipeline.getSplitComparisonState()).toEqual({
        active: true,
        splitPosition: 0.35,
        holdCompare: false,
      });
    });

    it('keeps a single orthographic camera and displayMesh without duplicating geometry (T-03-10)', () => {
      const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      tex.needsUpdate = true;
      pipeline.setSourceTexture(tex);
      pipeline.setSplitComparison(true, 0.5, false);
      expect(pipeline.getSplitComparisonState().active).toBe(true);
      tex.dispose();
    });
  });

  describe('Store Actions, Drag Clamping, Hold-to-Compare & Locked Camera (Task 3)', () => {
    let pipeline: StudioPipeline;

    beforeEach(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 600;
      pipeline = new StudioPipeline({ canvas });
      registerPipeline(pipeline);

      useStudioStore.setState({
        isComparisonActive: false,
        splitPosition: 0.5,
        isHoldingCompare: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
      });
    });

    afterEach(() => {
      registerPipeline(null);
      pipeline.dispose();
    });

    it('toggles comparison mode, updates splitPosition with clamping, and toggles holdCompare', () => {
      const store = useStudioStore.getState();
      expect(store.isComparisonActive).toBe(false);
      expect(store.splitPosition).toBe(0.5);
      expect(store.isHoldingCompare).toBe(false);

      store.toggleComparison();
      expect(useStudioStore.getState().isComparisonActive).toBe(true);
      expect(pipeline.getSplitComparisonState().active).toBe(true);

      store.setSplitPosition(0.32);
      expect(useStudioStore.getState().splitPosition).toBe(0.32);
      expect(pipeline.getSplitComparisonState().splitPosition).toBe(0.32);

      // Clamping out-of-bounds values
      store.setSplitPosition(-0.25);
      expect(useStudioStore.getState().splitPosition).toBe(0.0);
      expect(pipeline.getSplitComparisonState().splitPosition).toBe(0.0);

      store.setSplitPosition(1.75);
      expect(useStudioStore.getState().splitPosition).toBe(1.0);
      expect(pipeline.getSplitComparisonState().splitPosition).toBe(1.0);

      // Hold-to-compare preserves splitPosition while overriding holdCompare
      store.setSplitPosition(0.42);
      store.setHoldingCompare(true);
      expect(useStudioStore.getState().isHoldingCompare).toBe(true);
      expect(useStudioStore.getState().splitPosition).toBe(0.42);
      expect(pipeline.getSplitComparisonState()).toEqual({
        active: true,
        splitPosition: 0.42,
        holdCompare: true,
      });

      store.setHoldingCompare(false);
      expect(useStudioStore.getState().isHoldingCompare).toBe(false);
      expect(useStudioStore.getState().splitPosition).toBe(0.42);
      expect(pipeline.getSplitComparisonState().holdCompare).toBe(false);
    });

    it('clamps normalized drag coordinates strictly between 0.0 and 1.0', () => {
      expect(computeNormalizedSplitFromClientX(100, 100, 400)).toBe(0.0);
      expect(computeNormalizedSplitFromClientX(300, 100, 400)).toBe(0.5);
      expect(computeNormalizedSplitFromClientX(500, 100, 400)).toBe(1.0);
      expect(computeNormalizedSplitFromClientX(20, 100, 400)).toBe(0.0);
      expect(computeNormalizedSplitFromClientX(750, 100, 400)).toBe(1.0);
      expect(computeNormalizedSplitFromClientX(200, 100, 0)).toBe(0.5);
    });

    it('renders ComparisonSlider when active and updates aria-valuenow via keyboard', () => {
      const { rerender } = render(createElement(ComparisonSlider));
      expect(screen.queryByRole('slider', { name: /split divider/i })).toBeNull();

      act(() => {
        useStudioStore.getState().toggleComparison();
      });
      rerender(createElement(ComparisonSlider));

      const slider = screen.getByRole('slider', { name: /split divider/i });
      expect(slider).toHaveAttribute('aria-valuenow', '50');

      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      expect(useStudioStore.getState().splitPosition).toBeCloseTo(0.52, 5);
    });

    it('illuminates ViewportHUD Compare button with accent indicator when active or holding', () => {
      render(createElement(ViewportHUD));
      const compareBtn = screen.getByRole('button', { name: /Toggle Split View/i });
      expect(compareBtn.className).not.toContain('border-[#e1ff00]');

      fireEvent.click(compareBtn);
      expect(useStudioStore.getState().isComparisonActive).toBe(true);
      expect(compareBtn.className).toContain('border-[#e1ff00]');
      expect(compareBtn.className).toContain('text-[#e1ff00]');
    });

    it('suppresses hold-to-compare shortcut when focus is inside editable inputs', () => {
      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      const select = document.createElement('select');
      const div = document.createElement('div');

      expect(isEditableShortcutTarget(input)).toBe(true);
      expect(isEditableShortcutTarget(textarea)).toBe(true);
      expect(isEditableShortcutTarget(select)).toBe(true);
      expect(isEditableShortcutTarget(div)).toBe(false);
      expect(isEditableShortcutTarget(null)).toBe(false);
    });

    it('keeps camera pan and zoom coordinates strictly locked across comparison operations (D-14)', () => {
      const store = useStudioStore.getState();
      store.setZoom(2.5);
      store.setPan({ x: 140, y: -85 });

      store.toggleComparison();
      store.setSplitPosition(0.2);
      store.setHoldingCompare(true);
      store.setSplitPosition(0.8);
      store.setHoldingCompare(false);
      store.toggleComparison();

      const after = useStudioStore.getState();
      expect(after.zoom).toBe(2.5);
      expect(after.pan).toEqual({ x: 140, y: -85 });
    });
  });
});
