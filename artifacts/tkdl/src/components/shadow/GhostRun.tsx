// Ghost Run: one leg of 501 against your own Shadow. Your ghost's leg for today is fixed; after each
// visit you enter, the ghost's matching visit appears beside it. Finish in fewer darts to beat it.
// Shown only when the shadow_ghost_run switch is on for this session (admin preview first).
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Delete, Ghost, RotateCcw, Timer, X } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import "./ghost-run.css";

type Dart = { seg: number; mult: number; val: number };
export type GVisit = { darts: Dart[]; score: number; left: number; bust?: boolean; checkout?: boolean };
type Record_ = { played: number; beaten: number; best: number | null; today: { played: number; best: number | null; beaten: boolean } };
type View = { locked: true; darts: number; needed: number } | { locked: false; day: string; ghost: { visits: GVisit[]; darts: number; finished: boolean }; record: Record_ };

const label = (d: Dart) => d.val === 0 ? "–" : d.seg === 25 ? (d.mult === 2 ? "Bull" : "25") : `${d.mult === 3 ? "T" : d.mult === 2 ? "D" : ""}${d.seg}`;
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
const NO_FINISH = new Set([159, 162, 163, 165, 166, 168, 169]);

/** Pure: what an entered visit does to `left`. */
export function applyVisit(left: number, score: number): { kind: "invalid" } | { kind: "bust" } | { kind: "score"; left: number } | { kind: "finish" } {
  if (!Number.isInteger(score) || score < 0 || score > 180 || IMPOSSIBLE.has(score)) return { kind: "invalid" };
  if (score === left) return left <= 170 && !NO_FINISH.has(left) ? { kind: "finish" } : { kind: "invalid" };
  if (score > left || left - score === 1) return { kind: "bust" };
  return { kind: "score", left: left - score };
}

export function GhostRun() {
  const on = useFeature("shadow_ghost_run");
  const [view, setView] = useState<View | null>(null);
  const [playing, setPlaying] = useState(false);
  const load = () => fetch("/api/shadow-ghost-run", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {});
  useEffect(() => { if (on) void load(); }, [on]);
  if (!on || !view) return null;
  if (view.locked) return (
    <div className="gr-card"><div className="gr-top"><span className="gr-tag"><Ghost size={12} /> Ghost Run</span></div>
      <p className="gr-sub">Race one leg against your own Shadow. Your Shadow unlocks at {view.needed} darts; you're on {view.darts}.</p></div>
  );
  const r = view.record;
  return (
    <div className="gr-card">
      <div className="gr-top"><span className="gr-tag"><Ghost size={12} /> Ghost Run</span><span className="gr-dim">Today's ghost</span></div>
      <h3 className="gr-title">One leg. You against your own Shadow.</h3>
      <p className="gr-sub">Your ghost has thrown today's leg from your real darts. Enter your visits; its matching visit appears beside yours. Finish in fewer darts to beat it. Same ghost all day, so you can keep trying.</p>
      <div className="gr-stats">
        <div><small>TODAY</small><b>{r.today.beaten ? "Beaten" : r.today.played ? `${r.today.played} tr${r.today.played === 1 ? "y" : "ies"}` : "Not tried"}</b>{r.today.best != null && <span>best {r.today.best} darts</span>}</div>
        <div><small>GHOSTS BEATEN</small><b>{r.beaten}<span>/{r.played}</span></b></div>
        <div><small>YOUR BEST LEG</small><b>{r.best ?? "—"}</b>{r.best != null && <span>darts</span>}</div>
      </div>
      <button className="gr-go" onClick={() => setPlaying(true)}><Timer size={16} /> Race your ghost</button>
      {playing && <GhostRace ghost={view.ghost} onClose={() => { setPlaying(false); void load(); }} post={(visits, lastDarts) => postJson("/api/shadow-ghost-run/result", { visits, lastDarts })} />}
    </div>
  );
}

