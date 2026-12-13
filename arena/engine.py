"""Experiments use two independent connections and a private, disposable schema."""

import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from threading import BoundedSemaphore

import psycopg
from psycopg import sql

from .catalog import CASES, ORDERS

slots = BoundedSemaphore(3)


@contextmanager
def sandbox(dsn):
    if not slots.acquire(timeout=2):
        raise TimeoutError("Стенды заняты")
    try:
        with psycopg.connect(dsn, autocommit=True, connect_timeout=4) as admin:
            if admin.info.dbname != "db_arena":
                raise ValueError("Use a dedicated db_arena database")
            schema = sql.Identifier("lab_" + uuid.uuid4().hex)
            admin.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
            try:
                with ExitStack() as stack:
                    a, b = [
                        stack.enter_context(
                            psycopg.connect(dsn, autocommit=True, connect_timeout=4)
                        )
                        for _ in range(2)
                    ]
                    for c in (admin, a, b):
                        c.execute("SET statement_timeout = '6s'")
                        c.execute("SET idle_in_transaction_session_timeout = '12s'")
                        c.execute(
                            sql.SQL("SET search_path TO {}, pg_catalog").format(schema)
                        )
                    yield admin, {"A": a, "B": b}
            finally:
                admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
    finally:
        slots.release()


