/**
 * OffscreenExportPipeline — Isolated 1:1 preview-faithful high-resolution rendering.
 * Phase 03 Plan 06 (D-15, D-16, D-19, WORK-06, T-03-12).
 *
 * Instantiates a detached offscreen HTMLCanvasElement and an isolated StudioPipeline
 * at target export dimensions (e.g. 1080p, 4K) without disturbing the interactive
 * viewport canvas, scaling glyph cells, spacing, scanlines, and grain proportionally
 * by S = W_export / max(1, W_preview).
 */

import type * as THREE from 'three/webgpu';
import { StudioPipeline } from '../Pipeline';
import type { QualityTier } from '../capabilities';
import { evaluateAllTracks } from '../timeline/KeyframeEvaluator';
import { normalizeKeyframeTracks } from '../../types/timeline';
import type {
  ActiveEffectPass,
  AsciiSettings,
  PostProcessingSettings,
  ProcessingSettings,
  ToneSettings,
} from '../../types/studio';
import type {
  WorkspaceLayer,
  WorkspaceTimelineState,
} from '../../types/workspace';

export interface ExportProjectSnapshot {
  layers: WorkspaceLayer[];
  tone: ToneSettings;
  processing: ProcessingSettings;
  postProcessing: PostProcessingSettings;
  ascii: AsciiSettings;
  timeline?: WorkspaceTimelineState;
}

export interface OffscreenExportOptions {
  exportWidth: number;
  exportHeight: number;
  previewWidth: number;
  previewHeight?: number;
  projectState: ExportProjectSnapshot;
  tier?: QualityTier;
  /** Optional factory for headless/unit-test pipeline injection. */
  pipelineFactory?: (canvas: HTMLCanvasElement) => StudioPipeline;
}

export interface ScaledExportMetrics {
  scaleFactor: number;
  cellScale: number;
  charSpacing: number;
  scanlineSpacing: number;
  grainSize: number;
}

/**
 * Computes proportional resolution scale factor S = W_export / max(1, W_preview) per D-16.
 */
export function computeResolutionScaleFactor(
  exportWidth: number,
  previewWidth: number
): number {
  const safeExport = Math.max(1, exportWidth);
  const safePreview = Math.max(1, previewWidth);
  return safeExport / safePreview;
}

/**
 * Computes glyph grid column/row counts for given dimensions and ASCII metrics.
 * When width, height, cellScale, and charSpacing are scaled by S, cols/rows remain invariant.
 */
export function computeGridDimensions(
  width: number,
  height: number,
  cellScale: number,
  charSpacing: number,
  charAspect: number
): { cols: number; rows: number } {
  const safeAspect = Math.max(0.1, charAspect || 0.5);
  const cellHeight = Math.max(1e-4, cellScale + charSpacing);
  const cellWidth = Math.max(1e-4, cellHeight * safeAspect);
  return {
    cols: Math.max(1, Math.floor(width / cellWidth)),
    rows: Math.max(1, Math.floor(height / cellHeight)),
  };
}

/**
 * Returns a cloned AsciiSettings with cellScale and charSpacing scaled by S (D-16).
 */
export function scaleAsciiSettings(
  ascii: AsciiSettings,
  scaleFactor: number
): AsciiSettings {
  return {
    ...ascii,
    cellScale: ascii.cellScale * scaleFactor,
    charSpacing: ascii.charSpacing * scaleFactor,
  };
}

/**
 * Returns a cloned PostProcessingSettings with scanline spacing and grain size scaled by S (D-16).
 */
export function scalePostProcessingSettings(
  post: PostProcessingSettings,
  scaleFactor: number
): PostProcessingSettings {
  return {
    bloom: { ...post.bloom },
    grain: {
      ...post.grain,
      size: post.grain.size * scaleFactor,
    },
    chromatic: { ...post.chromatic },
    scanlines: {
      ...post.scanlines,
      spacing: post.scanlines.spacing * scaleFactor,
    },
    vignette: { ...post.vignette },
    crtCurve: { ...post.crtCurve },
    phosphor: { ...post.phosphor },
  };
}

