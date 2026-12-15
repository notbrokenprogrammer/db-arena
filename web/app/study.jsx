import { Figure } from "./appearance";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  ArrowDown,
  ArrowUp,
  BookOpen,
  BookOpenCheck,
  Check,
  CircleCheck,
  Lightbulb,
  Table2,
  Sparkles,
  Trophy,
} from "lucide-react";
import {
  num,
  api,
  lessons,
  engines,
  Modal,
  Table,
  Data,
  SQL,
  Copy,
  Editor,
  Busy,
} from "./shared";

function Compare({ query, lesson, engine, close }) {
  const [results, set] = useState(null),
    [error, fail] = useState("");
  useEffect(() => {
    api("practice/compare", { query, lesson, engine })
      .then((r) => set(r.runs))
      .catch((e) => fail(e.message));
  }, []);
  return (
    <Modal close={close}>
      <h2>Один запрос в трёх базах</h2>
      <pre>
        <SQL s={query} />
      </pre>
      {!results && !error && <Busy />}
      {error}
      {results &&
        Object.entries(results).map(([k, r]) => (
          <div className="compared" key={k}>
            <strong>{engines[k]}</strong>
            {r.rows && <Table cols={r.columns} rows={r.rows} />}
            <p>{r.note || r.error}</p>
          </div>
        ))}
    </Modal>
  );
}
function Coach({ l, chat, saveChat, query, engine, env, user, login, choice }) {
  const [message, set] = useState("");
  const bottom = useRef();
  const waiting = chat.at(-1)?.loading;
  const [quota, setQuota] = useState(null);
  const [blocked, block] = useState("");
  const [delay, delayUntil] = useState(0);
  const sending = useRef(false);
  const locked = env.ai && !user;
  const paused = delay > Date.now();
  const unavailable = !env.ai || locked || blocked || quota?.remaining === 0;
  useEffect(() => {
    if (!env.ai || !user) return;
    let active = true;
    let reset;
    async function refresh() {
      try {
        const data = await api("practice/quota");
        if (!active) return;
        block("");
        setQuota(data);
        clearTimeout(reset);
        reset = setTimeout(
          refresh,
          Math.max(60000, data.resets * 1000 - Date.now() + 1500),
        );
      } catch (error) {
        if (active && [401, 403, 503].includes(error.status))
          block(error.message);
      }
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      clearTimeout(reset);
      window.removeEventListener("focus", refresh);
    };
  }, [env.ai, user, waiting]);
  useEffect(() => {
    if (!delay) return;
    const timer = setTimeout(
      () => delayUntil(0),
      Math.max(0, delay - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [delay]);
  useEffect(() => {
    bottom.current.scrollTop = bottom.current.scrollHeight;
  }, [chat]);
  async function send(text) {
    if (!text.trim() || waiting || sending.current || paused || unavailable)
      return;
    sending.current = true;
    const started = Date.now();
    const prev = chat.findLast((t) => t.sources);
    set("");
    saveChat([...chat, { q: text, loading: true }]);
    let result;
    try {
      result = await api("practice/coach", {
        lesson: l.id,
        engine,
        message: text,
        query,
        choice: choice ?? null,
        previous: prev ? (prev.q + " " + prev.answer).slice(0, 550) : "",
      });
    } catch (e) {
      if (e.retryAfter)
        delayUntil(Date.now() + Math.min(e.retryAfter, 5) * 1000);
      result = {
        answer: e.message + " Подсказка курса. " + (l.hint || l.explain),
      };
    }
    sending.current = false;
    if (result.quota) {
      setQuota(result.quota);
      delayUntil(started + 5000);
    }
    saveChat([...chat, { q: text, ...result, query }]);
  }
  return (
    <section className="panel chatCard">
      <div className="chatHead">
        <span className="spark">
          <Sparkles />
        </span>
        <div>
          <h2>Наставник Qwen</h2>
          <small>
            {engines[engine]} · {l.topic}
          </small>
        </div>
      </div>
      <div className="chat" ref={bottom} aria-live="polite">
        <div className="bubble">
          Разберём «{l.title}» вместе.{" "}
          {l.options
            ? "Спроси про правило или свой ответ."
            : "Я вижу задание и получу твой запрос вместе с вопросом."}
        </div>
        {chat.map((m, i) => (
          <div key={i}>
            <p className="question">{m.q}</p>
            {m.loading ? (
              <div className="thinking">
                <Busy />
                Разбираю задачу. Ответ появится здесь.
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="bubble"
              >
                {m.query !== query && <small>К прошлой версии запроса</small>}
                {m.answer}
                {m.sources?.length > 0 && (
                  <details>
                    <summary>Из справочника курса</summary>
                    {m.sources.map((c) => (
                      <p key={c.id}>
                        <b>{c.title}</b>
                        <br />
                        {c.text}
                      </p>
                    ))}
                  </details>
                )}
              </motion.div>
            )}
          </div>
        ))}
      </div>
      {unavailable ? (
        <>
          <p>
            {locked
              ? "Войди в профиль, чтобы обсудить задачу."
              : blocked ||
                (quota?.remaining === 0
                  ? "На сегодня вопросы закончились. Лимит обновится в 03:00 по Москве."
                  : "Чат сейчас недоступен. Воспользуйся подсказкой курса.")}
          </p>
          {locked && (
            <button className="cta" onClick={login}>
              Создать профиль или войти
            </button>
          )}
          <div className="hint">{l.hint || l.rule}</div>
        </>
      ) : (
        <>
          <small role="status" className="coachQuota">
            {quota
              ? "Осталось вопросов на сегодня — " +
                quota.remaining +
                " из " +
                quota.limit
              : "До " + env.ai_daily + " вопросов в сутки"}
            {paused && !waiting && " · Подожди пару секунд"}
          </small>
          <div className="presets">
            {[
              "Объясни проще",
              l.options ? "Разбери мой выбор" : "Где ошибка?",
              "Дай похожий пример",
            ].map((t) => (
              <button
                key={t}
                disabled={waiting || paused}
                onClick={() => send(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <form
            id="ask"
            onSubmit={(e) => {
              e.preventDefault();
              send(message);
            }}
          >
            <input
              id="message"
              aria-label="Вопрос наставнику"
              placeholder="Напиши свой вопрос…"
              maxLength={500}
              required
              value={message}
              onChange={(e) => set(e.target.value)}
            />
            <button
              className="cta"
              aria-label="Отправить"
              disabled={waiting || paused || !message.trim()}
            >
              <ArrowUp />
            </button>
          </form>
          <small>
            Qwen получит вопрос, предыдущую реплику, задание, запрос и результат
            проверки. Не вводи личные данные. Попытки учитываются и при сбое
            Qwen. Обновление в 03:00 по Москве.
          </small>
        </>
      )}
    </section>
  );
}

function Preview({ l, engine }) {
  const [result, set] = useState(null),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function show() {
    wait(true);
    fail("");
    try {
      set(await api("practice/solution/" + l.id + "?engine=" + engine));
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="preview">
      {result ? (
        <>
          <h2>
            <Table2 />
            Результат примера
          </h2>
          <Table cols={result.columns} rows={result.rows} />
        </>
      ) : (
        <button className="secondary" disabled={busy} onClick={show}>
          {busy ? <Busy /> : <Table2 />}Показать результат
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function Celebration() {
  return (
    <div className="confetti" aria-hidden>
      {Array.from({ length: 12 }, (_, i) => (
        <motion.i
          key={i}
          style={{
            background: ["#6255f7", "#00b499", "#f5af31", "#f97998"][i % 4],
          }}
          initial={{ opacity: 1 }}
          animate={{
            x: Math.cos(i * 0.52) * 65,
            y: Math.sin(i * 0.52) * 55,
            rotate: i * 90,
            opacity: 0,
          }}
          transition={{ duration: 0.72, ease: "easeOut" }}
        />
      ))}
    </div>
  );
}
export default function Study({
  index,
  mode,
  engine,
  env,
  user,
  login,
  done,
  complete,
  draft,
  revise,
  chat,
  saveChat,
}) {
  const source = lessons[index],
    l = { ...source, ...source.variants?.[engine] };
  const solution = mode === "solutions",
    coach = mode === "coach",
    quiz = !!l.options;
  const [result, display] = useState(null),
    [busy, wait] = useState(false),
    [compare, showCompare] = useState(false);
  const version = useRef(0);
  const query = quiz ? "" : (draft ?? l.starter);
  const choice = quiz ? draft : null;
  function edit(value) {
    version.current++;
    revise(value);
    display(null);
    wait(false);
  }
  async function check(answer) {
    if (busy) return;
    const seq = ++version.current;
    wait(true);
    if (quiz) revise(answer);
    try {
      const r = await api(quiz ? "practice/quiz" : "practice", {
        lesson: l.id,
        engine,
        ...(quiz ? { choice: answer } : { query }),
      });
      if (seq !== version.current) return;
      display(r);
      if (r.ok) complete(l.id);
    } catch (e) {
      if (seq === version.current) display({ ok: false, note: e.message });
    } finally {
      if (seq === version.current) wait(false);
    }
  }
  const missing = lessons.findIndex(
    (x) => x.id !== l.id && !done.includes(x.id),
  );
  const next = index < lessons.length - 1 ? index + 1 : missing;
  const clubs = [
    "clubs",
    "ids",
    "clubsort",
    "clublen",
    "clubtag",
    "add",
    "transfer",
  ].includes(l.id);
  const help = (
    <section className="panel learn">
      <h2>
        <Lightbulb />
        {solution
          ? "Почему так"
          : index === 0
            ? "С чего начать"
            : "Как это работает"}
      </h2>
      <p>{l.rule}</p>
      {!solution && l.example && (
        <pre>
          <SQL s={l.example} />
        </pre>
      )}
      <p>{solution ? (quiz ? l.feedback[l.answer] : l.success) : l.explain}</p>
    </section>
  );
  const data = <Data clubs={clubs} />;
  const links = (
    <div className="studyLinks">
      <a href={"#" + (coach ? "task" : "coach") + "/" + num(index)}>
        {coach ? <ArrowRight /> : <Sparkles />}
        {coach ? "К практике" : "Спросить Qwen"}
      </a>
      <a href={"#solutions/" + num(index)}>
        <BookOpen />
        Разбор решения
      </a>
    </div>
  );
  const success = result?.ok && (
    <div className="success" role="status">
      <Celebration />
      <h2>
        <CircleCheck />
        Задача решена
      </h2>
      <p>{result.note}</p>
      {missing < 0 ? (
        <a className="cta" href="#games">
          Все 40 решены. Сыграем? <Trophy />
        </a>
      ) : (
        <a className="cta" href={"#task/" + num(next)}>
          Следующая задача <ArrowRight />
        </a>
      )}
    </div>
  );
  const work = (
    <>
      {quiz ? (
        <section className="panel quiz">
          <h2>Выбери один ответ</h2>
          {l.options.map((o, i) => (
            <button
              key={i}
              disabled={busy}
              className={
                choice === i
                  ? result?.ok
                    ? "right"
                    : result
                      ? "wrong"
                      : "selected"
                  : ""
              }
              onClick={() => check(i)}
            >
              <span>{i + 1}</span>
              {o}
            </button>
          ))}
          {result && !result.ok && <p role="alert">{result.note}</p>}
          {success}
        </section>
      ) : (
        <>
          {!env.versions[engine] && (
            <div className="notice">
              База сейчас недоступна. Выбери другую вверху страницы.
            </div>
          )}
          <Editor
            {...{ engine, query, busy, result }}
            starter={l.starter}
            setQuery={edit}
            hint={l.hint}
            compare={query.trim() ? () => showCompare(true) : null}
            run={() => check()}
            disabled={!env.versions[engine]}
          />
          {compare && (
            <Compare
              query={query}
              lesson={l.id}
              engine={engine}
              close={() => showCompare(false)}
            />
          )}
          <section className="panel result" aria-live="polite">
            {success}
            {result?.rows ? (
              <>
                <div className="row">
                  <h2>
                    <Table2 />
                    Результат
                  </h2>
                  <small>Строк {result.rows.length}</small>
                </div>
                <Table cols={result.columns} rows={result.rows} />
                {!result.ok && (
                  <details>
                    <summary>Сравнить с ожидаемым результатом</summary>
                    <Table
                      cols={result.expected_columns}
                      rows={result.expected}
                    />
                  </details>
                )}
              </>
            ) : (
              <div className="placeholder">
                <Table2 />
                <div>
                  <strong>
                    {busy
                      ? "Выполняем запрос…"
                      : result
                        ? "Исправь запрос и попробуй снова"
                        : "Здесь появится результат"}
                  </strong>
                  <small>
                    {result
                      ? "Подсказка над редактором поможет найти ошибку."
                      : "Измени запрос и нажми «Проверить»."}
                  </small>
                </div>
              </div>
            )}
          </section>
        </>
      )}
      {links}
    </>
  );
  return (
    <>
      <section className={"brief " + engine}>
        <div className="eyebrow">
          {solution ? "Решебник" : coach ? "С наставником" : "Задание"} №{" "}
          {num(index)}
          <span>·</span>
          {l.topic}
          {done.includes(l.id) && (
            <b>
              <Check />
              Решено
            </b>
          )}
        </div>
        <h1>{l.title}</h1>
        <p>{l.goal}</p>
        {!quiz && !solution && (
          <button
            className="jump"
            onClick={() => {
              document.getElementById("query").focus();
              document.getElementById("query").scrollIntoView({
                block: "center",
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "instant"
                  : "smooth",
              });
            }}
          >
            К редактору <ArrowDown />
          </button>
        )}
        <Figure />
      </section>
      {solution ? (
        <div className="columns solution">
          <div className="vstack">
            <section className="panel">
              <h2>
                <BookOpenCheck />
                Решение · {quiz ? "Теория" : engines[engine]}
              </h2>
              {quiz ? (
                <>
                  <p className="answer">{l.options[l.answer]}</p>
                  {l.options.map(
                    (o, i) =>
                      i !== l.answer && (
                        <details key={i}>
                          <summary>{o}</summary>
                          <p>{l.feedback[i]}</p>
                        </details>
                      ),
                  )}
                </>
              ) : (
                <pre className="codeSample">
                  <SQL s={l.solution} />
                </pre>
              )}
              <div className="inline">
                <a className="cta" href={"#task/" + num(index)}>
                  Решить самому <ArrowRight />
                </a>
                {!quiz && <Copy text={l.solution} />}
              </div>
              {!quiz && <Preview l={l} engine={engine} />}
            </section>
            {help}
            <div className="row">
              {index > 0 && (
                <a href={"#solutions/" + num(index - 1)}>
                  ← № {num(index - 1)}
                </a>
              )}
              {index < lessons.length - 1 && (
                <a href={"#solutions/" + num(index + 1)}>Следующий разбор →</a>
              )}
            </div>
          </div>
          {data}
        </div>
      ) : coach ? (
        <div className="columns tutoring">
          <div className="vstack">
            {work}
            {data}
          </div>
          <Coach
            {...{ l, chat, saveChat, query, engine, env, user, login, choice }}
          />
        </div>
      ) : (
        <div className="columns">
          <div className="vstack">
            {help}
            {data}
          </div>
          <div className="vstack">{work}</div>
        </div>
      )}
    </>
  );
}
