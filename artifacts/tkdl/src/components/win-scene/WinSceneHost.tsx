// The leg, set and game shot scenes (lib/win-scene.ts). One of these sits at the top of the app, so a scene carries on over the results page.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { isLite } from "@/lib/motion-mode";
import { finishBed, nameLines, onWinScene, sceneLeft, sceneLength, sceneOver, type WinScene } from "@/lib/win-scene";
import "./win-scene.css";

export function WinSceneHost() {
  const [s, setS] = useState<{ w: WinScene; id: number } | null>(null);
  useEffect(() => { let id = 0; onWinScene(w => setS({ w, id: ++id })); new Image().src = DART; // ready before the first leg is won
    return () => onWinScene(null); }, []);
  if (!s) return null;
  return createPortal(<Scene key={s.id} w={s.w} onDone={() => setS(x => (x?.id === s.id ? null : x))} />, document.body);
}

/** False while a scene is still on, for anything on the page below that shouldn't play unseen (the checkout effects). */
export function useSceneGone(): boolean {
  const [gone, setGone] = useState(() => sceneLeft() === 0);
  useEffect(() => { if (gone) return; const f = () => setGone(true), t = setTimeout(f, sceneLeft()); window.addEventListener("tkdl:scene-over", f); return () => { clearTimeout(t); window.removeEventListener("tkdl:scene-over", f); }; }, [gone]);
  return gone;
}

