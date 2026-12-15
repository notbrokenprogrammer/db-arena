"""Exercise the Telegram sign-in boundary without a bot or external accounts."""

import time

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from arena import accounts, telegram
from arena.app import app


def browser(name=None):
    client = TestClient(app, headers={"X-Arena": "1"})
    if name:
        assert client.post(
            "/api/account/signup", json={"name": name, "password": "test-telegram"}
        ).is_success
    return client


@pytest.fixture
def ticket(monkeypatch, tmp_path):
    monkeypatch.setenv("ARENA_PROFILE_DIR", str(tmp_path))
    monkeypatch.setenv("TELEGRAM_CLIENT_ID", "34567890")
    monkeypatch.setattr(telegram, "_keys", {})
    monkeypatch.setattr(telegram, "_refresh", 0)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key(), as_dict=True)

    def jwks(url, **opts):
        assert url == "https://oauth.telegram.org/.well-known/jwks.json"
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={"keys": [dict(jwk, kid="demo", alg="RS256")]},
        )

    monkeypatch.setattr(httpx, "get", jwks)

    def new(client, mode="login", kid="demo", signer=key, **overrides):
        data = client.post("/api/telegram/prepare", json={"mode": mode}).json()
        now = int(time.time())
        payload = {
            "sub": "user_123",
            "iss": telegram.ISSUER,
            "aud": data["client_id"],
            "iat": now,
            "exp": now + 120,
            "nonce": data["nonce"],
        }
        token = jwt.encode(
            payload | overrides, signer, algorithm="RS256", headers={"kid": kid}
        )
        return {"mode": mode, "nonce": data["nonce"], "id_token": token}

    return new


def finish(c, data):
    return c.post("/api/telegram/finish", json=data)


def test_disabled(monkeypatch):
    monkeypatch.delenv("TELEGRAM_CLIENT_ID", raising=False)
    c = browser()
    assert c.post("/api/telegram/prepare", json={"mode": "login"}).status_code == 503
    assert "oauth.telegram.org" not in c.get("/").headers["content-security-policy"]


def test_link_login_replay_unlink(ticket):
    a = browser("Learner")
    guest = browser()
    assert "oauth.telegram.org" in a.get("/").headers["content-security-policy"]
    assert finish(guest, ticket(guest)).status_code == 403
    assert a.post("/api/telegram/prepare", json={"mode": "login"}).status_code == 409
    assert guest.post("/api/telegram/prepare", json={"mode": "link"}).status_code == 409
    assert a.post(
        "/api/practice",
        json={
            "engine": "sqlite",
            "lesson": "names",
            "query": "SELECT name FROM students",
        },
    ).json()["ok"]
    link = ticket(a, "link")
    other = browser("Second")
    assert finish(other, link).status_code == 401
    assert finish(a, link).json()["telegram_linked"]
    assert finish(a, link).status_code == 401
    assert finish(other, ticket(other, "link")).status_code == 409
    assert finish(a, ticket(a, "link", sub="different")).status_code == 409
    login = ticket(guest, aud=34567890)
    result = finish(guest, login).json()
    assert result["user"] == "Learner" and result["progress"] == {"sqlite": ["names"]}
    assert finish(browser(), login).status_code == 401
    with accounts.connection() as db:
        assert (
            db.execute("SELECT subject FROM telegram_links").fetchone()[0] != "user_123"
        )
    assert not a.post("/api/telegram/unlink", json={}).json()["telegram_linked"]
    assert guest.get("/api/account").json()["user"] is None
    assert finish(guest, ticket(guest)).status_code == 403
    assert a.get("/api/account").json()["user"] == "Learner"


def test_reject_invalid(ticket):
    c = browser()
    for params in [
        {"aud": "other"},
        {"iss": "https://example.com"},
        {"exp": 0},
        {"iat": 0},
        {"sub": ""},
        {"nonce": "wrong"},
        {"kid": "missing"},
        {"signer": rsa.generate_private_key(public_exponent=65537, key_size=2048)},
    ]:
        assert finish(c, ticket(c, **params)).status_code == 401
    expired = ticket(c)
    with accounts.connection() as db:
        db.execute("UPDATE telegram_challenges SET expires=0")
    assert finish(c, expired).status_code == 401
    assert c.get("/api/account").json() == {"user": None}
