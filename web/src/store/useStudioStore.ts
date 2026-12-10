import { create } from 'zustand';
import type {
  ActiveEffectPass,
  AsciiSettings,
  AudioMapping,
  AudioSourceType,
  AudioState,
  AudioStatusType,
  BlendMode,
  Dimensions,
  EffectMode,
  EffectParams,
  MediaType,
  PostProcessingSettings,
  ProcessingSettings,
  StudioPreset,
  StudioTheme,
  ThemeMode,
  ToneSettings,
  ThreeDPrimitiveType,
  ThreeDState,
} from '../types/studio';
import type {
  WorkspaceLayer,
  WorkspaceProjectState_v1,
  WorkspaceTimelineState,
} from '../types/workspace';
import {
  createHistorySlice,
  type HistorySlice,
  MAX_HISTORY_DEPTH,
} from './historySlice';
export { MAX_HISTORY_DEPTH };
import {
  createLayersSlice,
  type LayersSlice,
  DEFAULT_LAYER_TRANSFORM,
} from './layersSlice';
export { DEFAULT_LAYER_TRANSFORM };
import { createTimelineSlice, type TimelineSlice } from './timelineSlice';
import { normalizeKeyframeTracks } from '../types/timeline';
import type { QualityTier, GpuCapabilities } from '../engine/capabilities';
import { getEffectDefinition } from '../engine/registry';
import {
  applyCrtProfile,
  type CrtVhsProfileName,
} from '../engine/registry/modulate/crtVhs';
import type { StudioPipeline } from '../engine/Pipeline';
import { clampSplitCoordinate, DEFAULT_SPLIT_POSITION } from '../engine/shaders/splitCompare';
import {
  DEFAULT_ASCII,
  DEFAULT_POST_PROCESSING,
  DEFAULT_PROCESSING,
  DEFAULT_TONE,
  STUDIO_THEME_ORDER,
} from './defaults';
import type { EnqueueExportJobConfig, ExportJob } from '../export/queue/types';
import { exportQueueManager } from '../export/queue/ExportQueueManager';
import { BUILTIN_STUDIO_PRESETS } from './studioPresets';
import {
  clearMediaRegistry,
  generateMediaId,
  getActiveMediaMap as collectActiveMediaMap,
  getDirtyMediaMap as collectDirtyMediaMap,
  getMediaObjectUrl,
  pruneUnreferencedMedia,
  registerMediaBlob,
} from './mediaRegistry';
import {
  createProject,
  deleteProject,
  duplicateProject,
  getLastActiveProjectId,
  getProject,
  listProjects,
  loadProjectMedia,
  renameProject,
  setLastActiveProjectId,
  type ProjectListItem,
} from '../services/projectStorage';
import { clearSession, SESSION_STORAGE_KEY } from '../services/sessionRecovery';
import { syncAutosaveBaseline } from '../services/autosaveCoordinator';
import {
  extractPresetCandidates,
  isPresetLike,
  sanitizeAndNormalizePreset,
  serializePresetsEnvelope,
} from '../services/presetSharing';

export {
  DEFAULT_TONE,
  DEFAULT_ASCII,
  DEFAULT_PROCESSING,
  DEFAULT_POST_PROCESSING,
  STUDIO_THEME_ORDER,
} from './defaults';

interface Pan {
  x: number;
  y: number;
}

interface MediaState {
  mediaType: MediaType | null;
  mediaUrl: string | null;
  mediaName: string | null;
  dimensions: Dimensions | null;
}

export interface StudioErrorBanner {
  title: string;
  detail: string;
  recovery: string;
}

export type MobileSheetTab =
  | 'closed'
  | 'media'
  | 'shaders'
  | 'presets'
  | 'adjust'
  | 'export'
  | 'more';

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

interface StudioState extends MediaState, HistorySlice, LayersSlice, TimelineSlice {
  // Timeline animation state (D-09, D-10, D-22)
  timeline: WorkspaceTimelineState;
  setTimeline: (timeline: Partial<WorkspaceTimelineState>) => void;

  // Viewport HUD (STUDIO-03)
  zoom: number;
  pan: Pan;
  setZoom: (zoom: number) => void;
  setPan: (pan: Pan) => void;
  resetHUD: () => void;

  // Before/After split comparison (D-13, D-14, WORK-05)
  isComparisonActive: boolean;
  splitPosition: number;
  isHoldingCompare: boolean;
  toggleComparison: () => void;
  setSplitPosition: (pos: number) => void;
  setHoldingCompare: (holding: boolean) => void;

  // Actionable error banner (replaces blocking alerts)
  errorBanner: StudioErrorBanner | null;
  setErrorBanner: (err: StudioErrorBanner | null) => void;
  clearErrorBanner: () => void;
  fallbackNoticeDismissed: boolean;
  dismissFallbackNotice: () => void;

  // Mobile bottom sheet state
  mobileSheetTab: MobileSheetTab;
  setMobileSheetTab: (tab: MobileSheetTab) => void;

  // Active effect selection (D-02)
  effect: EffectMode | null;
  setEffect: (effect: EffectMode | null) => void;

  // Active Effect Stack (D-01, D-02, D-03, D-04, D-20, FX-01)
  activeStack: ActiveEffectPass[];
  selectedPassId: string | null;
  setSelectedPassId: (id: string | null) => void;
  addEffect: (effectId: string, initialParams?: Record<string, any>) => void;
  removeEffect: (instanceId: string) => void;
  clearStack: () => void;
  reorderStack: (fromIndex: number, toIndex: number) => void;
  toggleEffect: (instanceId: string) => void;
  duplicateEffect: (instanceId: string) => void;
  setEffectIntensity: (instanceId: string, intensity: number) => void;
  setEffectBlendMode: (instanceId: string, mode: BlendMode) => void;
  updatePassParam: (instanceId: string, paramKey: string, value: any) => void;
  setSingleEffectFastPath: (effectId: string) => void;

  // Dynamic effect parameters
  effectParams: EffectParams;
  updateEffectParam: (keyOrInstanceId: string, valueOrParamKey: any, maybeValue?: any) => void;

  // Pre-tone adjustments (SHADER-03)
  tone: ToneSettings;
  updateTone: (patch: Partial<ToneSettings>) => void;
  resetTone: () => void;

  // Global Stage-0 processing (Grainrad "Processing")
  processing: ProcessingSettings;
  updateProcessing: (patch: Partial<ProcessingSettings>) => void;
  resetProcessing: () => void;

  // Global post-processing chain after the effect stack
  postProcessing: PostProcessingSettings;
  updatePostProcessing: (patch: DeepPartial<PostProcessingSettings>) => void;
  resetPostProcessing: () => void;

  // ASCII engine parameters (SHADER-01)
  ascii: AsciiSettings;
  updateAscii: (patch: Partial<AsciiSettings>) => void;

  // Studio presets (Grainrad built-in + custom JSON import/export)
  activePresetId: string | null;
  customPresets: StudioPreset[];
  applyBuiltInPreset: (id: string) => void;
  applyCustomPreset: (id: string) => void;
  saveCustomPreset: (name: string) => string;
  deleteCustomPreset: (id: string) => void;
  importCustomPresets: (json: string) => number;
  exportCustomPresets: () => string;
  exportSinglePreset: (id?: string) => string;
  applyRecipePreset: (preset: StudioPreset) => void;

  // Theme (STUDIO-03)
  theme: ThemeMode;
  toggleTheme: () => void;
  studioTheme: StudioTheme;
  setStudioTheme: (theme: StudioTheme) => void;
  cycleStudioTheme: () => void;

  // Sidebar collapse (D-03)
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  toggleLeftRail: () => void;
  toggleRightRail: () => void;
  setLeftCollapsed: (collapsed: boolean) => void;
  setRightCollapsed: (collapsed: boolean) => void;

  // Project Library (04-01, PERSIST-01, D-01/D-02)
  currentProjectId: string | null;
  currentProjectName: string;
  currentProjectRevision: number;
  projects: ProjectListItem[];
  projectSaveStatus: 'idle' | 'saving' | 'saved' | 'error';
  isProjectLibraryOpen: boolean;
  isHydratingProject: boolean;
  getDirtyMediaMap: () => Map<string, Blob>;
  restoreWorkspaceState: (
    snapshot: WorkspaceProjectState_v1,
    projectMeta?: {
      currentProjectId?: string | null;
      currentProjectName?: string;
      currentProjectRevision?: number;
      projectSaveStatus?: 'idle' | 'saving' | 'saved' | 'error';
      isHydratingProject?: boolean;
    }
  ) => void;
  setProjectLibraryOpen: (open: boolean) => void;
  refreshProjects: () => Promise<void>;
  createNewProject: (name?: string, options?: { blank?: boolean }) => Promise<void>;
  openProject: (id: string) => Promise<void>;
  renameProjectById: (id: string, name: string) => Promise<void>;
  duplicateProjectById: (id: string) => Promise<void>;
  deleteProjectById: (id: string) => Promise<void>;
  setProjectSaveStatus: (status: 'idle' | 'saving' | 'saved' | 'error') => void;
  markProjectSynced: (projectId: string, revision: number, updatedAt: number) => void;

