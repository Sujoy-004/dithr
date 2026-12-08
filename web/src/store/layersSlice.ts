/**
 * Layer Management Store Slice — Phase 03 Plan 02 (D-01, D-05, WORK-03).
 * Manages layer deck state, transforms, blend modes, opacity, and selection.
 * Integrates discrete layer actions with commitDiscreteAction and continuous
 * adjustments with 300ms debounced continuous history actions.
 */

import type { BlendMode } from '../types/studio';
import type { WorkspaceLayer, LayerTransform } from '../types/workspace';
import type { ActiveEffectPass } from '../engine/registry/types';

export const DEFAULT_LAYER_TRANSFORM: LayerTransform = {
  position: { x: 0, y: 0 },
  scale: { x: 1, y: 1 },
  rotation: 0,
};

function generateLayerId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `layer-${Math.random().toString(36).slice(2, 9)}`;
}

export interface LayersSlice {
  layers: WorkspaceLayer[];
  activeLayerId: string | null;

  setLayers: (layers: WorkspaceLayer[]) => void;
  setActiveLayerId: (id: string | null) => void;
  setSelectedLayer: (id: string | null) => void;

  addLayer: (layer?: Partial<WorkspaceLayer>) => string;
  removeLayer: (id: string) => void;
  reorderLayers: (fromIndex: number, toIndex: number) => void;
  duplicateLayer: (id: string) => string | null;
  updateLayerTransform: (id: string, transform: Partial<LayerTransform>) => void;
  setLayerOpacity: (id: string, opacity: number) => void;
  setLayerBlendMode: (id: string, blendMode: BlendMode) => void;
  toggleLayerVisibility: (id: string) => void;
  toggleLayerLock: (id: string) => void;
  updateLayerName: (id: string, name: string) => void;
  updateLayerStack: (id: string, stack: ActiveEffectPass[]) => void;
}

export type LayersSliceCreator = (
  set: (partial: any | ((state: any) => any)) => void,
  get: () => any
) => LayersSlice;

const syncRootMediaFromLayer = (
  layers: WorkspaceLayer[],
  targetId: string | null
): Record<string, any> => {
  if (layers.length === 0) {
    return { mediaType: null, mediaUrl: null, mediaName: null };
  }
  const target =
    layers.find((l) => l.id === targetId) ??
    layers.find((l) => l.mediaType) ??
    layers[0];
  if (!target?.mediaType) return {};
  const patch: Record<string, any> = {
    mediaType: target.mediaType,
    mediaUrl: target.mediaSource?.url ?? null,
    mediaName: target.mediaName,
  };
  if (target.mediaSource?.naturalWidth && target.mediaSource?.naturalHeight) {
    patch.dimensions = {
      width: target.mediaSource.naturalWidth,
      height: target.mediaSource.naturalHeight,
    };
  }
  return patch;
};

