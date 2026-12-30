// One Practice game looked back at in full, with the same stats a tournament has: who won, both players' numbers,
// the report, then every set, leg and visit (Graeme, 29-30 Dec 2026). Fills the screen and scrolls on its own.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ChevronLeft, Crown } from "lucide-react";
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

export function SessionView({ sessionId, onClose }: { sessionId: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ["practice-session", sessionId], staleTime: Infinity, queryFn: async () => {
    const r = await fetch(`/api/practice/sessions/${sessionId}`, { credentials: "include" });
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
  const group = Array.isArray(sd.group) ? (sd.group as { id: number; name: string }[]) : null;
  const opponent = s ? s.p2_name ?? sd.opponentName ?? sd.opponent ?? ((s.legs ?? []).some(l => l.v.some(v => v[0] === 1)) ? "Bot" : null) : null;
  const names: [string, string | null] = [s?.p1_name ?? "Player 1", group ? null : opponent];
  const legs = group ? [] : s?.legs ?? [];
  const board = !!s?.stats && legs.length > 0 && !!names[1] && legs.some(l => l.v.some(v => v[0] === 1));
  const rows = s && !group && !board ? sessionRows(s) : [];
  const score = s && names[1] ? sessionScore(s) : null;
  const w = s?.winner_idx;
  const mins = s?.duration_seconds ? Math.round(s.duration_seconds / 60) : 0;
  return createPortal(
    <div className="pv-sheet" role="dialog" aria-modal="true" aria-label="Practice session">
      <header className="pv-bar">
        <button type="button" onClick={onClose}><ChevronLeft size={18} /> Back</button>
        <span>{sd.mode === "tour" ? "Tour" : sd.mode === "master501" ? "Master 501" : "Practice"}</span>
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
              ) : <div className="pv-solo">{group ? <><b>{group.find(g => g.id === sd.winnerId)?.name ?? names[0]} won</b><span>{group.map(g => g.name).join(" · ")}</span></> : <><b>{names[0]}</b>{s.detail && <span>{s.detail}</span>}</>}</div>}
              <span className="pv-sub">{[score?.unit, legs.length > 1 ? `${legs.length} legs played` : null, mins > 0 ? `${mins} min` : null, names[1] && !score ? s.detail : null].filter(Boolean).join(" · ")}</span>
            </div>
          </PmCard>
          {board && <StatsBoard s={s.stats!} name={e => names[Number(e)] ?? "?"} match />}
          {rows.length > 0 && <div className="tn-stats pv-rows">
            <div className="tn-stats-head" style={{ marginTop: 0 }}><b className={w === 0 ? "w" : ""}>{names[0]}</b><span /><b className={w === 1 ? "w" : ""}>{names[1] ?? ""}</b></div>
            {rows.map(r => { const l = leader(r); return (
              <div className="tn-stats-row" key={r.label}><strong className={l === "a" ? "lead" : ""}>{r.a}</strong><span>{r.label}</span><strong className={l === "b" ? "lead" : ""}>{r.b}</strong></div>
            ); })}
          </div>}
          {s.report && <Report r={s.report} kicker="The report" />}
          {legs.length > 0 && <div className="tn-ts-sub"><span className="pm-lab">{legs.some(l => l.set) ? "Set by set" : "Leg by leg"}</span><span className="pm-hair" /></div>}
          <LegList legs={legs} names={[names[0], names[1] ?? ""]} />
          {/* One player's darts on their own only split into legs when nobody else could end them. */}
          {!legs.length && !names[1] && !group && <ScorecardView session_data={s.session_data} game_type_key={s.game_type_key} p1_name={names[0]} />}
          {!legs.length && !!names[1] && (sd.dartLog?.length ?? 0) > 0 && <p className="tn-note pv-gap">The totals are right, but this older game's darts can't be split into legs for certain (a dart was undone, or part of it wasn't kept), so they're left out rather than guessed.</p>}
          {sd.dice && <DiceLookBack dice={sd.dice} names={group ? group.map(g => g.name) : [names[0], names[1] ?? "Player 2"]} />}
          {!!s.throws?.length && <ThrowsView throws={s.throws} names={group ? group.map(g => g.name) : names[1] && (s.p2_name || s.throws.some(v => v[0] === 1)) ? [names[0], names[1]] : [names[0]]}
            winner={group ? (i => (i < 0 ? null : i))(group.findIndex(g => g.id === sd.winnerId)) : w === 0 || (w === 1 && s.p2_name) ? w : null} />}
          {!rows.length && !board && !s.throws?.length && <p className="tn-note pv-gap">{group ? "This group game was played before every player's darts were kept, so only the winner is saved." : "Only the result was saved for this game, not each dart."}</p>}
        </>}
      </div>
    </div>,
    document.body,
  );
}