  // Media ingestion (MEDIA-01, MEDIA-02, D-04)
  loadMediaFile: (file: File, expectedType?: 'image' | 'video') => Promise<void>;
  loadSampleImage: () => Promise<void>;
  startWebcam: () => Promise<void>;
  stopWebcam: () => void;
  clearMedia: () => void;
  openFileBrowser: (filter?: 'image' | 'video') => void;
  setMedia: (media: Partial<MediaState>) => void;
  setDimensions: (dimensions: Dimensions) => void;
  getActiveMediaMap: () => Map<string, Blob>;
  pruneLayerMedia: (layers?: WorkspaceLayer[]) => void;
  syncPipelineLayers: () => void;
  disposePipelineLayer: (id: string) => void;
  updatePipelineLayerTransform: (id: string, transform: WorkspaceLayer['transform']) => void;
  updatePipelineLayerOpacity: (id: string, opacity: number) => void;
  restoreSessionMedia: (
    layers: WorkspaceLayer[],
    mediaMap: Map<string, Blob>
  ) => Promise<{ restoredCount: number; missingMediaIds: string[] }>;

  // Video playback controls
  isPlaying: boolean;
  isMuted: boolean;
  playbackTime: number;
  duration: number;
  setIsPlaying: (playing: boolean) => void;
  setIsMuted: (muted: boolean) => void;
  setPlaybackTime: (time: number) => void;
  setDuration: (duration: number) => void;
  togglePlay: () => void;
  stopVideo: () => void;
  toggleMute: () => void;

  // GPU Capabilities & Quality Tiers (D-08, RELY-09, RELY-10)
  detectedTier: QualityTier;
  activeTier: QualityTier;
  tierOverride: QualityTier | null;
  gpuEngine: 'webgpu' | 'webgl2';
  maxTextureSize: number;
  renderStatus: 'active' | 'paused';
  setDetectedCapabilities: (caps: GpuCapabilities) => void;
  setTierOverride: (tier: QualityTier | null) => void;
  setRenderStatus: (status: 'active' | 'paused') => void;

  // Audio Reactivity Engine (D-10, D-11, D-12, D-13, D-14, FX-05)
  audioState: AudioState;
  setAudioEnabled: (enabled: boolean) => void;
  setAudioSource: (source: AudioSourceType) => void;
  setAudioStatus: (status: AudioStatusType) => void;
  setAudioSensitivity: (sensitivity: number) => void;
  setAudioEnvelopePreset: (preset: 'punchy' | 'standard' | 'smooth') => void;
  addAudioMapping: (mapping: Omit<AudioMapping, 'id'>) => void;
  removeAudioMapping: (id: string) => void;
  updateAudioMapping: (id: string, patch: Partial<AudioMapping>) => void;

  // 3D Scene & Camera State (D-15, D-16, D-17, FX-06)
  threeDState: ThreeDState;
  setThreeDPrimitive: (primitive: ThreeDPrimitiveType) => void;
  setCustomMesh: (mesh: any | null, name: string | null) => void;
  setThreeDAutoRotate: (autoRotate: boolean) => void;
  setThreeDAutoRotateSpeed: (speed: number) => void;
  resetThreeDCamera: () => void;

  // Export Queue Slice (D-17, D-18, D-19, WORK-07)
  queueJobs: ExportJob[];
  isQueueDrawerOpen: boolean;
  enqueueJob: (jobConfig: EnqueueExportJobConfig) => ExportJob;
  pauseJob: (id: string) => void;
  resumeJob: (id: string) => void;
  cancelJob: (id: string) => Promise<void>;
  removeJob: (id: string) => void;
  clearCompletedJobs: () => void;
  setQueueDrawerOpen: (open: boolean) => void;
}

export const DEFAULT_EFFECT_PARAMS: EffectParams = {
  ditherSteps: 4,
  ditherSpread: 0.5,
  halftoneFreq: 50,
  halftoneAngle: 45,
  halftoneRadius: 1.0,
  matrixSpeed: 1.0,
  matrixDensity: 40,
  sortThreshold: 0.5,
  sortSpan: 30,
  sortDirection: 0,
  genericA: 12,
  genericB: 0.2,
  vhsScanlineIntensity: 0.35,
  vhsAberration: 0.1,
  vhsNoiseIntensity: 0.1,
  vhsCurvature: 0.0,
};

export const DEFAULT_INITIAL_STACK: ActiveEffectPass[] = [];

export const DEFAULT_AUDIO_STATE: AudioState = {
  enabled: false,
  source: 'media',
  status: 'off',
  sensitivity: 1.0,
  envelopePreset: 'standard',
  mappings: [],
};

export const DEFAULT_THREED_STATE: ThreeDState = {
  primitive: 'torusKnot',
  customMesh: null,
  customMeshName: null,
  autoRotate: true,
  autoRotateSpeed: 1.0,
  cameraResetTrigger: 0,
};

const DEFAULT_PAN: Pan = { x: 0, y: 0 };
const DEFAULT_ZOOM = 1;

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;

function clampZoom(zoom: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
}

let activePipeline: StudioPipeline | null = null;

export function registerPipeline(pipeline: StudioPipeline | null): void {
  activePipeline = pipeline;
}

export function getActivePipeline(): StudioPipeline | null {
  return activePipeline;
}

function canonicalizeEffectId(effectId: string): string {
  return effectId === 'vhs' ? 'crtVhs' : effectId;
}

function toUiEffectMode(effectId: string): EffectMode {
  return (effectId === 'crtVhs' ? 'vhs' : effectId) as EffectMode;
}

