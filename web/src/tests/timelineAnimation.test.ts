/**
 * Keyframe Timeline & Animation Tests — Phase 03 Plan 04 (D-09, D-11, D-12, WORK-04).
 * Verifies cubic easing math, deterministic interpolation boundaries, audio
 * combination, zero-churn uniform injection, and (later) transport/store actions.
 */

import { describe, it, expect, vi } from 'vitest';
import {
  clampUnit,
  easeIn,
  easeOut,
  easeInOut,
  evaluateEasing,
  linear,
} from '../engine/timeline/easing';
import {
  combineWithAudioReactivity,
  evaluateAllTracks,
  evaluateTrack,
  findKeyframeBracket,
  injectUniformValue,
} from '../engine/timeline/KeyframeEvaluator';
import {
  MAX_KEYFRAMES_PER_TRACK,
  createKeyframeTrack,
  makeTrackProperty,
  type Keyframe,
  type KeyframeTrack,
} from '../types/timeline';
import type { WorkspaceLayer } from '../types/workspace';

function kf(timeMs: number, value: number, easing: Keyframe['easing'] = 'linear'): Keyframe {
  return { id: `kf-${timeMs}-${value}`, timeMs, value, easing };
}

function track(
  keyframes: Keyframe[],
  overrides: Partial<KeyframeTrack> = {}
): KeyframeTrack {
  return createKeyframeTrack({
    id: overrides.id ?? 'track-1',
    layerId: overrides.layerId ?? 'layer-1',
    target: overrides.target ?? 'effect',
    targetId: overrides.targetId ?? 'fx-1',
    paramKey: overrides.paramKey ?? 'ditherSteps',
    keyframes,
  });
}

function layer(overrides: Partial<WorkspaceLayer> = {}): WorkspaceLayer {
  return {
    id: overrides.id ?? 'layer-1',
    name: overrides.name ?? 'Layer 1',
    mediaId: null,
    mediaType: null,
    mediaName: null,
    transform: overrides.transform ?? {
      position: { x: 0.1, y: -0.2 },
      scale: { x: 1.5, y: 1.5 },
      rotation: 0.25,
    },
    opacity: overrides.opacity ?? 0.8,
    blendMode: overrides.blendMode ?? 'normal',
    visible: overrides.visible ?? true,
    locked: overrides.locked ?? false,
    stack: overrides.stack ?? [],
  };
}

