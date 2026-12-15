import sqlite3
from contextlib import contextmanager
import hashlib
import base64
import re
import os
from pathlib import Path
from threading import BoundedSemaphore

import httpx
import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import mentor, practice, engines, accounts, rooms, telegram, budget, guard


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web/out"


# Only allow the inline bootstrap generated in the trusted static Next.js build.
def script_hashes():
    page = (WEB / "index.html").read_bytes()
    hashes = [
        "'sha256-" + base64.b64encode(hashlib.sha256(script).digest()).decode() + "'"
        for script in re.findall(rb"<script[^>]*>(.*?)</script>", page, re.S)
        if script
    ]
    return " ".join(hashes)


SCRIPT_HASHES = script_hashes()
load_dotenv(ROOT / ".env")
app = FastAPI(title="DB Arena", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
)
ai_slots = BoundedSemaphore(2)


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    # FastAPI's default validation response includes the submitted values.
    return JSONResponse({"detail": "Проверь поля и длину сообщения."}, status_code=422)


@app.exception_handler(sqlite3.Error)
async def storage_unavailable(request, exc):
    return JSONResponse(
        {"detail": "Хранилище временно недоступно. Повтори попытку позже."},
        status_code=503,
    )


@app.middleware("http")
async def restrict(request: Request, call_next):
    if request.method == "POST":
        origin = request.headers.get("origin")
        expected = os.getenv("ARENA_ORIGIN", "").rstrip("/")
        if request.headers.get("sec-fetch-site") in {"cross-site", "same-site"} or (
            origin and (origin == "null" or (expected and origin != expected))
        ):
            return JSONResponse(
                {"detail": "Открой DB Arena в отдельной вкладке."}, status_code=403
            )
        if (
            request.headers.get("x-arena") != "1"
            or request.headers.get("content-type", "").split(";")[0]
            != "application/json"
        ):
            return JSONResponse(
                {"detail": "Ожидается запрос DB Arena"}, status_code=403
            )
        length = request.headers.get("content-length", "")
        if not re.fullmatch(r"[0-9]{1,6}", length) or int(length) > 8192:
            return JSONResponse({"detail": "Слишком большой запрос"}, status_code=413)
        if len(await request.body()) > 8192:
            return JSONResponse({"detail": "Слишком большой запрос"}, status_code=413)
    response = await call_next(request)
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=(), payment=()"
    )
    response.headers["X-Frame-Options"] = "DENY"
    sdk = " https://oauth.telegram.org" if telegram.client_id() else ""
    response.headers["Content-Security-Policy"] = (
        f"default-src 'self'; script-src 'self' {SCRIPT_HASHES}; connect-src 'self'{sdk}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = (
        "public, max-age=31536000, immutable"
        if request.url.path.startswith("/_next/static/") and response.status_code == 200
        else "no-store"
    )
    return response


def database_ready():
    dsn = os.getenv("ARENA_DSN")
    if not dsn:
        return False
    try:
        with psycopg.connect(dsn, connect_timeout=3) as db:
            return (
                db.info.dbname == "db_arena"
                and db.execute(
                    "SELECT has_database_privilege(current_database(), 'TEMPORARY')"
                ).fetchone()[0]
            )
    except (psycopg.Error, ValueError):
        return False


@app.get("/api/status")
def status(request: Request):
    state = {"app": "db-arena", "live": database_ready(), "ai": budget.available()}
    if state["ai"]:
        with accounts.connection() as db:
            state["ai"] = bool(accounts.identify(db, request))
        state["ai_daily"] = budget.limit("USER_DAILY", 10)
    return state


@app.get("/api/practice/quota")
def personal_quota(request: Request):
    login = budget.identify(request)
    with accounts.connection() as db:
        return budget.quota(db, login)


@app.get("/practice.html")
@app.get("/")
def home():
    return FileResponse(WEB / "index.html")


app.include_router(accounts.router)
app.include_router(telegram.router)
app.include_router(rooms.router)

practice_slots = BoundedSemaphore(4)


@contextmanager
def practice_slot():
    if not practice_slots.acquire(blocking=False):
        raise HTTPException(429, "Все места заняты, попробуй через несколько секунд.")
    try:
        yield
    finally:
        practice_slots.release()


@app.post("/api/practice")
def practice_run(q: practice.Attempt, request: Request):
    with practice_slot():
        result = practice.check(q)
        if result["ok"]:
            accounts.record(request, q.engine, q.lesson)
        return result


@app.get("/api/practice/solution/{lesson}")
def solution(lesson: practice.SqlKey, engine: engines.Engine):
    # Preview the bundled answer without recording it as a learner submission.
    attempt = practice.Attempt(lesson=lesson, engine=engine, query="")
    attempt.query = practice.lesson_for(attempt)["solution"]
    with practice_slot():
        result = practice.check(attempt)
    if not result["ok"]:
        raise HTTPException(503, "Не удалось проверить пример.")
    return {"columns": result["columns"], "rows": result["rows"]}


@app.post("/api/practice/quiz")
def quiz(q: practice.Quiz, request: Request):
    lesson = practice.LESSONS[q.lesson]
    ok = q.choice == lesson["answer"]
    if ok:
        accounts.record(request, q.engine, q.lesson)
    return {"ok": ok, "note": lesson["feedback"][q.choice]}


@app.get("/api/practice/engines")
def available_engines():
    state = {
        "versions": engines.versions(),
        "ai": budget.available(),
        "telegram_id": telegram.client_id(),
    }
    if state["ai"]:
        state["ai_daily"] = budget.limit("USER_DAILY", 10)
    return state


@app.get("/api/practice/examples/{key}")
def practice_demo(key: str):
    if key not in engines.EXAMPLES:
        raise HTTPException(404)
    with practice_slot():
        return engines.demo(key, practice.TABLES)


@app.post("/api/practice/compare")
def practice_compare(q: practice.Attempt):
    with practice_slot():
        runs = {}
        for engine in engines.NAMES:
            try:
                runs[engine] = practice.check(q.model_copy(update={"engine": engine}))
            except HTTPException as e:
                runs[engine] = {"error": e.detail}
        return {"runs": runs}


@app.post("/api/practice/coach")
def practice_coach(q: practice.Ask, request: Request):
    login = budget.identify(request)
    guard.throttle(request, ("ai-endpoint", 30, 60))
    if not ai_slots.acquire(blocking=False):
        raise guard.retry("Наставник занят. Попробуй через несколько секунд.", 5)
    try:
        with practice_slot():
            messages, cards = practice.coach_prompt(q)
        ticket = budget.reserve(request, login, q, messages)
        try:
            reply = mentor.completion(messages)
        except httpx.TimeoutException as exc:
            budget.finish(ticket, login, False)
            raise HTTPException(504, "Qwen не ответил вовремя.") from exc
        except Exception as exc:
            budget.finish(ticket, login, False)
            raise HTTPException(502, "Наставник временно недоступен.") from exc
        quota = budget.finish(ticket, login, True, reply.tokens)
        return dict(answer=reply.answer, sources=cards, engine=q.engine, quota=quota)
    finally:
        ai_slots.release()


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
