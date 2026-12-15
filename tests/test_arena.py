"""The same assertions apply to the static archive and actual transactions."""

import json
import os
from pathlib import Path
from functools import lru_cache
from itertools import product

import httpx
import pytest
from fastapi.testclient import TestClient

from arena import mentor
from arena.app import app
from arena.catalog import CASES, ORDERS
from arena.engine import experiment

client = TestClient(app, headers={"X-Arena": "1"})
spec = dict(case="booking", variant=0, order="ab")


@lru_cache(maxsize=1)
def archive():
    return json.loads(
        (Path("docs") / "data.js")
        .read_text(encoding="utf-8")
        .split("window.ARENA = ", 1)[1]
        .rstrip(";\n")
    )["records"]


def check(run):
    case = run["case"]
    serial = run["order"] == "serial"
    v = run["variant"]
    rows = run["events"][-1]["rows"]
    assert {e["who"] for e in run["events"]} == {"A", "B"}
    assert all(
        e["kind"] in {"commit", "abort", "write", "query", "skip", "wait"}
        for e in run["events"]
    )
    assert run["answer"] in range(len(CASES[case]["options"]))
    if case == "booking":
        count = 1 if serial or v == 2 else 2
        assert len(rows) == count
        assert run["answer"] == count - 1
        assert run["passed"] == (count == 1)
        if count == 1:
            assert rows[0][1] == ("B" if run["order"] == "ba" else "A")
    elif case == "lost":
        points = 12 if serial or v == 1 else 11
        assert rows == [[1, points]]
        assert run["passed"] == (points == 12)
        assert run["answer"] == points - 11
    elif case == "deadlock":
        success = serial or v != 0
        assert run["passed"] == success
        assert run["answer"] == int(success)
        assert sum(r[1] for r in rows) == 200
        assert any("40P01" in e["note"] for e in run["events"]) != success
        if success:
            assert rows == [[1, 110], [2, 90]]
    elif case == "skew":
        count = sum(r[1] for r in rows)
        assert count == int(serial or v == 2) == run["answer"]
        assert run["passed"] == bool(count)
        assert any("40001" in e["note"] for e in run["events"]) == (
            not serial and v == 2
        )
    else:
        values = [
            e["note"].split(" · ")[-1] for e in run["events"] if e["kind"] == "query"
        ]
        same = serial or v != 0
        assert values == (
            ["900", "900" if same else "1200"]
            if case == "reread"
            else ["2", "2" if same else "3"]
        )
        assert run["passed"] == same and run["answer"] == int(same)


@pytest.mark.parametrize("case,v,order", product(CASES, range(3), ORDERS))
def test_matrix(case, v, order):
    check(archive()[f"{case}/{v}/{order}"])
    if os.getenv("ARENA_TEST_DSN"):
        check(experiment(os.environ["ARENA_TEST_DSN"], case, v, order))


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for key in ["ARENA_DSN", "QWEN_API_KEY", "DASHSCOPE_API_KEY"]:
        monkeypatch.delenv(key, raising=False)


def test_static():
    assert client.get("/").status_code == 200
    assert client.get("/.env").status_code == 404
    assert client.get("/api/status").json() == {
        "app": "db-arena",
        "live": False,
        "ai": False,
    }
    assert client.post("/api/run", json=spec).status_code == 503
    assert (
        client.post("/api/coach", json={**spec, "message": "Что делать?"}).status_code
        == 503
    )
    assert TestClient(app).post("/api/run", json=spec).status_code == 403


@pytest.mark.parametrize(
    "change",
    [
        {"case": "other"},
        {"variant": 3},
        {"variant": True},
        {"order": "later"},
        {"sql": "SELECT 1"},
    ],
)
def test_bounded(change):
    assert client.post("/api/run", json=spec | change).status_code == 422


def test_unavailable_database(monkeypatch):
    monkeypatch.setenv("ARENA_DSN", "invalid-dsn")
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    assert not client.get("/api/status").json()["live"]
    assert client.post("/api/run", json=spec).status_code == 503
    assert client.post("/api/challenge/6", json={}).status_code == 503


