"""Never run tests against learner accounts or bill an external provider."""

import os

import pytest

from arena import mentor


@pytest.fixture(autouse=True)
def isolated_profiles(tmp_path, monkeypatch):
    for name in tuple(os.environ):
        if name.startswith("QWEN_") or name in (
            "ARENA_ORIGIN",
            "ARENA_PUBLIC",
            "ARENA_PROXY_IP",
            "TELEGRAM_CLIENT_ID",
            "DASHSCOPE_API_KEY",
        ):
            monkeypatch.delenv(name)
    monkeypatch.setenv("ARENA_PROFILE_DIR", str(tmp_path))

    def no_provider(*args, **kwargs):
        pytest.fail("Use a test double for paid completions")

    monkeypatch.setattr(mentor, "completion", no_provider)