export type RaceResult = { verdict: "BEAT" | "TIED" | "LOST"; yourDarts: number; ghostDarts: number };
export async function postJson(url: string, body: unknown): Promise<any> {
  const r = await fetch(url, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(out?.error ?? "Couldn't save that leg");
  return out;
}

/** The race overlay: you enter visits, the rival's matching visit appears beside each. Shared by Ghost Run and Rehearsal. */
export function GhostRace({ ghost, onClose, post, tag = "Ghost Run", rival = "YOUR GHOST", rivalShort = "Ghost", words, allowAgain }: {
  ghost: { visits: GVisit[]; darts: number; finished: boolean }; onClose: () => void;
  post: (visits: number[], lastDarts: number) => Promise<RaceResult>;
  tag?: string; rival?: string; rivalShort?: string; words?: { beat: string; tied: string; lost: string };
  /** Whether "Again" is offered after this result (default: always). */
  allowAgain?: (r: RaceResult) => boolean;
}) {
  const [mine, setMine] = useState<number[]>([]);    // visit totals (a bust is 0)
  const [entry, setEntry] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [finishing, setFinishing] = useState<number | null>(null); // the checkout score waiting for "how many darts"
  const [result, setResult] = useState<RaceResult | null>(null);
  const [saving, setSaving] = useState(false);
  const left = useMemo(() => mine.reduce((l, v) => l - v, 501), [mine]);
  const n = mine.length; // visits you've thrown
  const ghostShown = ghost.visits.slice(0, Math.min(n, ghost.visits.length));
  const ghostLeft = ghostShown.length ? ghostShown[ghostShown.length - 1].left : 501;
  const ghostDone = ghost.finished && n >= ghost.visits.length;

  const submit = (score: number) => {
    const r = applyVisit(left, score);
    if (r.kind === "invalid") { setNote(score === left ? `${score} isn't a finish` : `${score} isn't a possible score`); return; }
    setEntry(""); setNote(null);
    if (r.kind === "bust") { setMine(m => [...m, 0]); setNote(`Bust: ${score} from ${left}`); return; }
    if (r.kind === "finish") { setFinishing(score); return; }
    setMine(m => [...m, score]);
  };
  const finish = async (darts: number) => {
    if (finishing == null) return;
    const visits = [...mine, finishing]; setMine(visits); setFinishing(null); setSaving(true);
    try { setResult(await post(visits, darts)); } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't save that run"); }
    finally { setSaving(false); }
  };
  const undo = () => { setMine(m => m.slice(0, -1)); setNote(null); setFinishing(null); };
  const press = (k: string) => setEntry(e => (e + k).replace(/^0+(?=\d)/, "").slice(0, 3));

  return createPortal(
    <div className="gr-overlay" role="dialog" aria-label={tag}>
      <div className="gr-race">
        <div className="gr-top"><span className="gr-tag"><Ghost size={12} /> {tag} · visit {Math.min(n + 1, 60)}</span>
          <button className="gr-x" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="gr-board">
          <div className="gr-side you"><small>YOU</small><b>{left}</b><span>{n * 3 ? `${n * 3} darts` : "to throw"}</span></div>
          <div className={`gr-side ghost${ghostDone ? " done" : ""}`}><small>{rival}</small><b>{ghostLeft}</b>
            <span>{ghostDone ? `finished in ${ghost.darts}` : ghostShown.length ? `${ghostShown.reduce((k, v) => k + v.darts.length, 0)} darts` : "waiting"}</span></div>
        </div>
        <ol className="gr-log">
          {mine.map((v, i) => { const g = ghost.visits[i];
            return <li key={i}><span className="gr-me">{v}</span>
              <span className="gr-ghost">{g ? <>{g.darts.map((d, k) => <i key={k} className={d.mult === 3 ? "t" : d.mult === 2 ? "d" : ""}>{label(d)}</i>)}<b>{g.bust ? "Bust" : g.score}</b></> : <em>finished</em>}</span></li>; }).reverse()}
        </ol>
        {result ? (
          <div className={`gr-result ${result.verdict.toLowerCase()}`}>
            <b>{result.verdict === "BEAT" ? (words?.beat ?? "Ghost beaten!") : result.verdict === "TIED" ? (words?.tied ?? "Dead heat") : (words?.lost ?? "Your ghost wins")}</b>
            <span>You {result.yourDarts} darts · {rivalShort} {ghost.finished ? `${result.ghostDarts} darts` : "didn't finish"}</span>
            <div className="gr-actions">{(allowAgain?.(result) ?? true) && <button className="gr-btn" onClick={() => { setMine([]); setResult(null); setNote(null); }}><RotateCcw size={14} /> Again</button>}
              <button className="gr-btn" onClick={onClose}>Done</button></div>
          </div>
        ) : finishing != null ? (
          <div className="gr-finish"><b>Checkout {finishing}! How many darts at the finish?</b>
            <div className="gr-actions">{[1, 2, 3].map(d => <button key={d} className="gr-btn big" disabled={saving || (d === 1 && !(finishing === 50 || (finishing <= 40 && finishing % 2 === 0))) || (d === 2 && finishing > 110)} onClick={() => finish(d)}>{d}</button>)}</div>
            <button className="gr-link" onClick={() => setFinishing(null)}>Back</button></div>
        ) : (
          <>
            <div className="gr-entry"><span>{entry || "Visit score"}</span>{note && <em>{note}</em>}</div>
            <div className="gr-pad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(k => <button key={k} onClick={() => press(k)}>{k}</button>)}
              <button onClick={() => setEntry(e => e.slice(0, -1))} aria-label="Delete"><Delete size={18} /></button>
              <button onClick={() => press("0")}>0</button>
              <button className="ok" disabled={!entry} onClick={() => submit(Number(entry))}>Enter</button>
            </div>
            <div className="gr-actions"><button className="gr-btn" onClick={() => submit(0)}>No score</button>{n > 0 && <button className="gr-btn" onClick={undo}>Undo</button>}</div>
          </>
        )}
      </div>
    </div>, document.body);
}
