from concurrent.futures import ThreadPoolExecutor
import os
import pytest
from fastapi.testclient import TestClient

from arena import accounts, rooms, practice
from arena.app import app


def user(name):
    client = TestClient(app, headers={"X-Arena": "1"})
    if name:
        assert client.post(
            "/api/account/signup", json={"name": name, "password": "test-room-only"}
        ).is_success
    return client


@pytest.fixture
def players(monkeypatch, tmp_path):
    monkeypatch.setenv("ARENA_PROFILE_DIR", str(tmp_path))
    return user("Ada"), user("Mira"), user("Third")


def lobby(players):
    a, b, _ = players
    room = a.post("/api/rooms", json={}).json()
    path = "/api/rooms/" + room["code"]
    assert a.post(path + "/start", json={}).status_code == 409
    for _ in range(2):
        assert len(b.post(path + "/join", json={}).json()["players"]) == 2
    return path


def test_private(players):
    a, b, c = players
    assert user("").post("/api/rooms", json={}).status_code == 401
    assert a.post("/api/rooms", json={"count": 1000}).status_code == 422
    path = lobby(players)
    assert c.get(path).status_code == 403
    assert c.get(path + "/events").status_code == 403
    assert b.post(path + "/start", json={}).status_code == 403
    assert a.post(path + "/leave", json={}).is_success
    assert b.get(path).json()["host"]
    assert b.post(path + "/leave", json={}).is_success
    assert b.get(path).status_code == 404


def test_score(players, monkeypatch):
    a, b, c = players
    path = lobby(players)
    clock = [int(rooms.time.time() * 1000)]
    monkeypatch.setattr(rooms, "now", lambda: clock[0])
    state = a.post(path + "/start", json={}).json()
    assert state["state"] == "countdown" and "goal" not in state
    assert (
        b.post(
            path + "/submit", json={"number": 1, "query": "select name from students"}
        ).status_code
        == 409
    )
    clock[0] += 3000
    state = a.get(path).json()
    assert state["goal"] == b.get(path).json()["goal"]
    assert "sql" not in state and "tasks" not in state and "review" not in state
    assert c.post(path + "/join", json={}).status_code == 409
    assert a.post(path + "/start", json={}).status_code == 409
    assert not b.post(
        path + "/submit", json={"number": 1, "query": "SELECT name FROM students"}
    ).json()["ok"]
    assert (
        a.post(
            path + "/submit", json={"number": 2, "query": "SELECT name FROM students"}
        ).status_code
        == 409
    )
    with accounts.connection() as db:
        tasks = rooms.read(db, state["code"])["tasks"]

    def send(client, i):
        return client.post(
            path + "/submit", json={"number": i + 1, "query": tasks[i]["sql"]}
        )

    clock[0] += 300
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(lambda _: send(a, 0).status_code, range(2))) == [
            200,
            409,
        ]
    assert b.get(path).json()["players"][0]["score"] == 1
    for client, start in [(a, 1), (b, 0)]:
        for i in range(start, len(tasks)):
            clock[0] += 100
            assert send(client, i).json()["ok"]
    final = b.get(path).json()
    assert final["state"] == "finished" and final["players"][0]["name"] == "Ada"
    assert final["review"][0]["solution"] == tasks[0]["sql"]


def test_deadline(players, monkeypatch):
    a, b, _ = players
    path = lobby(players)
    a.post(path + "/start", json={})
    future = rooms.now() + 304000
    monkeypatch.setattr(rooms, "now", lambda: future)
    assert (
        b.post(
            path + "/submit", json={"number": 1, "query": "select name from students"}
        ).status_code
        == 409
    )
    assert b.get(path).json()["state"] == "finished"
    response = b.get(path + "/events")
    assert response.text.startswith("data: ") and '"finished"' in response.text
    assert not rooms.listeners


@pytest.mark.parametrize("engine", ["sqlite", "postgres", "mysql"])
@pytest.mark.parametrize("level", ["easy", "mixed"])
def test_match_sql(level, engine, monkeypatch):
    if engine == "postgres":
        if not os.getenv("ARENA_TEST_DSN"):
            pytest.skip()
        monkeypatch.setenv("ARENA_DSN", os.environ["ARENA_TEST_DSN"])
    if engine == "mysql" and not os.getenv("ARENA_MYSQL_SOCKET"):
        pytest.skip()
    for task in rooms.puzzles(level, 8):
        item = practice.Attempt(engine=engine, lesson="names", query=task["sql"])
        assert practice.check(item, task)["ok"]


def test_open_stream_limit(players, monkeypatch):
    a, _, _ = players
    path = lobby(players)
    monkeypatch.setattr(
        rooms, "listeners", {"ABCDEF": {(None, i, "ada") for i in range(3)}}
    )
    assert a.get(path + "/events").status_code == 429
    assert a.get(path).is_success
