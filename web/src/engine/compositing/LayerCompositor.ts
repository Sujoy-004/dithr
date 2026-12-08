/**
 * Multi-Layer Compositor Engine (D-05, D-06, D-19, D-20, T-03-03, WORK-03).
 * Evaluates independent layer effect stacks via GraphCompiler and accumulates
 * layers bottom-up in linear light using PassPool ping-pong render targets.
 * Enforces hardware quality tier layer budgets (low: 3, medium: 6) and cleans up VRAM.
 */

import * as THREE from 'three/webgpu';
import { uniform, texture, vec2, vec4, float } from 'three/tsl';
import { PassPool } from '../graph/PassPool';
import {
  GraphCompiler,
  computeTopologyHash,
  type CompiledPipeline,
} from '../graph/GraphCompiler';
import { evaluateTierBudget, type QualityTier } from '../capabilities';
import type { WorkspaceLayer, LayerTransform } from '../../types/workspace';
import type { BlendMode, EffectEnvironment } from '../registry/types';
import type { PostProcessingSettings } from '../../types/studio';
import {
  buildPostProcessNode,
  isPostProcessingActive,
  type PostProcessUniforms,
} from '../registry/modulate/postProcess';
import { buildLayerCompositeNode } from './blendModes';
import { TextureAtlas } from '../TextureAtlas';

export const TIER_MAX_LAYERS: Record<QualityTier, number> = {
  low: 3,
  medium: 6,
  high: 16,
};

export interface LayerCompositorOptions {
  passPool: PassPool;
  graphCompiler?: GraphCompiler;
  textureAtlas?: TextureAtlas;
  onBudgetWarning?: (message: string) => void;
}

export interface LayerRenderPassOptions {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  displayMesh: THREE.Mesh;
  width: number;
  height: number;
  timeSeconds?: number;
  destinationTarget?: THREE.RenderTarget | null;
  postProcess?: {
    settings: PostProcessingSettings;
    uniforms: PostProcessUniforms;
  };
}

export interface LayerBudgetEvaluation {
  allowedLayers: WorkspaceLayer[];
  exceeded: boolean;
  totalActive: number;
  maxBudget: number;
}

interface LayerRuntime {
  id: string;
  layer: WorkspaceLayer;
  sourceTexture: THREE.Texture | null;
  sourceTextureNode: any;
  pipelineCacheKey: string | null;
  compiledPipeline: CompiledPipeline | null;
  uniformsMap: Map<string, any>;
}

interface CompositingMaterialEntry {
  material: THREE.MeshBasicNodeMaterial;
  baseTextureNode?: any;
  layerTextureNode: any;
  positionUniform: any;
  scaleUniform: any;
  rotationUniform: any;
  opacityUniform: any;
  blendMode: BlendMode;
}

export class LayerCompositor {
  private passPool: PassPool;
  private graphCompiler: GraphCompiler;
  private textureAtlas: TextureAtlas;
  private onBudgetWarning?: (message: string) => void;

  private layers: WorkspaceLayer[] = [];
  private layerRuntimes = new Map<string, LayerRuntime>();
  private currentTier: QualityTier = 'high';

  // Shared TSL uniform nodes for layer stage evaluation
  private resolutionUniform: any;
  private timeUniform: any;
  private seedUniform: any;
  private atlasPaddingUniform: any;

  // Cached materials for ping-pong accumulation
  private baseLayerMaterials = new Map<string, CompositingMaterialEntry>();
  private blendLayerMaterials = new Map<string, CompositingMaterialEntry>();
  private standbyMaterial: THREE.MeshBasicNodeMaterial;
  private dummyTexture: THREE.Texture;

  // Post-processing cache
  private cachedPostMaterial: THREE.MeshBasicNodeMaterial | null = null;
  private postInputTextureNode: any = null;
  private postTopologyHash: string | null = null;

  private isDisposed = false;

