"""Email is a private password-login alias, never a public player name."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from arena import accounts
from arena.app import app


def browser():
    return TestClient(app, headers={"X-Arena": "1"})


def auth(client, mode, name, password="local-test-password"):
    return client.post(
        "/api/account/" + mode,
        json={"name": name, "password": password, "engine": "sqlite"},
    )


def test_email_is_private_and_retains_progress(tmp_path):
    a, b = browser(), browser()
    address = "Ada.Lovelace+course-2026@example.org"
    signup = auth(a, "signup", "  " + address + "  ")
    assert signup.status_code == 200
    player = signup.json()["user"]
    assert player.startswith("Игрок-")
    assert "@" not in signup.text and "lovelace" not in signup.text.lower()
    assert auth(b, "signup", address.upper()).status_code == 409
    assert auth(b, "login", address, "another-password").status_code == 401
    assert b.get("/api/account").json() == {"user": None}
    assert a.post(
        "/api/practice",
        json={
            "engine": "sqlite",
            "lesson": "names",
            "query": "SELECT name FROM students",
        },
    ).json()["ok"]
    room = a.post("/api/rooms", json={"engine": "sqlite"}).json()
    assert auth(b, "signup", "Второй").is_success
    joined = b.post("/api/rooms/" + room["code"] + "/join", json={})
    assert joined.is_success and "@" not in joined.text
    assert {p["name"] for p in joined.json()["players"]} == {player, "Второй"}
    assert a.post("/api/account/logout", json={}).is_success
    profile = auth(a, "login", address.lower()).json()
    assert profile["user"] == player and profile["progress"] == {"sqlite": ["names"]}
    assert auth(browser(), "login", player).json() == profile
    assert b"lovelace" not in (tmp_path / "profiles.sqlite").read_bytes().lower()


def test_concurrent_signup_creates_only_one_player():
    def create(name):
        return auth(browser(), "signup", name).status_code

    with ThreadPoolExecutor(2) as pool:
        statuses = list(pool.map(create, ["a@example.com", "A@EXAMPLE.COM"]))
    assert sorted(statuses) == [200, 409]
    with accounts.connection() as db:
        for table in ("users", "email_links", "sessions"):
            assert db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 1


def test_mailbox_and_matching_nickname_are_separate():
    old = auth(browser(), "signup", "Мирик_27").json()
    address = "Мирик_27@пример.рф"
    assert auth(browser(), "login", address).status_code == 401
    new = auth(browser(), "signup", address).json()
    assert old["user"] != new["user"]
    assert auth(browser(), "login", "мирик_27").json() == old
    assert auth(browser(), "login", "мирик_27@xn--e1afmkfd.xn--p1ai").json() == new


@pytest.mark.parametrize(
    "name",
    ["nick name", "ab", "x" * 25, "@username", "a@", "a@b", "a b@x.org", "a@@x.org"],
)
def test_invalid_identifier(name):
    result = auth(browser(), "signup", name)
    assert result.status_code == 422
    assert "почт" in result.json()["detail"]
