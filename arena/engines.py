"""One private connection per exercise. Only session-local tables are created."""

import os
import sqlite3
from contextlib import contextmanager, closing
from typing import Literal

import psycopg
import pymysql
from fastapi import HTTPException

Engine = Literal["postgres", "mysql", "sqlite"]
NAMES = {"postgres": "PostgreSQL", "mysql": "MySQL", "sqlite": "SQLite"}
ERRORS = (psycopg.Error, pymysql.MySQLError, sqlite3.Error)


def connect(engine):
    if engine == "sqlite":
        return sqlite3.connect(":memory:")
    if engine == "mysql":
        socket = os.getenv("ARENA_MYSQL_SOCKET")
        if not socket:
            raise HTTPException(503, "Запусти MySQL через Docker Compose.")
        return pymysql.connect(
            unix_socket=socket,
            user="student",
            database="db_arena",
            charset="utf8mb4",
            connect_timeout=3,
            read_timeout=4,
            write_timeout=4,
        )
    dsn = os.getenv("ARENA_DSN")
    if not dsn:
        raise HTTPException(503, "Запусти локальную базу PostgreSQL.")
    db = psycopg.connect(dsn, connect_timeout=3)
    if db.info.dbname != "db_arena":
        db.close()
        raise HTTPException(503, "Нужна учебная база db_arena.")
    return db


def versions():
    result = {}
    for engine in NAMES:
        try:
            with closing(connect(engine)) as db:
                cur = db.cursor()
                cur.execute(
                    {
                        "postgres": "SHOW server_version",
                        "mysql": "SELECT VERSION()",
                        "sqlite": "SELECT sqlite_version()",
                    }[engine]
                )
                result[engine] = cur.fetchone()[0].split()[0]
        except (*ERRORS, HTTPException):
            result[engine] = None
    return result


@contextmanager
def sandbox(engine):
    with closing(connect(engine)) as db:
        cur = db.cursor()
        if engine == "postgres":
            cur.execute("SET LOCAL search_path=pg_temp,pg_catalog")
            cur.execute("SET LOCAL statement_timeout='1500ms'")
        elif engine == "mysql":
            cur.execute("SET SESSION MAX_EXECUTION_TIME=1500")
        else:
            cur.execute("PRAGMA foreign_keys=ON")
        cur.execute(
            "CREATE TEMPORARY TABLE clubs(id INTEGER PRIMARY KEY, title TEXT NOT NULL)"
        )
        # MySQL temporary tables cannot carry foreign keys. Only clubs accepts INSERT.
        ref = "" if engine == "mysql" else " REFERENCES clubs(id)"
        cur.execute(
            "CREATE TEMPORARY TABLE students(id INTEGER PRIMARY KEY,name TEXT NOT NULL,grade INTEGER,club_id INTEGER"
            + ref
            + ")"
        )
        try:
            yield cur
        finally:
            db.rollback()


def seed(cur, engine, sample):
    cur.execute("DELETE FROM students")
    cur.execute("DELETE FROM clubs")
    for t in ("clubs", "students"):
        data = sample[t]
        params = ",".join(["?" if engine == "sqlite" else "%s"] * len(data[0]))
        cur.executemany(f"INSERT INTO {t} VALUES ({params})", data[1:])


# These queries are fixed teaching examples. They never include learner text.
EXAMPLES = {
    "length": {
        "title": "Сколько букв в имени?",
        "sql": {
            k: "SELECT name, "
            + ("CHAR_LENGTH" if k == "mysql" else "LENGTH")
            + "(name) AS letters FROM students WHERE id = 1"
            for k in NAMES
        },
        "tips": {
            "mysql": "CHAR_LENGTH считает символы. LENGTH для Ани вернёт 6 байт в UTF-8.",
            "postgres": "LENGTH для текста считает символы. Для байтов есть OCTET_LENGTH.",
            "sqlite": "LENGTH для текста считает символы. Для BLOB она считает байты.",
        },
    },
    "bytes": {
        "title": "Один запрос, разные результаты",
        "sql": dict.fromkeys(
            NAMES, "SELECT name, LENGTH(name) AS n FROM students WHERE id = 1"
        ),
        "tips": {
            "mysql": "В UTF-8 каждая из трёх кириллических букв занимает два байта. Чтобы получить 3, используй CHAR_LENGTH.",
            "postgres": "Для текста LENGTH считает символы. В имени Аня их три.",
            "sqlite": "Значение name имеет тип TEXT. Поэтому результат — три символа.",
        },
    },
    "label": {
        "title": "Как собрать надпись для бейджа?",
        "sql": {
            k: "SELECT "
            + ("CONCAT('Привет, ', name)" if k == "mysql" else "'Привет, ' || name")
            + " AS label FROM students WHERE id = 1"
            for k in NAMES
        },
        "tips": {
            "mysql": "В обычном режиме MySQL две вертикальные черты означают логическое ИЛИ. Для текста используй CONCAT.",
            "postgres": "Оператор || соединяет текст. Для этой задачи также подойдёт CONCAT.",
            "sqlite": "Оператор || добавляет имя справа от приветствия.",
        },
    },
}


def demo(key, tables):
    example = EXAMPLES[key]
    runs = {}
    for engine, query in example["sql"].items():
        item = {"query": query, "tip": example["tips"][engine]}
        try:
            with sandbox(engine) as cur:
                seed(cur, engine, tables)
                cur.execute(query)
                item.update(
                    columns=[c[0] for c in cur.description], rows=cur.fetchall()
                )
        except (*ERRORS, HTTPException):
            item["error"] = NAMES[engine] + " недоступна. Проверь подключение."
        runs[engine] = item
    return {"title": example["title"], "runs": runs}
