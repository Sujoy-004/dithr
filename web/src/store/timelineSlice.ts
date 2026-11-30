/**
 * Keyframe Timeline Store Slice — Phase 03 Plan 04 (D-09, D-10, D-11, D-22, WORK-04).
 *
 * Owns timeline transport (play/pause/loop/scrub/fps/zoom) and keyframe track
 * CRUD. Discrete keyframe mutations snapshot history via `commitDiscreteAction`
 * (D-01); continuous value/easing edits use the 300ms debounced window.
 *
 * Transport fields live inside `timeline` (`WorkspaceTimelineState`) so history
 * snapshots and session recovery keep serialising keyframes with no schema
 * change. Play state is namespaced (`timelineIsPlaying`) because the root store
 * already uses `isPlaying` / `togglePlay` for HTML video playback.
 */

import type { ActiveEffectPass } from '../engine/registry/types';
import type { WorkspaceLayer, WorkspaceTimelineState } from '../types/workspace';
import {
  KEYFRAME_SNAP_TOLERANCE_MS,
  MAX_KEYFRAMES_PER_TRACK,
  MAX_TIMELINE_TRACKS,
  createKeyframe,
  createKeyframeTrack,
  sortKeyframes,
  type Keyframe,
  type KeyframeTrack,
  type TimelineTarget,
} from '../types/timeline';

export const DEFAULT_TIMELINE_DURATION_MS = 5000;
export const MIN_TIMELINE_DURATION_MS = 100;
export const MAX_TIMELINE_DURATION_MS = 600_000;
export const TIMELINE_ZOOM_MIN = 1;
export const TIMELINE_ZOOM_MAX = 20;

export type TimelineFps = 30 | 60;

export interface TimelineSlice {
  tracks: KeyframeTrack[];
  timelineIsPlaying: boolean;
  timelineZoom: number;
  selectedKeyframeId: string | null;

  playTimeline: () => void;
  pauseTimeline: () => void;
  toggleTimelinePlay: () => void;
  setCurrentTime: (timeMs: number) => void;
  setTimelineDuration: (durationMs: number) => void;
  setLoop: (loop: boolean) => void;
  setFps: (fps: TimelineFps) => void;
  setTimelineZoom: (zoom: number) => void;

  addTrack: (
    track: Omit<KeyframeTrack, 'property' | 'id'> & { id?: string }
  ) => KeyframeTrack | null;
  removeTrack: (trackId: string) => void;
  addKeyframe: (trackId: string, keyframe: Keyframe) => void;
  removeKeyframe: (keyframeId: string) => void;
  updateKeyframe: (keyframeId: string, updates: Partial<Omit<Keyframe, 'id'>>) => void;
  selectKeyframe: (keyframeId: string | null) => void;
  recordKeyframe: (trackId: string, value?: number) => Keyframe | null;
  toggleKeyframeAtPlayhead: (trackId: string) => Keyframe | null;
  /**
   * Inspector-facing toggle: finds (or lazily creates) the track animating one
   * property, then adds/removes a keyframe at the playhead. This is the only
   * UI entry point that can create a track, so the timeline stays reachable
   * without a separate "add track" dialog.
   */
  toggleKeyframeForProperty: (descriptor: KeyframePropertyDescriptor) => Keyframe | null;
}

/** Identifies one animatable property on one layer. */
export interface KeyframePropertyDescriptor {
  layerId: string;
  target: TimelineTarget;
  targetId?: string;
  paramKey: string;
}

/** Matches `addTrack`'s dedupe key so the UI can ask "is this animated?". */
export function findTrackForProperty(
  tracks: readonly KeyframeTrack[] | null | undefined,
  descriptor: KeyframePropertyDescriptor
): KeyframeTrack | undefined {
  return (tracks ?? []).find(
    (t) =>
      t.layerId === descriptor.layerId &&
      t.target === descriptor.target &&
      (t.targetId ?? '') === (descriptor.targetId ?? '') &&
      t.paramKey === descriptor.paramKey
  );
}

