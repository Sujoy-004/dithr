---
phase: 04-local-project-library-portable-sharing
plan: 03
subsystem: local-project-library
tags: [preset-sharing, lz-string, json-export, zustand, vitest, rtl]
requires:
  - phase: 04-local-project-library-portable-sharing
    provides: Plan 04-01 project identity + Plan 04-02 debounced autosave/recovery baseline so recipes apply over durable hydrated media
provides:
  - VersionedPresetEnvelope_v1 ({ schema: 'dithr-preset', version: 1 }) JSON export covering visual settings only — zero media, layers, or timelines (D-09)
  - presetSharing service with prototype-pollution-safe allow-list sanitization, registry-range parameter clamping, and legacy StudioPreset[] backwards compatibility (D-10, T-04-07/08/09)
  - Zero-server #recipe= URL sharing via lz-string with 4096-char ceiling and one-click Export Preset JSON fallback (D-11/D-12)
  - Store integration (exportSinglePreset, applyRecipePreset visual-only application) and PresetsPanel Copy Recipe Link + per-preset share/export triggers
  - App #recipe= hydration on startup (after media hydration) and hashchange, with the UI-SPEC corrupt-link banner (D-13)
affects:
  - v2.1 deferred PERSIST-04/PERSIST-06 (out of scope)
tech-stack:
  added: ["lz-string@^1.5.0 (direct dependency, user-approved at the Task 1 blocking-human checkpoint)"]
  patterns:
    - Untrusted presets rebuilt from defaults key sets + registry schemas; unknown effects skipped, out-of-range uniforms clamped
    - Recipe application is visual-only: stack/tone/ascii/processing/studioTheme change, mediaId/mediaSource/mediaUrl/timeline never touched
    - Oversized recipes degrade to JSON export instead of failing silently
key-files:
  created:
    - web/src/services/presetSharing.ts
    - web/src/tests/presetSharing.test.ts
  modified:
    - web/package.json
    - web/package-lock.json
    - web/src/types/studio.ts
    - web/src/store/useStudioStore.ts
    - web/src/components/panels/PresetsPanel.tsx
    - web/src/App.tsx
    - web/src/tests/grainradTransform.test.ts
key-decisions:
  - "lz-string@1.5.0 promoted to a direct dependency after explicit user approval at the blocking-human checkpoint (already present transitively; deprecated:false, no postinstall)"
  - "Envelope version gate is version <= 1; future versions import as zero presets rather than partial data (D-10)"
  - "MAX_DECOMPRESSED_BYTES (256 KiB) checked before JSON.parse so hostile #recipe= payloads cannot force oversized parses (T-04-09)"
  - "applyRecipePreset sanitizes then materializes through the same stack materializer as built-in/custom presets, preserving loaded media/timeline by construction (D-13)"
patterns-established:
  - "Sanitize at the trust boundary (presetSharing.sanitizeAndNormalizePreset) and reuse it in import, decode, and recipe application"
  - "4096-char ceiling measured on the full ASCII URL in UTF-16 code units; exceedance surfaces the UI-SPEC fallback notice with one-click JSON export"
requirements-completed: [PERSIST-03, PERSIST-05]
coverage:
  - id: 1
    description: "Envelope serialization, legacy/single-object extraction, unsupported-version rejection, pollution stripping, clamping, customChars/ramp/theme validation (Task 2 tests)"
    verification:
      - path: "web/src/tests/presetSharing.test.ts"
        kind: unit
        status: pass
        evidence: "12/12 Task 2 tests passed (--pool=threads)"
  - id: 2
    description: "#recipe= round-trip, empty-stack edge, corrupt/empty/null handling, 4096 ceiling, oversized-decompressed rejection"
    verification:
      - path: "web/src/tests/presetSharing.test.ts"
        kind: unit
        status: pass
        evidence: "round-trip + guard tests passed within the 12/12 Task 2 run"
  - id: 3
    description: "applyRecipePreset media/timeline preservation, exportSinglePreset envelope, invalid-import invariance, PresetsPanel clipboard + fallback download"
    verification:
      - path: "web/src/tests/presetSharing.test.ts"
        kind: unit
        status: pass
        evidence: "17/17 passed (12 codec/sanitize + 5 store/RTL Task 3 tests)"
      - path: "web/src/tests/grainradTransform.test.ts"
        kind: unit
        status: pass
        evidence: "15/15 passed incl. envelope export assertions + legacy bare-array import"
      - path: "web/package.json (build)"
        kind: build
        status: pass
        evidence: "tsc --noEmit && vite build exit 0"
duration: inline execution (see Deviations)
completed: 2026-12-10
status: complete
actuals:
  commits: 2
  plan_head_before: 2c598ee
  plan_head_after: 3589eaf
---

# Plan 04-03 Summary

**Versioned standalone JSON presets (dithr-preset v1, backwards-compatible with legacy exports) and zero-server compressed #recipe= URL sharing with a 4096-character ceiling and one-click JSON fallback (PERSIST-03/PERSIST-05).**

## What Was Built

- **Checkpoint (approved by user 2026-12-10):** lz-string@^1.5.0 verified and promoted to a direct dependency (installed 1.5.0).
- **Task 2 (fd4c470):** VersionedPresetEnvelope_v1 type and the presetSharing service — allow-list sanitization (unknown effects skipped, vhs canonicalized to crtVhs, intensity/parameter clamping to registry schemas, customChars <= 256, stack <= 32 passes, ramp/theme enum validation), envelope serialization stripping builtIn, backwards-compatible extraction (envelope / legacy array / single object; future versions and malformed JSON yield empty), and the lz-string codec with MAX_RECIPE_URL_LENGTH = 4096 and MAX_DECOMPRESSED_BYTES = 256 KiB guards. 12 tests pass.
- **Task 3 (3589eaf):** Store wiring (exportCustomPresets emits the envelope, exportSinglePreset, backwards-compatible idempotent importCustomPresets via the shared sanitizer, visual-only applyRecipePreset that never touches media or timeline), PresetsPanel sharing row (Copy Recipe Link, per-preset copy/export icon buttons with aria-label + title, exact 4096 fallback notice with one-click Export Preset JSON, updated import-failure copy), and App #recipe= hydration after startup media hydration plus hashchange, with the exact corrupt-link banner. grainradTransform envelope/legacy assertions updated; 17 presetSharing tests pass.

## Deviations from Plan

- **Inline execution** (same justification as 04-02): repeated subagent context exhaustion on this phase; tasks executed sequentially inline with atomic commits.
- **4096 fallback UI test** forces the exceedance branch via a conditional encodeRecipeUrl mock (real codec retained otherwise) because natural payloads after sanitization clamps are difficult to push past 4096 chars deterministically; the ceiling itself is unit-tested directly against the real codec with a small maxLength.
- encodeRecipeUrl sanitizes the preset before encoding (defense in depth beyond the plan text).

## Known Issues

None blocking. Sandbox note: evidence uses --pool=threads (forks pool spawn EPERM in this environment); npm install required one escalated retry for user-cache writes, completed at lz-string 1.5.0.

## Self-Check: PASSED

- Task 2: presetSharing 12/12, build exit 0.
- Task 3: presetSharing 17/17 + grainradTransform 15/15, build exit 0.
