"""Private, short-lived SQL races. Only the server picks tasks, time and points."""

from contextlib import contextmanager
import asyncio
import json
import secrets
import time
from typing import Literal, Annotated
from fastapi import Path
from threading import BoundedSemaphore, Lock
from fastapi.responses import StreamingResponse

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from . import accounts, engines, practice, guard

router = APIRouter(prefix="/api/rooms")
alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
capacity = 8
RoomCode = Annotated[str, Path(pattern=r"^[A-HJ-NP-Z2-9]{6}$")]
slots = BoundedSemaphore(4)

# Notifications carry no data. Every listener reads its own authenticated view
# after commit. SQLite remains authoritative across reconnects and restarts.
listeners = {}
listener_lock = Lock()


def notify(code):
    with listener_lock:
        for loop, event, _ in listeners.get(code, ()):
            if not loop.is_closed():
                loop.call_soon_threadsafe(event.set)


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    count: Literal[3, 5, 7] = 3
    minutes: Literal[3, 5, 10] = 5
    level: Literal["easy", "mixed"] = "easy"
    engine: engines.Engine = "sqlite"


class Submission(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    number: int = Field(ge=1, le=7)
    query: str = Field(min_length=1, max_length=1000)


def puzzles(level, count):
    rng = secrets.SystemRandom()
    pool = []

    def add(goal, sql):
        pool.append(dict(goal=goal, sql=sql, ordered="ORDER BY" in sql))

    grade = rng.choice([8, 9, 10])
    club = rng.choice([1, 2, 3])
    pupil = rng.choice(["Аня", "Лиза", "Марк", "Тимур", "Соня"])
    border = rng.choice([2, 3, 4])
    add(
        f"Покажи id и имя каждого ученика из {grade} класса.",
        "SELECT id,name FROM students WHERE grade=" + str(grade),
    )
    add(
        f"Покажи номер кружка и класс ученика с именем «{pupil}».",
        f"SELECT club_id,grade FROM students WHERE name='{pupil}'",
    )
    add(
        f"Покажи классы и имена учеников с номером id меньше {border}.",
        f"SELECT grade,name FROM students WHERE id<{border}",
    )
    add(
        f"Найди кружок с номером {club}. Выведи только его название.",
        f"SELECT title FROM clubs WHERE id={club}",
    )
    add(
        "Выведи номер и класс каждого ученика в порядке убывания id.",
        "SELECT id,grade FROM students ORDER BY id DESC",
    )
    add(
        "Выведи имя и номер ученика для всех, кто ещё не выбрал кружок.",
        "SELECT name,id FROM students WHERE club_id IS NULL",
    )
    add(
        f"Покажи имена и классы участников кружка № {club}.",
        f"SELECT name,grade FROM students WHERE club_id={club}",
    )
    add(
        "Покажи номер и название каждого кружка по убыванию номера.",
        "SELECT id,title FROM clubs ORDER BY id DESC",
    )
    if level == "easy":
        return rng.sample(pool, count)
    pool = []
    add(
        f"Выведи только количество учеников из {grade} класса.",
        f"SELECT COUNT(*) FROM students WHERE grade={grade}",
    )
    add(
        f"Покажи номера учеников из {grade} класса, у которых есть кружок. Выведи только id.",
        f"SELECT id FROM students WHERE grade={grade} AND club_id IS NOT NULL",
    )
    add(
        "Для каждого класса покажи его номер и количество учеников с кружком. Включи и классы, где это число равно нулю.",
        "SELECT grade,COUNT(club_id) FROM students GROUP BY grade",
    )
    add(
        f"Для участников кружка № {club} выведи имя и название кружка.",
        f"SELECT name,title FROM students JOIN clubs ON club_id=clubs.id WHERE club_id={club}",
    )
    add(
        "Покажи без повторов номера классов учеников с кружком в порядке убывания.",
        "SELECT DISTINCT grade FROM students WHERE club_id IS NOT NULL ORDER BY grade DESC",
    )
    add(
        "Выведи имя и название кружка для каждого ученика. Оставь учеников без кружка. Отсортируй по убыванию номера ученика.",
        "SELECT name,title FROM students LEFT JOIN clubs ON club_id=clubs.id ORDER BY students.id DESC",
    )
    add(
        "Покажи номер класса и самый маленький id ученика этого класса. По одной строке на класс.",
        "SELECT grade,MIN(id) FROM students GROUP BY grade",
    )
    add(
        f"Покажи имя и класс учеников с id от {border} включительно. Упорядочь по возрастанию класса, при равенстве по убыванию id.",
        f"SELECT name,grade FROM students WHERE id>={border} ORDER BY grade,id DESC",
    )
    return rng.sample(pool, count)


def now():
    return int(time.time() * 1000)


@contextmanager
def session(request, write=False):
    with accounts.connection() as db:
        if write:
            db.execute("BEGIN IMMEDIATE")
        login = accounts.identify(db, request)
        if not login:
            raise HTTPException(401, "Войди или создай профиль для игры.")
        yield db, login
        changed = db.total_changes
    if write and changed and "code" in request.path_params:
        notify(request.path_params["code"])


def read(db, code, login=None):
    row = db.execute(
        "SELECT state FROM rooms WHERE code=? AND expires>?", (code, now())
    ).fetchone()
    if not row:
        raise HTTPException(
            404, "Комната не найдена. Проверь код или создай новую игру."
        )
    room = json.loads(row[0])
    if login and login not in room["players"]:
        raise HTTPException(403, "Присоединись к комнате по коду.")
    return room


def save(db, room):
    db.execute(
        "UPDATE rooms SET state=? WHERE code=?",
        (json.dumps(room, ensure_ascii=False), room["code"]),
    )


def player(db, login):
    name = db.execute("SELECT display FROM users WHERE login=?", (login,)).fetchone()[0]
    return dict(name=name, score=0, elapsed=0)


def phase(room, t):
    if not room["start"]:
        return "waiting"
    if t < room["start"]:
        return "countdown"
    if t >= room["end"] or all(
        p["score"] == room["count"] for p in room["players"].values()
    ):
        return "finished"
    return "playing"


def view(room, login):
    t = now()
    state = phase(room, t)
    players = room["players"]
    score = players[login]["score"]
    order = sorted(players, key=lambda k: (-players[k]["score"], players[k]["elapsed"]))
    board = [dict(**players[k], host=k == room["owner"], me=k == login) for k in order]
    result = {k: room[k] for k in ("code", "minutes", "count", "level", "engine")}
    result.update(
        state=state,
        players=board,
        host=room["owner"] == login,
        remaining=max(0, (room["start"] if state == "countdown" else room["end"]) - t),
        score=score,
    )
    if state == "playing" and score < room["count"]:
        result["goal"] = room["tasks"][score]["goal"]
    if state == "finished":
        result["review"] = [
            dict(goal=p["goal"], solution=p["sql"]) for p in room["tasks"]
        ]
    return result


@router.post("")
def create(settings: Settings, request: Request):
    guard.throttle(request, ("create", 15, 60))
    with session(request, True) as (db, login):
        db.execute("DELETE FROM rooms WHERE expires<=?", (now(),))
        if (
            db.execute(
                "SELECT COUNT(*) FROM rooms WHERE creator=?", (login,)
            ).fetchone()[0]
            >= 30
        ):
            raise HTTPException(429, "За сутки можно создать до 30 игр.")
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        while db.execute("SELECT 1 FROM rooms WHERE code=?", (code,)).fetchone():
            code = "".join(secrets.choice(alphabet) for _ in range(6))
        room = dict(
            **settings.model_dump(),
            owner=login,
            code=code,
            start=0,
            end=0,
            players={login: player(db, login)},
        )
        db.execute(
            "INSERT INTO rooms(code,creator,state,expires) VALUES (?,?,?,?)",
            (code, login, json.dumps(room), now() + 86400000),
        )
        return view(room, login)


@router.get("/{code}")
def state(code: RoomCode, request: Request):
    with session(request) as (db, login):
        return view(read(db, code, login), login)


@router.get("/{code}/events")
async def events(code: RoomCode, request: Request):
    def authorize():
        with session(request) as (db, login):
            read(db, code, login)
            return login

    login = await asyncio.to_thread(authorize)
    signal = asyncio.Event()
    client = (asyncio.get_running_loop(), signal, login)
    with listener_lock:
        if (
            sum(map(len, listeners.values())) >= 128
            or sum(
                1
                for group in listeners.values()
                for _, _, name in group
                if name == login
            )
            >= 3
        ):
            raise guard.retry("Слишком много открытых вкладок игры.", 10)
        listeners.setdefault(code, set()).add(client)

    async def stream():
        while True:
            signal.clear()
            try:
                snapshot = await asyncio.to_thread(state, code, request)
            except HTTPException:
                return
            yield "data: " + json.dumps(snapshot, ensure_ascii=False) + "\n\n"
            if snapshot["state"] == "finished":
                return
            delay = (
                min(12, snapshot["remaining"] / 1000) if snapshot["remaining"] else 12
            )
            try:
                await asyncio.wait_for(signal.wait(), timeout=delay)
            except TimeoutError:
                pass

    # Clean up even if the client disconnects before the first event.
    class RoomStream(StreamingResponse):
        async def __call__(self, scope, receive, send):
            try:
                await super().__call__(scope, receive, send)
            finally:
                with listener_lock:
                    listeners[code].discard(client)
                    if not listeners[code]:
                        del listeners[code]

    return RoomStream(
        stream(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


@router.post("/{code}/join")
def join(code: RoomCode, request: Request):
    guard.throttle(request, ("join", 30, 60))
    with session(request, True) as (db, login):
        room = read(db, code)
        if login not in room["players"]:
            if room["start"] or len(room["players"]) >= capacity:
                raise HTTPException(
                    409, "Приём участников закрыт. Попроси код следующей игры."
                )
            room["players"][login] = player(db, login)
            save(db, room)
        return view(room, login)


@router.post("/{code}/start")
def start(code: RoomCode, request: Request):
    with session(request, True) as (db, login):
        room = read(db, code, login)
        if login != room["owner"]:
            raise HTTPException(403, "Игру запускает организатор.")
        if room["start"] or len(room["players"]) < 2:
            raise HTTPException(
                409, "Для старта нужны хотя бы два игрока в комнате ожидания."
            )
        room["tasks"] = puzzles(room["level"], room["count"])
        room["start"] = now() + 3000
        room["end"] = room["start"] + 60000 * room["minutes"]
        db.execute(
            "UPDATE rooms SET expires=? WHERE code=?", (room["start"] + 86400000, code)
        )
        save(db, room)
        return view(room, login)


@router.post("/{code}/leave")
def leave(code: RoomCode, request: Request):
    with session(request, True) as (db, login):
        room = read(db, code, login)
        if room["start"]:
            raise HTTPException(409, "Игра уже началась.")
        del room["players"][login]
        if not room["players"]:
            db.execute("DELETE FROM rooms WHERE code=?", (code,))
        else:
            if login == room["owner"]:
                room["owner"] = next(iter(room["players"]))
            save(db, room)
        return {"left": True}


def current(room, login, number):
    if (
        phase(room, now()) != "playing"
        or room["players"][login]["score"] + 1 != number
        or number > room["count"]
    ):
        raise HTTPException(409, "Задание уже закрыто. Обновляем счёт.")
    return room["tasks"][number - 1]


@router.post("/{code}/submit")
def submit(code: RoomCode, q: Submission, request: Request):
    with session(request) as (db, login):
        room = read(db, code, login)
        task = current(room, login, q.number)
    guard.throttle(request, ("submit", 40, 60, login))
    if not slots.acquire(False):
        raise HTTPException(429, "Много ответов одновременно. Попробуй ещё раз.")
    try:
        # The sandbox reuses the SELECT-only path; no client-supplied task or score.
        result = practice.check(
            practice.Attempt(engine=room["engine"], lesson="names", query=q.query), task
        )
    finally:
        slots.release()
    # Do not hold a write lock during SQL execution. Recheck after competing submissions.
    with session(request, True) as (db, login):
        room = read(db, code, login)
        current(room, login, q.number)
        if result["ok"]:
            me = room["players"][login]
            me["score"] += 1
            me["elapsed"] = now() - room["start"]
            save(db, room)
        return dict(ok=result["ok"], note=result["note"], room=view(room, login))