  constructor(options: LayerCompositorOptions) {
    this.passPool = options.passPool;
    this.graphCompiler = options.graphCompiler ?? new GraphCompiler();
    this.textureAtlas = options.textureAtlas ?? new TextureAtlas();
    this.onBudgetWarning = options.onBudgetWarning;

    this.resolutionUniform = uniform(vec2(1, 1));
    this.timeUniform = uniform(0.0);
    this.seedUniform = uniform(1.0);
    this.atlasPaddingUniform = uniform(vec2(0.06, 0.06));

    this.dummyTexture = new THREE.Texture();
    this.dummyTexture.minFilter = THREE.LinearFilter;
    this.dummyTexture.magFilter = THREE.LinearFilter;
    this.dummyTexture.generateMipmaps = false;
    (this.dummyTexture as any).isRenderTargetTexture = true;

    this.standbyMaterial = new THREE.MeshBasicNodeMaterial();
    // Linear match for stage ink #0c0d10
    this.standbyMaterial.colorNode = vec4(0.004, 0.0045, 0.006, 1.0);
  }

  /**
   * Synchronizes layer configurations and compiles effect pipelines per layer (D-05, D-06, D-20).
   */
  syncLayers(layers: WorkspaceLayer[], tier: QualityTier = this.currentTier): void {
    this.currentTier = tier;
    this.layers = layers.map((l) => ({
      ...l,
      transform: {
        position: { ...l.transform.position },
        scale: { ...l.transform.scale },
        rotation: l.transform.rotation,
      },
      stack: l.stack.map((p) => ({ ...p, parameters: { ...p.parameters } })),
    }));

    // Check tier budget limits (D-20, T-03-03)
    this.evaluateLayerBudget(tier);

    // Keep active layer runtimes in sync
    const activeIds = new Set(this.layers.map((l) => l.id));
    for (const id of Array.from(this.layerRuntimes.keys())) {
      if (!activeIds.has(id)) {
        this.disposeLayer(id);
      }
    }

    const pad = this.textureAtlas.getSlotPaddingRatio();
    this.atlasPaddingUniform.value.set(pad.padX, pad.padY);
    const charCount = this.textureAtlas.getCharCount();

    for (const layer of this.layers) {
      let runtime = this.layerRuntimes.get(layer.id);
      if (!runtime) {
        runtime = {
          id: layer.id,
          layer,
          sourceTexture: null,
          sourceTextureNode: null,
          pipelineCacheKey: null,
          compiledPipeline: null,
          uniformsMap: new Map<string, any>(),
        };
        this.layerRuntimes.set(layer.id, runtime);
      } else {
        runtime.layer = layer;
      }

      // Check quality tier pass budget for this layer's stack (D-23)
      const { allowedStack } = evaluateTierBudget(layer.stack, tier);
      const stackHash = computeTopologyHash(allowedStack);

      if (!runtime.compiledPipeline || runtime.pipelineCacheKey !== stackHash) {
        runtime.compiledPipeline?.dispose();
        const stages = this.graphCompiler.planExecutionStages(allowedStack);
        const env: EffectEnvironment = {
          resolution: this.resolutionUniform,
          time: this.timeUniform,
          seed: this.seedUniform,
          textureAtlas: this.textureAtlas.getTexture(),
          atlasPadding: this.atlasPaddingUniform,
        };

        runtime.compiledPipeline = this.graphCompiler.compileGraph(
          runtime.sourceTextureNode,
          stages,
          runtime.uniformsMap,
          env
        );
        runtime.pipelineCacheKey = stackHash;
      } else {
        // Mutate existing uniforms in-place for zero-recompile performance
        for (const pass of allowedStack) {
          if (!pass.enabled) continue;
          for (const [k, v] of Object.entries(pass.parameters)) {
            this.updateLayerUniform(layer.id, pass.instanceId, k, v);
          }
          this.updateLayerUniform(layer.id, pass.instanceId, 'intensity', pass.intensity);
          if (
            pass.effectId === 'ascii' ||
            pass.effectId === 'matrix' ||
            pass.effectId === 'threeD'
          ) {
            this.updateLayerUniform(layer.id, pass.instanceId, 'rampLength', charCount);
          }
        }
      }

      // Sync transform & opacity uniforms on cached compositing materials
      this.updateLayerTransform(layer.id, layer.transform);
      this.updateLayerOpacity(layer.id, layer.opacity);
    }
  }

  /**
   * Evaluates quality tier limits on active layers (D-20, T-03-03).
   * Low: 3, Medium: 6, High: 16.
   */
  evaluateLayerBudget(tier: QualityTier = this.currentTier): LayerBudgetEvaluation {
    const maxBudget = TIER_MAX_LAYERS[tier] ?? 16;
    const visibleLayers = this.layers.filter((l) => l.visible);
    const exceeded = visibleLayers.length > maxBudget;

    if (exceeded && this.onBudgetWarning) {
      this.onBudgetWarning(
        `Active layer count (${visibleLayers.length}) exceeds ${tier} tier budget limit (${maxBudget}). Additional layers are disabled.`
      );
    }

    const allowedLayers = exceeded ? visibleLayers.slice(0, maxBudget) : visibleLayers;

    return {
      allowedLayers,
      exceeded,
      totalActive: visibleLayers.length,
      maxBudget,
    };
  }

