// One Practice game looked back at in full, with the same stats a tournament has: who won, both players' numbers,
// the report, then every set, leg and visit (Graeme, 29-30 Dec 2026). Fills the screen and scrolls on its own.
import { useToast } from "@/hooks/use-toast";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ChevronLeft, Crown, Trash2 } from "lucide-react";
import { DartboardBackdrop, Glow, PmCard } from "@/components/premium/Premium";
import { LegList } from "@/features/tournaments/LegList";
import { Report } from "@/features/tournaments/NightView";
import { StatsBoard } from "@/features/tournaments/TournamentStats";
import { leader } from "@/features/tournaments/match-stats";
import { ScorecardView } from "@/components/session-history";
import { DiceLookBack } from "@/components/dice-darts/DiceLookBack";
import { ThrowsView } from "./ThrowsView";
import { sessionRows, sessionScore, type PracticeSession } from "./session-rows";
import "@/pages/tournaments/tournaments.css";
import "./practice.css";

type Thrower = { darts: number; score: number | null; s180: number; coHits: number; coAttempts: number } | null;

/** `log`: a game from the game log (Board Curse, league, team games and the rest) instead of a Practice session. */
export function SessionView({ sessionId, log = false, onClose }: { sessionId: number; log?: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: [log ? "game-log" : "practice-session", sessionId], staleTime: Infinity, queryFn: async () => {
    const r = await fetch(log ? `/api/game-log/${sessionId}` : `/api/practice/sessions/${sessionId}`, { credentials: "include" });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "Couldn't load it"); return d as PracticeSession;
  } });
  // The page behind stays put while this is open; Escape closes it.
  useEffect(() => {
    const was = document.body.style.overflow; document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => { document.body.style.overflow = was; window.removeEventListener("keydown", key); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const s = q.data, sd = s?.session_data ?? {};
  const group = Array.isArray(sd.group) ? (sd.group as { id: number; name: string; side?: number }[]) : null;
  // Teams: who won, whose darts are whose, and each person's numbers.
  const wonBy: string | null = group ? sd.wonBy ?? group.find(g => g.id === sd.winnerId)?.name ?? null : null;
  const crowns: number[] = group ? (Array.isArray(sd.winnerSeats) ? sd.winnerSeats : [group.findIndex(g => g.id === sd.winnerId)].filter(i => i >= 0)) : [];
  const sides: string[] | null = Array.isArray(sd.throwNames) ? sd.throwNames.map(String) : null;
  const each = group && Array.isArray(sd.throwers) && sd.throwers.some(Boolean) ? (sd.throwers as Thrower[]) : null;
  const opponent = s ? s.p2_name ?? sd.opponentName ?? sd.opponent ?? ((s.legs ?? []).some(l => l.v.some(v => v[0] === 1)) ? "Bot" : null) : null;
  const names: [string, string | null] = [s?.p1_name ?? "Player 1", group ? null : opponent];
  const legs = group ? [] : s?.legs ?? [];
  const board = !!s?.stats && legs.length > 0 && !!names[1] && legs.some(l => l.v.some(v => v[0] === 1));
  const rows = s && !group && !board ? sessionRows(s) : [];
  const score = s && names[1] ? sessionScore(s) : null;
  const w = s?.winner_idx;
  const x01 = /^\d{3,4}(_|$)|x01/.test(s?.game_type_key ?? "");
  const mins = s?.duration_seconds ? Math.round(s.duration_seconds / 60) : 0;
  return createPortal(
    <div className="pv-sheet" role="dialog" aria-modal="true" aria-label="Look back at this game">
      <header className="pv-bar">
        <button type="button" onClick={onClose}><ChevronLeft size={18} /> Back</button>
        <span>{sd.modeName ? sd.modeName : sd.mode === "tour" ? "Tour" : sd.mode === "master501" ? "Master 501" : "Practice"}</span>
      </header>
      <div className="pv-body">
        {q.isLoading && <p className="tn-note" style={{ textAlign: "center", padding: 40 }}>Loading…</p>}
        {q.isError && <p className="tn-err">{(q.error as Error).message}</p>}
        {s && <>
          <PmCard accent="#ff5c93" className="pv-hero">
            <Glow x="50%" y="-10%" color="#ff5c93" size={360} opacity={0.25} />
            <DartboardBackdrop size={320} opacity={0.07} style={{ right: -120, top: -80 }} />
            <div className="pv-hero-in">
              <span className="pm-lab">{format(new Date(s.created_at), "EEE d MMM yyyy · HH:mm")}</span>
              <h2>{s.game_type_name}</h2>
              {names[1] ? (
                <div className="pv-score">
                  <div className={w === 0 ? "w" : ""}><b>{names[0]}</b>{w === 0 && <Crown size={14} />}</div>
                  <strong className="pm-num">{score ? <><i className={w === 0 ? "pm-metal" : ""}>{score.a}</i><em>–</em><i className={w === 1 ? "pm-metal" : ""}>{score.b}</i></> : <em>v</em>}</strong>
                  <div className={w === 1 ? "w" : ""}><b>{names[1]}</b>{w === 1 && <Crown size={14} />}</div>
                </div>
              ) : <div className="pv-solo">{group ? <><b>{wonBy ? `${wonBy} won` : "Finished"}</b><span>{lineUp(group)}</span></> : <><b>{names[0]}</b>{s.detail && <span>{s.detail}</span>}</>}</div>}
              <span className="pv-sub">{[score?.unit, legs.length > 1 ? `${legs.length} legs played` : null, mins > 0 ? `${mins} min` : null, (names[1] && !score) || (group && log) ? s.detail : null].filter(Boolean).join(" · ")}</span>
            </div>
          </PmCard>
          {board && <StatsBoard s={s.stats!} name={e => names[Number(e)] ?? "?"} match />}
          {rows.length > 0 && <div className="tn-stats pv-rows">
            {s.games?.find(g => g.legs?.length) && <p className="tn-note" style={{ textAlign: "center", margin: "0 0 8px" }}>In the {s.games.find(g => g.legs?.length)!.game}</p>}
            <div className="tn-stats-head" style={{ marginTop: 0 }}><b className={w === 0 ? "w" : ""}>{names[0]}</b><span /><b className={w === 1 ? "w" : ""}>{names[1] ?? ""}</b></div>
            {rows.map(r => { const l = leader(r); return (
              <div className="tn-stats-row" key={r.label}><strong className={l === "a" ? "lead" : ""}>{r.a}</strong><span>{r.label}</span><strong className={l === "b" ? "lead" : ""}>{r.b}</strong></div>
            ); })}
          </div>}
          {each && group && <div className="tn-stats pv-rows"><table className="pv-each">
            <thead><tr><th>Player</th><th>Avg</th><th>180s</th><th>Out</th><th>Darts</th></tr></thead>
            <tbody>{group.map((g, i) => { const t = each[i]; return (
              <tr key={i} className={crowns.includes(i) ? "w" : ""}><td>{g.name}</td><td>{t?.darts && t.score != null ? ((t.score / t.darts) * 3).toFixed(1) : "–"}</td><td>{t?.score != null ? t.s180 : "–"}</td><td>{t?.coAttempts ? `${t.coHits}/${t.coAttempts}` : "–"}</td><td>{t?.darts ?? "–"}</td></tr>
            ); })}</tbody></table></div>}
          {s.report && <Report r={s.report} kicker="The report" />}
          {legs.length > 0 && <div className="tn-ts-sub"><span className="pm-lab">{legs.some(l => l.set) ? "Set by set" : "Leg by leg"}</span><span className="pm-hair" /></div>}
          <LegList legs={legs} names={[names[0], names[1] ?? ""]} />
          {/* One player's darts on their own only split into legs when nobody else could end them. */}
          {!legs.length && !group && (!names[1] || (sd.dartLog?.length > 0 && (sd.older || s.p2_darts == null))) && <ScorecardView session_data={s.session_data} game_type_key={s.game_type_key} p1_name={names[0]} />}
          {!legs.length && !!names[1] && !sd.older && x01 && s.p2_darts != null && (sd.dartLog?.length ?? 0) > 0 && <p className="tn-note pv-gap">The totals are right, but this older game's darts can't be split into legs for certain (a dart was undone, or part of it wasn't kept), so they're left out rather than guessed.</p>}
          {sd.dice && <DiceLookBack dice={sd.dice} names={group ? group.map(g => g.name) : [names[0], names[1] ?? "Player 2"]} />}
          {!!s.throws?.length && <ThrowsView throws={s.throws} names={sides ?? (group ? group.map(g => g.name) : names[1] && (s.p2_name || s.throws.some(v => v[0] === 1)) ? [names[0], names[1]] : [names[0]])}
            winner={group ? (sides ? [...new Set(crowns.map(i => group[i]?.side ?? -1))] : crowns) : w === 0 || (w === 1 && s.p2_name) ? w : null} />}
          {s.games?.map((g, i) => <div key={i} className="pv-gm"><p>{g.game}<span>{names[g.winner] ?? "?"} won</span></p>{!!g.legs?.length && <LegList legs={g.legs} names={[names[0], names[1] ?? ""]} />}{!!g.throws?.length && <ThrowsView throws={g.throws} names={[names[0], names[1] ?? "Player 2"]} winner={g.winner} />}</div>)}
          {sd.older && <p className="tn-note pv-gap">{sd.dartLog?.length ? "Played before 30 December 2026, when only this player's own darts were kept." : "Played before 30 December 2026, when only the result was kept."}</p>}
          {!sd.older && !rows.length && !board && !each && !s.throws?.length && !s.games?.length && <p className="tn-note pv-gap">{group && !log ? "This group game was played before every player's darts were kept, so only the winner is saved." : "Only the result was saved for this game, not each dart."}</p>}
          {!log && s.canDelete && <DeleteGame id={sessionId} onDeleted={onClose} />}
        </>}
      </div>
    </div>,
    document.body,
  );
}

/** "Graeme & Sean v Ryan & Cavan" for teams, "Graeme · Sean · Ryan" when everyone's on their own. */
function lineUp(g: { name: string; side?: number }[]): string {
  if (g.every(x => x.side === undefined)) return g.map(x => x.name).join(" · ");
  const by = new Map<number, string[]>(); for (const x of g) by.set(x.side ?? 0, [...(by.get(x.side ?? 0) ?? []), x.name]);
  return [...by].sort((a, b) => a[0] - b[0]).map(([, l]) => l.join(" & ")).join(" v ");
}

/** Take a game out of the stats, for one that wasn't really thrown. Asks first. */
function DeleteGame({ id, onDeleted }: { id: number; onDeleted: () => void }) {
  const qc = useQueryClient(), { toast } = useToast();
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/practice/sessions/${id}`, { method: "DELETE", credentials: "include" });
      if (!r.ok && r.status !== 404) throw new Error((await r.json().catch(() => ({}))).error ?? "Couldn't delete that game");
      const got = ((await r.json().catch(() => null)) as { undone?: { coins: number; trophies: number }[] | null } | null)?.undone ?? [];
      const coins = got.reduce((n, x) => n + x.coins, 0), won = got.reduce((n, x) => n + x.trophies, 0);
      const back = [won ? `${won} ${won === 1 ? "trophy" : "trophies"}` : null, coins ? `${coins} coins` : null].filter(Boolean).join(" and ");
      toast({ title: "Game deleted", description: back ? `Out of your stats, with ${back} taken back.` : "Out of your stats." });
      onDeleted(); void qc.invalidateQueries(); // it counted towards averages, records and more, so everything reloads
    } catch (e) { setErr(e instanceof TypeError ? "No signal. Try again in a moment." : (e as Error).message); setBusy(false); }
  };
  return (
    <div className="pv-del">
      {ask ? <>
        <p>Delete this game? It comes out of the stats of everyone who played, and any coins, trophies and challenge progress it gave are taken back.</p>
        <div><button type="button" className="tn-btn ghost" disabled={busy} onClick={() => setAsk(false)}>Keep it</button><button type="button" className="tn-btn danger" disabled={busy} onClick={() => void go()}>{busy ? "Deleting…" : "Yes, delete"}</button></div>
      </> : <button type="button" className="tn-btn danger" onClick={() => setAsk(true)}><Trash2 size={15} /> Delete this game</button>}
      {err && <p className="tn-err">{err}</p>}
    </div>
  );
}
