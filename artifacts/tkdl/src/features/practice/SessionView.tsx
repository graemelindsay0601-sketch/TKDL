// One Practice game looked back at, the same way as a tournament night: both players' stats, the report,
// and every leg and visit (Graeme, 29 Dec 2026). Opened from the profile and from Your stats.
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { X } from "lucide-react";
import { LegList } from "@/features/tournaments/LegList";
import { Report } from "@/features/tournaments/NightView";
import { leader } from "@/features/tournaments/match-stats";
import { ScorecardView } from "@/components/session-history";
import { sessionHeadline, sessionRows, type PracticeSession } from "./session-rows";
import "@/pages/tournaments/tournaments.css";

export function SessionView({ sessionId, onClose }: { sessionId: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ["practice-session", sessionId], staleTime: Infinity, queryFn: async () => {
    const r = await fetch(`/api/practice/sessions/${sessionId}`, { credentials: "include" });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "Couldn't load it"); return d as PracticeSession;
  } });
  const s = q.data, sd = s?.session_data ?? {};
  const group = Array.isArray(sd.group) ? (sd.group as { id: number; name: string }[]) : null;
  const opponent = s ? s.p2_name ?? sd.opponentName ?? sd.opponent ?? ((s.legs ?? []).some(l => l.v.some(v => v[0] === 1)) ? "Bot" : null) : null;
  const names: [string, string | null] = [s?.p1_name ?? "Player 1", group ? null : opponent];
  const rows = s && !group ? sessionRows(s) : [];
  const legs = group ? [] : s?.legs ?? [];
  const w = s?.winner_idx;
  return createPortal(
    <div className="tn-saving tn-nv-wrap" onClick={onClose}>
      <div className="tn-stats tn-nv" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Practice session">
        <button type="button" className="tn-nv-x" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <small className="tn-nv-k">{sd.mode === "tour" ? "Tour" : sd.mode === "master501" ? "Master 501" : "Practice"}{s ? ` · ${format(new Date(s.created_at), "d MMM yyyy")}` : ""}</small>
        {q.isLoading && <p className="tn-note">Loading…</p>}
        {q.isError && <p className="tn-err">{(q.error as Error).message}</p>}
        {s && <>
          <h2>{group ? `${group.find(g => g.id === sd.winnerId)?.name ?? names[0]} won` : sessionHeadline(s, names)}</h2>
          <p className="tn-note" style={{ margin: "4px 0 0" }}>{[s.game_type_name, names[1] && legs.length < 2 ? s.detail : null, group ? group.map(g => g.name).join(", ") : null].filter(Boolean).join(" · ")}</p>
          {s.report && <Report r={s.report} />}
          {rows.length > 0 && <>
            <div className="tn-stats-head"><b className={w === 0 ? "w" : ""}>{names[0]}</b><span /><b className={w === 1 ? "w" : ""}>{names[1] ?? ""}</b></div>
            {rows.map(r => { const l = leader(r); return (
              <div className="tn-stats-row" key={r.label}><strong className={l === "a" ? "lead" : ""}>{r.a}</strong><span>{r.label}</span><strong className={l === "b" ? "lead" : ""}>{r.b}</strong></div>
            ); })}
          </>}
          <LegList legs={legs} names={[names[0], names[1] ?? ""]} />
          {/* Dart by dart. Each player's darts are read on their own, which only splits into legs properly over one leg. */}
          {(legs.length <= 1 || !names[1]) && <ScorecardView session_data={s.session_data} game_type_key={s.game_type_key} p1_name={names[0]} p2_name={names[1]} />}
          {!rows.length && <p className="tn-note" style={{ marginTop: 14 }}>{group ? "Games with three or more players only save who won." : "This game only saves the result, not each dart."}</p>}
        </>}
        <button type="button" className="tn-btn" style={{ marginTop: 16, width: "100%" }} onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  );
}
