"use strict";
const { cases, records, guidance } = window.ARENA;
const ids = Object.keys(cases);
const names = {
  booking: "bookings",
  lost: "score",
  deadlock: "accounts",
  reread: "tickets",
  phantom: "requests",
  skew: "shift",
};
const icons = {
  booking:
    "M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2ZM3 10h18M7 3v4m10-4v4M8 14h2v2H8z",
  lost: "M4 20V4M4 20h16M7 7l5 5 4-3 5 6m-5 0h5v-5",
  deadlock:
    "M15 3l4 4-4 4m4-4H8a4 4 0 0 0-4 4M9 21l-4-4 4-4m-4 4h11a4 4 0 0 0 4-4",
  reread: "M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v6l3 2",
  phantom: "M5 21V9a7 7 0 1 1 14 0v12l-4-3-3 3-3-3-4 3ZM9 10v1m6-1v1",
  skew: "M12 3v18M6 21h12M3 7l9-2 9 2M5 7l-3 7h6L5 7ZM19 7l-3 7h6l-3-7Z",
  flask: "M9 3h6m-5 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8",
  award: "M19 9a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM8 15l-1 7 5-3 5 3-1-7",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4.4 2.6q-1.4.7-1.4 2.4m0 3h.01",
  book: "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
  star: "M10 3Q9 12 2 13q7 1 8 9 1-8 8-9-7-1-8-10ZM19 2v6M16 5h6",
  play: "M6 3v18l14-9L6 3Z",
  pause: "M7 4v16M17 4v16",
  back: "M6 5v14M18 5l-10 7 10 7Z",
  step: "M18 5v14M6 5l10 7-10 7Z",
  reset: "M3 5v6h6M3 11a9 9 0 1 1 2 7",
  x: "M6 6l12 12M6 18 18 6",
  check: "M5 12l5 5 9-10",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  down: "M6 9l6 6 6-6",
  up: "M12 19V5m-6 6 6-6 6 6",
  sql: "M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  bulb: "M9 21h6m-6-4c0-3-4-3-4-8a7 7 0 1 1 14 0c0 5-4 5-4 8H9Z",
  db: "M3 6a9 3 0 1 0 18 0A9 3 0 1 0 3 6Zm0 0v12a9 3 0 1 0 18 0V6M3 12a9 3 0 1 0 18 0",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10v.1",
  flow: "M5 6h14M5 18h14M3 4h4v4H3zM17 16h4v4h-4zM10 12h4m-2-2v4",
};
const el = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (n) =>
  `<svg class="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${n === "pause" ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[n]}"/></svg>`;
document
  .querySelectorAll("[data-i]")
  .forEach((i) => (i.outerHTML = icon(i.dataset.i)));
const button = (act, label, cls = "btn", attrs = "") =>
  `<button class="${cls}" data-action="${act}" ${attrs}>${label}</button>`;
const control = (act, title, ico, disabled = false) =>
  button(
    act,
    icon(ico),
    "icon",
    `aria-label="${title}" title="${title}" ${disabled ? "disabled" : ""}`,
  );
let timer,
  toastTimer,
  revision = 0;
const archiveMode =
  location.protocol === "file:" || location.hostname.endsWith(".github.io");
let server = { live: false, ai: false };
let id = ids.includes(location.hash.slice(1))
  ? location.hash.slice(1)
  : "booking";
let mode = "lab",
  quiz = null,
  state,
  solved = [];
