"""Integration with real SQL engines and isolated learner accounts."""

import os
import json

import pytest
from fastapi.testclient import TestClient

from arena.app import app
from arena import library, practice, mentor


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ARENA_PROFILE_DIR", str(tmp_path))
    return TestClient(app, headers={"X-Arena": "1"})


@pytest.fixture(params=["postgres", "sqlite", "mysql"])
def engine(request, monkeypatch):
    if request.param == "postgres":
        if not os.getenv("ARENA_TEST_DSN"):
            pytest.skip("No PostgreSQL test database")
        monkeypatch.setenv("ARENA_DSN", os.environ["ARENA_TEST_DSN"])
    if request.param == "mysql" and not os.getenv("ARENA_MYSQL_SOCKET"):
        pytest.skip("No MySQL socket")
    return request.param


@pytest.mark.parametrize(
    "key",
    ["names", "filter", "sort", "add", "inner", "left", "label", "length", "final"],
)
def test_course(engine, key):
    item = practice.Attempt(lesson=key, query="", engine=engine)
    item.query = practice.lesson_for(item)["starter"] or practice.ANSWERS["final"]
    for _ in range(2 if key == "add" else 0 if key == "final" else 1):
        r = practice.check(item)
        assert not r["ok"] and r.get("fix"), r
        item.query = item.query[: r["start"]] + r["fix"] + item.query[r["end"] :]
    assert practice.check(item)["ok"]
    if key == "add":
        assert practice.check(item)["ok"]


def test_comparison(engine, client):
    r = client.get("/api/practice/examples/bytes").json()["runs"][engine]
    assert r["rows"] == [["Аня", 6 if engine == "mysql" else 3]]
    r = client.post(
        "/api/practice/compare",
        json={"query": "SELECT name,length(name) FROM students", "lesson": "length"},
    ).json()["runs"][engine]
    assert r["ok"] == (engine != "mysql")
    if engine == "mysql":
        assert r["fix"] == "CHAR_LENGTH"


def test_text_functions(engine):
    q = practice.Attempt(
        lesson="label",
        engine=engine,
        query="SELECT CONCAT('Привет, ',name) FROM students",
    )
    if engine != "sqlite":
        assert practice.check(q)["ok"]
    q.query = "SELECT 'Привет, ' || name FROM students"
    assert practice.check(q)["ok"] == (engine != "mysql")
    q = practice.Attempt(
        lesson="names", engine=engine, query="SELECT `name` FROM students"
    )
    assert practice.check(q)["ok"] == (engine != "postgres")
    q.query = "select * from unknown_table"
    assert not practice.check(q)["ok"]


def test_local_profile(client, tmp_path):
    auth = {"name": "Ada77", "password": "unique-demo-pass", "engine": "sqlite"}

    def change(action, **changes):
        return client.post("/api/account/" + action, json=auth | changes)

    assert change("signup", password="short").status_code == 422
    assert change("signup").status_code == 200
    assert change("signup", name="ada77").status_code == 409
    session = client.cookies.get("arena_user")
    assert session
    assert client.post(
        "/api/practice",
        json={
            "lesson": "names",
            "engine": "sqlite",
            "query": "select name from students",
        },
    ).json()["ok"]
    assert client.post(
        "/api/practice/quiz", json={"engine": "mysql", "lesson": "keys", "choice": 1}
    ).json()["ok"]
    assert not client.post(
        "/api/practice/quiz", json={"engine": "postgres", "lesson": "keys", "choice": 0}
    ).json()["ok"]
    client.post("/api/account/logout", json={})
    assert client.get("/api/account").json()["user"] is None
    other = TestClient(app)
    other.cookies.set("arena_user", session)
    assert other.get("/api/account").json()["user"] is None
    assert change("login", password="incorrect-pass").status_code == 401
    assert change("login").json()["progress"] == {
        "sqlite": ["names"],
        "mysql": ["keys"],
    }
    assert change("signup", name="Other").json()["progress"] == {}
    file = (tmp_path / "profiles.sqlite").read_bytes()
    assert auth["password"].encode() not in file and session.encode() not in file


