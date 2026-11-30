import { useState } from 'react';
import {
  Link2,
  Unlink2,
  RotateCcw,
  Lock,
  Move,
  Maximize2,
  RotateCw,
  SunMedium,
  Layers,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { findTrackForProperty, type KeyframePropertyDescriptor } from '../../store/timelineSlice';
import ParameterSlider from '../ui/ParameterSlider';
import type { BlendMode } from '../../types/studio';
import type { WorkspaceLayer } from '../../types/workspace';

export interface LayerTransformPanelProps {
  layer?: WorkspaceLayer;
}

const BLEND_MODES: { value: BlendMode; label: string; desc: string }[] = [
  { value: 'normal', label: 'Normal', desc: 'Standard alpha blend' },
  { value: 'multiply', label: 'Multiply', desc: 'Darken / Shadow' },
  { value: 'screen', label: 'Screen', desc: 'Lighten / Highlight' },
  { value: 'add', label: 'Add', desc: 'Linear dodge / Additive' },
];

export default function LayerTransformPanel({ layer: propLayer }: LayerTransformPanelProps) {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const updateLayerTransform = useStudioStore((s) => s.updateLayerTransform);
  const setLayerOpacity = useStudioStore((s) => s.setLayerOpacity);
  const setLayerBlendMode = useStudioStore((s) => s.setLayerBlendMode);
  const tracks = useStudioStore((s) => s.tracks);
  const toggleKeyframeForProperty = useStudioStore((s) => s.toggleKeyframeForProperty);

  const layer = propLayer ?? layers.find((l) => l.id === activeLayerId);

  const [aspectLocked, setAspectLocked] = useState(true);

  /**
   * Keyframe binding for one layer property. Transform targets key the layer
   * transform (rotation in radians, matching the evaluator); opacity keys the
   * compositor alpha.
   */
  const keyframeBinding = (
    target: 'transform' | 'opacity',
    paramKey: string,
    disabledReason?: string
  ) => {
    if (!layer) return undefined;
    const descriptor: KeyframePropertyDescriptor = {
      layerId: layer.id,
      target,
      paramKey,
    };
    return {
      active: Boolean(findTrackForProperty(tracks, descriptor)),
      disabled: Boolean(disabledReason),
      disabledReason,
      onToggle: () => {
        toggleKeyframeForProperty(descriptor);
      },
    };
  };

  if (!layer) {
    return (
      <div className="flex flex-col items-center justify-center py-6 text-center text-control text-dim">
        <Layers size={18} className="mb-2 opacity-50" aria-hidden />
        <p className="max-w-[200px]">
          No active layer selected. Select a layer from the Layer Deck to inspect transforms.
        </p>
      </div>
    );
  }

  const isLocked = layer.locked;
  const { position, scale, rotation } = layer.transform;

  // Rotation stored in radians, convert to degrees (-180..180) for user editing
  const rotationDeg = Math.round((rotation * 180) / Math.PI);

  const handlePositionXChange = (val: number) => {
    if (isLocked) return;
    updateLayerTransform(layer.id, {
      position: { ...position, x: val },
    });
  };

  const handlePositionYChange = (val: number) => {
    if (isLocked) return;
    updateLayerTransform(layer.id, {
      position: { ...position, y: val },
    });
  };

  const handleScaleXChange = (val: number) => {
    if (isLocked) return;
    if (aspectLocked) {
      updateLayerTransform(layer.id, {
        scale: { x: val, y: val },
      });
    } else {
      updateLayerTransform(layer.id, {
        scale: { ...scale, x: val },
      });
    }
  };

  const handleScaleYChange = (val: number) => {
    if (isLocked) return;
    if (aspectLocked) {
      updateLayerTransform(layer.id, {
        scale: { x: val, y: val },
      });
    } else {
      updateLayerTransform(layer.id, {
        scale: { ...scale, y: val },
      });
    }
  };

  const handleRotationChange = (deg: number) => {
    if (isLocked) return;
    const rad = (deg * Math.PI) / 180;
    updateLayerTransform(layer.id, { rotation: rad });
  };

  const handleResetTransform = () => {
    if (isLocked) return;
    updateLayerTransform(layer.id, {
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      rotation: 0,
    });
  };

  return (
    <div className="flex flex-col gap-3 text-control">
      {/* Locked status banner */}
      {isLocked && (
        <div
          role="status"
          className="flex items-center gap-1.5 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300"
        >
          <Lock size={12} className="shrink-0 text-amber-400" aria-hidden />
          <span>Layer transform is locked. Unlock layer to modify.</span>
        </div>
      )}

      {/* Header bar: Layer Name & Reset Affordance */}
      <div className="flex items-center justify-between border-b border-hairline pb-2">
        <div className="flex items-center gap-1.5 truncate">
          <span className="font-semibold text-highlight truncate">{layer.name}</span>
          <span className="border border-hairline bg-raised px-1 py-0.2 text-[9px] text-dim uppercase">
            layer transform
          </span>
        </div>
        <button
          type="button"
          aria-label="Reset transform to default"
          disabled={isLocked}
          onClick={handleResetTransform}
          title="Reset transform to default"
          className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-dim hover:text-highlight disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw size={10} aria-hidden />
          <span>reset</span>
        </button>
      </div>

      {/* Spatial Position X & Y */}
      <div className="flex flex-col gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-dim font-semibold">
          <Move size={11} aria-hidden />
          <span>Position</span>
        </div>
        <ParameterSlider
          label="position x"
          value={position.x}
          defaultValue={0}
          min={-1.0}
          max={1.0}
          step={0.01}
          disabled={isLocked}
          format={(v) => v.toFixed(2)}
          keyframe={keyframeBinding('transform', 'position.x')}
          onChange={handlePositionXChange}
        />
        <ParameterSlider
          label="position y"
          value={position.y}
          defaultValue={0}
          min={-1.0}
          max={1.0}
          step={0.01}
          disabled={isLocked}
          format={(v) => v.toFixed(2)}
          keyframe={keyframeBinding('transform', 'position.y')}
          onChange={handlePositionYChange}
        />
      </div>

      {/* Spatial Scale X & Y with Aspect Ratio Lock */}
      <div className="flex flex-col gap-2 border-b border-hairline pb-3">
        <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-dim font-semibold">
          <div className="flex items-center gap-1">
            <Maximize2 size={11} aria-hidden />
            <span>Scale</span>
          </div>
          <button
            type="button"
            disabled={isLocked}
            onClick={() => setAspectLocked(!aspectLocked)}
            aria-label={aspectLocked ? 'Unlink aspect ratio' : 'Link aspect ratio'}
            title={aspectLocked ? 'Aspect ratio linked' : 'Aspect ratio unlinked'}
            className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] uppercase transition-colors ${
              aspectLocked
                ? 'border-highlight/50 bg-active text-highlight font-semibold'
                : 'border-hairline bg-raised text-dim hover:text-highlight'
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            {aspectLocked ? <Link2 size={10} /> : <Unlink2 size={10} />}
            <span>{aspectLocked ? 'Linked' : 'Free'}</span>
          </button>
        </div>
        <ParameterSlider
          label={aspectLocked ? 'scale (uniform)' : 'scale x'}
          value={scale.x}
          defaultValue={1.0}
          min={0.1}
          max={5.0}
          step={0.05}
          disabled={isLocked}
          format={(v) => `${v.toFixed(2)}x`}
          keyframe={keyframeBinding(
            'transform',
            'scale.x',
            aspectLocked ? 'Unlink the aspect ratio to animate scale axes independently' : undefined
          )}
          onChange={handleScaleXChange}
        />
        {!aspectLocked && (
          <ParameterSlider
            label="scale y"
            value={scale.y}
            defaultValue={1.0}
            min={0.1}
            max={5.0}
            step={0.05}
            disabled={isLocked}
            format={(v) => `${v.toFixed(2)}x`}
            keyframe={keyframeBinding('transform', 'scale.y')}
            onChange={handleScaleYChange}
          />
        )}
      </div>

      {/* Rotation Slider (-180..180 deg) */}
      <div className="flex flex-col gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-dim font-semibold">
          <RotateCw size={11} aria-hidden />
          <span>Rotation</span>
        </div>
        <ParameterSlider
          label="rotation angle"
          value={rotationDeg}
          defaultValue={0}
          min={-180}
          max={180}
          step={1}
          isInt={true}
          disabled={isLocked}
          format={(v) => `${Math.round(v)}°`}
          keyframe={keyframeBinding('transform', 'rotation')}
          onChange={handleRotationChange}
        />
      </div>

      {/* Opacity & Blend Mode */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-dim font-semibold">
          <SunMedium size={11} aria-hidden />
          <span>Compositing</span>
        </div>
        <ParameterSlider
          label="layer opacity"
          value={layer.opacity}
          defaultValue={1.0}
          min={0.0}
          max={1.0}
          step={0.01}
          disabled={isLocked}
          format={(v) => `${Math.round(v * 100)}%`}
          keyframe={keyframeBinding('opacity', 'opacity')}
          onChange={(val) => !isLocked && setLayerOpacity(layer.id, val)}
        />

        <div className="flex flex-col gap-1.5">
          <label className="flex h-7 items-center justify-between text-control text-default">
            <span>blend mode</span>
            <select
              disabled={isLocked}
              value={layer.blendMode}
              onChange={(e) =>
                !isLocked && setLayerBlendMode(layer.id, e.target.value as BlendMode)
              }
              className="h-7 border border-hairline bg-raised px-2 text-control text-highlight hover:bg-active disabled:cursor-not-allowed disabled:opacity-40"
            >
              {BLEND_MODES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          {/* Blend mode preview chips */}
          <div className="grid grid-cols-4 gap-1 pt-1">
            {BLEND_MODES.map(({ value, label, desc }) => {
              const active = layer.blendMode === value;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={isLocked}
                  onClick={() => !isLocked && setLayerBlendMode(layer.id, value)}
                  aria-pressed={active}
                  title={`${label}: ${desc}`}
                  className={`flex h-6 flex-col items-center justify-center border text-[9px] uppercase tracking-wider transition-colors ${
                    active
                      ? 'border-highlight bg-active font-semibold text-highlight'
                      : 'border-hairline bg-raised text-dim hover:border-border-strong hover:text-highlight'
                  } disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
