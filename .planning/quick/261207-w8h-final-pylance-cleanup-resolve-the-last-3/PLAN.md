---
phase: quick-261207-w8h
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - tests/test_frame_reader.py
  - tests/test_startup_sync.py
autonomous: true
---

# Quick Task 261207-w8h: Final Pylance Cleanup — Resolve the Last 3 Diagnostics

## Objective
Resolve the remaining 3 Pylance optional-access/optional-call diagnostics in `tests/test_frame_reader.py` and `tests/test_startup_sync.py` using explicit runtime narrowing and invariant checks without `cast()`, `# type: ignore`, or rule suppression.

## Tasks
1. Add `assert proc.stderr_file is not None` before `.closed` assertions in `tests/test_frame_reader.py` (lines 285 and 306).
2. Add constructor validation (`if die_at is not None and now is None: raise ValueError(...)`) in `FakeProc.__init__` and `assert self._now is not None` narrowing in `FakeProc.poll` in `tests/test_startup_sync.py`.
3. Verify with `pytest`, `ruff`, and `mypy`, and commit on `fix/pylance-test-diagnostics`.