function generateInstanceId(effectId: string): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${effectId}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${effectId}-${Math.random().toString(36).slice(2, 9)}`;
}

const THEME_STORAGE_KEY = 'dithr.studioTheme';
const PRESET_STORAGE_KEY = 'dithr.customPresets';

function readStoredTheme(): StudioTheme {
  if (typeof localStorage === 'undefined') return 'default';
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY) as StudioTheme | null;
    if (raw && (STUDIO_THEME_ORDER as readonly string[]).includes(raw)) return raw;
  } catch {
    // storage unavailable
  }
  return 'default';
}

function persistTheme(theme: StudioTheme): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore quota/security errors
  }
}

function readStoredPresets(): StudioPreset[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return [];
    return extractPresetCandidates(raw)
      .filter(isPresetLike)
      .map((value) => sanitizeAndNormalizePreset(value));
  } catch {
    return [];
  }
}

function persistPresets(presets: StudioPreset[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore quota/security errors
  }
}

function materializeStack(entries: StudioPreset['stack']): ActiveEffectPass[] {
  return entries.map((entry) => {
    const effectId = canonicalizeEffectId(entry.effectId);
    const def = getEffectDefinition(effectId);
    const parameters: Record<string, any> = {};
    if (def) {
      for (const [key, schema] of Object.entries(def.parameters)) {
        parameters[key] = schema.default;
      }
    }
    Object.assign(parameters, entry.parameters ?? {});
    return {
      instanceId: generateInstanceId(effectId),
      effectId,
      enabled: entry.enabled !== false,
      intensity: typeof entry.intensity === 'number' ? entry.intensity : 1,
      blendMode: entry.blendMode ?? 'normal',
      parameters,
    };
  });
}

function snapshotFromState(state: StudioState): Omit<StudioPreset, 'id' | 'name' | 'builtIn'> {
  return {
    stack: state.activeStack.map((pass) => ({
      effectId: pass.effectId,
      enabled: pass.enabled,
      intensity: pass.intensity,
      blendMode: pass.blendMode,
      parameters: structuredClone(pass.parameters),
    })),
    tone: { ...state.tone },
    ascii: { ...state.ascii },
    processing: { ...state.processing },
    postProcessing: structuredClone(state.postProcessing),
    studioTheme: state.studioTheme,
  };
}

let activeObjectUrl: string | null = null;
let activeStream: MediaStream | null = null;
let registeredVideo: HTMLVideoElement | null = null;
let activeFile: File | null = null;

export function getActiveFile(): File | null {
  return activeFile;
}

export function getRegisteredVideo(): HTMLVideoElement | null {
  if (registeredVideo && typeof document !== 'undefined' && document.contains(registeredVideo)) {
    return registeredVideo;
  }
  const el =
    typeof document !== 'undefined'
      ? (document.querySelector('video') as HTMLVideoElement | null)
      : null;
  if (el) {
    registeredVideo = el;
    return el;
  }
  return null;
}

export function getActiveStream(): MediaStream | null {
  return activeStream;
}

export function registerVideoElement(el: HTMLVideoElement | null): void {
  registeredVideo = el;
  if (el) {
    if (activeStream) {
      el.srcObject = activeStream;
      el.muted = true;
      el.play().catch(() => undefined);
    } else if (activeObjectUrl) {
      el.src = activeObjectUrl;
      el.play().catch(() => undefined);
    }
  }
}

let browseHandler: ((filter?: 'image' | 'video') => void) | null = null;

export function registerBrowseHandler(fn: ((filter?: 'image' | 'video') => void) | null): void {
  browseHandler = fn;
}

function stopStream(): void {
  if (!activeStream) return;
  for (const track of activeStream.getTracks()) track.stop();
  activeStream = null;
  if (registeredVideo) {
    registeredVideo.srcObject = null;
  }
}

function detachMediaPlayback(): void {
  stopStream();
  if (registeredVideo) {
    registeredVideo.pause();
    registeredVideo.removeAttribute('src');
    registeredVideo.srcObject = null;
  }
  activeObjectUrl = null;
  activeFile = null;
}

function assignMediaToLayers(
  layers: WorkspaceLayer[],
  activeLayerId: string | null,
  activeStack: ActiveEffectPass[],
  media: {
    mediaId: string | null;
    mediaType: MediaType;
    mediaName: string;
    url: string | null;
    dimensions: Dimensions;
  }
): { layers: WorkspaceLayer[]; activeLayerId: string } {
  const mediaSource = {
    type: media.mediaType,
    url: media.url,
    mediaId: media.mediaId,
    naturalWidth: media.dimensions.width,
    naturalHeight: media.dimensions.height,
  };

  if (layers.length === 0) {
    const baseLayer: WorkspaceLayer = {
      id: 'layer-base',
      name: media.mediaName || 'Layer 1',
      mediaId: media.mediaId,
      mediaType: media.mediaType,
      mediaName: media.mediaName,
      mediaSource,
      transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
      opacity: 1,
      blendMode: 'normal',
      visible: true,
      locked: false,
      stack: structuredClone(activeStack || []),
    };
    return { layers: [baseLayer], activeLayerId: baseLayer.id };
  }

  const targetId = activeLayerId && layers.some((l) => l.id === activeLayerId)
    ? activeLayerId
    : layers[0].id;

  const nextLayers = layers.map((l) =>
    l.id === targetId
      ? {
          ...l,
          mediaId: media.mediaId,
          mediaType: media.mediaType,
          mediaName: media.mediaName,
          mediaSource,
        }
      : l
  );
  return { layers: nextLayers, activeLayerId: targetId };
}

function readImageDimensions(url: string): Promise<Dimensions> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = url;
  });
}

export const useStudioStore = create<StudioState>()((set, get) => ({
  // History Slice & Project Serialization (D-01, D-02, D-22)
  ...createHistorySlice(set, get),

  // Multi-layer composition state (D-05, D-06, WORK-03)
  ...createLayersSlice(set, get),

  // Keyframe timeline transport & tracks (D-09, D-10, WORK-04)
  ...createTimelineSlice(set, get),

  syncPipelineLayers: () => {
    const s = get();
    activePipeline?.syncLayers(s.layers, s.activeTier);
    const activeLayer = s.layers.find((l: WorkspaceLayer) => l.id === s.activeLayerId);
    if (activeLayer) {
      activePipeline?.syncStack(activeLayer.stack, s.activeTier);
    }
  },

  disposePipelineLayer: (id: string) => {
    activePipeline?.disposeLayer(id);
  },

  updatePipelineLayerTransform: (id, transform) => {
    activePipeline?.getLayerCompositor().updateLayerTransform(id, transform);
  },

  updatePipelineLayerOpacity: (id, opacity) => {
    activePipeline?.getLayerCompositor().updateLayerOpacity(id, opacity);
  },

  getActiveMediaMap: () => {
    return collectActiveMediaMap(get().layers);
  },

  pruneLayerMedia: (layers) => {
    const s = get();
    const targetLayers = layers ?? s.layers;
    const preserve = new Set<string>();
    for (const snap of s.undoStack) {
      for (const l of snap.layers) {
        if (l.mediaId) preserve.add(l.mediaId);
      }
    }
    for (const snap of s.redoStack) {
      for (const l of snap.layers) {
        if (l.mediaId) preserve.add(l.mediaId);
      }
    }
    pruneUnreferencedMedia(targetLayers, preserve);
  },

  restoreSessionMedia: async (layers, mediaMap) => {
    let restoredCount = 0;
    const missingMediaIds: string[] = [];
    const resolvedUrls = new Map<string, string>();
    const resolvedDims = new Map<string, Dimensions>();

    for (const [mediaId, blob] of mediaMap.entries()) {
      if (!(blob instanceof Blob)) continue;
      const url = registerMediaBlob(mediaId, blob);
      if (url) {
        resolvedUrls.set(mediaId, url);
        if (blob.type.startsWith('image/')) {
          try {
            const dims = await readImageDimensions(url);
            resolvedDims.set(mediaId, dims);
          } catch {
            // Non-fatal: fallback to stored naturalWidth/naturalHeight
          }
        }
      }
    }

    const hydratedLayers = layers.map((layer) => {
      if (!layer.mediaId) return layer;
      const url = resolvedUrls.get(layer.mediaId) ?? getMediaObjectUrl(layer.mediaId);
      if (!url) {
        if (!missingMediaIds.includes(layer.mediaId)) {
          missingMediaIds.push(layer.mediaId);
        }
        return {
          ...layer,
          mediaSource: layer.mediaSource
            ? { ...layer.mediaSource, url: null }
            : undefined,
        };
      }
      restoredCount++;
      const dims = resolvedDims.get(layer.mediaId);
      return {
        ...layer,
        mediaSource: {
          type: layer.mediaType,
          url,
          mediaId: layer.mediaId,
          naturalWidth: dims?.width ?? layer.mediaSource?.naturalWidth,
          naturalHeight: dims?.height ?? layer.mediaSource?.naturalHeight,
        },
      };
    });

    const s = get();
    const activeLayer =
      hydratedLayers.find((l) => l.id === s.activeLayerId) ??
      hydratedLayers.find((l) => Boolean(l.mediaType && l.mediaSource?.url)) ??
      hydratedLayers[0];

    const mediaPatch: Partial<MediaState> = {};
    if (activeLayer?.mediaType && activeLayer.mediaSource?.url) {
      mediaPatch.mediaType = activeLayer.mediaType;
      mediaPatch.mediaUrl = activeLayer.mediaSource.url;
      mediaPatch.mediaName = activeLayer.mediaName;
      if (activeLayer.mediaSource.naturalWidth && activeLayer.mediaSource.naturalHeight) {
        mediaPatch.dimensions = {
          width: activeLayer.mediaSource.naturalWidth,
          height: activeLayer.mediaSource.naturalHeight,
        };
      }
    }

    set({
      layers: hydratedLayers,
      ...mediaPatch,
    });
    get().syncPipelineLayers?.();

    return { restoredCount, missingMediaIds };
  },

  // Timeline animation state (D-09, D-10, D-22)
  timeline: {
    currentTimeMs: 0,
    durationMs: 5000,
    fps: 60,
    isLooping: true,
    tracks: [],
  },
  setTimeline: (patch) => set((s) => ({ timeline: { ...s.timeline, ...patch } })),

  getCurrentWorkspaceState: () => {
    const s = get();
    const defaultLayer: WorkspaceLayer = {
      id: 'layer-base',
      name: s.mediaName || 'Base Layer',
      mediaId: null,
      mediaType: s.mediaType,
      mediaName: s.mediaName,
      transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
      opacity: 1,
      blendMode: 'normal',
      visible: true,
      locked: false,
      stack: s.activeStack || [],
    };

    const layers: WorkspaceLayer[] =
      s.layers && s.layers.length > 0
        ? s.layers.map((l, i) => (i === 0 && (!l.stack || l.stack.length === 0) ? { ...l, stack: s.activeStack } : l))
        : [defaultLayer];

    return {
      version: 1,
      timestamp: Date.now(),
      name: s.currentProjectName,
      projectId: s.currentProjectId,
      projectRevision: s.currentProjectRevision,
      layers,
      activeLayerId: s.activeLayerId || layers[0]?.id || null,
      tone: s.tone,
      processing: s.processing,
      postProcessing: s.postProcessing,
      ascii: s.ascii,
      timeline: s.timeline || {
        currentTimeMs: (s.playbackTime || 0) * 1000,
        durationMs: (s.duration || 5) * 1000,
        fps: 60,
        isLooping: true,
        tracks: [],
      },
      viewSettings: {
        zoom: s.zoom,
        pan: s.pan,
        splitCompareActive: s.isComparisonActive,
        splitPosition: s.splitPosition,
        theme: s.studioTheme,
        themeMode: s.theme,
      },
    };
  },

  restoreWorkspaceState: (snapshot: WorkspaceProjectState_v1, projectMeta) => {
    const hydratedLayers = snapshot.layers.map((layer) => {
      if (!layer.mediaId) return layer;
      const liveUrl = getMediaObjectUrl(layer.mediaId);
      if (!liveUrl) return layer;
      return {
        ...layer,
        mediaSource: {
          type: layer.mediaType,
          url: liveUrl,
          mediaId: layer.mediaId,
          naturalWidth: layer.mediaSource?.naturalWidth,
          naturalHeight: layer.mediaSource?.naturalHeight,
        },
      };
    });

    const activeLayer = hydratedLayers.find((l) => l.id === snapshot.activeLayerId) || hydratedLayers[0];
    const stack = activeLayer ? activeLayer.stack : (hydratedLayers[0]?.stack ?? []);

    activePipeline?.syncLayers(hydratedLayers, get().activeTier);
    activePipeline?.syncStack(stack, get().activeTier);
    activePipeline?.updateTone(snapshot.tone);
    activePipeline?.updateProcessing(snapshot.processing);
    activePipeline?.updatePostProcessing(snapshot.postProcessing);
    activePipeline?.updateAscii(snapshot.ascii);

    // Coerce persisted tracks into the full timeline shape (D-22 backward compatibility).
    const restoredTracks = normalizeKeyframeTracks(snapshot.timeline?.tracks);

    const restoredSplitActive = Boolean(snapshot.viewSettings.splitCompareActive);
    const restoredSplitPos = clampSplitCoordinate(snapshot.viewSettings.splitPosition ?? DEFAULT_SPLIT_POSITION);
    activePipeline?.setSplitComparison(restoredSplitActive, restoredSplitPos, false);

    const mediaLayer =
      (activeLayer?.mediaType ? activeLayer : null) ??
      hydratedLayers.find((l) => Boolean(l.mediaType));

    if (!mediaLayer?.mediaType) {
      activePipeline?.clearSource();
    }
    const mediaPatch: Partial<MediaState> = mediaLayer?.mediaType
      ? {
          mediaType: mediaLayer.mediaType,
          mediaUrl: mediaLayer.mediaSource?.url ?? null,
          mediaName: mediaLayer.mediaName,
          dimensions:
            mediaLayer.mediaSource?.naturalWidth && mediaLayer.mediaSource?.naturalHeight
              ? {
                  width: mediaLayer.mediaSource.naturalWidth,
                  height: mediaLayer.mediaSource.naturalHeight,
                }
              : get().dimensions,
        }
      : { mediaType: null, mediaUrl: null, mediaName: null, dimensions: null };

    set({
      layers: hydratedLayers,
      activeLayerId: snapshot.activeLayerId,
      activeStack: stack,
      selectedPassId: stack[0]?.instanceId ?? null,
      effect: stack[0] ? toUiEffectMode(stack[0].effectId) : null,
      tone: snapshot.tone,
      processing: snapshot.processing,
      postProcessing: snapshot.postProcessing,
      ascii: snapshot.ascii,
      tracks: restoredTracks,
      selectedKeyframeId: null,
      timelineIsPlaying: false,
      timeline: { ...snapshot.timeline, tracks: restoredTracks },
      zoom: snapshot.viewSettings.zoom,
      pan: snapshot.viewSettings.pan,
      isComparisonActive: restoredSplitActive,
      splitPosition: restoredSplitPos,
      isHoldingCompare: false,
      studioTheme: snapshot.viewSettings.theme,
      theme: snapshot.viewSettings.themeMode,
      ...mediaPatch,
      ...(projectMeta ?? {}),
    });
  },

  // Project Library state (04-01)
  currentProjectId: null,
  currentProjectName: 'Untitled Project',
  currentProjectRevision: 0,
  projects: [],
  projectSaveStatus: 'idle',
  isProjectLibraryOpen: false,
  isHydratingProject: false,
  getDirtyMediaMap: () => collectDirtyMediaMap(get().layers),
  setProjectLibraryOpen: (open) => set({ isProjectLibraryOpen: open }),
  setProjectSaveStatus: (projectSaveStatus) => set({ projectSaveStatus }),
  markProjectSynced: (projectId, revision, updatedAt) => {
    const s = get();
    const exists = s.projects.some((p) => p.id === projectId);
    const liveMediaIds = s.layers.flatMap((l) => (l.mediaId ? [l.mediaId] : []));
    const projects = exists
      ? s.projects.map((p) =>
          p.id === projectId
            ? p.id === s.currentProjectId
              ? { ...p, revision, updatedAt, name: s.currentProjectName, layerCount: s.layers.length, mediaIds: liveMediaIds }
              : { ...p, revision, updatedAt }
            : p
        )
      : [
          {
            id: projectId,
            name: s.currentProjectName,
            createdAt: updatedAt,
            updatedAt,
            revision,
            layerCount: s.layers.length,
            mediaIds: s.layers.flatMap((l) => (l.mediaId ? [l.mediaId] : [])),
          },
          ...s.projects,
        ];
    if (getLastActiveProjectId() !== projectId) {
      setLastActiveProjectId(projectId);
    }
    set({ projects, currentProjectId: projectId, currentProjectRevision: revision, projectSaveStatus: 'saved' });
  },
  refreshProjects: async () => {
    try {
      set({ projects: await listProjects() });
    } catch {
      set({ projectSaveStatus: 'error' });
    }
  },
  createNewProject: async (name, options) => {
    const resolvedName = name?.trim() ? name.trim() : 'Untitled Project';
    if (options?.blank !== true && get().currentProjectId === null) {
      const snapshot = get().getCurrentWorkspaceState();
      const mediaMap = get().getActiveMediaMap();
      const result = await createProject(resolvedName, snapshot, mediaMap);
      if (!result.ok || !result.record) {
        set({ projectSaveStatus: 'error' });
        return;
      }
      setLastActiveProjectId(result.record.id);
      set({
        currentProjectId: result.record.id,
        currentProjectName: result.record.name,
        currentProjectRevision: result.record.revision,
        projectSaveStatus: 'saved',
      });
      await get().refreshProjects();
      return;
    }
    detachMediaPlayback();
    activePipeline?.clearSource();
    clearMediaRegistry();
    get().clearHistory();
    const base = get().getCurrentWorkspaceState();
    const blankState: WorkspaceProjectState_v1 = {
      ...base,
      name: resolvedName,
      projectId: null,
      projectRevision: 0,
      layers: [],
      activeLayerId: null,
      timestamp: Date.now(),
    };
    const result = await createProject(resolvedName, blankState, new Map());
    if (!result.ok || !result.record) {
      set({ projectSaveStatus: 'error' });
      return;
    }
    get().restoreWorkspaceState(result.record.state, {
      currentProjectId: result.record.id,
      currentProjectName: result.record.name,
      currentProjectRevision: result.record.revision,
      projectSaveStatus: 'saved',
    });
    setLastActiveProjectId(result.record.id);
    await get().refreshProjects();
  },
  openProject: async (id) => {
    const record = await getProject(id);
    if (!record) return;
    detachMediaPlayback();
    activePipeline?.clearSource();
    clearMediaRegistry();
    get().clearHistory();
    setLastActiveProjectId(record.id);
    // Atomic: identity applied in the same set() as restoreWorkspaceState.
    get().restoreWorkspaceState(record.state, {
      currentProjectId: record.id,
      currentProjectName: record.name,
      currentProjectRevision: record.revision,
      projectSaveStatus: 'saved',
      isHydratingProject: true,
    });
    let missing: string[] = [];
    try {
      const { mediaMap, missingMediaIds } = await loadProjectMedia(record);
      const restored = await get().restoreSessionMedia(record.state.layers, mediaMap);
      missing = missingMediaIds.length > 0 ? missingMediaIds : restored.missingMediaIds;
    } finally {
      set({ isHydratingProject: false });
      syncAutosaveBaseline();
    }
    if (missing.length > 0) {
      get().setErrorBanner({
        title: 'Project media could not be restored',
        detail: 'Project media could not be restored',
        recovery: 'Some media blobs are missing from local storage; layers and effects were kept.',
      });
    }
    await get().refreshProjects();
  },
  renameProjectById: async (id, name) => {
    const renamedRecord = await renameProject(id, name);
    if (renamedRecord && id === get().currentProjectId) {
      set({
        currentProjectName: renamedRecord.name,
        currentProjectRevision: renamedRecord.revision,
        projectSaveStatus: 'saved',
      });
    }
    await get().refreshProjects();
  },
  duplicateProjectById: async (id) => {
    await duplicateProject(id);
    await get().refreshProjects();
  },
  deleteProjectById: async (id) => {
    const wasActive = id === get().currentProjectId;
    await deleteProject(id);
    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.projectId === id) await clearSession();
        }
      }
    } catch { /* corrupt snapshot: nothing to clean */ }
    if (wasActive) {
      setLastActiveProjectId(null);
      set({
        currentProjectId: null,
        currentProjectName: 'Untitled Project',
        currentProjectRevision: 0,
        projectSaveStatus: 'idle',
      });
    }
    await get().refreshProjects();
  },

  mediaType: null,
  mediaUrl: null,
  mediaName: null,
  dimensions: null,

  zoom: DEFAULT_ZOOM,
  pan: DEFAULT_PAN,
  setZoom: (zoom) => set({ zoom: clampZoom(zoom) }),
  setPan: (pan) => set({ pan }),
  resetHUD: () => set({ zoom: DEFAULT_ZOOM, pan: DEFAULT_PAN }),

  isComparisonActive: false,
  splitPosition: DEFAULT_SPLIT_POSITION,
  isHoldingCompare: false,
  toggleComparison: () => {
    const next = !get().isComparisonActive;
    activePipeline?.setSplitComparison(next, get().splitPosition, get().isHoldingCompare);
    set({ isComparisonActive: next });
  },
  setSplitPosition: (pos) => {
    const clamped = clampSplitCoordinate(pos);
    activePipeline?.setSplitComparison(get().isComparisonActive, clamped, get().isHoldingCompare);
    set({ splitPosition: clamped });
  },
  setHoldingCompare: (holding) => {
    const nextHolding = Boolean(holding);
    activePipeline?.setSplitComparison(get().isComparisonActive, get().splitPosition, nextHolding);
    set({ isHoldingCompare: nextHolding });
  },

  errorBanner: null,
  setErrorBanner: (errorBanner) => set({ errorBanner }),
  clearErrorBanner: () => set({ errorBanner: null }),
  fallbackNoticeDismissed: false,
  dismissFallbackNotice: () => set({ fallbackNoticeDismissed: true }),

  mobileSheetTab: 'closed',
  setMobileSheetTab: (mobileSheetTab) => set({ mobileSheetTab }),

  effect: null,
  setEffect: (effect) => {
    if (effect === null) {
      get().clearStack();
    } else {
      get().setSingleEffectFastPath(effect);
    }
  },

  activeStack: DEFAULT_INITIAL_STACK,
  selectedPassId: null,

  setSelectedPassId: (selectedPassId) => set({ selectedPassId }),

  addEffect: (effectId, initialParams) => {
    get().commitDiscreteAction();
    const canonicalId = canonicalizeEffectId(effectId);
    const def = getEffectDefinition(canonicalId);
    const params: Record<string, any> = {};
    if (def) {
      for (const [k, s] of Object.entries(def.parameters)) {
        params[k] = s.default;
      }
    }
    if (initialParams) {
      Object.assign(params, initialParams);
    }
    const newPass: ActiveEffectPass = {
      instanceId: generateInstanceId(canonicalId),
      effectId: canonicalId,
      enabled: true,
      intensity: 1.0,
      blendMode: 'normal',
      parameters: params,
    };
    const next = [...get().activeStack, newPass];
    activePipeline?.syncStack(next, get().activeTier);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    activePipeline?.syncLayers(nextLayers, get().activeTier);
    set({
      layers: nextLayers,
      activeStack: next,
      selectedPassId: newPass.instanceId,
      effect: get().effect ?? toUiEffectMode(canonicalId),
    });
  },

  removeEffect: (instanceId) => {
    const state = get();
    const index = state.activeStack.findIndex((p) => p.instanceId === instanceId);
    if (index === -1) return;
    get().commitDiscreteAction();
    const next = state.activeStack.filter((p) => p.instanceId !== instanceId);
    let nextSelectedId = state.selectedPassId;
    if (state.selectedPassId === instanceId) {
      if (next.length === 0) {
        nextSelectedId = null;
      } else {
        const fallbackIdx = Math.max(0, index - 1);
        nextSelectedId = next[fallbackIdx]?.instanceId ?? null;
      }
    }
    const nextMappings = state.audioState.mappings.filter(
      (m) => m.passInstanceId !== instanceId
    );
    activePipeline?.syncStack(next, state.activeTier);
    const activeId = state.activeLayerId;
    const nextLayers = state.layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    activePipeline?.syncLayers(nextLayers, state.activeTier);
    set({
      layers: nextLayers,
      activeStack: next,
      selectedPassId: nextSelectedId,
      effect: next.length === 0 ? null : state.effect,
      audioState: {
        ...state.audioState,
        mappings: nextMappings,
      },
    });
  },

  clearStack: () => {
    if (get().activeStack.length === 0) return;
    get().commitDiscreteAction();
    activePipeline?.syncStack([], get().activeTier);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: [] } : l
    );
    activePipeline?.syncLayers(nextLayers, get().activeTier);
    set({
      layers: nextLayers,
      activeStack: [],
      selectedPassId: null,
      effect: null,
    });
  },

  reorderStack: (fromIndex, toIndex) => {
    const state = get();
    if (
      fromIndex < 0 ||
      fromIndex >= state.activeStack.length ||
      toIndex < 0 ||
      toIndex >= state.activeStack.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const item = state.activeStack[fromIndex];
    if (!item) return;
    get().commitDiscreteAction();
    const next = state.activeStack.toSpliced(fromIndex, 1).toSpliced(toIndex, 0, item);
    activePipeline?.syncStack(next, state.activeTier);
    const activeId = state.activeLayerId;
    const nextLayers = state.layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    activePipeline?.syncLayers(nextLayers, state.activeTier);
    set({ layers: nextLayers, activeStack: next });
  },

  toggleEffect: (instanceId) => {
    const state = get();
    get().commitDiscreteAction();
    const next = state.activeStack.map((p) =>
      p.instanceId === instanceId ? { ...p, enabled: !p.enabled } : p
    );
    activePipeline?.syncStack(next, state.activeTier);
    const activeId = state.activeLayerId;
    const nextLayers = state.layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    activePipeline?.syncLayers(nextLayers, state.activeTier);
    set({ layers: nextLayers, activeStack: next });
  },

  duplicateEffect: (instanceId) => {
    const state = get();
    const index = state.activeStack.findIndex((p) => p.instanceId === instanceId);
    if (index === -1) return;
    get().commitDiscreteAction();
    const original = state.activeStack[index];
    const clone: ActiveEffectPass = structuredClone(original);
    clone.instanceId = generateInstanceId(original.effectId);
    const next = state.activeStack.toSpliced(index + 1, 0, clone);
    activePipeline?.syncStack(next, state.activeTier);
    const activeId = state.activeLayerId;
    const nextLayers = state.layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    activePipeline?.syncLayers(nextLayers, state.activeTier);
    set({
      layers: nextLayers,
      activeStack: next,
      selectedPassId: clone.instanceId,
    });
  },

  setEffectIntensity: (instanceId, intensity) => {
    get().startContinuousAction();
    const clamped = Math.max(0, Math.min(1, intensity));
    const next = get().activeStack.map((p) =>
      p.instanceId === instanceId ? { ...p, intensity: clamped } : p
    );
    activePipeline?.updateUniform(instanceId, 'intensity', clamped);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    set({ layers: nextLayers, activeStack: next });
  },

  setEffectBlendMode: (instanceId, mode) => {
    const state = get();
    get().commitDiscreteAction();
    const next = state.activeStack.map((p) =>
      p.instanceId === instanceId ? { ...p, blendMode: mode } : p
    );
    activePipeline?.syncStack(next, state.activeTier);
    const activeId = state.activeLayerId;
    const nextLayers = state.layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    activePipeline?.syncLayers(nextLayers, state.activeTier);
    set({ layers: nextLayers, activeStack: next });
  },

  updatePassParam: (instanceId, paramKey, value) => {
    get().startContinuousAction();
    let bundledUpdates: Record<string, any> | null = null;
    const next = get().activeStack.map((p) => {
      if (p.instanceId !== instanceId) return p;
      if (p.effectId === 'crtVhs' && paramKey === 'profile') {
        bundledUpdates = applyCrtProfile(value as CrtVhsProfileName);
        return {
          ...p,
          parameters: {
            ...p.parameters,
            ...bundledUpdates,
            [paramKey]: value,
          },
        };
      }
      return {
        ...p,
        parameters: {
          ...p.parameters,
          [paramKey]: value,
        },
      };
    });

    if (bundledUpdates) {
      for (const [k, v] of Object.entries(bundledUpdates)) {
        activePipeline?.updateUniform(instanceId, k, v);
      }
    }
    activePipeline?.updateUniform(instanceId, paramKey, value);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: next } : l
    );
    set({ layers: nextLayers, activeStack: next });
  },

  setSingleEffectFastPath: (effectId) => {
    get().commitDiscreteAction();
    const canonicalId = canonicalizeEffectId(effectId);
    const def = getEffectDefinition(canonicalId);
    const params: Record<string, any> = {};
    if (def) {
      for (const [k, s] of Object.entries(def.parameters)) {
        params[k] = s.default;
      }
    }
    const instanceId = generateInstanceId(canonicalId);
    const pass: ActiveEffectPass = {
      instanceId,
      effectId: canonicalId,
      enabled: true,
      intensity: 1.0,
      blendMode: 'normal',
      parameters: params,
    };
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack: [pass] } : l
    );
    activePipeline?.syncLayers(nextLayers, get().activeTier);
    activePipeline?.syncStack([pass], get().activeTier);
    set({
      layers: nextLayers,
      activeStack: [pass],
      selectedPassId: instanceId,
      effect: toUiEffectMode(canonicalId),
    });
  },

  effectParams: DEFAULT_EFFECT_PARAMS,
  updateEffectParam: (keyOrInstanceId: any, valueOrParamKey: any, maybeValue?: any) => {
    get().startContinuousAction();
    if (maybeValue !== undefined) {
      get().updatePassParam(keyOrInstanceId, valueOrParamKey, maybeValue);
    } else {
      set((s) => ({ effectParams: { ...s.effectParams, [keyOrInstanceId]: valueOrParamKey } }));
      const selected = get().selectedPassId;
      if (selected) {
        activePipeline?.updateUniform(selected, keyOrInstanceId, valueOrParamKey);
      }
    }
  },

  tone: DEFAULT_TONE,
  updateTone: (patch) => {
    get().startContinuousAction();
    const nextTone = { ...get().tone, ...patch };
    activePipeline?.updateTone(nextTone);
    set({ tone: nextTone });
  },
  resetTone: () => {
    get().commitDiscreteAction();
    activePipeline?.updateTone(DEFAULT_TONE);
    set({ tone: DEFAULT_TONE });
  },

  processing: DEFAULT_PROCESSING,
  updateProcessing: (patch) => {
    get().startContinuousAction();
    const next = { ...get().processing, ...patch };
    activePipeline?.updateProcessing(next);
    set({ processing: next });
  },
  resetProcessing: () => {
    get().commitDiscreteAction();
    activePipeline?.updateProcessing(DEFAULT_PROCESSING);
    set({ processing: DEFAULT_PROCESSING });
  },

  postProcessing: DEFAULT_POST_PROCESSING,
  updatePostProcessing: (patch) => {
    get().startContinuousAction();
    const current = get().postProcessing;
    const next: PostProcessingSettings = {
      bloom: { ...current.bloom, ...(patch.bloom ?? {}) },
      grain: { ...current.grain, ...(patch.grain ?? {}) },
      chromatic: { ...current.chromatic, ...(patch.chromatic ?? {}) },
      scanlines: { ...current.scanlines, ...(patch.scanlines ?? {}) },
      vignette: { ...current.vignette, ...(patch.vignette ?? {}) },
      crtCurve: { ...current.crtCurve, ...(patch.crtCurve ?? {}) },
      phosphor: { ...current.phosphor, ...(patch.phosphor ?? {}) },
    };
    activePipeline?.updatePostProcessing(next);
    set({ postProcessing: next });
  },
  resetPostProcessing: () => {
    get().commitDiscreteAction();
    activePipeline?.updatePostProcessing(DEFAULT_POST_PROCESSING);
    set({ postProcessing: structuredClone(DEFAULT_POST_PROCESSING) });
  },

  ascii: DEFAULT_ASCII,
  updateAscii: (patch) => {
    get().startContinuousAction();
    const nextAscii = { ...get().ascii, ...patch };
    activePipeline?.updateAscii(nextAscii);
    set({ ascii: nextAscii });
  },

  activePresetId: null,
  customPresets: readStoredPresets(),

  applyBuiltInPreset: (id) => {
    const preset = BUILTIN_STUDIO_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    get().commitDiscreteAction();
    const stack = materializeStack(preset.stack);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack } : l
    );
    activePipeline?.syncLayers(nextLayers, get().activeTier);
    activePipeline?.syncStack(stack, get().activeTier);
    activePipeline?.updateTone(preset.tone);
    activePipeline?.updateProcessing(preset.processing);
    activePipeline?.updatePostProcessing(preset.postProcessing);
    activePipeline?.updateAscii(preset.ascii);
    set({
      layers: nextLayers,
      activeStack: stack,
      selectedPassId: stack[0]?.instanceId ?? null,
      effect: stack[0] ? toUiEffectMode(stack[0].effectId) : null,
      tone: { ...preset.tone },
      ascii: { ...preset.ascii },
      processing: { ...preset.processing },
      postProcessing: structuredClone(preset.postProcessing),
      activePresetId: preset.id,
    });
    if (preset.studioTheme) get().setStudioTheme(preset.studioTheme);
  },

  applyCustomPreset: (id) => {
    const preset = get().customPresets.find((item) => item.id === id);
    if (!preset) return;
    get().commitDiscreteAction();
    const stack = materializeStack(preset.stack);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack } : l
    );
    activePipeline?.syncLayers(nextLayers, get().activeTier);
    activePipeline?.syncStack(stack, get().activeTier);
    activePipeline?.updateTone(preset.tone);
    activePipeline?.updateProcessing(preset.processing);
    activePipeline?.updatePostProcessing(preset.postProcessing);
    activePipeline?.updateAscii(preset.ascii);
    set({
      layers: nextLayers,
      activeStack: stack,
      selectedPassId: stack[0]?.instanceId ?? null,
      effect: stack[0] ? toUiEffectMode(stack[0].effectId) : null,
      tone: { ...preset.tone },
      ascii: { ...preset.ascii },
      processing: { ...preset.processing },
      postProcessing: structuredClone(preset.postProcessing),
      activePresetId: preset.id,
    });
    if (preset.studioTheme) get().setStudioTheme(preset.studioTheme);
  },

  saveCustomPreset: (name) => {
    const id = `custom-${generateInstanceId('preset')}`;
    const preset: StudioPreset = {
      id,
      name: name.trim() || 'Untitled preset',
      builtIn: false,
      ...snapshotFromState(get()),
    };
    const next = [...get().customPresets, preset];
    persistPresets(next);
    set({ customPresets: next, activePresetId: id });
    return id;
  },

  deleteCustomPreset: (id) => {
    const next = get().customPresets.filter((preset) => preset.id !== id);
    persistPresets(next);
    set((state) => ({
      customPresets: next,
      activePresetId: state.activePresetId === id ? null : state.activePresetId,
    }));
  },

  importCustomPresets: (json) => {
    const imported = extractPresetCandidates(json)
      .filter(isPresetLike)
      .map((value) => sanitizeAndNormalizePreset(value));
    if (imported.length === 0) return 0;

    const merged = [...get().customPresets];
    for (const preset of imported) {
      const existingIndex = merged.findIndex((item) => item.id === preset.id);
      if (existingIndex >= 0) merged[existingIndex] = preset;
      else merged.push(preset);
    }
    persistPresets(merged);
    set({ customPresets: merged });
    return imported.length;
  },

  exportCustomPresets: () => serializePresetsEnvelope(get().customPresets),

  exportSinglePreset: (id) => {
    if (id) {
      const found = [...get().customPresets, ...BUILTIN_STUDIO_PRESETS].find((p) => p.id === id);
      if (found) return serializePresetsEnvelope([found]);
    }
    const s = get();
    const preset: StudioPreset = {
      id: s.activePresetId ?? 'recipe-current',
      name: 'Current Look',
      ...snapshotFromState(s),
    };
    return serializePresetsEnvelope([preset]);
  },

  applyRecipePreset: (preset) => {
    const clean = sanitizeAndNormalizePreset(preset);
    get().commitDiscreteAction();
    const stack = materializeStack(clean.stack);
    const activeId = get().activeLayerId;
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === activeId ? { ...l, stack } : l
    );
    activePipeline?.syncLayers(nextLayers, get().activeTier);
    activePipeline?.syncStack(stack, get().activeTier);
    activePipeline?.updateTone(clean.tone);
    activePipeline?.updateProcessing(clean.processing);
    activePipeline?.updatePostProcessing(clean.postProcessing);
    activePipeline?.updateAscii(clean.ascii);
    // Visual-only application (D-13): mediaId/mediaSource/mediaUrl, layer
    // transforms/order, and timeline tracks are never touched.
    set({
      layers: nextLayers,
      activeStack: stack,
      selectedPassId: stack[0]?.instanceId ?? null,
      effect: stack[0] ? toUiEffectMode(stack[0].effectId) : null,
      tone: { ...clean.tone },
      ascii: { ...clean.ascii },
      processing: { ...clean.processing },
      postProcessing: structuredClone(clean.postProcessing),
      activePresetId: clean.id,
    });
    if (clean.studioTheme) get().setStudioTheme(clean.studioTheme);
  },

  theme: readStoredTheme() === 'light' ? 'light' : 'dark',
  studioTheme: readStoredTheme(),
  toggleTheme: () => {
    get().setStudioTheme(get().theme === 'dark' ? 'light' : 'default');
  },
  setStudioTheme: (studioTheme) => {
    persistTheme(studioTheme);
    set({ studioTheme, theme: studioTheme === 'light' ? 'light' : 'dark' });
  },
  cycleStudioTheme: () => {
    const currentIndex = STUDIO_THEME_ORDER.indexOf(get().studioTheme);
    const next = STUDIO_THEME_ORDER[(currentIndex + 1) % STUDIO_THEME_ORDER.length];
    get().setStudioTheme(next);
  },

  leftCollapsed: typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  rightCollapsed: typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  toggleLeftRail: () => set((s) => ({ leftCollapsed: !s.leftCollapsed })),
  toggleRightRail: () => set((s) => ({ rightCollapsed: !s.rightCollapsed })),
  setLeftCollapsed: (collapsed) => set({ leftCollapsed: collapsed }),
  setRightCollapsed: (collapsed) => set({ rightCollapsed: collapsed }),

  detectedTier: 'high',
  activeTier: 'high',
  tierOverride: null,
  gpuEngine: 'webgpu',
  maxTextureSize: 8192,
  renderStatus: 'active',

  setDetectedCapabilities: (caps: GpuCapabilities) => {
    set((state) => ({
      detectedTier: caps.tier,
      activeTier: state.tierOverride ?? caps.tier,
      gpuEngine: caps.engine,
      maxTextureSize: caps.maxTextureSize,
    }));
  },

  setTierOverride: (tier: QualityTier | null) => {
    set((state) => ({
      tierOverride: tier,
      activeTier: tier ?? state.detectedTier,
    }));
  },

  setRenderStatus: (renderStatus: 'active' | 'paused') => {
    set({ renderStatus });
  },

  audioState: DEFAULT_AUDIO_STATE,

  setAudioEnabled: (enabled) =>
    set((state) => ({
      audioState: {
        ...state.audioState,
        enabled,
        status: enabled
          ? state.audioState.status === 'off'
            ? 'waiting'
            : state.audioState.status
          : 'off',
      },
    })),

  setAudioSource: (source) =>
    set((state) => ({
      audioState: { ...state.audioState, source },
    })),

  setAudioStatus: (status) =>
    set((state) => ({
      audioState: { ...state.audioState, status },
    })),

  setAudioSensitivity: (sensitivity) =>
    set((state) => ({
      audioState: {
        ...state.audioState,
        sensitivity: Math.max(0.1, Math.min(3.0, sensitivity)),
      },
    })),

  setAudioEnvelopePreset: (envelopePreset) =>
    set((state) => ({
      audioState: { ...state.audioState, envelopePreset },
    })),

  addAudioMapping: (mapping) => {
    const id = generateInstanceId('audio-map');
    const newMapping: AudioMapping = { ...mapping, id };
    set((state) => ({
      audioState: {
        ...state.audioState,
        mappings: [...state.audioState.mappings, newMapping],
      },
    }));
  },

  removeAudioMapping: (id) =>
    set((state) => ({
      audioState: {
        ...state.audioState,
        mappings: state.audioState.mappings.filter((m) => m.id !== id),
      },
    })),

  updateAudioMapping: (id, patch) =>
    set((state) => ({
      audioState: {
        ...state.audioState,
        mappings: state.audioState.mappings.map((m) =>
          m.id === id ? { ...m, ...patch } : m
        ),
      },
    })),

  threeDState: DEFAULT_THREED_STATE,

  setThreeDPrimitive: (primitive) => {
    set((state) => ({
      threeDState: { ...state.threeDState, primitive },
    }));
    const stack = get().activeStack;
    const threeDPass = stack.find((p) => p.effectId === 'threeD');
    if (threeDPass) {
      get().updatePassParam(threeDPass.instanceId, 'primitive', primitive);
    }
  },

  setCustomMesh: (customMesh, customMeshName) =>
    set((state) => ({
      threeDState: {
        ...state.threeDState,
        customMesh,
        customMeshName,
        primitive: customMesh ? 'custom' : state.threeDState.primitive,
      },
    })),

  setThreeDAutoRotate: (autoRotate) =>
    set((state) => ({
      threeDState: { ...state.threeDState, autoRotate },
    })),

  setThreeDAutoRotateSpeed: (autoRotateSpeed) =>
    set((state) => ({
      threeDState: { ...state.threeDState, autoRotateSpeed },
    })),

  resetThreeDCamera: () =>
    set((state) => ({
      threeDState: {
        ...state.threeDState,
        cameraResetTrigger: state.threeDState.cameraResetTrigger + 1,
      },
    })),

  isPlaying: false,
  isMuted: false,
  playbackTime: 0,
  duration: 0,
  setIsPlaying: (playing) => set({ isPlaying: playing }),
  setIsMuted: (muted) => {
    const el = getRegisteredVideo();
    if (el) {
      el.muted = muted;
    }
    set({ isMuted: muted });
  },
  setPlaybackTime: (time) => set({ playbackTime: time }),
  setDuration: (duration) => set({ duration }),
  togglePlay: () => {
    const el = getRegisteredVideo();
    if (!el) return;
    if (el.paused) {
      el.play().then(() => set({ isPlaying: true })).catch(() => undefined);
    } else {
      el.pause();
      set({ isPlaying: false });
    }
  },
  stopVideo: () => {
    const el = getRegisteredVideo();
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    set({ isPlaying: false, playbackTime: 0 });
  },
  toggleMute: () => {
    const el = getRegisteredVideo();
    if (!el) return;
    const nextMuted = !el.muted;
    el.muted = nextMuted;
    if (!nextMuted) {
      if (el.volume === 0) el.volume = 1.0;
      el.play().catch(() => undefined);
    }
    set({ isMuted: nextMuted });
  },

  loadMediaFile: async (file, expectedType) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const imageExts = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'];
    const videoExts = ['mp4', 'webm', 'ogg', 'mov', 'mkv', 'avi'];
    const isImage = file.type.startsWith('image/') || imageExts.includes(ext);
    const isVideo = file.type.startsWith('video/') || videoExts.includes(ext);

    if (expectedType === 'image' && !isImage) {
      set({
        errorBanner: {
          title: 'Unsupported image file',
          detail: `"${file.name}" is not a supported image format.`,
          recovery: 'Select a PNG, JPG, WebP, or GIF file.',
        },
      });
      return;
    }
    if (expectedType === 'video' && !isVideo) {
      set({
        errorBanner: {
          title: 'Unsupported video file',
          detail: `"${file.name}" is not a supported video format.`,
          recovery: 'Select an MP4 or WebM file.',
        },
      });
      return;
    }
    if (!isImage && !isVideo) {
      set({
        errorBanner: {
          title: 'Unsupported file type',
          detail: `"${file.name}" cannot be decoded by the studio.`,
          recovery: 'Drop a PNG, JPG, WebP, GIF, MP4, or WebM file.',
        },
      });
      return;
    }

    set({ errorBanner: null });
    stopWebcamInternal(set, get);

    const mediaId = generateMediaId();
    const url = registerMediaBlob(mediaId, file, undefined, { dirty: true });
    activeObjectUrl = url;
    activeFile = file;

    if (isImage) {
      try {
        const dimensions = await readImageDimensions(url);
        const s = get();
        const assigned = assignMediaToLayers(
          s.layers,
          s.activeLayerId,
          s.activeStack,
          {
            mediaId,
            mediaType: 'image',
            mediaName: file.name,
            url,
            dimensions,
          }
        );
        set({
          layers: assigned.layers,
          activeLayerId: assigned.activeLayerId,
          mediaType: 'image',
          mediaUrl: url,
          mediaName: file.name,
          dimensions,
          isPlaying: false,
          playbackTime: 0,
          duration: 0,
        });
        get().pruneLayerMedia(assigned.layers);
        get().syncPipelineLayers?.();
        get().resetHUD();
      } catch {
        activeObjectUrl = null;
        activeFile = null;
        get().pruneLayerMedia();
        set({
          errorBanner: {
            title: 'Image failed to load',
            detail: `"${file.name}" could not be decoded in this browser.`,
            recovery: 'Try exporting the image as PNG, JPG, or WebP and dropping it again.',
          },
        });
      }
    } else {
      const el = getRegisteredVideo();
      if (el) {
        el.pause();
        el.srcObject = null;
        el.src = url;
        el.loop = true;
        el.currentTime = 0;
        el.volume = 1.0;
        el.muted = false;

        const startPlayback = async () => {
          try {
            await el.play();
            set({ isPlaying: true, isMuted: false });
          } catch {
            el.muted = true;
            await el.play().then(() => set({ isPlaying: true })).catch(() => undefined);
            set({ isMuted: true });
          }
        };

        if (el.readyState >= 2) {
          void startPlayback();
        } else {
          el.oncanplay = () => {
            el.oncanplay = null;
            void startPlayback();
          };
        }
      }

      const dimensions =
        el && el.videoWidth && el.videoHeight
          ? { width: el.videoWidth, height: el.videoHeight }
          : { width: 800, height: 600 };

      const s = get();
      const assigned = assignMediaToLayers(
        s.layers,
        s.activeLayerId,
        s.activeStack,
        {
          mediaId,
          mediaType: 'video',
          mediaName: file.name,
          url,
          dimensions,
        }
      );

      set({
        layers: assigned.layers,
        activeLayerId: assigned.activeLayerId,
        mediaType: 'video',
        mediaUrl: url,
        mediaName: file.name,
        dimensions,
        isPlaying: true,
        isMuted: el ? el.muted : false,
        playbackTime: 0,
        duration: el?.duration || 0,
      });
      get().pruneLayerMedia(assigned.layers);
      get().syncPipelineLayers?.();
      get().resetHUD();
    }
  },

  loadSampleImage: async () => {
    set({ errorBanner: null });
    stopWebcamInternal(set, get);
    activeObjectUrl = null;
    activeFile = null;

    try {
      const dimensions = await readImageDimensions('/sample-subject.webp');
      const s = get();
      const assigned = assignMediaToLayers(
        s.layers,
        s.activeLayerId,
        s.activeStack,
        {
          mediaId: null,
          mediaType: 'image',
          mediaName: 'sample-crt.webp',
          url: '/sample-subject.webp',
          dimensions,
        }
      );
      set({
        layers: assigned.layers,
        activeLayerId: assigned.activeLayerId,
        mediaType: 'image',
        mediaUrl: '/sample-subject.webp',
        mediaName: 'sample-crt.webp',
        dimensions,
        isPlaying: false,
        playbackTime: 0,
        duration: 0,
      });
      get().pruneLayerMedia(assigned.layers);
      get().syncPipelineLayers?.();
      get().resetHUD();
    } catch {
      set({
        errorBanner: {
          title: 'Sample image unavailable',
          detail: 'The bundled sample asset could not be loaded.',
          recovery: 'Drop a PNG, JPG, or WebP image from your device instead.',
        },
      });
    }
  },

  startWebcam: async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      set({
        errorBanner: {
          title: 'Camera API unavailable',
          detail: 'This browser or insecure context does not allow camera capture.',
          recovery: 'Open dithr over HTTPS in a modern browser, or load an image or video file.',
        },
      });
      return;
    }
    set({ errorBanner: null });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      stopWebcamInternal(set, get);
      activeObjectUrl = null;
      activeFile = null;
      activeStream = stream;

      const el = registeredVideo;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.srcObject = stream;
        el.muted = true;
        await el.play().catch((err) => console.warn('Webcam play warning:', err));
      }

      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings();
      const w = settings?.width || el?.videoWidth || 1280;
      const h = settings?.height || el?.videoHeight || 720;

      const s = get();
      const assigned = assignMediaToLayers(
        s.layers,
        s.activeLayerId,
        s.activeStack,
        {
          mediaId: null,
          mediaType: 'webcam',
          mediaName: 'live webcam',
          url: null,
          dimensions: { width: w, height: h },
        }
      );

      set({
        layers: assigned.layers,
        activeLayerId: assigned.activeLayerId,
        mediaType: 'webcam',
        mediaUrl: null,
        mediaName: 'live webcam',
        dimensions: { width: w, height: h },
        isPlaying: true,
        playbackTime: 0,
        duration: 0,
      });
      get().pruneLayerMedia(assigned.layers);
      get().syncPipelineLayers?.();
      get().resetHUD();
    } catch (err: any) {
      let title = 'Camera could not start';
      let detail = err?.message || 'Camera initialization failed.';
      let recovery = 'Allow camera permission in your browser settings and retry.';

      if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
        title = 'Camera is already in use';
        detail = 'Another application or browser tab holds the camera stream.';
        recovery = 'Close the other camera app or tab, then select Camera again.';
      } else if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        title = 'Camera permission blocked';
        detail = 'The browser blocked access to your camera.';
        recovery = 'Click the camera icon in the address bar, allow permission, and retry.';
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        title = 'No camera detected';
        detail = 'No video capture device was reported by your system.';
        recovery = 'Connect a camera or drop an image or video file onto the canvas.';
      }

      set({
        errorBanner: { title, detail, recovery },
      });
    }
  },

  stopWebcam: () => stopWebcamInternal(set, get),

  clearMedia: () => {
    detachMediaPlayback();
    clearMediaRegistry();
    const nextLayers = get().layers.map((l) => ({
      ...l,
      mediaId: null,
      mediaType: null,
      mediaName: null,
      mediaSource: undefined,
    }));
    for (const l of nextLayers) {
      activePipeline?.setLayerSourceTexture(l.id, null);
    }
    activePipeline?.clearSource();
    set({
      layers: nextLayers,
      mediaType: null,
      mediaUrl: null,
      mediaName: null,
      dimensions: null,
      isPlaying: false,
      playbackTime: 0,
      duration: 0,
    });
    get().syncPipelineLayers?.();
    get().resetHUD();
  },

  openFileBrowser: (filter?: 'image' | 'video') => {
    if (!browseHandler) {
      console.warn('File browser not registered yet (Dropzone not mounted)');
      return;
    }
    browseHandler(filter);
  },

  setMedia: (media) => set(media),
  setDimensions: (dimensions) => set({ dimensions }),

  // Export Queue Slice (D-17, D-18, D-19, WORK-07)
  queueJobs: exportQueueManager.getJobs(),
  isQueueDrawerOpen: false,
  enqueueJob: (jobConfig) => {
    const job = exportQueueManager.enqueue(jobConfig);
    set({ queueJobs: exportQueueManager.getJobs() });
    return job;
  },
  pauseJob: (id) => {
    exportQueueManager.pauseJob(id);
    set({ queueJobs: exportQueueManager.getJobs() });
  },
  resumeJob: (id) => {
    exportQueueManager.resumeJob(id);
    set({ queueJobs: exportQueueManager.getJobs() });
  },
  cancelJob: async (id) => {
    await exportQueueManager.cancelJob(id);
    set({ queueJobs: exportQueueManager.getJobs() });
  },
  removeJob: (id) => {
    exportQueueManager.removeJob(id);
    set({ queueJobs: exportQueueManager.getJobs() });
  },
  clearCompletedJobs: () => {
    exportQueueManager.clearCompletedJobs();
    set({ queueJobs: exportQueueManager.getJobs() });
  },
  setQueueDrawerOpen: (open) => set({ isQueueDrawerOpen: open }),
}));

exportQueueManager.subscribe((jobs) => {
  useStudioStore.setState({ queueJobs: jobs });
});

function stopWebcamInternal(
  set: (partial: Partial<StudioState>) => void,
  get: () => StudioState
): void {
  if (activeStream) {
    stopStream();
    if (get().mediaType === 'webcam') {
      set({
        mediaType: null,
        mediaUrl: null,
        mediaName: null,
        dimensions: null,
      });
    }
  }
}

if (typeof window !== 'undefined') {
  (window as any).useStudioStore = useStudioStore;
  (window as any).getActivePipeline = getActivePipeline;
}
