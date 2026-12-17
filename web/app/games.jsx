import { useState, useEffect, useRef } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  Trophy,
  Plus,
  Users,
  Timer,
  Flag,
  Crown,
  Check,
  Link2,
  Play,
  LogOut,
} from "lucide-react";
import {
  api,
  engines,
  Editor,
  Copy,
  Data,
  SQL,
  Busy,
  Meter,
  num,
} from "./shared";

function Cup() {
  return (
    <motion.svg
      className="cup"
      viewBox="0 0 310 225"
      aria-hidden
      animate={{ y: [0, -8, 0], rotate: [-3, 3, -3] }}
      transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
    >
      <defs>
        <linearGradient id="gold">
          <stop stopColor="#eb8509" />
          <stop offset=".18" stopColor="#ffba38" />
          <stop offset=".41" stopColor="#fff09b" />
          <stop offset=".7" stopColor="#ffd34e" />
          <stop offset="1" stopColor="#ed7809" />
        </linearGradient>
        <linearGradient id="shadow" x2="0" y2="1">
          <stop stopColor="#ffdf53" />
          <stop offset="1" stopColor="#d35b09" />
        </linearGradient>
        <linearGradient id="glass">
          <stop stopColor="#5145cb" />
          <stop offset=".4" stopColor="#aea3ff" />
          <stop offset="1" stopColor="#5342c2" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="#cbc4ff" opacity=".45">
        <ellipse
          cx="153"
          cy="111"
          rx="151"
          ry="43"
          transform="rotate(-20 153 111)"
        />
        <ellipse
          cx="153"
          cy="111"
          rx="140"
          ry="79"
          transform="rotate(18 153 111)"
        />
      </g>
      <g transform="rotate(10 155 110)">
        <path
          d="M104 51H65Q64 110 126 116 M205 51H246Q245 110 185 116"
          stroke="url(#gold)"
          strokeWidth="13"
          fill="none"
          strokeLinejoin="round"
        />
        <path
          d="M146 134L144 164L124 176H186L166 164L164 134"
          fill="url(#gold)"
        />
        <path d="M95 34H215Q214 143 155 146Q96 143 95 34" fill="url(#gold)" />
        <ellipse cx="155" cy="35" rx="63" ry="12" fill="#ffef9f" />
        <ellipse cx="155" cy="35" rx="56" ry="8" fill="url(#shadow)" />
        <path
          d="M154 59L163 76L183 79L168 94L172 114L154 104L136 114L140 94L125 79L145 76Z"
          fill="#c96812"
          stroke="#fff4b0"
          strokeWidth="3"
        />
        <rect
          x="108"
          y="174"
          rx="10"
          width="94"
          height="25"
          fill="url(#glass)"
          stroke="#d6d1ff"
        />
        <path
          stroke="#fff2a4"
          strokeWidth="6"
          strokeLinecap="round"
          d="M140 186H170"
        />
      </g>
      {[
        [43, 56],
        [246, 142],
        [268, 43],
        [76, 155],
      ].map(([x, y], i) => (
        <motion.path
          key={i}
          d={`M${x} ${y - 13}l4 9 9 4-9 4-4 9-4-9-9-4 9-4Z`}
          fill={i % 2 ? "#ffd974" : "#76f5dc"}
          animate={{ opacity: [1, 0.34, 1] }}
          transition={{ delay: i * 0.4, duration: 2, repeat: Infinity }}
        />
      ))}
    </motion.svg>
  );
}
function Banner() {
  return (
    <section className="gameHero">
      <div>
        <div className="eyebrow">
          <Users />
          2–8 игроков
        </div>
        <h1>SQL на скорость</h1>
        <p>
          Создай комнату и отправь ссылку друзьям. За каждый верный запрос —
          одно очко. При равном счёте побеждает тот, кто набрал его раньше.
        </p>
      </div>
      <Cup />
    </section>
  );
}
function Options({ label, options, value, change }) {
  return (
    <fieldset className="segments">
      <legend>{label}</legend>
      <div>
        {options.map(([k, text]) => (
          <button
            type="button"
            key={k}
            aria-pressed={value === k}
            onClick={() => change(k)}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
function Clock({ left }) {
  const [ms, set] = useState(left);
  useEffect(() => {
    const end = performance.now() + left;
    set(left);
    const timer = setInterval(
      () => set(Math.max(0, end - performance.now())),
      250,
    );
    return () => clearInterval(timer);
  }, [left]);
  const sec = Math.ceil(ms / 1000);
  return (
    <b className={"clock" + (sec <= 30 ? " low" : "")}>
      <Timer />
      {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}
    </b>
  );
}
function Countdown({ left }) {
  const [seconds, set] = useState(Math.ceil(left / 1000));
  useEffect(() => {
    const end = performance.now() + left;
    const tick = () =>
      set(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [left]);
  return (
    <div className="gameHero countdown" role="status">
      <div className="eyebrow">Приготовься</div>
      <motion.strong
        key={seconds}
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
      >
        {seconds || "Старт!"}
      </motion.strong>
      <p>Первое задание появится у всех одновременно.</p>
    </div>
  );
}
function Board({ room }) {
  const waiting = room.state === "waiting";
  return (
    <div className="panel board">
      <h2>
        <Users />
        {waiting ? "Участники" : "Таблица мест"}
        <small>{room.players.length} / 8</small>
      </h2>
      {room.players.map((p, i) => (
        <motion.div
          key={p.name}
          layout="position"
          className={"player" + (p.me ? " self" : "")}
          transition={{ type: "spring", stiffness: 300, damping: 28 }}
        >
          <span className="place">
            {i === 0 && !waiting && p.score > 0 ? <Crown /> : i + 1}
          </span>
          <div>
            <strong>
              {p.name}
              {p.me ? " · ты" : ""}
            </strong>
            {waiting ? (
              <small>{p.host ? "Организатор" : "В комнате"}</small>
            ) : (
              <Meter value={p.score} max={room.count} />
            )}
          </div>
          {!waiting && (
            <b>
              {p.score}/{room.count}
            </b>
          )}
        </motion.div>
      ))}
      {waiting && room.players.length < 2 && (
        <small>Ждём ещё хотя бы одного игрока…</small>
      )}
    </div>
  );
}
export default function Games({
  user,
  login,
  code,
  env,
  engine,
  room: recent,
  remember,
}) {
  const [room, set] = useState(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [joinCode, type] = useState(code || ""),
    [loading, load] = useState(!!(user && code));
  const [count, countTo] = useState(3),
    [minutes, duration] = useState(5),
    [level, difficulty] = useState("easy"),
    [db, choose] = useState(env.versions[engine] ? engine : "sqlite");
  const [query, edit] = useState(""),
    [note, feedback] = useState(null);
  const pending = useRef(false),
    serial = useRef(0),
    active = useRef(true);
  const path = "rooms/" + code;
  function receive(data) {
    set((last) => {
      if (
        last &&
        (last.score > data.score ||
          last.state === "finished" ||
          (last.state === "playing" && data.state === "waiting"))
      )
        return last;
      return data;
    });
  }
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      serial.current++;
    };
  }, []);
  useEffect(() => {
    if (!code || !user || room?.state === "finished") return;
    let gone = false,
      timer;
    let stream,
      lastPush = 0;
    if (room && typeof EventSource !== "undefined") {
      stream = new EventSource("/api/" + path + "/events");
      stream.onmessage = (e) => {
        if (gone || pending.current) return;
        lastPush = Date.now();
        receive(JSON.parse(e.data));
        fail((msg) => (msg.startsWith("Связь") ? "" : msg));
      };
      stream.onerror = () => {
        lastPush = 0;
      };
    }
    async function poll() {
      if (gone) return;
      if (pending.current || Date.now() - lastPush < 14000) {
        timer = setTimeout(poll, 1200);
        return;
      }
      const seq = serial.current;
      try {
        const r = await api(path);
        if (gone) return;
        if (seq === serial.current) {
          receive(r);
          fail((msg) => (msg.startsWith("Связь") ? "" : msg));
        }
      } catch (e) {
        if (gone) return;
        if ([401, 403, 404].includes(e.status)) {
          if (e.status !== 403) fail(e.message);
          if (e.status === 404 && recent === code) remember("");
          set(null);
          return;
        }
        fail("Связь прервалась. Переподключаемся…");
      } finally {
        if (!gone) load(false);
      }
      if (!gone) timer = setTimeout(poll, document.hidden ? 4000 : 1500);
    }
    if (!room) poll();
    else timer = setTimeout(poll, 1500);
    return () => {
      stream?.close();
      gone = true;
      clearTimeout(timer);
    };
  }, [code, user, room?.state]);
  async function send(endpoint, data = {}) {
    if (pending.current) return;
    pending.current = true;
    serial.current++;
    wait(true);
    fail("");
    try {
      const r = await api(endpoint, data);
      if (!active.current) return;
      if (r.left) {
        remember("");
        location.hash = "games";
        return;
      }
      if (r.room) {
        receive(r.room);
        if (r.ok) {
          edit("");
          feedback(null);
        } else feedback(r);
      } else {
        remember(r.code);
        if (code === r.code) receive(r);
        else location.hash = "games/" + r.code;
      }
    } catch (e) {
      if (active.current) fail(e.message);
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  const msg = error && (
    <div className="notice" role="alert">
      {error}
    </div>
  );
  if (!user)
    return (
      <>
        <Banner />
        <div className="panel centered">
          <h2>{code ? "Приглашение в игру " + code : "Сыграй с друзьями"}</h2>
          <p>
            Для игры нужен профиль. Соперники увидят только твой псевдоним и
            результат.
          </p>
          <button className="cta" onClick={login}>
            Создать профиль или войти <ArrowRight />
          </button>
        </div>
      </>
    );
  if (loading)
    return (
      <div className="centered">
        <Busy /> Открываем комнату…
      </div>
    );
  if (!room)
    return (
      <>
        <Banner />
        {msg}
        {recent && !code && (
          <a href={"#games/" + recent} className="recent">
            <Flag />
            Последняя игра · {recent}
            <ArrowRight />
          </a>
        )}
        <div className="columns gameCols">
          <div className="panel setup">
            <h2>
              <Plus />
              Создать игру
            </h2>
            <Options
              label="Сложность"
              options={[
                ["easy", "Для начала"],
                ["mixed", "Посложнее"],
              ]}
              value={level}
              change={difficulty}
            />
            <small>
              {level === "easy"
                ? "Выбор столбцов, условия и сортировка"
                : "Группировка, подсчёт и соединение таблиц"}
            </small>
            <Options
              label="База для всех участников"
              options={Object.entries(engines).filter(([k]) => env.versions[k])}
              value={db}
              change={choose}
            />
            <div className="dual">
              <Options
                label="Задачи"
                options={[3, 5, 7].map((n) => [n, n])}
                value={count}
                change={countTo}
              />
              <Options
                label="Минуты"
                options={[3, 5, 10].map((n) => [n, n])}
                value={minutes}
                change={duration}
              />
            </div>
            <button
              className="cta full"
              disabled={busy}
              onClick={() =>
                send("rooms", { count, minutes, level, engine: db })
              }
            >
              Создать комнату <ArrowRight />
            </button>
          </div>
          <form
            className={"panel join" + (code ? " invited" : "")}
            onSubmit={(e) => {
              e.preventDefault();
              send("rooms/" + joinCode + "/join");
            }}
          >
            <h2>
              <Link2 />
              {code ? "Тебя пригласили" : "Уже есть код?"}
            </h2>
            <p>
              Введи шесть символов от организатора. Игру можно открыть по ссылке
              или коду.
            </p>
            <input
              required
              autoComplete="off"
              maxLength="6"
              aria-label="Код комнаты"
              placeholder="ABC234"
              pattern="[A-Z2-9]{6}"
              value={joinCode}
              onChange={(e) => type(e.target.value.trim().toUpperCase())}
            />
            <button
              className="secondary full"
              disabled={busy || !/^[A-Z2-9]{6}$/.test(joinCode)}
            >
              Войти в комнату <ArrowRight />
            </button>
            <small>
              Дождись старта. У всех будут одинаковые задачи. Ошибся? Исправь
              запрос и попробуй снова, пока есть время.
            </small>
          </form>
        </div>
      </>
    );
  const waiting = room.state === "waiting",
    finished = room.state === "finished";
  const leader = room.players[0];
  const winners = room.players.filter(
    (p) => p.score === leader.score && p.elapsed === leader.elapsed,
  );
  return (
    <>
      <div className="matchbar">
        <a href="#games">← Все игры</a>
        <strong>Комната {code}</strong>
        <span>{engines[room.engine]}</span>
        <span>
          {room.count} зад. · {room.minutes} мин
        </span>
        {room.state === "playing" && (
          <>
            <span className="mobileRank">
              Место {room.players.findIndex((p) => p.me) + 1} из{" "}
              {room.players.length} · Очки {room.score}
            </span>
            <Clock left={room.remaining} />
          </>
        )}
      </div>
      {msg}
      <div className="columns match">
        <div className="vstack">
          {waiting ? (
            <section className="panel lobby">
              <div className="eyebrow">
                <span className="dot" />
                Ждём старта
              </div>
              <h1>Пригласи друзей</h1>
              <p>Отправь ссылку или назови код комнаты.</p>
              <div className="invite">
                <strong>{room.code}</strong>
                <Copy
                  text={
                    location.origin + location.pathname + "#games/" + room.code
                  }
                  label="Копировать ссылку"
                />
              </div>
              <p>
                {room.level === "easy"
                  ? "Базовые задания."
                  : "Задания повышенной сложности."}{" "}
                По очку за верный ответ. При равенстве очков решает время
                последнего верного ответа.
              </p>
              <div className="inline">
                {room.host ? (
                  <button
                    disabled={busy || room.players.length < 2}
                    onClick={() => send(path + "/start")}
                    className="cta"
                  >
                    <Play />
                    Начать игру
                  </button>
                ) : (
                  <strong>Организатор скоро запустит игру.</strong>
                )}
                <button
                  disabled={busy}
                  className="secondary"
                  onClick={() => send(path + "/leave")}
                >
                  <LogOut />
                  Выйти
                </button>
              </div>
            </section>
          ) : room.state === "countdown" ? (
            <Countdown left={room.remaining} />
          ) : finished ? (
            <>
              <section className="gameHero finish">
                <div>
                  <div className="eyebrow">
                    <Flag />
                    Итоги игры
                  </div>
                  <h1>
                    {winners.length > 1
                      ? "Ничья!"
                      : leader.me
                        ? "Ты победил!"
                        : "Победа у " + leader.name}
                  </h1>
                  <p>
                    {leader.score
                      ? "Лучший результат — " +
                        leader.score +
                        " из " +
                        room.count +
                        " за " +
                        (leader.elapsed / 1000).toFixed(1) +
                        " с."
                      : "Время вышло. Разбери задачи и попробуй ещё раз."}
                  </p>
                  <a href="#games" className="secondary">
                    Новая игра <ArrowRight />
                  </a>
                </div>
                <Cup />
              </section>
              <div className="panel">
                <h2>
                  <Trophy />
                  Разбор игры
                </h2>
                {room.review.map((r, i) => (
                  <details key={i}>
                    <summary>
                      {i < room.score ? "✓ " : ""}№ {num(i)} · {r.goal}
                    </summary>
                    <pre>
                      <SQL s={r.solution} />
                    </pre>
                  </details>
                ))}
              </div>
            </>
          ) : room.goal ? (
            <>
              <section className="panel prompt">
                <div className="eyebrow">
                  Задание {room.score + 1} из {room.count}
                </div>
                <h2>{room.goal}</h2>
                {room.score > 0 && (
                  <small>
                    <Check /> Предыдущий ответ принят
                  </small>
                )}
              </section>
              <Editor
                key={room.score}
                game
                query={query}
                engine={room.engine}
                setQuery={(v) => {
                  edit(v);
                  feedback(null);
                }}
                result={note}
                busy={busy}
                run={() =>
                  send(path + "/submit", { number: room.score + 1, query })
                }
              />
              <Data />
            </>
          ) : (
            <div className="panel">
              <h1>Ты на финише!</h1>
              <p>
                Все твои ответы приняты. Итоги появятся, когда остальные
                закончат или истечёт время.
              </p>
            </div>
          )}
        </div>
        <Board room={room} />
      </div>
    </>
  );
}
