/**
 * Keyframe Timeline schema — Phase 03 Plan 04 (D-09, D-10, D-11, D-12, D-22, WORK-04).
 *
 * Animatable numeric properties: effect parameters (`target: 'effect'`), layer
 * transforms (`target: 'transform'`), and layer opacity (`target: 'opacity'`).
 *
 * `KeyframeTrack` is structurally a superset of the `WorkspaceTimelineState` track
 * shape from `types/workspace.ts` (it always carries the legacy `property`
 * descriptor), so timeline tracks can be stored inside `WorkspaceProjectState_v1`
 * without changing the published serialization contract.
 */

export type EasingType = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

/** Animatable property families per D-09. */
export type TimelineTarget = 'effect' | 'transform' | 'opacity';

/** Dotted transform parameter keys accepted by the timeline evaluator. */
export type TransformParamKey =
  | 'position.x'
  | 'position.y'
  | 'scale.x'
  | 'scale.y'
  | 'rotation';

export const TRANSFORM_PARAM_KEYS: readonly TransformParamKey[] = [
  'position.x',
  'position.y',
  'scale.x',
  'scale.y',
  'rotation',
] as const;

/**
 * Defensive bounds (T-03-07): the RAF loop walks every track each frame, so a
 * hostile/corrupt project could otherwise stall the 60 FPS budget.
 */
export const MAX_KEYFRAMES_PER_TRACK = 200;
export const MAX_TIMELINE_TRACKS = 64;

/** Snap tolerance used when toggling a keyframe at the current playhead. */
export const KEYFRAME_SNAP_TOLERANCE_MS = 1;

export interface Keyframe {
  id: string;
  timeMs: number;
  value: number;
  easing: EasingType;
}

export interface KeyframeTrack {
  id: string;
  layerId: string;
  target: TimelineTarget;
  /** Effect instance id (`target: 'effect'`) — unused for transform/opacity. */
  targetId?: string;
  /** Effect param key, dotted transform key, or `'opacity'`. */
  paramKey: string;
  keyframes: Keyframe[];
  /** Legacy descriptor kept for `WorkspaceTimelineState` compatibility. */
  property: string;
}

/**
 * Audio-reactivity modulation applied on top of a keyframe baseline (D-12).
 * The keyframed value is the baseline center; audio contributes an offset.
 */
export interface TimelineAudioModulation {
  enabled: boolean;
  band: 'bass' | 'mid' | 'treble';
  amount: number;
  mode: 'additive' | 'multiplicative';
  /** Normalized range multiplier for additive offsets (defaults to 1). */
  range?: number;
  min?: number;
  max?: number;
}

export function makeTrackProperty(target: TimelineTarget, paramKey: string): string {
  return `${target}:${paramKey}`;
}

export function createKeyframeTrack(
  input: Omit<KeyframeTrack, 'property'>
): KeyframeTrack {
  return {
    ...input,
    keyframes: sortKeyframes(input.keyframes ?? []),
    property: makeTrackProperty(input.target, input.paramKey),
  };
}

/** Stable ascending sort by timestamp (ties keep insertion order). */
export function sortKeyframes(keyframes: readonly Keyframe[]): Keyframe[] {
  return [...keyframes].sort((a, b) => a.timeMs - b.timeMs);
}

function generateKeyframeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `kf-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `kf-${Math.random().toString(36).slice(2, 10)}`;
}

export function createKeyframe(
  timeMs: number,
  value: number,
  easing: EasingType = 'linear',
  id?: string
): Keyframe {
  return {
    id: id ?? generateKeyframeId(),
    timeMs: Math.max(0, timeMs),
    value,
    easing,
  };
}

function isTimelineTarget(value: unknown): value is TimelineTarget {
  return value === 'effect' || value === 'transform' || value === 'opacity';
}

function isEasingType(value: unknown): value is EasingType {
  return (
    value === 'linear' ||
    value === 'easeIn' ||
    value === 'easeOut' ||
    value === 'easeInOut'
  );
}

/**
 * Coerces persisted tracks (possibly written by an older schema that only had
 * `property`) into the full timeline track shape. Unknown/invalid entries are
 * dropped rather than throwing so a corrupt recovery snapshot cannot brick boot.
 */
export function normalizeKeyframeTracks(
  tracks: readonly unknown[] | null | undefined
): KeyframeTrack[] {
  if (!Array.isArray(tracks)) return [];
  const out: KeyframeTrack[] = [];
  for (const raw of tracks) {
    if (!raw || typeof raw !== 'object') continue;
    const track = raw as Partial<KeyframeTrack>;
    if (typeof track.id !== 'string') continue;

    let target = isTimelineTarget(track.target) ? track.target : undefined;
    let paramKey = typeof track.paramKey === 'string' ? track.paramKey : undefined;
    const property = typeof track.property === 'string' ? track.property : '';

    if ((!target || !paramKey) && property.includes(':')) {
      const [prefix, ...rest] = property.split(':');
      if (!target && isTimelineTarget(prefix)) target = prefix;
      if (!paramKey && rest.length > 0) paramKey = rest.join(':');
    }
    if (!target || !paramKey) continue;

    const keyframes: Keyframe[] = Array.isArray(track.keyframes)
      ? track.keyframes
          .filter(
            (kf): kf is Keyframe =>
              !!kf &&
              typeof kf === 'object' &&
              typeof (kf as Keyframe).id === 'string' &&
              typeof (kf as Keyframe).timeMs === 'number' &&
              typeof (kf as Keyframe).value === 'number'
          )
          .map((kf) => ({
            id: kf.id,
            timeMs: Math.max(0, kf.timeMs),
            value: kf.value,
            easing: isEasingType(kf.easing) ? kf.easing : 'linear',
          }))
      : [];

    out.push({
      id: track.id,
      layerId: typeof track.layerId === 'string' ? track.layerId : '',
      target,
      targetId: typeof track.targetId === 'string' ? track.targetId : undefined,
      paramKey,
      keyframes: sortKeyframes(keyframes).slice(0, MAX_KEYFRAMES_PER_TRACK),
      property: property || makeTrackProperty(target, paramKey),
    });
  }
  return out.slice(0, MAX_TIMELINE_TRACKS);
}
