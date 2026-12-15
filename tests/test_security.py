"""Local regression tests for paid calls, safety controls and private requests."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from threading import Event
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

from arena import accounts, budget, guard, mentor, practice
from arena.app import app

complete = mentor.completion
CHAT = "/api/practice/coach"
QUOTA = "/api/practice/quota"
QUESTION = dict(lesson="names", engine="sqlite", query="", message="С чего начать?")


def learner(name=None):
    c = TestClient(app, headers={"X-Arena": "1"})
    if name:
        assert c.post(
            "/api/account/signup", json={"name": name, "password": "test-accounts"}
        ).is_success
    return c


@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2026, 1, 30, 12, tzinfo=timezone.utc).timestamp()]
    monkeypatch.setattr(budget, "time", SimpleNamespace(time=lambda: now[0]))
    return now


@pytest.fixture
def calls(monkeypatch, clock):
    paid = []

    def answer(messages):
        paid.append(messages)
        return mentor.Reply("Ответ из теста", 203)

    monkeypatch.setenv("QWEN_API_KEY", "local-test")
    monkeypatch.setattr(mentor, "completion", answer)
    return paid


def test_reject_before_charging(calls, monkeypatch):
    c = learner()
    assert c.get(QUOTA).status_code == c.post(CHAT, json=QUESTION).status_code == 401
    assert (
        c.post(CHAT, json=QUESTION, headers={"Sec-Fetch-Site": "same-site"}).status_code
        == 403
    )
    monkeypatch.setenv("ARENA_ORIGIN", "https://testserver")
    assert (
        c.post(
            CHAT, json=QUESTION, headers={"Origin": "https://other.invalid"}
        ).status_code
        == 403
    )
    c = learner("User")
    for more in [
        dict(message="  "),
        dict(message="..."),
        dict(model="not-allowed"),
        dict(previous="я" * 601),
    ]:
        assert c.post(CHAT, json=QUESTION | more).status_code == 422
    assert c.post(CHAT, json=QUESTION | {"query": "0" * 8300}).status_code == 413
    res = c.post("/api/account/login", json=dict(password="test-private"))
    assert res.status_code == 422 and "test-private" not in res.text
    assert res.headers["Cache-Control"] == "no-store"
    assert res.headers["X-Frame-Options"] == "DENY"
    assert (
        "'unsafe-inline'"
        not in res.headers["content-security-policy"]
        .split("script-src")[1]
        .split(";")[0]
    )
    monkeypatch.setattr(mentor, "MAX_PROMPT_BYTES", 100)
    assert c.post(CHAT, json=QUESTION).status_code == 422
    assert not calls and budget.report()["calls_today"] == 0


def test_controls_and_private_storage(calls, tmp_path, monkeypatch):
    c = learner("User")
    monkeypatch.setenv("QWEN_ALLOWED_USERS", "other")
    assert c.post(CHAT, json=QUESTION).status_code == c.get(QUOTA).status_code == 403
    monkeypatch.setenv("QWEN_ALLOWED_USERS", "other, USER")
    for invalid in ("0", "bad", "-2"):
        monkeypatch.setenv("QWEN_DAILY_TOKENS", invalid)
        assert c.post(CHAT, json=QUESTION).status_code == 503
    monkeypatch.delenv("QWEN_DAILY_TOKENS")
    stop = tmp_path / "qwen.paused"
    stop.touch()
    assert c.post(CHAT, json=QUESTION).status_code == 503
    assert c.post(
        "/api/practice",
        json=dict(lesson="names", engine="sqlite", query="SELECT name FROM students"),
    ).json()["ok"]
    stop.unlink()
    assert not calls
    assert c.post(CHAT, json=QUESTION).json()["quota"]["remaining"] == 9
    assert c.get(QUOTA).json()["remaining"] == 9
    assert len(calls) == 1
    assert budget.report()["charged_today"] == 203
    with accounts.connection() as db:
        data = "\n".join(db.iterdump())
    for private in [
        QUESTION["message"],
        "test-accounts",
        "Ответ из теста",
        c.cookies[accounts.COOKIE],
    ]:
        assert private not in data


def test_limits_persist_on_new_session(calls, clock, monkeypatch):
    c = learner("First")
    assert c.post(CHAT, json=QUESTION).is_success
    assert c.post(CHAT, json=QUESTION).status_code == 429
    clock[0] += 6
    new = learner()
    assert new.post(
        "/api/account/login", json=dict(name="First", password="test-accounts")
    ).is_success
    assert new.get(QUOTA).json()["remaining"] == 9
    repeated = new.post(
        CHAT, json=QUESTION | dict(message="  С ЧЕГО   начать? ", previous="x")
    )
    assert repeated.status_code == 429 and int(repeated.headers["Retry-After"]) > 50
    assert new.post(CHAT, json=QUESTION | dict(message="Что дальше?")).is_success
    monkeypatch.setenv("QWEN_NETWORK_DAILY", "2")
    assert (
        learner("Second")
        .post(CHAT, json=QUESTION, headers={"X-Forwarded-For": "192.0.2.30"})
        .status_code
        == 429
    )
    assert len(calls) == 2


def test_peer_requires_trusted_proxy(monkeypatch):
    def peer(host, header):
        return guard.network(
            Request(
                {
                    "type": "http",
                    "client": (host, 1234),
                    "headers": [(b"x-forwarded-for", header.encode())],
                }
            )
        )

    assert peer("192.0.2.1", "192.0.2.2") == "192.0.2.1"
    monkeypatch.setenv("ARENA_PROXY_IP", "192.0.2.1")
    assert peer("192.0.2.1", "192.0.2.2") == "192.0.2.2"
    assert peer("192.0.2.1", "192.0.2.2, 192.0.2.3") == "192.0.2.1"
    assert peer("192.0.2.1", "2001:db8::17") == "2001:db8::"
    assert peer("192.0.2.1", "::ffff:192.0.2.4") == "192.0.2.4"


def test_reservations_compete_atomically(calls, monkeypatch):
    first, other = learner("Ada"), learner("Mira")
    pending, finish = Event(), Event()

    def delayed(messages):
        pending.set()
        assert finish.wait(10)
        return mentor.Reply("ok", 307)

    monkeypatch.setattr(mentor, "completion", delayed)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(first.post, CHAT, json=QUESTION)
        try:
            assert pending.wait(5)
            held = budget.report()["charged_today"]
            assert held > mentor.MAX_OUTPUT
            assert first.post(CHAT, json=QUESTION).status_code == 429
            monkeypatch.setenv("QWEN_DAILY_TOKENS", str(held + 307))
            assert other.post(CHAT, json=QUESTION).status_code == 429
            assert budget.report()["calls_today"] == 1
        finally:
            finish.set()
        assert future.result().is_success
    assert budget.report()["charged_today"] == 307
    assert other.post(CHAT, json=QUESTION).is_success
    assert budget.report()["charged_today"] == 614


def test_month_rollover_and_unknown_usage(calls, monkeypatch, clock):
    c = learner("Test1")
    monkeypatch.setattr(mentor, "completion", lambda m: mentor.Reply("ok"))
    assert c.post(CHAT, json=QUESTION).is_success
    held = budget.report()["charged_today"]
    assert held > 0 and budget.report()["estimated_calls_today"] == 1
    monkeypatch.setenv("QWEN_MONTHLY_TOKENS", str(held))
    clock[0] += budget.DAY
    assert budget.report()["charged_today"] == 0
    assert c.get(QUOTA).json()["remaining"] == 10
    assert c.post(CHAT, json=QUESTION).status_code == 429
    clock[0] += budget.DAY
    assert budget.report()["charged_month"] == 0
    assert c.post(CHAT, json=QUESTION).is_success


def test_provider_failures_stop_calls(calls, monkeypatch, clock):
    c = learner("Test2")

    def timeout(messages):
        calls.append(messages)
        raise httpx.ReadTimeout("private-error")

    monkeypatch.setattr(mentor, "completion", timeout)
    for i in range(3):
        clock[0] += 10
        result = c.post(CHAT, json=QUESTION)
        assert result.status_code == 504 and "private-error" not in result.text
    clock[0] += 10
    assert c.post(CHAT, json=QUESTION).status_code == 503
    assert len(calls) == budget.report()["errors_today"] == 3
    assert budget.report()["charged_today"] > 0
    clock[0] += 121
    assert c.post(CHAT, json=QUESTION).status_code == 504


def test_paid_request_contract(monkeypatch):
    sent = []
    real_client = httpx.Client

    def respond(request):
        sent.append(request)
        return httpx.Response(
            200,
            json={
                "usage": {"total_tokens": 42},
                "choices": [{"message": {"content": "Пример"}}],
            },
        )

    def local_client(**options):
        assert not options["trust_env"] and not options["follow_redirects"]
        return real_client(transport=httpx.MockTransport(respond), **options)

    monkeypatch.setattr(httpx, "Client", local_client)
    monkeypatch.setenv("QWEN_API_KEY", "fake-only")
    monkeypatch.setenv("QWEN_BASE_URL", "https://provider.invalid/v1")
    assert complete([dict(role="user", content="Тест")]) == ("Пример", 42)
    assert len(sent) == 1
    payload = json.loads(sent[0].content)
    assert payload["max_tokens"] == 384 and payload["enable_thinking"] is False
    monkeypatch.setenv("ARENA_PUBLIC", "1")
    monkeypatch.setenv("QWEN_BASE_URL", "http://localhost")
    with pytest.raises(ValueError):
        complete([])
    assert len(sent) == 1


def test_all_lessons_fit_prompt():
    for key, lesson in practice.LESSONS.items():
        q = practice.Ask(
            lesson=key,
            query=lesson.get("solution", ""),
            message="Объясни проще",
            engine="sqlite",
            previous="а" * 550,
        )
        messages, _ = practice.coach_prompt(q)
        assert (
            sum(len(m["content"].encode()) for m in messages) <= mentor.MAX_PROMPT_BYTES
        ), key


def test_attempt_window_is_shared_and_expires(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(guard, "time", SimpleNamespace(time=lambda: now[0]))
    request = Request({"type": "http", "client": ("192.0.2.1", 1234), "headers": []})
    for i in range(8):
        accounts.signup_limit(request)
    with pytest.raises(guard.HTTPException) as limit:
        accounts.signup_limit(request)
    assert (
        limit.value.status_code == 429
        and int(limit.value.headers["Retry-After"]) >= 3600
    )
    now[0] += 3601
    accounts.signup_limit(request)
    with accounts.connection() as db:
        assert all(
            "192.0.2.1" not in row[0]
            for row in db.execute("SELECT bucket FROM attempts")
        )


def test_crash_holds_budget_but_releases_slot(calls, clock, monkeypatch):
    c = learner("User")
    original = budget.finish

    def crash(*args):
        raise RuntimeError("local worker stopped")

    monkeypatch.setattr(budget, "finish", crash)
    with pytest.raises(RuntimeError, match="local worker stopped"):
        c.post(CHAT, json=QUESTION)
    held = budget.report()["charged_today"]
    assert held > mentor.MAX_OUTPUT
    monkeypatch.setattr(budget, "finish", original)
    clock[0] += 30
    assert c.post(CHAT, json=QUESTION).status_code == 429
    clock[0] += budget.LEASE
    assert c.post(CHAT, json=QUESTION).is_success
    assert budget.report()["charged_today"] == held + 203