  /**
   * Returns visible layers allowed under current quality tier budget.
   */
  getVisibleLayers(tier: QualityTier = this.currentTier): WorkspaceLayer[] {
    return this.evaluateLayerBudget(tier).allowedLayers;
  }

  hasMultipleLayers(): boolean {
    return this.layers.length > 1;
  }

  shouldComposite(): boolean {
    if (this.layers.length > 1) return true;
    if (this.layers.length === 1) {
      const l = this.layers[0];
      return (
        !l.visible ||
        l.opacity < 1 ||
        l.transform.position.x !== 0 ||
        l.transform.position.y !== 0 ||
        l.transform.scale.x !== 1 ||
        l.transform.scale.y !== 1 ||
        l.transform.rotation !== 0
      );
    }
    return false;
  }

  getLayerCount(): number {
    return this.layers.length;
  }

  getLayers(): WorkspaceLayer[] {
    return this.layers;
  }

  getLayerSourceTexture(layerId: string): THREE.Texture | null {
    return this.layerRuntimes.get(layerId)?.sourceTexture ?? null;
  }

  setLayerSourceTexture(layerId: string, tex: THREE.Texture | null): void {
    let runtime = this.layerRuntimes.get(layerId);
    if (!runtime) {
      const foundLayer = this.layers.find((l) => l.id === layerId);
      if (!foundLayer) return;
      runtime = {
        id: layerId,
        layer: foundLayer,
        sourceTexture: tex,
        sourceTextureNode: tex ? texture(tex) : null,
        pipelineCacheKey: null,
        compiledPipeline: null,
        uniformsMap: new Map<string, any>(),
      };
      this.layerRuntimes.set(layerId, runtime);
    } else {
      if (runtime.sourceTexture && runtime.sourceTexture !== tex) {
        runtime.sourceTexture.dispose();
      }
      if (!tex && runtime.compiledPipeline) {
        runtime.compiledPipeline.dispose();
        runtime.compiledPipeline = null;
      }
      runtime.sourceTexture = tex;
      runtime.sourceTextureNode = tex ? texture(tex) : null;
      runtime.pipelineCacheKey = null; // Recompile with new texture node
    }

    this.syncLayers(this.layers, this.currentTier);
  }

  updateLayerTransform(layerId: string, transform: LayerTransform): void {
    const layer = this.layers.find((l) => l.id === layerId);
    if (layer) {
      layer.transform = {
        position: { ...transform.position },
        scale: { ...transform.scale },
        rotation: transform.rotation,
      };
    }

    const baseEntry = this.baseLayerMaterials.get(layerId);
    if (baseEntry) {
      baseEntry.positionUniform.value.set(transform.position.x, transform.position.y);
      baseEntry.scaleUniform.value.set(transform.scale.x, transform.scale.y);
      baseEntry.rotationUniform.value = transform.rotation;
    }

    const blendEntry = this.blendLayerMaterials.get(layerId);
    if (blendEntry) {
      blendEntry.positionUniform.value.set(transform.position.x, transform.position.y);
      blendEntry.scaleUniform.value.set(transform.scale.x, transform.scale.y);
      blendEntry.rotationUniform.value = transform.rotation;
    }
  }

  updateLayerOpacity(layerId: string, opacity: number): void {
    const clamped = Math.max(0, Math.min(1, opacity));
    const layer = this.layers.find((l) => l.id === layerId);
    if (layer) {
      layer.opacity = clamped;
    }

    const baseEntry = this.baseLayerMaterials.get(layerId);
    if (baseEntry) {
      baseEntry.opacityUniform.value = clamped;
    }

    const blendEntry = this.blendLayerMaterials.get(layerId);
    if (blendEntry) {
      blendEntry.opacityUniform.value = clamped;
    }
  }

