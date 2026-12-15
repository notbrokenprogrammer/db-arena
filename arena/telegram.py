"""Telegram sign-in, explicit linking and verified password enrollment."""

import base64
import hashlib
from functools import lru_cache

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

from . import accounts, guard, engines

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
                _refresh = time.monotonic() + 15
                _keys = {}
                raise HTTPException(
                    503, "Не удалось получить ключи Telegram. Попробуй позже."
                ) from exc
        if not _keys:
            raise HTTPException(503, "Ключи Telegram временно недоступны.")
        return _keys[kid]


class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["link", "login", "access", "password"]


class Ticket(Intent):
    nonce: str = Field(pattern=r"^[a-zA-Z0-9_-]{43}$")
    id_token: str = Field(min_length=10, max_length=7000)
    password: str = Field(default="", max_length=128)
    engine: engines.Engine = "postgres"


class Confirm(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=8, max_length=128)


# A remote script on the password form would have full page access. Serve only
# this reviewed build. An upstream change disables Telegram until reviewed.
SDK_DIGEST = "oLZJtK+63+e3a8oZIu0/czx25Onhdqpor29JptSgzvgerUC/Rg0XQRdpfgJP+p4Y"


@lru_cache(maxsize=1)
def sdk_source():
    try:
        r = httpx.get(ISSUER + "/js/telegram-login.js?6", timeout=6, trust_env=False)
        r.raise_for_status()
        if hashlib.sha384(r.content).digest() != base64.b64decode(SDK_DIGEST):
            raise ValueError()
        # The SDK normally infers the OAuth origin from its script URL. When
        # cached here it must still open and trust only the Telegram origin.
        line = b"var OIDC_ORIGIN = getScriptOrigin('https://oauth.telegram.org', 'https://oauth.tg.dev');"
        if r.content.count(line) != 1:
            raise ValueError()
        return r.content.replace(
            line, b"var OIDC_ORIGIN = 'https://oauth.telegram.org';"
        )
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(503, "Не удалось проверить библиотеку Telegram.") from exc


@router.get("/sdk.js")
def sdk(request: Request):
    configured()
    guard.throttle(request, ("tg-sdk", 40, 60))
    return Response(sdk_source(), media_type="application/javascript")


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
    if (mode in ("link", "password")) != bool(login):
        raise HTTPException(409, "Профиль изменился. Обнови страницу.")
    token = request.cookies.get(accounts.COOKIE)
    session = accounts.digest(token) if token else ""
    return login, session


@router.post("/prepare")
def prepare(data: Intent, request: Request, response: Response):
    audience = configured()
    guard.throttle(request, ("tg-prepare", 30, 60))
    nonce = secrets.token_urlsafe(32)
    with accounts.connection() as db:
        login, session = context(db, request, data.mode)
        if not login:
            # A signed response must also come from the browser that started
            # this flow. The anonymous cookie cannot authenticate an account.
            visitor = request.cookies.get(accounts.COOKIE, "")
            if not re.fullmatch(r"[a-zA-Z0-9_-]{43}", visitor):
                visitor = secrets.token_urlsafe(32)
            accounts.set_cookie(response, request, visitor, TTL)
            session = accounts.digest(visitor)
        db.execute("DELETE FROM telegram_challenges WHERE expires<=?", (time.time(),))
        db.execute(
            "INSERT INTO telegram_challenges VALUES(?,?,?)",
            (accounts.digest(data.mode + nonce), session, int(time.time()) + TTL),
        )
    return {"nonce": nonce, "client_id": audience}


def confirm_password(request, login, password):
    guard.throttle(request, ("login", 20, 300), ("login-name", 10, 300, login))
    if not accounts.slots.acquire(False):
        raise guard.retry("Повтори вход через несколько секунд.", 5)
    try:
        with accounts.connection() as db:
            row = db.execute(
                "SELECT salt,verifier FROM users WHERE login=?", (login,)
            ).fetchone()
        if not accounts.password_matches(row, password):
            raise HTTPException(401, "Проверь пароль профиля.")
    finally:
        accounts.slots.release()


