"""Focused reliability tests for ExportJobManager concurrency, cancellation, and error recovery."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest
from httpx import ASGITransport, AsyncClient

from src.api.jobs import (
    ExportJobManager,
    InvalidStateTransitionError,
    JobNotFoundError,
    ServerBusyError,
)
from src.api.limiter import limiter
from src.api.main import app
from src.api.security import reset_security_state


@pytest.fixture(autouse=True)
def clean_state():
    """Reset job manager, rate limiter, and security state between tests."""
    manager = ExportJobManager.get_instance()
    manager.reset()
    limiter.reset()
    reset_security_state()
    yield
    manager.reset()
    limiter.reset()
    reset_security_state()


@pytest.mark.asyncio
async def test_concurrent_acquire_job_admits_strictly_one():
    """Concurrent acquire_job calls admit at most one job and reject others deterministically."""
    manager = ExportJobManager.get_instance()

    results = await asyncio.gather(
        *[
            manager.acquire_job("mp4", 5.0, fps=30, client_ip=f"10.0.0.{i}")
            for i in range(10)
        ],
        return_exceptions=True,
    )

    admitted = [r for r in results if not isinstance(r, BaseException)]
    rejected = [r for r in results if isinstance(r, ServerBusyError)]

    assert len(admitted) == 1
    assert len(rejected) == 9
    active_job = manager.get_active_job()
    assert active_job is not None
    assert active_job.id == admitted[0][0].id


@pytest.mark.asyncio
async def test_concurrent_http_init_returns_503_for_rejected():
    """Concurrent POST /api/export/init admits one job and returns 503 for concurrent callers."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        responses = await asyncio.gather(
            *[
                client.post(
                    "/api/export/init",
                    json={"format": "mp4", "duration": 5.0, "fps": 30},
                    headers={"CF-Connecting-IP": f"173.245.48.{i + 1}"},
                )
                for i in range(3)
            ]
        )

    ok_resps = [r for r in responses if r.status_code == 200]
    busy_resps = [r for r in responses if r.status_code == 503]
    assert len(ok_resps) == 1
    assert len(busy_resps) == 2
    for r in busy_resps:
        assert r.headers.get("retry-after") == "30"
        assert r.json()["error"] == "server_busy"


@pytest.mark.asyncio
async def test_cancel_during_active_encoding_cancels_task_and_allows_subsequent_job():
    """Cancelling an encoding job cancels its background task, releases locks, and admits new jobs."""
    manager = ExportJobManager.get_instance()
    started = asyncio.Event()
    cancelled_inside_worker = asyncio.Event()

    async def slow_transcode(*args, **kwargs):
        started.set()
        try:
            await asyncio.sleep(30)
        except asyncio.CancelledError:
            cancelled_inside_worker.set()
            raise

    with (
        patch("src.api.routes.export.validate_assembled_media"),
        patch("src.api.routes.export.run_ffmpeg_transcode", side_effect=slow_transcode),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            init_resp = await client.post(
                "/api/export/init",
                json={"format": "mp4", "duration": 5.0, "fps": 30},
            )
            assert init_resp.status_code == 200
            job_id = init_resp.json()["job_id"]
            job_token = init_resp.json()["job_token"]

            fin_resp = await client.post(
                f"/api/export/{job_id}/finalize",
                headers={"X-Job-Token": job_token},
            )
            assert fin_resp.status_code == 200
            await asyncio.wait_for(started.wait(), timeout=2.0)

            cancel_resp = await client.post(
                f"/api/export/{job_id}/cancel",
                headers={"X-Job-Token": job_token},
            )
            assert cancel_resp.status_code == 200
            assert cancel_resp.json()["state"] == "cancelled"

            await asyncio.wait_for(cancelled_inside_worker.wait(), timeout=2.0)
            await asyncio.sleep(0)

            assert manager.get_active_job() is None
            assert manager.get_task(job_id) is None
            job = manager.get_job(job_id)
            assert job is not None
            assert job.state == "cancelled"

            # Subsequent job admission must succeed
            next_resp = await client.post(
                "/api/export/init",
                json={"format": "mp4", "duration": 5.0, "fps": 30},
            )
            assert next_resp.status_code == 200


@pytest.mark.asyncio
async def test_unexpected_exception_in_worker_releases_lock_and_fails_job():
    """Unexpected exception in background transcode releases lock and marks job failed."""
    manager = ExportJobManager.get_instance()

    with (
        patch("src.api.routes.export.validate_assembled_media"),
        patch(
            "src.api.routes.export.run_ffmpeg_transcode",
            side_effect=RuntimeError("boom-ffmpeg"),
        ),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            init_resp = await client.post(
                "/api/export/init",
                json={"format": "mp4", "duration": 5.0, "fps": 30},
            )
            job_id = init_resp.json()["job_id"]
            job_token = init_resp.json()["job_token"]

            fin_resp = await client.post(
                f"/api/export/{job_id}/finalize",
                headers={"X-Job-Token": job_token},
            )
            assert fin_resp.status_code == 200

            # Allow background task to run and fail
            for _ in range(20):
                job = manager.get_job(job_id)
                if job and job.state == "failed":
                    break
                await asyncio.sleep(0.02)

            job = manager.get_job(job_id)
            assert job is not None
            assert job.state == "failed"
            assert "boom-ffmpeg" in (job.error or "")
            assert manager.get_active_job() is None
            assert manager.get_task(job_id) is None

            # Subsequent job admission succeeds
            next_resp = await client.post(
                "/api/export/init",
                json={"format": "mp4", "duration": 5.0, "fps": 30},
            )
            assert next_resp.status_code == 200


@pytest.mark.asyncio
async def test_terminal_state_guard_and_unknown_cancel():
    """Terminal states cannot be overwritten and unknown job cancellation raises JobNotFoundError."""
    manager = ExportJobManager.get_instance()

    with pytest.raises(JobNotFoundError):
        manager.cancel_job("does-not-exist")
    assert not (manager.storage_dir / "does-not-exist").exists()

    job, _ = await manager.acquire_job("mp4", 5.0, client_ip="127.0.0.1")
    manager.cancel_job(job.id)

    with pytest.raises(InvalidStateTransitionError):
        manager.transition_job(job.id, "failed", error="late failure")
    assert job.state == "cancelled"