  updateLayerBlendMode(layerId: string, blendMode: BlendMode): void {
    const layer = this.layers.find((l) => l.id === layerId);
    if (layer) {
      layer.blendMode = blendMode;
    }
    // Blend mode change invalidates the compositing material node
    const existing = this.blendLayerMaterials.get(layerId);
    if (existing && existing.blendMode !== blendMode) {
      existing.material.dispose();
      this.blendLayerMaterials.delete(layerId);
    }
  }

  updateLayerUniform(
    layerId: string,
    instanceId: string,
    paramKey: string,
    value: any
  ): void {
    const runtime = this.layerRuntimes.get(layerId);
    if (!runtime) return;

    let resolvedValue = value;
    if (typeof value === 'boolean') {
      resolvedValue = value ? 1.0 : 0.0;
    }

    const key = `${instanceId}:${paramKey}`;
    const u = runtime.uniformsMap.get(key);
    if (u && typeof u === 'object' && 'value' in u) {
      u.value = resolvedValue;
    }
  }

  /**
   * Disposes intermediate GPU resources, source textures, and materials for a layer (D-19).
   */
  disposeLayer(layerId: string): void {
    const runtime = this.layerRuntimes.get(layerId);
    if (runtime) {
      runtime.compiledPipeline?.dispose();
      if (runtime.sourceTexture) {
        runtime.sourceTexture.dispose();
      }
      this.layerRuntimes.delete(layerId);
    }

    const baseEntry = this.baseLayerMaterials.get(layerId);
    if (baseEntry) {
      baseEntry.material.dispose();
      this.baseLayerMaterials.delete(layerId);
    }

    const blendEntry = this.blendLayerMaterials.get(layerId);
    if (blendEntry) {
      blendEntry.material.dispose();
      this.blendLayerMaterials.delete(layerId);
    }
  }

  invalidatePostMaterial(): void {
    if (this.cachedPostMaterial) {
      this.cachedPostMaterial.dispose();
      this.cachedPostMaterial = null;
    }
    this.postTopologyHash = null;
  }

