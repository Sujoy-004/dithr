/**
 * KeyframeEvaluator — deterministic timeline interpolation + zero-churn uniform injection.
 * Phase 03 Plan 04 (D-09, D-11, D-12, WORK-04, Pattern 3).
 *
 * Evaluation runs inside the requestAnimationFrame loop. Values are written
 * straight into Three.js TSL `UniformNode.value` nodes (or the layer
 * compositor's transform/opacity uniforms) — no Zustand `set()` and therefore
 * zero React re-renders per animated frame.
 */

import type { AudioBandEnergies } from '../audio/AudioReactivityEngine';
import type { LayerTransform, WorkspaceLayer } from '../../types/workspace';
import type {
  Keyframe,
  KeyframeTrack,
  TimelineAudioModulation,
} from '../../types/timeline';
import {
  MAX_KEYFRAMES_PER_TRACK,
  MAX_TIMELINE_TRACKS,
  TRANSFORM_PARAM_KEYS,
} from '../../types/timeline';
import { clampUnit, evaluateEasing } from './easing';

/** Minimal structural surface of `StudioPipeline` the evaluator needs. */
export interface UniformSink {
  updateUniform?: (instanceId: string, paramKey: string, value: number) => void;
  getUniformsMap?: () => Map<string, any> | undefined;
  getLayerCompositor?: () => LayerUniformSink | undefined;
}

/** Minimal structural surface of `LayerCompositor` the evaluator needs. */
export interface LayerUniformSink {
  updateLayerTransform?: (layerId: string, transform: LayerTransform) => void;
  updateLayerOpacity?: (layerId: string, opacity: number) => void;
}

export interface TimelineEvaluationOptions {
  /** Resolves the audio-reactivity modulation configured for a track (D-12). */
  getAudioModulation?: (track: KeyframeTrack) => TimelineAudioModulation | null | undefined;
  /** Supplies the layer's static transform/opacity as the animation baseline. */
  getLayer?: (layerId: string) => WorkspaceLayer | undefined;
  /** Set false to evaluate values without touching the GPU (tests/debug). */
  writeUniforms?: boolean;
}

export interface TimelineEvaluationResult {
  /** Final (post audio-modulation) value per track id. */
  values: Record<string, number>;
  /** Number of effect uniforms written this frame. */
  uniformWrites: number;
  /** Number of layer transform/opacity writes this frame. */
  layerWrites: number;
}

const IDENTITY_TRANSFORM: LayerTransform = {
  position: { x: 0, y: 0 },
  scale: { x: 1, y: 1 },
  rotation: 0,
};

function cloneTransform(transform?: LayerTransform | null): LayerTransform {
  if (!transform) {
    return {
      position: { ...IDENTITY_TRANSFORM.position },
      scale: { ...IDENTITY_TRANSFORM.scale },
      rotation: IDENTITY_TRANSFORM.rotation,
    };
  }
  return {
    position: { ...transform.position },
    scale: { ...transform.scale },
    rotation: transform.rotation,
  };
}

/**
 * Locates the bounding keyframe pair for `timeMs` via binary search.
 * Returns null when the timeline sits at/outside the track's endpoints.
 */
export function findKeyframeBracket(
  keyframes: readonly Keyframe[],
  timeMs: number
): { k0: Keyframe; k1: Keyframe; tau: number } | null {
  if (keyframes.length < 2) return null;
  if (timeMs <= keyframes[0].timeMs) return null;
  const last = keyframes[keyframes.length - 1];
  if (timeMs >= last.timeMs) return null;

  let lo = 0;
  let hi = keyframes.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (keyframes[mid].timeMs <= timeMs) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const k0 = keyframes[lo];
  const k1 = keyframes[lo + 1];
  const span = k1.timeMs - k0.timeMs;
  if (span <= 0) return null;
  return { k0, k1, tau: (timeMs - k0.timeMs) / span };
}

/**
 * Deterministically evaluates a single track at `timeMs`.
 * - Before the first keyframe → first value.
 * - After the last keyframe → last value.
 * - Single keyframe / zero-length segment → that keyframe's value (no NaN).
 * - The *destination* keyframe's easing governs its incoming segment.
 */
export function evaluateTrack(track: KeyframeTrack, timeMs: number): number {
  const keyframes = track?.keyframes;
  if (!keyframes || keyframes.length === 0) return 0;
  if (keyframes.length === 1 || timeMs <= keyframes[0].timeMs) {
    return keyframes[0].value;
  }
  const last = keyframes[keyframes.length - 1];
  if (timeMs >= last.timeMs) return last.value;

  const bracket = findKeyframeBracket(keyframes, timeMs);
  if (!bracket) return last.value;

  const factor = evaluateEasing(bracket.tau, bracket.k1.easing);
  return bracket.k0.value + (bracket.k1.value - bracket.k0.value) * factor;
}

/**
 * Combines a keyframed baseline with audio-band energy (D-12).
 * The keyframe value is the baseline center; audio contributes a signed offset.
 */
