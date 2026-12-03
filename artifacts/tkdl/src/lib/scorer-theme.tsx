// Scorer light/dark mode. One setting for every new-style scorer (X01, Cricket and the party
// games), kept on this device. Dark stays the default; light is for bright rooms and tablets.
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import "./scorer-light.css";
import "./scorer-tablet.css";

const KEY = "tkdl:scorer-theme";
const EVENT = "tkdl:scorer-theme";
export type ScorerTheme = "dark" | "light";

export function readScorerTheme(): ScorerTheme {
  try { return localStorage.getItem(KEY) === "light" ? "light" : "dark"; } catch { return "dark"; }
}

export function useScorerTheme() {
  const [theme, setTheme] = useState<ScorerTheme>(readScorerTheme);
  useEffect(() => {
    const sync = () => setTheme(readScorerTheme());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const toggle = () => {
    const next: ScorerTheme = theme === "light" ? "dark" : "light";
    try { localStorage.setItem(KEY, next); } catch { /* private mode: this match only */ }
    setTheme(next);
    window.dispatchEvent(new Event(EVENT));
  };
  return { theme, light: theme === "light", toggle, cls: theme === "light" ? " mx-light" : "", label: theme === "light" ? "Dark mode" : "Light mode" };
}

/** Sun/moon button for the scorer header. */
export function ThemeButton({ t }: { t: ReturnType<typeof useScorerTheme> }) {
  return (
    <button className="mx-icon mx-theme" aria-label={t.label} title={t.label} onClick={t.toggle}>
      {t.light ? <Moon size={19} /> : <Sun size={19} />}
    </button>
  );
}