  /**
   * Executes multi-layer bottom-up compositing with PassPool intermediate targets (D-06, D-19).
   */
  render(options: LayerRenderPassOptions): void {
    if (this.isDisposed) return;

    const {
      renderer,
      scene,
      camera,
      displayMesh,
      width,
      height,
      timeSeconds = 0,
      destinationTarget = null,
      postProcess,
    } = options;

    this.timeUniform.value = timeSeconds;
    this.resolutionUniform.value.set(width, height);

    const visibleLayers = this.getVisibleLayers(this.currentTier);

    if (visibleLayers.length === 0) {
      displayMesh.material = this.standbyMaterial;
      renderer.setRenderTarget(destinationTarget);
      renderer.render(scene, camera);
      this.passPool.resetFrame();
      return;
    }

    try {
      const hasPost = !!postProcess && isPostProcessingActive(postProcess.settings);
      const postTopology = hasPost ? JSON.stringify(postProcess!.settings) : null;
      if (hasPost && postTopology !== this.postTopologyHash) {
        this.invalidatePostMaterial();
        this.postTopologyHash = postTopology;
      }

      // 1. Evaluate Layer 0 (bottom-most layer)
      const layer0 = visibleLayers[0];
      const layer0Runtime = this.layerRuntimes.get(layer0.id);
      const layer0Output = this.evaluateLayerPasses(
        layer0Runtime,
        width,
        height,
        renderer,
        scene,
        camera,
        displayMesh
      );

      const layerCount = visibleLayers.length;
      const singleLayerDirect = layerCount === 1 && !hasPost;

      // Accumulator target A: composite Layer 0 over standby canvas background
      let accumulatorTarget: THREE.RenderTarget | null = singleLayerDirect
        ? null
        : this.passPool.acquire(width, height, {
            format: THREE.RGBAFormat,
            type: THREE.HalfFloatType,
          });

      const baseMaterialEntry = this.getOrCreateBaseCompositeMaterial(layer0);
      baseMaterialEntry.layerTextureNode.value = layer0Output;
      baseMaterialEntry.positionUniform.value.set(
        layer0.transform.position.x,
        layer0.transform.position.y
      );
      baseMaterialEntry.scaleUniform.value.set(
        layer0.transform.scale.x,
        layer0.transform.scale.y
      );
      baseMaterialEntry.rotationUniform.value = layer0.transform.rotation;
      baseMaterialEntry.opacityUniform.value = layer0.opacity;

      displayMesh.material = baseMaterialEntry.material;
      renderer.setRenderTarget(singleLayerDirect ? destinationTarget : accumulatorTarget);
      renderer.render(scene, camera);

      // 2. Ping-pong bottom-up accumulation for subsequent layers (i >= 1)
      for (let i = 1; i < layerCount; i++) {
        const layer = visibleLayers[i];
        const runtime = this.layerRuntimes.get(layer.id);
        const layerOutput = this.evaluateLayerPasses(
          runtime,
          width,
          height,
          renderer,
          scene,
          camera,
          displayMesh
        );

        const isLastLayer = i === layerCount - 1;
        const renderDirectToFinal = isLastLayer && !hasPost;
        const targetB = renderDirectToFinal
          ? destinationTarget
          : this.passPool.acquire(width, height, {
              format: THREE.RGBAFormat,
              type: THREE.HalfFloatType,
            });

        const blendMaterialEntry = this.getOrCreateBlendCompositeMaterial(layer);
        blendMaterialEntry.baseTextureNode.value = accumulatorTarget!.texture;
        blendMaterialEntry.layerTextureNode.value = layerOutput;
        blendMaterialEntry.positionUniform.value.set(
          layer.transform.position.x,
          layer.transform.position.y
        );
        blendMaterialEntry.scaleUniform.value.set(
          layer.transform.scale.x,
          layer.transform.scale.y
        );
        blendMaterialEntry.rotationUniform.value = layer.transform.rotation;
        blendMaterialEntry.opacityUniform.value = layer.opacity;

        displayMesh.material = blendMaterialEntry.material;
        renderer.setRenderTarget(targetB);
        renderer.render(scene, camera);

        // Recycle accumulatorTarget back to PassPool
        if (accumulatorTarget) {
          this.passPool.release(accumulatorTarget);
        }

        if (!renderDirectToFinal && targetB) {
          accumulatorTarget = targetB;
        }
      }

      // 3. Post-processing finishing pass if active
      if (hasPost && postProcess && accumulatorTarget) {
        if (!this.cachedPostMaterial) {
          this.postInputTextureNode = texture(this.dummyTexture);
          const postColor = buildPostProcessNode(
            this.postInputTextureNode,
            postProcess.settings,
            postProcess.uniforms,
            {
              resolution: this.resolutionUniform,
              time: this.timeUniform,
              seed: this.seedUniform,
              sampleAt: (uvCoord: any) => this.postInputTextureNode.sample(uvCoord),
            }
          );
          this.cachedPostMaterial = new THREE.MeshBasicNodeMaterial();
          this.cachedPostMaterial.colorNode = postColor;
          this.cachedPostMaterial.needsUpdate = true;
        }

        this.postInputTextureNode.value = accumulatorTarget.texture;
        displayMesh.material = this.cachedPostMaterial;
        renderer.setRenderTarget(destinationTarget);
        renderer.render(scene, camera);

        this.passPool.release(accumulatorTarget);
      }
    } finally {
      // Guarantee zero VRAM leaks per D-19
      this.passPool.resetFrame();
    }
  }

  /**
   * Evaluates a single layer's effect passes, returning a RenderTarget or Texture output.
   */
  private evaluateLayerPasses(
    runtime: LayerRuntime | undefined,
    width: number,
    height: number,
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    displayMesh: THREE.Mesh
  ): THREE.Texture {
    if (!runtime) {
      return this.dummyTexture;
    }

    if (runtime.sourceTexture instanceof THREE.VideoTexture) {
      const vid = runtime.sourceTexture.image as HTMLVideoElement | undefined;
      if (vid && vid.readyState >= 2) {
        runtime.sourceTexture.needsUpdate = true;
      }
    }

    const pipeline = runtime.compiledPipeline;
    if (!pipeline || pipeline.stageDescriptors.length <= 1) {
      if (pipeline && pipeline.finalMaterial) {
        const outTarget = this.passPool.acquire(width, height, {
          format: THREE.RGBAFormat,
          type: THREE.HalfFloatType,
        });
        displayMesh.material = pipeline.finalMaterial;
        renderer.setRenderTarget(outTarget);
        renderer.render(scene, camera);
        return outTarget.texture;
      }
      return runtime.sourceTexture ?? this.dummyTexture;
    }

    const stages = pipeline.stageDescriptors;
    for (let i = 0; i < stages.length - 1; i++) {
      const stageDesc = stages[i];
      let target: THREE.RenderTarget;
      try {
        target = this.passPool.acquire(width, height, stageDesc.targetDescriptor);
      } catch {
        target = this.passPool.acquire(width, height, {
          format: THREE.RGBAFormat,
          type: THREE.UnsignedByteType,
        });
      }

      displayMesh.material = stageDesc.material;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);

      const nextStage = stages[i + 1];
      if (nextStage.inputTextureNode) {
        nextStage.inputTextureNode.value = target.texture;
      }
    }