export const createLayersSlice: LayersSliceCreator = (set, get) => ({
  layers: [],
  activeLayerId: null,

  setLayers: (layers) => {
    set({ layers });
  },

  setActiveLayerId: (id) => {
    const layer = get().layers.find((l: WorkspaceLayer) => l.id === id);
    if (layer) {
      const patch: Record<string, any> = {
        activeLayerId: id,
        activeStack: layer.stack,
        selectedPassId: layer.stack[0]?.instanceId ?? null,
      };
      if (layer.mediaType) {
        patch.mediaType = layer.mediaType;
        patch.mediaUrl = layer.mediaSource?.url ?? null;
        patch.mediaName = layer.mediaName;
        if (layer.mediaSource?.naturalWidth && layer.mediaSource?.naturalHeight) {
          patch.dimensions = {
            width: layer.mediaSource.naturalWidth,
            height: layer.mediaSource.naturalHeight,
          };
        }
      }
      set(patch);
      get().syncPipelineLayers?.();
    } else {
      set({ activeLayerId: id });
    }
  },

  setSelectedLayer: (id) => {
    get().setActiveLayerId(id);
  },

  addLayer: (layerInit) => {
    get().commitDiscreteAction?.();
    const id = layerInit?.id || generateLayerId();
    const newLayer: WorkspaceLayer = {
      id,
      name: layerInit?.name || `Layer ${get().layers.length + 1}`,
      mediaId: layerInit?.mediaId ?? null,
      mediaType: layerInit?.mediaType ?? null,
      mediaName: layerInit?.mediaName ?? null,
      mediaSource: layerInit?.mediaSource,
      transform: {
        position: { x: 0, y: 0, ...(layerInit?.transform?.position || {}) },
        scale: { x: 1, y: 1, ...(layerInit?.transform?.scale || {}) },
        rotation: layerInit?.transform?.rotation ?? 0,
      },
      opacity:
        layerInit?.opacity !== undefined
          ? Math.max(0, Math.min(1, layerInit.opacity))
          : 1.0,
      blendMode: layerInit?.blendMode ?? 'normal',
      visible: layerInit?.visible ?? true,
      locked: layerInit?.locked ?? false,
      stack: layerInit?.stack ? structuredClone(layerInit.stack) : [],
    };

    const nextLayers = [...get().layers, newLayer];

    set({
      layers: nextLayers,
      activeLayerId: newLayer.id,
      activeStack: newLayer.stack,
      selectedPassId: newLayer.stack[0]?.instanceId ?? null,
    });

    get().syncPipelineLayers?.();

    return newLayer.id;
  },

  removeLayer: (id) => {
    const currentLayers: WorkspaceLayer[] = get().layers;
    const index = currentLayers.findIndex((l) => l.id === id);
    if (index === -1) return;

    get().commitDiscreteAction?.();
    const nextLayers = currentLayers.filter((l) => l.id !== id);

    let nextActiveId = get().activeLayerId;
    let nextStack: ActiveEffectPass[] = get().activeStack;

    if (nextActiveId === id) {
      if (nextLayers.length === 0) {
        nextActiveId = null;
        nextStack = [];
      } else {
        const fallbackIdx = Math.max(0, Math.min(index - 1, nextLayers.length - 1));
        const nextActiveLayer = nextLayers[fallbackIdx];
        nextActiveId = nextActiveLayer ? nextActiveLayer.id : null;
        nextStack = nextActiveLayer ? nextActiveLayer.stack : [];
      }
    }

    get().disposePipelineLayer?.(id);

    set({
      layers: nextLayers,
      activeLayerId: nextActiveId,
      activeStack: nextStack,
      selectedPassId: nextStack[0]?.instanceId ?? null,
      ...syncRootMediaFromLayer(nextLayers, nextActiveId),
    });

    get().pruneLayerMedia?.(nextLayers);
    get().syncPipelineLayers?.();
  },

  reorderLayers: (fromIndex, toIndex) => {
    const currentLayers: WorkspaceLayer[] = get().layers;
    if (
      fromIndex < 0 ||
      fromIndex >= currentLayers.length ||
      toIndex < 0 ||
      toIndex >= currentLayers.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const item = currentLayers[fromIndex];
    if (!item) return;

    get().commitDiscreteAction?.();
    const nextLayers = currentLayers.toSpliced(fromIndex, 1).toSpliced(toIndex, 0, item);

    set({ layers: nextLayers });
    get().syncPipelineLayers?.();
  },

  duplicateLayer: (id) => {
    const currentLayers: WorkspaceLayer[] = get().layers;
    const index = currentLayers.findIndex((l) => l.id === id);
    if (index === -1) return null;

    const original = currentLayers[index];
    get().commitDiscreteAction?.();

    const cloneId = generateLayerId();
    const clonedStack: ActiveEffectPass[] = original.stack.map((pass) => ({
      ...structuredClone(pass),
      instanceId: `${pass.effectId}-${
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID().slice(0, 8)
          : Math.random().toString(36).slice(2, 10)
      }`,
    }));

    const clone: WorkspaceLayer = {
      ...structuredClone(original),
      id: cloneId,
      name: `${original.name} Copy`,
      stack: clonedStack,
    };

    const nextLayers = currentLayers.toSpliced(index + 1, 0, clone);

    set({
      layers: nextLayers,
      activeLayerId: clone.id,
      activeStack: clone.stack,
      selectedPassId: clone.stack[0]?.instanceId ?? null,
    });

    get().syncPipelineLayers?.();

    return clone.id;
  },

  updateLayerTransform: (id, patch) => {
    get().startContinuousAction?.();
    let updatedTransform: LayerTransform | null = null;
    const nextLayers = get().layers.map((l: WorkspaceLayer) => {
      if (l.id !== id) return l;
      updatedTransform = {
        position: { ...l.transform.position, ...(patch.position || {}) },
        scale: { ...l.transform.scale, ...(patch.scale || {}) },
        rotation: patch.rotation !== undefined ? patch.rotation : l.transform.rotation,
      };
      return {
        ...l,
        transform: updatedTransform,
      };
    });

    set({ layers: nextLayers });
    if (updatedTransform) {
      get().updatePipelineLayerTransform?.(id, updatedTransform);
    }
  },

  setLayerOpacity: (id, opacity) => {
    get().startContinuousAction?.();
    const clamped = Math.max(0, Math.min(1, opacity));
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === id ? { ...l, opacity: clamped } : l
    );

    set({ layers: nextLayers });
    get().updatePipelineLayerOpacity?.(id, clamped);
  },

  setLayerBlendMode: (id, blendMode) => {
    get().commitDiscreteAction?.();
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === id ? { ...l, blendMode } : l
    );

    set({ layers: nextLayers });
    get().syncPipelineLayers?.();
  },

  toggleLayerVisibility: (id) => {
    get().commitDiscreteAction?.();
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === id ? { ...l, visible: !l.visible } : l
    );

    set({ layers: nextLayers });
    get().syncPipelineLayers?.();
  },

  toggleLayerLock: (id) => {
    get().commitDiscreteAction?.();
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === id ? { ...l, locked: !l.locked } : l
    );

    set({ layers: nextLayers });
  },

  updateLayerName: (id, name) => {
    get().commitDiscreteAction?.();
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === id ? { ...l, name } : l
    );

    set({ layers: nextLayers });
  },

  updateLayerStack: (id, stack) => {
    const nextLayers = get().layers.map((l: WorkspaceLayer) =>
      l.id === id ? { ...l, stack } : l
    );

    if (id === get().activeLayerId) {
      set({ layers: nextLayers, activeStack: stack });
    } else {
      set({ layers: nextLayers });
    }
    get().syncPipelineLayers?.();
  },
});
