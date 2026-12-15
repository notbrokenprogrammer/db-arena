"""Atomic Qwen reservations in the same persistent database as profiles.

A worker never holds a database lock during an external call. A crash or
unknown provider usage leaves the reservation charged until the period rolls.
"""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import secrets
import time

from fastapi import HTTPException

from . import accounts, guard, mentor

DAY = 86400
LEASE = 120
COOLDOWN = 5
DUPLICATE_SECONDS = 60


def limit(name, default):
    value = os.getenv("QWEN_" + name, str(default)).strip()
    if not value.isascii() or not value.isdigit() or len(value) > 9:
        return 0
    return int(value)


def paused():
    return (Path(os.getenv("ARENA_PROFILE_DIR", ".arena")) / "qwen.paused").exists()


def available():
    return (
        mentor.configured()
        and not paused()
        and all(
            (
                limit("DAILY_TOKENS", 120000),
                limit("MONTHLY_TOKENS", 1500000),
                limit("USER_DAILY", 10),
                limit("SITE_DAILY", 100),
                limit("NETWORK_DAILY", 30),
            )
        )
    )


def allowed(login):
    whitelist = os.getenv("QWEN_ALLOWED_USERS", "").strip()
    return not whitelist or login in {
        s.strip().casefold() for s in whitelist.split(",")
    }


def month_start(now):
    return int(
        datetime.fromtimestamp(now, timezone.utc)
        .replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        .timestamp()
    )


def totals(db, now):
    day = int(now) // DAY
    counts = db.execute(
        "SELECT COALESCE(SUM(hits),0) FROM ai_usage WHERE day=?", (day,)
    ).fetchone()[0]
    today, month = db.execute(
        """SELECT COALESCE(SUM(charge) FILTER (WHERE started>=?),0),COALESCE(SUM(charge),0)
           FROM ai_calls WHERE started>=?""",
        (day * DAY, month_start(now)),
    ).fetchone()
    return counts, today, month


