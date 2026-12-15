import json
import os
from pathlib import Path
from uuid import uuid4
from threading import BoundedSemaphore, Lock

import httpx
import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import mentor, practice, engines, accounts
from .engine import experiment
from .mentor import Experiment, Question

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "docs"
load_dotenv(ROOT / ".env")
app = FastAPI(title="DB Arena", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
)
ai_slots = BoundedSemaphore(2)
history = {}
history_lock = Lock()


@app.middleware("http")
async def restrict(request: Request, call_next):
    if request.method == "POST":
        if (
            request.headers.get("x-arena") != "1"
            or request.headers.get("content-type", "").split(";")[0]
            != "application/json"
        ):
            return JSONResponse(
                {"detail": "Ожидается запрос DB Arena"}, status_code=403
            )
        if (
            not request.headers.get("content-length", "").isdigit()
            or int(request.headers["content-length"]) > 8192
        ):
            return JSONResponse({"detail": "Слишком большой запрос"}, status_code=413)
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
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
                    "SELECT has_database_privilege(current_database(), 'CREATE')"
                ).fetchone()[0]
            )
    except (psycopg.Error, ValueError):
        return False


@app.get("/api/status")
def status(request: Request):
    state = {"app": "db-arena", "live": database_ready(), "ai": mentor.configured()}
    if accounts.public() and state["ai"]:
        with accounts.connection() as db:
            state["ai"] = bool(accounts.identify(db, request))
        state["ai_daily"] = accounts.USER_DAILY
    return state


@app.post("/api/run")
def execute(spec: Experiment):
    dsn = os.getenv("ARENA_DSN")
    if not dsn:
        raise HTTPException(503, "Для экспериментов настройте ARENA_DSN")
    try:
        run = experiment(dsn, spec.case, spec.variant, spec.order)
    except (psycopg.Error, ValueError, TimeoutError, RuntimeError) as exc:
        raise HTTPException(
            503, "Учебная база недоступна. Проверьте ARENA_DSN и имя db_arena."
        ) from exc
    result = {**run, "run_id": uuid4().hex, "live": True}
    with history_lock:
        history[result["run_id"]] = result
        if len(history) > 200:
            history.pop(next(iter(history)), None)
    return result


def with_ai(request, fn):
    if not mentor.configured():
        raise HTTPException(503, "Qwen не настроен")
    if not ai_slots.acquire(blocking=False):
        raise HTTPException(429, "Оба места заняты")
    try:
        if accounts.public():
            accounts.reserve_ai(request)
        return fn()
    except HTTPException:
        raise
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "Qwen не ответил вовремя") from exc
    except Exception as exc:
        raise HTTPException(502, "Наставник временно недоступен") from exc
    finally:
        ai_slots.release()


@app.post("/api/coach")
def coach(q: Question, request: Request):
    run = history.get(q.run_id)
    if q.run_id and (
        not run or any(run[k] != getattr(q, k) for k in ("case", "variant", "order"))
    ):
        raise HTTPException(409, "Нужен новый запуск")
    return with_ai(request, lambda: mentor.guide(q, run, execute))


@app.post("/api/challenge/{index}")
def challenge(index: int, request: Request):
    tasks = json.loads(
        (WEB / "tasks.js")
        .read_text(encoding="utf-8")
        .split("window.TASKS = ", 1)[1]
        .rstrip(";\n")
    )
    if not 0 <= index < len(tasks):
        raise HTTPException(404)
    if not database_ready():
        raise HTTPException(503, "Учебная база недоступна")
    return with_ai(request, lambda: mentor.generate(tasks[index], execute))


@app.get("/")
def home():
    return FileResponse(WEB / "practice.html")


app.include_router(accounts.router)

practice_slots = BoundedSemaphore(4)


@app.post("/api/practice")
def practice_run(q: practice.Attempt, request: Request):
    if not practice_slots.acquire(blocking=False):
        raise HTTPException(429, "Все места заняты, попробуй через несколько секунд.")
    try:
        result = practice.check(q)
        if result["ok"]:
            accounts.record(request, q.engine, q.lesson)
        return result
    finally:
        practice_slots.release()


@app.post("/api/practice/quiz")
def quiz(q: practice.Quiz, request: Request):
    lesson = practice.LESSONS[q.lesson]
    ok = q.choice == lesson["answer"]
    if ok:
        accounts.record(request, q.engine, q.lesson)
    return {"ok": ok, "note": lesson["feedback"][q.choice]}


@app.get("/api/practice/engines")
def available_engines():
    state = {"versions": engines.versions(), "ai": mentor.configured()}
    if accounts.public() and state["ai"]:
        state["ai_daily"] = accounts.USER_DAILY
    return state


@app.get("/api/practice/examples/{key}")
def practice_demo(key: str):
    if key not in engines.EXAMPLES:
        raise HTTPException(404)
    with practice_slots:
        return engines.demo(key, practice.TABLES)


@app.post("/api/practice/compare")
def practice_compare(q: practice.Attempt):
    with practice_slots:
        runs = {}
        for engine in engines.NAMES:
            try:
                runs[engine] = practice.check(q.model_copy(update={"engine": engine}))
            except HTTPException as e:
                runs[engine] = {"error": e.detail}
        return {"runs": runs}


@app.post("/api/practice/coach")
def practice_coach(q: practice.Ask, request: Request):
    return with_ai(request, lambda: practice.help_sql(q))


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
