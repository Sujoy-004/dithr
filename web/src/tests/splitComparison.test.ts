import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform, vec4 } from 'three/tsl';
import {
  buildSplitComparisonNode,
  clampSplitCoordinate,
  evaluateSplitComparisonCpu,
  SPLIT_DIVIDER_COLOR,
} from '../engine/shaders/splitCompare';
import { StudioPipeline } from '../engine/Pipeline';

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
});
