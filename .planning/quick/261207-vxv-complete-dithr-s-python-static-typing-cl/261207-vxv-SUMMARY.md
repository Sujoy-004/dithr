---
phase: quick
plan: 261207-vxv
subsystem: testing, typing
tags: [mypy, pylance, ruff, pytest, pytest-asyncio, schemathesis, typing]
dependency-graph:
  requires: []
  provides:
    - "Covariant Sequence typing for src.adaptive.apply_level()"
    - "Zero mypy --check-untyped-defs errors across all 9 target test files"
    - "Explicit asyncio_default_fixture_loop_scope = 'function' in pyproject.toml"
  affects:
    - src/adaptive.py
    - tests/
    - pyproject.toml
tech-stack:
  added: []
  patterns:
    - "Sequence[tuple[object, str]] for covariant lever sequences"
    - "TypedDict (_PopenState) for typed subprocess.Popen mock fixtures"
    - "Local FakeProc references (_audio_with_proc) instead of dereferencing Popen[bytes] | None for fake attributes"
    - "Explicit float fallback (0.0 if timeout is None else timeout) for subprocess.TimeoutExpired"
key-files:
  created: []
  modified:
    - src/adaptive.py
    - tests/test_adaptive.py
    - tests/test_startup_sync.py
    - tests/test_frame_reader.py
    - tests/test_cleanup.py
    - tests/test_smoothing.py
    - tests/test_tty_sink.py
    - tests/test_audio.py
    - tests/test_cancellation.py
    - tests/test_api_contract.py
    - pyproject.toml
decisions:
  - "Returned (player, proc) from _audio_with_proc() in tests/test_startup_sync.py so tests mutate proc._exited directly on FakeProc rather than dereferencing AudioPlayer._process (Popen[bytes] | None)."
  - "Included tests/test_api_contract.py direct schemathesis.checks imports in commit e4100f0 after verifying compatibility with schemathesis 4.35.1 and 12/12 passing tests."
  - "Added asyncio_default_fixture_loop_scope = 'function' to [tool.pytest.ini_options] in pyproject.toml, eliminating the pytest-asyncio 1.5.0 PytestDeprecationWarning."
metrics:
  completed_date: "2026-12-07"
status: complete
---

# Quick Task 261207-vxv: Python Static-Typing & Pylance Test Diagnostics Summary

Resolved all 28 `mypy --check-untyped-defs` errors and additional Pylance/Pyright diagnostics across `src/adaptive.py` and the 9 target test files without `# type: ignore` or broad `Any`, eliminated the `pytest-asyncio` deprecation warning, and committed the verified changes on branch `fix/pylance-test-diagnostics`.

## Branch & Commit

- **Branch:** `fix/pylance-test-diagnostics` (branched off `main`, not pushed)
- **Commit:** `e4100f0438d658b6245c70ef429cefeda0d8d2c2` (`e4100f0`) — `fix(types): resolve Python test diagnostics`
- **Files committed (11):** `pyproject.toml`, `src/adaptive.py`, `tests/test_adaptive.py`, `tests/test_api_contract.py`, `tests/test_audio.py`, `tests/test_cancellation.py`, `tests/test_cleanup.py`, `tests/test_frame_reader.py`, `tests/test_smoothing.py`, `tests/test_startup_sync.py`, `tests/test_tty_sink.py`

## Changes Implemented

1. **`src/adaptive.py` & `tests/test_adaptive.py`:**
   - Changed `apply_level(level: int, levers: Sequence[tuple[object, str]]) -> None` using `collections.abc.Sequence` for covariance.
   - Annotated `on: list[FrameClock] = []` and `off: list[FrameClock] = []` in `test_scheduling_is_identical_with_and_without_adaptive_quality()`.
2. **`tests/test_startup_sync.py`:**
   - Added `_audio_with_proc()` returning `(player, proc)` with `player._process = cast(subprocess.Popen[bytes], proc)` so tests mutate `proc._exited = True` directly on `FakeProc` rather than dereferencing `AudioPlayer._process`.
   - Replaced `class Capturing(real):` with `class Capturing(FrameSelector):`, typed `box: dict[str, DropStats] = {}`, and used `setattr(main_module, "FrameSelector", ...)` for monkeypatching.
   - Narrowed `pos = audio.media_position()` (`assert pos is not None and pos > 5.0`) and `expected = audio.media_position()` (`assert expected is not None`).
