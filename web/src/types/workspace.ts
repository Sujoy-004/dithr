/**
 * Workspace Project State contracts — Phase 03 Plan 01 (D-01, D-02, D-03, D-04, D-22).
 * Defines the canonical serializable state schema version 1.
 */

import type { DBSchema } from 'idb';
import type {
  ActiveEffectPass,
  AsciiSettings,
  BlendMode,
  MediaType,
  PostProcessingSettings,
  ProcessingSettings,
  StudioTheme,
  ThemeMode,
  ToneSettings,
} from './studio';

export type EasingType = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

export interface Keyframe {
  id: string;
  timeMs: number;
  value: number;
  easing: EasingType;
}

export interface KeyframeTrack {
  id: string;
  layerId?: string;
  property: string;
  keyframes: Keyframe[];
}

export interface WorkspaceTimelineState {
  currentTimeMs: number;
  durationMs: number;
  fps: number;
  isLooping: boolean;
  tracks: KeyframeTrack[];
}

export interface LayerTransform {
  position: { x: number; y: number };
  scale: { x: number; y: number };
  rotation: number; // radians
}

export interface LayerMediaSource {
  type: MediaType | null;
  url?: string | null;
  mediaId?: string | null;
  naturalWidth?: number;
  naturalHeight?: number;
}

export interface WorkspaceLayer {
  id: string;
  name: string;
  /** UUID referencing raw media blob in IndexedDB (D-02 prevents heap bloat). */
  mediaId: string | null;
  mediaType: MediaType | null;
  mediaName: string | null;
  mediaSource?: LayerMediaSource;
  transform: LayerTransform;
  opacity: number; // 0..1
  blendMode: BlendMode; // 'normal' | 'multiply' | 'screen' | 'add'
  visible: boolean;
  locked: boolean;
  stack: ActiveEffectPass[];
}

export type Layer = WorkspaceLayer;

export interface WorkspaceViewSettings {
  zoom: number;
  pan: { x: number; y: number };
  splitCompareActive: boolean;
  splitPosition: number; // 0..1
  theme: StudioTheme;
  themeMode: ThemeMode;
}

/**
 * Complete serializable workspace state schema v1 (D-22).
 * Stored in history snapshots (Zustand undo/redo), sessionStorage, and export manifests.
 */
export interface WorkspaceProjectState_v1 {
  version: 1;
  timestamp: number;
  name?: string;
  projectId?: string | null;
  projectRevision?: number;
  layers: WorkspaceLayer[];
  activeLayerId: string | null;
  tone: ToneSettings;
  processing: ProcessingSettings;
  postProcessing: PostProcessingSettings;
  ascii: AsciiSettings;
  timeline: WorkspaceTimelineState;
  viewSettings: WorkspaceViewSettings;
}

/** Cached media blob record stored in IndexedDB (D-03). */
export interface CachedMediaBlob {
  id: string; // UUID
  blob: Blob;
  name: string;
  type: string;
  updatedAt: number; // ms timestamp for 24h janitor eviction
  projectIds?: string[];
}

/** Permanent named project record stored in IndexedDB `projects` store (04-01, D-01/D-02). */
export interface LocalProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  revision: number;
  mediaIds: string[];
  state: WorkspaceProjectState_v1;
}

/** Typed schema for `dithr_cache_db` v2 (media_blobs + projects). */
export interface DithrDbSchema extends DBSchema {
  media_blobs: {
    key: string;
    value: CachedMediaBlob;
  };
  projects: {
    key: string;
    value: LocalProjectRecord;
    indexes: { 'by-updatedAt': number };
  };
}

/** Result returned when loading a recoverable session. */
export interface RecoveredSession {
  state: WorkspaceProjectState_v1;
  mediaMap: Map<string, Blob>;
  missingMediaIds?: string[];
}
