// The 3D Shadow replay: the match plays out on a match-night stage. Each visit the thrower steps
// up, throws three darts into their recorded beds, and the camera cuts to the board to show them;
// 180s and checkouts get a gold shower, and the winner gets a close-up at the end. The score bar,
// commentary and controls are HTML on top, in the app's gold match-night style. Opened from Replay (ShadowCup.tsx), loaded lazily
// so three.js only downloads when someone watches a replay.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FastForward, Ghost, SkipForward, X, Zap } from "lucide-react";
import { buildOche, type Oche } from "./oche-scene";
import type { ReplayDart } from "./landing";
import "./oche-replay.css";

type Visit = { p: 0 | 1; darts: ReplayDart[]; score: number; left: number; bust?: boolean; checkout?: boolean };
export type OcheMatch = { id: number; p1: { name: string }; p2: { name: string };
  result: { legs: { starter: 0 | 1; visits: Visit[]; winner: 0 | 1 }[]; score: [number, number]; winner: 0 | 1; avgs: [number, number] } };
type Step = { leg: number; index: number; v: Visit; legsBefore: [number, number]; legsAfter: [number, number] };

const label = (d: ReplayDart) => d.val === 0 ? "Miss" : d.seg === 25 ? (d.mult === 2 ? "Bull" : "25") : `${d.mult === 3 ? "T" : d.mult === 2 ? "D" : ""}${d.seg}`;

/** Pure: the commentary line for a visit, or null for an ordinary one. */
export function callFor(name: string, v: Visit): string | null {
  if (v.checkout) return v.score >= 100 ? `${name} takes out ${v.score}!` : `${name} checks out ${v.score}.`;
  if (v.bust) return `${name} busts.`;
  if (v.score === 180) return "ONE HUNDRED AND EIGHTY!";
  if (v.score >= 140) return `${name} hits ${v.score}.`;
  if (v.score >= 100) return `Ton-plus: ${v.score}.`;
  return null;
}

/** Pure: the match as an ordered list of visits, with legs won before and after each. */
export function replaySteps(m: OcheMatch): Step[] {
  const out: Step[] = []; const won: [number, number] = [0, 0];
  m.result.legs.forEach((leg, li) => {
    leg.visits.forEach((v, vi) => {
      const before = [...won] as [number, number];
      const last = vi === leg.visits.length - 1;
      if (last) won[leg.winner]++;
      out.push({ leg: li, index: vi, v, legsBefore: before, legsAfter: [...won] as [number, number] });
    });
  });
  return out;
}