export type TimelineSliceCreator = (
  set: (partial: any | ((state: any) => any)) => void,
  get: () => any
) => TimelineSlice;

function generateTrackId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `track-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `track-${Math.random().toString(36).slice(2, 10)}`;
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * Advances the playhead by `deltaMs`, honouring the loop boundary (D-10).
 * Pure so the RAF loop and unit tests share identical timing semantics.
 */
export function advanceTimelineTime(
  currentTimeMs: number,
  deltaMs: number,
  durationMs: number,
  loop: boolean
): { timeMs: number; wrapped: boolean; ended: boolean } {
  const duration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  if (duration <= 0) return { timeMs: 0, wrapped: false, ended: false };

  const delta = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
  const current = Number.isFinite(currentTimeMs) ? Math.max(0, currentTimeMs) : 0;
  const next = current + delta;

  if (next < duration) return { timeMs: next, wrapped: false, ended: false };
  if (loop) return { timeMs: next % duration, wrapped: true, ended: false };
  return { timeMs: duration, wrapped: false, ended: true };
}

/** Snaps a timestamp to the nearest frame boundary for the given FPS. */
export function snapTimeToFrame(timeMs: number, fps: number): number {
  const rate = fps === 30 || fps === 60 ? fps : 60;
  const frameMs = 1000 / rate;
  const snapped = Math.round(Math.max(0, timeMs) / frameMs) * frameMs;
  return Math.round(snapped * 1000) / 1000;
}

export interface TimelineTransportStep {
  timeMs: number;
  wrapped: boolean;
  ended: boolean;
  /** False once a non-looping timeline hits its end (the RAF loop pauses). */
  playing: boolean;
}

/**
 * Advances the transport by one RAF frame (D-10, D-11).
 * Pure so the render loop and the unit tests share identical timing semantics.
 */
export function stepTimelineTransport(
  state: { currentTimeMs: number; durationMs: number; isLooping: boolean },
  deltaMs: number
): TimelineTransportStep {
  const advance = advanceTimelineTime(
    state.currentTimeMs,
    deltaMs,
    state.durationMs,
    state.isLooping
  );
  return { ...advance, playing: !advance.ended };
}

/**
 * Resolves the parameter's current (static) value so a new keyframe can record
 * it without the user re-typing numbers.
 */
export function resolveTrackCurrentValue(
  track: KeyframeTrack,
  state: { layers?: WorkspaceLayer[]; activeStack?: ActiveEffectPass[] }
): number {
  const layers = state.layers ?? [];

  if (track.target === 'effect') {
    const instanceId = track.targetId;
    if (!instanceId) return 0;
    const active = (state.activeStack ?? []).find((p) => p.instanceId === instanceId);
    const pass =
      active ??
      layers
        .map((l) => l.stack?.find((p) => p.instanceId === instanceId))
        .find((p): p is ActiveEffectPass => Boolean(p));
    const value = pass?.parameters?.[track.paramKey];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }

  const layer = layers.find((l) => l.id === track.layerId);
  if (!layer) return track.target === 'opacity' ? 1 : 0;

  if (track.target === 'opacity') return layer.opacity;

  switch (track.paramKey) {
    case 'position.x':
      return layer.transform.position.x;
    case 'position.y':
      return layer.transform.position.y;
    case 'scale.x':
      return layer.transform.scale.x;
    case 'scale.y':
      return layer.transform.scale.y;
    case 'rotation':
      return layer.transform.rotation;
    default:
      return 0;
  }
}

function syncTimeline(
  timeline: WorkspaceTimelineState,
  tracks: KeyframeTrack[]
): { tracks: KeyframeTrack[]; timeline: WorkspaceTimelineState } {
  return { tracks, timeline: { ...timeline, tracks } };
}

export const createTimelineSlice: TimelineSliceCreator = (set, get) => ({
  tracks: [],
  timelineIsPlaying: false,
  timelineZoom: 1,
  selectedKeyframeId: null,

  playTimeline: () => {
    const timeline: WorkspaceTimelineState = get().timeline;
    const duration = timeline?.durationMs ?? DEFAULT_TIMELINE_DURATION_MS;
    // Restart from the top when the playhead is parked at the end (non-looping).
    const currentTimeMs =
      duration > 0 && (timeline?.currentTimeMs ?? 0) >= duration ? 0 : timeline?.currentTimeMs ?? 0;
    set({ timelineIsPlaying: true, timeline: { ...timeline, currentTimeMs } });
  },

  pauseTimeline: () => set({ timelineIsPlaying: false }),

  toggleTimelinePlay: () => set((s: TimelineSlice) => ({ timelineIsPlaying: !s.timelineIsPlaying })),

  setCurrentTime: (timeMs) => {
    const timeline: WorkspaceTimelineState = get().timeline;
    const duration = timeline?.durationMs ?? DEFAULT_TIMELINE_DURATION_MS;
    const clamped = clampNumber(timeMs, 0, duration, 0);
    set({ timeline: { ...timeline, currentTimeMs: clamped } });
  },

  setTimelineDuration: (durationMs) => {
    const timeline: WorkspaceTimelineState = get().timeline;
    const duration = clampNumber(
      Math.round(durationMs),
      MIN_TIMELINE_DURATION_MS,
      MAX_TIMELINE_DURATION_MS,
      DEFAULT_TIMELINE_DURATION_MS
    );
    set({
      timeline: {
        ...timeline,
        durationMs: duration,
        currentTimeMs: Math.min(timeline?.currentTimeMs ?? 0, duration),
      },
    });
  },

  setLoop: (loop) => {
    const timeline: WorkspaceTimelineState = get().timeline;
    set({ timeline: { ...timeline, isLooping: loop } });
  },

  setFps: (fps) => {
    const timeline: WorkspaceTimelineState = get().timeline;
    set({ timeline: { ...timeline, fps } });
  },

  setTimelineZoom: (zoom) => {
    set({ timelineZoom: clampNumber(zoom, TIMELINE_ZOOM_MIN, TIMELINE_ZOOM_MAX, 1) });
  },

  addTrack: (trackInput) => {
    const tracks: KeyframeTrack[] = get().tracks ?? [];
    if (tracks.length >= MAX_TIMELINE_TRACKS) return null;

    const existing = tracks.find(
      (t) =>
        t.layerId === trackInput.layerId &&
        t.target === trackInput.target &&
        (t.targetId ?? '') === (trackInput.targetId ?? '') &&
        t.paramKey === trackInput.paramKey
    );
    if (existing) return existing;

    get().commitDiscreteAction?.();

    const created = createKeyframeTrack({
      id: trackInput.id || generateTrackId(),
      layerId: trackInput.layerId,
      target: trackInput.target,
      targetId: trackInput.targetId,
      paramKey: trackInput.paramKey,
      keyframes: trackInput.keyframes ?? [],
    });

    const next = [...tracks, created];
    set(syncTimeline(get().timeline, next));
    return created;
  },

  removeTrack: (trackId) => {
    const tracks: KeyframeTrack[] = get().tracks ?? [];
    if (!tracks.some((t) => t.id === trackId)) return;
    get().commitDiscreteAction?.();
    const next = tracks.filter((t) => t.id !== trackId);
    const selectedKeyframeId = get().selectedKeyframeId;
    const selectedStillExists = next.some((t) =>
      t.keyframes.some((k) => k.id === selectedKeyframeId)
    );
    set({
      ...syncTimeline(get().timeline, next),
      selectedKeyframeId: selectedStillExists ? selectedKeyframeId : null,
    });
  },

  addKeyframe: (trackId, keyframe) => {
    const tracks: KeyframeTrack[] = get().tracks ?? [];
    const track = tracks.find((t) => t.id === trackId);
    if (!track) return;

    const timeMs = Math.max(0, Number.isFinite(keyframe.timeMs) ? keyframe.timeMs : 0);
    const value = Number.isFinite(keyframe.value) ? keyframe.value : 0;
    const deduped = track.keyframes.filter(
      (k) => Math.abs(k.timeMs - timeMs) > KEYFRAME_SNAP_TOLERANCE_MS
    );
    if (deduped.length >= MAX_KEYFRAMES_PER_TRACK) return;

    get().commitDiscreteAction?.();

    const nextKeyframes = sortKeyframes([
      ...deduped,
      { ...keyframe, timeMs, value },
    ]);
    const next = tracks.map((t) => (t.id === trackId ? { ...t, keyframes: nextKeyframes } : t));
    set(syncTimeline(get().timeline, next));
  },

  removeKeyframe: (keyframeId) => {
    const tracks: KeyframeTrack[] = get().tracks ?? [];
    let found = false;
    const next = tracks.map((t) => {
      const keyframes = t.keyframes.filter((k) => k.id !== keyframeId);
      if (keyframes.length === t.keyframes.length) return t;
      found = true;
      return { ...t, keyframes };
    });
    if (!found) return;

    get().commitDiscreteAction?.();
    set({
      ...syncTimeline(get().timeline, next),
      selectedKeyframeId:
        get().selectedKeyframeId === keyframeId ? null : get().selectedKeyframeId,
    });
  },

  updateKeyframe: (keyframeId, updates) => {
    const tracks: KeyframeTrack[] = get().tracks ?? [];
    let found = false;

    const next = tracks.map((t) => {
      const index = t.keyframes.findIndex((k) => k.id === keyframeId);
      if (index === -1) return t;
      found = true;
      const updated: Keyframe = {
        ...t.keyframes[index],
        ...updates,
        id: keyframeId,
        timeMs: Math.max(
          0,
          updates.timeMs !== undefined && Number.isFinite(updates.timeMs)
            ? updates.timeMs
            : t.keyframes[index].timeMs
        ),
        value:
          updates.value !== undefined && Number.isFinite(updates.value)
            ? updates.value
            : t.keyframes[index].value,
      };
      return {
        ...t,
        keyframes: sortKeyframes(t.keyframes.map((k) => (k.id === keyframeId ? updated : k))),
      };
    });
    if (!found) return;

    get().startContinuousAction?.();
    set(syncTimeline(get().timeline, next));
  },

  selectKeyframe: (keyframeId) => set({ selectedKeyframeId: keyframeId }),

  recordKeyframe: (trackId, value) => {
    const state = get();
    const track = (state.tracks ?? []).find((t: KeyframeTrack) => t.id === trackId);
    if (!track) return null;

    const timeMs = snapTimeToFrame(state.timeline?.currentTimeMs ?? 0, state.timeline?.fps ?? 60);
    const resolved = value ?? resolveTrackCurrentValue(track, state);
    const keyframe = createKeyframe(timeMs, resolved, 'linear');

    get().addKeyframe(trackId, keyframe);
    return keyframe;
  },

  toggleKeyframeAtPlayhead: (trackId) => {
    const state = get();
    const track = (state.tracks ?? []).find((t: KeyframeTrack) => t.id === trackId);
    if (!track) return null;

    const timeMs = snapTimeToFrame(state.timeline?.currentTimeMs ?? 0, state.timeline?.fps ?? 60);
    const existing = (track.keyframes as Keyframe[]).find(
      (k: Keyframe) => Math.abs(k.timeMs - timeMs) <= KEYFRAME_SNAP_TOLERANCE_MS + 0.5
    );
    if (existing) {
      get().removeKeyframe(existing.id);
      return null;
    }
    return get().recordKeyframe(trackId);
  },

  toggleKeyframeForProperty: (descriptor) => {
    const state = get();
    const existing = findTrackForProperty(state.tracks, descriptor);
    if (existing) return get().toggleKeyframeAtPlayhead(existing.id);

    const created = get().addTrack({ ...descriptor, keyframes: [] });
    if (!created) return null;
    return get().recordKeyframe(created.id);
  },
});

export type { KeyframeTrack, TimelineTarget };
