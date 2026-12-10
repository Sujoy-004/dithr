/** Preset Sharing Tests — 04-03: VersionedPresetEnvelope_v1, legacy compat, #recipe= round-trip, 4096 ceiling, sanitization. */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import LZString from 'lz-string';
import {
  MAX_RECIPE_URL_LENGTH,
  MAX_DECOMPRESSED_BYTES,
  MAX_CUSTOM_CHARS_LENGTH,
  serializePresetsEnvelope,
  extractPresetCandidates,
  sanitizeAndNormalizePreset,
  encodeRecipeUrl,
  decodeRecipeFromHash,
} from '../services/presetSharing';
import { BUILTIN_STUDIO_PRESETS } from '../store/studioPresets';
import { getEffectDefinition } from '../engine/registry/index';
import { DEFAULT_TONE, DEFAULT_ASCII, DEFAULT_PROCESSING, DEFAULT_POST_PROCESSING } from '../store/defaults';
import type { StudioPreset } from '../types/studio';
import { useStudioStore } from '../store/useStudioStore';
import PresetsPanel from '../components/panels/PresetsPanel';
import { downloadText } from '../export/download';

const hoisted = vi.hoisted(() => ({ forceExceed: false }));

vi.mock('../export/download', () => ({
  downloadText: vi.fn(),
  downloadBlob: vi.fn(),
}));

vi.mock('../services/presetSharing', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    encodeRecipeUrl: (...args: any[]) =>
      hoisted.forceExceed
        ? { ok: false, url: 'https://x.test/studio/#recipe=big', length: 5000, exceedsLimit: true }
        : actual.encodeRecipeUrl(...args),
  };
});

function makePreset(overrides: Partial<StudioPreset> = {}): StudioPreset {
  const builtin = structuredClone(BUILTIN_STUDIO_PRESETS[0]);
  return {
    ...builtin,
    id: 'custom-test-1',
    name: 'Test Look',
    builtIn: false,
    ascii: { ...builtin.ascii, rampPreset: 'detailed', customChars: ' .:-=+*#%@' },
    ...overrides,
  };
}

describe('serializePresetsEnvelope / extractPresetCandidates', () => {
  it('wraps presets in a versioned envelope and strips builtIn', () => {
    const json = serializePresetsEnvelope([makePreset({ builtIn: true })]);
    const parsed = JSON.parse(json);
    expect(parsed.schema).toBe('dithr-preset');
    expect(parsed.version).toBe(1);
    expect(typeof parsed.exportedAt).toBe('string');
    expect(parsed.presets).toHaveLength(1);
    expect(parsed.presets[0].builtIn).toBeUndefined();
    expect(parsed.presets[0].name).toBe('Test Look');
    expect(extractPresetCandidates(json)).toHaveLength(1);
  });

  it('supports legacy bare StudioPreset[] and single preset objects (D-10)', () => {
    const legacy = JSON.stringify([makePreset()]);
    expect(extractPresetCandidates(legacy)).toHaveLength(1);
    const single = JSON.stringify(makePreset());
    const cands = extractPresetCandidates(single);
    expect(cands).toHaveLength(1);
    expect((cands[0] as any).name).toBe('Test Look');
  });

  it('returns [] for unsupported version and malformed JSON', () => {
    expect(extractPresetCandidates(JSON.stringify({ schema: 'dithr-preset', version: 99, presets: [makePreset()] }))).toEqual([]);
    expect(extractPresetCandidates('not json')).toEqual([]);
    expect(extractPresetCandidates('{"foo":"bar"}')).toEqual([]);
  });
});

