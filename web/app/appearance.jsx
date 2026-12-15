import { createContext, useContext, useEffect, useRef } from "react";
import { motion } from "motion/react";
import { Check, Settings2, Bot } from "lucide-react";
import { Modal } from "./shared";
import Telegram from "./telegram";

const palettes = {
  lagoon: { name: "Лагуна", bot: ["#00bca9", "#54ffc9", "#91ffe6"] },
  apricot: { name: "Абрикос", bot: ["#ec532e", "#ffb14d", "#ffd992"] },
  iris: { name: "Ирис", bot: ["#7961ff", "#b196ff", "#e1ccff"] },
  night: { name: "Полночь", bot: ["#3587ef", "#50caff", "#84eeff"] },
};
export const Theme = createContext("lagoon");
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
  const theme = useContext(Theme);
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
            {p.name}
            {theme === id && (
              <motion.span layoutId="themeTick">
                <Check />
              </motion.span>
            )}
          </button>
        ))}
      </div>
      <small>Выбор сохранится в этом браузере.</small>
      {guide && (
        <button className="settingsGuide" onClick={guide}>
          Как заниматься
        </button>
      )}
      {profile.user && (telegram || profile.telegram_linked) && (
        <div className="linkArea">
          <h3 className="settingsTitle">Вход через Telegram</h3>
          <p>
            {profile.telegram_linked
              ? "Профиль связан с Telegram. При отключении завершатся сеансы на других устройствах."
              : "Привяжи свой Telegram к профилю «" +
                profile.user +
                "», чтобы в следующий раз войти без пароля."}
          </p>
          <Telegram
            mode={profile.telegram_linked ? "unlink" : "link"}
            done={update}
          />
        </div>
      )}
    </Modal>
  );
}

// Keep the renderer alive when React switches between tasks in the same frame.
let figure, release;
export function Figure({ large = false }) {
  const theme = useContext(Theme),
    host = useRef(null),
    colors = useRef(palettes[theme].bot);
  useEffect(() => {
    colors.current = palettes[theme].bot;
    figure?.color(colors.current);
  }, [theme]);
  useEffect(() => {
    let active = true;
    clearTimeout(release);
    import("./bot")
      .then(({ mount }) => {
        if (!active) return;
        if (!figure) figure = mount(host.current);
        else figure.move(host.current);
        figure.color(colors.current);
      })
      .catch(() => {
        /* The inline icon also works without WebGL. */
      });
    return () => {
      active = false;
      release = setTimeout(() => {
        figure?.close();
        figure = null;
      }, 80);
    };
  }, []);
  return (
    <div
      aria-hidden="true"
      ref={host}
      className={large ? "modelStage" : "miniBot"}
    >
      <Bot className="botIcon" />
    </div>
  );
}
