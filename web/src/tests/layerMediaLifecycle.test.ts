import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { useStudioStore, registerPipeline } from '../store/useStudioStore';
import {
  clearMediaRegistry,
  getMediaObjectUrl,
  registerMediaBlob,
} from '../store/mediaRegistry';
import { LayerCompositor } from '../engine/compositing/LayerCompositor';
import { PassPool } from '../engine/graph/PassPool';
import {
  loadSession,
  resetDbForTesting,
  saveSession,
} from '../services/sessionRecovery';

function createMockImageFile(name: string, content = 'img-bytes'): File {
  return new File([content], name, { type: 'image/png' });
}

describe('Layer Media, Transform, Opacity & Persistence Regression Suite', () => {
  let originalImage: typeof globalThis.Image;
  let urlCounter = 0;

  beforeEach(() => {
    urlCounter = 0;
    originalImage = globalThis.Image;

    // Mock Image so readImageDimensions resolves immediately in jsdom
    (globalThis as any).Image = class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 640;
      naturalHeight = 480;
      crossOrigin = '';
      private _src = '';
      set src(val: string) {
        this._src = val;
        queueMicrotask(() => {
          this.onload?.();
        });
      }
      get src() {
        return this._src;
      }
    };

    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:mock-${++urlCounter}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    clearMediaRegistry();
    registerPipeline(null);
    useStudioStore.setState({
      layers: [],
      activeLayerId: null,
      activeStack: [],
      undoStack: [],
      redoStack: [],
      mediaType: null,
      mediaUrl: null,
      mediaName: null,
      dimensions: null,
      errorBanner: null,
    });
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.clear();
    }
    resetDbForTesting(null);
  });

  afterEach(() => {
    (globalThis as any).Image = originalImage;
    vi.restoreAllMocks();
    clearMediaRegistry();
    registerPipeline(null);
  });

  it('associates distinct uploaded media files with separate layers and preserves them across selection and reordering', async () => {
    const store = useStudioStore.getState();

    await store.loadMediaFile(createMockImageFile('first.png', 'aaa'));
    let state = useStudioStore.getState();
    expect(state.layers).toHaveLength(1);
    const l1 = state.layers[0];
    expect(l1.mediaName).toBe('first.png');
    expect(l1.mediaId).toBeTruthy();
    expect(l1.mediaSource?.url).toBe('blob:mock-1');

    // Add a second layer and upload second media file
    const l2Id = store.addLayer({ name: 'Layer 2' });
    await store.loadMediaFile(createMockImageFile('second.png', 'bbb'));

    state = useStudioStore.getState();
    expect(state.layers).toHaveLength(2);
    const updatedL1 = state.layers.find((l) => l.id === l1.id)!;
    const updatedL2 = state.layers.find((l) => l.id === l2Id)!;

    expect(updatedL1.mediaName).toBe('first.png');
    expect(updatedL1.mediaSource?.url).toBe('blob:mock-1');
    expect(updatedL2.mediaName).toBe('second.png');
    expect(updatedL2.mediaSource?.url).toBe('blob:mock-2');
    expect(updatedL1.mediaId).not.toBe(updatedL2.mediaId);

    // Selecting Layer 1 updates top-level media preview while keeping Layer 2 intact
    store.setActiveLayerId(l1.id);
    state = useStudioStore.getState();
    expect(state.mediaName).toBe('first.png');
    expect(state.mediaUrl).toBe('blob:mock-1');
    expect(state.layers.find((l) => l.id === l2Id)?.mediaSource?.url).toBe('blob:mock-2');

    // Reordering preserves media associations
    store.reorderLayers(0, 1);
    state = useStudioStore.getState();
    expect(state.layers[0].id).toBe(l2Id);
    expect(state.layers[0].mediaName).toBe('second.png');
    expect(state.layers[1].id).toBe(l1.id);
    expect(state.layers[1].mediaName).toBe('first.png');
  });

  it('synchronizes transform and opacity changes immediately to LayerCompositor without rebuilding pipelines', () => {
    const passPool = new PassPool();
    const compositor = new LayerCompositor({ passPool });
    const syncSpy = vi.spyOn(compositor, 'syncLayers');
    const transformSpy = vi.spyOn(compositor, 'updateLayerTransform');
    const opacitySpy = vi.spyOn(compositor, 'updateLayerOpacity');

    const mockPipeline = {
      getLayerCompositor: () => compositor,
      syncLayers: (layers: any, tier: any) => compositor.syncLayers(layers, tier),
      syncStack: vi.fn(),
      disposeLayer: (id: string) => compositor.disposeLayer(id),
    } as any;

    registerPipeline(mockPipeline);

    const store = useStudioStore.getState();
    const l1 = store.addLayer({ name: 'Layer 1' });
    expect(compositor.shouldComposite()).toBe(false);

    syncSpy.mockClear();

    // Transform update hits compositor directly without syncLayers rebuild
    store.updateLayerTransform(l1, {
      position: { x: 0.25, y: -0.15 },
      scale: { x: 1.5, y: 1.5 },
      rotation: Math.PI / 4,
    });
    expect(syncSpy).not.toHaveBeenCalled();
    expect(transformSpy).toHaveBeenCalledWith(l1, {
      position: { x: 0.25, y: -0.15 },
      scale: { x: 1.5, y: 1.5 },
      rotation: Math.PI / 4,
    });
    expect(compositor.shouldComposite()).toBe(true);

    // Opacity update hits compositor directly without syncLayers rebuild
    store.setLayerOpacity(l1, 0.55);
    expect(syncSpy).not.toHaveBeenCalled();
    expect(opacitySpy).toHaveBeenCalledWith(l1, 0.55);
    expect(compositor.getLayers()[0].opacity).toBe(0.55);

    compositor.dispose();
    passPool.disposeAll();
  });

  it('preserves media across duplication, deletion, and undo while revoking URLs only when unreachable', async () => {
    const store = useStudioStore.getState();
    await store.loadMediaFile(createMockImageFile('hero.png', 'hero'));
    const l1 = useStudioStore.getState().layers[0];
    const mediaId = l1.mediaId!;

    // Duplicate keeps shared mediaId without revoking URL
    const cloneId = store.duplicateLayer(l1.id)!;
    expect(cloneId).toBeTruthy();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    // Remove clone: original still references mediaId, so URL must NOT be revoked
    store.removeLayer(cloneId);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(getMediaObjectUrl(mediaId)).toBe('blob:mock-1');

    // Remove original: undoStack still holds snapshot with mediaId, so URL stays alive for undo
    store.removeLayer(l1.id);
    expect(useStudioStore.getState().layers).toHaveLength(0);

    // Undo restores Layer 1 with its mediaId and live URL
    store.undo();
    const restored = useStudioStore.getState().layers;
    expect(restored).toHaveLength(1);
    expect(restored[0].mediaId).toBe(mediaId);
    expect(restored[0].mediaSource?.url).toBe('blob:mock-1');

    // clearMedia revokes all object URLs
    store.clearMedia();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-1');
  });

  it('persists and restores all layer media blobs across session recovery and flags missing/quota errors', async () => {
    const dbStore = new Map<string, any>();
    const mockDb = {
      transaction: () => ({
        objectStore: () => ({
          put: async (record: any) => {
            dbStore.set(record.id, record);
          },
          getAll: async () => Array.from(dbStore.values()),
          delete: async (id: string) => dbStore.delete(id),
          clear: async () => dbStore.clear(),
        }),
        done: Promise.resolve(),
      }),
      get: async (_storeName: string, id: string) => dbStore.get(id),
    };
    resetDbForTesting(mockDb);

    const store = useStudioStore.getState();
    await store.loadMediaFile(createMockImageFile('layer1.png', 'one'));
    store.addLayer({ name: 'Layer 2' });
    await store.loadMediaFile(createMockImageFile('layer2.png', 'two'));

    const snapshot = useStudioStore.getState().getCurrentWorkspaceState();
    const mediaMap = useStudioStore.getState().getActiveMediaMap();
    expect(mediaMap.size).toBe(2);

    const saveResult = await saveSession(snapshot, mediaMap);
    expect(saveResult.ok).toBe(true);

    // Simulate page reload: clear in-memory registry and store
    clearMediaRegistry();
    useStudioStore.setState({ layers: [], activeLayerId: null });

    const recovered = await loadSession();
    expect(recovered).not.toBeNull();
    expect(recovered!.mediaMap.size).toBe(2);
    expect(recovered!.missingMediaIds).toEqual([]);

    store.restoreWorkspaceState(recovered!.state);
    const restoreRes = await store.restoreSessionMedia(
      recovered!.state.layers,
      recovered!.mediaMap
    );
    expect(restoreRes.restoredCount).toBe(2);
    expect(restoreRes.missingMediaIds).toEqual([]);

    const restoredLayers = useStudioStore.getState().layers;
    expect(restoredLayers[0].mediaSource?.url).toBeTruthy();
    expect(restoredLayers[1].mediaSource?.url).toBeTruthy();
    expect(restoredLayers[0].mediaSource?.url).not.toBe(restoredLayers[1].mediaSource?.url);

    // Missing media detection
    dbStore.delete(restoredLayers[1].mediaId!);
    const partialRecovery = await loadSession();
    expect(partialRecovery!.missingMediaIds).toEqual([restoredLayers[1].mediaId]);

    // QuotaExceededError handling
    const quotaDb = {
      transaction: () => ({
        objectStore: () => ({
          put: async () => {
            const err = new Error('Quota exceeded');
            err.name = 'QuotaExceededError';
            throw err;
          },
        }),
        done: Promise.resolve(),
      }),
    };
    resetDbForTesting(quotaDb);
    const quotaBlob = registerMediaBlob('q1', createMockImageFile('big.png', 'big'));
    expect(quotaBlob).toBeTruthy();
    const quotaRes = await saveSession(snapshot, mediaMap);
    expect(quotaRes.ok).toBe(false);
    expect(quotaRes.quotaExceeded).toBe(true);
  });

  it('disposes replaced or cleared source textures in LayerCompositor', () => {
    const passPool = new PassPool();
    const compositor = new LayerCompositor({ passPool });

    compositor.syncLayers([
      {
        id: 'l1',
        name: 'Layer 1',
        mediaId: 'm1',
        mediaType: 'image',
        mediaName: 'a.png',
        transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
        opacity: 1,
        blendMode: 'normal',
        visible: true,
        locked: false,
        stack: [],
      },
    ]);

    const tex1 = new THREE.Texture();
    const tex2 = new THREE.Texture();
    const dispose1 = vi.spyOn(tex1, 'dispose');
    const dispose2 = vi.spyOn(tex2, 'dispose');

    compositor.setLayerSourceTexture('l1', tex1);
    expect(compositor.getLayerSourceTexture('l1')).toBe(tex1);

    // Replacing tex1 with tex2 must dispose tex1
    compositor.setLayerSourceTexture('l1', tex2);
    expect(dispose1).toHaveBeenCalledTimes(1);
    expect(compositor.getLayerSourceTexture('l1')).toBe(tex2);

    // Clearing tex2 with null must dispose tex2
    compositor.setLayerSourceTexture('l1', null);
    expect(dispose2).toHaveBeenCalledTimes(1);
    expect(compositor.getLayerSourceTexture('l1')).toBeNull();

    compositor.dispose();
    passPool.disposeAll();
  });
});