const LINE = { leg: "and the leg", set: "and the set", match: "and the match" } as const;
export function Scene({ w, onDone }: { w: WinScene; onDone: () => void }) {
  const lite = isLite(), len = sceneLength(w.kind, lite), born = useRef(Date.now()), end = useRef(onDone); end.current = onDone;
  const done = () => { sceneOver(); end.current(); };
  useEffect(() => { const t = setTimeout(done, len); return () => clearTimeout(t); }, [len]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = nameLines(w.name), longest = Math.max(...lines.map(l => l.length)), bed = finishBed(w.darts?.at(-1)), sc = w.score, loser = w.seat === 0 ? 1 : 0;
  return (
    // The first half second is deaf, so the tap that entered the winning dart can't skip its own scene.
    <button type="button" className={`ws ws-${w.kind}${lite ? " lite" : ""}`} style={{ "--len": `${len}ms`, "--n": Math.max(5, longest) } as CSSProperties} onClick={() => { if (Date.now() - born.current > 500) done(); }}
      aria-label={`${w.party ? "Winner:" : `Game shot ${w.line ?? LINE[w.kind]},`} ${w.name}${w.out ? `, ${w.out} checkout` : ""}. Tap to carry on`}>
      <span className="ws-back" /><span className="ws-beams"><i /><i /><i /><i /></span>
      {bed && <Board bed={bed} />}
      {w.kind === "match" && !lite && <Confetti />}
      <span className="ws-wipe"><i /><i /><i /></span>
      <span className="ws-mid">
        <span className="ws-kick">{w.party ? <b>The winner is</b> : <><b>Game shot</b><em>{w.line ?? LINE[w.kind]}</em></>}</span>
        <span className="ws-name">{lines.map((l, i) => <span key={i} data-t={l}>{l}</span>)}</span>
        {w.out ? <span className="ws-out"><strong>{w.out}</strong><span><b>checkout</b>{!!w.darts?.length && <small>{w.darts.map((d, i) => <i key={i} className={i === w.darts!.length - 1 ? "last" : ""}>{d}</i>)}</small>}</span></span> : w.note ? <span className="ws-note">{w.note}</span> : null}
        {(!!w.used || w.average !== undefined) && <span className="ws-facts">{!!w.used && <span><b>{w.used}</b> darts</span>}{w.average !== undefined && <span><b>{w.average.toFixed(1)}</b> average</span>}</span>}
      </span>
      {sc && <span className="ws-bug">
        <span className="hd"><span />{sc.sets && <em>Sets</em>}{sc.legs && <em>Legs</em>}</span>
        {([0, 1] as const).map(i => <span key={i} className={`row${i === loser ? "" : " won"}`}><span>{sc.names[i]}</span>
          {sc.sets && <b className={i !== loser && w.kind !== "leg" ? "up" : ""}>{sc.sets[i]}</b>}{sc.legs && <b className={i !== loser && (w.kind === "leg" || !sc.sets) ? "up" : ""}>{sc.legs[i]}</b>}</span>)}
      </span>}
    </button>
  );
}

/** A rendered dart seen from the oche, its point at the bottom left corner. */
const DART = `${import.meta.env.BASE_URL}dart-landed.webp`;
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const R = { bull: 7, outer: 17, treble: [97, 107], double: [160, 170] } as const;
const at = (r: number, deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`; };
const wedge = (a: number, b: number, k: number) => { const f = k * 18 - 9, t = k * 18 + 9; return `M${at(a, f)}L${at(b, f)}A${b} ${b} 0 0 1 ${at(b, t)}L${at(a, t)}A${a} ${a} 0 0 0 ${at(a, f)}Z`; };
/** The board turned so the winning bed is at the top, then pushed in on it as the dart lands. */
function Board({ bed }: { bed: NonNullable<ReturnType<typeof finishBed>> }) {
  const k = Math.max(0, ORDER.indexOf(bed.n)), mid = bed.n === 25 ? 0 : bed.ring === "double" ? 165 : bed.ring === "treble" ? 102 : 135;
  const hot = bed.ring === "bull" || bed.ring === "outer" ? null : bed.ring === "single" ? wedge(107, 160, k) : wedge(R[bed.ring][0], R[bed.ring][1], k);
  const faces = useMemo(() => ORDER.map((n, i) => <g key={n}>
    <path d={wedge(17, 160, i)} fill={i % 2 ? "#cdbb93" : "#15131a"} /><path d={wedge(97, 107, i)} fill={i % 2 ? "#0c6b42" : "#a3162f"} /><path d={wedge(160, 170, i)} fill={i % 2 ? "#0c6b42" : "#a3162f"} /></g>), []);
  return (
    <span className="ws-board" style={{ "--mid": mid / 450 } as CSSProperties}>
      <svg viewBox="-225 -225 450 450" aria-hidden="true">
        <circle r="222" fill="#09080d" stroke="#2b2733" strokeWidth="3" />
        <g transform={`rotate(${-k * 18})`}>{faces}
          {ORDER.map((n, i) => { const a = ((i * 18 - 90) * Math.PI) / 180; return <text key={n} transform={`translate(${(193 * Math.cos(a)).toFixed(1)} ${(193 * Math.sin(a)).toFixed(1)}) rotate(${k * 18})`} textAnchor="middle" dominantBaseline="central" className={n === bed.n ? "hot" : ""}>{n}</text>; })}
          <circle r={R.outer} fill="#0c6b42" /><circle r={R.bull} fill="#c81d3c" />
          {hot && <path d={hot} className="bed" />}
        </g>
        {bed.n === 25 && <circle r={bed.ring === "bull" ? R.bull : R.outer} className="bed" />}
        <g className="ring" transform={`translate(0 ${-mid})`}><circle r="10" /></g>
        <g transform={`translate(0 ${-mid})`}><image className="shade" href={DART} x="-0.1" y="-85.9" width="48.5" height="86" /><g className="dart"><image href={DART} x="-0.1" y="-85.9" width="48.5" height="86" /></g></g>
      </svg>
    </span>
  );
}

const COLOURS = ["#ffd24a", "#ff2f7d", "#fff", "#b98cff", "#ffe9a3"];
function Confetti() {
  const bits = useMemo(() => Array.from({ length: 44 }, (_, i) => ({ left: `${(i * 37.7) % 100}%`, "--d": `${1.15 + ((i * 7) % 13) / 9}s`, "--t": `${2 + ((i * 5) % 9) / 6}s`, "--x": `${((i * 29) % 90) - 45}px`, "--r": `${300 + ((i * 83) % 600)}deg`, background: COLOURS[i % COLOURS.length] }) as CSSProperties), []);
  return <span className="ws-conf">{bits.map((b, i) => <i key={i} style={b} />)}</span>;
}
