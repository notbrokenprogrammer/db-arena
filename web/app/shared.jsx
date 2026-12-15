import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  Layers,
  Database,
  Check,
  X,
  Table2,
  CodeXml,
  RotateCcw,
  Play,
  Lightbulb,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import course from "../public/course.json";
export const lessons = course.lessons,
  engines = { postgres: "PostgreSQL", mysql: "MySQL", sqlite: "SQLite" };
export function num(i) {
  return String(i + 1).padStart(2, "0");
}
export function load(k, def = null) {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? def;
  } catch {
    return def;
  }
}
export function store(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
}
export async function api(path, data, signal) {
  const res = await fetch("/api/" + path, {
    ...(data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "X-Arena": "1", "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
    signal:
      signal || AbortSignal.timeout(path.includes("coach") ? 99000 : 12000),
  }).catch(() => {
    throw Error("Сервер не ответил. Проверь подключение и повтори попытку.");
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body)
    throw Object.assign(
      Error(
        typeof body?.detail === "string"
          ? body.detail
          : res.status === 429
            ? "Слишком много запросов. Повтори через несколько секунд."
            : "Не удалось выполнить запрос. Попробуй ещё раз.",
      ),
      {
        status: res.status,
        retryAfter: Number(res.headers.get("Retry-After")) || 0,
      },
    );
  return body;
}
export function Brand() {
  return (
    <a className="brand" href="./">
      <Layers className="brandIcon" />
      DB Arena
    </a>
  );
}
export function Busy() {
  return <LoaderCircle className="spin" />;
}
export function Modal({ close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <button className="close" aria-label="Закрыть" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
export function Table({ cols, rows }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {cols.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v === null ? <i>NULL</i> : v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>Запрос не вернул строк.</p>}
    </div>
  );
}
export function Data({ clubs = false }) {
  const [active, set] = useState(clubs ? "clubs" : "students");
  const [cols, ...rows] = course.tables[active];
  return (
    <section className="panel data">
      <div className="tabs">
        {["students", "clubs"].map((t) => (
          <button key={t} aria-pressed={t === active} onClick={() => set(t)}>
            <Table2 />
            {t}
          </button>
        ))}
      </div>
      <Table cols={cols} rows={rows} />
      <small>
        {active === "students"
          ? "id — номер ученика, name — имя, grade — класс, club_id — номер кружка. NULL означает, что кружок пока не выбран."
          : "id — номер кружка, title — его название."}
      </small>
    </section>
  );
}
export function SQL({ s }) {
  return s
    .split(
      /(\b(?:SELECT|FROM|WHERE|INSERT|INTO|ORDER|BY|ASC|DESC|ON|JOIN|INNER|LEFT|VALUES|AS|CONCAT|LENGTH|CHAR_LENGTH|COUNT|MIN|MAX|SUM|GROUP|NULL|IS|NOT|AND|OR|DISTINCT)\b|'[^']*'|\b\d+\b)/gi,
    )
    .map((w, i) =>
      i % 2 ? (
        <b className={/^[\d']/.test(w) ? "value" : "kw"} key={i}>
          {w}
        </b>
      ) : (
        w
      ),
    );
}
export function Editor({
  query,
  setQuery,
  starter = "",
  engine,
  hint,
  busy,
  run,
  result,
  compare,
  game = false,
  disabled = false,
}) {
  const [showHint, toggle] = useState(false);
  const field = useRef(),
    mirror = useRef(),
    lines = useRef();
  const hasMark = result?.start != null && !result.ok;
  const offset = (n) => Array.from(query).slice(0, n).join("").length;
  const start = hasMark ? offset(result.start) : 0,
    end = hasMark ? offset(result.end) : 0;
  const edit = (v) => {
    setQuery(v);
    field.current.focus();
  };
  const sync = () => {
    lines.current.scrollTop = mirror.current.scrollTop =
      field.current.scrollTop;
    mirror.current.scrollLeft = field.current.scrollLeft;
  };
  useEffect(sync, [query]);
  return (
    <>
      <section className="editor">
        <div className="editorTitle">
          <strong>
            <CodeXml />
            SQL <span>· {engines[engine]}</span>
          </strong>
          <button id="reset" onClick={() => edit(starter)}>
            <RotateCcw />
            {starter ? "Вернуть пример" : "Очистить"}
          </button>
        </div>
        {result && !result.ok && (
          <div className="notice" role="alert">
            {result.note}
            {result.fix && (
              <button
                id="replace"
                onClick={() =>
                  edit(query.slice(0, start) + result.fix + query.slice(end))
                }
              >
                <del>{query.slice(start, end)}</del> <ArrowRight />{" "}
                <b>{result.fix}</b> Заменить
              </button>
            )}
          </div>
        )}
        <div className="surface">
          <pre id="numbers" ref={lines} aria-hidden>
            {query
              .split("\n")
              .map((_, i) => i + 1)
              .join("\n")}
          </pre>
          <pre id="mirror" ref={mirror} aria-hidden>
            {hasMark ? (
              <>
                <SQL s={query.slice(0, start)} />
                <mark>{query.slice(start, end)}</mark>
                <SQL s={query.slice(end)} />
              </>
            ) : (
              <SQL s={query} />
            )}
            {"\n"}
          </pre>
          <textarea
            id="query"
            ref={field}
            aria-label="Твой SQL-запрос"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onScroll={sync}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                if (!busy && !disabled && query.trim()) run();
              }
            }}
            maxLength={1000}
            placeholder="Напиши свой запрос…"
            spellCheck="false"
            wrap="off"
            autoCapitalize="off"
            autoCorrect="off"
          />
        </div>
        <div className="actions">
          {hint && (
            <button onClick={() => toggle(!showHint)} aria-expanded={showHint}>
              <Lightbulb />
              Подсказка
            </button>
          )}
          {compare && (
            <button onClick={compare} title="Сравнить в трёх базах">
              <Database />
              Сравнить
            </button>
          )}
          <motion.button
            whileTap={{ scale: 0.96 }}
            id="run"
            disabled={busy || disabled || !query.trim()}
            onClick={run}
          >
            {busy ? <Busy /> : <Play />}
            {game ? "Ответить" : "Проверить"}
          </motion.button>
        </div>
      </section>
      {showHint && <div className="hint">{hint}</div>}
    </>
  );
}
export function Meter({ value, max }) {
  return (
    <div
      className="meter"
      role="progressbar"
      aria-valuenow={value}
      aria-valuemax={max}
      aria-label="Решено"
    >
      <motion.div
        animate={{ width: (value / max) * 100 + "%" }}
        transition={{ type: "spring", stiffness: 150, damping: 23 }}
      />
    </div>
  );
}
export function Copy({ text, label = "Скопировать" }) {
  const [status, set] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      set("Готово");
    } catch {
      set("Выдели текст вручную");
    }
    setTimeout(() => set(""), 2200);
  }
  return (
    <button className="secondary" onClick={copy}>
      {status === "Готово" && <Check />}
      {status || label}
    </button>
  );
}