def enroll_password(password):
    if len(password) < 8 or not password.strip():
        raise HTTPException(422, "Придумай пароль от 8 до 128 символов.")
    if not accounts.slots.acquire(False):
        raise guard.retry("Повтори попытку через несколько секунд.", 5)
    try:
        salt = secrets.token_bytes(16)
        return salt, accounts.password_key(password, salt)
    finally:
        accounts.slots.release()


def owner(db, subject):
    row = db.execute(
        "SELECT login FROM telegram_links WHERE subject=?", (subject,)
    ).fetchone()
    return row[0] if row else None


@router.post("/finish")
def finish(data: Ticket, request: Request, response: Response):
    audience = configured()
    guard.throttle(request, ("tg-finish", 16, 60))
    with accounts.connection() as db:
        login, session = context(db, request, data.mode)
        consumed = db.execute(
            "DELETE FROM telegram_challenges WHERE nonce=? AND session=? AND expires>?",
            (accounts.digest(data.mode + data.nonce), session, time.time()),
        ).rowcount
    if not consumed:
        raise HTTPException(401, "Срок запроса истёк. Попробуй снова.")
    subject = verify(data, audience)
    new_user = False
    if data.mode == "link":
        confirm_password(request, login, data.password)
    elif data.mode == "password":
        salt, key = enroll_password(data.password)
    elif data.mode == "access":
        with accounts.connection() as db:
            new_user = owner(db, subject) is None
        if new_user:
            accounts.signup_limit(request)

    with accounts.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        if (login, session) != context(db, request, data.mode):
            raise HTTPException(409, "Обнови страницу и повтори вход.")
        linked = owner(db, subject)
        if data.mode == "password":
            if linked != login:
                raise HTTPException(403, "Подтверди вход тем же аккаунтом Telegram.")
            if not db.execute(
                "UPDATE users SET salt=?,verifier=? WHERE login=? AND verifier IS NULL",
                (salt, key, login),
            ).rowcount:
                raise HTTPException(409, "Пароль уже установлен.")
            db.execute("DELETE FROM sessions WHERE login=?", (login,))
            return accounts.start_session(db, login, request, response)
        if data.mode == "link":
            try:
                db.execute("INSERT INTO telegram_links VALUES(?,?)", (login, subject))
            except sqlite3.IntegrityError as exc:
                raise HTTPException(
                    409, "Связь уже существует. Проверь настройки профиля."
                ) from exc
            return accounts.summary(db, login)
        if not linked:
            if data.mode != "access" or not new_user:
                raise HTTPException(
                    403, "Сначала войди по паролю и привяжи Telegram в настройках."
                )
            # Never match by Telegram display name, phone, or local username.
            while True:
                display = "Игрок-" + secrets.token_hex(4)
                linked = display.casefold()
                if db.execute(
                    "INSERT OR IGNORE INTO users VALUES (?,?,NULL,NULL,?)",
                    (linked, display, data.engine),
                ).rowcount:
                    break
            db.execute("INSERT INTO telegram_links VALUES(?,?)", (linked, subject))
        return accounts.start_session(db, linked, request, response)


@router.post("/unlink")
def unlink(data: Confirm, request: Request, response: Response):
    with accounts.connection() as db:
        login, session = context(db, request, "link")
    confirm_password(request, login, data.password)
    with accounts.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        if (login, session) != context(db, request, "link"):
            raise HTTPException(409, "Обнови страницу и повтори вход.")
        if not db.execute(
            "DELETE FROM telegram_links WHERE login=?", (login,)
        ).rowcount:
            raise HTTPException(409, "Сначала привяжи Telegram в настройках.")
        db.execute("DELETE FROM sessions WHERE login=?", (login,))
        return accounts.start_session(db, login, request, response)