describe('sanitizeAndNormalizePreset security', () => {
  it('strips __proto__ pollution and never copies dangerous keys', () => {
    const malicious = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"x":1},"id":"evil","name":"Evil","stack":[],"tone":{},"ascii":{},"processing":{},"postProcessing":{}}'
    );
    const clean = sanitizeAndNormalizePreset(malicious);
    expect(({} as any).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(clean, 'constructor')).toBe(false);
    expect(clean.name).toBe('Evil');
  });

  it('canonicalizes vhs -> crtVhs, skips unknown effects, clamps intensity', () => {
    const preset = makePreset({
      stack: [
        { effectId: 'vhs', enabled: true, intensity: 5, blendMode: 'normal', parameters: {} },
        { effectId: 'definitely-not-an-effect', enabled: true, intensity: 1, blendMode: 'normal' as any, parameters: {} },
        { effectId: 'vhs', enabled: true, intensity: -2, blendMode: 'bogus' as any, parameters: {} },
      ] as any,
    });
    const clean = sanitizeAndNormalizePreset(preset);
    expect(clean.stack).toHaveLength(2);
    expect(clean.stack[0].effectId).toBe('crtVhs');
    expect(clean.stack[0].intensity).toBe(1);
    expect(clean.stack[1].intensity).toBe(0);
    expect(clean.stack[1].blendMode).toBe('normal');
  });

  it('clamps numeric parameters to registry schema range', () => {
    const builtin = BUILTIN_STUDIO_PRESETS[0];
    const firstEffect = builtin.stack[0]?.effectId;
    const def = firstEffect ? getEffectDefinition(firstEffect) : undefined;
    expect(def).toBeDefined();
    const numericKey = Object.entries(def!.parameters).find(
      ([, s]) => typeof s.default === 'number' && s.min !== undefined && s.max !== undefined
    )?.[0];
    expect(numericKey).toBeDefined();

    const preset = makePreset({
      stack: [
        {
          effectId: firstEffect!,
          enabled: true,
          intensity: 1,
          blendMode: 'normal',
          parameters: { [numericKey!]: 99999 },
        },
      ] as any,
    });
    const clean = sanitizeAndNormalizePreset(preset);
    const schema = def!.parameters[numericKey!];
    expect(clean.stack[0].parameters[numericKey!]).toBe(schema.max);
  });

  it('clamps customChars, validates rampPreset/studioTheme, truncates stack', () => {
    const preset = makePreset({
      ascii: { ...DEFAULT_ASCII, rampPreset: 'bogus' as any, customChars: 'x'.repeat(400) },
      studioTheme: 'bogus-theme' as any,
      stack: Array.from({ length: 40 }, (_, i) => ({
        effectId: BUILTIN_STUDIO_PRESETS[0].stack[0]?.effectId ?? 'crtVhs',
        enabled: true,
        intensity: 1,
        blendMode: 'normal' as any,
        parameters: {},
        _i: i,
      })) as any,
    });
    const clean = sanitizeAndNormalizePreset(preset);
    expect(clean.ascii.customChars.length).toBeLessThanOrEqual(MAX_CUSTOM_CHARS_LENGTH);
    expect(clean.ascii.rampPreset).toBe(DEFAULT_ASCII.rampPreset);
    expect(clean.studioTheme).toBeUndefined();
    expect(clean.stack.length).toBeLessThanOrEqual(32);
  });

  it('fills defaults for missing sections', () => {
    const clean = sanitizeAndNormalizePreset({ name: 'Bare', stack: [] } as any);
    expect(clean.tone).toEqual(DEFAULT_TONE);
    expect(clean.processing).toEqual(DEFAULT_PROCESSING);
    expect(clean.postProcessing.bloom).toEqual(DEFAULT_POST_PROCESSING.bloom);
  });
});

describe('encodeRecipeUrl / decodeRecipeFromHash', () => {
  it('round-trips visual settings with /studio/#recipe= trailing slash and no media fields', () => {
    const preset = makePreset();
    const result = encodeRecipeUrl(preset, 'https://dithr.example.com');
    expect(result.ok).toBe(true);
    expect(result.exceedsLimit).toBe(false);
    expect(result.url.startsWith('https://dithr.example.com/studio/#recipe=')).toBe(true);
    expect(result.length).toBe(result.url.length);

    const hash = result.url.slice(result.url.indexOf('#'));
    const decoded = decodeRecipeFromHash(hash);
    expect(decoded).not.toBeNull();
    // Sanitization fills registry default parameters; original values must be preserved verbatim.
    expect(decoded!.stack).toHaveLength(preset.stack.length);
    decoded!.stack.forEach((pass, i) => {
      expect(pass.effectId).toBe(preset.stack[i].effectId);
      expect(pass.enabled).toBe(preset.stack[i].enabled);
      expect(pass.intensity).toBe(preset.stack[i].intensity);
      expect(pass.blendMode).toBe(preset.stack[i].blendMode);
      for (const [k, v] of Object.entries(preset.stack[i].parameters)) {
        expect(pass.parameters[k]).toBe(v);
      }
    });
    expect(decoded!.tone).toEqual(preset.tone);
    expect(decoded!.ascii.rampPreset).toBe('detailed');
    expect(decoded!.ascii.customChars).toBe(' .:-=+*#%@');
    expect(decoded!.processing).toEqual(preset.processing);
    expect(decoded!.postProcessing).toEqual(preset.postProcessing);
    expect(decoded!.studioTheme).toBe(preset.studioTheme);

    const token = hash.slice('#recipe='.length);
    const payload = JSON.parse(LZString.decompressFromEncodedURIComponent(token) as string);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('mediaId');
    expect(serialized).not.toContain('"layers"');
    expect(serialized).not.toContain('timeline');
    expect(payload.presets[0].builtIn).toBeUndefined();
  });

  it('empty effect stack [] encodes and decodes cleanly', () => {
    const preset = makePreset({ stack: [] });
    const result = encodeRecipeUrl(preset, 'https://x.test');
    const decoded = decodeRecipeFromHash(result.url.slice(result.url.indexOf('#')));
    expect(decoded).not.toBeNull();
    expect(decoded!.stack).toEqual([]);
  });

  it('empty and corrupt hashes return null safely', () => {
    expect(decodeRecipeFromHash('')).toBeNull();
    expect(decodeRecipeFromHash('#recipe=')).toBeNull();
    expect(decodeRecipeFromHash('#recipe=!!!corrupt')).toBeNull();
  });

  it('enforces MAX_RECIPE_URL_LENGTH=4096 and rejects oversized decompressed payloads', () => {
    expect(MAX_RECIPE_URL_LENGTH).toBe(4096);
    const small = encodeRecipeUrl(makePreset(), 'https://x.test', 64);
    expect(small.ok).toBe(false);
    expect(small.exceedsLimit).toBe(true);
    expect(small.length).toBeGreaterThan(64);

    const huge = LZString.compressToEncodedURIComponent('x'.repeat(MAX_DECOMPRESSED_BYTES + 1));
    expect(decodeRecipeFromHash('#recipe=' + huge)).toBeNull();
  });
});

