"use strict";

const lessonKey = "db-arena-intro-v2";
let lesson = null;

function shouldStartLesson() {
  const url = new URL(location.href);
  if (url.searchParams.get("lesson") === "1") {
    url.searchParams.delete("lesson");
    try {
      history.replaceState(null, "", url);
    } catch {}
    return true;
  }
  if (location.hash && location.hash !== "#booking") return false;
  try {
    return !localStorage.getItem(lessonKey);
  } catch {
    return true;
  }
}

function startLesson() {
  stop();
  lesson = { step: 1, guess: null, runs: {}, waiting: false, error: false };
  render();
  window.scrollTo(0, 0);
}

function rememberLesson() {
  try {
    localStorage.setItem(lessonKey, "seen");
  } catch {}
}

function leaveLesson(openRun = false) {
  const run = lesson.runs.reverse || lesson.runs.fixed;
  lesson = null;
  rememberLesson();
  if (openRun) {
    enterCase("booking");
    reset(run.variant, run.order);
    state.run = run;
    move(run.events.length);
  } else {
    render();
  }
  window.scrollTo(0, 0);
}

function bookingVisual(rows) {
  function team(who) {
    const booked = rows?.some((row) => row[1] === who);
    return `<div class="learner team-${who}"><b>${who}</b><strong>Команда ${who}</strong>
      <span>${!rows ? "Хочет записаться" : booked ? "Записана" : "Место занято"}</span></div>`;
  }
  return `<div class="booking-scene">
    ${team("A")}
    <div class="appointment">${icon("booking")}<strong>Место № 7</strong>
    <span>${!rows ? "Свободно" : rows.length === 1 ? "1 бронь" : rows.length + " брони"}</span></div>
    ${team("B")}
  </div>`;
}

// Show only the observations available at the point where the learner decides.
function timeline(run, stopAfter = run.events.length) {
  const items = run.events.slice(0, stopAfter).map((event) => {
    const who = esc(event.who);
    let action;
    if (event.kind === "query") {
      const occupied = event.rows.some(([slot]) => slot === 7);
      action = `Проверяет список. <b>${occupied ? "Место занято" : "Место свободно"}</b>.`;
    } else if (
      event.kind === "commit" &&
      event.rows.some((row) => row[1] === event.who)
    ) {
      action = "Сохраняет бронь. Теперь она видна другим.";
    } else return "";
    return `<li><span class="actor team-${who}">${who}</span><span>${action}</span></li>`;
  });
  return `<ol class="timeline" aria-label="Действия команд по порядку">${items.join("")}</ol>`;
}

const lessonRuns = {
  example: { variant: 0, order: "serial", step: 2 },
  together: { variant: 0, order: "ab", step: 3 },
  pair: { variant: 1, order: "ab", step: 4 },
  fixed: { variant: 2, order: "ab", step: 5 },
  reverse: { variant: 2, order: "ba", step: 5 },
};

