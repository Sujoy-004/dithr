import { useStudioStore } from '../../store/useStudioStore';
import { findTrackForProperty } from '../../store/timelineSlice';
import { getEffectDefinition } from '../../engine/registry';
import type { BlendMode, RampPreset } from '../../types/studio';
import { Sliders } from 'lucide-react';
import ParameterSlider from '../ui/ParameterSlider';
import { CHAR_PRESET_LIST } from '../../store/presets';
import { RETRO_PALETTE_LIST } from '../../store/palettes';

export interface EffectInspectorProps {
  onParamChange?: (key: string, value: any) => void;
  disabled?: boolean;
}

function formatParamLabel(key: string): string {
  return key.replace(/([A-Z])/g, ' $1').toLowerCase();
}

/**
 * Schema-driven parameter inspector for the selected effect pass.
 * Uses ParameterSlider for double-click numeric entry and per-control reset.
 */
export default function EffectInspector({ onParamChange, disabled = false }: EffectInspectorProps) {
  const activeStack = useStudioStore((s) => s.activeStack);
  const selectedPassId = useStudioStore((s) => s.selectedPassId);
  const setEffectIntensity = useStudioStore((s) => s.setEffectIntensity);
  const setEffectBlendMode = useStudioStore((s) => s.setEffectBlendMode);
  const updatePassParam = useStudioStore((s) => s.updatePassParam);
  const ascii = useStudioStore((s) => s.ascii);
  const updateAscii = useStudioStore((s) => s.updateAscii);
  const tracks = useStudioStore((s) => s.tracks);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const toggleKeyframeForProperty = useStudioStore((s) => s.toggleKeyframeForProperty);

  const selectedPass = activeStack.find((p) => p.instanceId === selectedPassId);
  const layerId = activeLayerId ?? 'layer-1';

  /** Keyframe binding for one effect-schema parameter (numeric only). */
  const keyframeBinding = (paramKey: string) => {
    if (!selectedPass) return undefined;
    const descriptor = {
      layerId,
      target: 'effect' as const,
      targetId: selectedPass.instanceId,
      paramKey,
    };
    return {
      active: Boolean(findTrackForProperty(tracks, descriptor)),
      onToggle: () => {
        toggleKeyframeForProperty(descriptor);
      },
    };
  };

  if (!selectedPass) {
    return (
      <div className="flex flex-col items-center justify-center py-6 text-center text-control text-dim">
        <Sliders size={18} className="mb-2 opacity-50" aria-hidden />
        <p className="max-w-[200px]">
          Select any of the 16 shaders or + Stack on the left rail to stylize and adjust parameters.
        </p>
      </div>
    );
  }

  const definition = getEffectDefinition(selectedPass.effectId);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between border-b border-hairline pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-highlight text-control truncate">
            {definition?.label || selectedPass.effectId}
          </span>
          {!selectedPass.enabled && (
            <span className="border border-hairline bg-raised px-1.5 py-0.5 text-[10px] text-dim">
              bypassed
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="border border-hairline bg-raised px-1.5 py-0.5 text-[10px] text-dim uppercase">
            {definition?.category || 'stylize'}
          </span>
        </div>
      </div>

      {/* Compositing */}
      <div className="flex flex-col gap-2 border-b border-hairline pb-3">
        <ParameterSlider
          label="intensity"
          value={selectedPass.intensity}
          defaultValue={1.0}
          min={0.0}
          max={1.0}
          step={0.01}
          disabled={disabled}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(val) => {
            setEffectIntensity(selectedPass.instanceId, val);
            if (onParamChange) onParamChange('intensity', val);
          }}
        />
        <label className="flex h-7 items-center justify-between text-control text-default">
          <span>blend mode</span>
          <select
            disabled={disabled}
            value={selectedPass.blendMode}
            onChange={(e) => {
              const mode = e.target.value as BlendMode;
              setEffectBlendMode(selectedPass.instanceId, mode);
              if (onParamChange) onParamChange('blendMode', mode);
            }}
            className="h-7 border border-hairline bg-raised px-2 text-control text-highlight hover:bg-active disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <option value="normal">normal</option>
            <option value="multiply">multiply</option>
            <option value="screen">screen</option>
            <option value="add">add</option>
          </select>
        </label>
      </div>

      {/* Dynamic Schema Parameters */}
      <div className="flex flex-col gap-2.5">
        {definition &&
          Object.entries(definition.parameters).map(([key, schema]) => {
            const currentValue = selectedPass.parameters[key] ?? schema.default;

            if (schema.type === 'float' || schema.type === 'int') {
              const min = schema.min ?? 0;
              const max = schema.max ?? 100;
              const step = schema.step ?? (schema.type === 'int' ? 1 : 0.05);
              const unit = schema.unit ?? '';

              const formatVal = (v: number) => {
                if (schema.type === 'int') return `${Math.round(v)}${unit ? ' ' + unit : ''}`;
                if (unit === 'deg') return `${Math.round(v)}°`;
                if (unit === '%') return `${Math.round(v * 100)}%`;
                if (unit) return `${Number.isInteger(v) ? v : v.toFixed(2)} ${unit}`;
                return Number.isInteger(v) ? `${v}` : v.toFixed(2);
              };

              return (
                <ParameterSlider
                  key={key}
                  label={formatParamLabel(key)}
                  value={Number(currentValue)}
                  defaultValue={Number(schema.default)}
                  min={min}
                  max={max}
                  step={step}
                  isInt={schema.type === 'int'}
                  disabled={disabled}
                  format={formatVal}
                  keyframe={keyframeBinding(key)}
                  onChange={(val) => {
                    const parsed = schema.type === 'int' ? Math.round(val) : val;
                    updatePassParam(selectedPass.instanceId, key, parsed);
                    if (onParamChange) onParamChange(key, parsed);
                  }}
                />
              );
            }

            if (schema.type === 'boolean') {
              const isChecked = Boolean(currentValue);
              return (
                <div key={key} className="flex h-7 items-center justify-between text-control">
                  <span className="text-default">{formatParamLabel(key)}</span>
                  <button
                    type="button"
                    role="switch"
                    disabled={disabled}
                    aria-checked={isChecked}
                    aria-label={formatParamLabel(key)}
                    onClick={() => {
                      if (disabled) return;
                      const nextVal = !isChecked;
                      updatePassParam(selectedPass.instanceId, key, nextVal);
                      if (onParamChange) onParamChange(key, nextVal);
                    }}
                    className={`flex h-5 w-9 items-center border border-hairline px-0.5 transition-colors ${
                      disabled ? 'opacity-50 cursor-not-allowed' : ''
                    } ${
                      isChecked ? 'bg-active text-highlight' : 'bg-base text-dim'
                    }`}
                  >
                    <span
                      className={`h-3.5 w-3.5 transition-transform ${
                        isChecked ? 'translate-x-4 bg-highlight' : 'translate-x-0 bg-dim'
                      }`}
                    />
                  </button>
                </div>
              );
            }

            if (schema.type === 'select') {
              return (
                <label key={key} className="flex h-7 items-center justify-between text-control text-default">
                  <span>{formatParamLabel(key)}</span>
                  <select
                    disabled={disabled}
                    value={String(currentValue)}
                    onChange={(e) => {
                      updatePassParam(selectedPass.instanceId, key, e.target.value);
                      if (onParamChange) onParamChange(key, e.target.value);
                    }}
                    className="h-7 border border-hairline bg-raised px-2 text-control text-highlight hover:bg-active disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {schema.options?.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
              );
            }

            return null;
          })}

        {definition?.parameters.palette && (
          <div className="flex flex-col gap-1.5 border-t border-hairline pt-2.5">
            <div className="flex items-center justify-between text-control text-default">
              <span>retro palette</span>
              <button
                type="button"
                onClick={() => updatePassParam(selectedPass.instanceId, 'palette', 'none')}
                className="text-[10px] uppercase tracking-wider text-dim hover:text-highlight"
              >
                clear
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {RETRO_PALETTE_LIST.map((palette) => {
                const active = String(selectedPass.parameters.palette ?? 'none') === palette.id;
                return (
                  <button
                    key={palette.id}
                    type="button"
                    onClick={() =>
                      updatePassParam(selectedPass.instanceId, 'palette', palette.id)
                    }
                    aria-pressed={active}
                    title={palette.label}
                    className={`flex h-7 flex-col justify-center gap-0.5 border px-1 transition-colors ${
                      active
                        ? 'border-highlight bg-active'
                        : 'border-hairline bg-raised hover:border-border-strong'
                    }`}
                  >
                    <span className="flex h-2 w-full">
                      {palette.colors.slice(0, 6).map((color) => (
                        <span
                          key={color}
                          className="h-full flex-1"
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </span>
                    <span className="truncate text-[9px] uppercase tracking-wider text-dim">
                      {palette.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {selectedPass.effectId === 'ascii' && (
          <div className="flex flex-col gap-2 border-t border-hairline pt-2.5">
            <label className="flex h-7 items-center justify-between text-control text-default">
              <span>glyph ramp</span>
              <select
                value={ascii.rampPreset}
                onChange={(e) =>
                  updateAscii({ rampPreset: e.target.value as RampPreset, customChars: '' })
                }
                className="h-7 border border-hairline bg-raised px-2 text-control text-highlight hover:bg-active"
              >
                <option value="standard">standard</option>
                {CHAR_PRESET_LIST.filter((p) => p.id !== 'standard').map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex h-7 items-center justify-between gap-2 text-control text-default">
              <span className="shrink-0">custom ramp</span>
              <input
                type="text"
                value={ascii.customChars}
                placeholder="uses preset"
                onChange={(e) => updateAscii({ customChars: e.target.value })}
                className="h-7 w-32 border border-hairline bg-raised px-2 text-control text-highlight placeholder:text-dim hover:bg-active"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
