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

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .engines import Engine

router = APIRouter(prefix="/api/account")
TTL = 30 * 24 * 3600
COOKIE = "arena_user"
slots = BoundedSemaphore(2)
USER_DAILY = 10
SITE_DAILY = 100


def public():
    return os.getenv("ARENA_PUBLIC") == "1"


@contextmanager
def connection():
    directory = Path(os.getenv("ARENA_PROFILE_DIR", ".arena"))
    directory.mkdir(exist_ok=True, parents=True, mode=0o700)
    with closing(sqlite3.connect(directory / "profiles.sqlite", timeout=4)) as db, db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS users(login TEXT PRIMARY KEY, display TEXT, salt BLOB, verifier BLOB, engine TEXT);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, login TEXT, expires INTEGER);
        CREATE TABLE IF NOT EXISTS ai_usage(day INTEGER, login TEXT, hits INTEGER, PRIMARY KEY(day,login));
        CREATE TABLE IF NOT EXISTS telegram_links(login TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS telegram_challenges(nonce TEXT PRIMARY KEY, session TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, creator TEXT, state TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS progress(login TEXT, engine TEXT, lesson TEXT, PRIMARY KEY(login, engine,lesson));
        """)
        yield db


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(max_length=32)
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


def reserve_ai(request):
    """Count attempts across workers and restarts, by UTC day."""
    with connection() as db:
        db.execute("BEGIN IMMEDIATE")
        login = identify(db, request)
        if not login:
            raise HTTPException(401, "Войди в профиль, чтобы спросить Qwen.")
        day = int(time.time()) // 86400
        db.execute("DELETE FROM ai_usage WHERE day < ?", (day,))
        total, user = db.execute(
            "SELECT COALESCE(SUM(hits),0), COALESCE(SUM(hits) FILTER (WHERE login=?),0) FROM ai_usage WHERE day=?",
            (login, day),
        ).fetchone()
        if total >= SITE_DAILY or user >= USER_DAILY:
            raise HTTPException(
                429,
                "Дневной лимит Qwen исчерпан. Новые запросы доступны с 03:00 по Москве.",
            )
        db.execute(
            "INSERT INTO ai_usage VALUES(?,?,1) ON CONFLICT(day,login) DO UPDATE SET hits=hits+1",
            (day, login),
        )


def summary(db, login):
    if not login:
        return {"user": None}
    display, engine = db.execute(
        "SELECT display,engine FROM users WHERE login=?", (login,)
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
        user=display, engine=engine, progress=progress, telegram_linked=bool(linked)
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
    if not re.fullmatch(r"[а-яёА-ЯЁa-zA-Z0-9._-]{3,24}", name):
        raise HTTPException(
            422,
            "Введи от 3 до 24 букв или цифр. Можно использовать точку, дефис и подчёркивание.",
        )
    if len(data.password) < 8 or not data.password.strip():
        raise HTTPException(422, "Используй пароль длиной от 8 до 128 символов.")
    if not slots.acquire(False):
        raise HTTPException(429, "Повтори вход через несколько секунд.")
    try:
        login = name.casefold()
        with connection() as db:
            row = db.execute(
                "SELECT salt,verifier FROM users WHERE login=?", (login,)
            ).fetchone()
            salt = row[0] if row else secrets.token_bytes(16)
            key = hashlib.scrypt(
                data.password.encode(),
                salt=salt,
                n=2**15,
                r=8,
                p=2,
                maxmem=64 * 1024 * 1024,
            )
            if mode == "signup":
                try:
                    db.execute(
                        "INSERT INTO users VALUES(?,?,?,?,?)",
                        (login, name, salt, key, data.engine),
                    )
                except sqlite3.IntegrityError as exc:
                    raise HTTPException(
                        409, "Этот логин занят. Выбери другой или войди."
                    ) from exc
            elif not row or not hmac.compare_digest(key, row[1]):
                raise HTTPException(401, "Проверь логин и пароль.")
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
    response.set_cookie(
        COOKIE,
        token,
        max_age=TTL,
        httponly=True,
        samesite="strict",
        secure=public() or request.url.scheme == "https",
    )
    return summary(db, login)
