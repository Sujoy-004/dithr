---
phase: quick
plan: 261207-vxv
type: execute
wave: 1
depends_on: []
files_modified:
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
autonomous: true
requirements: []
must_haves:
  truths:
    - "src/adaptive.py accepts any Sequence[tuple[object, str]] in apply_level() without breaking callers"
    - "All 9 target test files pass mypy --check-untyped-defs with 0 errors"
    - "ruff check src tests, mypy src, mypy tests, and full pytest suite pass with 0 failures"
    - "All verified fixes are committed on branch fix/pylance-test-diagnostics without weakening rules or disabling checks"
  artifacts:
    - path: "src/adaptive.py"
      provides: "Covariant Sequence typing for apply_level()"
    - path: "pyproject.toml"
      provides: "Explicit asyncio_default_fixture_loop_scope if compatible with installed pytest-asyncio"
  key_links:
    - from: "tests/test_adaptive.py"
      to: "src/adaptive.py"
      via: "apply_level(level, levers)"
---

<objective>
Resolve all remaining Python static-typing / Pylance diagnostics across `src/adaptive.py` and the 9 target test files (`tests/test_adaptive.py`, `tests/test_startup_sync.py`, `tests/test_frame_reader.py`, `tests/test_cleanup.py`, `tests/test_smoothing.py`, `tests/test_tty_sink.py`, `tests/test_audio.py`, `tests/test_cancellation.py`, `tests/test_api_contract.py`), review pytest deprecation warnings, validate the full suite, and commit cleanly on `fix/pylance-test-diagnostics`.

Purpose: Eliminate real type mismatches, optional-dereference hazards, and untyped test containers without blanket `# type: ignore`, broad `Any`, or weakened rules.
Output: Clean `mypy --check-untyped-defs`, `mypy src`, `mypy tests`, `ruff check src tests`, and `pytest -q` on branch `fix/pylance-test-diagnostics`.
</objective>

<context>
@.planning/STATE.md
@GEMINI.md
@pyproject.toml
</context>

<tasks>

<task type="auto">
  <name>Task 1: Create branch and fix typing in src/adaptive.py and test_adaptive/startup_sync/cleanup/frame_reader</name>
  <files>src/adaptive.py, tests/test_adaptive.py, tests/test_startup_sync.py, tests/test_cleanup.py, tests/test_frame_reader.py</files>
  <action>
