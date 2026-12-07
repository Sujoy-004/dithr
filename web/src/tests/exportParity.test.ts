import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ExportDrawer from '../components/panels/ExportDrawer';
import { useStudioStore, registerPipeline } from '../store/useStudioStore';
import { exportQueueManager } from '../export/queue/ExportQueueManager';
import * as downloadModule from '../export/download';
import {
  OffscreenExportPipeline,
  computeGridDimensions,
  computeResolutionScaleFactor,
  renderOffscreenFrameBlob,
  scaleAsciiSettings,
  scaleEffectStack,
  scalePostProcessingSettings,
  type ExportProjectSnapshot,
} from '../engine/export/OffscreenExportPipeline';
import type { StudioPipeline } from '../engine/Pipeline';
import type {
  AsciiSettings,
  PostProcessingSettings,
  ProcessingSettings,
  ToneSettings,
} from '../types/studio';
import type { WorkspaceLayer } from '../types/workspace';

function createBaseSnapshot(): ExportProjectSnapshot {
  const tone: ToneSettings = {
    brightness: 1.1,
    contrast: 1.2,
    saturation: 1.0,
    hueRotation: 15,
    gamma: 1.0,
    invert: false,
    sharpness: 0.2,
  };

  const processing: ProcessingSettings = {
    invert: false,
    brightnessMap: 0,
    edgeEnhance: 0.1,
    blur: 0,
    quantizeColors: 0,
  };

  const postProcessing: PostProcessingSettings = {
    bloom: { enabled: true, threshold: 0.65, intensity: 0.6 },
    grain: { enabled: true, intensity: 0.25, size: 2, speed: 1 },
    chromatic: { enabled: false, offset: 2 },
    scanlines: { enabled: true, opacity: 0.3, spacing: 3 },
    vignette: { enabled: false, intensity: 0.5, radius: 0.55 },
    crtCurve: { enabled: false, amount: 0.18 },
    phosphor: { enabled: false, mode: 'green', color: '#00ff41', intensity: 0.35 },
  };

  const ascii: AsciiSettings = {
    cellScale: 10,
    charSpacing: 2,
    charAspect: 0.5,
    rampPreset: 'standard',
    customChars: '',
  };

  const layer: WorkspaceLayer = {
    id: 'layer-1',
    name: 'Background',
    mediaId: null,
    mediaType: 'image',
    mediaName: 'sample.png',
    transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
    opacity: 1,
    blendMode: 'normal',
    visible: true,
    locked: false,
    stack: [
      {
        instanceId: 'pass-ascii-1',
        effectId: 'ascii',
        enabled: true,
        intensity: 1,
        blendMode: 'normal',
        parameters: {
          cellScale: 10,
          charSpacing: 2,
          colorMode: 'color',
        },
      },
    ],
  };

  return {
    layers: [layer],
    tone,
    processing,
    postProcessing,
    ascii,
    timeline: {
      currentTimeMs: 0,
      durationMs: 4000,
      fps: 30,
      isLooping: true,
      tracks: [],
    },
  };
}

function createMockPipeline() {
  const uniformsMap = new Map<string, { value: any }>();
  const mock = {
    init: vi.fn().mockResolvedValue(undefined),
    resize: vi.fn(),
    updateTone: vi.fn(),
    updateProcessing: vi.fn(),
    updatePostProcessing: vi.fn(),
    updateAscii: vi.fn(),
    syncLayers: vi.fn(),
    setSplitComparison: vi.fn(),
    setSourceTexture: vi.fn(),
    setLayerSourceTexture: vi.fn(),
    updateUniform: vi.fn(),
    getUniformsMap: vi.fn(() => uniformsMap),
    getLayerCompositor: vi.fn(() => ({
      updateLayerTransform: vi.fn(),
      updateLayerOpacity: vi.fn(),
    })),
    render: vi.fn(),
    dispose: vi.fn(),
  };
  return mock as unknown as StudioPipeline & typeof mock;
}