@pytest.fixture
def database(monkeypatch):
    if dsn := os.getenv("ARENA_TEST_DSN"):
        monkeypatch.setenv("ARENA_DSN", dsn)
    else:
        monkeypatch.setenv("ARENA_DSN", "test-only")
        monkeypatch.setattr("arena.app.database_ready", lambda: True)
        monkeypatch.setattr(
            "arena.app.experiment",
            lambda dsn, case, variant, order: archive()[f"{case}/{variant}/{order}"],
        )
    assert client.get("/api/status").json()["live"]


def fake_ai(monkeypatch, params):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")

    def responses(messages):
        assert json.loads(messages[-1]["content"])["журнал"]["events"]
        return json.dumps(
            {
                "question": "Что случилось на шаге два?",
                "compare_run": json.loads(params),
            }
        )

    monkeypatch.setattr(mentor, "completion", responses)
    run = client.post("/api/run", json=spec).json()
    return spec | {"run_id": run["run_id"], "message": "Почему так?"}


def test_mentor(monkeypatch, database):
    data = fake_ai(monkeypatch, '{"variant":1,"order":"ab"}')
    reply = client.post("/api/coach", json=data).json()
    assert reply["comparison"]["variant"] == 1
    assert reply["question"].endswith("?")
    assert client.post("/api/coach", json=data | {"variant": 2}).status_code == 409


def test_mentor_rejects_uncontrolled_comparison(monkeypatch, database):
    data = fake_ai(monkeypatch, '{"variant":1,"order":"serial"}')
    response = client.post("/api/coach", json=data)
    assert response.status_code == 200
    assert response.json() == {
        "question": "Что случилось на шаге два?",
        "comparison": None,
    }


def test_invalid_response(monkeypatch):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    monkeypatch.setattr(
        mentor,
        "completion",
        lambda *a, **kw: '{"question":"SELECT * FROM bookings?"}',
    )
    r = client.post("/api/coach", json=spec | {"message": "Дай ответ"})
    assert r.status_code == 502 and "test-only" not in r.text


def test_quiz_uses_actual_answer(monkeypatch, database):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")

    def select_experiment(messages):
        payload = json.loads(messages[-1]["content"])
        assert payload["журнал"]["events"]
        assert payload["журнал"]["variant"] == 0
        return '{"variant":1,"order":"ba"}'

    monkeypatch.setattr(mentor, "completion", select_experiment)
    res = client.post("/api/challenge/6", json={}).json()
    assert res["case"] == "booking" and res["answer"] == 1
    assert "две" in res["options"][res["answer"]].lower()


def test_quiz_cannot_rewrite_facts(monkeypatch, database):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    monkeypatch.setattr(
        mentor,
        "completion",
        lambda *a, **kw: '{"variant":1,"order":"ba","answer":0}',
    )
    assert client.post("/api/challenge/6", json={}).status_code == 502


def test_mentor_timeout(monkeypatch):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")

    def timeout(*args, **kwargs):
        raise httpx.ReadTimeout("private provider details")

    monkeypatch.setattr(mentor, "completion", timeout)
    response = client.post("/api/coach", json=spec | {"message": "Что произошло?"})
    assert response.status_code == 504
    assert response.json() == {"detail": "Qwen не ответил вовремя"}


def test_followup(monkeypatch):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    previous = "Почему обе команды увидели свободный слот?"

    def respond(messages):
        payload = json.loads(messages[-1]["content"])
        assert payload["предыдущий вопрос наставника"] == previous
        return '{"question":"А когда выполнился первый COMMIT?"}'

    monkeypatch.setattr(mentor, "completion", respond)
    r = client.post(
        "/api/coach",
        json=spec | {"previous_question": previous, "message": "Обе читали до записи"},
    )
    assert r.status_code == 200
    assert r.json()["comparison"] is None


def test_missing_journal(monkeypatch):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    monkeypatch.setattr(
        mentor,
        "completion",
        lambda messages: '{"question":"Сравним стратегии?","compare_run":{"variant":2,"order":"ab"}}',
    )
    response = client.post("/api/coach", json=spec | {"message": "Сравни"})
    assert response.status_code == 200
    assert response.json() == {"question": "Сравним стратегии?", "comparison": None}


@pytest.mark.parametrize("suffix, expected", [('"', 200), ("", 502)])
def test_mentor_missing_brace(monkeypatch, suffix, expected):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    monkeypatch.setattr(
        mentor, "completion", lambda _: '{"question":"Что увидела команда?' + suffix
    )
    response = client.post("/api/coach", json=spec | {"message": "Объясни"})
    assert response.status_code == expected
