"""Qwen chat completion for SQL learning."""

import os
from urllib.parse import urlsplit
import httpx


def configured():
    return bool(os.getenv("QWEN_API_KEY") or os.getenv("DASHSCOPE_API_KEY"))


def completion(messages):
    base = os.getenv(
        "QWEN_BASE_URL", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
    ).rstrip("/")
    if urlsplit(base).scheme != "https" and urlsplit(base).hostname not in {
        "localhost",
        "127.0.0.1",
        "::1",
    }:
        raise ValueError("HTTPS required")
    api_key = os.getenv("QWEN_API_KEY") or os.getenv("DASHSCOPE_API_KEY")
    body = {
        "model": os.getenv("QWEN_MODEL", "qwen3.8-flash"),
        "messages": messages,
        "temperature": 0.25,
        "max_tokens": 2048,
    }
    if os.getenv("QWEN_DISABLE_THINKING", "1") == "1":
        body["enable_thinking"] = False
    with httpx.Client(
        timeout=httpx.Timeout(120.0, connect=5.0), trust_env=False
    ) as client:
        res = client.post(
            base + "/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=body,
        )
        res.raise_for_status()
        content = res.json()["choices"][0]["message"]["content"].strip()
        if content.startswith("```") and content.endswith("```"):
            content = content[3:-3].removeprefix("json").strip()
        return content