try {
  solved = JSON.parse(
    localStorage.getItem("db-arena-passed-v1") || "[]",
  ).filter((v) => ids.includes(v));
} catch {}
function toast(text) {
  clearTimeout(toastTimer);
  el("toast").textContent = text;
  el("toast").hidden = false;
  toastTimer = setTimeout(() => (el("toast").hidden = true), 4000);
}
function modal(title, html) {
  el("dialogTitle").textContent = title;
  el("body").innerHTML = html;
  el("dialog").showModal();
  el("dialog").scrollTop = 0;
}
function stop() {
  clearInterval(timer);
  timer = null;
}
function reset(variant = 0, order = "ab") {
  revision++;
  stop();
  state = {
    variant,
    order,
    prediction: null,
    run: null,
    step: 0,
    busy: false,
    hints: 0,
    chat: [],
    thinking: false,
    compare: null,
    draft: "",
  };
}
function spec() {
  return { case: id, variant: state.variant, order: state.order };
}
function scenarioKey() {
  return [id, state.variant, state.order].join("/");
}
function conditions(notes) {
  return `<div class="conditions">
      <div>${icon("book")}<div><b>Правило</b><p>${esc(notes.rule)}</p></div></div>
      ${notes.sequence ? `<div>${icon("flow")}<div><b>Порядок действий</b><p>${esc(notes.sequence)}</p></div></div>` : ""}
    </div>`;
}
function completed() {
  return !!state.run && state.step === state.run.events.length;
}
function save(caseId = id) {
  if (!solved.includes(caseId)) {
    solved.push(caseId);
    try {
      localStorage.setItem("db-arena-passed-v1", JSON.stringify(solved));
    } catch {}
    renderSide();
  }
}
async function api(action, body) {
  const r = await fetch("./api/" + action, {
    method: "POST",
    headers: { "content-type": "application/json", "x-arena": "1" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(action === "run" ? 45000 : 145000),
  });
  if (!r.ok) {
    const error = new Error("API");
    error.status = r.status;
    if ([401, 429].includes(r.status)) {
      const body = await r.json().catch(() => null);
      if (typeof body?.detail === "string") error.detail = body.detail;
    }
    throw error;
  }
  return await r.json();
}
function renderSide() {
  el("side").innerHTML =
    `<div class="split"><span class="eyebrow">Эксперименты</span><small>${solved.length} из 6</small></div>
  <div class="progress" aria-label="Пройдено ${solved.length} из 6">${ids.map((_, i) => `<span class="${i < solved.length ? "filled" : ""}"></span>`).join("")}</div>
  <div class="list">${ids.map((k) => button("case", `<span class="symbol">${icon(k)}</span><span>${cases[k].title}<small>${cases[k].term}</small></span>${solved.includes(k) ? icon("check") : ""}`, `case ${k} ${mode === "lab" && id === k ? "selected" : ""}`, `data-id="${k}" aria-pressed="${mode === "lab" && id === k}"`)).join("")}</div>
  <div class="aside-info">${button("guide", icon("book") + " Справочник", "")}</div>`;
  const active = document.querySelector(".selected");
  if (active)
    active.parentElement.scrollLeft =
      active.offsetLeft - active.parentElement.offsetLeft - 4;
}
function connection() {
  const live = server.live;
  el("connection").innerHTML =
    `<i class="dot ${live ? "live" : ""}"></i>${live ? "PostgreSQL · стенд" : archiveMode ? "Архив PostgreSQL" : "Нет связи с БД"}`;
}
function select(name, label, choices, value) {
  return `<label>${label}<span class="select"><select id="${name}" ${state.busy ? "disabled" : ""}>${choices.map(([v, text]) => `<option value="${v}" ${v === value ? "selected" : ""}>${text}</option>`).join("")}</select>${icon("down")}</span></label>`;
}
function lane(who, rec) {
  const label =
    {
      booking: "Команда",
      lost: "Преподаватель",
      skew: "Врач",
      deadlock: "Перевод",
    }[id] ||
    (who === rec.events[0].who
      ? id === "reread"
        ? "Покупатель"
        : "Куратор"
      : id === "reread"
        ? "Кассир"
        : "Оператор");
  const nodes = rec.events
    .map((ev, i) => {
      if (ev.who !== who) return "";
      const past = i < state.step;
      const op = ev.sql.split(" ")[0];
      const title = {
        SELECT: "Чтение",
        INSERT: "Вставка",
        COMMIT: "Фиксация",
        UPDATE: "Изменение",
      }[op];
      const verb = past || title ? op : "…";
      const caption = past ? ev.note : title || "Ожидает шага";
      return button(
        "detail",
        `<span class="number">${i + 1}</span><span class="op">${esc(verb)}<small>${esc(caption)}</small></span>`,
        `node ${past ? "seen " + ev.kind : ""} ${i === state.step - 1 ? "active" : ""}`,
        `data-n="${i}" aria-label="Шаг ${i + 1}, ${verb}, ${esc(caption)}"`,
      );
    })
    .join("");
  return `<section class="lane ${who.toLowerCase()}"><div class="lane-name"><span class="letter">${who}</span>${label} ${who}<small>TX · 0${who === "A" ? 1 : 2}</small></div><div class="nodes">${nodes}</div></section>`;
}
function table(headers, rows) {
  return `<table><thead><tr>${headers.map((k) => `<th>${k}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("") : '<tr><td class="empty" colspan="2">Пока нет строк</td></tr>'}</tbody></table>`;
}
function drawBoard() {
  if (lesson) return;
  const c = cases[id],
    r = state.run || records[scenarioKey()],
    notes = guidance[scenarioKey()],
    end = completed();
  const rows = state.step ? r.events[state.step - 1].rows : r.initial;
  const orders = [
    ["ab", "Вместе · A первая"],
    ["ba", "Вместе · B первая"],
    ["serial", "По очереди · A → B"],
  ];
  const level = ["skew", "phantom", "reread"].includes(id)
    ? c.variants[state.variant][0]
    : "Read Committed";
  const ev = r.events[state.step - 1];
  const code = ev
    ? ev.sql
    : "BEGIN ISOLATION LEVEL " + level.toUpperCase() + ";";
  const name = ev ? "Шаг " + state.step + " · TX " + ev.who : "Начало сеанса";
  const sqlLine =
    '<div class="sqlLine"><div class="sqlTitle">' +
    icon("sql") +
    " " +
    name +
    "</div><code>" +
    esc(code) +
    "</code></div>";
  const playLabel = state.busy
    ? "Запуск…"
    : timer
      ? "Пауза"
      : end
        ? "Повторить"
        : state.step
          ? "Продолжить"
          : archiveMode
            ? "Смотреть запись"
            : "Запустить";
  el("board").innerHTML = `<div class="panel">
  <div class="head"><h2>${icon("flow")} Эксперимент</h2>${button("editor", icon("sql") + (id === "deadlock" ? "Порядок блокировок" : "SQL-песочница"), "btn", state.busy ? "disabled" : "")}</div>
  <div class="form">${select(
    "variant",
    "Стратегия",
    c.variants.map((v, i) => [i, v[0]]),
    state.variant,
  )}
  ${select("order", "Порядок выполнения", orders, state.order)}</div>
  ${
    !state.run
      ? `${conditions(notes)}
  <details class="reason-help worked-example"><summary>Разобрать похожий пример</summary><p>${esc(c.example)}</p></details>
  <section class="forecast"><p class="mobile-focus">${esc(notes.focus)}</p><h3>${c.prompt.replace("№ ", "№ ")}</h3>${choices(c.options, "predict", state.prediction)}</section>`
      : ""
  }
  <div class="ctrl">${button("play", icon(timer ? "pause" : "play") + playLabel, "btn primary", state.busy ? "disabled" : "")}
  ${control("back", "Шаг назад", "back", state.step === 0 || state.busy)}
  ${control("step", "Следующий шаг", "step", end || state.busy)}
  ${control("rewind", "С начала", "reset", !state.run || state.busy)}
  ${button("finish", "До конца", "btn", end || state.busy ? "disabled" : "")}
  ${state.run ? `<small>Шаг ${state.step} из ${r.events.length}</small>` : ""}</div>
  ${state.run ? `<div class="lanes">${lane("A", r)}${lane("B", r)}</div>` : ""}
  ${!state.run || end ? "" : sqlLine}
  ${end ? `<div class="result ${r.passed ? "ok" : ""}" role="status"><strong>${esc(r.title)}</strong><p>${esc(r.summary)}</p><p>${esc(notes.why)}</p></div>` : ""}
  </div>
  <div class="panel block"><div class="split"><h2>${icon("db")} ${names[id]}</h2><span class="small">${state.step ? "Сохранено строк" : "Строк в начале"} · ${rows.length}</span></div>
   ${table(c.table, rows)}<p class="rule">${icon("info")}<span>Цель · ${c.rule}</span></p></div>`;
}
function choices(options, action, pick, answer = null) {
  return (
    '<div class="answers">' +
    options
      .map((v, i) =>
        button(
          action,
          `<span class="ring"></span>${esc(v)}`,
          `answer ${pick === i ? "picked" : ""} ${answer === null ? "" : i === answer ? "correct" : pick === i ? "incorrect" : ""}`,
          `data-n="${i}" aria-pressed="${pick === i}" ${answer !== null ? "disabled" : ""}`,
        ),
      )
      .join("") +
    "</div>"
  );
}
function lessonHint() {
  const c = cases[id];
  if (state.order === "serial")
    return "Сравни с запуском, в котором два сеанса пересекаются. Достаточно ли последовательной проверки?";
  return c.hints[state.variant];
}
function mentorBody() {
  const c = cases[id],
    r = state.run,
    end = completed();
  if (!r) {
    const focus = guidance[scenarioKey()].focus;
    return `<span class="eyebrow">${state.prediction === null ? "Как рассуждать" : "Твой прогноз"}</span><h3>${state.prediction === null ? esc(focus) : esc(c.options[state.prediction])}</h3>
    <p>${state.prediction === null ? "Прочитай правило и проследи за действиями A и B. Выбери ответ и проверь его в опыте." : "Запусти опыт. Нажми на выполненный шаг, чтобы увидеть запрос к базе и список сохранённых записей."}</p>`;
  }
  if (!end)
    return `<span class="eyebrow">Наблюдение</span><h3>${c.prompt}</h3><p>${state.prediction === null ? "Сравни порядок чтения и записи." : "Твой прогноз — " + c.options[state.prediction] + "."}</p><div class="advice">Нажми на выполненный шаг, чтобы изучить запрос и увидеть зафиксированные данные.</div>`;
  const success = r.passed && r.order !== "serial";
  const lead =
    state.prediction === null
      ? "Результат опыта"
      : state.prediction === r.answer
        ? "Прогноз верен"
        : "Проверь свой прогноз";
  return `<span class="eyebrow">${lead}</span><h3>${c.options[r.answer]}</h3>
 ${state.prediction !== null && state.prediction !== r.answer ? `<p>Твой прогноз — ${c.options[state.prediction].toLowerCase()}.</p>` : ""}
 <p>${lessonHint()}</p>
 ${success ? '<div class="advice">Условие выполнено. Проверь, сохранится ли результат при другом порядке действий.</div>' + button("transfer", "Решить похожую задачу " + icon("arrow"), "btn primary next") : button("retry", "Изменить условия " + icon("arrow"), "btn next")}
 ${button("explain", "Разобрать результат", "hint")}`;
}
function suggestions() {
  if (!server.ai || state.thinking || state.chat.length) return "";
  return `<div class="suggestions">${(completed()
    ? ["На каком шаге решился исход?", "Сравни с другой стратегией"]
    : ["Объясни задачу простыми словами", "На что смотреть в SQL?"]
  )
    .map((text) => button("suggest", text, "suggest"))
    .join("")}</div>`;
}
function drawMentor() {
  if (mode !== "lab" || lesson) return;
  const focus = document.activeElement
    ?.closest("#ask")
    ?.querySelector("textarea");
  const selection = focus ? [focus.selectionStart, focus.selectionEnd] : null;
  const agent = server.ai
    ? "Qwen 3.8 Flash"
    : archiveMode
      ? "Просмотр записи"
      : server.ai_daily
        ? "Qwen доступен после входа"
        : "Qwen не подключён";
  el("mentor").innerHTML =
    `<div class="agent"><div class="avatar">${icon("star")}</div><div><h2>Наставник</h2><small>${agent}</small></div></div>
 <div class="coach">${mentorBody()}
 ${!completed() ? button("hint", icon("bulb") + "Подсказка", "hint") : ""}
 ${state.hints ? `<div class="advice">${lessonHint()}</div>` : ""}</div>
 <div class="chat">
 ${server.ai ? "<strong>Обсудить с Qwen</strong>" : ""}
 ${suggestions()}
 <div class="thread" role="log" aria-label="Обсуждение опыта">
 ${state.chat
   .slice(-8)
   .map(
     (item) =>
       `<div class="reply ${item.user ? "mine" : ""}"><small>${esc(item.label)}</small><div class="response">${esc(item.text)}</div></div>`,
   )
   .join("")}
 </div>
 ${state.compare ? `<div class="advice"><b>Контрольный опыт</b><br>${cases[id].variants[state.compare.variant][0]} · ${{ ab: "A первая", ba: "B первая", serial: "по очереди" }[state.compare.order]}</div>` + button("compare", "Открыть журнал " + icon("arrow"), "btn full") : ""}
 ${state.thinking ? '<div role="status" class="small">Qwen изучает опыт. Ответ может занять до двух минут…</div>' : ""}
 ${
   server.ai
     ? `<form id="ask" class="chatbox"><textarea rows="2" maxlength="500" aria-label="Твоя гипотеза" placeholder="Задай вопрос об опыте…" required>${esc(state.draft)}</textarea><button class="icon primary" aria-label="Отправить" ${state.thinking ? "disabled" : ""}>${icon("up")}</button></form>
 <small>Qwen получит сообщение, предыдущий вопрос, прогноз и журнал завершённого опыта. Не вводи личные данные.</small>`
     : archiveMode
       ? '<small>Здесь доступны записи опытов. Для запуска SQL и чата с Qwen <a href="https://github.com/notbrokenprogrammer/db-arena#start">запусти локальный стенд</a>.</small>'
       : server.ai_daily
         ? '<small><a href="/?register=1">Войди в профиль</a>, чтобы задать вопрос Qwen.</small>'
         : "<small>Для проверки гипотез добавь QWEN_API_KEY в .env и перезапусти приложение.</small>"
 }
 </div>`;
  const thread = el("mentor").querySelector(".thread");
  thread.scrollTop = thread.scrollHeight;
  if (selection) {
    const next = el("ask").querySelector("textarea");
    next.focus({ preventScroll: true });
    next.setSelectionRange(...selection);
  }
}
function render() {
  document.querySelector(".frame").classList.toggle("learning", !!lesson);
  connection();
  if (lesson) return drawLesson();
  el("labTab").classList.toggle("on", mode === "lab");
  el("quizTab").classList.toggle("on", mode === "quiz");
  renderSide();
  if (mode === "quiz") {
    drawQuiz();
    return;
  }
  const c = cases[id];
  el("main").innerHTML =
    `<div class="hero ${id}"><div class="badges">${server.ai ? button("jump", icon("star") + " Qwen", "mobile-chat") : ""}<b>0${ids.indexOf(id) + 1} / 06</b><span>${c.term}</span></div><h1>${c.title}</h1><p>${c.story}</p></div>
 <div class="workspace"><div class="stack" id="board"></div><section class="ai panel" id="mentor"></section></div>`;
  drawBoard();
  drawMentor();
}
function move(n) {
  const r = state.run;
  state.step = Math.max(0, Math.min(n, r.events.length));
  if (completed()) {
    stop();
    state.hints = 0;
    if (r.passed && r.order !== "serial") save();
  }
  drawBoard();
  if (state.step <= 1 || completed() || !timer) drawMentor();
}
async function requestRun(input) {
  if (archiveMode)
    return records[[input.case, input.variant, input.order].join("/")];
  const result = await api("run", input);
  if (!result.live || !result.run_id) throw Error("No live run");
  return result;
}
async function advance(action) {
  if (state.busy) return;
  if (action === "play" && timer) {
    stop();
    drawBoard();
    return;
  }
  stop();
  if (!state.run || (completed() && action === "play")) {
    const snap = revision;
    state.busy = true;
    drawBoard();
    try {
      const result = await requestRun(spec());
      if (snap !== revision) return;
      server.live = !archiveMode;
      connection();
      state.run = result;
    } catch {
      if (snap !== revision) return;
      state.busy = false;
      drawBoard();
      server.live = false;
      connection();
      modal(
        "Опыт не выполнен",
        "<p>Проверь, что PostgreSQL запущен и ARENA_DSN указывает на учебную базу db_arena. Затем повтори запуск.</p>" +
          button("close", "Понятно", "btn primary"),
      );
      return;
    }
    if (snap !== revision) return;
    state.step = 0;
    state.busy = false;
    state.compare = null;
  }
  if (lesson) return;
  if (action === "play") timer = setInterval(() => move(state.step + 1), 950);
  move(action === "finish" ? state.run.events.length : state.step + 1);
}
function openStep(i) {
  if (!state.run || i >= state.step) {
    toast("Сначала выполни этот шаг.");
    return;
  }
  stop();
  drawBoard();
  const e = state.run.events[i],
    level = ["skew", "phantom", "reread"].includes(id)
      ? cases[id].variants[state.variant][0]
      : "Read Committed";
  modal(
    "Шаг " + (i + 1) + " · Сеанс " + e.who,
    `<p>${level} · PostgreSQL ${Math.floor(state.run.postgres / 10000)}</p><pre>${esc(e.sql)}</pre><h3>${esc(e.note)}</h3><p>Другие участники видят только уже сохранённые строки. Изменения появятся здесь после команды COMMIT.</p>${table(cases[id].table, e.rows)}`,
  );
}
function editor() {
  stop();
  drawBoard();
  const c = cases[id],
    plan = id === "deadlock";
  modal(
    plan ? "Порядок блокировок" : "SQL-песочница",
    `<p>${plan ? "Сценарий описывает последовательность захвата двух строк. В PostgreSQL каждый захват выполняется через SELECT FOR UPDATE." : "Измени SQL по одному из трёх учебных шаблонов. Сервер принимает только номер распознанного варианта."}</p>
 <div class="row">${c.variants.map(([n], i) => button("snippet", n, "btn", `data-n="${i}"`)).join("")}</div>
 <textarea id="editor" class="editor" rows="7" spellcheck="false" aria-label="Редактор эксперимента">${esc(c.variants[state.variant][1])}</textarea>
 ${id === "lost" ? "<small>Параметр :read_value содержит число, прочитанное конкретным сеансом.</small>" : ""}
 <div id="editError" class="error" role="status"></div>${button("apply", "Применить к эксперименту", "btn primary")}`,
  );
}
function applyEditor() {
  const normal = (s) =>
    s
      .trim()
      .replace(/;$/, "")
      .replace(/\s+/g, " ")
      .replace(/\s*([,():=+])\s*/g, "$1")
      .toLowerCase();
  const i = cases[id].variants.findIndex(
    (v) => normal(v[1]) === normal(el("editor").value),
  );
  if (i < 0) {
    el("editError").textContent =
      "Эта конструкция за рамками урока. Выбери один из шаблонов выше.";
    return;
  }
  el("dialog").close();
  reset(i, state.order);
  render();
}
async function ask(text) {
  if (!server.ai || state.thinking || !text) return;
  if (/(?:sk-|tk_ai_|bearer\s|postgres(?:ql)?:\/\/)/i.test(text)) {
    toast("Убери ключи и данные подключения из сообщения.");
    return;
  }
  const snap = revision;
  state.thinking = true;
  state.draft = "";
  state.compare = null;
  const previous = state.chat.findLast((item) => item.answer);
  state.chat.push({ label: "Ты", text, user: true });
  drawMentor();
  try {
    const a = await api("coach", {
      ...spec(),
      message: text,
      previous_question: previous?.answer ? previous.text : null,
      run_id: completed() ? state.run.run_id : null,
      prediction: state.prediction,
    });
    if (snap !== revision) return;
    state.compare = a.comparison;
    state.chat.push({
      label: "Qwen 3.8 Flash",
      text: a.question,
      answer: true,
    });
  } catch (error) {
    if (snap !== revision) return;
    if (!state.draft) state.draft = text;
    state.chat.push({
      label: "Не удалось получить ответ",
      text:
        error.detail ||
        (error.status === 504 || error.name === "TimeoutError"
          ? "Qwen не ответил вовремя. Повтори отправку чуть позже."
          : error.status === 409
            ? "Журнал устарел. Повтори эксперимент и отправь гипотезу снова."
            : error.status === 429
              ? "Наставник занят. Повтори отправку чуть позже."
              : "Не удалось получить ответ. Проверь подключение к стенду и Qwen и повтори отправку."),
    });
  }
  state.thinking = false;
  drawMentor();
}
function enterCase(next) {
  mode = "lab";
  id = next;
  reset();
  render();
  window.scrollTo(0, 0);
  try {
    history.replaceState(null, "", "#" + id);
  } catch {}
}
function startQuiz(topic = null) {
  stop();
  revision++;
  mode = "quiz";
  state.busy = false;
  state.thinking = false;
  const order = topic ? [topic] : [...ids].sort(() => Math.random() - 0.5);
  const items = order.map((k) => {
    const matches = window.TASKS.map((t, i) => (t.case === k ? i : -1)).filter(
      (i) => i >= 0,
    );
    return matches[Math.floor(Math.random() * matches.length)];
  });
  quiz = {
    items,
    pos: 0,
    answers: [],
    extras: {},
    busy: false,
    warning: "",
  };
  render();
  window.scrollTo(0, 0);
}
function drawQuiz() {
  const { items, pos, answers, extras, busy, warning } = quiz;
  const story = extras[pos];
  const done = pos === items.length;
  const count = answers.filter(
    (a, i) => a === (extras[i] || window.TASKS[items[i]]).answer,
  ).length;
  const task = story || window.TASKS[items[pos]],
    picked = answers[pos] ?? null;
  const header = `<div class="hero"><div class="badges"><b>ИСПЫТАНИЕ</b></div><h1>${done ? "Твой результат" : items.length === 1 ? "Проверь себя" : "Новые ситуации"}</h1>
 <p>${done ? "Выбери тему, чтобы повторить эксперимент." : "Прочитай условие и примени правило. После ответа можно сверить ход рассуждений."}</p></div>`;
  if (done) {
    el("main").innerHTML =
      `<div class="quiz">${header}<section class="panel block"><h2>Верно · ${count} из ${items.length}</h2><div class="choices line">${items
        .map((n, i) => {
          const t = extras[i] || window.TASKS[n];
          return button(
            "case",
            `<span class="symbol">${icon(t.case)}</span><span>${cases[t.case].title}<small>${answers[i] === t.answer ? "Верно" : "Стоит повторить"}</small></span>${icon("arrow")}`,
            "case " + t.case,
            `data-id="${t.case}"`,
          );
        })
        .join(
          "",
        )}</div>${button("quiz", "Новое испытание " + icon("arrow"), "btn primary next")}</section></div>`;
    return;
  }
  const correct = picked === task.answer;
  el("main").innerHTML =
    `<div class="quiz">${header}<section class="panel block"><div class="split"><b class="eyebrow">Задача ${pos + 1} из ${items.length}</b>
 <small>${story ? "Опыт Qwen и PostgreSQL" : "Банк задач"}</small></div><div class="progress">${items.map((_, i) => `<span class="${i <= pos ? "filled" : ""}"></span>`).join("")}</div>
 <p class="intro">${esc(task.story)}</p>
 ${conditions(task)}
 <h2>${esc(task.ask)}</h2>
 ${picked === null ? `<details class="reason-help"><summary>С чего начать?</summary><p>${esc(task.focus)}</p></details>` : ""}
 ${choices(task.options, "choose", picked, picked === null ? null : task.answer)}
 ${
   picked !== null
     ? `<div class="advice"><strong>${correct ? "Верно" : "Разберём ошибку"}</strong><p>${esc(task.why)}</p></div>
 ${button("next", pos + 1 === items.length ? "Показать результат" : "Дальше " + icon("arrow"), "btn primary next")}`
     : ""
 }
 ${server.ai && picked === null ? button("generate", icon("star") + (busy ? "Готовлю условие…" : story ? "Вернуть исходное условие" : "Подобрать опыт с Qwen"), "hint", busy ? "disabled" : "") : ""}
 ${warning ? `<p class="small line">${esc(warning)} Сохранено исходное условие.</p>` : ""}
 ${story ? '<p class="small line">Условия выбрал Qwen. Результат проверен по журналу PostgreSQL.</p>' : ""}</section></div>`;
}
async function newStory() {
  const current = quiz,
    pos = quiz.pos;
  if (quiz.extras[pos]) {
    delete quiz.extras[pos];
    drawQuiz();
    return;
  }
  current.busy = true;
  current.warning = "";
  drawQuiz();
  try {
    const extra = await api("challenge/" + current.items[pos], {});
    if (current.pos === pos && current.answers.length === pos)
      current.extras[pos] = extra;
  } catch (error) {
    current.warning =
      error.status === 504 || error.name === "TimeoutError"
        ? "Qwen не ответил вовремя."
        : "Не удалось получить новый опыт. Проверь подключение к Qwen и базе.";
  }
  current.busy = false;

  if (!lesson && quiz === current && mode === "quiz") drawQuiz();
}
function help() {
  modal(
    "Как пользоваться DB Arena",
    `${button("tutorial", "Пройти пошаговое обучение", "btn primary")}<p>В каждой задаче два участника работают с одной базой. Шаги в колонках A и B пронумерованы в порядке выполнения.</p>
    <ol class="instructions">
      <li><b>Разберись в условии</b><p>Сначала прочитай правило и порядок действий. В «Последнем слоте» сравни, кто успевает увидеть чужую бронь при записи по очереди и при одновременной проверке. Затем выбери свой прогноз.</p></li>
      <li><b>Проведи опыт</b><p>Нажми «${archiveMode ? "Смотреть запись" : "Запустить"}». «До конца» сразу покажет итог. Нажми на выполненный шаг, чтобы открыть SQL. SELECT читает данные, INSERT добавляет строку, COMMIT сохраняет изменения.</p></li>
      <li><b>Сравни результаты</b><p>Попробуй «Уникальная пара», затем «Уникальный слот». Посмотри, сколько строк в таблице bookings. Тема засчитывается, когда правило соблюдено при пересечении транзакций. Ошибка в прогнозе этому не мешает.</p></li>
      <li><b>Обсуди с наставником</b><p>${server.ai ? "После запуска спроси «Почему обе команды увидели свободный слот?». Qwen задаст встречный вопрос и может запустить контрольный опыт. Нажми «Открыть журнал», чтобы изучить его." : "Доступны подсказки к каждому опыту. На сайте войди в профиль для чата с Qwen. При локальном запуске нужен ключ API."}</p></li>
      <li><b>Проверь себя</b><p>В разделе «Испытание» примени правила к шести новым задачам. Если неясно, какие факты сравнить, открой «С чего начать?». Отметки о пройденных темах сохраняются в этом браузере.</p></li>
    </ol>
    <div class="row">${button("guide", "Справочник")}${button("clear", "Сбросить прогресс", "hint")}</div>`,
  );
}
function guide() {
  modal(
    "Справочник PostgreSQL",
    ids
      .map(
        (k) =>
          `<details ${k === id ? "open" : ""}><summary>${cases[k].term}</summary><p>${cases[k].concept}</p></details>`,
      )
      .join("") +
      '<a href="https://www.postgresql.org/docs/15/transaction-iso.html" target="_blank" rel="noreferrer">Изоляция транзакций ↗</a><a href="https://www.postgresql.org/docs/15/explicit-locking.html" target="_blank" rel="noreferrer">Блокировки ↗</a>',
  );
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-action]");
  if (!b || b.disabled) return;
  const act = b.dataset.action,
    n = Number(b.dataset.n);
  if (lesson && act.startsWith("lesson-")) return lessonAction(act, b.dataset);
  if (lesson && (act === "lab" || act === "quiz")) leaveLesson();
  switch (act) {
    case "case":
      enterCase(b.dataset.id);
      break;
    case "lab":
      if (mode !== "lab") enterCase(id);
      break;
    case "quiz":
      startQuiz();
      break;
    case "jump":
      el("mentor").scrollIntoView({ block: "start" });
      el("ask").querySelector("textarea").focus({ preventScroll: true });
      break;
    case "suggest":
      if (
        !state.draft.trim() ||
        Array.from(document.querySelectorAll(".suggest")).some(
          (option) => option.textContent === state.draft,
        )
      ) {
        state.draft = b.textContent;
        el("ask").querySelector("textarea").value = state.draft;
      }
      el("ask").querySelector("textarea").focus();
      break;
    case "predict":
      if (!state.run && !state.busy) {
        state.prediction = n;
        for (const option of el("board").querySelectorAll(
          '[data-action="predict"]',
        )) {
          option.classList.toggle("picked", option === b);
          option.setAttribute("aria-pressed", String(option === b));
        }
        drawMentor();
      }
      break;
    case "play":
    case "finish":
    case "step":
      advance(act);
      break;
    case "back":
      stop();
      move(state.step - 1);
      break;
    case "rewind":
      reset(state.variant, state.order);
      render();
      break;
    case "detail":
      openStep(n);
      break;
    case "editor":
      editor();
      break;
    case "snippet":
      el("editor").value = cases[id].variants[n][1];
      el("editError").textContent = "";
      break;
    case "apply":
      applyEditor();
      break;
    case "hint":
      state.hints = !state.hints;
      drawMentor();
      break;
    case "compare": {
      const r = state.compare,
        chat = state.chat;
      reset(r.variant, r.order);
      state.chat = chat;
      state.run = r;
      move(r.events.length);
      break;
    }
    case "retry": {
      modal(
        "Повторить эксперимент",
        "<p>Измени одно условие, чтобы изолировать его влияние. После выбора сделай новый прогноз.</p>" +
          cases[id].variants
            .map(([n], i) =>
              button(
                "alternate",
                n,
                "btn",
                `data-n="${i}" ${i === state.variant ? "disabled" : ""}`,
              ),
            )
            .join("") +
          button(
            "reverse",
            state.order === "serial" ? "С пересечением" : "Без пересечения",
            "btn",
          ),
      );
      break;
    }
    case "alternate":
      el("dialog").close();
      reset(n, state.order);
      render();
      break;
    case "reverse":
      el("dialog").close();
      reset(state.variant, state.order === "serial" ? "ab" : "serial");
      render();
      break;
    case "transfer":
      startQuiz(id);
      break;
    case "choose":
      if (quiz.answers.length === quiz.pos) {
        quiz.answers.push(n);
        drawQuiz();
      }
      break;
    case "next":
      quiz.pos++;
      quiz.busy = false;
      quiz.warning = "";
      drawQuiz();
      break;
    case "generate":
      newStory();
      break;
    case "reconnect":
      location.reload();
      break;
    case "tutorial":
      el("dialog").close();
      startLesson();
      break;
    case "help":
      help();
      break;
    case "guide":
      guide();
      break;
    case "close":
      el("dialog").close();
      break;
    case "clear":
      modal(
        "Сбросить отметки?",
        "<p>Все шесть тем снова станут непройденными в этом браузере.</p>" +
          button("confirm", "Сбросить", "btn primary"),
      );
      break;
    case "confirm":
      solved = [];
      try {
        localStorage.removeItem("db-arena-passed-v1");
      } catch {}
      el("dialog").close();
      renderSide();
      break;
    case "explain":
      modal(
        cases[id].term,
        `<p>${esc(state.run.summary)}</p><p>${cases[id].concept}</p><div class="advice">${lessonHint()}</div>`,
      );
      break;
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "variant") reset(Number(e.target.value), state.order);
  else if (e.target.id === "order") reset(state.variant, e.target.value);
  else return;
  render();
});
document.addEventListener("input", (e) => {
  if (e.target.closest("#ask")) state.draft = e.target.value;
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "ask") ask(state.draft.trim());
});
document.addEventListener("keydown", (e) => {
  if (
    e.target.closest("#ask") &&
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing
  ) {
    e.preventDefault();
    ask(state.draft.trim());
  }
});
async function init() {
  reset();
  if (!archiveMode) {
    try {
      const r = await fetch("./api/status", {
        signal: AbortSignal.timeout(6000),
      });
      const status = await r.json();
      if (!r.ok || status.app !== "db-arena") throw Error("API");
      server = status;
    } catch {
      el("main").innerHTML =
        `<section class="panel block"><h2>Нет связи со стендом</h2><p>Проверь, что приложение DB Arena запущено, и повтори подключение.</p>${button("reconnect", "Подключиться снова", "btn primary")}</section>`;
      return;
    }
  }
  if (shouldStartLesson()) startLesson();
  else render();
}
init();
