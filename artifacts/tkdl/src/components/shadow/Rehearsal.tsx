// Rehearsal: before a real league match, race one leg against your opponent's Shadow. Once the real
// match between you is played (within a week), the rehearsal is linked to it and compared.
// Shown only when the shadow_rehearsal switch is on for this session (admin preview first).
import { useEffect, useState } from "react";
import { Drama, Timer } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { MatchLink } from "@/components/MatchLink";
import { GhostRace, postJson, type GVisit, type RaceResult } from "./GhostRun";
import "./ghost-run.css";
import "./rehearsal.css";

type Opp = { id: number; name: string; lastMet: string | null };
type Entry = {
  opponentId: number; opponentName: string; day: string; tries: number;
  best: { verdict: "BEAT" | "TIED" | "LOST"; yourDarts: number; shadowDarts: number; shadowFinished: boolean };
  real: null | { matchId: number; playedAt: string; youWon: boolean; comparison: { called: boolean | null; headline: string; lines: string[] } };
};
type View = { locked: true; darts: number; needed: number } | { locked: false; opponents: Opp[]; history: Entry[] };
type Leg = { visits: GVisit[]; darts: number; finished: boolean };

const LINK_DAYS = 7;
const dayLabel = (d: string) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  if (d === today) return "Today";
  return new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const daysSince = (d: string) => Math.floor((Date.now() - new Date(`${d}T12:00:00`).getTime()) / 86400000);

export function Rehearsal() {
  const on = useFeature("shadow_rehearsal");
  const [view, setView] = useState<View | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [race, setRace] = useState<{ opp: Opp; leg: Leg } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const load = () => fetch("/api/shadow-rehearsal", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then((v: View | null) => {
    setView(v);
    if (v && !v.locked && v.opponents.length) setPick(p => p ?? v.opponents[0].id);
  }).catch(() => {});
  useEffect(() => { if (on) void load(); }, [on]);
  if (!on || !view) return null;
  if (view.locked) return (
    <div className="gr-card rh-card"><div className="gr-top"><span className="gr-tag"><Drama size={12} /> Rehearsal</span></div>
      <p className="gr-sub">Warm up against your next opponent's Shadow. Your own Shadow unlocks at {view.needed} darts; you're on {view.darts}.</p></div>
  );
  const opp = view.opponents.find(o => o.id === pick) ?? null;
  const start = async () => {
    if (!opp) return;
    setErr(null); setOpening(true);
    try {
      const r = await fetch(`/api/shadow-rehearsal/${opp.id}`, { credentials: "include", cache: "no-store" });
      const out = await r.json().catch(() => null);
      if (!r.ok) throw new Error(out?.error ?? "Couldn't load their Shadow");
      setRace({ opp, leg: out.shadow as Leg });
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load their Shadow"); }
    finally { setOpening(false); }
  };
  return (
    <div className="gr-card rh-card">
      <div className="gr-top"><span className="gr-tag"><Drama size={12} /> Rehearsal</span><span className="gr-dim">Before the real thing</span></div>
      <h3 className="gr-title">Warm up against their Shadow.</h3>
      <p className="gr-sub">Playing someone soon? Race one leg against their Shadow, built from their real darts. When you play them for real this week, you'll see how the rehearsal compared.</p>
      {view.opponents.length === 0 ? (
        <p className="gr-sub rh-empty">Nobody else has unlocked their Shadow yet.</p>
      ) : (
        <>
          <div className="rh-picks" role="radiogroup" aria-label="Who are you playing?">
            {view.opponents.map(o => (
              <button key={o.id} role="radio" aria-checked={o.id === pick} className={`rh-pick${o.id === pick ? " on" : ""}`} onClick={() => setPick(o.id)}>{o.name}</button>
            ))}
          </div>
          <button className="gr-go" disabled={!opp || opening} onClick={start}><Timer size={16} /> {opp ? `Rehearse against ${opp.name}` : "Pick your opponent"}</button>
          {err && <p className="rh-err">{err}</p>}
        </>
      )}
      {view.history.length > 0 && (
        <div className="rh-history">
          <small className="rh-head">YOUR REHEARSALS</small>
          {view.history.map(h => <HistoryItem key={`${h.opponentId}-${h.day}`} h={h} />)}
        </div>
      )}
      {race && (
        <GhostRace ghost={race.leg} tag={`Rehearsal v ${race.opp.name}`} rival={`${race.opp.name.toUpperCase()}'S SHADOW`} rivalShort={`${race.opp.name}'s Shadow`}
          words={{ beat: "Rehearsal won", tied: "Dead heat", lost: `${race.opp.name}'s Shadow wins` }}
          post={async (visits, lastDarts) => { const r = await postJson(`/api/shadow-rehearsal/${race.opp.id}/result`, { visits, lastDarts }); return { verdict: r.verdict, yourDarts: r.yourDarts, ghostDarts: r.shadowDarts } as RaceResult; }}
          onClose={() => { setRace(null); void load(); }} />
      )}
    </div>
  );
}

function HistoryItem({ h }: { h: Entry }) {
  const b = h.best;
  const res = b.verdict === "BEAT" ? "won" : b.verdict === "TIED" ? "level" : "lost";
  return (
    <div className={`rh-item${h.real ? (h.real.comparison.called === true ? " called" : h.real.comparison.called === false ? " missed" : "") : ""}`}>
      <div className="rh-row">
        <b>v {h.opponentName}</b>
        <span className="rh-day">{dayLabel(h.day)}{h.tries > 1 ? ` · ${h.tries} tries` : ""}</span>
        <span className={`rh-res ${res}`}>{res === "won" ? "Won" : res === "level" ? "Level" : "Lost"} · {b.yourDarts} v {b.shadowFinished ? b.shadowDarts : "DNF"} darts</span>
      </div>
      {h.real ? (
        <div className="rh-real">
          <div className="rh-row"><strong>{h.real.comparison.headline}</strong><MatchLink id={h.real.matchId} /></div>
          {h.real.comparison.lines.slice(1).map((l, i) => <p key={i}>{l}</p>)}
        </div>
      ) : (
        <p className="rh-wait">{daysSince(h.day) > LINK_DAYS ? "No real match against them within a week." : `Play ${h.opponentName} for real and it'll show here.`}</p>
      )}
    </div>
  );
}
