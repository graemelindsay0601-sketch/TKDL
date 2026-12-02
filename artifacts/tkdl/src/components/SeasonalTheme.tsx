import { useEffect, useMemo, type ReactNode } from "react";
import "./seasonal.css";

/** Seasonal touches by London date: a premium trim under the header (fairy lights at Christmas, tartan for Burns,
 *  a saltire for St Andrew's...), a soft glow, a badge on the Hub and, for some, gentle animated art (snowflakes,
 *  bats, fireworks, hearts). Purely decorative: nothing changes how the app works, and the motion switches off for
 *  reduced motion. */
export type SeasonFx = "snow" | "bats" | "fireworks" | "hearts";
export type SeasonTheme = { key: string; label: string; colors: string[]; particles?: SeasonFx };
const LONDON = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "numeric", day: "numeric" });
export function themeFor(d: Date): SeasonTheme | null {
  const p = Object.fromEntries(LONDON.formatToParts(d).map(x => [x.type, Number(x.value)])), m = p.month, day = p.day;
  if (m === 10 && day >= 25) return { key: "halloween", label: "Halloween week", colors: ["#ff7a1a", "#8b2cff"], particles: "bats" };
  if (m === 11 && day >= 24) return { key: "st-andrews", label: "St Andrew's week", colors: ["#0065bd", "#ffffff"] };
  if (m === 12 && day <= 26) return { key: "christmas", label: "Festive season", colors: ["#d4202c", "#1f8a4c", "#ffd24a"], particles: "snow" };
  if ((m === 12 && day >= 27) || (m === 1 && day <= 2)) return { key: "hogmanay", label: "Hogmanay", colors: ["#ffd24a", "#ff5c93", "#4fa8ff"], particles: "fireworks" };
  if (m === 1 && day >= 20 && day <= 26) return { key: "burns", label: "Burns week", colors: ["#1b5e3a", "#c8102e", "#0b3d91", "#ffd24a"] };
  if (m === 2 && day >= 10 && day <= 14) return { key: "valentines", label: "Valentine's week", colors: ["#ff3d7f", "#ffb3c9"], particles: "hearts" };
  return null;
}
/** `tkdl:season-preview` (a date, e.g. 2026-12-20) in localStorage previews another time of year on this device. */
const today = () => { try { const p = localStorage.getItem("tkdl:season-preview"); if (p && !Number.isNaN(Date.parse(p))) return new Date(p); } catch { /* storage blocked */ } return new Date(); };
export const useSeasonTheme = () => useMemo(() => themeFor(today()), []);

// ── Art ──────────────────────────────────────────────────────────────────────

const ICONS: Record<string, ReactNode> = {
  christmas: <svg viewBox="-12 -12 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">{[0, 60, 120, 180, 240, 300].map(a => <path key={a} transform={`rotate(${a})`} d="M0 0V-10M0-6l-2.6-2.6M0-6l2.6-2.6" />)}</svg>,
  hogmanay: <svg viewBox="-12 -12 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">{[0, 45, 90, 135, 180, 225, 270, 315].map(a => <path key={a} transform={`rotate(${a})`} d="M0-4V-10" />)}<circle r="1.8" fill="currentColor" stroke="none" /></svg>,
  halloween: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 6c-1-2 0-3.5 1.5-4l.6 1.2C13 3.6 12.8 4.6 13.3 6 17.6 5.6 21 8.7 21 13.5S17 21 12 21 3 18.3 3 13.5 6.4 5.6 10.7 6z" /><path d="M8 12l1.6-1.6L11 12zM13 12l1.4-1.6L16 12zM8 15.5c1.3 1.2 2.6 1.6 4 1.6s2.7-.4 4-1.6l-1.3.3-.7-.8-1 .9-1-.9-1 .9-1-.9-.7.8z" fill="#1a0a00" /></svg>,
  valentines: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-9.4-9.3C1.2 8.2 3.3 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.7 0 5.8 3.7 4.4 7.2C19.5 16.4 12 21 12 21z" /></svg>,
  "st-andrews": <svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2.5" fill="#0065bd" /><path d="M3.5 6.5l17 11M20.5 6.5l-17 11" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /></svg>,
  burns: <svg viewBox="0 0 24 24"><path d="M12 23v-8.5" stroke="#9be3b0" strokeWidth="1.8" strokeLinecap="round" /><path d="M12 19c-2.5-.2-4.6-1.6-5.6-3.6 2.2-.3 4.3.6 5.6 2.2M12 19c2.5-.2 4.6-1.6 5.6-3.6-2.2-.3-4.3.6-5.6 2.2" fill="#9be3b0" /><ellipse cx="12" cy="12" rx="4.2" ry="3.4" fill="#cfe9d6" /><path d="M9 10.5l6 3M15 10.5l-6 3" stroke="#3b8a5c" strokeWidth=".9" /><path d="M7.6 9.6L6.4 3.8l2.9 4.1L10 2.4l1.3 5.3L12 1.6l.7 6.1L14 2.4l.7 5.5 2.9-4.1-1.2 5.8z" fill="#c084fc" /></svg>,
};

