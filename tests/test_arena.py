"""The same assertions apply to the static archive and actual transactions."""

import os
from itertools import product

import pytest
from fastapi.testclient import TestClient

from arena import mentor
from arena.app import app, archive
from arena.catalog import CASES, ORDERS
from arena.engine import experiment

client = TestClient(app, headers={"X-Arena": "1"})
spec = dict(case="booking", variant=0, order="ab")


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
    assert client.post("/api/run", json=spec).json()["live"] is False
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


def fake_ai(monkeypatch, params):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")

    def responses(messages, tools=False):
        if tools:
            return {
                "tool_calls": [
                    {
                        "function": {"name": "compare_run", "arguments": params},
                        "id": "run",
                    }
                ]
            }
        assert messages[-1]["role"] == "tool"
        return {"content": '{"question":"Что случилось на шаге два?"}'}

    monkeypatch.setattr(mentor, "completion", responses)
    run = client.post("/api/run", json=spec).json()
    return spec | {"run_id": run["run_id"], "message": "Почему так?"}


def test_mentor(monkeypatch):
    data = fake_ai(monkeypatch, '{"variant":1,"order":"ab"}')
    reply = client.post("/api/coach", json=data).json()
    assert reply["comparison"]["variant"] == 1
    assert reply["question"].endswith("?")
    assert client.post("/api/coach", json=data | {"variant": 2}).status_code == 409


def test_mentor_rejects_uncontrolled_comparison(monkeypatch):
    data = fake_ai(monkeypatch, '{"variant":1,"order":"serial"}')
    assert client.post("/api/coach", json=data).status_code == 502


def test_invalid_response(monkeypatch):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    monkeypatch.setattr(
        mentor,
        "completion",
        lambda *a, **kw: {"content": '{"question":"SELECT * FROM bookings?"}'},
    )
    r = client.post("/api/coach", json=spec | {"message": "Дай ответ"})
    assert r.status_code == 502 and "test-only" not in r.text


def test_quiz_uses_actual_answer(monkeypatch):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    monkeypatch.setattr(
        mentor, "completion", lambda *a, **kw: {"content": '{"variant":1,"order":"ba"}'}
    )
    res = client.post("/api/challenge/6", json={}).json()
    assert res["case"] == "booking" and res["answer"] == 1
    assert "две" in res["options"][res["answer"]].lower()


def test_quiz_cannot_rewrite_facts(monkeypatch):
    monkeypatch.setenv("QWEN_API_KEY", "test-only")
    monkeypatch.setattr(
        mentor,
        "completion",
        lambda *a, **kw: {"content": '{"variant":1,"order":"ba","answer":0}'},
    )
    assert client.post("/api/challenge/6", json={}).status_code == 502
