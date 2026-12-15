import os
import json

import pytest
from fastapi.testclient import TestClient

from arena.app import app
from arena import practice, mentor

client = TestClient(app, headers={"X-Arena": "1"})


@pytest.fixture
def database(monkeypatch):
    dsn = os.getenv("ARENA_TEST_DSN")
    if not dsn:
        pytest.skip("Set ARENA_TEST_DSN for live PostgreSQL exercises")
    monkeypatch.setenv("ARENA_DSN", dsn)


def run(lesson, query):
    response = client.post("/api/practice", json={"lesson": lesson, "query": query})
    assert response.status_code == 200, response.text
    return response.json()


def test_home():
    assert "Основы SQL" in client.get("/").text
    assert client.get("/").text == client.get("/index.html").text
    assert client.post("/api/run", json={}).status_code in (404, 405)
    assert len(client.get("/course.json").json()["lessons"]) == 40


@pytest.mark.parametrize(
    "query",
    [
        "",
        "SELECT",
        "SELECT name FROM students;SELECT name FROM students",
        "SELECT name FROM public.students",
        "SELECT name FROM other",
        "SELECT count(*) FROM students",
        "DELETE FROM students",
        "SELECT name INTO list FROM students",
        "SELECT name FROM students LIMIT 1",
        "SELECT name FROM students UNION SELECT name FROM students",
        "SELECT name FROM students FOR UPDATE",
        "SELECT name FROM students, clubs",
        "SELECT name FROM students WHERE grade IN (7,9)",
    ],
)
def test_subset(database, query):
    assert run("names", query)["ok"] is False


@pytest.mark.parametrize(
    "query",
    [
        "INSERT INTO clubs DEFAULT VALUES",
        "INSERT INTO clubs VALUES(4,'Кино'),(6,'Другое')",
        "INSERT INTO students VALUES(4,'Кино')",
        "INSERT INTO clubs VALUES(4,'Кино') RETURNING *",
    ],
)
def test_insert_scope(query):
    assert not run("add", query)["ok"]


@pytest.mark.parametrize(
    "query,wrong,correct",
    [
        ("SELEC name FROM students", "SELEC", "SELECT"),
        ("SELECT nmae FROM students", "nmae", "name"),
        ("SELECT name FORM students", "FORM", "FROM"),
        ("select name from studens", "studens", "students"),
    ],
)
def test_spelling(query, wrong, correct):
    r = run("names", query)
    assert query[r["start"] : r["end"]] == wrong
    assert r["fix"] == correct


@pytest.mark.parametrize("key", ["names", "filter", "sort", "inner", "left", "add"])
def test_guided_edit(database, key):
    query = practice.LESSONS[key]["starter"]
    for _ in range(2 if key == "add" else 1):
        r = run(key, query)
        assert not r["ok"] and r["fix"]
        query = query[: r["start"]] + r["fix"] + query[r["end"] :]
    assert run(key, query)["ok"]
    assert run(key, query)["ok"]


def test_unseen_rows(database):
    r = run("filter", "select name,grade from students where grade <> 8")
    assert not r["ok"] and r["expected"] == r["rows"]
    assert "другом наборе" in r["note"]


def test_order(database):
    assert not run(
        "sort", "select name,grade from students order by grade desc,id desc"
    )["ok"]
    assert run("names", "select s.name as participant from students s order by s.name")[
        "ok"
    ]


def test_final(database):
    q = "select s.name,c.title from students s left join clubs c on s.club_id=c.id where s.grade=9"
    r = run("final", q)
    assert r["ok"] and ["Лиза", None] in r["rows"]
    assert not run("final", q.replace("left", "inner"))["ok"]


def test_insert_errors(database):
    assert run("add", "insert into clubs values (1,'Кино')")["fix"] == "4"
    assert not run("add", "insert into clubs values ('Кино',4)")["ok"]
    assert run("add", "insert into clubs(title,id) values ('Кино',4)")["ok"]


def test_mentor(database, monkeypatch, tmp_path):
    monkeypatch.setenv("ARENA_PROFILE_DIR", str(tmp_path))
    client = TestClient(app, headers={"X-Arena": "1"})
    assert client.post(
        "/api/account/signup", json={"name": "Ada", "password": "testing-only"}
    ).is_success
    monkeypatch.setenv("QWEN_API_KEY", "fake-test")

    def reply(messages):
        context = json.loads(messages[1]["content"])
        assert context["результат"] == [["Тимур", 10]]
        assert "Лиза" in context["проверка"]
        return mentor.Reply("Проверь знак сравнения.")

    monkeypatch.setattr(mentor, "completion", reply)
    res = client.post(
        "/api/practice/coach",
        json={
            "lesson": "filter",
            "query": practice.LESSONS["filter"]["starter"],
            "message": "Где Лиза?",
        },
    )
    assert res.json()["answer"] == "Проверь знак сравнения."
    assert res.json()["engine"] == "postgres"
    assert res.json()["sources"][0]["id"] == "filter"