/**
 * Deep-clones an effect stack and scales spatial glyph parameters (`cellScale`, `charSpacing`)
 * proportionally by S so ASCII/Matrix/3D passes preserve preview character density.
 */
export function scaleEffectStack(
  stack: ActiveEffectPass[],
  scaleFactor: number
): ActiveEffectPass[] {
  return stack.map((pass) => {
    const nextParams: Record<string, any> = { ...pass.parameters };
    if (typeof nextParams.cellScale === 'number') {
      nextParams.cellScale = nextParams.cellScale * scaleFactor;
    }
    if (typeof nextParams.charSpacing === 'number') {
      nextParams.charSpacing = nextParams.charSpacing * scaleFactor;
    }
    return {
      ...pass,
      parameters: nextParams,
    };
  });
}

export class OffscreenExportPipeline {
  private readonly exportWidth: number;
  private readonly exportHeight: number;
  private readonly previewWidth: number;
  private readonly scaleFactor: number;
  private readonly projectState: ExportProjectSnapshot;
  private readonly tier: QualityTier;
  private readonly pipelineFactory?: (canvas: HTMLCanvasElement) => StudioPipeline;

  private canvas: HTMLCanvasElement;
  private pipeline: StudioPipeline | null = null;
  private initialized = false;
  private disposed = false;

  constructor(options: OffscreenExportOptions) {
    this.exportWidth = Math.max(1, Math.round(options.exportWidth));
    this.exportHeight = Math.max(1, Math.round(options.exportHeight));
    this.previewWidth = Math.max(1, Math.round(options.previewWidth));
    this.scaleFactor = computeResolutionScaleFactor(
      this.exportWidth,
      this.previewWidth
    );
    this.projectState = options.projectState;
    this.tier = options.tier ?? 'high';
    this.pipelineFactory = options.pipelineFactory;

    // Detached offscreen canvas (never attached to DOM, D-15)
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.exportWidth;
    this.canvas.height = this.exportHeight;
  }

  getScaleFactor(): number {
    return this.scaleFactor;
  }

