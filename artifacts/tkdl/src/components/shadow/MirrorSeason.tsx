// Mirror Season: every unlocked Shadow plays the month's round robin, a few results a day. Before one
// of your Shadow's matches is played, you can step in and play it yourself against the other Shadow.
// Shown only when the shadow_mirror_season switch is on for this session (admin preview first).
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Repeat2, Swords } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { useAuth } from "@/context/auth";
import { useShadowSender } from "@/lib/shadow-feed";
import { useGameLog } from "@/lib/game-log";
import { useCurrentPlayerId } from "@/context/auth";
import { X01Scorer } from "@/lib/scorers";
import type { ShadowProfile } from "@/lib/bot-engine";
import { shadowBot } from "@/lib/shadow-doubles";
import { profileOf } from "./ShadowDoubles";
import "./ghost-run.css";
import "./doubles.css";
import "./mirror.css";

type Side = { id: number; name: string };
type Fixture = { id: number; round: number; a: Side; b: Side; revealAt: string; legsA: number | null; legsB: number | null; playedBy: string | null; opponent?: Side };
type Row = { playerId: number; name: string; position: number; played: number; won: number; lost: number; legsFor: number; legsAgainst: number; points: number };
type View = { season: null } | { season: { month: string; label: string; endsAt: string; total: number; played: number }; inSeason: boolean; table: Row[]; next: Fixture[]; yourResults: Fixture[]; latest: Fixture[] };

const when = (iso: string) => {
  const d = new Date(iso), today = new Date();
  const day = d.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" });
  const isToday = day === today.toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" });
  return `${isToday ? "today" : day} at ${d.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}`;
};