/** Spread n items evenly-but-irregularly across 0–100 (stable between renders). */
const spread = (i: number, n: number, salt: number) => ((i * 100) / n + ((i * 61 + salt * 17) % 9)) % 100;

function Particles({ kind, colors }: { kind: SeasonFx; colors: string[] }) {
  if (kind === "snow") return <>{Array.from({ length: 18 }, (_, i) => <i key={i} className="ps-snow" style={{ left: `${(i * 37) % 100}%`, animationDelay: `-${(i * 1.7) % 12}s`, animationDuration: `${10 + (i % 5) * 3}s` }} />)}</>;
  if (kind === "hearts") return <>{Array.from({ length: 12 }, (_, i) => <i key={i} className="ps-heart" style={{ left: `${spread(i, 12, 3)}%`, animationDelay: `-${(i * 2.3) % 14}s`, animationDuration: `${12 + (i % 4) * 3}s`, ["--c" as string]: colors[i % colors.length] }} />)}</>;
  if (kind === "bats") return <>
    {Array.from({ length: 5 }, (_, i) => <i key={`b${i}`} className={`ps-bat${i % 2 ? " rev" : ""}`} style={{ top: `${12 + i * 15}%`, animationDelay: `-${i * 4.7}s`, animationDuration: `${16 + i * 3}s` }}><b /></i>)}
    {Array.from({ length: 14 }, (_, i) => <i key={`e${i}`} className="ps-ember" style={{ left: `${spread(i, 14, 7)}%`, animationDelay: `-${(i * 1.3) % 9}s`, animationDuration: `${7 + (i % 4) * 2}s`, ["--c" as string]: colors[i % colors.length] }} />)}
  </>;
  // Fireworks: a few bursts high up that bloom and fade in turn, with gold glitter drifting down.
  return <>
    {[[18, 14], [74, 10], [46, 22], [86, 30], [10, 34]].map(([x, y], i) => <i key={`f${i}`} className="ps-burst" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 1.3}s`, ["--c" as string]: colors[i % colors.length] }} />)}
    {Array.from({ length: 14 }, (_, i) => <i key={`g${i}`} className="ps-glitter" style={{ left: `${spread(i, 14, 5)}%`, animationDelay: `-${(i * 1.9) % 13}s`, animationDuration: `${11 + (i % 4) * 3}s` }} />)}
  </>;
}

/** The trim under the header: fairy lights at Christmas, a pattern or a shimmering gradient otherwise. */
function Trim({ t }: { t: SeasonTheme }) {
  if (t.key === "christmas") {
    const bulbs = ["#ff3b3b", "#2fd36b", "#ffd24a", "#4fa8ff"];
    return (
      <div className="pm-season-strip lights" aria-hidden>
        <div className="sl-wire" />
        {Array.from({ length: 40 }, (_, i) => <i key={i} style={{ left: `${(i + 0.5) * 2.5}%`, ["--c" as string]: bulbs[i % bulbs.length], animationDelay: `-${(i * 0.37) % 2.4}s` }} />)}
      </div>
    );
  }
  const bg = t.key === "burns"
    ? `repeating-linear-gradient(90deg, ${t.colors[0]} 0 14px, ${t.colors[1]} 14px 18px, ${t.colors[2]} 18px 30px, ${t.colors[3]} 30px 32px)`
    : t.key === "st-andrews"
      ? "repeating-linear-gradient(60deg, #0065bd 0 9px, #fff 9px 11px, #0065bd 11px 20px)"
      : `linear-gradient(90deg, ${t.colors.join(", ")}, ${t.colors[0]})`;
  return <div className={`pm-season-strip shimmer ${t.key}`} style={{ background: bg }} aria-hidden />;
}

export function SeasonalTheme() {
  const t = useSeasonTheme();
  useEffect(() => {
    if (!t) return;
    document.body.classList.add(`season-${t.key}`);
    return () => document.body.classList.remove(`season-${t.key}`);
  }, [t]);
  if (!t) return null;
  return (
    <>
      <Trim t={t} />
      <div className={`pm-season-fx ${t.key}`} style={{ ["--s1" as string]: t.colors[0], ["--s2" as string]: t.colors[1] ?? t.colors[0] }} aria-hidden>
        {t.particles && <Particles kind={t.particles} colors={t.colors} />}
      </div>
    </>
  );
}

/** The badge for the Hub hero: an icon medallion, the season's name and a slow shine. */
export function SeasonBadge() {
  const t = useSeasonTheme();
  if (!t) return null;
  return (
    <span className={`pm-season-badge ${t.key}`} style={{ ["--s1" as string]: t.colors[0], ["--s2" as string]: t.colors[1] ?? t.colors[0], ["--s3" as string]: t.colors[2] ?? t.colors[0] }}>
      <span className="sb-ico">{ICONS[t.key]}</span>
      <span className="sb-txt">{t.label}</span>
    </span>
  );
}