def test_local_retrieval(client, monkeypatch):
    assert client.post(
        "/api/account/signup", json={"name": "Ada", "password": "testing-only"}
    ).is_success
    monkeypatch.setenv("QWEN_API_KEY", "test-only")

    def reply(messages):
        context = json.loads(messages[1]["content"])
        assert context["СУБД"] == "SQLite"
        assert context["предыдущий диалог"] == "Посмотрим на имя"
        assert any("SQLite" in entry["text"] for entry in context["справка"])
        return mentor.Reply("Три буквы.")

    monkeypatch.setattr(mentor, "completion", reply)
    q = practice.Ask(
        engine="sqlite",
        lesson="length",
        query="select name,length(name) from students",
        message="Как посчитать буквы?",
        previous="Посмотрим на имя",
    )
    res = client.post("/api/practice/coach", json=q.model_dump()).json()
    assert res["answer"] == "Три буквы."
    assert any("байт" in item["text"] for item in res["sources"])
    q.lesson = "many"
    q.message = "Как связать две таблицы?"
    assert "many" in [card["id"] for card in library.retrieve(practice.LESSONS, q)]


def test_quiz_validation(client):
    r = client.post(
        "/api/practice/quiz", json={"engine": "mysql", "lesson": "names", "choice": 0}
    )
    assert r.status_code == 422
    assert (
        client.post(
            "/api/practice",
            json={
                "engine": "other",
                "lesson": "names",
                "query": "select name from students",
            },
        ).status_code
        == 422
    )


def test_public_ai_limits(tmp_path, monkeypatch):
    from arena import accounts

    monkeypatch.setenv("ARENA_PROFILE_DIR", str(tmp_path))
    monkeypatch.setenv("ARENA_PUBLIC", "1")
    monkeypatch.setattr(mentor, "configured", lambda: True)
    monkeypatch.setattr(
        mentor, "completion", lambda messages: mentor.Reply("test", 100)
    )
    monkeypatch.setenv("QWEN_USER_DAILY", "1")
    monkeypatch.setenv("QWEN_SITE_DAILY", "2")
    client = TestClient(app, base_url="https://testserver", headers={"X-Arena": "1"})
    payload = {"lesson": "names", "engine": "sqlite", "query": "", "message": "Как?"}

    def ask():
        return client.post("/api/practice/coach", json=payload).status_code

    def signup(name):
        response = client.post(
            "/api/account/signup", json={"name": name, "password": "for-test-only"}
        )
        assert response.status_code == 200
        assert "Secure" in response.headers["set-cookie"]

    assert not client.get("/api/status").json()["ai"]
    assert client.get("/api/practice/engines").json()["ai_daily"] == 1
    assert ask() == 401
    signup("User1")
    assert client.get("/api/status").json()["ai"]
    assert ask() == 200
    assert ask() == 429
    signup("User2")
    assert ask() == 200
    signup("User3")
    assert ask() == 429
    with accounts.connection() as db:
        db.execute("UPDATE ai_usage SET day=day-1")
    assert ask() == 200


@pytest.mark.parametrize("key", list(practice.ANSWERS))
def test_every_solution(engine, key):
    attempt = practice.Attempt(lesson=key, query="", engine=engine)
    item = practice.lesson_for(attempt)
    attempt.query = item["solution"]
    r = practice.check(attempt)
    assert r["ok"], r
    attempt.query = item["starter"]
    assert not practice.check(attempt)["ok"], key


def test_solution_preview_is_not_a_submission(client):
    assert client.post(
        "/api/account/signup", json={"name": "TestStudent", "password": "testing-only"}
    ).is_success
    assert client.get("/api/practice/solution/total?engine=sqlite").json()["rows"] == [
        [5]
    ]
    assert client.get("/api/account").json()["progress"] == {}
    assert client.get("/api/practice/solution/many?engine=sqlite").status_code == 422