describe('Timeline Animation Engine (Task 1: D-09, D-11, D-12, WORK-04)', () => {
  describe('Cubic easing curves (D-09, Pattern 3)', () => {
    it('clamps normalized time to [0, 1] and rejects NaN', () => {
      expect(clampUnit(-2)).toBe(0);
      expect(clampUnit(0.25)).toBe(0.25);
      expect(clampUnit(3)).toBe(1);
      expect(clampUnit(Number.NaN)).toBe(0);
      expect(clampUnit(Number.POSITIVE_INFINITY)).toBe(0);
    });

    it('linear is the identity inside the unit interval', () => {
      expect(linear(0)).toBe(0);
      expect(linear(0.5)).toBe(0.5);
      expect(linear(1)).toBe(1);
      expect(linear(-1)).toBe(0);
      expect(linear(2)).toBe(1);
    });

    it('easeIn follows t^3', () => {
      expect(easeIn(0)).toBe(0);
      expect(easeIn(0.5)).toBeCloseTo(0.125, 10);
      expect(easeIn(1)).toBe(1);
    });

    it('easeOut follows 1 - (1 - t)^3', () => {
      expect(easeOut(0)).toBe(0);
      expect(easeOut(0.5)).toBeCloseTo(0.875, 10);
      expect(easeOut(1)).toBe(1);
    });

    it('easeInOut is symmetric and hits 0.5 at the midpoint', () => {
      expect(easeInOut(0)).toBe(0);
      expect(easeInOut(0.25)).toBeCloseTo(0.0625, 10);
      expect(easeInOut(0.5)).toBe(0.5);
      expect(easeInOut(0.75)).toBeCloseTo(0.9375, 10);
      expect(easeInOut(1)).toBe(1);
      expect(easeInOut(0.3)).toBeCloseTo(1 - easeInOut(0.7), 10);
    });

    it('evaluateEasing dispatches every easing type', () => {
      expect(evaluateEasing(0.5, 'linear')).toBe(0.5);
      expect(evaluateEasing(0.5, 'easeIn')).toBeCloseTo(0.125, 10);
      expect(evaluateEasing(0.5, 'easeOut')).toBeCloseTo(0.875, 10);
      expect(evaluateEasing(0.5, 'easeInOut')).toBe(0.5);
    });
  });

  describe('Deterministic keyframe interpolation (D-09, D-11)', () => {
    it('returns 0 for an empty track', () => {
      expect(evaluateTrack(track([]), 0)).toBe(0);
      expect(evaluateTrack(track([]), 1234)).toBe(0);
    });

    it('returns the single keyframe value at every timestamp', () => {
      const t = track([kf(1000, 42)]);
      expect(evaluateTrack(t, 0)).toBe(42);
      expect(evaluateTrack(t, 1000)).toBe(42);
      expect(evaluateTrack(t, 9000)).toBe(42);
    });

    it('clamps before the first and after the last keyframe', () => {
      const t = track([kf(1000, 10), kf(3000, 30)]);
      expect(evaluateTrack(t, 0)).toBe(10);
      expect(evaluateTrack(t, 999)).toBe(10);
      expect(evaluateTrack(t, 3000)).toBe(30);
      expect(evaluateTrack(t, 10000)).toBe(30);
    });

    it('interpolates linearly between bounding keyframes', () => {
      const t = track([kf(0, 0), kf(1000, 100)]);
      expect(evaluateTrack(t, 250)).toBeCloseTo(25, 10);
      expect(evaluateTrack(t, 500)).toBeCloseTo(50, 10);
      expect(evaluateTrack(t, 999)).toBeCloseTo(99.9, 10);
    });

    it('applies the destination keyframe easing on its incoming segment', () => {
      const easeInTrack = track([kf(0, 0), kf(1000, 100, 'easeIn')]);
      expect(evaluateTrack(easeInTrack, 500)).toBeCloseTo(12.5, 10);

      const easeOutTrack = track([kf(0, 0), kf(1000, 100, 'easeOut')]);
      expect(evaluateTrack(easeOutTrack, 500)).toBeCloseTo(87.5, 10);

      const easeInOutTrack = track([kf(0, 0), kf(1000, 100, 'easeInOut')]);
      expect(evaluateTrack(easeInOutTrack, 250)).toBeCloseTo(6.25, 10);
      expect(evaluateTrack(easeInOutTrack, 500)).toBeCloseTo(50, 10);
    });

    it('guards zero-duration segments without producing NaN', () => {
      const t = track([kf(500, 10), kf(500, 20), kf(1000, 40)]);
      const value = evaluateTrack(t, 500);
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBe(10);

      const allSame = track([kf(0, 5), kf(0, 9)]);
      expect(evaluateTrack(allSame, 0)).toBe(5);
      expect(Number.isFinite(evaluateTrack(allSame, 100))).toBe(true);
    });

    it('binary-searches large tracks to the correct segment', () => {
      const keyframes = Array.from({ length: 150 }, (_, i) => kf(i * 10, i));
      const t = track(keyframes);
      expect(evaluateTrack(t, 505)).toBeCloseTo(50.5, 10);
      expect(evaluateTrack(t, 1000)).toBeCloseTo(100, 10);
      expect(evaluateTrack(t, 1490)).toBe(149);
    });

    it('findKeyframeBracket returns null at and outside the endpoints', () => {
      const keyframes = [kf(0, 0), kf(100, 10), kf(200, 20)];
      expect(findKeyframeBracket(keyframes, -1)).toBeNull();
      expect(findKeyframeBracket(keyframes, 0)).toBeNull();
      expect(findKeyframeBracket(keyframes, 200)).toBeNull();
      const bracket = findKeyframeBracket(keyframes, 150);
      expect(bracket?.k0.value).toBe(10);
      expect(bracket?.k1.value).toBe(20);
      expect(bracket?.tau).toBeCloseTo(0.5, 10);
    });
  });

  describe('Audio reactivity combination (D-12)', () => {
    it('adds a scaled offset to the keyframe baseline', () => {
      const value = combineWithAudioReactivity(0.5, 0.5, {
        enabled: true,
        band: 'bass',
        amount: 0.5,
        mode: 'additive',
        range: 1,
      });
      expect(value).toBeCloseTo(0.75, 10);
    });

    it('supports signed additive modulation', () => {
      const value = combineWithAudioReactivity(0.5, 1.0, {
        enabled: true,
        band: 'mid',
        amount: -0.5,
        mode: 'additive',
        range: 1,
      });
      expect(value).toBeCloseTo(0, 10);
    });

    it('clamps the combined result to min/max bounds', () => {
      expect(
        combineWithAudioReactivity(0.9, 1.0, {
          enabled: true,
          band: 'treble',
          amount: 1,
          mode: 'additive',
          range: 1,
          min: 0,
          max: 1,
        })
      ).toBe(1);

      expect(
        combineWithAudioReactivity(0.1, 1.0, {
          enabled: true,
          band: 'treble',
          amount: -1,
          mode: 'additive',
          range: 1,
          min: 0,
          max: 1,
        })
      ).toBe(0);
    });

    it('scales the baseline multiplicatively around the keyframed center', () => {
      const value = combineWithAudioReactivity(0.4, 0.5, {
        enabled: true,
        band: 'bass',
        amount: 1,
        mode: 'multiplicative',
      });
      expect(value).toBeCloseTo(0.6, 10);
    });

    it('clamps audio energy into [0, 1]', () => {
      const atOne = combineWithAudioReactivity(0, 5, {
        enabled: true,
        band: 'bass',
        amount: 1,
        mode: 'additive',
        range: 1,
      });
      expect(atOne).toBeCloseTo(1, 10);
    });
  });

  describe('Zero-churn uniform injection (D-11)', () => {
    it('mutates the TSL uniform node value in place instead of calling updateUniform', () => {
      const uniforms = new Map<string, any>([['fx-1:ditherSteps', { value: 0 }]]);
      const updateUniform = vi.fn();
      const pipeline = { getUniformsMap: () => uniforms, updateUniform };

      const wrote = injectUniformValue(pipeline, 'fx-1', 'ditherSteps', 7.5);
      expect(wrote).toBe(true);
      expect(uniforms.get('fx-1:ditherSteps').value).toBe(7.5);
      expect(updateUniform).not.toHaveBeenCalled();
    });

    it('falls back to updateUniform when the uniform node is missing', () => {
      const updateUniform = vi.fn();
      const pipeline = { getUniformsMap: () => new Map<string, any>(), updateUniform };

      injectUniformValue(pipeline, 'fx-1', 'missing', 3);
      expect(updateUniform).toHaveBeenCalledWith('fx-1', 'missing', 3);
    });

    it('evaluates all effect tracks and writes each uniform exactly once per frame', () => {
      const uniforms = new Map<string, any>([
        ['fx-1:ditherSteps', { value: 0 }],
        ['fx-2:halftoneFreq', { value: 0 }],
      ]);
      const updateUniform = vi.fn();
      const pipeline = { getUniformsMap: () => uniforms, updateUniform };

      const tracks = [
        track([kf(0, 1), kf(1000, 9)], { id: 't1', targetId: 'fx-1', paramKey: 'ditherSteps' }),
        track([kf(0, 10), kf(1000, 20)], {
          id: 't2',
          targetId: 'fx-2',
          paramKey: 'halftoneFreq',
        }),
      ];

      const result = evaluateAllTracks(tracks, 500, pipeline);
      expect(result.uniformWrites).toBe(2);
      expect(result.values.t1).toBeCloseTo(5, 10);
      expect(result.values.t2).toBeCloseTo(15, 10);
      expect(uniforms.get('fx-1:ditherSteps').value).toBeCloseTo(5, 10);
      expect(uniforms.get('fx-2:halftoneFreq').value).toBeCloseTo(15, 10);
      expect(updateUniform).not.toHaveBeenCalled();
    });

    it('applies audio modulation on top of the keyframe baseline', () => {
      const uniforms = new Map<string, any>([['fx-1:ditherSteps', { value: 0 }]]);
      const pipeline = { getUniformsMap: () => uniforms };
      const tracks = [track([kf(0, 0.2), kf(1000, 0.2)])];

      const result = evaluateAllTracks(tracks, 0, pipeline, { bass: 0.5, mid: 0, treble: 0 }, {
        getAudioModulation: () => ({
          enabled: true,
          band: 'bass',
          amount: 0.4,
          mode: 'additive',
          range: 1,
        }),
      });

      expect(result.values['track-1']).toBeCloseTo(0.4, 10);
      expect(uniforms.get('fx-1:ditherSteps').value).toBeCloseTo(0.4, 10);
    });

    it('skips tracks exceeding the keyframe cap (T-03-07)', () => {
      const oversized = track(
        Array.from({ length: MAX_KEYFRAMES_PER_TRACK + 1 }, (_, i) => kf(i * 10, i))
      );
      const uniforms = new Map<string, any>([['fx-1:ditherSteps', { value: 99 }]]);
      const result = evaluateAllTracks([oversized], 0, { getUniformsMap: () => uniforms });

      expect(result.values[oversized.id]).toBeUndefined();
      expect(result.uniformWrites).toBe(0);
      expect(uniforms.get('fx-1:ditherSteps').value).toBe(99);
    });
  });

  describe('Layer transform and opacity tracks (D-09)', () => {
    it('merges animated transform components over the layer baseline', () => {
      const updateLayerTransform = vi.fn();
      const updateLayerOpacity = vi.fn();
      const pipeline = {
        getLayerCompositor: () => ({ updateLayerTransform, updateLayerOpacity }),
      };
      const base = layer();

      const tracks = [
        track([kf(0, 0.5), kf(1000, 0.5)], {
          id: 't-pos',
          target: 'transform',
          paramKey: 'position.x',
        }),
        track([kf(0, 2), kf(1000, 2)], {
          id: 't-rot',
          target: 'transform',
          paramKey: 'rotation',
        }),
      ];

      const result = evaluateAllTracks(tracks, 0, pipeline, null, {
        getLayer: (id) => (id === base.id ? base : undefined),
      });

      expect(result.layerWrites).toBe(2);
      expect(updateLayerTransform).toHaveBeenCalledTimes(1);
      const [layerId, transform] = updateLayerTransform.mock.calls[0];
      expect(layerId).toBe('layer-1');
      expect(transform.position.x).toBe(0.5);
      expect(transform.position.y).toBe(-0.2); // preserved baseline
      expect(transform.scale.x).toBe(1.5); // preserved baseline
      expect(transform.rotation).toBe(2);
    });

    it('writes opacity tracks through the compositor', () => {
      const updateLayerTransform = vi.fn();
      const updateLayerOpacity = vi.fn();
      const pipeline = {
        getLayerCompositor: () => ({ updateLayerTransform, updateLayerOpacity }),
      };

      const tracks = [
        track([kf(0, 0.25), kf(1000, 0.75)], {
          id: 't-op',
          target: 'opacity',
          paramKey: 'opacity',
        }),
      ];

      evaluateAllTracks(tracks, 500, pipeline);
      expect(updateLayerOpacity).toHaveBeenCalledWith('layer-1', 0.5);
    });

    it('ignores unknown transform param keys', () => {
      const updateLayerTransform = vi.fn();
      const pipeline = { getLayerCompositor: () => ({ updateLayerTransform }) };
      const tracks = [
        track([kf(0, 1)], { id: 't-bad', target: 'transform', paramKey: 'shear.z' }),
      ];

      const result = evaluateAllTracks(tracks, 0, pipeline);
      expect(result.values['t-bad']).toBe(1);
      expect(result.layerWrites).toBe(0);
    });

    it('does not touch the GPU when writeUniforms is false', () => {
      const updateUniform = vi.fn();
      const updateLayerOpacity = vi.fn();
      const pipeline = {
        updateUniform,
        getLayerCompositor: () => ({ updateLayerOpacity }),
      };
      const tracks = [
        track([kf(0, 3)], { id: 't1' }),
        track([kf(0, 0.5)], { id: 't2', target: 'opacity', paramKey: 'opacity' }),
      ];

      const result = evaluateAllTracks(tracks, 0, pipeline, null, { writeUniforms: false });
      expect(result.values.t1).toBe(3);
      expect(result.uniformWrites).toBe(0);
      expect(result.layerWrites).toBe(0);
      expect(updateUniform).not.toHaveBeenCalled();
      expect(updateLayerOpacity).not.toHaveBeenCalled();
    });
  });

  describe('Track schema helpers (D-09, D-22)', () => {
    it('derives the legacy property descriptor', () => {
      expect(makeTrackProperty('effect', 'ditherSteps')).toBe('effect:ditherSteps');
      expect(makeTrackProperty('transform', 'position.x')).toBe('transform:position.x');
      expect(makeTrackProperty('opacity', 'opacity')).toBe('opacity:opacity');
    });

    it('createKeyframeTrack sorts keyframes ascending', () => {
      const t = track([kf(900, 9), kf(100, 1), kf(500, 5)]);
      expect(t.keyframes.map((k) => k.timeMs)).toEqual([100, 500, 900]);
      expect(t.property).toBe('effect:ditherSteps');
    });
  });
});
