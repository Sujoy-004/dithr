import { useRef, useState } from 'react';
import { Download, Link2, Save, Trash2, Upload } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { BUILTIN_STUDIO_PRESETS } from '../../store/studioPresets';
import { downloadText } from '../../export/download';
import { encodeRecipeUrl, serializePresetsEnvelope } from '../../services/presetSharing';
import type { StudioPreset } from '../../types/studio';

/**
 * Grainrad-style Presets section: six built-in looks, user presets saved to
 * localStorage, and JSON import/export for sharing whole studio states.
 */
export default function PresetsPanel() {
  const activePresetId = useStudioStore((s) => s.activePresetId);
  const customPresets = useStudioStore((s) => s.customPresets);
  const applyBuiltInPreset = useStudioStore((s) => s.applyBuiltInPreset);
  const applyCustomPreset = useStudioStore((s) => s.applyCustomPreset);
  const saveCustomPreset = useStudioStore((s) => s.saveCustomPreset);
  const deleteCustomPreset = useStudioStore((s) => s.deleteCustomPreset);
  const importCustomPresets = useStudioStore((s) => s.importCustomPresets);
  const exportCustomPresets = useStudioStore((s) => s.exportCustomPresets);
  const exportSinglePreset = useStudioStore((s) => s.exportSinglePreset);

  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [recipeWarning, setRecipeWarning] = useState(false);
  const [recipePreset, setRecipePreset] = useState<StudioPreset | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 2400);
  };

  const handleSave = () => {
    const id = saveCustomPreset(name);
    setName('');
    flash(`Saved preset (${id.slice(0, 14)}…)`);
  };

  const handleExport = () => {
    downloadText(
      exportCustomPresets(),
      `dithr-presets-${Date.now()}.json`,
      'application/json;charset=utf-8'
    );
    flash('Exported presets JSON');
  };

  const handleCopyRecipe = async (preset: StudioPreset) => {
    // Review L-5: share links use the deployed base path; a root pathname
    // (dev/preview) falls back to the canonical '/studio/' mount. A pathname
    // naming a file (e.g. /studio/index.html, review NEW-2) resolves to its
    // directory; a bare mount segment (/studio) gains a trailing slash.
    const rawPath = window.location.pathname;
    const basePath =
      rawPath === '/'
        ? '/studio/'
        : rawPath.endsWith('/')
          ? rawPath
          : rawPath.slice(rawPath.lastIndexOf('/') + 1).includes('.')
            ? rawPath.slice(0, rawPath.lastIndexOf('/') + 1)
            : `${rawPath}/`;
    const result = encodeRecipeUrl(preset, window.location.origin, undefined, basePath);
    if (result.ok) {
      setRecipeWarning(false);
      setRecipePreset(null);
      try {
        // Review NEW-1: optional chaining would resolve silently (and flash
        // success) when the Clipboard API is absent — require it explicitly.
        if (!navigator.clipboard) throw new Error('Clipboard API unavailable');
        await navigator.clipboard.writeText(result.url);
        flash('Copied recipe link');
      } catch {
        flash('Clipboard unavailable — use Export Preset JSON instead');
      }
    } else {
      setRecipePreset(preset);
      setRecipeWarning(true);
      setMessage('');
    }
  };

  const handleCopyCurrentRecipe = () => {
    try {
      const envelope = JSON.parse(exportSinglePreset());
      const preset = envelope?.presets?.[0] as StudioPreset | undefined;
      if (preset) handleCopyRecipe(preset);
    } catch {
      setRecipeWarning(true);
    }
  };

  const handleExportSingle = (preset: StudioPreset) => {
    downloadText(
      serializePresetsEnvelope([preset]),
      `dithr-preset-${preset.id}.json`,
      'application/json;charset=utf-8'
    );
    flash('Exported preset JSON');
  };

  return (
    <div className="flex flex-col gap-2 px-4 pb-3">
      <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-dim">
        <span>Built-in</span>
        <span className="tabular-nums">{BUILTIN_STUDIO_PRESETS.length}</span>
      </div>
      <div className="grid grid-cols-2 gap-1">
        {BUILTIN_STUDIO_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyBuiltInPreset(preset.id)}
              aria-pressed={active}
              title={`Apply ${preset.name}`}
              className={`flex h-8 items-center justify-between gap-1 border px-2 text-control transition-colors ${
                active
                  ? 'border-highlight bg-active font-semibold text-max'
                  : 'border-hairline bg-raised text-default hover:border-border-strong hover:text-highlight'
              }`}
            >
              <span className="truncate">{preset.name}</span>
              {preset.studioTheme && (
                <span className="shrink-0 text-[9px] uppercase tracking-wider text-dim">
                  {preset.studioTheme}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-1 flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-dim">
        <span>Custom</span>
        <span className="tabular-nums">{customPresets.length}</span>
      </div>
      {customPresets.length === 0 ? (
        <p className="border border-dashed border-hairline px-2 py-2 text-[11px] leading-relaxed text-dim">
          No custom presets yet. Build a stack, then save it below.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {customPresets.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <div
                key={preset.id}
                className={`flex h-8 items-center gap-1 border px-2 text-control ${
                  active
                    ? 'border-highlight bg-active text-max'
                    : 'border-hairline bg-raised text-default'
                }`}
              >
                <button
                  type="button"
                  onClick={() => applyCustomPreset(preset.id)}
                  className="min-w-0 flex-1 truncate text-left hover:text-highlight"
                  title={`Apply ${preset.name}`}
                >
                  {preset.name}
                </button>
                <span className="shrink-0 tabular-nums text-[10px] text-dim">
                  {preset.stack.length}fx
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyRecipe(preset)}
                  aria-label={`Copy recipe link for ${preset.name}`}
                  title="Copy Recipe Link"
                  className="flex h-5 w-5 shrink-0 items-center justify-center text-dim hover:text-max"
                >
                  <Link2 size={11} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => handleExportSingle(preset)}
                  aria-label={`Export preset JSON for ${preset.name}`}
                  title="Export Preset JSON"
                  className="flex h-5 w-5 shrink-0 items-center justify-center text-dim hover:text-max"
                >
                  <Download size={11} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => deleteCustomPreset(preset.id)}
                  aria-label={`Delete preset ${preset.name}`}
                  title="Delete preset"
                  className="flex h-5 w-5 shrink-0 items-center justify-center text-dim hover:text-max"
                >
                  <Trash2 size={11} aria-hidden />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-1 flex items-center gap-1">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave();
          }}
          placeholder="Preset name"
          aria-label="New preset name"
          className="h-8 min-w-0 flex-1 border border-hairline bg-base px-2 text-control text-highlight placeholder:text-dim focus:border-border-strong focus:outline-none"
        />
        <button
          type="button"
          onClick={handleSave}
          title="Save current studio state as a preset"
          className="flex h-8 shrink-0 items-center gap-1 border border-hairline bg-raised px-2 text-control text-highlight hover:border-border-strong hover:bg-active"
        >
          <Save size={12} aria-hidden />
          <span>Save</span>
        </button>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={handleExport}
          aria-label="Export Preset JSON"
          className="flex h-7 flex-1 items-center justify-center gap-1 border border-hairline bg-raised text-[11px] text-default hover:border-border-strong hover:text-highlight"
        >
          <Download size={11} aria-hidden />
          <span>Export JSON</span>
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label="Import Preset JSON"
          className="flex h-7 flex-1 items-center justify-center gap-1 border border-hairline bg-raised text-[11px] text-default hover:border-border-strong hover:text-highlight"
        >
          <Upload size={11} aria-hidden />
          <span>Import JSON</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const count = importCustomPresets(await file.text());
            flash(count > 0 ? `Imported ${count} preset(s)` : 'No valid presets found in file');
          }}
        />
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={handleCopyCurrentRecipe}
          className="flex h-7 flex-1 items-center justify-center gap-1 border border-hairline bg-raised text-[11px] text-default hover:border-border-strong hover:text-highlight"
        >
          <Link2 size={11} aria-hidden />
          <span>Copy Recipe Link</span>
        </button>
      </div>

      {recipeWarning && recipePreset && (
        <div role="status" className="border border-hairline bg-raised px-2 py-2 text-[11px] leading-relaxed text-default">
          <p className="font-semibold text-highlight">Recipe link exceeds 4096 characters</p>
          <p className="mt-1 text-dim">
            This visual configuration is too large for a shareable URL. Select "Export Preset JSON" to share it as a portable .json file.
          </p>
          <button
            type="button"
            onClick={() => handleExportSingle(recipePreset)}
            className="mt-2 flex h-7 items-center justify-center gap-1 border border-hairline bg-base px-2 text-[11px] text-default hover:border-border-strong hover:text-highlight"
          >
            <Download size={11} aria-hidden />
            <span>Export Preset JSON</span>
          </button>
        </div>
      )}

      {message && (
        <div role="status" aria-live="polite" className="text-[11px] text-highlight">
          {message}
        </div>
      )}
    </div>
  );
}
