import { Fn, uv, abs, vec4, float, clamp } from 'three/tsl';

export const DEFAULT_SPLIT_POSITION = 0.5;
export const DEFAULT_DIVIDER_WIDTH = 0.002;
export const SPLIT_DIVIDER_COLOR: [number, number, number, number] = [0.88235, 1.0, 0.0, 1.0]; // #e1ff00

/**
 * Clamps a normalized split coordinate strictly to [0.0, 1.0] (T-03-09).
 * Falls back to 0.5 for NaN or non-finite inputs.
 */
export function clampSplitCoordinate(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SPLIT_POSITION;
  return Math.max(0.0, Math.min(1.0, value));
}

export interface SplitComparisonCpuResult {
  source: 'raw' | 'processed' | 'divider';
  color: [number, number, number, number];
}

/**
 * Deterministic CPU reference evaluator mirroring `buildSplitComparisonNode`.
 * Used for unit testing boundary transitions, divider hairline, and hold-to-compare.
 */
export function evaluateSplitComparisonCpu(
  uvX: number,
  splitCoord: number,
  dividerWidth: number,
  holdCompare: boolean,
  rawColor: [number, number, number, number],
  processedColor: [number, number, number, number],
  compareActive = true,
  dividerColor: [number, number, number, number] = SPLIT_DIVIDER_COLOR
): SplitComparisonCpuResult {
  if (holdCompare) {
    return { source: 'raw', color: [...rawColor] };
  }

  if (!compareActive) {
    return { source: 'processed', color: [...processedColor] };
  }

  const x = clampSplitCoordinate(uvX);
  const split = clampSplitCoordinate(splitCoord);
  const width = Math.max(0, Number.isFinite(dividerWidth) ? dividerWidth : 0);

  if (width > 0 && Math.abs(x - split) < width) {
    return { source: 'divider', color: [...dividerColor] };
  }

  if (x < split) {
    return { source: 'raw', color: [...rawColor] };
  }

  return { source: 'processed', color: [...processedColor] };
}

/**
 * Builds a Three.js TSL node that composites raw original media on the left of
 * `splitCoordUniform` and processed composite output on the right (D-13, D-14, WORK-05).
 *
 * When `holdCompareUniform > 0.5`, outputs `rawSourceNode` across 100% of the viewport
 * without disturbing `splitCoordUniform`.
 * Both inputs share the same orthographic camera and pan/zoom transform, keeping
 * coordinates pixel-locked across both halves (T-03-10).
 */
export function buildSplitComparisonNode(
  rawSourceNode: any,
  processedCompositeNode: any,
  splitCoordUniform: any,
  dividerWidthUniform: any,
  holdCompareUniform: any,
  compareActiveUniform?: any
): any {
  return Fn(() => {
    const uvCoord = clamp(uv(), float(0.0), float(1.0));
    const clampedSplit = clamp(splitCoordUniform, float(0.0), float(1.0));

    const isHolding = holdCompareUniform.greaterThan(0.5);
    const isOriginal = uvCoord.x.lessThan(clampedSplit);
    const isDivider = abs(uvCoord.x.sub(clampedSplit)).lessThan(dividerWidthUniform);

    const dividerVec = vec4(
      SPLIT_DIVIDER_COLOR[0],
      SPLIT_DIVIDER_COLOR[1],
      SPLIT_DIVIDER_COLOR[2],
      SPLIT_DIVIDER_COLOR[3]
    );

    const splitColor = isOriginal.select(rawSourceNode, processedCompositeNode);
    const splitWithDivider = isDivider.select(dividerVec, splitColor);

    if (compareActiveUniform) {
      const isCompareActive = compareActiveUniform.greaterThan(0.5);
      const activeOrProcessed = isCompareActive.select(splitWithDivider, processedCompositeNode);
      return isHolding.select(rawSourceNode, activeOrProcessed);
    }

    return isHolding.select(rawSourceNode, splitWithDivider);
  })();
}