export function combineWithAudioReactivity(
  baseValue: number,
  audioEnergy: number,
  config: TimelineAudioModulation
): number {
  const energy = clampUnit(audioEnergy);
  const amount = Number.isFinite(config.amount) ? config.amount : 0;
  const range = Number.isFinite(config.range ?? 1) ? (config.range ?? 1) : 1;

  const combined =
    config.mode === 'multiplicative'
      ? baseValue * (1 + energy * amount * range)
      : baseValue + energy * amount * range;

  const min = Number.isFinite(config.min ?? NaN) ? (config.min as number) : -Infinity;
  const max = Number.isFinite(config.max ?? NaN) ? (config.max as number) : Infinity;
  return Math.min(max, Math.max(min, combined));
}

/**
 * Writes a numeric value directly into the TSL uniform node backing
 * `instanceId:paramKey`. Falls back to `pipeline.updateUniform` when the node
 * is not materialised (e.g. a headless test double).
 */
export function injectUniformValue(
  pipeline: UniformSink | null | undefined,
  instanceId: string,
  paramKey: string,
  value: number
): boolean {
  if (!pipeline) return false;

  const uniforms = pipeline.getUniformsMap?.();
  if (uniforms) {
    const node = uniforms.get(`${instanceId}:${paramKey}`);
    if (node && typeof node === 'object' && 'value' in node) {
      node.value = value;
      return true;
    }
  }

  if (typeof pipeline.updateUniform === 'function') {
    pipeline.updateUniform(instanceId, paramKey, value);
    return true;
  }
  return false;
}

function applyTransformValue(
  transform: LayerTransform,
  paramKey: string,
  value: number
): boolean {
  switch (paramKey) {
    case 'position.x':
      transform.position.x = value;
      return true;
    case 'position.y':
      transform.position.y = value;
      return true;
    case 'scale.x':
      transform.scale.x = value;
      return true;
    case 'scale.y':
      transform.scale.y = value;
      return true;
    case 'rotation':
      transform.rotation = value;
      return true;
    default:
      return false;
  }
}

/**
 * Evaluates every track for a frame and injects the results.
 *
 * Effect tracks write `instanceId:paramKey` uniforms. Transform/opacity tracks
 * are accumulated per layer (so multiple animated components merge into one
 * transform write) and pushed to the layer compositor.
 */
export function evaluateAllTracks(
  tracks: readonly KeyframeTrack[] | null | undefined,
  timeMs: number,
  pipeline: UniformSink | null | undefined,
  audioEnergies?: AudioBandEnergies | null,
  options?: TimelineEvaluationOptions
): TimelineEvaluationResult {
  const result: TimelineEvaluationResult = {
    values: {},
    uniformWrites: 0,
    layerWrites: 0,
  };
  if (!tracks || tracks.length === 0) return result;

  const bounded =
    tracks.length > MAX_TIMELINE_TRACKS ? tracks.slice(0, MAX_TIMELINE_TRACKS) : tracks;
  const writeUniforms = options?.writeUniforms !== false;
  const compositor = writeUniforms ? pipeline?.getLayerCompositor?.() : undefined;

  const layerAccumulator = new Map<
    string,
    { transform: LayerTransform; opacity: number }
  >();

  for (const track of bounded) {
    if (!track || !Array.isArray(track.keyframes) || track.keyframes.length === 0) continue;
    // T-03-07: refuse oversized tracks rather than blowing the frame budget.
    if (track.keyframes.length > MAX_KEYFRAMES_PER_TRACK) continue;

    const baseValue = evaluateTrack(track, timeMs);
    let value = baseValue;

    const modulation = options?.getAudioModulation?.(track);
    if (modulation && modulation.enabled && audioEnergies) {
      const energy = audioEnergies[modulation.band] ?? 0;
      value = combineWithAudioReactivity(baseValue, energy, modulation);
    }
    result.values[track.id] = value;

    if (!writeUniforms) continue;

    if (track.target === 'effect') {
      if (!track.targetId) continue;
      if (injectUniformValue(pipeline, track.targetId, track.paramKey, value)) {
        result.uniformWrites += 1;
      }
      continue;
    }

    if (track.target === 'opacity') {
      let entry = layerAccumulator.get(track.layerId);
      if (!entry) {
        const layer = options?.getLayer?.(track.layerId);
        entry = {
          transform: cloneTransform(layer?.transform),
          opacity: layer?.opacity ?? 1,
        };
        layerAccumulator.set(track.layerId, entry);
      }
      entry.opacity = Math.min(1, Math.max(0, value));
      continue;
    }

    if (track.target === 'transform') {
      if (!(TRANSFORM_PARAM_KEYS as readonly string[]).includes(track.paramKey)) continue;
      let entry = layerAccumulator.get(track.layerId);
      if (!entry) {
        const layer = options?.getLayer?.(track.layerId);
        entry = {
          transform: cloneTransform(layer?.transform),
          opacity: layer?.opacity ?? 1,
        };
        layerAccumulator.set(track.layerId, entry);
      }
      applyTransformValue(entry.transform, track.paramKey, value);
    }
  }

  if (compositor && layerAccumulator.size > 0) {
    for (const [layerId, entry] of layerAccumulator) {
      if (typeof compositor.updateLayerTransform === 'function') {
        compositor.updateLayerTransform(layerId, entry.transform);
        result.layerWrites += 1;
      }
      if (typeof compositor.updateLayerOpacity === 'function') {
        compositor.updateLayerOpacity(layerId, entry.opacity);
        result.layerWrites += 1;
      }
    }
  }

  return result;
}
