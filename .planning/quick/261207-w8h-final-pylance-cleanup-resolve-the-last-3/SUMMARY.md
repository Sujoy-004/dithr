---
phase: quick-261207-w8h
plan: 01
status: complete
commit: a472145
---

# Quick Task 261207-w8h Summary

Resolved the 3 remaining Pylance optional diagnostics on branch `fix/pylance-test-diagnostics` in commit `a472145`:

- `tests/test_frame_reader.py`: Added `assert proc.stderr_file is not None` before `assert proc.stderr_file.closed` in `test_close_terminates_reaps_and_closes_streams` and `test_close_survives_terminate_error`.
- `tests/test_startup_sync.py`: Validated `die_at is not None and now is None` in `FakeProc.__init__` with `ValueError` and narrowed `self._now` via `assert self._now is not None` before `self._now() >= self._die_at` in `FakeProc.poll`.

## Verification
- `python -m pytest -q tests/test_frame_reader.py tests/test_startup_sync.py` -> 77 passed
- `ruff check src tests` -> All checks passed
- `mypy src` -> Success: no issues found in 23 source files
- `mypy tests` -> Success: no issues found in 27 source files
- `python -m mypy --check-untyped-defs tests/test_frame_reader.py tests/test_startup_sync.py` -> Success: no issues found in 2 source files
- `python -m pytest -q` -> 458 passed, 3 warnings
