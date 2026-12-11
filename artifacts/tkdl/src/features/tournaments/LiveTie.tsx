// Spectator mode (behind tournament_live, server-side): this tournament's match on the oche right now,
// with the leg score, who's throwing and the tie score over the nights. Polls only while the page is
// visible: every 4 s while a match is live, every 15 s otherwise (an unchanged answer is a tiny 304).
import { useEffect, useRef, useState } from "react";
import { Radio } from "lucide-react";

type Live = {
  tournament: { id: string; name: string; round: string; night: string | null; tie: [number, number]; nights: number; final: boolean };
  sides: [string[], string[]]; status: "prematch" | "live" | "finished";
  score: null | { mode: "x01" | "cricket"; scores: [number, number]; turn: 0 | 1; detail?: [string, string]; lastVisit?: string; checkout?: string };
  winnerSide: 0 | 1 | null;
};

export function LiveTie({ tournamentId, onFinished }: { tournamentId: string; onFinished?: () => void }) {
  const [live, setLive] = useState<Live | null>(null);
  const was = useRef<Live | null>(null);
  useEffect(() => {
    let stopped = false, timer: number | undefined;
    const poll = async () => {
      let next = 15_000;
      if (document.visibilityState === "visible") {
        try {
          const r = await fetch(`/api/tournaments/${encodeURIComponent(tournamentId)}/live`, { credentials: "include", cache: "no-cache" });
          const j = r.ok ? await r.json() : { live: null };
          if (!stopped) {
            const l: Live | null = j.live ?? null;
            if (was.current && (!l || l.status === "finished") && was.current.status === "live") onFinished?.();
            was.current = l; setLive(l);
            if (l?.status === "live") next = 4_000;
          }
        } catch { /* keep the last state */ }
      }
      if (!stopped) timer = window.setTimeout(() => void poll(), next);
    };
    void poll();
    return () => { stopped = true; if (timer) window.clearTimeout(timer); };
  }, [tournamentId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!live) return null;
  const { tournament: t, score } = live;
  const done = live.status === "finished";
  return (
    <section className={`tn-live${done ? " done" : ""}`} aria-live="polite">
      <div className="tn-live-head"><span className="tn-live-dot"><Radio size={12} /> {done ? "Just finished" : "Live now"}</span><small>{t.round}{t.night ? ` · ${t.night}` : ""}</small></div>
      <div className="tn-live-board">
        {([0, 1] as const).map(i => (
          <div key={i} className={`tn-live-side${!done && score?.turn === i ? " up" : ""}${done && live.winnerSide === i ? " won" : ""}`}>
            <b>{live.sides[i].join(" & ")}</b>
            <strong>{done ? (live.winnerSide === i ? "WON" : "") : score ? score.scores[i] : "–"}</strong>
            {!done && score?.detail?.[i] && <small>{score.detail[i]}</small>}
          </div>
        ))}
      </div>
      {!done && score?.lastVisit && <p className="tn-live-last">{score.lastVisit}{score.checkout ? ` · ${score.checkout}` : ""}</p>}
      {t.nights > 1 && <div className="tn-live-tie"><span>Tie</span><b>{t.tie[0]} – {t.tie[1]}</b><small>nights won{t.final ? " · the final" : ""}</small></div>}
    </section>
  );
}