describe('OffscreenExportPipeline & 1:1 Preview Parity (D-15, D-16, D-19, WORK-06)', () => {
  it('preserves exact glyph column and row counts between 800x600 preview and 4K (3840x2160) export', () => {
    const previewWidth = 800;
    const previewHeight = 450; // 16:9 preview
    const export1080W = 1920;
    const export1080H = 1080;
    const export4KW = 3840;
    const export4KH = 2160;

    const baseAscii: AsciiSettings = {
      cellScale: 10,
      charSpacing: 2,
      charAspect: 0.5,
      rampPreset: 'standard',
      customChars: '',
    };

    const previewGrid = computeGridDimensions(
      previewWidth,
      previewHeight,
      baseAscii.cellScale,
      baseAscii.charSpacing,
      baseAscii.charAspect
    );

    const scale1080 = computeResolutionScaleFactor(export1080W, previewWidth);
    const ascii1080 = scaleAsciiSettings(baseAscii, scale1080);
    const grid1080 = computeGridDimensions(
      export1080W,
      export1080H,
      ascii1080.cellScale,
      ascii1080.charSpacing,
      ascii1080.charAspect
    );

    const scale4K = computeResolutionScaleFactor(export4KW, previewWidth);
    const ascii4K = scaleAsciiSettings(baseAscii, scale4K);
    const grid4K = computeGridDimensions(
      export4KW,
      export4KH,
      ascii4K.cellScale,
      ascii4K.charSpacing,
      ascii4K.charAspect
    );

    expect(scale1080).toBeCloseTo(2.4, 5);
    expect(scale4K).toBeCloseTo(4.8, 5);
    expect(grid1080).toEqual(previewGrid);
    expect(grid4K).toEqual(previewGrid);
  });

  it('scales scanline spacing, grain size, and effect stack cell parameters proportionally without mutating source state', () => {
    const snapshot = createBaseSnapshot();
    const scaleFactor = computeResolutionScaleFactor(3840, 960); // S = 4.0

    const scaledPost = scalePostProcessingSettings(snapshot.postProcessing, scaleFactor);
    const scaledStack = scaleEffectStack(snapshot.layers[0].stack, scaleFactor);

    expect(scaledPost.scanlines.spacing).toBe(12);
    expect(scaledPost.grain.size).toBe(8);
    expect(scaledStack[0].parameters.cellScale).toBe(40);
    expect(scaledStack[0].parameters.charSpacing).toBe(8);

    // Original state must remain untouched
    expect(snapshot.postProcessing.scanlines.spacing).toBe(3);
    expect(snapshot.postProcessing.grain.size).toBe(2);
    expect(snapshot.layers[0].stack[0].parameters.cellScale).toBe(10);
  });

  it('uses an isolated detached offscreen canvas and transfers scaled state to StudioPipeline', async () => {
    const snapshot = createBaseSnapshot();
    const mockPipeline = createMockPipeline();
    let capturedCanvas: HTMLCanvasElement | null = null;

    const offscreen = new OffscreenExportPipeline({
      exportWidth: 3840,
      exportHeight: 2160,
      previewWidth: 960,
      projectState: snapshot,
      pipelineFactory: (canvas) => {
        capturedCanvas = canvas;
        return mockPipeline;
      },
    });

    await offscreen.init();

    expect(capturedCanvas).not.toBeNull();
    expect(capturedCanvas!.isConnected).toBe(false);
    expect(capturedCanvas!.width).toBe(3840);
    expect(capturedCanvas!.height).toBe(2160);

    expect(mockPipeline.init).toHaveBeenCalledTimes(1);
    expect(mockPipeline.resize).toHaveBeenCalledWith(3840, 2160);
    expect(mockPipeline.updateTone).toHaveBeenCalledWith(snapshot.tone);
    expect(mockPipeline.updateProcessing).toHaveBeenCalledWith(snapshot.processing);
    expect(mockPipeline.updateAscii).toHaveBeenCalledWith(
      expect.objectContaining({
        cellScale: 40,
        charSpacing: 8,
      })
    );
    expect(mockPipeline.updatePostProcessing).toHaveBeenCalledWith(
      expect.objectContaining({
        scanlines: expect.objectContaining({ spacing: 12 }),
        grain: expect.objectContaining({ size: 8 }),
      })
    );
    expect(mockPipeline.setSplitComparison).toHaveBeenCalledWith(false, 0.5, false);

    offscreen.renderFrameAtTime(1500);
    expect(mockPipeline.render).toHaveBeenCalledWith(1.5);

    offscreen.dispose();
    expect(mockPipeline.dispose).toHaveBeenCalledTimes(1);
    expect(offscreen.isDisposed()).toBe(true);
    expect(capturedCanvas!.width).toBe(0);
    expect(capturedCanvas!.height).toBe(0);

    // Idempotent disposal should not double-dispose pipeline
    offscreen.dispose();
    expect(mockPipeline.dispose).toHaveBeenCalledTimes(1);
  });

  it('guarantees pipeline disposal in finally block even if rendering throws (T-03-12)', async () => {
    const snapshot = createBaseSnapshot();
    const mockPipeline = createMockPipeline();
    mockPipeline.render.mockImplementation(() => {
      throw new Error('Simulated GPU context loss');
    });

    await expect(
      renderOffscreenFrameBlob({
        exportWidth: 1920,
        exportHeight: 1080,
        previewWidth: 960,
        projectState: snapshot,
        pipelineFactory: () => mockPipeline,
      })
    ).rejects.toThrow('Simulated GPU context loss');

    expect(mockPipeline.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('ExportDrawer offscreen raster export wiring (WORK-06)', () => {
  beforeEach(() => {
    exportQueueManager.dispose();
    registerPipeline(null);
    useStudioStore.setState({
      queueJobs: [],
      isQueueDrawerOpen: false,
    });
  });

  afterEach(() => {
    exportQueueManager.dispose();
    registerPipeline(null);
    vi.restoreAllMocks();
  });

  it('enqueues Export PNG through OffscreenExportPipeline without calling live viewport pipeline.render()', async () => {
    const mockViewportPipeline = {
      render: vi.fn(),
      getSourceTexture: vi.fn(() => ({
        image: { width: 1920, height: 1080 },
      })),
      getLayerSourceTexture: vi.fn(() => null),
    };
    registerPipeline(mockViewportPipeline as unknown as StudioPipeline);

    useStudioStore.setState({
      mediaType: 'image',
      mediaUrl: 'blob:source-image',
      dimensions: { width: 1920, height: 1080 },
      activeTier: 'high',
      playbackTime: 1.25,
    });

    const initSpy = vi
      .spyOn(OffscreenExportPipeline.prototype, 'init')
      .mockResolvedValue(undefined);
    const setSourceSpy = vi
      .spyOn(OffscreenExportPipeline.prototype, 'setSourceTexture')
      .mockImplementation(() => {});
    const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' });
    const captureSpy = vi
      .spyOn(OffscreenExportPipeline.prototype, 'captureFrameBlob')
      .mockResolvedValue(fakeBlob);
    const disposeSpy = vi
      .spyOn(OffscreenExportPipeline.prototype, 'dispose')
      .mockImplementation(() => {});
    const downloadSpy = vi
      .spyOn(downloadModule, 'downloadBlob')
      .mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:exported-png');

    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement('canvas', {
          'aria-label': 'Media viewport canvas',
          width: 800,
          height: 600,
        }),
        React.createElement(ExportDrawer)
      )
    );

    fireEvent.click(screen.getByText('Export PNG'));

    await vi.waitFor(() => {
      const jobs = useStudioStore.getState().queueJobs;
      expect(jobs).toHaveLength(1);
      expect(jobs[0]?.state).toBe('completed');
    });

    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(setSourceSpy).toHaveBeenCalledTimes(1);
    expect(captureSpy).toHaveBeenCalledWith(1250, 'image/png', 1.0);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(downloadSpy).toHaveBeenCalledWith(
      fakeBlob,
      expect.stringMatching(/^dithr-export-\d+\.png$/)
    );
    expect(mockViewportPipeline.render).not.toHaveBeenCalled();

    const completedJob = useStudioStore.getState().queueJobs[0];
    expect(completedJob?.resolution).toEqual({ width: 1920, height: 1080 });
    expect(completedJob?.isObjectUrl).toBe(true);
    expect(completedJob?.downloadUrl).toBe('blob:exported-png');
  });
});
