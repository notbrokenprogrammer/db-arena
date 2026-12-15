"""Opt-in Telegram Login. A password account must be linked before first sign-in."""

import os
import re
import secrets
import sqlite3
import time
from threading import Lock
from typing import Literal

import httpx
import jwt
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from . import accounts

router = APIRouter(prefix="/api/telegram")
ISSUER = "https://oauth.telegram.org"
TTL = 300
_keys = {}
_refresh = 0.0
_lock = Lock()


def client_id():
    value = os.getenv("TELEGRAM_CLIENT_ID", "").strip()
    return value if re.fullmatch(r"[1-9][0-9]{0,14}", value) else None


def configured():
    audience = client_id()
    if not audience:
        raise HTTPException(503, "Вход через Telegram пока не подключён.")
    return audience


def key_for(kid):
    global _keys, _refresh
    with _lock:
        if time.monotonic() >= _refresh:
            try:
                response = httpx.get(
                    ISSUER + "/.well-known/jwks.json", timeout=5, trust_env=False
                )
                response.raise_for_status()
                _keys = {
                    k["kid"]: jwt.PyJWK.from_dict(k, algorithm="RS256").key
                    for k in response.json()["keys"]
                    if k.get("kty") == "RSA"
                    and k.get("alg", "RS256") == "RS256"
                    and k.get("use", "sig") == "sig"
                }
                if not _keys:
                    raise ValueError()
                _refresh = time.monotonic() + 300
            except (
                httpx.HTTPError,
                jwt.PyJWTError,
                ValueError,
                TypeError,
                KeyError,
            ) as exc:
                raise HTTPException(
                    503, "Не удалось получить ключи Telegram. Попробуй позже."
                ) from exc
        return _keys[kid]


class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["link", "login"]


class Ticket(Intent):
    nonce: str = Field(pattern=r"^[a-zA-Z0-9_-]{43}$")
    id_token: str = Field(min_length=10, max_length=7000)


def verify(ticket, audience):
    try:
        header = jwt.get_unverified_header(ticket.id_token)
        if header["alg"] != "RS256":
            raise ValueError()
        claims = jwt.decode(
            ticket.id_token,
            key_for(header["kid"]),
            algorithms=["RS256"],
            issuer=ISSUER,
            options={
                "require": ["iss", "aud", "sub", "exp", "iat", "nonce"],
                # Accept the single numeric bot ID or its string representation.
                "verify_aud": False,
            },
        )
        if (
            str(claims["aud"]) != audience
            or not claims["sub"]
            or claims["nonce"] != ticket.nonce
            or int(claims["iat"]) < time.time() - TTL
        ):
            raise ValueError()
        return accounts.digest(f"{ISSUER}/{audience}/{claims['sub']}")
    except (jwt.PyJWTError, ValueError, KeyError, TypeError, OverflowError) as exc:
        raise HTTPException(
            401, "Telegram не подтвердил вход. Повтори попытку."
        ) from exc


def context(db, request, mode):
    login = accounts.identify(db, request)
    if (mode == "link") != bool(login):
        raise HTTPException(409, "Профиль изменился. Обнови страницу.")
    session = accounts.digest(request.cookies[accounts.COOKIE]) if login else ""
    return login, session


@router.post("/prepare")
def prepare(data: Intent, request: Request):
    audience = configured()
    nonce = secrets.token_urlsafe(32)
    with accounts.connection() as db:
        _, session = context(db, request, data.mode)
        db.execute("DELETE FROM telegram_challenges WHERE expires<=?", (time.time(),))
        db.execute(
            "INSERT INTO telegram_challenges VALUES(?,?,?)",
            (accounts.digest(nonce), session, int(time.time()) + TTL),
        )
    return {"nonce": nonce, "client_id": audience}


@router.post("/finish")
def finish(data: Ticket, request: Request, response: Response):
    audience = configured()
    with accounts.connection() as db:
        login, session = context(db, request, data.mode)
        consumed = db.execute(
            "DELETE FROM telegram_challenges WHERE nonce=? AND session=? AND expires>?",
            (accounts.digest(data.nonce), session, time.time()),
        ).rowcount
    if not consumed:
        raise HTTPException(401, "Срок запроса истёк. Попробуй снова.")
    subject = verify(data, audience)
    with accounts.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        if (login, session) != context(db, request, data.mode):
            raise HTTPException(409, "Обнови страницу и повтори вход.")
        if login:
            try:
                db.execute("INSERT INTO telegram_links VALUES(?,?)", (login, subject))
            except sqlite3.IntegrityError as exc:
                raise HTTPException(
                    409, "Связь уже существует. Проверь настройки профиля."
                ) from exc
            return accounts.summary(db, login)
        row = db.execute(
            "SELECT login FROM telegram_links WHERE subject=?", (subject,)
        ).fetchone()
        if not row:
            raise HTTPException(
                403, "Сначала войди по паролю и привяжи Telegram в настройках."
            )
        return accounts.start_session(db, row[0], request, response)


@router.post("/unlink")
def unlink(request: Request):
    with accounts.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        login, _ = context(db, request, "link")
        if not db.execute(
            "DELETE FROM telegram_links WHERE login=?", (login,)
        ).rowcount:
            raise HTTPException(409, "Сначала привяжи Telegram в настройках.")
        db.execute(
            "DELETE FROM sessions WHERE login=? AND token<>?",
            (login, accounts.digest(request.cookies[accounts.COOKIE])),
        )
        return accounts.summary(db, login)
