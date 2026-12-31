// Shadow Doubles: you and a teammate's Shadow against a pair of Shadows, for doubles practice when your
// partner's on a different break. You throw your own visits; the Shadows throw theirs in doubles order.
// Results are kept on their own and never feed anyone's Shadow.
// Shown only when the shadow_doubles switch is on for this session (admin preview first).
import { useGameLog } from "@/lib/game-log";
import { useCurrentPlayerId } from "@/context/auth";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Users, Play } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { useAuth } from "@/context/auth";
import { X01Scorer } from "@/lib/scorers";
import type { ShadowProfile } from "@/lib/bot-engine";
import { doublesFormat, doublesVisit, shadowBot, type DoublesSides } from "@/lib/shadow-doubles";
import type { Dart } from "@/lib/dartboard";
import "./ghost-run.css";
import "./doubles.css";

type P = { id: number; name: string };
type Recent = { partner: string; opponents: [string, string]; legsFor: number; legsAgainst: number; won: boolean; at: string };
type View = { players: P[]; record: { played: number; won: number }; recent: Recent[] };
type Match = { bestOf: number; partner: P; opponents: [P, P]; sides: DoublesSides };

export async function profileOf(p: P): Promise<ShadowProfile> {
  const r = await fetch(`/api/players/${p.id}/shadow-profile`, { credentials: "include" });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.locked) throw new Error(`${p.name}'s Shadow isn't available`);
  return { ...d, playerId: p.id, playerName: p.name } as ShadowProfile;
}

export function ShadowDoubles() {
  const on = useFeature("shadow_doubles");
  const { user } = useAuth();
  const [view, setView] = useState<View | null>(null);
  const [partner, setPartner] = useState<number | null>(null);
  const [opps, setOpps] = useState<number[]>([]);
  const [bestOf, setBestOf] = useState(3);
  const [match, setMatch] = useState<Match | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = () => fetch("/api/shadow-doubles", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {});
  useEffect(() => { if (on) void load(); }, [on]);
  if (!on || !view || view.players.length < 3) return null;
  const byId = (id: number) => view.players.find(p => p.id === id)!;
  const toggleOpp = (id: number) => setOpps(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id].slice(-2)));
  const pickPartner = (id: number) => { setPartner(id); setOpps(o => o.filter(x => x !== id)); };
  const ready = partner != null && opps.length === 2;
  const start = async () => {
    if (!ready) return;
    setErr(null); setLoading(true);
    try {
      const [pp, o1, o2] = [byId(partner!), byId(opps[0]), byId(opps[1])];
      const [a, b, c] = await Promise.all([profileOf(pp), profileOf(o1), profileOf(o2)]);
      setMatch({ bestOf, partner: pp, opponents: [o1, o2], sides: { partner: a, opponents: [b, c] } });
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load those Shadows"); }
    finally { setLoading(false); }
  };
  return (
    <div className="gr-card sd-card">
      <div className="gr-top"><span className="gr-tag"><Users size={12} /> Shadow Doubles</span>
        {view.record.played > 0 && <span className="gr-dim">Won {view.record.won} of {view.record.played}</span>}</div>
      <h3 className="gr-title">Partner a teammate's Shadow.</h3>
      <p className="gr-sub">Your partner's on a different break? Pair up with their Shadow against two others. You throw your visits; the Shadows throw theirs, in doubles order.</p>
      <small className="sd-label">YOUR PARTNER</small>
      <div className="rh-picks">{view.players.map(p => <button key={p.id} className={`rh-pick${partner === p.id ? " on" : ""}`} onClick={() => pickPartner(p.id)}>{p.name}</button>)}</div>
      <small className="sd-label">OPPONENTS <em>{opps.length}/2</em></small>
      <div className="rh-picks">{view.players.filter(p => p.id !== partner).map(p => <button key={p.id} className={`rh-pick sd-opp${opps.includes(p.id) ? " on" : ""}`} onClick={() => toggleOpp(p.id)}>{p.name}</button>)}</div>
      <div className="sd-row">
        <small className="sd-label">LEGS</small>
        <div className="sd-seg">{[1, 3, 5].map(n => <button key={n} className={bestOf === n ? "on" : ""} onClick={() => setBestOf(n)}>Best of {n}</button>)}</div>
      </div>
      <button className="gr-go" disabled={!ready || loading} onClick={start}><Play size={16} />
        {ready ? `${user?.playerName ?? "You"} & ${byId(partner!).name} v ${byId(opps[0]).name} & ${byId(opps[1]).name}` : "Pick a partner and two opponents"}</button>
      {err && <p className="rh-err">{err}</p>}
      {view.recent.length > 0 && (
        <div className="rh-history">
          <small className="rh-head">RECENT</small>
          {view.recent.map((r, i) => (
            <div key={i} className="rh-item"><div className="rh-row"><b>With {r.partner}</b><span className="rh-day">v {r.opponents.join(" & ")}</span>
              <span className={`rh-res ${r.won ? "won" : "lost"}`}>{r.won ? "Won" : "Lost"} {r.legsFor}–{r.legsAgainst}</span></div></div>
          ))}
        </div>
      )}
      {match && <DoublesMatch m={match} me={user?.playerName ?? "You"} onClose={() => { setMatch(null); void load(); }} />}
    </div>
  );
}