class Lab:
    def __init__(self, db, sessions, case, variant, order):
        self.db, self.conns = db, sessions
        self.case, self.variant = case, variant
        self.serial = order == "serial"
        self.first, self.second = ("B", "A") if order == "ba" else ("A", "B")
        self.script = CASES[case]["variants"][variant][1]
        self.events = []
        self.query = ""

    def emit(self, user, statement, note, kind="query"):
        self.events.append(
            dict(who=user, sql=statement, note=note, kind=kind, rows=self.rows())
        )

    def rows(self):
        return [list(row) for row in self.db.execute(self.query)]

    def start(self, ddl, table):
        self.db.execute(ddl)
        self.query = f"SELECT * FROM {table} ORDER BY 1, 2"
        self.initial = self.rows()

    def begin(self, user):
        self.conns[user].execute(
            self.script
            if self.case in ("skew", "reread", "phantom")
            else "BEGIN ISOLATION LEVEL READ COMMITTED"
        )

    def commit(self, user):
        self.conns[user].execute("COMMIT")
        self.emit(user, "COMMIT", "Зафиксировано", "commit")

    def two_writers(self):
        read = {}
        completed = 0
        if self.case == "booking":
            self.start(self.script, "bookings")
            select = "SELECT count(*) FROM bookings WHERE slot_id = 7"
        elif self.case == "lost":
            self.start(
                "CREATE TABLE score(id int PRIMARY KEY, points int); INSERT INTO score VALUES (1,10)",
                "score",
            )
            select = "SELECT points FROM score WHERE id = 1"
        else:
            self.start(
                "CREATE TABLE shift(doctor text PRIMARY KEY, on_call boolean); INSERT INTO shift VALUES ('A',true),('B',true)",
                "shift",
            )
            select = "SELECT count(*) FROM shift WHERE on_call"

        def check(u):
            self.begin(u)
            read[u] = self.conns[u].execute(select).fetchone()[0]
            self.emit(u, select, f"Прочитано · {read[u]}")

        def write(u):
            nonlocal completed
            c = self.conns[u]
            if self.case == "booking":
                skip = read[u] != 0
                stmt = f"INSERT INTO bookings VALUES (7, '{u}') ON CONFLICT DO NOTHING RETURNING team"
            elif self.case == "lost":
                skip = False
                stmt = (
                    self.script.replace(":read_value", str(read[u]))
                    .replace("\n", " ")
                    .rstrip(";")
                )
            else:
                skip = read[u] < 2
                stmt = f"UPDATE shift SET on_call = false WHERE doctor = '{u}'"
            try:
                if skip:
                    self.emit(u, "—", "Условие ложно, запись пропущена", "skip")
                else:
                    n = c.execute(stmt).rowcount
                    self.emit(
                        u,
                        stmt,
                        "Изменена 1 строка" if n else "Изменено 0 строк",
                        "write" if n else "skip",
                    )
                self.commit(u)
                completed += 1
            except psycopg.errors.SerializationFailure:
                c.execute("ROLLBACK")
                self.emit(u, "ROLLBACK", "40001 · Нужен повтор", "abort")

        x, y = self.first, self.second
        check(x)
        if self.serial:
            write(x)
            check(y)
        else:
            check(y)
            write(x)
        write(y)
        rows = self.rows()
        if self.case == "booking":
            n = len(rows)
            return (
                0 if n == 1 else 1,
                n == 1,
                f"Броней в базе · {n}",
                "Слот 7 заняли " + " и ".join(r[1] for r in rows) + ".",
            )
        if self.case == "lost":
            n = rows[0][1]
            return (
                0 if n == 11 else 1,
                n == 12,
                f"Рейтинг · {n}",
                f"За две операции прибавлено {n - 10} из 2 баллов.",
            )
        n = sum(r[1] for r in rows)
        return (
            n,
            n >= 1,
            f"На смене · {n}",
            f"Успешных транзакций · {completed} из 2. Проверь, кто ещё дежурит.",
        )

    def reader(self):
        u, v = self.first, self.second
        price = self.case == "reread"
        if price:
            self.start(
                "CREATE TABLE tickets(ticket int PRIMARY KEY, price int); INSERT INTO tickets VALUES (7,900)",
                "tickets",
            )
            select = "SELECT price FROM tickets WHERE ticket = 7"
            modify = "UPDATE tickets SET price = 1200 WHERE ticket = 7"
        else:
            self.start(
                "CREATE TABLE requests(id int PRIMARY KEY, status text); INSERT INTO requests VALUES (1,'open'),(2,'open')",
                "requests",
            )
            select = "SELECT count(*) FROM requests WHERE status = 'open'"
            modify = "INSERT INTO requests VALUES (3, 'open')"

        def read():
            value = self.conns[u].execute(select).fetchone()[0]
            self.emit(u, select, f"Результат · {value}")
            return value

        def change():
            self.begin(v)
            self.conns[v].execute(modify)
            self.emit(v, modify, "Изменена 1 строка", "write")
            self.commit(v)

        self.begin(u)
        before = read()
        if not self.serial:
            change()
        after = read()
        self.commit(u)
        if self.serial:
            change()
        return (
            int(before == after),
            before == after,
            f"Два чтения · {before} → {after}",
            f"Сеанс {u} получил {before} и {after}. Сеанс {v} зафиксировал изменение.",
        )

    def deadlock(self):
        self.start(
            "CREATE TABLE accounts(account_id int PRIMARY KEY, balance int); INSERT INTO accounts VALUES (1,100),(2,100)",
            "accounts",
        )
        x, y = self.first, self.second
        locks = [
            {"A": (1, 2), "B": (2, 1)},
            {"A": (1, 2), "B": (1, 2)},
            {"A": (2, 1), "B": (2, 1)},
        ][self.variant]

        def stmt(k):
            return f"SELECT account_id FROM accounts WHERE account_id = {k} FOR UPDATE"

        def lock(u, i):
            k = locks[u][i]
            self.conns[u].execute(stmt(k))
            self.emit(u, stmt(k), f"Заблокирован счёт {k}", "write")

        def finish(u):
            d = 10 if u == "A" else -20
            query = f"UPDATE accounts SET balance = balance + CASE WHEN account_id = 1 THEN {-d} ELSE {d} END"
            self.conns[u].execute(query)
            self.emit(u, query, "Оба баланса изменены", "write")
            self.commit(u)

        def blocked(u, i):
            cmd = stmt(locks[u][i])
            future = pool.submit(self.conns[u].execute, cmd)
            pid = self.conns[u].info.backend_pid
            until = time.monotonic() + 2
            while not self.db.execute(
                "SELECT cardinality(pg_blocking_pids(%s))", (pid,)
            ).fetchone()[0]:
                if time.monotonic() > until or future.done():
                    raise TimeoutError("Ожидание блокировки не подтверждено")
                time.sleep(0.005)
            self.emit(u, cmd, "Ожидает освобождения строки", "wait")
            return future

        self.begin(x)
        lock(x, 0)
        victim = None
        if self.serial:
            lock(x, 1)
            finish(x)
            self.begin(y)
            lock(y, 0)
            lock(y, 1)
            finish(y)
        else:
            self.begin(y)
            with ThreadPoolExecutor(max_workers=2) as pool:
                if self.variant == 0:
                    lock(y, 0)
                    pending = blocked(x, 1)
                    cmd = stmt(locks[y][1])
                    self.emit(y, cmd, "Встречный запрос блокировки", "wait")
                    other = pool.submit(self.conns[y].execute, cmd)
                    for u, future in [(x, pending), (y, other)]:
                        try:
                            future.result(timeout=7)
                        except psycopg.errors.DeadlockDetected:
                            victim = u
                            self.conns[u].execute("ROLLBACK")
                            self.emit(u, "ROLLBACK", "40P01 · Обнаружен цикл", "abort")
                    if victim is None:
                        raise RuntimeError("Deadlock was not detected")
                    survivor = y if victim == x else x
                    self.emit(
                        survivor,
                        stmt(locks[survivor][1]),
                        "Блокировка получена",
                        "query",
                    )
                    finish(survivor)
                else:
                    pending = blocked(y, 0)
                    lock(x, 1)
                    finish(x)
                    pending.result(timeout=7)
                    self.emit(y, stmt(locks[y][0]), "Блокировка получена")
                    lock(y, 1)
                    finish(y)
        if victim:
            return (
                0,
                False,
                "Цикл ожидания",
                f"PostgreSQL отменил транзакцию {victim}. Второй перевод прошёл.",
            )
        return (
            1,
            True,
            "Два перевода",
            "Обе транзакции завершены. Цикла ожидания нет.",
        )


def experiment(dsn, case, variant, order):
    if case not in CASES or variant not in range(3) or order not in ORDERS:
        raise ValueError("Unknown experiment")
    with sandbox(dsn) as (db, sessions):
        lab = Lab(db, sessions, case, variant, order)
        if case == "deadlock":
            result = lab.deadlock()
        elif case in ("reread", "phantom"):
            result = lab.reader()
        else:
            result = lab.two_writers()
        answer, passed, title, summary = result
        return dict(
            case=case,
            variant=variant,
            order=order,
            initial=lab.initial,
            events=lab.events,
            answer=answer,
            passed=passed,
            title=title,
            summary=summary,
            postgres=db.info.server_version,
        )