3. **`tests/test_cleanup.py`:**
   - Cast `HostileProc()` / `AlreadyGone()` to `subprocess.Popen[bytes]` when assigning to `player._process`, and `StuckThread()` to `threading.Thread` when assigning to `player._stats_thread`.
4. **`tests/test_frame_reader.py`:**
   - Updated `FakeFFmpegProc.wait(self, timeout: float | None = None)` to pass `0.0 if timeout is None else timeout` to `subprocess.TimeoutExpired`.
   - Narrowed `first.stderr_file` (`assert first.stderr_file is not None`) and `classify_decode_termination(TRUNCATED_TAIL)` (`assert reason is not None`) before attribute/membership checks.
   - Annotated `frames: list[bytes] = []` in `_decode_all()`.
5. **`tests/test_smoothing.py`:**
   - Narrowed `sm._prev` (`assert sm._prev is not None` before initial `len(sm._prev)` and after `sm.smooth(_gray(200, size))`), and narrowed `smoother._blend_rows` and `smoother._blend_table` before indexing/len.
6. **`tests/test_tty_sink.py`:**
   - Captured `size = src.main._tty_output_size(Config(), aspect)`, asserted `size is not None`, and unpacked `cols, rows = size`.
7. **`tests/test_audio.py`:**
   - Replaced untyped `state` dict in `fake_popen()` with `_PopenState(TypedDict)` (`calls: list[tuple[Sequence[str], dict[str, object]]]`, `proc: FakeProc`).
   - Updated `_wait(timeout: float | None = None) -> int` in `test_kill_after_timeout()` to pass `0.0 if timeout is None else timeout` to `subprocess.TimeoutExpired`.
8. **`tests/test_cancellation.py`:**
   - Added `assert parent.stdout is not None` before `parent.stdout.readline()`.
9. **`tests/test_api_contract.py`:**
   - Verified pre-existing working-tree change importing `status_code_conformance`, `content_type_conformance`, and `response_schema_conformance` directly from `schemathesis.checks` (compatible with `schemathesis 4.35.1` and `schemathesis>=3.30`).
10. **`pyproject.toml`:**
    - Added `asyncio_default_fixture_loop_scope = "function"` under `[tool.pytest.ini_options]`, eliminating the `pytest-asyncio 1.5.0` `PytestDeprecationWarning`.

## Validation Results

All commands run with `C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe` (Python 3.13, `pytest 9.2.0`, `pytest-asyncio 1.5.0`, `schemathesis 4.35.1`, `mypy 2.4.1`):

- `python -m ruff check src tests`:
  `All checks passed!` (exit code 0)
- `python -m mypy src`:
  `Success: no issues found in 23 source files` (exit code 0)
- `python -m mypy tests`:
  `Success: no issues found in 27 source files` (exit code 0)
- `python -m mypy --check-untyped-defs tests/test_adaptive.py tests/test_startup_sync.py tests/test_frame_reader.py tests/test_cleanup.py tests/test_smoothing.py tests/test_tty_sink.py tests/test_audio.py tests/test_cancellation.py tests/test_api_contract.py`:
  `Success: no issues found in 9 source files` (exit code 0)
- `python -m pytest -q`:
  `458 passed, 3 warnings in 9.81s` (exit code 0)
- `python -m pytest -q tests/test_api_contract.py`:
  `12 passed, 1 warning in 4.45s` (exit code 0)
- `python -m pip check`:
  `No broken requirements found.` (exit code 0)

## Remaining Warnings / Limitations

- **Upstream deprecation warnings (3 in full suite, 1 in `test_api_contract.py`):**
  - `fastapi/testclient.py:1: StarletteDeprecationWarning: Using httpx with starlette.testclient is deprecated; install httpx2 instead.`
  - `slowapi/extension.py:737: StarletteDeprecationWarning: 'HTTP_413_REQUEST_ENTITY_TOO_LARGE' is deprecated. Use 'HTTP_413_CONTENT_TOO_LARGE' instead.` (2 occurrences in `tests/test_ingress_security.py`)
  Left untouched per instructions (no package upgrades).
- **Pyright CLI:** `pyright` is not installed in the environment, so Pylance/Pyright-specific diagnostics (`_process._exited`, `TimeoutExpired` optional `timeout`, optional numeric comparisons, `schemathesis.checks` imports) were verified by code inspection alongside `mypy --check-untyped-defs`.

## Self-Check: PASSED

- All 11 modified files exist and are committed in `e4100f0` on `fix/pylance-test-diagnostics`.
- All 7 validation commands passed after final edits.