    const finalStage = stages[stages.length - 1];
    const outTarget = this.passPool.acquire(width, height, {
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
    });
    displayMesh.material = finalStage.material;
    renderer.setRenderTarget(outTarget);
    renderer.render(scene, camera);
    return outTarget.texture;
  }

  private getOrCreateBaseCompositeMaterial(
    layer: WorkspaceLayer
  ): CompositingMaterialEntry {
    let entry = this.baseLayerMaterials.get(layer.id);
    if (!entry) {
      const layerTextureNode = texture(this.dummyTexture);
      const positionUniform = uniform(
        vec2(layer.transform.position.x, layer.transform.position.y)
      );
      const scaleUniform = uniform(
        vec2(layer.transform.scale.x, layer.transform.scale.y)
      );
      const rotationUniform = uniform(float(layer.transform.rotation));
      const opacityUniform = uniform(float(layer.opacity));

      const baseNode = vec4(0.004, 0.0045, 0.006, 1.0);
      const compositeNode = buildLayerCompositeNode(
        baseNode,
        layerTextureNode,
        {
          position: positionUniform,
          scale: scaleUniform,
          rotation: rotationUniform,
        },
        opacityUniform,
        layer.blendMode
      );

      const material = new THREE.MeshBasicNodeMaterial();
      material.colorNode = compositeNode;
      material.needsUpdate = true;

      entry = {
        material,
        layerTextureNode,
        positionUniform,
        scaleUniform,
        rotationUniform,
        opacityUniform,
        blendMode: layer.blendMode,
      };
      this.baseLayerMaterials.set(layer.id, entry);
    }
    return entry;
  }

  private getOrCreateBlendCompositeMaterial(
    layer: WorkspaceLayer
  ): CompositingMaterialEntry {
    let entry = this.blendLayerMaterials.get(layer.id);
    if (!entry || entry.blendMode !== layer.blendMode) {
      if (entry) {
        entry.material.dispose();
      }

      const baseTextureNode = texture(this.dummyTexture);
      const layerTextureNode = texture(this.dummyTexture);
      const positionUniform = uniform(
        vec2(layer.transform.position.x, layer.transform.position.y)
      );
      const scaleUniform = uniform(
        vec2(layer.transform.scale.x, layer.transform.scale.y)
      );
      const rotationUniform = uniform(float(layer.transform.rotation));
      const opacityUniform = uniform(float(layer.opacity));

      const compositeNode = buildLayerCompositeNode(
        baseTextureNode,
        layerTextureNode,
        {
          position: positionUniform,
          scale: scaleUniform,
          rotation: rotationUniform,
        },
        opacityUniform,
        layer.blendMode
      );

      const material = new THREE.MeshBasicNodeMaterial();
      material.colorNode = compositeNode;
      material.needsUpdate = true;

      entry = {
        material,
        baseTextureNode,
        layerTextureNode,
        positionUniform,
        scaleUniform,
        rotationUniform,
        opacityUniform,
        blendMode: layer.blendMode,
      };
      this.blendLayerMaterials.set(layer.id, entry);
    }
    return entry;
  }

  dispose(): void {
    this.isDisposed = true;
    for (const runtime of this.layerRuntimes.values()) {
      runtime.compiledPipeline?.dispose();
      if (runtime.sourceTexture) {
        runtime.sourceTexture.dispose();
      }
    }
    this.layerRuntimes.clear();

    for (const entry of this.baseLayerMaterials.values()) {
      entry.material.dispose();
    }
    this.baseLayerMaterials.clear();

    for (const entry of this.blendLayerMaterials.values()) {
      entry.material.dispose();
    }
    this.blendLayerMaterials.clear();

    if (this.cachedPostMaterial) {
      this.cachedPostMaterial.dispose();
      this.cachedPostMaterial = null;
    }

    this.standbyMaterial.dispose();
    this.dummyTexture.dispose();
  }
}
