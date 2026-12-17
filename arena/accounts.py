"""Local learner accounts in a persistent SQLite file, separate from exercises."""

import hashlib
import hmac
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager, closing
from threading import BoundedSemaphore
from typing import Literal

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .engines import Engine
from . import guard

router = APIRouter(prefix="/api/account")
TTL = 30 * 24 * 3600
COOKIE = "arena_user"
slots = BoundedSemaphore(2)


def public():
    return os.getenv("ARENA_PUBLIC") == "1"


@contextmanager
def connection():
    directory = Path(os.getenv("ARENA_PROFILE_DIR", ".arena"))
    directory.mkdir(exist_ok=True, parents=True, mode=0o700)
    with closing(sqlite3.connect(directory / "profiles.sqlite", timeout=4)) as db, db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS users(login TEXT PRIMARY KEY, display TEXT, salt BLOB, verifier BLOB, engine TEXT);
        CREATE TABLE IF NOT EXISTS email_links(address_key TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, login TEXT, expires INTEGER);
        CREATE TABLE IF NOT EXISTS ai_usage(day INTEGER, login TEXT, hits INTEGER, PRIMARY KEY(day,login));
        CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, creator TEXT, state TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS guard_secret(id INTEGER PRIMARY KEY, secret BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS attempts(bucket TEXT NOT NULL, expires REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS attempts_expires ON attempts(expires);
        CREATE INDEX IF NOT EXISTS attempts_bucket ON attempts(bucket);
        CREATE TABLE IF NOT EXISTS ai_calls(id TEXT PRIMARY KEY, started REAL NOT NULL, login TEXT NOT NULL,
            network TEXT NOT NULL, fingerprint TEXT NOT NULL, status TEXT NOT NULL, charge INTEGER NOT NULL, used INTEGER);
        CREATE INDEX IF NOT EXISTS ai_calls_started ON ai_calls(started);
        CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
        CREATE INDEX IF NOT EXISTS sessions_login ON sessions(login);
        CREATE INDEX IF NOT EXISTS rooms_expiry ON rooms(expires);
        CREATE INDEX IF NOT EXISTS rooms_creator ON rooms(creator);
        CREATE TABLE IF NOT EXISTS telegram_links(login TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS telegram_challenges(nonce TEXT PRIMARY KEY, session TEXT NOT NULL, expires INTEGER NOT NULL);

        CREATE TABLE IF NOT EXISTS progress(login TEXT, engine TEXT, lesson TEXT, PRIMARY KEY(login, engine,lesson));
        """)
        yield db


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(max_length=320)
    password: str = Field(max_length=128)
    engine: Engine = "postgres"


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def identify(db, request):
    token = request.cookies.get(COOKIE, "")
    if not token:
        return None
    row = db.execute(
        "SELECT login FROM sessions WHERE token=? AND expires>?",
        (digest(token), time.time()),
    ).fetchone()
    return row[0] if row else None


def password_key(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=2, maxmem=64 * 1024 * 1024
    )


def password_matches(row, password):
    # Telegram-only accounts and missing users still pay the same scrypt cost.
    salt = row[0] if row and row[0] else secrets.token_bytes(16)
    key = password_key(password, salt)
    return bool(row and row[1] and hmac.compare_digest(key, row[1]))


def signup_limit(request):
    guard.throttle(request, ("signup", 8, 3600), ("signup-day", 16, 86400))


def new_player(db, engine, salt=None, key=None):
    """Keep email and Telegram identifiers out of public names and game state."""
    while True:
        display = "Игрок-" + secrets.token_hex(4)
        login = display.casefold()
        if db.execute(
            "INSERT OR IGNORE INTO users VALUES (?,?,?,?,?)",
            (login, display, salt, key, engine),
        ).rowcount:
            return login


def identifier(name):
    if "@" in name:
        try:
            address = validate_email(name, check_deliverability=False).normalized
        except EmailNotValidError as exc:
            raise HTTPException(
                422, "Проверь адрес почты. Пример адреса — name@example.com."
            ) from exc
        # A private login alias only. Never treat it as verified mailbox ownership.
        with connection() as db:
            address_key = guard.opaque(db, "email:" + address.casefold())
            row = db.execute(
                "SELECT login FROM email_links WHERE address_key=?", (address_key,)
            ).fetchone()
        return (row[0] if row else None), address_key
    if not re.fullmatch(r"[а-яёА-ЯЁa-zA-Z0-9._-]{3,24}", name):
        raise HTTPException(
            422,
            "Введи почту или логин из 3–24 символов без пробелов. "
            "Подойдут русские и английские буквы, цифры, точка, дефис и подчёркивание.",
        )
    return name.casefold(), None


def summary(db, login):
    if not login:
        return {"user": None}
    display, engine, has_password = db.execute(
        "SELECT display,engine,verifier IS NOT NULL FROM users WHERE login=?", (login,)
    ).fetchone()
    progress = {}
    for e, key in db.execute(
        "SELECT engine,lesson FROM progress WHERE login=?", (login,)
    ):
        progress.setdefault(e, []).append(key)
    linked = db.execute(
        "SELECT 1 FROM telegram_links WHERE login=?", (login,)
    ).fetchone()
    return dict(
        user=display,
        engine=engine,
        progress=progress,
        telegram_linked=bool(linked),
        has_password=bool(has_password),
    )


@router.get("")
def current(request: Request):
    with connection() as db:
        return summary(db, identify(db, request))


@router.post("/logout")
def logout(request: Request, response: Response):
    with connection() as db:
        db.execute(
            "DELETE FROM sessions WHERE token=?",
            (digest(request.cookies.get(COOKIE, "")),),
        )
    response.delete_cookie(COOKIE, path="/")
    return {"user": None}


def record(request, engine, lesson):
    if not request.cookies.get(COOKIE):
        return
    with connection() as db:
        login = identify(db, request)
        if login:
            db.execute(
                "INSERT OR IGNORE INTO progress VALUES(?,?,?)", (login, engine, lesson)
            )
            db.execute("UPDATE users SET engine=? WHERE login=?", (engine, login))


@router.post("/{mode}")
def account(
    mode: Literal["signup", "login"],
    data: Credentials,
    request: Request,
    response: Response,
):
    name = data.name.strip()
    login, address_key = identifier(name)
    if len(data.password) < 8 or not data.password.strip():
        raise HTTPException(422, "Используй пароль длиной от 8 до 128 символов.")
    if mode == "signup":
        signup_limit(request)
    else:
        guard.throttle(
            request, ("login", 20, 300), ("login-name", 10, 300, login or address_key)
        )
    if not slots.acquire(False):
        raise HTTPException(429, "Повтори вход через несколько секунд.")
    try:
        with connection() as db:
            if mode == "signup":
                salt = secrets.token_bytes(16)
                key = password_key(data.password, salt)
                try:
                    if address_key:
                        login = new_player(db, data.engine, salt, key)
                        db.execute(
                            "INSERT INTO email_links VALUES(?,?)", (address_key, login)
                        )
                    else:
                        db.execute(
                            "INSERT INTO users VALUES(?,?,?,?,?)",
                            (login, name, salt, key, data.engine),
                        )
                except sqlite3.IntegrityError as exc:
                    raise HTTPException(
                        409,
                        "Эта почта уже используется. Войди с паролем или выбери другой адрес."
                        if address_key
                        else "Этот логин занят. Выбери другой или войди.",
                    ) from exc
            else:
                row = db.execute(
                    "SELECT salt,verifier FROM users WHERE login=?", (login,)
                ).fetchone()
                if not password_matches(row, data.password):
                    raise HTTPException(401, "Проверь данные для входа и пароль.")
            return start_session(db, login, request, response)
    finally:
        slots.release()


def start_session(db, login, request, response):
    token = secrets.token_urlsafe(32)
    db.execute(
        "DELETE FROM sessions WHERE expires<=? OR token=?",
        (time.time(), digest(request.cookies.get(COOKIE, ""))),
    )
    db.execute(
        "INSERT INTO sessions VALUES (?,?,?)",
        (digest(token), login, int(time.time()) + TTL),
    )
    db.execute(
        """DELETE FROM sessions WHERE login=? AND rowid NOT IN
                (SELECT rowid FROM sessions WHERE login=? ORDER BY rowid DESC LIMIT 8)""",
        (login, login),
    )
    set_cookie(response, request, token, TTL)
    return summary(db, login)


def set_cookie(response, request, token, lifetime):
    response.set_cookie(
        COOKIE,
        token,
        max_age=lifetime,
        httponly=True,
        samesite="strict",
        secure=public() or request.url.scheme == "https",
    )
