/**
 * Training (23 Dec 2026): today's three Coach tasks, the Practice Ladder and the Monthly Challenges, worked out from
 * solo practice games (api-server lib/training-plan.ts). Anyone can pick whose training to look at, because a lot of
 * practice happens on the shared tablet without logging in. Behind the "training" switch.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Check, Flame, Lock, ChevronLeft, ChevronRight, Trophy } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { useCurrentPlayerId } from "@/context/auth";
import "@/features/training/training.css";

type Task = { id: string; kind: "beat" | "play" | "count"; text: string; xp: number; gameKey?: string; done: boolean };
type Step = { tier: "Bronze" | "Silver" | "Gold"; gameKey: string; target: number; better: "high" | "low"; unit: string; text: string; done: boolean; at: string | null; value: number | null };
type Me = {
  player: { id: number; name: string };
  coach: { day: string; tasks: Task[]; bonus: number; xp: number; level: number; into: number; of: number; streak: number };
  ladder: { steps: Step[]; at: number; bestOnCurrent: number | null; finished: boolean };
};
type Entry = { playerId: number; name: string; value: number; goes: number; points: number };
type Board = { month: string; current: boolean; endsAt: string; challenges: { gameKey: string; name: string; better: "high" | "low"; unit: string; text: string; board: Entry[] }[];
  year: { year: string; table: { playerId: number; name: string; points: number; wins: number }[]; months: string[] } };

const TABS = [{ k: "coach", label: "Coach" }, { k: "ladder", label: "Ladder" }, { k: "monthly", label: "Monthly" }] as const;
type TabKey = typeof TABS[number]["k"];
const play = (key?: string) => (key ? `/practice?game=${encodeURIComponent(key)}&solo=1` : "/practice");
const val = (v: number, unit: string) => (unit === "avg" ? v.toFixed(1) : v.toLocaleString("en-GB"));
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const shiftMonth = (m: string, by: number) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + by, 15)); return d.toISOString().slice(0, 7); };
const daysLeft = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400000));
const STORE = "tkdl_training_player";

export default function TrainingPage() {
  const on = useFeature("training");
  const meId = useCurrentPlayerId();
  const [tab, setTab] = useState<TabKey>(() => (new URLSearchParams(location.search).get("tab") as TabKey) || "coach");
  const [players, setPlayers] = useState<{ id: number; name: string }[]>([]);
  const [pid, setPid] = useState<number | null>(() => meId ?? (Number(localStorage.getItem(STORE)) || null));
  const [me, setMe] = useState<Me | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [boards, setBoards] = useState<Board | null>(null);

  useEffect(() => { if (meId && !pid) setPid(meId); }, [meId, pid]);
  useEffect(() => { if (on) void fetch("/api/players").then(r => (r.ok ? r.json() : [])).then((l: { id: number; name: string; active?: boolean }[]) => setPlayers(l.filter(p => p.active !== false))).catch(() => {}); }, [on]);
  useEffect(() => {
    if (!on || !pid) return;
    try { localStorage.setItem(STORE, String(pid)); } catch { /* private mode */ }
    setMe(null);
    void fetch(`/api/training/player/${pid}`, { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(setMe).catch(() => {});
  }, [on, pid]);
  useEffect(() => {
    if (!on || tab !== "monthly") return;
    void fetch(`/api/training/challenges${month ? `?month=${month}` : ""}`, { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(setBoards).catch(() => {});
  }, [on, tab, month]);

  if (!on) return <div className="trn"><p className="trn-empty">Training isn't switched on yet.</p></div>;

  return (
    <div className="trn">
      <div className="trn-kick">PRACTICE WITH A PLAN</div>
      <h1>Training</h1>
      <p className="trn-sub">Three tasks a day from the coach, a ladder to climb and a league challenge every month. Solo practice games count.</p>

      <div className="trn-who">
        <span>Training for</span>
        <select value={pid ?? ""} onChange={e => setPid(Number(e.target.value) || null)} aria-label="Whose training">
          <option value="">Pick a player</option>
          {players.map(p => <option key={p.id} value={p.id}>{p.name}{p.id === meId ? " (you)" : ""}</option>)}
        </select>
      </div>

      <div className="trn-tabs" role="tablist">
        {TABS.map(t => <button key={t.k} role="tab" aria-selected={tab === t.k} className={tab === t.k ? "on" : ""} onClick={() => setTab(t.k)}>{t.label}</button>)}
      </div>

      {tab !== "monthly" && !pid && <p className="trn-empty">Pick a player to see their coach tasks and ladder.</p>}
      {tab !== "monthly" && pid && !me && <p className="trn-empty">Loading…</p>}
      {tab === "coach" && me && <Coach me={me} />}
      {tab === "ladder" && me && <Ladder me={me} />}
      {tab === "monthly" && (boards ? <Monthly b={boards} pid={pid} onMonth={setMonth} /> : <p className="trn-empty">Loading…</p>)}
    </div>
  );
}

function Coach({ me }: { me: Me }) {
  const c = me.coach;
  const done = c.tasks.filter(t => t.done).length;
  return (
    <>
      <section className="trn-level">
        <div className="lv"><small>Coach level</small><b>{c.level}</b></div>
        <div className="xp">
          <div className="r"><span>{c.xp.toLocaleString("en-GB")} XP</span><span>{c.of - c.into} to level {c.level + 1}</span></div>
          <div className="b"><i style={{ width: `${Math.max(2, (c.into / c.of) * 100)}%` }} /></div>
        </div>
        <div className="st" title="Days in a row with at least one task done"><Flame size={16} /><b>{c.streak}</b><small>day{c.streak === 1 ? "" : "s"}</small></div>
      </section>
      <h2 className="trn-h">Today <span>{done}/3 done{done === 3 ? ` · +${c.bonus} XP bonus` : ` · all three for +${c.bonus} XP`}</span></h2>
      <div className="trn-tasks">
        {c.tasks.map(t => (
          <div key={t.id} className={`trn-task${t.done ? " done" : ""}`}>
            <span className="tick">{t.done ? <Check size={16} strokeWidth={3} /> : null}</span>
            <div className="tx"><b>{t.text}</b><small>+{t.xp} XP</small></div>
            {!t.done && (t.gameKey ? <Link href={play(t.gameKey)} className="go">Play</Link> : <Link href="/practice" className="go">Practice</Link>)}
          </div>
        ))}
      </div>
      <p className="trn-note">New tasks every day at midnight, picked from {me.player.name}'s last two months. Only solo games count.</p>
    </>
  );
}

function Ladder({ me }: { me: Me }) {
  const L = me.ladder;
  const tiers = useMemo(() => (["Bronze", "Silver", "Gold"] as const).map(t => ({ t, steps: L.steps.map((s, k) => ({ ...s, k })).filter(s => s.tier === t) })), [L.steps]);
  return (
    <>
      <section className="trn-climb">
        <b>{L.finished ? "Top of the ladder" : `Step ${L.at + 1} of ${L.steps.length}`}</b>
        <div className="b"><i style={{ width: `${(L.at / L.steps.length) * 100}%` }} /></div>
        <small>Beat each step to unlock the next. A step only counts once it's unlocked.</small>
      </section>
      {tiers.map(({ t, steps }) => (
        <section key={t} className={`trn-tier ${t.toLowerCase()}`}>
          <h2 className="trn-h">{t}</h2>
          {steps.map(s => {
            const cur = s.k === L.at, locked = s.k > L.at;
            return (
              <div key={s.k} className={`trn-step${s.done ? " done" : ""}${cur ? " cur" : ""}${locked ? " locked" : ""}`}>
                <span className="n">{s.done ? <Check size={14} strokeWidth={3} /> : locked ? <Lock size={13} /> : s.k + 1}</span>
                <div className="tx">
                  <b>{s.text}</b>
                  {s.done && s.at && <small>Done {new Date(s.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · {val(s.value!, s.unit)} {s.unit}</small>}
                  {cur && <small>{L.bestOnCurrent !== null ? `Best since it unlocked: ${val(L.bestOnCurrent, s.unit)} ${s.unit}` : "Not tried yet"}</small>}
                </div>
                {cur && <Link href={play(s.gameKey)} className="go">Play</Link>}
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}

function Monthly({ b, pid, onMonth }: { b: Board; pid: number | null; onMonth: (m: string) => void }) {
  const first = b.year.months[0] ?? b.month;
  return (
    <>
      <section className="trn-month">
        <button aria-label="Previous month" disabled={b.month <= first} onClick={() => onMonth(shiftMonth(b.month, -1))}><ChevronLeft size={18} /></button>
        <div><b>{monthName(b.month)}</b><small>{b.current ? `${daysLeft(b.endsAt)} days left · best solo score counts` : "Final"}</small></div>
        <button aria-label="Next month" disabled={b.current} onClick={() => onMonth(shiftMonth(b.month, 1))}><ChevronRight size={18} /></button>
      </section>
      <div className="trn-boards">
        {b.challenges.map(c => (
          <section key={c.gameKey} className="trn-board">
            <header><b>{c.name}</b><small>{c.text}</small>{b.current && <Link href={play(c.gameKey)} className="go">Play</Link>}</header>
            {c.board.length === 0 ? <p className="trn-empty sm">No scores yet. Be first.</p> : (
              <ol>{c.board.slice(0, 10).map((e, k) => (
                <li key={e.playerId} className={e.playerId === pid ? "me" : ""}>
                  <span className="p">{k + 1}</span><span className="nm">{e.name}</span><span className="v">{val(e.value, c.unit)}<small> {c.unit}</small></span><span className="pt">{e.points}</span>
                </li>
              ))}</ol>
            )}
          </section>
        ))}
      </div>
      <h2 className="trn-h"><Trophy size={15} /> {b.year.year} challenge table <span>100 · 60 · 40 · 30 · 20, then 10 for taking part</span></h2>
      {b.year.table.length === 0 ? <p className="trn-empty sm">Nobody's on the table yet.</p> : (
        <ol className="trn-year">{b.year.table.map((r, k) => (
          <li key={r.playerId} className={r.playerId === pid ? "me" : ""}><span className="p">{k + 1}</span><span className="nm">{r.name}</span>
            {r.wins > 0 && <span className="w">{r.wins} win{r.wins === 1 ? "" : "s"}</span>}<span className="pt">{r.points}</span></li>
        ))}</ol>
      )}
      {b.current && <p className="trn-note">This month's points are provisional until the month ends.</p>}
    </>
  );
}
