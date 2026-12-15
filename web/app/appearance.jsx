import { createContext, useContext, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Check, Settings2 } from "lucide-react";
import { Modal, load, store } from "./shared";
import Telegram from "./telegram";

const palettes = {
  lagoon: "Лагуна",
  apricot: "Абрикос",
  iris: "Ирис",
  night: "Полночь",
};
const figures = { metal: "Жидкий металл", keys: "Клавиши SQL" };
const Appearance = createContext(null);
export function AppearanceProvider({ theme, children }) {
  const [kind, change] = useState("metal");
  useEffect(() => {
    if (load("arena-figure") === "keys") change("keys");
  }, []);
  function pick(id) {
    change(id);
    store("arena-figure", id);
  }
  return (
    <Appearance.Provider value={{ theme, kind, pick }}>
      {children}
    </Appearance.Provider>
  );
}
function poster(kind, theme) {
  return "/assets/" + kind + "-" + theme + ".webp";
}
export function currentTheme(value) {
  return Object.hasOwn(palettes, value) ? value : "lagoon";
}
export function SettingsButton({ open }) {
  return (
    <button
      className="settingsButton"
      onClick={open}
      aria-label="Настройки"
      title="Настройки"
    >
      <Settings2 />
    </button>
  );
}
export function Settings({ close, select, telegram, profile, update, guide }) {
  const { theme, kind, pick } = useContext(Appearance);
  const mode = !profile.telegram_linked
    ? "link"
    : profile.has_password
      ? "unlink"
      : "password";
  return (
    <Modal close={close}>
      <h2>Настройки</h2>
      <h3 className="settingsTitle">Цветовая тема</h3>
      <div className="paletteGrid">
        {Object.entries(palettes).map(([id, p]) => (
          <button
            key={id}
            onClick={() => select(id)}
            aria-pressed={id === theme}
          >
            <div className="sample" data-theme={id}>
              <i />
              <i />
              <i />
            </div>
            {p}
            {theme === id && (
              <motion.span layoutId="themeTick">
                <Check />
              </motion.span>
            )}
          </button>
        ))}
      </div>
      <h3 className="settingsTitle">3D-фигура</h3>
      <div className="paletteGrid modelPicker">
        {Object.entries(figures).map(([id, name]) => (
          <button key={id} onClick={() => pick(id)} aria-pressed={id === kind}>
            <span className="thumbnail">
              <img alt="" src={poster(id, theme)} />
            </span>
            <span>{name}</span>
            {kind === id && <Check />}
          </button>
        ))}
      </div>
      <small>Тема и фигура сохранятся в этом браузере.</small>
      {guide && (
        <button className="settingsGuide" onClick={guide}>
          Как заниматься
        </button>
      )}
      {profile.user && (telegram || profile.telegram_linked) && (
        <div className="linkArea">
          <h3 className="settingsTitle">Вход через Telegram</h3>
          <p>
            {mode === "password"
              ? "Твой логин — «" +
                profile.user +
                "». Для входа без Telegram задай пароль и подтверди его тем же аккаунтом Telegram. Остальные сеансы завершатся."
              : profile.telegram_linked
                ? "Профиль связан с Telegram. При отключении завершатся сеансы на других устройствах."
                : "Привяжи свой Telegram к профилю «" +
                  profile.user +
                  "», чтобы в следующий раз войти без пароля."}
          </p>
          {telegram || mode === "unlink" ? (
            <Telegram key={mode} mode={mode} done={update} />
          ) : (
            <small>Подтверждение в Telegram временно недоступно.</small>
          )}
        </div>
      )}
    </Modal>
  );
}

// A lesson switch remounts this component, but can reuse the same GL context.
let figure, release;
export function Figure({ large = false }) {
  const { theme, kind } = useContext(Appearance);
  const host = useRef(null);
  const [interactive, ready] = useState(false);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let generation = 0;
    function detach() {
      generation++;
      figure?.detach();
      clearTimeout(release);
      release = setTimeout(() => {
        figure?.close();
        figure = null;
      }, 120);
    }
    function sync() {
      const version = ++generation;
      ready(false);
      if (media.matches) {
        detach();
        return;
      }
      clearTimeout(release);
      import("./figures")
        .then(({ makeFigure }) => {
          if (version !== generation) return;
          figure ??= makeFigure();
          figure?.attach(host.current, kind, theme, ready);
        })
        .catch(() => {
          /* The static render remains visible when WebGL is unavailable. */
        });
    }
    sync();
    media.addEventListener("change", sync);
    return () => {
      media.removeEventListener("change", sync);
      detach();
    };
  }, [kind, theme]);
  return (
    <button
      type="button"
      className={large ? "modelStage" : "miniFigure"}
      ref={host}
      disabled={!interactive}
      aria-label={
        !interactive
          ? figures[kind]
          : kind === "metal"
            ? "Повернуть фигуру «Жидкий металл»"
            : "Нажать клавиши SQL и Enter"
      }
    >
      <img alt="" src={poster(kind, theme)} />
    </button>
  );
}
