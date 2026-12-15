"use strict";

// Keep the learner's ordinary lab state intact until they open the final run.
const lessonKey = "db-arena-intro-v1";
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
  lesson = { step: 1, guess: null, run: null, waiting: false, error: false };
  render();
  window.scrollTo(0, 0);
}

function rememberLesson() {
  try {
    localStorage.setItem(lessonKey, "seen");
  } catch {}
}

function leaveLesson(openRun = false) {
  const run = lesson.run;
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

function bookingVisual(run) {
  const rows = run?.events.at(-1).rows;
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

function lessonBody() {
  const { step, guess, run, waiting, error } = lesson;
  const disabled = waiting ? "disabled" : "";
  const guesses = ["Одна", "Две", "Ни одной"];
  const runButton = (variant, label) =>
    button(
      "lesson-run",
      waiting ? "Проверяем…" : label + icon("arrow"),
      "btn primary",
      `data-n="${variant}" ${disabled}`,
    );
  let title, description, body;
  if (step === 1) {
    title = "Одно место на двоих";
    description =
      "У наставника осталось одно место на занятии. Две команды одновременно нажали «Записаться». Узнай, почему обе команды могут получить одно место и как это предотвратить.";
    body = `<h2>Сколько команд получат подтверждение?</h2>
      <p>Пока каждая команда просто проверяет, свободно ли место, и записывается. Выбери свой прогноз. Ошибиться можно.</p>
      ${choices(guesses, "lesson-guess", guess)}
      ${guess !== null ? runButton(0, archiveMode ? "Посмотреть запись" : "Проверить прогноз") : ""}`;
  } else if (step === 2) {
    title = "Одно место забронировали дважды";
    description =
      "База данных — это общий список записей. Посмотри, в каком порядке команды проверяли и меняли этот список.";
    body = `<h2>${guess === run.answer ? "Прогноз верный!" : "Твой прогноз — «" + guesses[guess] + "»."} Подтверждение получили обе команды.</h2>
      <ol class="instructions">
        <li>Команда A проверила список. Место свободно.</li>
        <li>Команда B проверила его <b>до того, как A записалась</b>. Место всё ещё свободно.</li>
        <li>Сначала A сохранила бронь, затем B. В списке оказалось две записи на одно место.</li>
      </ol>
      ${button("lesson-rule", "Как это исправить?" + icon("arrow"), "btn primary")}`;
  } else if (step === 3) {
    title = "Какое правило поможет?";
    description =
      "Обе команды по-прежнему видят свободное место. Теперь база будет проверять правило ещё раз в момент записи.";
    body = `<h2>Что запретить базе данных?</h2>
      ${run.variant === 1 ? '<p class="try-again" role="status">Снова две брони. Команды разные, и каждая записалась только один раз. Попробуй ограничить число броней самого места.</p>' : ""}
      <div class="rules">
      ${button("lesson-run", "Одной команде записываться дважды" + icon("arrow"), "btn", `data-n="1" ${disabled}`)}
      ${button("lesson-run", "Бронировать одно место дважды" + icon("arrow"), "btn", `data-n="2" ${disabled}`)}
      </div>${waiting ? '<p role="status">Проверяем правило…</p>' : ""}`;
  } else {
    const winner = run.events.at(-1).rows[0][1];
    title = "Получилось! Осталась одна бронь";
    description =
      "Теперь база принимает первую запись на место № 7 и отклоняет вторую. В лаборатории это правило называется «Уникальный слот».";
    body = `<h2>Место получила команда ${esc(winner)}</h2>
      <p>${run.order === "ab" ? "А если первой запишется B? Поменяй порядок и проверь, останется ли бронь одна." : "Теперь первой была B. Место получила другая команда, а бронь по-прежнему одна."}</p>
      ${run.order === "ab" ? runButton(2, "Дать B записаться первой") : ""}
      <p>Открой результат в лаборатории. Там можно нажать на любой шаг и увидеть SQL — команды, которые приложение отправляет базе данных.</p>
      ${button("lesson-open", "Открыть результат в лаборатории" + icon("arrow"), run.order === "ab" ? "btn" : "btn primary", disabled)}`;
  }
  return `<div class="lesson-top"><span>Первый опыт · Шаг ${step} из 4</span>
      ${button("lesson-skip", step === 4 ? "Закрыть" : "Пропустить обучение", "skip")}</div>
    <div class="progress">${[1, 2, 3, 4].map((n) => `<span class="${n <= step ? "filled" : ""}"></span>`).join("")}</div>
    <h1 tabindex="-1">${title}</h1><p>${description}</p>
    ${bookingVisual(run)}
    <div class="lesson-action" aria-busy="${waiting}">${body}</div>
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

async function lessonAction(action, n) {
  if (action === "lesson-skip") return leaveLesson();
  if (lesson.waiting) return;
  if (action === "lesson-open") return leaveLesson(true);
  if (action === "lesson-guess") {
    lesson.guess = n;
    drawLesson();
    el("main").querySelector(".picked").focus({ preventScroll: true });
    return;
  }
  if (action === "lesson-rule") {
    lesson.step = 3;
    drawLesson(true);
    return;
  }
  const current = lesson;
  const order = current.step === 4 ? "ba" : "ab";
  current.waiting = true;
  current.error = false;
  drawLesson();
  try {
    const run = await requestRun({ case: "booking", variant: n, order });
    if (lesson !== current) return;
    current.run = run;
    current.step = n === 0 ? 2 : n === 1 ? 3 : 4;
    if (run.passed) {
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
