import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import "./base.css";
import "./auth.css";
import "./club.css";
import "./game.css";
import "./appearance.css";
export const metadata = {
  title: "DB Arena · Основы SQL",
  description:
    "Научись выбирать данные из таблиц, задай вопрос наставнику и сыграй с друзьями.",
  icons: { icon: "/assets/logo.svg" },
};
export default function Layout({ children }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