describe('04-03 Task 3 store + PresetsPanel', () => {
  beforeEach(() => {
    hoisted.forceExceed = false;
    vi.mocked(downloadText).mockClear();
    localStorage.clear();
    useStudioStore.setState({
      customPresets: [],
      activePresetId: null,
      activeStack: [],
      layers: [
        {
          id: 'l1',
          name: 'Layer',
          mediaId: 'm1',
          mediaType: 'image',
          mediaName: 'art.png',
          mediaSource: { type: 'image', url: 'blob:live', mediaId: 'm1' },
          transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
          opacity: 1,
          blendMode: 'normal',
          visible: true,
          locked: false,
          stack: [],
        },
      ],
      activeLayerId: 'l1',
      mediaUrl: 'blob:live',
      mediaType: 'image',
      tracks: [{ id: 'trk1' }],
      timeline: { currentTimeMs: 0, durationMs: 5000, fps: 60, isLooping: true, tracks: [{ id: 'trk1' }] },
      tone: { ...DEFAULT_TONE },
      ascii: { ...DEFAULT_ASCII },
      processing: { ...DEFAULT_PROCESSING },
      postProcessing: structuredClone(DEFAULT_POST_PROCESSING),
    } as any);
  });

  it('applyRecipePreset preserves loaded media and timeline tracks (D-13)', () => {
    const preset = makePreset();
    useStudioStore.getState().applyRecipePreset(preset);
    const s = useStudioStore.getState();
    expect(s.layers[0].mediaId).toBe('m1');
    expect(s.layers[0].mediaSource?.url).toBe('blob:live');
    expect(s.mediaUrl).toBe('blob:live');
    expect(s.mediaType).toBe('image');
    expect(s.timeline.tracks).toEqual([{ id: 'trk1' }]);
    expect(s.activeStack).toHaveLength(preset.stack.length);
    expect(s.tone).toEqual(preset.tone);
    expect(s.layers[0].stack).toEqual(s.activeStack);
  });

  it('exportSinglePreset emits a versioned envelope for the current state', () => {
    const json = useStudioStore.getState().exportSinglePreset();
    const parsed = JSON.parse(json);
    expect(parsed.schema).toBe('dithr-preset');
    expect(parsed.version).toBe(1);
    expect(parsed.presets).toHaveLength(1);
  });

  it('invalid JSON import leaves existing customPresets unchanged', () => {
    const existing = [makePreset()];
    useStudioStore.setState({ customPresets: structuredClone(existing) } as any);
    const before = structuredClone(useStudioStore.getState().customPresets);
    expect(useStudioStore.getState().importCustomPresets('not valid json')).toBe(0);
    expect(useStudioStore.getState().importCustomPresets('{"foo":"bar"}')).toBe(0);
    expect(useStudioStore.getState().importCustomPresets('[]')).toBe(0);
    expect(useStudioStore.getState().customPresets).toEqual(before);
  });

  it('PresetsPanel Copy Recipe Link writes /studio/#recipe= to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(React.createElement(PresetsPanel));
    fireEvent.click(screen.getByRole('button', { name: /Copy Recipe Link/i }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/studio/#recipe='));
    // Review M-6: the success message only shows after the clipboard write resolves.
    expect(await screen.findByText('Copied recipe link')).toBeDefined();
  });

  it('oversized recipe shows the 4096 warning and one-click Export Preset JSON fallback', () => {
    hoisted.forceExceed = true;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(React.createElement(PresetsPanel));
    fireEvent.click(screen.getByRole('button', { name: /Copy Recipe Link/i }));

    const status = screen.getByRole('status');
    expect(within(status).getByText(/Recipe link exceeds 4096 characters/i)).toBeDefined();
    expect(writeText).not.toHaveBeenCalled();

    fireEvent.click(within(status).getByRole('button', { name: /Export Preset JSON/i }));
    expect(downloadText).toHaveBeenCalledWith(
      expect.stringContaining('"schema": "dithr-preset"'),
      expect.stringContaining('.json'),
      expect.anything()
    );
  });
});