function DoublesMatch({ m, me, onClose }: { m: Match; me: string; onClose: () => void }) {
  const F = doublesFormat(m.bestOf);
  const darts = useRef<Dart[]>([]);
  const stats = useRef<any>(null);
  const [done, setDone] = useState<{ legsFor: number; legsAgainst: number; saved: string | null } | null>(null);
  const onDartLog = useCallback((d: Dart[]) => { darts.current = d; }, []);
  const plan = (side: 0 | 1) => (ctx: { remaining: number; opened: boolean }) =>
    doublesVisit(F, 0, darts.current, side, m.sides, { ...ctx, otherRemaining: 999 });
  const partnerPlanner = useCallback(plan(0), []); // eslint-disable-line react-hooks/exhaustive-deps
  const oppPlanner = useCallback((ctx: { remaining: number; opened: boolean }) => plan(1)(ctx)!, []); // eslint-disable-line react-hooks/exhaustive-deps
  const meId = useCurrentPlayerId();
  const glog = useGameLog({ source: "shadow_doubles", key: "501", name: "Shadow Doubles 501", seats: [{ id: meId ?? null, name: `${me} & ${m.partner.name}` }, { id: null, name: m.opponents.map(o => o.name).join(" & ") }], length: { legs: m.bestOf }, pair: true });
  const onWin = (winner: 0 | 1, detail?: string) => window.setTimeout(async () => {
    glog.done(winner, detail);
    const legs = (stats.current?.legLog ?? []) as { winner: 0 | 1 }[];
    const legsFor = legs.filter(l => l.winner === 0).length, legsAgainst = legs.filter(l => l.winner === 1).length;
    let saved: string | null = null;
    try {
      const r = await fetch("/api/shadow-doubles/result", { method: "POST", credentials: "include", headers: { "content-type": "application/json" },
        body: JSON.stringify({ partnerId: m.partner.id, opponentIds: m.opponents.map(o => o.id), bestOf: m.bestOf, legsFor, legsAgainst }) });
      if (!r.ok) saved = (await r.json().catch(() => null))?.error ?? "Couldn't save the result";
    } catch { saved = "Couldn't save the result"; }
    setDone({ legsFor, legsAgainst, saved });
  }, 0);
  return createPortal(
    <div className="sd-overlay" role="dialog" aria-label="Shadow Doubles">
      {done ? (
        <div className="gr-race"><div className={`gr-result ${done.legsFor > done.legsAgainst ? "beat" : "lost"}`}>
          <b>{done.legsFor > done.legsAgainst ? "Doubles won!" : "Beaten this time"}</b>
          <span>{me} & {m.partner.name} {done.legsFor}–{done.legsAgainst} {m.opponents[0].name} & {m.opponents[1].name}</span>
          {done.saved && <span className="rh-err">{done.saved}</span>}
          <div className="gr-actions"><button className="gr-btn" onClick={onClose}>Done</button></div>
        </div></div>
      ) : (
        <>
          <X01Scorer p1Name={`${me} & ${m.partner.name}`} p2Name={`${m.opponents[0].name} & ${m.opponents[1].name}`}
            config={{ startingScore: 501, doubleOut: true }} legs={m.bestOf} firstThrower={0}
            botConfig={shadowBot(m.sides.opponents[0])} botVisitPlanner={oppPlanner} partnerVisitPlanner={partnerPlanner}
            onDartLog={onDartLog} onPracticeStats={(s: any) => { stats.current = s; glog.stats(s); }} onWin={onWin} onAbandon={onClose} />
        </>
      )}
    </div>, document.body);
}
