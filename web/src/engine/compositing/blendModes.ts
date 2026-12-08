/**
 * Linear Light Blend Modes and 2D Affine UV Transformation TSL Nodes (D-06, T-03-04, WORK-03).
 * Evaluates Porter-Duff Over compositing in linear light color space with center-pivot (0.5, 0.5)
 * affine transform, step boundary clipping, and non-zero scale divisor clamping.
 */

import {
  Fn,
  uv,
  vec2,
  vec3,
  vec4,
  float,
  cos,
  sin,
  step,
  texture,
  mix,
} from 'three/tsl';
import type { BlendMode } from '../registry/types';

export interface LayerTransformNodes {
  position: any; // vec2(x, y)
  scale: any;    // vec2(sx, sy)
  rotation: any; // float(radians)
}

/**
 * Builds a TSL compositing shader node that blends layerTextureNode over baseNode
 * according to layer transform (position, scale, rotation), opacity, and blend mode (D-06, WORK-03).
 */
export function buildLayerCompositeNode(
  baseNode: any,
  layerTextureNode: any,
  transform: LayerTransformNodes,
  opacityUniform: any,
  blendMode: BlendMode = 'normal'
) {
  const opacityNode =
    typeof opacityUniform === 'number' ? float(opacityUniform) : opacityUniform;

  return Fn(() => {
    const st = uv();

    // Inverse Affine Transform around center pivot (0.5, 0.5)
    // 1. Shift pivot to (0.5, 0.5) and apply position offset
    const centered = st.sub(vec2(0.5, 0.5)).sub(transform.position);

    // 2. Inverse rotation around pivot (angle: -rotation)
    const negRot = transform.rotation.negate();
    const cosR = cos(negRot);
    const sinR = sin(negRot);

    const rotX = centered.x.mul(cosR).sub(centered.y.mul(sinR));
    const rotY = centered.x.mul(sinR).add(centered.y.mul(cosR));

    // 3. Inverse scale divisor with non-zero clamping (max(scale, 0.0001)) per T-03-04
    const safeScale = transform.scale.max(float(0.0001));
    const layerUv = vec2(rotX, rotY).div(safeScale).add(vec2(0.5, 0.5));

    // 4. Out-of-bounds boundary check: step clipping outside [0, 1]
    const inBounds = step(float(0.0), layerUv.x)
      .mul(step(layerUv.x, float(1.0)))
      .mul(step(float(0.0), layerUv.y))
      .mul(step(layerUv.y, float(1.0)));

    // 5. Sample layer texture
    const layerSample =
      layerTextureNode && typeof layerTextureNode.sample === 'function'
        ? layerTextureNode.sample(layerUv)
        : texture(layerTextureNode, layerUv);

    // 6. Effective layer alpha attenuated by opacity uniform and bounds
    const layerA = layerSample.a ?? float(1.0);
    const effectiveAlpha = layerA.mul(opacityNode).mul(inBounds);

    // 7. Blend mode evaluation in linear light color space
    const baseCol = baseNode.rgb;
    const layerCol = layerSample.rgb;
    let blendedCol = layerCol;

    if (blendMode === 'multiply') {
      blendedCol = baseCol.mul(layerCol);
    } else if (blendMode === 'screen') {
      blendedCol = vec3(1.0).sub(vec3(1.0).sub(baseCol).mul(vec3(1.0).sub(layerCol)));
    } else if (blendMode === 'add') {
      blendedCol = baseCol.add(layerCol).min(float(1.0));
    }

    // 8. Porter-Duff Over composite in linear light
    const finalRgb = mix(baseCol, blendedCol, effectiveAlpha);
    const baseA = baseNode.a ?? float(1.0);
    const finalA = effectiveAlpha.add(baseA.mul(float(1.0).sub(effectiveAlpha)));

    return vec4(finalRgb, finalA);
  })();
}

/**
 * CPU evaluation of 2D inverse affine UV transform with center pivot (0.5, 0.5)
 * and non-zero scale clamping (T-03-04).
 */
export function transformUvCpu(
  uvCoord: { x: number; y: number },
  transform: {
    position: { x: number; y: number };
    scale: { x: number; y: number };
    rotation: number;
  }
): { x: number; y: number; inBounds: boolean } {
  const centeredX = uvCoord.x - 0.5 - transform.position.x;
  const centeredY = uvCoord.y - 0.5 - transform.position.y;

  const cosR = Math.cos(-transform.rotation);
  const sinR = Math.sin(-transform.rotation);

  const rotX = centeredX * cosR - centeredY * sinR;
  const rotY = centeredX * sinR + centeredY * cosR;

  const safeScaleX = Math.max(transform.scale.x, 0.0001);
  const safeScaleY = Math.max(transform.scale.y, 0.0001);

  const layerUvX = rotX / safeScaleX + 0.5;
  const layerUvY = rotY / safeScaleY + 0.5;

  const inBounds = layerUvX >= 0.0 && layerUvX <= 1.0 && layerUvY >= 0.0 && layerUvY <= 1.0;

  return {
    x: layerUvX,
    y: layerUvY,
    inBounds,
  };
}

/**
 * CPU evaluation of linear light blend modes (D-06).
 */
export function computeLinearBlendCpu(
  baseRgb: [number, number, number],
  layerRgb: [number, number, number],
  blendMode: BlendMode
): [number, number, number] {
  switch (blendMode) {
    case 'multiply':
      return [
        baseRgb[0] * layerRgb[0],
        baseRgb[1] * layerRgb[1],
        baseRgb[2] * layerRgb[2],
      ];
    case 'screen':
      return [
        1.0 - (1.0 - baseRgb[0]) * (1.0 - layerRgb[0]),
        1.0 - (1.0 - baseRgb[1]) * (1.0 - layerRgb[1]),
        1.0 - (1.0 - baseRgb[2]) * (1.0 - layerRgb[2]),
      ];
    case 'add':
      return [
        Math.min(1.0, baseRgb[0] + layerRgb[0]),
        Math.min(1.0, baseRgb[1] + layerRgb[1]),
        Math.min(1.0, baseRgb[2] + layerRgb[2]),
      ];
    case 'normal':
    default:
      return [layerRgb[0], layerRgb[1], layerRgb[2]];
  }
}

/**
 * CPU evaluation of complete layer compositing pass with opacity and in-bounds clipping.
 */
export function compositeLayerCpu(
  baseRgba: [number, number, number, number],
  layerRgba: [number, number, number, number],
  opacity: number,
  blendMode: BlendMode,
  inBounds: boolean
): [number, number, number, number] {
  if (!inBounds) {
    return [...baseRgba];
  }

  const effectiveAlpha = layerRgba[3] * Math.max(0, Math.min(1, opacity));
  const baseRgb: [number, number, number] = [baseRgba[0], baseRgba[1], baseRgba[2]];
  const layerRgb: [number, number, number] = [layerRgba[0], layerRgba[1], layerRgba[2]];

  const blendedRgb = computeLinearBlendCpu(baseRgb, layerRgb, blendMode);

  const finalRgb: [number, number, number] = [
    baseRgb[0] * (1.0 - effectiveAlpha) + blendedRgb[0] * effectiveAlpha,
    baseRgb[1] * (1.0 - effectiveAlpha) + blendedRgb[1] * effectiveAlpha,
    baseRgb[2] * (1.0 - effectiveAlpha) + blendedRgb[2] * effectiveAlpha,
  ];

  const baseAlpha = baseRgba[3];
  const finalAlpha = effectiveAlpha + baseAlpha * (1.0 - effectiveAlpha);

  return [finalRgb[0], finalRgb[1], finalRgb[2], finalAlpha];
}
