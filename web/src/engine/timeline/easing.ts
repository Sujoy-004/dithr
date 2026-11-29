/**
 * Cubic easing curves for the keyframe timeline — Phase 03 Plan 04 (D-09, Pattern 3).
 *
 * All curves take a normalized segment time `tau` and return an eased factor.
 * Inputs are clamped to [0, 1] so out-of-bounds scrub positions can never
 * extrapolate past a segment's endpoints.
 */

import type { EasingType } from '../../types/timeline';

/** Clamps to [0, 1]; NaN/Infinity collapse to 0 (deterministic fallback). */
export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function linear(t: number): number {
  return clampUnit(t);
}

/** t^3 — slow start, fast finish. */
export function easeIn(t: number): number {
  const x = clampUnit(t);
  return x * x * x;
}

/** 1 - (1 - t)^3 — fast start, slow finish. */
export function easeOut(t: number): number {
  const x = clampUnit(t);
  const inv = 1 - x;
  return 1 - inv * inv * inv;
}

/** Symmetric cubic: 4t^3 before the midpoint, mirrored after. */
export function easeInOut(t: number): number {
  const x = clampUnit(t);
  if (x < 0.5) return 4 * x * x * x;
  const inv = -2 * x + 2;
  return 1 - (inv * inv * inv) / 2;
}

export const EASING_FUNCTIONS: Record<EasingType, (t: number) => number> = {
  linear,
  easeIn,
  easeOut,
  easeInOut,
};

export const EASING_TYPES: readonly EasingType[] = [
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
] as const;

export function evaluateEasing(tau: number, easing: EasingType): number {
  const fn = EASING_FUNCTIONS[easing] ?? linear;
  return fn(tau);
}
