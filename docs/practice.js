"use strict";
const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icons = {
  db: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  code: "m6 7-5 5 5 5m12-10 5 5-5 5M14 4l-4 16",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  play: "M6 4v16l13-8Z",
  reset: "M4 11a8 8 0 1 1 2 7M4 5v6h6",
  check: "m5 12 4 4 10-10",
  magic: "M10 3Q9 12 2 13q7 1 8 9 1-8 9-9-8-1-9-10ZM19 2v6m-3-3h6",
  bulb: "M9 21h6m-6-4c0-3-4-3-4-8a7 7 0 1 1 14 0c0 5-4 5-4 8H9Z",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  table: "M3 4h18v16H3ZM3 10h18M10 10v10M3 15h18",
  send: "M12 20V4m-7 7 7-7 7 7",
};
function icon(name) {
  return (
    '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    icons[name] +
    '"/></svg>'
  );
}
let lessons,
  tables,
  idx,
  done = new Set(),
  live = false,
  ai = false,
  edit = 0,
  diagnostic = null;
const drafts = {},
  chats = {},
  pending = new Set();
function save() {
  const keys = [...done].map((i) => lessons[i].id);
  if (profile.user) profile.progress[engine] = keys;
  else storeLocal("arena-course-" + engine, keys);
}
function table(headers, rows) {
  return (
    '<div class="scroll"><table><thead><tr>' +
    headers.map((c) => "<th>" + esc(c) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          "<tr>" +
          r
            .map(
              (v) => "<td>" + (v === null ? "<em>NULL</em>" : esc(v)) + "</td>",
            )
            .join("") +
          "</tr>",
      )
      .join("") +
    "</tbody></table>" +
    (rows.length ? "" : "<p>Запрос не вернул строк.</p>") +
    "</div>"
  );
}
function menu() {
  $("count").textContent = done.size + " из " + lessons.length;
  $("progress").value = done.size;
  $("list").innerHTML = lessons
    .map(
      (l, i) =>
        (({
          0: "<h3>Запросы</h3>",
          4: "<h3>Объединение таблиц</h3>",
          6: "<h3>Диалекты SQL</h3>",
          8: "<h3>Проверь себя</h3>",
        })[i] || "") +
        '<a href="#' +
        l.id +
        '" ' +
        (i === idx ? 'aria-current="step"' : "") +
        '><span class="' +
        (done.has(i) ? "done" : "") +
        '">' +
        (done.has(i) ? icon("check") : String(i + 1).padStart(2, "0")) +
        "</span>" +
        esc(l.topic) +
        "</a>",
    )
    .join("");
}
function syntax(src) {
  return src
    .split(
      /(\b(?:SELECT|FROM|WHERE|INSERT|INTO|ORDER|BY|ASC|DESC|ON|JOIN|INNER|LEFT|VALUES|AS|CONCAT|LENGTH|CHAR_LENGTH)\b|'[^']*'|\b\d+\b)/gi,
    )
    .map((w, i) =>
      i % 2
        ? '<b class="' +
          (/^[\d']/.test(w) ? "value" : "kw") +
          '">' +
          esc(w) +
          "</b>"
        : esc(w),
    )
    .join("");
}
function paint() {
  const s = $("query").value,
    d = diagnostic;
  $("mirror").innerHTML =
    (d && !d.ok
      ? syntax(s.slice(0, d.start)) +
        "<mark>" +
        esc(s.slice(d.start, d.end)) +
        "</mark>" +
        syntax(s.slice(d.end))
      : syntax(s)) + "\n";
  $("numbers").textContent = s
    .split("\n")
    .map((_, i) => i + 1)
    .join("\n");
  sync();
}
function sync() {
  $("mirror").scrollTop = $("numbers").scrollTop = $("query").scrollTop;
  $("mirror").scrollLeft = $("query").scrollLeft;
}
function empty() {
  return (
    '<div class="await">' +
    icon("table") +
    "<div><strong>Здесь появится результат</strong><p>Измени запрос и нажми «Проверить».</p></div></div>"
  );
}
function input() {
  edit++;
  diagnostic = null;
  drafts[pathKey()] = $("query").value;
  if (chats[pathKey()]?.length) coach();
  $("issue").innerHTML = "";
  $("out").innerHTML = empty();
  $("run").disabled = !live;
  paint();
}
function showTables(l) {
  const names = ["add", "transfer"].includes(l.id)
    ? ["clubs", "students"]
    : ["students", "clubs"];
  $("tabs").innerHTML = names
    .map(
      (t) =>
        '<button data-table="' + t + '">' + icon("table") + t + "</button>",
    )
    .join("");
  function select(t) {
    for (const btn of $("tabs").children)
      btn.setAttribute("aria-pressed", btn.dataset.table === t);
    const [cols, ...rows] = tables[t];
    $("dataset").innerHTML =
      table(cols, rows) +
      '<p class="caption">' +
      (t === "students"
        ? "id — номер ученика, grade — класс, club_id — номер кружка. NULL означает, что кружок пока не выбран."
        : "id — номер кружка, title — его название.") +
      "</p>";
  }
  $("tabs").onclick = (e) => {
    let b = e.target.closest("button");
    if (b) select(b.dataset.table);
  };
  select(names[0]);
}
function finish() {
  done.add(idx);
  save();
  menu();
  if (idx < lessons.length - 1)
    return (
      '<a class="next" href="#' +
      lessons[idx + 1].id +
      '">Следующее задание ' +
      icon("arrow") +
      "</a>"
    );
  const first = lessons.findIndex((_, i) => !done.has(i));
  return first >= 0
    ? '<a class="next" href="#' +
        lessons[first].id +
        '">К пропущенному заданию ' +
        icon("arrow") +
        "</a>"
    : '<p>Все 12 заданий пройдены. В лаборатории узнай, что произойдёт, если два человека одновременно добавят запись.</p><a class="next" href="index.html?lesson=1">К транзакциям ' +
        icon("arrow") +
        "</a>";
}
function quiz(l) {
  $("work").innerHTML =
    '<section class="panel quiz"><h2>' +
    icon("check") +
    "Выбери один ответ</h2>" +
    l.options
      .map(
        (o, i) =>
          '<button data-n="' +
          i +
          '"><span>' +
          (i + 1) +
          "</span>" +
          esc(o) +
          "</button>",
      )
      .join("") +
    '<div id="answer" aria-live="polite"></div></section>';
  $("work").onclick = async (e) => {
    const b = e.target.closest("[data-n]");
    if (!b) return;
    const i = +b.dataset.n,
      key = pathKey(),
      seq = ++edit;
    let ok = i === l.answer;
    if (backend) {
      try {
        ok = (await request("/quiz", { lesson: l.id, engine, choice: i })).ok;
      } catch {
        if (key === pathKey())
          $("answer").textContent =
            "Не удалось проверить ответ. Попробуй ещё раз.";
        return;
      }
    }
    if (seq !== edit || key !== pathKey()) return;
    $("work").dataset.choice = i;

    document.querySelectorAll("[data-n]").forEach((x) => (x.className = ""));
    b.className = ok ? "right" : "wrong";
    $("answer").innerHTML =
      "<strong>" +
      (ok ? "Верно!" : "Попробуй ещё раз") +
      "</strong><p>" +
      esc(l.feedback[i]) +
      "</p>" +
      (ok ? finish() : "");
  };
}
async function request(path, data) {
  const r = await fetch("/api/practice" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-arena": "1" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(path ? 135000 : 12000),
  });
  const body = await r.json();
  if (!r.ok)
    throw Object.assign(
      Error(
        typeof body.detail === "string"
          ? body.detail
          : "Проверь длину запроса и повтори попытку.",
      ),
      { status: r.status },
    );
  return body;
}
async function run() {
  if (!live || $("run").disabled) return;
  const id = ++edit,
    query = $("query").value,
    lesson = lessons[idx].id;
  $("run").disabled = true;
  $("out").textContent = engines[engine] + " проверяет запрос…";
  $("issue").innerHTML = "";
  try {
    const r = await request("", { lesson, query, engine });
    if (id !== edit) return;
    if (r.start != null) {
      const chars = Array.from(query);
      r.start = chars.slice(0, r.start).join("").length;
      r.end = chars.slice(0, r.end).join("").length;
    }
    diagnostic = r;
    paint();
    if (!r.ok) {
      const old = query.slice(r.start, r.end);
      $("issue").innerHTML =
        '<div class="alert"><div>' +
        esc(r.note) +
        "</div>" +
        (r.fix
          ? '<button id="replace"><del>' +
            esc(old) +
            "</del> " +
            icon("arrow") +
            " <b>" +
            esc(r.fix) +
            "</b> · Заменить</button>"
          : "") +
        "</div>";
      if (r.fix)
        $("replace").onclick = () => {
          $("query").setRangeText(r.fix, r.start, r.end, "select");
          input();
          $("query").focus();
        };
    }
    $("out").innerHTML =
      (r.ok
        ? '<div class="success"><strong>' +
          icon("check") +
          "Задача решена</strong><p>" +
          esc(r.note) +
          "</p>" +
          finish() +
          "</div>"
        : "") +
      (r.rows
        ? "<h2>Результат <small>Строк " +
          r.rows.length +
          "</small></h2>" +
          table(r.columns, r.rows) +
          (r.ok
            ? ""
            : '<details class="want"><summary>Сравнить с ожидаемыми строками</summary>' +
              table(
                lesson === "add"
                  ? ["id", "title"]
                  : lesson === "length"
                    ? ["name", "letters"]
                    : lesson === "label"
                      ? ["label"]
                      : lesson === "names"
                        ? ["name"]
                        : ["inner", "left", "final"].includes(lesson)
                          ? ["name", "title"]
                          : ["name", "grade"],
                r.expected,
              ) +
              "</details>")
        : "<p>Исправь запрос в редакторе и проверь ещё раз.</p>");
  } catch (e) {
    if (id === edit)
      $("out").textContent =
        e.name === "Error"
          ? e.message
          : "Сервер не ответил. Проверь подключение.";
  } finally {
    if (id === edit) $("run").disabled = false;
  }
}
function coach() {
  const key = pathKey(),
    chat = chats[key] || [];
  $("chat").innerHTML =
    chat
      .map(
        ({ q, a, sources, sql }) =>
          '<p class="question">' +
          esc(q) +
          "</p><p>" +
          (sql !== ($("query")?.value || "")
            ? "<em>К прошлой версии запроса</em><br>"
            : "") +
          esc(a) +
          "</p>" +
          (sources?.length
            ? "<details><summary>Из справочника курса</summary>" +
              sources
                .map(
                  (c) =>
                    "<p><strong>" +
                    esc(c.title) +
                    "</strong><br>" +
                    esc(c.text) +
                    "</p>",
                )
                .join("") +
              "</details>"
            : ""),
      )
      .join("") +
    (pending.has(key) ? '<p class="thinking">Qwen разбирает задачу. Ответ может занять до двух минут…</p>' : "");
  $("chat").scrollTop = $("chat").scrollHeight;
  $("send").disabled = pending.has(key);
  $("fast").disabled = pending.has(key);
}
async function ask(e) {
  e.preventDefault();
  const key = pathKey(),
    l = lessons[idx],
    message = $("message").value.trim(),
    query = $("query")?.value || "";
  if (!message || pending.has(key)) return;
  const prev = chats[key]?.at(-1);
  $("message").value = "";
  pending.add(key);
  coach();
  let reply;
  try {
    if (!ai) throw Error("offline");
    reply = await request("/coach", {
      lesson: l.id,
      engine,
      query,
      message,
      choice:
        l.options && $("work").dataset.choice !== undefined
          ? Number($("work").dataset.choice)
          : null,
      previous: prev?.sources ? (prev.q + " " + prev.a).slice(0, 550) : "",
    });
  } catch (error) {
    reply = {
      answer:
        ([401, 429].includes(error.status)
          ? error.message + " "
          : ai
            ? "Qwen не ответил. "
            : "") +
        "Подсказка курса. " +
        (l.hint || l.explain),
    };
  }
  (chats[key] ??= []).push({
    q: message,
    a: reply.answer,
    sources: reply.sources,
    sql: query,
  });
  pending.delete(key);
  if (pathKey() === key && $("chat")) coach();
}
function mountCoach(l) {
  $("work").insertAdjacentHTML(
    "beforeend",
    `<section class="panel coach"><div class="coachTitle"><h2>${icon("magic")}${ai ? "Наставник Qwen" : "Подсказки курса"}</h2><button id="fast">${l.options ? "Объясни правило" : "Разбери запрос"} ↗</button></div><div id="chat" aria-live="polite"></div>
 <form id="ask"><input id="message" aria-label="Вопрос наставнику" placeholder="${l.options ? "Как рассуждать в этой задаче?" : "Почему получился такой результат?"}" maxlength="500" required><button id="send" aria-label="Отправить вопрос">${icon("send")}</button></form>
 <small>${ai ? "Qwen получит вопрос, предыдущую реплику, задание, SQL и результат проверки. Не вводи личные данные." + (aiDaily ? " До " + aiDaily + " запросов в сутки на профиль, включая неудачные попытки." : "") : aiDaily ? "Войди в профиль, чтобы задать вопрос Qwen." : "Для чата подключи Qwen на сервере. Подсказки работают и без ключа."}</small></section>`,
  );
  $("ask").hidden = !ai;
  $("ask").onsubmit = ask;
  $("fast").onclick = (e) => {
    $("message").value = l.options
      ? "Объясни правило на похожем примере."
      : "Проверь мой запрос и объясни следующий шаг.";
    ask(e);
  };
  coach();
}
function openLesson() {
  edit++;
  diagnostic = null;
  idx = Math.max(
    0,
    lessons.findIndex((l) => l.id === location.hash.slice(1)),
  );
  const l = lessons[idx];
  $("menu").open = innerWidth > 920;
  menu();
  $("stage").innerHTML =
    '<section class="brief"><div class="eyebrow">Школьный фестиваль <span>/</span> Задание ' +
    (idx + 1) +
    " из " +
    lessons.length +
    "</div><h1>" +
    esc(l.title) +
    '</h1><p class="goal">' +
    esc(l.goal) +
    (l.options
      ? ""
      : ' <button class="jump" id="jump">К редактору ↓</button>') +
    '</p></section><div class="columns"><div class="context"><section class="panel learn"><h2>' +
    icon("book") +
    "Как это работает</h2><p>" +
    esc(l.rule) +
    "</p>" +
    (l.example ? "<pre>" + syntax(l.example) + "</pre>" : "") +
    "<p>" +
    esc(l.explain) +
    '</p></section><section class="panel data"><div id="tabs"></div><div id="dataset"></div></section></div><div id="work"></div></div>';
  showTables(l);
  if (l.options) {
    quiz(l);
    mountCoach(l);
    window.scrollTo(0, 0);
    return;
  }
  $("work").innerHTML =
    `<section class="editor"><div class="editorTitle"><strong>${icon("code")}<span>Редактор SQL</span> <small>${engines[engine]} ${esc(versions[engine] || "")}</small></strong><button id="reset">${icon("reset")}${l.starter ? "Вернуть пример" : "Очистить"}</button></div>
 <div id="issue" aria-live="polite"></div>
 <div class="surface"><pre id="numbers" aria-hidden="true"></pre><pre id="mirror" aria-hidden="true"></pre><textarea id="query" aria-label="Твой SQL-запрос" maxlength="1000" spellcheck="false" wrap="off" autocapitalize="off" autocorrect="off"></textarea></div>
 <div class="actions"><button id="hint">${icon("bulb")}Подсказка</button><button id="myCompare" title="Проверить в трёх СУБД">Сравнить</button><button id="run">${icon("play")}Проверить</button></div></section>
 <div id="hintText" hidden></div>
 <section class="panel result" id="out" aria-live="polite">${empty()}</section>
`;
  $("myCompare").onclick = () =>
    showDemo($("query").value.trim() ? "mine" : "bytes");
  $("myCompare").disabled = !backend;
  mountCoach(l);
  $("run").disabled = !live;
  if (!live)
    $("work").insertAdjacentHTML(
      "afterbegin",
      '<div class="alert">Эта СУБД недоступна. Выбери подключённую базу вверху экрана или запусти сервер DB Arena.</div>',
    );
  $("jump").onclick = () => {
    $("work").scrollIntoView({ block: "start" });
    $("query").focus({ preventScroll: true });
  };
  $("query").value = drafts[pathKey()] ?? l.starter;
  if (!l.starter) $("query").placeholder = "Напиши свой запрос…";
  paint();
  $("query").oninput = input;
  $("query").onscroll = sync;
  $("query").onkeydown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      run();
    }
  };
  $("reset").onclick = () => {
    $("query").value = l.starter;
    input();
    $("query").focus();
  };
  $("hintText").textContent = l.hint;
  $("hint").onclick = () => {
    $("hintText").hidden = !$("hintText").hidden;
  };
  $("run").onclick = run;

  window.scrollTo(0, 0);
}
async function start() {
  if (
    new URLSearchParams(location.search).has("lesson") ||
    /^#(booking|lost|deadlock|reread|phantom|skew|quiz)$/.test(location.hash)
  ) {
    location.replace("index.html" + location.search + location.hash);
    return;
  }
  $("help").onclick = () => $("guide").showModal();
  try {
    const data = await (await fetch("course.json")).json();
    sourceLessons = data.lessons;
    tables = data.tables;
  } catch {
    $("workspace").hidden = false;
    document.body.classList.remove("boot");
    $("stage").textContent = "Открой курс через локальный сервер DB Arena.";
    return;
  }
  await portal();
}
start();
