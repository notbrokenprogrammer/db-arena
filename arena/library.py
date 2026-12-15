"""Small, offline retrieval index. Lesson text and dialect facts are versioned with the app."""

import re
from .engines import NAMES, EXAMPLES

TAGS = {
    "names": "select from столбцы поля имена список выбрать",
    "filter": "where условие фильтр граница строго больше меньше знак равно девятый лиза",
    "sort": "order by сортировка направление asc desc убывание порядок",
    "add": "insert into values добавить запись вставить уникальность повтор занят кавычки",
    "inner": "join inner on объединение пара совпадение связь условие",
    "left": "join left null лиза пропала отсутствует пусто остались",
    "length": "length char_length символ буква байт размер utf кириллица длина",
    "label": "concat склейка соединить текст надпись пробел приветствие строки",
    "keys": "внешний первичный ключ foreign primary key ссылка id club_id",
    "many": "многие многим связь таблица записей несколько пара повтор",
    "transfer": "left join направление порядок слева справа",
    "final": "отчет девятый фильтрация",
}


def words(text):
    return {
        t[:5] if re.search("[а-я]", t) else t
        for t in re.findall(
            r"[а-яa-z_]{3,}|>=|<=|<>|[|][|]", text.lower().replace("ё", "е")
        )
        if t
        not in {
            "как",
            "что",
            "почему",
            "где",
            "мне",
            "запрос",
            "для",
            "нужно",
            "так",
            "это",
            "the",
        }
    }


def retrieve(lessons, q):
    engine = q.engine
    cards = []
    for key, lesson in lessons.items():
        local = lesson | lesson.get("variants", {}).get(engine, {})
        cards.append(
            (key, local["topic"], local["rule"], TAGS.get(key, local["title"]))
        )
    for key, topic, terms in [
        (
            "bytes",
            "Буквы и байты",
            "length char_length символ байт буквы шесть размер utf кириллица",
        ),
        ("label", "Соединение строк", "concat || строка текст приветствие соединить"),
    ]:
        cards.append(
            (
                "dialect-" + key,
                NAMES[engine] + " · " + topic,
                EXAMPLES[key]["tips"][engine],
                terms,
            )
        )
    cards.append(
        (
            "quotes",
            NAMES[engine] + " · Кавычки",
            "Строки пиши в одинарных кавычках. "
            + {
                "postgres": "Имена столбцов можно заключать в двойные кавычки.",
                "sqlite": "Для имён в курсе подойдут двойные или обратные кавычки.",
                "mysql": "Обратные кавычки выделяют имена столбцов. Например, `name`.",
            }[engine],
            "кавычки апостроф цитата",
        )
    )
    question = words(q.message)
    query = words(q.query)

    def score(card):
        key, title, body, tags = card
        tags = words(tags + " " + title)
        overlap = tags & question
        return (
            5 * (key == q.lesson)
            + 3 * len(overlap)
            + len(question & words(body))
            + min(2, len(tags & query))
            + 2 * (bool(overlap) and key.startswith("dialect-"))
            + 4 * (key == "dialect-bytes" and q.lesson == "length")
            + 3 * (key == "dialect-label" and q.lesson == "label")
            + 3 * (key == "inner" and q.lesson in ("left", "final"))
            + 3 * (key == "keys" and q.lesson == "many")
        )

    ranked = sorted(cards, key=score, reverse=True)
    return [
        {"id": k, "title": t, "text": body}
        for k, t, body, tags in ranked
        if score((k, t, body, tags)) > 0
    ][:2]
