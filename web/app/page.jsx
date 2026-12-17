"use client";
import { useEffect, useRef, useState } from "react";
import { motion, MotionConfig } from "motion/react";
import {
  Database,
  ChevronDown,
  ArrowRight,
  BookOpen,
  CircleHelp,
  LogIn,
  User,
  Trophy,
  Sparkles,
  SquareTerminal,
  Search,
  Check,
  X,
  Menu,
} from "lucide-react";
import {
  Brand,
  api,
  engines,
  lessons,
  num,
  load,
  store,
  Modal,
  Meter,
  Busy,
} from "./shared";
import Study from "./study";
import Games from "./games";
import {
  Figure,
  AppearanceProvider,
  currentTheme,
  Settings,
  SettingsButton,
} from "./appearance";
import Telegram from "./telegram";

const tabs = [
  ["task", "Практика", SquareTerminal],
  ["solutions", "Решебник", BookOpen],
  ["coach", "Наставник", Sparkles],
  ["games", "Соревнования", Trophy],
];
const getIndex = (s) =>
  Math.max(
    0,
    lessons.findIndex(
      (l, i) => l.id === s || num(i) === s || String(i + 1) === s,
    ),
  );
function readRoute(last = 0) {
  const [part, id] = location.hash.slice(1).split("/");
  if (part === "games")
    return {
      mode: part,
      index: last,
      code: /^[A-Z2-9]{6}$/.test(id) ? id : "",
    };
  if (tabs.some((t) => t[0] === part))
    return { mode: part, index: id ? getIndex(id) : last };
  return { mode: "task", index: part ? getIndex(part) : last };
}
function Auth({
  initial,
  close,
  enter,
  engine,
  choose,
  invite,
  settings,
  telegram,
}) {
  const [sign, tab] = useState(initial === "signup"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [visible, show] = useState(false);
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const data = new FormData(e.currentTarget);
    try {
      enter(
        await api(sign ? "account/signup" : "account/login", {
          name: data.get("name").trim(),
          password: data.get("password"),
          engine,
        }),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="welcome">
      <div className="authArt">
        <Brand />
        <Figure large />
        <div className="artCopy">
          <div className="kicker">Тренажёр SQL</div>
          <h1>
            Учись на практике.
            <br />
            Играй с друзьями.
          </h1>
          <p>
            40 заданий, разборы с Qwen и игры на время. Начни с одного запроса.
          </p>
        </div>
      </div>
      <div className="accountPanel">
        <motion.div
          className="accountBody"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="authTop">
            <div className="authSwitch">
              {["Регистрация", "Вход"].map((t, i) => (
                <button
                  key={t}
                  aria-pressed={sign === (i === 0)}
                  onClick={() => {
                    tab(i === 0);
                    setError("");
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <SettingsButton open={settings} />
          </div>
          <h1>{sign ? "Создай профиль" : "С возвращением!"}</h1>
          <p id="subtitle">
            {invite
              ? "Войди или зарегистрируйся для игры " +
                invite +
                ". Другие участники увидят только псевдоним и результат."
              : sign
                ? "Введи почту или придумай логин. Прогресс сохранится в профиле."
                : "Продолжай с того места, где остановился."}
          </p>
          {telegram && (
            <div className="tgEntry">
              <Telegram
                mode="access"
                done={enter}
                engine={engine}
                disabled={busy}
                onBusy={setBusy}
              />
              <small>
                При первом входе создадим профиль с псевдонимом. Уже есть
                профиль? Войди по паролю и привяжи Telegram в настройках.
              </small>
              <div className="authOr">или по паролю</div>
            </div>
          )}
          <form id="accountForm" onSubmit={send}>
            <label htmlFor="loginName">Логин или почта</label>
            <input
              id="loginName"
              name="name"
              minLength={3}
              maxLength={320}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode="email"
              placeholder="name@example.com или mirik_27"
              aria-describedby={sign ? "identityHint" : undefined}
              onChange={() => setError("")}
              required
            />
            {sign && (
              <small id="identityHint">
                При регистрации по почте мы создадим игровой псевдоним.
                Другие игроки не увидят адрес.
              </small>
            )}
            <label htmlFor="secret">Пароль</label>
            <div className="pw">
              <input
                type={visible ? "text" : "password"}
                name="password"
                id="secret"
                minLength={8}
                maxLength={128}
                autoComplete={sign ? "new-password" : "current-password"}
                placeholder="Минимум 8 символов"
                required
              />
              <button type="button" id="eye" onClick={() => show(!visible)}>
                {visible ? "Скрыть" : "Показать"}
              </button>
            </div>
            {sign && (
              <fieldset id="pick">
                <legend>С какой базы начнём?</legend>
                <div id="choices">
                  {Object.entries(engines).map(([id, title]) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() => choose(id)}
                      aria-pressed={id === engine}
                    >
                      <Database />
                      {title}
                    </button>
                  ))}
                </div>
                <small id="dbInfo">
                  Если сомневаешься, выбери PostgreSQL. Позже можно сменить
                  базу.
                </small>
              </fieldset>
            )}
            <p role="alert" id="authError">
              {error}
            </p>
            <button id="submitAuth" className="primary" disabled={busy}>
              {busy ? <Busy /> : sign ? "Создать профиль" : "Войти"}
              <ArrowRight />
            </button>
          </form>
          {!telegram && (
            <small className="tgUnavailable">
              Вход через Telegram пока не подключён.
            </small>
          )}
          <button id="guest" disabled={busy} onClick={close}>
            Продолжить без регистрации
          </button>
        </motion.div>
      </div>
    </section>
  );
}
function Sidebar({ mode, index, done, close }) {
  const [find, set] = useState("");
  const selected = useRef(null);
  useEffect(() => {
    const a = selected.current;
    if (a && a.offsetParent) {
      const pane = a.closest(".lessonList");
      pane.scrollTop = Math.max(0, a.offsetTop - pane.clientHeight * 0.35);
    }
  }, [index, mode]);
  let last = "";
  const filtered = lessons.flatMap((l, i) => {
    const text = find.trim().toLowerCase().replace(/^№\s*/, "");
    if (
      text &&
      !(/^\d+$/.test(text)
        ? Number(text) === i + 1 || (text === "0" && i < 9)
        : [l.title, l.topic, l.section].join(" ").toLowerCase().includes(text))
    )
      return [];
    const heading = last !== l.section;
    last = l.section;
    return [
      <div key={l.id}>
        {heading && <h3>{l.section}</h3>}
        <a
          href={"#" + mode + "/" + num(i)}
          onClick={close}
          ref={i === index ? selected : null}
          aria-current={index === i ? "step" : undefined}
        >
          <span>{num(i)}</span>
          {l.title}
          {done.includes(l.id) && (
            <Check className="solved" aria-label="Решено" />
          )}
        </a>
      </div>,
    ];
  });
  return (
    <>
      <div className="progress">
        <div className="row">
          <strong>
            {mode === "solutions"
              ? "Решебник"
              : mode === "coach"
                ? "Выбери задачу"
                : "Мой прогресс"}
          </strong>
          <small>
            {done.length} из {lessons.length}
          </small>
        </div>
        <Meter value={done.length} max={lessons.length} />
      </div>
      <label className="search">
        <Search />
        <input
          placeholder="Номер или тема"
          aria-label="Поиск по номеру или теме"
          value={find}
          onChange={(e) => set(e.target.value)}
        />
        {find && (
          <button aria-label="Сбросить" onClick={() => set("")}>
            <X />
          </button>
        )}
      </label>
      <div className="lessonList">
        {filtered.length ? (
          filtered
        ) : (
          <p>Здесь 40 задач. Попробуй номер от 1 до 40 или слово SELECT.</p>
        )}
      </div>
    </>
  );
}
function Guide() {
  return (
    <>
      <h2>С чего начать?</h2>
      <p>
        SQL — язык, на котором ты просишь базу найти или добавить данные.
        Представь список учеников. Каждая строка — один ученик, а каждый столбец
        рассказывает о нём что-то одно.
      </p>
      <ol>
        <li>
          Открой <a href="#task/01">задание № 1</a>. Найди в таблице Аню и
          посмотри на заголовок её столбца.
        </li>
        <li>
          В редакторе замени grade на найденное название и нажми «Проверить».
          Можно использовать Ctrl или ⌘ + Enter.
        </li>
        <li>
          Нужна помощь? Открой «Подсказку». В «Решебнике» есть объяснение, а
          «Наставник» видит твой черновик, когда ты отправляешь вопрос.
        </li>
        <li>
          В «Соревнованиях» создай игру или введи код от друга. Каждому нужен
          свой профиль.
        </li>
      </ol>
      <p>
        Каждая попытка начинается с исходных данных. Гостевой прогресс хранится
        только в этом браузере. Для каждой базы свой прогресс.
      </p>
    </>
  );
}
export default function Page() {
  const [theme, setTheme] = useState("lagoon");
  function applyPalette(id) {
    const value = currentTheme(id);
    document.documentElement.dataset.theme = value;
    setTheme(value);
    store("arena-theme", value);
  }
  const settings = () => dialog("settings");
  const [env, setEnv] = useState(null),
    [engine, setEngine] = useState("postgres"),
    [profile, setProfile] = useState({}),
    [route, go] = useState({ mode: "task", index: 0 }),
    [modal, dialog] = useState(""),
    [auth, authorize] = useState(""),
    [error, fail] = useState(""),
    [guestProgress, guest] = useState({});
  const [drafts, draft] = useState({}),
    [threads, updateChat] = useState({}),
    [room, setRoom] = useState("");
  const { index, mode, code } = route;
  const active = mode === "games",
    user = profile.user;
  const done = (user ? profile.progress : guestProgress)?.[engine] || [];
  const revision = useRef(0);
  const currentRevision = revision.current;
  function enter(account) {
    revision.current++;
    store("arena-session-change", Date.now());
    if (account.engine && !location.hash)
      setEngine(
        drafts["/" + engine + "/" + route.index] !== undefined
          ? engine
          : account.engine,
      );
    setProfile(account);
    authorize("");
    dialog("");
    const nextDraft = drafts["/" + engine + "/" + route.index];
    draft(
      account.user && nextDraft !== undefined
        ? { [account.user + "/" + engine + "/" + route.index]: nextDraft }
        : {},
    );
    updateChat({});
    setRoom(account.user ? load("room-" + account.user, "") : "");
    if (location.search.includes("register"))
      history.replaceState(null, "", location.pathname + location.hash);
    if (!location.hash && account.user && nextDraft === undefined)
      go(
        readRoute(
          Math.max(
            0,
            lessons.findIndex(
              (l) => !account.progress[account.engine]?.includes(l.id),
            ),
          ),
        ),
      );
  }
  useEffect(() => {
    applyPalette(load("arena-theme", "lagoon"));
    let closed = false;
    Promise.all([api("practice/engines"), api("account")])
      .then(([env, account]) => {
        if (closed) return;
        const g = Object.fromEntries(
          Object.keys(engines).map((e) => [
            e,
            load("arena-course-" + e, []).filter((k) =>
              lessons.some((l) => l.id === k),
            ),
          ]),
        );
        if (!g.postgres.length)
          g.postgres = load("arena-sql-v1", [])
            .map(
              (i) =>
                [
                  "names",
                  "filter",
                  "sort",
                  "add",
                  "inner",
                  "left",
                  "keys",
                  "many",
                  "transfer",
                  "final",
                ][i],
            )
            .filter(Boolean);
        guest(g);
        const k = account.engine || load("arena-engine", "postgres");
        const key = env.versions[k] ? k : "sqlite";
        setEngine(key);
        setProfile(account);
        setRoom(account.user ? load("room-" + account.user, "") : "");
        const solved = (account.user ? account.progress : g)[key] || [];
        go(
          readRoute(
            Math.max(
              0,
              lessons.findIndex((l) => !solved.includes(l.id)),
            ),
          ),
        );
        if (
          !account.user &&
          new URLSearchParams(location.search).has("register")
        )
          authorize("signup");
        setEnv(env);
      })
      .catch((e) => {
        if (!closed) fail(e.message);
      });
    function change() {
      dialog("");
      authorize("");
      go((prev) => readRoute(prev.index));
      window.scrollTo(0, 0);
    }
    function sessionChange(event) {
      if (event.key === "arena-session-change") location.reload();
    }
    window.addEventListener("storage", sessionChange);
    window.addEventListener("hashchange", change);
    return () => {
      closed = true;
      window.removeEventListener("storage", sessionChange);
      window.removeEventListener("hashchange", change);
    };
  }, []);
  function complete(id) {
    if (currentRevision !== revision.current || done.includes(id)) return;
    const next = [...done, id];
    if (user)
      setProfile((p) => ({
        ...p,
        progress: { ...p.progress, [engine]: next },
      }));
    else {
      store("arena-course-" + engine, next);
      guest({ ...guestProgress, [engine]: next });
    }
  }
  function choose(k) {
    setEngine(k);
    store("arena-engine", k);
  }
  function remember(v) {
    setRoom(v);
    store("room-" + user, v);
  }
  function login() {
    authorize("signup");
    window.scrollTo(0, 0);
  }
  if (!env)
    return (
      <div className="loading">
        <Brand />
        {error ? (
          <>
            <p>{error}</p>
            <button className="cta" onClick={() => location.reload()}>
              Повторить
            </button>
          </>
        ) : (
          <>
            <Busy />
            Загружаем задания…
          </>
        )}
      </div>
    );
  const key = [user || "", engine, index].join("/");
  const side = (
    <Sidebar mode={mode} index={index} done={done} close={() => dialog("")} />
  );
  return (
    <AppearanceProvider theme={theme}>
      <MotionConfig reducedMotion="user">
        {modal === "settings" && (
          <Settings
            close={() => dialog("")}
            guide={auth ? null : () => dialog("guide")}
            select={applyPalette}
            profile={profile}
            telegram={env.telegram_id}
            update={(next) => {
              setProfile(next);
              store("arena-session-change", Date.now());
            }}
          />
        )}
        {auth ? (
          <Auth
            settings={settings}
            telegram={env.telegram_id}
            initial={auth}
            invite={code}
            close={() => {
              authorize("");
              history.replaceState(null, "", location.pathname + location.hash);
            }}
            enter={enter}
            engine={engine}
            choose={choose}
          />
        ) : (
          <div id="workspace">
            <header>
              <div className="wrap top">
                <Brand />
                <nav aria-label="Разделы">
                  {tabs.map(([id, text, Icon]) => (
                    <a
                      key={id}
                      aria-current={id === mode ? "page" : undefined}
                      href={"#" + id + (id === "games" ? "" : "/" + num(index))}
                    >
                      <Icon />
                      {text}
                      {mode === id && (
                        <motion.span layoutId="page" className="activeLine" />
                      )}
                    </a>
                  ))}
                </nav>
                <div className="tools">
                  {!active && (
                    <label className="picker">
                      <span
                        className={env.versions[engine] ? "dot" : "dot off"}
                      />
                      <select
                        id="engine"
                        value={engine}
                        aria-label="Выбор базы"
                        onChange={(e) => choose(e.target.value)}
                      >
                        {Object.entries(engines).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                            {!env.versions[k] ? " · офлайн" : ""}
                          </option>
                        ))}
                      </select>
                      <ChevronDown />
                    </label>
                  )}
                  <button
                    className="help"
                    aria-label="Как заниматься"
                    onClick={() => dialog("guide")}
                  >
                    <CircleHelp />
                  </button>
                  <SettingsButton open={settings} />
                  <button
                    id="profile"
                    aria-label={user ? "Профиль " + user : "Войти"}
                    onClick={() =>
                      user ? dialog("profile") : authorize("login")
                    }
                  >
                    {user ? <User /> : <LogIn />}
                    <span>{user || "Войти"}</span>
                  </button>
                </div>
              </div>
            </header>
            <div className={"wrap " + (active ? "gamesWrap" : "shell")}>
              {!active && (
                <>
                  <aside>{side}</aside>
                  <button className="mobileMenu" onClick={() => dialog("menu")}>
                    <Menu />
                    Все задания{" "}
                    <small>
                      {done.length} из {lessons.length} решено
                    </small>
                    <ChevronDown />
                  </button>
                </>
              )}
              <motion.main
                key={active ? "games" : mode + index + engine}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.26 }}
              >
                {active ? (
                  <Games
                    key={code || "home"}
                    {...{ code, user, login, engine, env, room, remember }}
                  />
                ) : (
                  <Study
                    {...{
                      mode,
                      index,
                      engine,
                      user,
                      env,
                      done,
                      login,
                      complete,
                    }}
                    draft={drafts[key]}
                    revise={(text) => draft((d) => ({ ...d, [key]: text }))}
                    chat={threads[key] || []}
                    saveChat={(msg) =>
                      currentRevision === revision.current &&
                      updateChat((t) => ({ ...t, [key]: msg }))
                    }
                  />
                )}
              </motion.main>
            </div>
            {modal && modal !== "settings" && (
              <Modal close={() => dialog("")}>
                {modal === "menu" ? (
                  side
                ) : modal === "guide" ? (
                  <Guide />
                ) : (
                  <>
                    <h2>{user}</h2>
                    <p>Решено по базам</p>
                    {Object.entries(engines).map(([k, v]) => (
                      <div className="profileRow" key={k}>
                        {v} · {profile.progress[k]?.length || 0} из{" "}
                        {lessons.length}
                        <Meter
                          value={profile.progress[k]?.length || 0}
                          max={lessons.length}
                        />
                      </div>
                    ))}
                    <button
                      className="secondary"
                      style={{ marginRight: 8, marginBottom: 8 }}
                      onClick={settings}
                    >
                      Настройки
                    </button>
                    <button
                      className="secondary"
                      onClick={async () => {
                        try {
                          await api("account/logout", {});
                          enter({});
                          location.hash = "task/01";
                        } catch (e) {
                          fail(e.message);
                        }
                      }}
                    >
                      Выйти из профиля
                    </button>
                    {error && <p>{error}</p>}
                  </>
                )}
              </Modal>
            )}
          </div>
        )}
      </MotionConfig>
    </AppearanceProvider>
  );
}