export function MirrorSeason() {
  const on = useFeature("shadow_mirror_season");
  const { user } = useAuth();
  const [view, setView] = useState<View | null>(null);
  const [full, setFull] = useState(false);
  const [play, setPlay] = useState<{ f: Fixture; opp: ShadowProfile } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => fetch("/api/shadow-mirror", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {});
  useEffect(() => { if (on) void load(); }, [on]);
  if (!on || !view || !view.season) return null;
  const me = user?.playerId;
  const mine = view.table.find(r => r.playerId === me);
  const rows = full ? view.table : view.table.slice(0, 5);
  const showMine = !full && mine && mine.position > 5;
  const stepIn = async (f: Fixture) => {
    setErr(null);
    try { setPlay({ f, opp: await profileOf(f.opponent!) }); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load their Shadow"); }
  };
  const score = (f: Fixture) => `${f.legsA}–${f.legsB}`;
  return (
    <div className="gr-card ms-card">
      <div className="gr-top"><span className="gr-tag"><Repeat2 size={12} /> Mirror Season</span><span className="gr-dim">{view.season.played} of {view.season.total} played</span></div>
      <h3 className="gr-title">{view.season.label}, played by the Shadows.</h3>
      <p className="gr-sub">Every Shadow plays everyone once this month, best of three, a few results a day. Before one of your Shadow's matches is played, you can step in and play it yourself.</p>
      <table className="ms-table">
        <thead><tr><th>#</th><th>Shadow</th><th>P</th><th>W</th><th>+/-</th><th>Pts</th></tr></thead>
        <tbody>
          {rows.map(r => <TableRow key={r.playerId} r={r} me={me} />)}
          {showMine && <><tr className="ms-gap"><td colSpan={6}>···</td></tr><TableRow r={mine!} me={me} /></>}
        </tbody>
      </table>
      {view.table.length > 5 && <button className="ms-toggle" onClick={() => setFull(f => !f)}>{full ? "Top five" : `Full table (${view.table.length})`}</button>}
      {view.inSeason && view.next.length > 0 && (
        <div className="ms-block">
          <small className="rh-head">YOUR SHADOW'S NEXT MATCHES</small>
          {view.next.map(f => (
            <div key={f.id} className="ms-fix">
              <div><b>v {f.opponent?.name}</b><span>Your Shadow plays it {when(f.revealAt)}</span></div>
              <button className="gr-btn" onClick={() => stepIn(f)}><Swords size={13} /> Play it yourself</button>
            </div>
          ))}
          {err && <p className="rh-err">{err}</p>}
        </div>
      )}
      {view.inSeason && view.yourResults.length > 0 && (
        <div className="ms-block">
          <small className="rh-head">YOUR RESULTS</small>
          {view.yourResults.map(f => {
            const youA = f.a.id === me, won = youA ? f.legsA! > f.legsB! : f.legsB! > f.legsA!;
            return <div key={f.id} className="ms-res"><b>v {f.opponent?.name}</b>{f.playedBy && <em>You played it</em>}<span className={won ? "won" : "lost"}>{won ? "Won" : "Lost"} {Math.max(f.legsA!, f.legsB!)}–{Math.min(f.legsA!, f.legsB!)}</span></div>;
          })}
        </div>
      )}
      {view.latest.length > 0 && (
        <div className="ms-block">
          <small className="rh-head">LATEST</small>
          {view.latest.map(f => <div key={f.id} className="ms-res"><b className={f.legsA! > f.legsB! ? "w" : ""}>{f.a.name}</b><span className="ms-score">{score(f)}</span><b className={f.legsB! > f.legsA! ? "w" : ""}>{f.b.name}</b>{f.playedBy && <em>{f.playedBy} played it</em>}</div>)}
        </div>
      )}
      {play && <MirrorMatch f={play.f} opp={play.opp} me={user?.playerName ?? "You"} onClose={() => { setPlay(null); void load(); }} />}
    </div>
  );
}

function TableRow({ r, me }: { r: Row; me?: number }) {
  const diff = r.legsFor - r.legsAgainst;
  return <tr className={r.playerId === me ? "me" : ""}><td>{r.position}</td><td>{r.name}</td><td>{r.played}</td><td>{r.won}</td><td>{diff > 0 ? `+${diff}` : diff}</td><td><b>{r.points}</b></td></tr>;
}

function MirrorMatch({ f, opp, me, onClose }: { f: Fixture; opp: ShadowProfile; me: string; onClose: () => void }) {
  const stats = useRef<any>(null);
  const [done, setDone] = useState<{ legsFor: number; legsAgainst: number; error: string | null } | null>(null);
  const toShadow = useShadowSender("mirror_season", { key: "501", name: "Mirror Season 501" });
  const meId = useCurrentPlayerId();
  const glog = useGameLog({ source: "mirror_season", key: "501", name: "Mirror Season 501", seats: [{ id: meId ?? null, name: me }, { id: null, name: `${f.opponent?.name}'s Shadow` }], length: { legs: 3 } });
  const onStats = useCallback((s: any) => { stats.current = s; glog.stats(s); toShadow(s); }, [toShadow, glog]);
  const onWin = (winner: 0 | 1, detail?: string) => window.setTimeout(async () => {
    glog.done(winner, detail);
    const legs = (stats.current?.legLog ?? []) as { winner: 0 | 1 }[];
    const legsFor = legs.filter(l => l.winner === 0).length, legsAgainst = legs.filter(l => l.winner === 1).length;
    let error: string | null = null;
    try {
      const r = await fetch(`/api/shadow-mirror/${f.id}/take-over`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ legsFor, legsAgainst }) });
      if (!r.ok) error = (await r.json().catch(() => null))?.error ?? "Couldn't save the result";
    } catch { error = "Couldn't save the result"; }
    setDone({ legsFor, legsAgainst, error });
  }, 0);
  return createPortal(
    <div className="sd-overlay" role="dialog" aria-label="Mirror Season match">
      {done ? (
        <div className="gr-race"><div className={`gr-result ${done.legsFor > done.legsAgainst ? "beat" : "lost"}`}>
          <b>{done.legsFor > done.legsAgainst ? "Two points!" : "Beaten this time"}</b>
          <span>{me} {done.legsFor}–{done.legsAgainst} {f.opponent?.name}'s Shadow</span>
          {done.error ? <span className="rh-err">{done.error}</span> : <span>It counts in the Mirror Season table instead of your Shadow's result.</span>}
          <div className="gr-actions"><button className="gr-btn" onClick={onClose}>Done</button></div>
        </div></div>
      ) : (
        <X01Scorer p1Name={me} p2Name={`${f.opponent?.name}'s Shadow`} config={{ startingScore: 501, doubleOut: true }} legs={3} firstThrower={0}
          botConfig={shadowBot(opp)} onPracticeStats={onStats} onWin={onWin} onAbandon={onClose} />
      )}
    </div>, document.body);
}
