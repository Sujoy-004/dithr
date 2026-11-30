import { useCallback, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { snapTimeToFrame } from '../../store/timelineSlice';
import type { Keyframe, KeyframeTrack } from '../../types/timeline';

/** `MM:SS.cc` timecode (centiseconds) used by the transport readout. */
export function formatTimecode(timeMs: number): string {
  const total = Math.max(0, Number.isFinite(timeMs) ? timeMs : 0);
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const centis = Math.floor((total % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(
    centis
  ).padStart(2, '0')}`;
}

/** Compact `M:SS` ruler label. */
export function formatRulerLabel(timeMs: number): string {
  const total = Math.max(0, Number.isFinite(timeMs) ? timeMs : 0);
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function trackLabel(track: KeyframeTrack): string {
  if (track.target === 'effect') {
    return track.paramKey;
  }
  return track.paramKey;
}

function trackKindLabel(track: KeyframeTrack): string {
  switch (track.target) {
    case 'effect':
      return 'fx';
    case 'transform':
      return 'xform';
    case 'opacity':
      return 'alpha';
    default:
      return track.target;
  }
}

/** Chooses a readable ruler tick interval for the current duration. */
export function rulerStepMs(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 1000;
  if (durationMs <= 5000) return 1000;
  if (durationMs <= 15_000) return 2000;
  if (durationMs <= 60_000) return 5000;
  return 10_000;
}

interface TimelineRulerProps {
  durationMs: number;
  currentTimeMs: number;
  onScrub: (timeMs: number) => void;
}

function TimelineRuler({ durationMs, currentTimeMs, onScrub }: TimelineRulerProps) {
  const draggingRef = useRef(false);
  const rulerRef = useRef<HTMLDivElement | null>(null);

  const timeFromEvent = useCallback(
    (clientX: number): number => {
      const el = rulerRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return ratio * durationMs;
    },
    [durationMs]
  );

  const step = rulerStepMs(durationMs);
  const ticks: number[] = [];
  for (let t = 0; t <= durationMs; t += step) ticks.push(t);
  const playheadPct = durationMs > 0 ? (currentTimeMs / durationMs) * 100 : 0;

  return (
    <div
      ref={rulerRef}
      role="slider"
      aria-label="Timeline scrub ruler"
      aria-valuemin={0}
      aria-valuemax={durationMs}
      aria-valuenow={Math.round(currentTimeMs)}
      aria-valuetext={formatTimecode(currentTimeMs)}
      data-testid="timeline-ruler"
      tabIndex={0}
      className="relative h-6 cursor-ew-resize touch-none select-none border-b border-hairline bg-base/60"
      onPointerDown={(e) => {
        e.preventDefault();
        draggingRef.current = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        onScrub(timeFromEvent(e.clientX));
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        onScrub(timeFromEvent(e.clientX));
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const dir = e.key === 'ArrowLeft' ? -1 : 1;
          const stepMs = 1000 / 60;
          onScrub(Math.min(durationMs, Math.max(0, currentTimeMs + dir * stepMs)));
        }
      }}
    >
      {ticks.map((tick) => {
        const pct = durationMs > 0 ? (tick / durationMs) * 100 : 0;
        return (
          <div
            key={tick}
            className="pointer-events-none absolute top-0 bottom-0"
            style={{ left: `${pct}%` }}
          >
            <div className="h-2 w-px bg-hairline" />
            <span className="absolute top-1.5 left-1 whitespace-nowrap text-[9px] tabular-nums text-dim">
              {formatRulerLabel(tick)}
            </span>
          </div>
        );
      })}
      <div
        aria-hidden
        data-testid="timeline-playhead"
        className="pointer-events-none absolute top-0 bottom-0 w-px bg-term-yellow shadow-[0_0_6px_var(--term-yellow)]"
        style={{ left: `${playheadPct}%` }}
      />
    </div>
  );
}

interface TrackLaneProps {
  track: KeyframeTrack;
  durationMs: number;
  fps: number;
  selectedKeyframeId: string | null;
  onScrub: (timeMs: number) => void;
  onAddKeyframeAt: (trackId: string, timeMs: number) => void;
  onSelectKeyframe: (keyframe: Keyframe) => void;
  onRemoveTrack: (trackId: string) => void;
}

function TrackLane({
  track,
  durationMs,
  fps,
  selectedKeyframeId,
  onScrub,
  onAddKeyframeAt,
  onSelectKeyframe,
  onRemoveTrack,
}: TrackLaneProps) {
  const laneRef = useRef<HTMLDivElement | null>(null);

  const timeFromEvent = (clientX: number): number => {
    const el = laneRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return snapTimeToFrame(ratio * durationMs, fps);
  };

  const handleLaneClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    onScrub(timeFromEvent(e.clientX));
  };

  const handleLaneDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    onAddKeyframeAt(track.id, timeFromEvent(e.clientX));
  };

  return (
    <div
      className="flex h-8 items-stretch border-b border-hairline/60"
      data-testid={`timeline-track-${track.id}`}
    >
      <div className="flex w-40 shrink-0 items-center justify-between gap-1 border-r border-hairline/60 px-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 border border-hairline bg-base px-1 text-[8px] uppercase tracking-wider text-dim">
            {trackKindLabel(track)}
          </span>
          <span className="truncate text-[11px] text-default" title={trackLabel(track)}>
            {trackLabel(track)}
          </span>
        </div>
        <button
          type="button"
          aria-label={`Remove ${trackLabel(track)} track`}
          title="Remove track"
          onClick={() => onRemoveTrack(track.id)}
          className="flex h-4 w-4 shrink-0 items-center justify-center text-dim hover:text-highlight"
        >
          <X size={10} aria-hidden />
        </button>
      </div>
      <div
        ref={laneRef}
        className="relative min-w-0 flex-1 cursor-ew-resize"
        onClick={handleLaneClick}
        onDoubleClick={handleLaneDoubleClick}
        title="Double-click to add a keyframe"
      >
        {track.keyframes.map((keyframe) => {
          const pct = durationMs > 0 ? (keyframe.timeMs / durationMs) * 100 : 0;
          const selected = keyframe.id === selectedKeyframeId;
          return (
            <button
              key={keyframe.id}
              type="button"
              data-testid={`keyframe-${keyframe.id}`}
              aria-label={`Keyframe at ${formatTimecode(keyframe.timeMs)} (${keyframe.easing})`}
              aria-pressed={selected}
              title={`${keyframe.value.toFixed(3)} · ${keyframe.easing} · ${formatTimecode(
                keyframe.timeMs
              )}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectKeyframe(keyframe);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border transition-colors ${
                selected
                  ? 'border-term-yellow bg-term-yellow shadow-[0_0_8px_var(--term-yellow)]'
                  : 'border-highlight/70 bg-base hover:bg-highlight'
              }`}
              style={{ left: `${pct}%` }}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * Track list + scrub ruler for the keyframe timeline (D-09, D-10).
 * Renders one row per animated property with diamond keyframe indicators.
 */
export default function TimelinePanel() {
  const tracks = useStudioStore((s) => s.tracks);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const timeline = useStudioStore((s) => s.timeline);
  const selectedKeyframeId = useStudioStore((s) => s.selectedKeyframeId);
  const setCurrentTime = useStudioStore((s) => s.setCurrentTime);
  const selectKeyframe = useStudioStore((s) => s.selectKeyframe);
  const removeKeyframe = useStudioStore((s) => s.removeKeyframe);
  const removeTrack = useStudioStore((s) => s.removeTrack);
  const recordKeyframe = useStudioStore((s) => s.recordKeyframe);

  // UI-SPEC: show the selected layer's animated properties; tracks with no
  // layer id (legacy/global) stay visible so a restore never hides them.
  const visibleTracks = activeLayerId
    ? tracks.filter((t) => !t.layerId || t.layerId === activeLayerId)
    : tracks;

  const durationMs = timeline?.durationMs && timeline.durationMs > 0 ? timeline.durationMs : 5000;
  const fps = timeline?.fps ?? 60;
  const currentTimeMs = timeline?.currentTimeMs ?? 0;
  const playheadPct = Math.min(100, Math.max(0, (currentTimeMs / durationMs) * 100));

  const handleScrub = useCallback(
    (timeMs: number) => {
      setCurrentTime(snapTimeToFrame(timeMs, fps));
    },
    [setCurrentTime, fps]
  );

  const handleSelectKeyframe = useCallback(
    (keyframe: Keyframe) => {
      selectKeyframe(keyframe.id);
      setCurrentTime(keyframe.timeMs);
    },
    [selectKeyframe, setCurrentTime]
  );

  const handleAddKeyframeAt = useCallback(
    (trackId: string, timeMs: number) => {
      setCurrentTime(timeMs);
      // `recordKeyframe` snapshots history and inserts via `addKeyframe`.
      recordKeyframe(trackId);
    },
    [setCurrentTime, recordKeyframe]
  );

  const handleRemoveSelected = useCallback(() => {
    if (selectedKeyframeId) removeKeyframe(selectedKeyframeId);
  }, [selectedKeyframeId, removeKeyframe]);

  return (
    <div className="relative flex flex-col" data-testid="timeline-panel">
      <div className="flex">
        <div className="flex w-40 shrink-0 items-center border-r border-hairline/60 px-2 text-[9px] uppercase tracking-[0.14em] text-dim">
          {visibleTracks.length} {visibleTracks.length === 1 ? 'track' : 'tracks'}
        </div>
        <TimelineRuler
          durationMs={durationMs}
          currentTimeMs={currentTimeMs}
          onScrub={handleScrub}
        />
      </div>

      <div className="max-h-40 overflow-y-auto" onKeyDown={(e) => {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          handleRemoveSelected();
        }
      }}>
        {visibleTracks.length === 0 ? (
          <div className="flex h-12 items-center justify-center text-[11px] text-dim">
            No animated properties yet — add a keyframe from a parameter slider.
          </div>
        ) : (
          visibleTracks.map((track) => (
            <TrackLane
              key={track.id}
              track={track}
              durationMs={durationMs}
              fps={fps}
              selectedKeyframeId={selectedKeyframeId}
              onScrub={handleScrub}
              onAddKeyframeAt={handleAddKeyframeAt}
              onSelectKeyframe={handleSelectKeyframe}
              onRemoveTrack={removeTrack}
            />
          ))
        )}
      </div>

      {/* Continuous playhead across ruler + lanes */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-0 right-0 bottom-0"
        style={{ left: '10rem' }}
      >
        <div
          className="absolute top-0 bottom-0 w-px bg-term-yellow shadow-[0_0_6px_var(--term-yellow)]"
          style={{ left: `${playheadPct}%` }}
        />
      </div>
    </div>
  );
}
