"""The only paid outbound call. No automatic retries or redirects."""

import json
import os
import time
from urllib.parse import urlsplit
from typing import NamedTuple

import httpx

MAX_PROMPT_BYTES = 6144
MAX_OUTPUT = 384
MAX_RESPONSE_BYTES = 65536


class Reply(NamedTuple):
    answer: str
    tokens: int | None = None


def configured():
    return bool(
        (os.getenv("QWEN_API_KEY") or os.getenv("DASHSCOPE_API_KEY") or "").strip()
    )


def completion(messages):
    base = os.getenv(
        "QWEN_BASE_URL", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
    ).rstrip("/")
    url = urlsplit(base)
    local = (
        url.hostname in {"localhost", "127.0.0.1", "::1"}
        and os.getenv("ARENA_PUBLIC") != "1"
    )
    if (
        not url.hostname
        or url.username is not None
        or url.query
        or url.fragment
        or not (url.scheme == "https" or (url.scheme == "http" and local))
    ):
        raise ValueError("Invalid Qwen configuration")
    api_key = os.getenv("QWEN_API_KEY") or os.getenv("DASHSCOPE_API_KEY")
    body = {
        "model": os.getenv("QWEN_MODEL", "qwen3.8-flash"),
        "messages": messages,
        "temperature": 0.25,
        "max_tokens": MAX_OUTPUT,
        "enable_thinking": False,
    }
    deadline = time.monotonic() + 45
    with (
        httpx.Client(
            timeout=httpx.Timeout(42, connect=5.0, write=5.0),
            trust_env=False,
            follow_redirects=False,
        ) as client,
        client.stream(
            "POST",
            base + "/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Accept-Encoding": "identity",
            },
            json=body,
        ) as res,
    ):
        res.raise_for_status()
        payload = bytearray()
        for block in res.iter_bytes():
            if time.monotonic() > deadline:
                raise httpx.ReadTimeout("Qwen timeout")
            if len(payload) + len(block) > MAX_RESPONSE_BYTES:
                raise ValueError("Oversized response")
            payload.extend(block)
    data = json.loads(payload)
    content = data["choices"][0]["message"]["content"].strip()
    if content.startswith("```") and content.endswith("```"):
        content = content[3:-3].removeprefix("json").strip()
    if not content or len(content) > 2500:
        raise ValueError("Invalid answer")
    content.encode(
        "utf-8"
    )  # Reject unpaired surrogates before sending JSON to a browser.
    usage = data.get("usage") or {}
    return Reply(content, usage.get("total_tokens"))
