/**
 * Keyframe Timeline & Animation Tests — Phase 03 Plan 04 (D-09, D-11, D-12, WORK-04).
 * Verifies cubic easing math, deterministic interpolation boundaries, audio
 * combination, zero-churn uniform injection, and (later) transport/store actions.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
  MAX_TIMELINE_TRACKS,
  createKeyframeTrack,
  makeTrackProperty,
  type Keyframe,
  type KeyframeTrack,
} from '../types/timeline';
import type { WorkspaceLayer } from '../types/workspace';
import { useStudioStore } from '../store/useStudioStore';
import {
  DEFAULT_TIMELINE_DURATION_MS,
  MAX_TIMELINE_DURATION_MS,
  MIN_TIMELINE_DURATION_MS,
  advanceTimelineTime,
  findTrackForProperty,
  snapTimeToFrame,
  stepTimelineTransport,
} from '../store/timelineSlice';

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

// ---------------------------------------------------------------------------
// Task 3: transport, keyframe CRUD/history, and RAF frame stepping (D-10, D-11)
// ---------------------------------------------------------------------------

function resetTimelineStore(): void {
  useStudioStore.getState().clearStack();
  useStudioStore.getState().clearHistory();
  useStudioStore.setState({
    tracks: [],
    timelineIsPlaying: false,
    selectedKeyframeId: null,
    timelineZoom: 1,
    timeline: {
      currentTimeMs: 0,
      durationMs: DEFAULT_TIMELINE_DURATION_MS,
      fps: 60,
      isLooping: true,
      tracks: [],
    },
  });
}

function addEffectTrack(overrides: { paramKey?: string } = {}) {
  const store = useStudioStore.getState();
  store.addEffect('dither');
  // Baseline the history so assertions only cover timeline mutations.
  useStudioStore.getState().clearHistory();
  const pass = useStudioStore.getState().activeStack[0];
  const created = useStudioStore.getState().addTrack({
    layerId: useStudioStore.getState().activeLayerId ?? 'layer-1',
    target: 'effect',
    targetId: pass.instanceId,
    paramKey: overrides.paramKey ?? 'colorSteps',
    keyframes: [],
  });
  return { pass, track: created };
}

describe('Timeline transport, keyframe CRUD, and RAF stepping (Task 3: D-10, D-11)', () => {
  beforeEach(resetTimelineStore);
  afterEach(() => {
    useStudioStore.getState().clearHistory();
  });

  describe('Transport actions (D-10)', () => {
    it('toggles play/pause state without touching media playback', () => {
      const store = () => useStudioStore.getState();

      expect(store().timelineIsPlaying).toBe(false);
      store().playTimeline();
      expect(store().timelineIsPlaying).toBe(true);
      store().pauseTimeline();
      expect(store().timelineIsPlaying).toBe(false);

      store().toggleTimelinePlay();
      expect(store().timelineIsPlaying).toBe(true);
      store().toggleTimelinePlay();
      expect(store().timelineIsPlaying).toBe(false);
    });

    it('restarts from the top when playing from the parked end', () => {
      useStudioStore.getState().setTimelineDuration(5000);
      useStudioStore.getState().setCurrentTime(5000);
      useStudioStore.getState().playTimeline();
      expect(useStudioStore.getState().timeline.currentTimeMs).toBe(0);
      expect(useStudioStore.getState().timelineIsPlaying).toBe(true);
    });

    it('clamps scrubbed playhead into [0, duration]', () => {
      const store = () => useStudioStore.getState();
      store().setCurrentTime(-50);
      expect(store().timeline.currentTimeMs).toBe(0);
      store().setCurrentTime(2500);
      expect(store().timeline.currentTimeMs).toBe(2500);
      store().setCurrentTime(99_999);
      expect(store().timeline.currentTimeMs).toBe(5000);
    });

    it('clamps duration and pulls the playhead back inside it', () => {
      const store = () => useStudioStore.getState();
      store().setCurrentTime(4000);
      store().setTimelineDuration(10);
      expect(store().timeline.durationMs).toBe(MIN_TIMELINE_DURATION_MS);
      expect(store().timeline.currentTimeMs).toBe(MIN_TIMELINE_DURATION_MS);

      store().setTimelineDuration(MAX_TIMELINE_DURATION_MS * 10);
      expect(store().timeline.durationMs).toBe(MAX_TIMELINE_DURATION_MS);
    });

    it('persists loop and fps toggles into timeline state', () => {
      const store = () => useStudioStore.getState();
      store().setLoop(false);
      expect(store().timeline.isLooping).toBe(false);
      store().setFps(30);
      expect(store().timeline.fps).toBe(30);
      store().setFps(60);
      expect(store().timeline.fps).toBe(60);
    });

    it('clamps timeline zoom to the supported range', () => {
      const store = () => useStudioStore.getState();
      store().setTimelineZoom(0);
      expect(store().timelineZoom).toBe(1);
      store().setTimelineZoom(5);
      expect(store().timelineZoom).toBe(5);
      store().setTimelineZoom(1000);
      expect(store().timelineZoom).toBe(20);
    });

    it('advanceTimelineTime wraps when looping and parks at the end otherwise', () => {
      const looped = advanceTimelineTime(4900, 200, 5000, true);
      expect(looped.wrapped).toBe(true);
      expect(looped.ended).toBe(false);
      expect(looped.timeMs).toBeCloseTo(100, 10);

      const ended = advanceTimelineTime(4900, 200, 5000, false);
      expect(ended.ended).toBe(true);
      expect(ended.wrapped).toBe(false);
      expect(ended.timeMs).toBe(5000);

      const mid = advanceTimelineTime(1000, 1000 / 60, 5000, true);
      expect(mid.timeMs).toBeCloseTo(1016.6667, 3);
      expect(mid.wrapped).toBe(false);

      const noDuration = advanceTimelineTime(100, 16, 0, true);
      expect(noDuration).toEqual({ timeMs: 0, wrapped: false, ended: false });
    });

    it('stepTimelineTransport reports whether playback should continue', () => {
      const running = stepTimelineTransport(
        { currentTimeMs: 1000, durationMs: 5000, isLooping: false },
        1000 / 60
      );
      expect(running.playing).toBe(true);
      expect(running.timeMs).toBeCloseTo(1016.6667, 3);

      const ended = stepTimelineTransport(
        { currentTimeMs: 4990, durationMs: 5000, isLooping: false },
        50
      );
      expect(ended.ended).toBe(true);
      expect(ended.playing).toBe(false);
      expect(ended.timeMs).toBe(5000);

      const wrapped = stepTimelineTransport(
        { currentTimeMs: 4990, durationMs: 5000, isLooping: true },
        50
      );
      expect(wrapped.wrapped).toBe(true);
      expect(wrapped.playing).toBe(true);
      expect(wrapped.timeMs).toBeCloseTo(40, 10);
    });

    it('snaps scrub positions to 30/60 FPS frame boundaries', () => {
      expect(snapTimeToFrame(250, 60)).toBe(250);
      expect(snapTimeToFrame(255, 60)).toBe(250);
      expect(snapTimeToFrame(10, 30)).toBe(0);
      expect(snapTimeToFrame(50, 30)).toBeCloseTo(66.667, 3);
    });
  });

  describe('Keyframe CRUD and history snapshotting (D-01, D-10)', () => {
    it('addTrack creates a track, syncs timeline.tracks, and snapshots history', () => {
      const { track: created } = addEffectTrack();
      const state = useStudioStore.getState();

      expect(created).not.toBeNull();
      expect(state.tracks).toHaveLength(1);
      expect(state.timeline.tracks).toBe(state.tracks);
      expect(state.undoStack).toHaveLength(1);
      expect(state.tracks[0].property).toBe('effect:colorSteps');
    });

    it('addTrack dedupes the same animated property', () => {
      const { pass } = addEffectTrack();
      const store = () => useStudioStore.getState();
      const again = store().addTrack({
        layerId: store().activeLayerId ?? 'layer-1',
        target: 'effect',
        targetId: pass.instanceId,
        paramKey: 'colorSteps',
        keyframes: [],
      });

      expect(store().tracks).toHaveLength(1);
      expect(again?.id).toBe(store().tracks[0].id);
      expect(store().undoStack).toHaveLength(1);
    });

    it('addKeyframe sorts keyframes and pushes a history snapshot per mutation', () => {
      const { track: created } = addEffectTrack();
      const trackId = created!.id;
      const store = () => useStudioStore.getState();

      store().addKeyframe(trackId, kf(1000, 10));
      store().addKeyframe(trackId, kf(0, 0));
      store().addKeyframe(trackId, kf(500, 5));

      const trackState = store().tracks[0];
      expect(trackState.keyframes.map((k) => k.timeMs)).toEqual([0, 500, 1000]);
      expect(store().undoStack).toHaveLength(4); // addTrack + 3 keyframes
      expect(store().timeline.tracks[0].keyframes).toHaveLength(3);
    });

    it('addKeyframe replaces a keyframe inside the snap tolerance', () => {
      const { track: created } = addEffectTrack();
      const trackId = created!.id;
      const store = () => useStudioStore.getState();

      store().addKeyframe(trackId, { ...kf(500, 5), id: 'first' });
      store().addKeyframe(trackId, { ...kf(500.4, 9), id: 'replacement' });

      const keyframes = store().tracks[0].keyframes;
      expect(keyframes).toHaveLength(1);
      expect(keyframes[0].value).toBe(9);
    });

    it('updateKeyframe edits in place, keeps the id, and re-sorts', () => {
      const { track: created } = addEffectTrack();
      const trackId = created!.id;
      const store = () => useStudioStore.getState();

      store().addKeyframe(trackId, { ...kf(100, 1), id: 'a' });
      store().addKeyframe(trackId, { ...kf(300, 3), id: 'b' });
      store().updateKeyframe('a', { timeMs: 500, value: 7, easing: 'easeInOut' });

      const keyframes = store().tracks[0].keyframes;
      expect(keyframes.map((k) => k.id)).toEqual(['b', 'a']);
      expect(keyframes[1]).toMatchObject({ id: 'a', timeMs: 500, value: 7, easing: 'easeInOut' });
      expect(store().isContinuousEditing).toBe(true);
    });

    it('removeKeyframe deletes the diamond and clears the selection', () => {
      const { track: created } = addEffectTrack();
      const trackId = created!.id;
      const store = () => useStudioStore.getState();

      store().addKeyframe(trackId, { ...kf(250, 2), id: 'doomed' });
      store().selectKeyframe('doomed');
      store().removeKeyframe('doomed');

      expect(store().tracks[0].keyframes).toHaveLength(0);
      expect(store().selectedKeyframeId).toBeNull();
    });

    it('removeTrack drops the track and clears a selected keyframe', () => {
      const { track: created } = addEffectTrack();
      const trackId = created!.id;
      const store = () => useStudioStore.getState();

      store().addKeyframe(trackId, { ...kf(250, 2), id: 'k' });
      store().selectKeyframe('k');
      store().removeTrack(trackId);

      expect(store().tracks).toHaveLength(0);
      expect(store().timeline.tracks).toHaveLength(0);
      expect(store().selectedKeyframeId).toBeNull();
    });

    it('recordKeyframe captures the current parameter value at the playhead', () => {
      const { pass, track: created } = addEffectTrack();
      const store = () => useStudioStore.getState();

      store().setCurrentTime(250);
      const recorded = store().recordKeyframe(created!.id);

      expect(recorded).not.toBeNull();
      expect(recorded!.timeMs).toBe(250);
      expect(recorded!.value).toBe(pass.parameters.colorSteps);
      expect(store().tracks[0].keyframes).toHaveLength(1);
    });

    it('toggleKeyframeAtPlayhead adds then removes at the same timestamp', () => {
      const { track: created } = addEffectTrack();
      const store = () => useStudioStore.getState();

      store().setCurrentTime(1000);
      const added = store().toggleKeyframeAtPlayhead(created!.id);
      expect(added).not.toBeNull();
      expect(store().tracks[0].keyframes).toHaveLength(1);

      const removed = store().toggleKeyframeAtPlayhead(created!.id);
      expect(removed).toBeNull();
      expect(store().tracks[0].keyframes).toHaveLength(0);
    });

    it('findTrackForProperty mirrors the addTrack dedupe key', () => {
      const { pass, track: created } = addEffectTrack();
      const descriptor = {
        layerId: created!.layerId,
        target: 'effect' as const,
        targetId: pass.instanceId,
        paramKey: 'colorSteps',
      };

      expect(findTrackForProperty(useStudioStore.getState().tracks, descriptor)?.id).toBe(
        created!.id
      );
      expect(
        findTrackForProperty(useStudioStore.getState().tracks, {
          ...descriptor,
          paramKey: 'spread',
        })
      ).toBeUndefined();
      expect(findTrackForProperty([], descriptor)).toBeUndefined();
    });

    it('toggleKeyframeForProperty lazily creates the track, then toggles at the playhead', () => {
      const { pass } = addEffectTrack({ paramKey: 'spread' });
      const store = () => useStudioStore.getState();
      // Drop the helper's track so the inspector toggle must create it.
      store().removeTrack(store().tracks[0].id);
      store().clearHistory();

      const descriptor = {
        layerId: store().activeLayerId ?? 'layer-1',
        target: 'effect' as const,
        targetId: pass.instanceId,
        paramKey: 'spread',
      };

      store().setCurrentTime(500);
      const created = store().toggleKeyframeForProperty(descriptor);
      expect(created).not.toBeNull();
      expect(store().tracks).toHaveLength(1);
      expect(store().tracks[0].keyframes).toHaveLength(1);
      expect(store().tracks[0].keyframes[0].timeMs).toBe(500);
      expect(store().undoStack).toHaveLength(2); // addTrack + addKeyframe

      const removed = store().toggleKeyframeForProperty(descriptor);
      expect(removed).toBeNull();
      expect(store().tracks[0].keyframes).toHaveLength(0);
    });

    it('toggleKeyframeForProperty refuses to create a track past the budget', () => {
      useStudioStore.setState({
        tracks: Array.from({ length: MAX_TIMELINE_TRACKS }, (_, i) =>
          createKeyframeTrack({
            id: `cap-toggle-${i}`,
            layerId: 'layer-1',
            target: 'effect',
            targetId: `fx-${i}`,
            paramKey: `param-${i}`,
            keyframes: [],
          })
        ),
      });

      const result = useStudioStore.getState().toggleKeyframeForProperty({
        layerId: 'layer-1',
        target: 'effect',
        targetId: 'fx-overflow',
        paramKey: 'overflow',
      });

      expect(result).toBeNull();
      expect(useStudioStore.getState().tracks).toHaveLength(MAX_TIMELINE_TRACKS);
    });

    it('refuses new tracks beyond the 64-track budget (T-03-07)', () => {
      useStudioStore.setState({
        tracks: Array.from({ length: MAX_TIMELINE_TRACKS }, (_, i) =>
          createKeyframeTrack({
            id: `cap-${i}`,
            layerId: 'layer-1',
            target: 'effect',
            targetId: `fx-${i}`,
            paramKey: `param-${i}`,
            keyframes: [],
          })
        ),
      });

      const rejected = useStudioStore.getState().addTrack({
        layerId: 'layer-1',
        target: 'effect',
        targetId: 'fx-extra',
        paramKey: 'extra',
        keyframes: [],
      });

      expect(rejected).toBeNull();
      expect(useStudioStore.getState().tracks).toHaveLength(MAX_TIMELINE_TRACKS);
    });
  });

  describe('RAF frame stepping and uniform injection (D-11)', () => {
    it('advances one frame at a time and injects interpolated uniforms', () => {
      const uniforms = new Map<string, any>([['fx-1:colorSteps', { value: 0 }]]);
      const pipeline = { getUniformsMap: () => uniforms };
      const rafTrack = track([kf(0, 0), kf(1000, 10)], {
        id: 'raf-track',
        targetId: 'fx-1',
        paramKey: 'colorSteps',
      });

      let timeMs = 0;
      const frameMs = 1000 / 60;
      for (let frame = 0; frame < 30; frame += 1) {
        const step = stepTimelineTransport(
          { currentTimeMs: timeMs, durationMs: 5000, isLooping: true },
          frameMs
        );
        timeMs = step.timeMs;
        evaluateAllTracks([rafTrack], timeMs, pipeline);
      }

      expect(timeMs).toBeCloseTo(500, 6);
      expect(uniforms.get('fx-1:colorSteps').value).toBeCloseTo(5, 6);
    });

    it('re-evaluates from the wrapped playhead after a loop boundary', () => {
      const uniforms = new Map<string, any>([['fx-1:colorSteps', { value: 0 }]]);
      const pipeline = { getUniformsMap: () => uniforms };
      const rafTrack = track([kf(0, 0), kf(5000, 10)], {
        id: 'raf-track',
        targetId: 'fx-1',
        paramKey: 'colorSteps',
      });

      evaluateAllTracks([rafTrack], 4900, pipeline);
      expect(uniforms.get('fx-1:colorSteps').value).toBeCloseTo(9.8, 6);

      const step = stepTimelineTransport(
        { currentTimeMs: 4900, durationMs: 5000, isLooping: true },
        200
      );
      expect(step.wrapped).toBe(true);
      evaluateAllTracks([rafTrack], step.timeMs, pipeline);
      expect(uniforms.get('fx-1:colorSteps').value).toBeCloseTo(0.2, 6);
    });

    it('never mutates the store while evaluating a frame (zero React churn)', () => {
      const uniforms = new Map<string, any>([['fx-1:colorSteps', { value: 0 }]]);
      const pipeline = { getUniformsMap: () => uniforms };
      const rafTrack = track([kf(0, 0), kf(1000, 10)], {
        id: 'raf-track',
        targetId: 'fx-1',
        paramKey: 'colorSteps',
      });

      useStudioStore.setState({ tracks: [rafTrack] });
      const beforeTimeline = useStudioStore.getState().timeline;
      const beforeTracks = useStudioStore.getState().tracks;
      const beforeUndo = useStudioStore.getState().undoStack.length;

      evaluateAllTracks(useStudioStore.getState().tracks, 500, pipeline);

      const after = useStudioStore.getState();
      expect(after.timeline).toBe(beforeTimeline);
      expect(after.tracks).toBe(beforeTracks);
      expect(after.undoStack.length).toBe(beforeUndo);
      expect(uniforms.get('fx-1:colorSteps').value).toBeCloseTo(5, 6);
    });
  });
});