/** `real`: a real league match's highlight (TKDL LIVE) rather than a Shadow match: real names, no averages. */
export default function OcheReplay(props: { data: OcheMatch; tag: string; onClose: () => void; real?: boolean }) {
  const { tag, onClose } = props;
  // Freeze the match when the replay opens: a background refetch must not restart it.
  const [data] = useState(props.data);
  const host = useRef<HTMLDivElement>(null);
  const oche = useRef<Oche | null>(null);
  const steps = useMemo(() => replaySteps(data), [data]);
  const names: [string, string] = props.real ? [data.p1.name, data.p2.name] : [`Shadow ${data.p1.name}`, `Shadow ${data.p2.name}`];
  const [i, setI] = useState(0);
  const [landed, setLanded] = useState(0);
  const [scored, setScored] = useState(false);
  const [fast, setFast] = useState(false);
  const [done, setDone] = useState(false);
  const speed = useRef(1); speed.current = fast ? 2.6 : 1;

  useEffect(() => {
    if (!host.current) return;
    const o = buildOche(host.current); oche.current = o;
    if (steps[0]) o.stepUp(steps[0].v.p, true);
    o.setNames([data.p1.name, data.p2.name]);
    return () => { o.dispose(); oche.current = null; };
  }, [steps]);

  // At the end the winner takes the oche.
  useEffect(() => {
    if (!done) return;
    const o = oche.current; if (!o) return;
    o.setShot("wide"); o.stepUp(data.result.winner);
    const t = setTimeout(() => { o.setShot("hero"); o.celebrate("win", data.result.winner); }, 700);
    return () => clearTimeout(t);
  }, [done, data.result.winner]);

  // The director: one visit at a time.
  useEffect(() => {
    const o = oche.current; if (!o || done) return;
    const s = steps[i]; if (!s) return;
    let live = true;
    const pause = (ms: number) => new Promise(r => setTimeout(r, ms / speed.current));
    (async () => {
      setLanded(0); setScored(false);
      const prev = steps[i - 1];
      if (!prev || prev.v.p !== s.v.p || prev.leg !== s.leg) { o.setShot("wide"); o.clearDarts(); o.stepUp(s.v.p); await pause(650); }
      if (!live) return;
      o.setShot("wide");
      const big = s.v.score >= 100 || !!s.v.checkout;
      await o.throwVisit({ player: s.v.p, darts: s.v.darts, matchId: data.id, leg: s.leg, visit: s.index, big }, speed.current, n => live && setLanded(n + 1));
      if (!live) return;
      o.setShot("board"); setScored(true);
      if (s.v.score === 180) o.celebrate("180", s.v.p);
      else if (s.v.checkout) o.celebrate("checkout", s.v.p);
      await pause(big ? 1900 : 1050);
      if (!live) return;
      if (i >= steps.length - 1) { setDone(true); return; }
      setI(n => n + 1);
    })();
    return () => { live = false; };
  }, [i, steps, done, data.id]);

  const s = steps[Math.min(i, steps.length - 1)];
  if (!s) return null;
  const left: [number, number] = [501, 501];
  for (const st of steps.slice(0, i + (scored || done ? 1 : 0))) if (st.leg === s.leg) left[st.v.p] = st.v.left;
  const legs = done ? data.result.score : scored ? s.legsAfter : s.legsBefore;
  const line = done ? names[data.result.winner] : scored ? callFor(names[s.v.p], s.v) : null;
  const skipLeg = () => { const next = steps.findIndex(x => x.leg > s.leg); if (next < 0) { setI(steps.length - 1); setDone(true); } else setI(next); };

  // Portal to <body> so nothing in the app shell (header, nav, seasonal effects) sits on top of the oche.
  return createPortal(
    <div className="oc-overlay" role="dialog" aria-label={`${tag} replay`}>
      <div className="oc-stage">
        <div ref={host} className="oc-canvas" aria-hidden="true" />
        <div className="oc-top">
          <span className="oc-tag">{props.real ? <Zap size={12} /> : <Ghost size={12} />} {tag}<em>Leg {s.leg + 1}</em></span>
          <button className="oc-x" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {scored && !done && s.v.score === 180 ? (
          <div key={`s${i}`} className="oc-stamp" aria-label="One hundred and eighty"><b>180</b><small>One hundred and eighty</small></div>
        ) : line && <p key={`${i}-${done}`} className={`oc-call${s.v.checkout || done ? " gold" : ""}${done ? " done" : ""}`}>{done && <small>{props.real ? tag : "Winner"}</small>}{line}{done && <span className="oc-call-sub">{props.real ? `${data.result.legs[0]?.visits[0]?.score ?? ""} · ${data.result.legs[0]?.visits[0]?.darts.map(label).join(" ")}` : `wins ${Math.max(...data.result.score)}–${Math.min(...data.result.score)}`}</span>}</p>}
        <div className="oc-bug">
          <div className="oc-bug-head"><span>TKDL</span><em>{props.real ? "Match highlight" : "Shadow replay"}</em>{!props.real && <span className="oc-bug-legs">Legs</span>}</div>
          {[0, 1].map(p => <div key={p} className={`oc-row p${p}${!done && s.v.p === p ? " on" : ""}${done && data.result.winner === p ? " won" : ""}`}>
            <i aria-hidden />
            <span className="oc-name">{names[p]}</span>
            {!props.real && <span className="oc-legs">{legs[p]}</span>}
            <b className="oc-left">{left[p]}</b>
          </div>)}
          {!done && <div className={`oc-visit p${s.v.p}`}>
            <span className="oc-darts">{s.v.darts.map((d, k) => <em key={k} className={`${k < landed ? "in" : ""} ${d.mult === 3 ? "t" : d.mult === 2 ? "d" : ""}`}>{k < landed ? label(d) : "·"}</em>)}</span>
            <b className={`oc-score${scored && s.v.score >= 100 ? " big" : ""}${scored && s.v.bust ? " bust" : ""}`}>{scored ? (s.v.bust ? "BUST" : s.v.score) : ""}</b>
          </div>}
          {done && !props.real && <div className="oc-visit"><span className="oc-dim">Averages {data.result.avgs[0]} · {data.result.avgs[1]}</span></div>}
        </div>
        <div className="oc-controls">
          {!done && <button className="oc-btn" onClick={() => setFast(f => !f)}><FastForward size={14} /> {fast ? "Normal" : "Faster"}</button>}
          {!done && <button className="oc-btn" onClick={skipLeg}><SkipForward size={14} /> Next leg</button>}
          {!done && <button className="oc-btn" onClick={() => { setI(steps.length - 1); setDone(true); }}>Result</button>}
          {done && <button className="oc-btn" onClick={() => { setDone(false); setI(0); oche.current?.clearDarts(); oche.current?.stepUp(steps[0].v.p, true); }}>Watch again</button>}
        </div>
      </div>
    </div>, document.body);
}
