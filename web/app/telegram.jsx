import { useEffect, useRef, useState } from "react";
import { Send, Unlink } from "lucide-react";
import { api, Busy } from "./shared";

let sdk;
function loadLogin() {
  if (window.Telegram?.Login?.auth) return Promise.resolve();
  if (!sdk)
    sdk = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/api/telegram/sdk.js";
      script.async = true;
      const fail = () => {
        sdk = undefined;
        script.remove();
        reject(Error("Не удалось загрузить Telegram. Проверь подключение."));
      };
      const timer = setTimeout(fail, 10000);
      script.onload = () => {
        clearTimeout(timer);
        if (window.Telegram?.Login?.auth) resolve();
        else fail();
      };
      script.onerror = () => {
        clearTimeout(timer);
        fail();
      };
      document.head.append(script);
    });
  return sdk;
}

export default function Telegram({ mode, done, engine, disabled, onBusy }) {
  const [busy, wait] = useState(false),
    [password, secret] = useState(""),
    [error, fail] = useState(""),
    [ticket, setTicket] = useState(null);
  const unlink = mode === "unlink",
    access = mode === "access",
    creating = mode === "password",
    active = useRef(false),
    alive = useRef(false),
    generation = useRef(0);
  const [retry, again] = useState(0);
  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    setTicket(null);
    active.current = false;
    onBusy?.(false);
    wait(false);
    if (!unlink)
      Promise.all([api("telegram/prepare", { mode }), loadLogin()])
        .then(([data]) => {
          if (!cancelled) setTicket({ ...data, until: Date.now() + 240000 });
        })
        .catch((e) => {
          if (!cancelled) fail(e.message);
        });
    return () => {
      generation.current++;
      alive.current = false;
      cancelled = true;
    };
  }, [mode, retry, unlink]);
  async function send() {
    if (active.current || disabled) return;
    fail("");
    if (!unlink && (!ticket || Date.now() > ticket.until)) {
      again((i) => i + 1);
      return;
    }
    const version = generation.current;
    active.current = true;
    onBusy?.(true);
    wait(true);
    try {
      if (unlink) {
        const result = await api("telegram/unlink", { password });
        if (alive.current) done(result);
        return;
      }
      const result = await new Promise((resolve) => {
        const timeout = setTimeout(
          () => resolve(null),
          Math.max(1000, ticket.until - Date.now() + 50000),
        );
        window.Telegram.Login.auth(
          {
            client_id: Number(ticket.client_id),
            nonce: ticket.nonce,
            lang: "ru",
            scope: "openid",
          },
          (result) => {
            clearTimeout(timeout);
            resolve(result);
          },
        );
      });
      if (!alive.current || version !== generation.current) return;
      if (!result?.id_token)
        throw Error("Вход отменён. Разреши всплывающие окна и попробуй снова.");
      setTicket(null);
      const account = await api("telegram/finish", {
        mode,
        nonce: ticket.nonce,
        id_token: result.id_token,
        ...(access ? { engine } : { password }),
      });
      if (alive.current) done(account);
    } catch (e) {
      if (alive.current && version === generation.current) {
        fail(e.message);
        if (!unlink && ticket) again((i) => i + 1);
      }
    } finally {
      if (alive.current && version === generation.current) {
        active.current = false;
        onBusy?.(false);
        wait(false);
      }
    }
  }
  const preparing = !unlink && !ticket && !error;
  return (
    <div className="tgAction">
      {!access && (
        <label>
          {creating ? "Новый пароль DB Arena" : "Пароль DB Arena"}
          <input
            type="password"
            autoComplete={creating ? "new-password" : "current-password"}
            minLength={8}
            maxLength={128}
            placeholder={
              creating ? "Минимум 8 символов" : "Введи пароль профиля"
            }
            disabled={busy}
            value={password}
            onChange={(e) => secret(e.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        className="secondary telegram"
        onClick={send}
        disabled={
          disabled ||
          busy ||
          preparing ||
          (!access && (password.length < 8 || !password.trim()))
        }
      >
        {busy || preparing ? <Busy /> : unlink ? <Unlink /> : <Send />}
        {unlink
          ? "Отвязать Telegram"
          : error && !ticket
            ? "Подготовить повторный вход"
            : mode === "link"
              ? "Привязать Telegram"
              : creating
                ? "Подтвердить в Telegram"
                : "Продолжить с Telegram"}
      </button>
      {busy && ticket && (
        <small>
          Подтверди вход в окне Telegram. Если оно не появилось, разреши
          всплывающие окна.{" "}
          <button onClick={() => again((i) => i + 1)}>Начать заново</button>
        </small>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
