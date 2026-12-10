/**
 * Portable preset sharing service (04-03, PERSIST-03/PERSIST-05, D-09..D-12).
 *
 * Serializes visual-only presets (stack, tone, ascii, processing,
 * postProcessing, optional studioTheme) into a versioned
 * { schema: 'dithr-preset', version: 1 } envelope, imports them back with
 * backwards compatibility for legacy bare StudioPreset[] exports, and
 * encodes a single preset into a zero-server #recipe= URL via lz-string.
 * Untrusted input is always rebuilt from an explicit allow-list — never
 * blindly spread — so __proto__/constructor/prototype keys cannot pollute
 * prototypes, unknown effects are skipped, and numeric uniforms clamp to
 * their registry schema ranges.
 */

import LZString from 'lz-string';
import type {
  BlendMode,
  RampPreset,
  StudioPreset,
  StudioTheme,
  VersionedPresetEnvelope_v1,
} from '../types/studio';
import {
  DEFAULT_ASCII,
  DEFAULT_POST_PROCESSING,
  DEFAULT_PROCESSING,
  DEFAULT_TONE,
  STUDIO_THEME_ORDER,
} from '../store/defaults';
import { getEffectDefinition } from '../engine/registry/index';

export const PRESET_SCHEMA_ID = 'dithr-preset' as const;
export const PRESET_SCHEMA_VERSION = 1 as const;
export const MAX_RECIPE_URL_LENGTH = 4096;
export const MAX_DECOMPRESSED_BYTES = 256 * 1024;
export const MAX_STACK_PASSES = 32;
export const MAX_CUSTOM_CHARS_LENGTH = 256;

const BLEND_MODES: readonly BlendMode[] = ['normal', 'multiply', 'screen', 'add'];
const RAMP_PRESETS: readonly RampPreset[] = [
  'standard', 'blocks', 'binary', 'detailed', 'minimal',
  'alphabetic', 'numeric', 'math', 'symbols', 'custom',
];

function canonicalizeEffectId(effectId: string): string {
  return effectId === 'vhs' ? 'crtVhs' : effectId;
}

function newPresetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `custom-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `custom-${Math.random().toString(36).slice(2, 9)}`;
}

export function isPresetLike(value: unknown): boolean {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as any).name === 'string' &&
    Array.isArray((value as any).stack)
  );
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * Per-field numeric ranges mirroring the UI slider bounds (review M-2), keyed
 * by dotted section path. Untrusted finite numbers outside a field's domain
 * are clamped rather than passed through to shader/UI consumers.
 */
const SECTION_NUMERIC_RANGES: Record<string, readonly [number, number]> = {
  'tone.brightness': [0, 2],
  'tone.contrast': [0, 2],
  'tone.saturation': [0, 2],
  'tone.hueRotation': [-180, 180],
  'tone.sharpness': [0, 1],
  'tone.gamma': [0.1, 3],
  'processing.brightnessMap': [0, 1],
  'processing.edgeEnhance': [0, 1],
  'processing.blur': [0, 1],
  'processing.quantizeColors': [0, 16],
  'ascii.cellScale': [1, 64],
  'ascii.charSpacing': [0, 64],
  'ascii.charAspect': [0.1, 2],
  'postProcessing.bloom.threshold': [0, 1],
  'postProcessing.bloom.intensity': [0, 2],
  'postProcessing.grain.intensity': [0, 1],
  'postProcessing.grain.size': [1, 8],
  'postProcessing.grain.speed': [0, 5],
  'postProcessing.chromatic.offset': [0, 12],
  'postProcessing.scanlines.opacity': [0, 1],
  'postProcessing.scanlines.spacing': [1, 12],
  'postProcessing.vignette.intensity': [0, 1],
  'postProcessing.vignette.radius': [0.1, 1],
  'postProcessing.crtCurve.amount': [0, 0.6],
  'postProcessing.phosphor.intensity': [0, 1],
};

/** Rebuild a settings section from the defaults' key set only (allow-list by construction). */
function sanitizeSection<T extends Record<string, any>>(
  defaults: T,
  raw: unknown,
  prefix = ''
): T {
  const source: Record<string, any> =
    raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const out: Record<string, any> = {};
  for (const [key, defVal] of Object.entries(defaults)) {
    const v = source[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof defVal === 'number') {
      const range = SECTION_NUMERIC_RANGES[path];
      out[key] = range
        ? clampNumber(v, defVal, range[0], range[1])
        : typeof v === 'number' && Number.isFinite(v)
          ? v
          : defVal;
    } else if (typeof defVal === 'boolean') {
      out[key] = typeof v === 'boolean' ? v : defVal;
    } else if (typeof defVal === 'string') {
      out[key] = typeof v === 'string' ? v : defVal;
    } else if (defVal && typeof defVal === 'object') {
      out[key] = sanitizeSection(defVal as Record<string, any>, v, path);
    } else {
      out[key] = defVal;
    }
  }
  return out as T;
}

function sanitizeStack(rawStack: unknown): StudioPreset['stack'] {
  if (!Array.isArray(rawStack)) return [];
  const out: StudioPreset['stack'] = [];
  for (const entry of rawStack.slice(0, MAX_STACK_PASSES)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, any>;
    const effectId = canonicalizeEffectId(String(e.effectId ?? ''));
    const def = effectId ? getEffectDefinition(effectId) : undefined;
    if (!def) continue; // skip unknown effectIds safely

    const rawParams: Record<string, any> =
      e.parameters && typeof e.parameters === 'object' ? e.parameters : {};
    const parameters: Record<string, number | boolean | string> = {};
    for (const [key, schema] of Object.entries(def.parameters)) {
      const raw = rawParams[key];
      if (typeof schema.default === 'number') {
        parameters[key] = clampNumber(
          raw,
          schema.default,
          schema.min ?? -Infinity,
          schema.max ?? Infinity
        );
      } else if (typeof schema.default === 'boolean') {
        parameters[key] = typeof raw === 'boolean' ? raw : schema.default;
      } else if (schema.options && Array.isArray(schema.options)) {
        parameters[key] =
          typeof raw === 'string' && schema.options.includes(raw) ? raw : schema.default;
      } else {
        parameters[key] = typeof raw === 'string' ? raw : schema.default;
      }
    }

    out.push({
      effectId,
      enabled: e.enabled !== false,
      intensity: clampNumber(e.intensity, 1, 0, 1),
      blendMode: BLEND_MODES.includes(e.blendMode) ? e.blendMode : 'normal',
      parameters,
    });
  }
  return out;
}

export function sanitizeAndNormalizePreset(value: unknown): StudioPreset {
  const v: Record<string, any> =
    value && typeof value === 'object' ? (value as Record<string, any>) : {};

  const ascii = sanitizeSection(DEFAULT_ASCII, v.ascii, 'ascii');
  if (!RAMP_PRESETS.includes(ascii.rampPreset)) {
    ascii.rampPreset = DEFAULT_ASCII.rampPreset;
  }
  ascii.customChars = String(ascii.customChars ?? '').slice(0, MAX_CUSTOM_CHARS_LENGTH);

  const studioTheme: StudioTheme | undefined = (STUDIO_THEME_ORDER as readonly string[]).includes(
    v.studioTheme
  )
    ? (v.studioTheme as StudioTheme)
    : undefined;

  return {
    id: typeof v.id === 'string' && v.id ? v.id : newPresetId(),
    name: String(typeof v.name === 'string' && v.name ? v.name : 'Untitled').slice(0, 120),
    builtIn: false,
    stack: sanitizeStack(v.stack),
    tone: sanitizeSection(DEFAULT_TONE, v.tone, 'tone'),
    ascii,
    processing: sanitizeSection(DEFAULT_PROCESSING, v.processing, 'processing'),
    postProcessing: sanitizeSection(DEFAULT_POST_PROCESSING, v.postProcessing, 'postProcessing'),
    ...(studioTheme ? { studioTheme } : {}),
  };
}

function stripBuiltIn(preset: StudioPreset): StudioPreset {
  const { builtIn: _builtIn, ...rest } = preset;
  return rest;
}

export function serializePresetsEnvelope(presets: StudioPreset[]): string {
  const envelope: VersionedPresetEnvelope_v1 = {
    schema: PRESET_SCHEMA_ID,
    version: PRESET_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    presets: presets.map(stripBuiltIn),
  };
  return JSON.stringify(envelope, null, 2);
}

export function extractPresetCandidates(rawJson: string): unknown[] {
  let parsed: any;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) return parsed; // legacy StudioPreset[] (D-10)
  if (parsed && typeof parsed === 'object') {
    if (
      parsed.schema === PRESET_SCHEMA_ID &&
      typeof parsed.version === 'number' &&
      parsed.version === PRESET_SCHEMA_VERSION &&
      Array.isArray(parsed.presets)
    ) {
      return parsed.presets;
    }
    if (isPresetLike(parsed)) return [parsed]; // single preset object
  }
  return [];
}

export interface RecipeEncodeResult {
  ok: boolean;
  url: string;
  length: number;
  exceedsLimit: boolean;
}

export function encodeRecipeUrl(
  preset: StudioPreset,
  origin: string,
  maxLength = MAX_RECIPE_URL_LENGTH,
  // Review L-5: callers pass the deployed base path (location.pathname);
  // the historical '/studio/' default keeps existing callers/tests intact.
  basePath = '/studio/'
): RecipeEncodeResult {
  const payload: VersionedPresetEnvelope_v1 = {
    schema: PRESET_SCHEMA_ID,
    version: PRESET_SCHEMA_VERSION,
    presets: [stripBuiltIn(sanitizeAndNormalizePreset(preset))],
  };
  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
  const strippedBase = String(basePath || '/').replace(/^\/+|\/+$/g, '');
  const normalizedBase = strippedBase ? `/${strippedBase}/` : '/';
  const url = `${String(origin).replace(/\/+$/, '')}${normalizedBase}#recipe=${compressed}`;
  return {
    ok: url.length <= maxLength,
    url,
    length: url.length,
    exceedsLimit: url.length > maxLength,
  };
}

export function decodeRecipeFromHash(hash: string): StudioPreset | null {
  if (!hash) return null;
  const token = hash.startsWith('#recipe=')
    ? hash.slice('#recipe='.length)
    : hash.startsWith('#')
      ? hash.slice(1)
      : hash;
  if (!token) return null;
  // Bound compressed size before decompression (review H-2): the encoded
  // token length is a cheap ceiling on payload size; the post-decompress
  // check below remains the authoritative guard.
  if (token.length > MAX_DECOMPRESSED_BYTES) return null;

  let decompressed: string | null;
  try {
    decompressed = LZString.decompressFromEncodedURIComponent(token) as string | null;
  } catch {
    return null;
  }
  if (!decompressed || typeof decompressed !== 'string') return null;
  if (decompressed.length > MAX_DECOMPRESSED_BYTES) return null;

  const candidates = extractPresetCandidates(decompressed);
  const first = candidates.find(isPresetLike);
  if (!first) return null;
  return sanitizeAndNormalizePreset(first);
}
