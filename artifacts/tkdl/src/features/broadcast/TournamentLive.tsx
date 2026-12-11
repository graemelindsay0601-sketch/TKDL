// TKDL LIVE: tournament spectator mode (behind tournament_live, server-side). A slim live strip while a
// tournament match is on the oche (round, night, leg score, tie score), and a one-off champion takeover
// after a final, shown once per browser and dismissed with a tap.
import { useEffect, useState } from "react";
import { Radio, Crown } from "lucide-react";
import type { LiveTournament } from "./types";
import "./tournament-live.css";

export function TournamentLiveStrip({ data }: { data: LiveTournament | null | undefined }) {
  const l = data?.live;
  if (!l) return null;
  const t = l.tournament, done = l.status === "finished";
  return (
    <div className={`lv-tn${done ? " done" : ""}`} role="status" aria-live="polite">
      <span className="lv-tn-k"><Radio size={12} />{done ? "RESULT" : "LIVE"}</span>
      <span className="lv-tn-t">{t.name}<em>{t.round}{t.night ? ` · ${t.night}` : ""}</em></span>
      <span className="lv-tn-s">
        {([0, 1] as const).map(i => (
          <span key={i} className={`${!done && l.score?.turn === i ? "up" : ""}${done && l.winnerSide === i ? " won" : ""}`}>
            <b>{l.sides[i].join(" & ")}</b><i>{done ? (l.winnerSide === i ? "WON" : "") : l.score ? l.score.scores[i] : ""}</i>
          </span>
        ))}
      </span>
      {t.nights > 1 && <span className="lv-tn-tie">TIE <b>{t.tie[0]}–{t.tie[1]}</b></span>}
    </div>
  );
}

const SEEN = "tkdl.live.champion.seen";
const art = (s: string) => (/christmas|xmas|festive|santa|new year/i.test(s) ? "/achievements-v2/seal-snow.webp" : "/achievements-v2/seal-trophy.webp");

export function TournamentChampionTakeover({ data }: { data: LiveTournament | null | undefined }) {
  const c = data?.champion;
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!c) return;
    let seen: string[] = [];
    try { seen = JSON.parse(localStorage.getItem(SEEN) ?? "[]"); } catch { /* blocked storage: show it */ }
    if (seen.includes(c.tournamentId)) return;
    setShow(true);
    try { localStorage.setItem(SEEN, JSON.stringify([...seen, c.tournamentId].slice(-20))); } catch { /* ignore */ }
    const t = window.setTimeout(() => setShow(false), 14_000);
    return () => window.clearTimeout(t);
  }, [c?.tournamentId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c || !show) return null;
  const [a, b] = (c.score ?? "").split("-").map(Number);
  return (
    <div className="lv-champ" onClick={() => setShow(false)} role="dialog" aria-label={`${c.tournament} champion: ${c.name}`}>
      <div className="lv-champ-rays" aria-hidden />
      <div className="lv-champ-confetti" aria-hidden>{Array.from({ length: 36 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 12) * 0.25}s` }} />)}</div>
      <div className="lv-champ-in">
        <img src={art(`${c.trophy} ${c.tournament}`)} alt="" />
        <div className="lv-champ-k"><Crown size={14} /> {c.tournament} · Champion</div>
        <h1>{c.name}</h1>
        {c.runnerUp && <p>Beat {c.runnerUp} in the final{Number.isFinite(a) && Number.isFinite(b) ? ` · ${Math.max(a, b)}–${Math.min(a, b)}` : ""}</p>}
        <div className="lv-champ-t">{c.trophy}</div>
        <small>Tap to carry on watching</small>
      </div>
    </div>
  );
}