  getScaledMetrics(): ScaledExportMetrics {
    return {
      scaleFactor: this.scaleFactor,
      cellScale: this.projectState.ascii.cellScale * this.scaleFactor,
      charSpacing: this.projectState.ascii.charSpacing * this.scaleFactor,
      scanlineSpacing:
        this.projectState.postProcessing.scanlines.spacing * this.scaleFactor,
      grainSize:
        this.projectState.postProcessing.grain.size * this.scaleFactor,
    };
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  getPipeline(): StudioPipeline | null {
    return this.pipeline;
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  async init(): Promise<void> {
    if (this.disposed) {
      throw new Error('Cannot initialize a disposed OffscreenExportPipeline.');
    }
    if (this.initialized) return;

    const pipeline = this.pipelineFactory
      ? this.pipelineFactory(this.canvas)
      : new StudioPipeline({ canvas: this.canvas });

    this.pipeline = pipeline;

    try {
      await pipeline.init();
      pipeline.resize(this.exportWidth, this.exportHeight);

      // Transfer state with proportional metric normalization (D-16)
      pipeline.updateTone({ ...this.projectState.tone });
      pipeline.updateProcessing({ ...this.projectState.processing });
      pipeline.updatePostProcessing(
        scalePostProcessingSettings(
          this.projectState.postProcessing,
          this.scaleFactor
        )
      );
      pipeline.updateAscii(
        scaleAsciiSettings(this.projectState.ascii, this.scaleFactor)
      );

      const scaledLayers: WorkspaceLayer[] = this.projectState.layers.map(
        (layer) => ({
          ...layer,
          transform: {
            position: { ...layer.transform.position },
            scale: { ...layer.transform.scale },
            rotation: layer.transform.rotation,
          },
          stack: scaleEffectStack(layer.stack, this.scaleFactor),
        })
      );

      pipeline.syncLayers(scaledLayers, this.tier);
      pipeline.setSplitComparison(false, 0.5, false);

      this.initialized = true;
    } catch (err) {
      // Ensure GPU resources are freed if initialization fails mid-way (T-03-12)
      this.dispose();
      throw err;
    }
  }

  setSourceTexture(tex: THREE.Texture): void {
    this.assertReady();
    this.pipeline!.setSourceTexture(tex);
  }

  setLayerSourceTexture(layerId: string, tex: THREE.Texture): void {
    this.assertReady();
    this.pipeline!.setLayerSourceTexture(layerId, tex);
  }

  /**
   * Evaluates timeline keyframes (if present) and renders a single composited
   * frame at `timeMs` onto the detached offscreen canvas.
   */
  renderFrameAtTime(timeMs: number): HTMLCanvasElement {
    this.assertReady();
    const pipeline = this.pipeline!;

    const tracks = this.projectState.timeline?.tracks;
    if (tracks && tracks.length > 0) {
      const layerMap = new Map(
        this.projectState.layers.map((l) => [l.id, l])
      );
      const normalizedTracks = normalizeKeyframeTracks(tracks);
      evaluateAllTracks(normalizedTracks, timeMs, pipeline, undefined, {
        getLayer: (id: string) => layerMap.get(id),
        writeUniforms: true,
      });

      // Re-apply proportional scaling for any keyframed spatial glyph parameters
      for (const track of tracks) {
        if (
          (track.property === 'cellScale' || track.property === 'charSpacing') &&
          track.layerId
        ) {
          const uniforms = pipeline.getUniformsMap?.();
          const targetKey = `${track.layerId}:${track.property}`;
          const node = uniforms?.get(targetKey);
          if (node && typeof node === 'object' && 'value' in node) {
            node.value = Number(node.value) * this.scaleFactor;
          }
        }
      }
    }

    pipeline.render(timeMs / 1000);
    return this.canvas;
  }

  /**
   * Renders a frame at `timeMs` and encodes it as a Blob (`image/png` or `image/jpeg`).
   */
  async captureFrameBlob(
    timeMs: number,
    mimeType: 'image/png' | 'image/jpeg' = 'image/png',
    quality = 0.92
  ): Promise<Blob> {
    const canvas = this.renderFrameAtTime(timeMs);
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error(`Failed to encode offscreen canvas as ${mimeType}`));
          }
        },
        mimeType,
        quality
      );
    });
  }

  /**
   * Releases all GPU textures, materials, render targets, and backing canvas memory (D-19, T-03-12).
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;

    if (this.pipeline) {
      try {
        this.pipeline.dispose();
      } finally {
        this.pipeline = null;
      }
    }

    // Release offscreen canvas backing buffer
    this.canvas.width = 0;
    this.canvas.height = 0;
  }

  private assertReady(): void {
    if (this.disposed) {
      throw new Error('OffscreenExportPipeline has been disposed.');
    }
    if (!this.initialized || !this.pipeline) {
      throw new Error('OffscreenExportPipeline not initialized. Call init() first.');
    }
  }
}

/**
 * Convenience helper that initializes an isolated OffscreenExportPipeline,
 * renders a single frame at `timeMs`, encodes it, and guarantees disposal
 * in a `finally` block (T-03-12).
 */
export async function renderOffscreenFrameBlob(
  options: OffscreenExportOptions & {
    timeMs?: number;
    mimeType?: 'image/png' | 'image/jpeg';
    quality?: number;
    onBeforeRender?: (pipeline: OffscreenExportPipeline) => void;
  }
): Promise<Blob> {
  const offscreen = new OffscreenExportPipeline(options);
  try {
    await offscreen.init();
    options.onBeforeRender?.(offscreen);
    return await offscreen.captureFrameBlob(
      options.timeMs ?? 0,
      options.mimeType ?? 'image/png',
      options.quality ?? 0.92
    );
  } finally {
    offscreen.dispose();
  }
}