def quota(db, login, now=None):
    if now is None:
        now = time.time()
    row = db.execute(
        "SELECT hits FROM ai_usage WHERE day=? AND login=?", (int(now) // DAY, login)
    ).fetchone()
    maximum = limit("USER_DAILY", 10)
    return dict(
        limit=maximum,
        remaining=max(0, maximum - (row[0] if row else 0)),
        resets=(int(now) // DAY + 1) * DAY,
        allowed=allowed(login),
    )


def identify(request):
    if not available():
        raise HTTPException(
            503, "Наставник временно отключён. Подсказки курса доступны."
        )
    with accounts.connection() as db:
        login = accounts.identify(db, request)
    if not login:
        raise HTTPException(401, "Войди в профиль, чтобы спросить Qwen.")
    if not allowed(login):
        raise HTTPException(
            403, "Qwen недоступен для этого профиля. Используй подсказку курса."
        )
    return login


def reserve(request, login, question, messages):
    # Bound the actual UTF-8 prompt, including result rows, examples and history.
    size = sum(len(m["content"].encode("utf-8")) for m in messages)
    if size > mentor.MAX_PROMPT_BYTES:
        raise HTTPException(
            422, "Слишком длинный запрос к наставнику. Сократи вопрос или SQL."
        )
    # Conservative estimate, with room for message formatting. This is not a
    # billing guarantee. The provider reports the measured usage on success.
    charge = size + 256 + mentor.MAX_OUTPUT
    now = time.time()
    day = int(now) // DAY
    with accounts.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        if accounts.identify(db, request) != login:
            raise HTTPException(401, "Войди в профиль заново.")
        if not available() or not allowed(login):
            raise HTTPException(503, "Наставник сейчас недоступен.")
        db.execute("DELETE FROM ai_calls WHERE started<?", (now - 32 * DAY,))
        db.execute("DELETE FROM ai_usage WHERE day<?", (day,))
        net = guard.opaque(db, "ai:" + guard.network(request))
        fingerprint = guard.opaque(
            db,
            json.dumps(
                [
                    login,
                    question.lesson,
                    question.engine,
                    question.query.strip(),
                    question.choice,
                    " ".join(question.message.casefold().split()),
                ],
                ensure_ascii=False,
            ),
        )
        count, today, month = totals(db, now)
        if count >= limit("SITE_DAILY", 100):
            raise guard.retry(
                "Общий лимит вопросов на сегодня исчерпан. Обновится в 03:00 по Москве.",
                (day + 1) * DAY - now,
            )
        if not quota(db, login, now)["remaining"]:
            raise guard.retry(
                "Дневной лимит Qwen исчерпан. Обновится в 03:00 по Москве.",
                (day + 1) * DAY - now,
            )
        if month + charge > limit("MONTHLY_TOKENS", 1500000):
            raise HTTPException(
                429,
                "Для запроса не хватает месячного бюджета Qwen. Используй подсказку курса.",
            )
        if today + charge > limit("DAILY_TOKENS", 120000):
            raise guard.retry(
                "Для запроса не хватает дневного бюджета Qwen. Используй подсказку курса.",
                (day + 1) * DAY - now,
            )
        net_day = db.execute(
            "SELECT count(*) FROM ai_calls WHERE started>=? AND network=?",
            (day * DAY, net),
        ).fetchone()[0]
        if net_day >= limit("NETWORK_DAILY", 30):
            raise guard.retry(
                "Дневной лимит Qwen для этой сети исчерпан.", (day + 1) * DAY - now
            )
        recent = db.execute(
            """SELECT started,login,network,fingerprint,status FROM ai_calls
            WHERE started>? ORDER BY started DESC""",
            (now - LEASE,),
        ).fetchall()
        pending = [r for r in recent if r[4] == "pending"]
        if any(r[1] == login for r in pending):
            raise guard.retry("Предыдущий вопрос ещё обрабатывается.", 5)
        if len(pending) >= 2:
            raise guard.retry("Наставник занят. Попробуй через несколько секунд.", 5)
        if len(recent) >= 3 and all(r[4] == "failed" for r in recent[:3]):
            raise guard.retry(
                "Qwen временно не отвечает. Попробуй через пару минут.",
                recent[2][0] + LEASE - now,
                503,
            )
        user = [r for r in recent if r[1] == login]
        if user and now - user[0][0] < COOLDOWN:
            raise guard.retry(
                "Подожди несколько секунд перед новым вопросом.",
                user[0][0] + COOLDOWN - now,
            )
        for started, _, _, last, status in user:
            if (
                last == fingerprint
                and status == "done"
                and now - started < DUPLICATE_SECONDS
            ):
                raise guard.retry(
                    "Этот вопрос уже разобран. Уточни вопрос или измени SQL.",
                    started + DUPLICATE_SECONDS - now,
                )
        minute = [r for r in recent if now - r[0] < 60]
        for rows, cap in (
            (minute, 15),
            ([r for r in minute if r[2] == net], 8),
            ([r for r in minute if r[1] == login], 3),
        ):
            if len(rows) >= cap:
                raise guard.retry(
                    "Слишком много вопросов подряд. Подожди минуту.",
                    rows[cap - 1][0] + 60 - now,
                )
        ticket = secrets.token_hex(16)
        db.execute(
            "INSERT INTO ai_calls VALUES (?,?,?,?,?,?,?,NULL)",
            (ticket, now, login, net, fingerprint, "pending", charge),
        )
        db.execute(
            "INSERT INTO ai_usage VALUES(?,?,1) ON CONFLICT(day,login) DO UPDATE SET hits=hits+1",
            (day, login),
        )
        return ticket


def finish(ticket, login, success, usage=None):
    if type(usage) is not int or usage < 1 or usage > 2**31 - 1:
        usage = None
    with accounts.connection() as db:
        db.execute(
            """UPDATE ai_calls SET status=?,used=?,charge=COALESCE(?,charge)
                  WHERE id=? AND login=? AND status='pending'""",
            ("done" if success else "failed", usage, usage, ticket, login),
        )
        return quota(db, login)


def report():
    now = time.time()
    with accounts.connection() as db:
        calls, today, month = totals(db, now)
        unknown, failed = db.execute(
            """SELECT COUNT(*) FILTER(WHERE used IS NULL),
            COUNT(*) FILTER(WHERE status='failed') FROM ai_calls WHERE started>=?""",
            (int(now) // DAY * DAY,),
        ).fetchone()
        return dict(
            enabled=available(),
            calls_today=calls,
            errors_today=failed,
            estimated_calls_today=unknown,
            charged_today=today,
            day_limit=limit("DAILY_TOKENS", 120000),
            charged_month=month,
            month_limit=limit("MONTHLY_TOKENS", 1500000),
        )


if __name__ == "__main__":
    print(json.dumps(report(), ensure_ascii=False, indent=2))