function lessonBody() {
  const { step, guess, runs, waiting, error } = lesson;
  const disabled = waiting ? "disabled" : "";
  const guesses = ["Одна", "Две", "Ни одной"];
  const runButton = (key, label, cls = "btn primary") =>
    button(
      "lesson-run",
      waiting === key ? "Проверяем…" : label + icon("arrow"),
      cls,
      `data-run="${key}" ${disabled}`,
    );
  let title, description, body;
  if (step === 1) {
    title = "Одно место на двоих";
    description =
      "Команды A и B хотят занять последнее место на занятии. Разберёмся, как избежать двойной брони.";
    body = `${bookingVisual()}
      <h2>Как работает запись</h2>
      <p>База данных здесь — общий список броней. В начале список пуст.</p>
      <ol class="instructions">
        <li><b>Проверить.</b> Команда ищет в списке бронь на место № 7. Сам просмотр место не занимает.</li>
        <li><b>Добавить.</b> Если место было свободно, команда добавляет бронь. Если занято, останавливается.</li>
        <li><b>Сохранить.</b> Только теперь другие видят бронь. В первом опыте база разрешает повторы.</li>
      </ol>
      ${runButton("example", "Посмотреть пример")}`;
  } else if (step === 2) {
    title = "Сначала A, потом B";
    description =
      "Команда B ждёт, пока A закончит запись. Проследи за списком сверху вниз.";
    const example = runs.example;
    body = `${timeline(example)}
      <h2>В списке одна бронь</h2>
      <p>B увидела запись A и остановилась. Важно, что A успела <b>сохранить</b> бронь до проверки B.</p>
      <div class="lesson-note">Теперь изменим только порядок. Пусть B проверит список до того, как A сохранит бронь.</div>
      ${runButton("together", "Сравнить с одновременной записью")}`;
  } else if (step === 3) {
    title = "Что видят команды?";
    description =
      "Начинаем с пустого списка. Ни одна команда пока не сохранила бронь. Вот первые два шага.";
    body = `${timeline(runs.together, 2)}
      <div class="lesson-note"><b>Пауза перед записью.</b> Каждая команда действует по результату своей проверки. Повторной проверки нет. Список разрешает несколько записей на один номер.</div>
      <h2>Сколько броней появится в списке?</h2>
      ${choices(guesses, "lesson-guess", guess)}
      ${guess !== null ? button("lesson-reveal", "Проверить прогноз" + icon("arrow"), "btn primary") : ""}
      ${button("lesson-example", "Ещё раз посмотреть пример по очереди", "skip")}`;
  } else if (step === 4) {
    const run = runs.pair || runs.together;
    const rows = run.events.at(-1).rows;
    const feedback = [
      "Ты выбрал одну бронь. Так было по очереди. Теперь B тоже увидела свободное место и успела записаться.",
      "Верно. Обе команды увидели свободное место и каждая сохранила свою бронь.",
      "Ты ожидал, что список останется пустым. Но каждая команда увидела свободное место и добавила свою бронь.",
    ];
    title = "Две брони на одно место";
    description = runs.pair
      ? "Посмотри, что повторяется в этих записях."
      : feedback[guess];
    body = `${table(["Номер места", "Команда"], rows)}
      ${runs.pair ? '<p class="try-again" role="status">Снова две брони. Пары «7 и A» и «7 и B» разные. Совпадает только номер места.</p>' : "<p>По очереди получилась одна бронь, а здесь две. Когда результат зависит от порядка действий, это называют <b>гонкой</b>.</p>"}
      <h2>Как запретить двойную бронь?</h2>
      <p>База может отклонить новую бронь, если совпадают все выбранные данные. Что повторяется в обеих строках?</p>
      <div class="rules">
      ${runButton("pair", "И номер места, и команда", "btn")}
      ${runButton("fixed", "Только номер места", "btn")}
      </div>`;
  } else {
    const run = runs.reverse || runs.fixed;
    const rows = run.events.at(-1).rows;
    title = "Одна бронь даже при двух попытках";
    description =
      "Обе команды снова увидели свободное место. Теперь при добавлении брони база сама проверяет номер места. Повторить его нельзя.";
    body = `${bookingVisual(rows)}
      <h2>Место получила команда ${esc(rows[0][1])}</h2>
      ${
        runs.reverse
          ? "<p>Теперь B сохранила бронь первой. Команда изменилась, а количество броней осталось тем же. В лаборатории это правило называется «Уникальный слот».</p>"
          : `<p>A успела записаться первой. Когда B попыталась добавить тот же номер 7, база отклонила вторую бронь. Такое правило называется «Уникальный слот».</p>
        ${runButton("reverse", "Поменять команды местами")}`
      }
      <p>В лаборатории нажми на <b>шаг 5 · INSERT</b>. Это попытка добавить запись. Посмотри, сколько строк добавилось.</p>
      ${button("lesson-open", "Открыть опыт в лаборатории" + icon("arrow"), runs.reverse ? "btn primary" : "btn", disabled)}`;
  }
  return `<div class="lesson-top"><span>Первый опыт · Шаг ${step} из 5</span>
      ${button("lesson-skip", step === 5 ? "Закрыть" : "Пропустить обучение", "skip")}</div>
    <div class="progress">${[1, 2, 3, 4, 5].map((n) => `<span class="${n <= step ? "filled" : ""}"></span>`).join("")}</div>
    <h1 tabindex="-1">${title}</h1><p>${description}</p>
    <div class="lesson-action" aria-busy="${!!waiting}">${body}</div>
    ${error ? '<p class="try-again" role="alert">Опыт не запустился. Проверь подключение к стенду и повтори действие. Начинать заново не нужно.</p>' : ""}
    <small>${archiveMode ? "Ты смотришь сохранённые опыты PostgreSQL." : "Это учебная база. Настоящих записей у наставника не будет."}</small>`;
}

function drawLesson(focus = false) {
  el("main").innerHTML =
    `<section class="lesson panel">${lessonBody()}</section>`;
  if (focus) {
    el("main").querySelector("h1").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

async function lessonAction(action, data) {
  if (action === "lesson-skip") return leaveLesson();
  if (lesson.waiting) return;
  if (action === "lesson-open") return leaveLesson(true);
  if (action === "lesson-guess") {
    lesson.guess = Number(data.n);
    drawLesson();
    el("main").querySelector(".picked").focus({ preventScroll: true });
    return;
  }
  if (action === "lesson-example" || action === "lesson-reveal") {
    lesson.step = action === "lesson-example" ? 2 : 4;
    drawLesson(true);
    return;
  }
  const current = lesson;
  const key = data.run;
  const { variant, order, step } = lessonRuns[key];
  current.waiting = key;
  current.error = false;
  drawLesson();
  try {
    // When revisiting the example, resume the same two checks and prediction.
    const run =
      (key === "together" && current.runs.together) ||
      (await requestRun({ case: "booking", variant, order }));
    if (lesson !== current) return;
    current.runs[key] = run;
    current.step = step;
    if (step === 5 && run.passed) {
      rememberLesson();
      save("booking");
    }
  } catch {
    current.error = true;
  } finally {
    current.waiting = false;
    if (lesson === current) drawLesson(!current.error);
  }
}