1. Create and switch to branch `fix/pylance-test-diagnostics` from current `main` (carrying the uncommitted `tests/test_api_contract.py` working tree change): `git checkout -b fix/pylance-test-diagnostics`.
2. In `src/adaptive.py`: import `Sequence` from `collections.abc` and change `apply_level(level: int, levers: list[tuple[object, str]]) -> None` to `apply_level(level: int, levers: Sequence[tuple[object, str]]) -> None`.
3. In `tests/test_adaptive.py`: annotate `on: list[FakeTime] = []` and `off: list[FakeTime] = []` (matching `_drive_loop`'s `clock_out` element type) around line 448.
4. In `tests/test_startup_sync.py`:
   - In `_audio()`, import `cast` from `typing` and `subprocess` if needed, and assign `player._process = cast(subprocess.Popen[bytes], FakeProc(...))`.
   - In `_play()`, define `class Capturing(FrameSelector):` directly instead of `class Capturing(real):`, keep `real = FrameSelector` for restoration, and use `setattr(main_module, "FrameSelector", Capturing)` / `setattr(main_module, "FrameSelector", real)` in `try...finally` instead of direct class attribute assignment.
   - Check for any other optional dereferences or numeric comparison diagnostics in `tests/test_startup_sync.py` and narrow them cleanly.
5. In `tests/test_cleanup.py`: import `cast` from `typing` and `threading`, and cast `HostileProc()` / `AlreadyGone()` to `subprocess.Popen[bytes]` when assigning to `player._process`, and `StuckThread()` to `threading.Thread` when assigning to `player._stats_thread` (lines 107, 135, 152, 153).
6. In `tests/test_frame_reader.py`:
   - Narrow `first.stderr_file` with `assert first.stderr_file is not None` before `assert first.stderr_file.closed` (line 331).
   - Narrow `reason = classify_decode_termination(...)` with `assert reason is not None` before `reason in message` / `reason in str(excinfo.value)` (lines 443 and 540).
   - Annotate `frames: list[bytes] = []` in `_decode_all` (line 601).
  </action>
  <verify>
    <automated>C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe -m mypy --check-untyped-defs tests/test_adaptive.py tests/test_startup_sync.py tests/test_cleanup.py tests/test_frame_reader.py</automated>
  </verify>
  <done>Zero mypy errors in src/adaptive.py, tests/test_adaptive.py, tests/test_startup_sync.py, tests/test_cleanup.py, and tests/test_frame_reader.py.</done>
</task>

<task type="auto">
  <name>Task 2: Fix typing in test_smoothing/tty_sink/audio/cancellation, verify test_api_contract.py, and review pytest warnings</name>
  <files>tests/test_smoothing.py, tests/test_tty_sink.py, tests/test_audio.py, tests/test_cancellation.py, tests/test_api_contract.py, pyproject.toml</files>
  <action>
1. In `tests/test_smoothing.py`:
   - In `test_smoothing_state_stays_bounded()`, add `assert sm._prev is not None` before `len(sm._prev)` (lines 298-302).
   - In `test_blend_rows_are_a_view_of_the_same_table()`, add `assert smoother._blend_rows is not None` and `assert smoother._blend_table is not None` before `len(smoother._blend_rows)` and slicing `smoother._blend_table[...]` (lines 406-410).
2. In `tests/test_tty_sink.py`:
   - In `test_tty_sizing_respects_terminal_bounds()`, capture `size = src.main._tty_output_size(Config(), aspect)`, assert `size is not None`, and unpack `cols, rows = size` (line 175).
3. In `tests/test_audio.py`:
   - In `fake_popen()`, replace the untyped `state = {"calls": [], "proc": FakeProc()}` dict with a small `TypedDict` (e.g. `_PopenState`) or typed `calls: list[tuple[object, dict[str, object]]] = []` so `state["calls"].append(...)` and `state["proc"]` are strictly typed without `Any`.
4. In `tests/test_cancellation.py`:
   - In `test_terminate_job_process_tree_recursive()`, add `assert parent.stdout is not None` before `parent.stdout.readline()` (line 64).
5. Verify `tests/test_api_contract.py` (which already has direct `from schemathesis.checks import ...` imports in the working tree) against `schemathesis>=3.30` by running `pytest -q tests/test_api_contract.py` and `mypy --check-untyped-defs tests/test_api_contract.py`.
6. Check the installed `pytest-asyncio` version in `C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe`; if `asyncio_default_fixture_loop_scope = "function"` in `[tool.pytest.ini_options]` in `pyproject.toml` is supported and removes the `PytestDeprecationWarning` cleanly without altering async test behavior, add it. Leave Starlette/SlowAPI upstream warnings untouched (no package upgrades).
  </action>
  <verify>
    <automated>C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe -m mypy --check-untyped-defs tests/test_smoothing.py tests/test_tty_sink.py tests/test_audio.py tests/test_cancellation.py tests/test_api_contract.py</automated>
  </verify>
  <done>Zero mypy errors in the remaining 5 test files, test_api_contract.py verified passing, and pytest-asyncio loop scope warning addressed if safe.</done>
</task>

<task type="auto">
  <name>Task 3: Run full validation suite and commit verified fixes on fix/pylance-test-diagnostics</name>
  <files>src/adaptive.py, tests/test_adaptive.py, tests/test_startup_sync.py, tests/test_frame_reader.py, tests/test_cleanup.py, tests/test_smoothing.py, tests/test_tty_sink.py, tests/test_audio.py, tests/test_cancellation.py, tests/test_api_contract.py, pyproject.toml</files>
  <action>
1. Run all required validation commands using `C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe`:
   - `python -m ruff check src tests`
   - `python -m mypy src`
   - `python -m mypy tests`
   - `python -m mypy --check-untyped-defs tests/test_adaptive.py tests/test_startup_sync.py tests/test_frame_reader.py tests/test_cleanup.py tests/test_smoothing.py tests/test_tty_sink.py tests/test_audio.py tests/test_cancellation.py tests/test_api_contract.py`
   - `python -m pytest -q`
   - `python -m pytest -q tests/test_api_contract.py`
   - `python -m pip check`
2. Stage and commit the verified changes on `fix/pylance-test-diagnostics` with a descriptive commit message (`fix(types): resolve Python test diagnostics`). Do NOT push, force-push, or rewrite history.
  </action>
  <verify>
    <automated>C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe -m ruff check src tests; C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe -m mypy src; C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe -m mypy tests; C:\Users\KIIT\.venvs\py313-shared\Scripts\python.exe -m pytest -q</automated>
  </verify>
  <done>All static checks and pytest tests pass, and changes are committed cleanly on fix/pylance-test-diagnostics.</done>
</task>

</tasks>

<verification>
- `ruff check src tests` passes with 0 errors
- `mypy src` and `mypy tests` pass with 0 errors
- `mypy --check-untyped-defs` on all 9 target test files passes with 0 errors
- `pytest -q` and `pytest -q tests/test_api_contract.py` pass with 0 failures
- `pip check` reports no broken requirements
- Changes committed on `fix/pylance-test-diagnostics`
</verification>

<success_criteria>
All 28+ static-typing diagnostics across `src/adaptive.py` and the 9 test files are resolved at their root cause, all tests and linters pass, and changes are committed on `fix/pylance-test-diagnostics`.
</success_criteria>

<output>
No separate summary file required unless requested; report exact validation results and commit hash.
</output>
