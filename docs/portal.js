"use strict";
const engines = { postgres: "PostgreSQL", mysql: "MySQL", sqlite: "SQLite" };
let engine = "postgres",
  versions = {},
  profile = {},
  sourceLessons = [],
  backend = false,
  aiConfigured = false,
  aiDaily = 0,
  art,
  mode = "signup",
  session = 0;
function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function storeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
function pathKey() {
  return session + ":" + engine + ":" + idx;
}
function displayLessons() {
  live = !!versions[engine];
  lessons = sourceLessons.map((l) => ({ ...l, ...l.variants?.[engine] }));
  let saved = profile.user
    ? profile.progress[engine]
    : stored("arena-course-" + engine, null);
  if (!saved && engine === "postgres" && !profile.user) {
    const legacy = [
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
    ];
    saved = stored("arena-sql-v1", []).map((i) => legacy[i]);
  }
  done = new Set(
    lessons
      .map((l, i) => (saved?.includes(l.id) ? i : -1))
      .filter((i) => i >= 0),
  );
  $("engine").value = engine;
  $("engine").parentNode.classList.toggle("offline", !live);
  $("engine").title = live
    ? engines[engine] + " " + versions[engine]
    : "Нет подключения";
  document.body.dataset.engine = engine;
}
async function accountApi(endpoint, data) {
  const response = await fetch(
    "/api/account" + endpoint,
    data
      ? {
          method: "POST",
          headers: { "X-Arena": "1", "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const json = await response.json();
  if (!response.ok)
    throw Error(
      typeof json.detail === "string" ? json.detail : "Проверь данные профиля.",
    );
  return json;
}
function choose(key) {
  engine = key;
  document
    .querySelectorAll("[data-engine-name]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.engineName === engine),
    );
  $("dbInfo").textContent =
    {
      postgres: "Подходит для курса и лаборатории транзакций.",
      mysql: "Попробуй функции для работы с текстом в MySQL.",
      sqlite: "Лёгкая база в памяти для первых запросов.",
    }[engine] + " Выбор можно изменить.";
  document.body.dataset.engine = engine;
  art?.color(engine);
}
function authTab(next) {
  mode = next;
  for (const id of ["login", "signup"])
    $(id).setAttribute("aria-pressed", id === mode);
  const sign = mode === "signup";
  $("authTitle").textContent = sign ? "Создай профиль" : "С возвращением!";
  $("submitAuth").textContent = sign ? "Создать профиль →" : "Войти →";
  $("secret").autocomplete = sign ? "new-password" : "current-password";
  $("subtitle").textContent = sign
    ? "Прогресс сохранится на этом сервере. Почта и настоящее имя не нужны."
    : "Войди, чтобы продолжить с сохранённым прогрессом.";
  $("pick").hidden = !sign;
  $("authError").textContent = "";
}
function enter() {
  if (location.search.includes("register"))
    history.replaceState(null, "", location.pathname + location.hash);
  session++;
  ai = aiConfigured && (!aiDaily || !!profile.user);
  $("workspace").hidden = false;
  $("welcome").hidden = true;
  art?.close();
  art = null;
  $("secret").value = "";
  $("secret").type = "password";
  $("eye").textContent = "Показать";
  $("eye").setAttribute("aria-label", "Показать пароль");
  $("profile").textContent = profile.user || "Войти";
  $("profile").title = profile.user || "Войти или зарегистрироваться";
  storeLocal("arena-guest", !profile.user);
  displayLessons();
  if (!location.hash && done.size > 0) {
    const next = lessons.findIndex((_, i) => !done.has(i));
    if (next > 0) history.replaceState(null, "", "#" + lessons[next].id);
  }
  openLesson();
}
async function welcome(tab) {
  edit++;
  $("workspace").hidden = true;
  $("welcome").hidden = false;
  $("stage").replaceChildren();
  $("loginName").value = "";
  $("secret").value = "";
  $("choices").innerHTML = Object.entries(engines)
    .map(
      ([k, name]) =>
        '<button type="button" data-engine-name="' +
        k +
        '">' +
        icon("db") +
        name +
        "</button>",
    )
    .join("");
  $("choices").onclick = (e) => {
    const b = e.target.closest("[data-engine-name]");
    if (b) choose(b.dataset.engineName);
  };
  choose(engine);
  authTab(tab);
  if (!backend) {
    $("submitAuth").disabled = true;
    $("authError").textContent =
      "Сервер регистрации недоступен. Открой курс как гость.";
  }
  window.scrollTo(0, 0);
  try {
    const model = await import("./assets/orbit.min.js");
    if (!$("welcome").hidden && !art) {
      art = model.mount($("orbit"));
      art.color(engine);
    }
  } catch {
    /* The CSS stack remains visible on devices without WebGL. */
  }
}
async function portal() {
  try {
    const [state, user] = await Promise.all([
      fetch("/api/practice/engines", {
        signal: AbortSignal.timeout(8500),
      }).then((r) => r.json()),
      accountApi("").catch(() => ({})),
    ]);
    versions = state.versions;
    aiConfigured = state.ai;
    aiDaily = state.ai_daily || 0;
    backend = true;
    profile = user;
  } catch {}
  engine = profile.engine || stored("arena-engine", "postgres");
  if (!Object.hasOwn(engines, engine)) engine = "postgres";
  if (!versions[engine] && versions.sqlite) engine = "sqlite";
  $("engine").innerHTML = Object.entries(engines)
    .map(
      ([k, name]) =>
        '<option value="' +
        k +
        '">' +
        name +
        (versions[k] ? "" : " · офлайн") +
        "</option>",
    )
    .join("");
  $("engine").onchange = () => {
    engine = $("engine").value;
    storeLocal("arena-engine", engine);
    displayLessons();
    openLesson();
  };
  $("profile").onclick = () => {
    if (!profile.user) return welcome("login");
    $("who").textContent = profile.user;
    $("userDialog").showModal();
  };
  $("logout").onclick = async () => {
    try {
      await accountApi("/logout", {});
    } catch {
      $("who").textContent = "Сервер недоступен. Повтори выход.";
      return;
    }
    profile = {};
    $("userDialog").close();
    storeLocal("arena-guest", false);
    history.replaceState(null, "", location.pathname);
    for (const key of Object.keys(drafts)) delete drafts[key];
    for (const key of Object.keys(chats)) delete chats[key];
    welcome("login");
  };
  $("guest").onclick = () => {
    storeLocal("arena-engine", engine);
    enter();
  };
  $("eye").onclick = () => {
    const hidden = $("secret").type === "password";
    $("secret").type = hidden ? "text" : "password";
    $("eye").textContent = hidden ? "Скрыть" : "Показать";
    $("eye").setAttribute("aria-label", $("eye").textContent + " пароль");
  };
  $("signup").onclick = () => authTab("signup");
  $("login").onclick = () => authTab("login");
  $("accountForm").onsubmit = async (e) => {
    e.preventDefault();
    $("submitAuth").disabled = true;
    $("guest").disabled = true;
    $("authError").textContent = "";
    try {
      profile = await accountApi("/" + mode, {
        name: $("loginName").value,
        password: $("secret").value,
        engine,
      });
      engine = profile.engine;
      enter();
    } catch (err) {
      $("authError").textContent =
        err.name === "Error"
          ? err.message
          : "Сервер недоступен. Попробуй ещё раз.";
    } finally {
      $("submitAuth").disabled = false;
      $("guest").disabled = false;
    }
  };
  $("showCompare").onclick = () => showDemo("bytes");
  $("examples").onclick = (e) => {
    if (e.target.dataset.demo) showDemo(e.target.dataset.demo);
  };
  window.onhashchange = () => {
    if (!$("workspace").hidden) openLesson();
  };
  matchMedia("(min-width: 921px)").onchange = (e) => {
    $("menu").open = e.matches;
  };
  $("list").onclick = (e) => {
    if (e.target.closest("a")?.hash === location.hash && innerWidth <= 920)
      $("menu").open = false;
  };
  document.body.classList.remove("boot");
  if (
    new URLSearchParams(location.search).has("register") &&
    !profile.user &&
    backend
  )
    welcome("signup");
  else if (
    profile.user ||
    stored("arena-guest", false) ||
    location.hash ||
    !backend
  )
    enter();
  else welcome("signup");
}
let serial = 0;
async function showDemo(key) {
  const stamp = ++serial;
  if (!$("compare").open) $("compare").showModal();
  const query = $("query")?.value || "";
  for (const b of $("examples").children) {
    b.setAttribute("aria-pressed", b.dataset.demo === key);
    b.disabled = b.dataset.demo === "mine" && !query.trim();
  }
  $("runs").textContent = "Выполняем запросы…";
  try {
    const data =
      key === "mine"
        ? await request("/compare", { engine, query, lesson: lessons[idx].id })
        : await (
            await fetch("/api/practice/examples/" + key, {
              signal: AbortSignal.timeout(14000),
            })
          ).json();
    if (stamp !== serial) return;
    $("runs").innerHTML =
      "<h2>" +
      esc(data.title || "Твой запрос в трёх базах") +
      '</h2><div class="runGrid">' +
      Object.entries(data.runs)
        .map(
          ([k, item]) =>
            "<article><strong>" +
            icon("db") +
            engines[k] +
            " <small>" +
            esc(versions[k] || "") +
            "</small></strong><pre>" +
            syntax(item.query || query) +
            "</pre>" +
            (item.rows ? table(item.columns, item.rows) : "") +
            "<p>" +
            esc(item.error || item.tip || item.note) +
            "</p></article>",
        )
        .join("") +
      "</div>";
  } catch {
    if (stamp === serial)
      $("runs").textContent =
        "Для сравнения запусти локальную версию DB Arena.";
  }
}
