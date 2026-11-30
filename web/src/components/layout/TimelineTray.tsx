import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Pause, Play, Repeat } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import TimelinePanel, { formatTimecode } from '../panels/TimelinePanel';

/**
 * Bottom-docked, collapsible keyframe timeline tray (D-09, D-10).
 *
 * Transport controls stay visible while collapsed; the ruler and track list
 * expand above the status footer. Global Space toggles timeline playback and
 * Delete/Backspace removes the selected keyframe diamond (UI-SPEC shortcuts),
 * both suppressed while typing in a field.
 */
export default function TimelineTray() {
  // Collapsed by default so the existing viewport HUD and the full frame stay
  // visible; the transport bar itself is always on screen.
  const [expanded, setExpanded] = useState(false);

  const timeline = useStudioStore((s) => s.timeline);
  const timelineIsPlaying = useStudioStore((s) => s.timelineIsPlaying);
  const toggleTimelinePlay = useStudioStore((s) => s.toggleTimelinePlay);
  const setLoop = useStudioStore((s) => s.setLoop);
  const setFps = useStudioStore((s) => s.setFps);
  const selectedKeyframeId = useStudioStore((s) => s.selectedKeyframeId);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        useStudioStore.getState().toggleTimelinePlay();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        const id = useStudioStore.getState().selectedKeyframeId;
        if (id) {
          e.preventDefault();
          useStudioStore.getState().removeKeyframe(id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const durationMs = timeline?.durationMs && timeline.durationMs > 0 ? timeline.durationMs : 5000;
  const currentTimeMs = timeline?.currentTimeMs ?? 0;
  const isLooping = timeline?.isLooping ?? true;
  const fps = timeline?.fps ?? 60;

  return (
    <div
      data-testid="timeline-tray"
      className="absolute inset-x-0 bottom-0 z-30 border-t border-hairline bg-raised/95 backdrop-blur-sm"
      aria-label="Keyframe timeline"
    >
      <div className="flex h-9 items-center gap-1.5 px-2">
        <button
          type="button"
          aria-label={expanded ? 'Collapse timeline' : 'Expand timeline'}
          aria-expanded={expanded}
          title={expanded ? 'Collapse timeline' : 'Expand timeline'}
          onClick={() => setExpanded((v) => !v)}
          className="flex h-6 w-6 items-center justify-center text-dim transition-colors hover:text-highlight"
        >
          {expanded ? (
            <ChevronDown size={14} aria-hidden />
          ) : (
            <ChevronUp size={14} aria-hidden />
          )}
        </button>

        <span className="select-none text-[9px] uppercase tracking-[0.16em] text-dim">
          timeline
        </span>

        <button
          type="button"
          aria-label={timelineIsPlaying ? 'Pause timeline' : 'Play timeline'}
          aria-pressed={timelineIsPlaying}
          title={timelineIsPlaying ? 'Pause (Space)' : 'Play (Space)'}
          onClick={toggleTimelinePlay}
          className={`flex h-6 w-6 items-center justify-center border transition-colors ${
            timelineIsPlaying
              ? 'border-term-yellow/60 bg-term-yellow/15 text-term-yellow'
              : 'border-hairline text-default hover:border-border-strong hover:text-highlight'
          }`}
        >
          {timelineIsPlaying ? (
            <Pause size={12} aria-hidden />
          ) : (
            <Play size={12} aria-hidden />
          )}
        </button>

        <button
          type="button"
          aria-label="Toggle timeline loop"
          aria-pressed={isLooping}
          title="Loop playback"
          onClick={() => setLoop(!isLooping)}
          className={`flex h-6 w-6 items-center justify-center border transition-colors ${
            isLooping
              ? 'border-term-yellow/60 bg-term-yellow/15 text-term-yellow'
              : 'border-hairline text-dim hover:border-border-strong hover:text-highlight'
          }`}
        >
          <Repeat size={12} aria-hidden />
        </button>

        <span
          data-testid="timeline-timecode"
          className="ml-1 select-none text-[11px] tabular-nums text-highlight"
        >
          {formatTimecode(currentTimeMs)}
          <span className="text-dim"> / {formatTimecode(durationMs)}</span>
        </span>

        <div className="ml-auto flex items-center gap-1">
          {selectedKeyframeId && (
            <span className="mr-1 hidden select-none text-[9px] uppercase tracking-wider text-dim sm:inline">
              del to remove key
            </span>
          )}
          <div className="flex items-center overflow-hidden border border-hairline">
            {([30, 60] as const).map((rate) => (
              <button
                key={rate}
                type="button"
                aria-label={`Set timeline to ${rate} FPS`}
                aria-pressed={fps === rate}
                onClick={() => setFps(rate)}
                className={`px-1.5 py-0.5 text-[9px] tabular-nums transition-colors ${
                  fps === rate
                    ? 'bg-active text-highlight'
                    : 'text-dim hover:text-highlight'
                }`}
              >
                {rate}fps
              </button>
            ))}
          </div>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-hairline/60">
          <TimelinePanel />
        </div>
      )}
    </div>
  );
}
