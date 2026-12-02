import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { clampSplitCoordinate } from '../../engine/shaders/splitCompare';

/**
 * Maps a pointer `clientX` within a bounding rectangle to a strictly clamped [0.0, 1.0]
 * normalized split coordinate (T-03-09).
 */
export function computeNormalizedSplitFromClientX(
  clientX: number,
  rectLeft: number,
  rectWidth: number
): number {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) {
    return 0.5;
  }
  return clampSplitCoordinate((clientX - rectLeft) / rectWidth);
}

/**
 * Interactive vertical split-screen divider overlay for Before/After comparison (D-13, D-14, WORK-05).
 * Positioned inside the pan/zoom-transformed canvas stage so divider coordinates stay locked
 * to the shader's `uv().x` split position.
 */
export default function ComparisonSlider() {
  const isComparisonActive = useStudioStore((s) => s.isComparisonActive);
  const splitPosition = useStudioStore((s) => s.splitPosition);
  const isHoldingCompare = useStudioStore((s) => s.isHoldingCompare);
  const setSplitPosition = useStudioStore((s) => s.setSplitPosition);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  if (!isComparisonActive) {
    return null;
  }

  const updateFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = computeNormalizedSplitFromClientX(clientX, rect.left, rect.width);
    setSplitPosition(next);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.stopPropagation();
    updateFromClientX(e.clientX);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.stopPropagation();
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture already released
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPosition(splitPosition - step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPosition(splitPosition + step);
    }
  };

  const pct = clampSplitCoordinate(splitPosition) * 100;

  return (
    <div
      ref={containerRef}
      data-testid="comparison-slider-overlay"
      className={`pointer-events-none absolute inset-0 z-10 select-none ${
        isHoldingCompare ? 'opacity-25' : 'opacity-100'
      } transition-opacity`}
    >
      {/* RAW / PROCESSED chips shown during active drag */}
      {isDragging && !isHoldingCompare && (
        <>
          <span
            className="pointer-events-none absolute left-3 top-3 rounded border border-[#24272b] bg-[#0c0d0e]/85 px-2 py-0.5 text-[10px] font-medium tracking-[0.14em] text-[#f2f4f7]"
            data-testid="comparison-chip-raw"
          >
            RAW
          </span>
          <span
            className="pointer-events-none absolute right-3 top-3 rounded border border-[#24272b] bg-[#0c0d0e]/85 px-2 py-0.5 text-[10px] font-medium tracking-[0.14em] text-[#e1ff00]"
            data-testid="comparison-chip-processed"
          >
            PROCESSED
          </span>
        </>
      )}

      {/* Vertical hairline + draggable circular pill handle */}
      <div
        role="slider"
        tabIndex={0}
        aria-label="Before and after split divider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        style={{ left: `${pct}%` }}
        className="pointer-events-auto absolute inset-y-0 -translate-x-1/2 cursor-ew-resize touch-none px-2 focus:outline-none"
      >
        {/* Crisp 1px vertical hairline */}
        <div className="mx-auto h-full w-px bg-[#e1ff00]/90 shadow-[0_0_6px_rgba(225,255,0,0.45)]" />

        {/* Centered circular pill handle */}
        <div
          className={`absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border bg-[#0c0d0e]/95 shadow-md transition-colors ${
            isDragging
              ? 'border-[#e1ff00] text-[#e1ff00] scale-105'
              : 'border-[#e1ff00]/80 text-[#f2f4f7] hover:border-[#e1ff00] hover:text-[#e1ff00]'
          }`}
        >
          <SlidersHorizontal size={14} strokeWidth={1.75} aria-hidden />
        </div>
      </div>
    </div>
  );
}
