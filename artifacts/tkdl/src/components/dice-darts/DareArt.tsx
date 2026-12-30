/** Eighteen little scenes, one for each side of the dice: they act out what the roll does to the visit. Drawn in code; the movement is in dice-scenes.css. */
import type { ReactNode } from "react";
import type { Side } from "@/lib/dice-darts";

export type SceneInfo = { from: number; left: number; others: string[] };

const Dart = () => <>
  <path className="tip" d="M72 0 52 -1.6V1.6Z" /><rect className="brl" x="24" y="-3.8" width="29" height="7.6" rx="3.4" /><path className="grip" d="M31-3.8v7.6M36-3.8v7.6M41-3.8v7.6M46-3.8v7.6" />
  <rect className="sft" x="8" y="-1.5" width="17" height="3" /><path className="fl" d="M-3-11 13-2V2L-3 11 3 0Z" />
</>;
/** A dart standing still at x,y; `a` names the movement it makes. */
const D = ({ x, y, a = "", s = 1, r = 0 }: { x: number; y: number; a?: string; s?: number; r?: number }) => <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}><g className={`dart ${a}`}><Dart /></g></g>;

const at = (r: number, deg: number) => `${(r * Math.sin(deg * Math.PI / 180)).toFixed(2)} ${(-r * Math.cos(deg * Math.PI / 180)).toFixed(2)}`;
const wedge = (i: number, a: number, b: number) => { const s = i * 18 - 9, e = s + 18; return `M${at(a, s)}A${a} ${a} 0 0 1 ${at(a, e)}L${at(b, e)}A${b} ${b} 0 0 0 ${at(b, s)}Z`; };
const Board = ({ x, y, r = 50, a = "" }: { x: number; y: number; r?: number; a?: string }) => <g transform={`translate(${x} ${y}) scale(${r / 50})`} className={`board ${a}`}>
  <circle r="56" className="rim" />
  {Array.from({ length: 20 }, (_, i) => <g key={i} className={i % 2 ? "pale" : "dark"}><path className="bed" d={wedge(i, 5, 46)} /><path className="ring trb" d={wedge(i, 27, 31)} /><path className="ring dbl" d={wedge(i, 46, 50)} /></g>)}
  <circle r="6.5" className="b25" /><circle r="3" className="b50" />
</g>;
const Tile = ({ x, n, a = "" }: { x: number; n: string | number; a?: string }) => <g transform={`translate(${x} 60)`}><g className={`tile ${a}`}><rect x="-23" y="-27" width="46" height="54" rx="12" /><text y="11">{n}</text>{a.includes("no") && <path className="strike" d="M-19 21 19-21" />}</g></g>;
const Man = ({ kneel, a }: { kneel?: boolean; a: string }) => <g className={`man ${a}`}>{kneel
  ? <><circle cx="0" cy="-10" r="9" /><path d="M0 1V26M0 7 27-1M0 26 20 28 20 48M0 26-3 47-22 48" /></>
  : <><circle cx="0" cy="-36" r="9" /><path d="M0-25V8M0-18 28-27M0 8 9 48M0 8-9 48" /></>}</g>;

const ART: Record<Side, (i: SceneInfo) => ReactNode> = {
  single_use: () => <><Tile x={82} n={20} a="hit-then no" /><D x={6} y={60} a="fly-in" /><Tile x={148} n={19} /><Tile x={204} n={18} /></>,
  extra_turn: () => <>{[0, 1, 2].map(i => <D key={i} x={26} y={32 + i * 28} a={`in-l d${i}`} />)}{[0, 1, 2].map(i => <D key={i} x={138} y={32 + i * 28} a={`in-r hot d${i + 4}`} />)}<text className="plus late" x="120" y="70">+</text></>,
  even: () => <>{[19, 20, 7, 12].map((n, i) => <Tile key={n} x={33 + i * 58} n={n} a={n % 2 ? `no d${i}` : "yes"} />)}</>,
  odd: () => <>{[20, 19, 12, 7].map((n, i) => <Tile key={n} x={33 + i * 58} n={n} a={n % 2 ? "yes" : `no d${i}`} />)}</>,
  counter: i => { const who = i.others.slice(0, 3), gap = 100 / who.length; return <>
    <g transform="translate(38 60)"><g className="burst"><circle r="25" /><text y="7" className="sm">You</text></g></g>
    {who.map((n, k) => { const y = 10 + gap * (k + .5); return <g key={k}><path className={`bolt d${k}`} pathLength={1} d={`M66 60C100 60 104 ${y} 138 ${y}`} /><g transform={`translate(188 ${y})`}><g className={`victim d${k}`}><rect x="-46" y="-14" width="92" height="28" rx="14" /><text y="6" className="sm">{n.length > 9 ? `${n.slice(0, 8)}…` : n}</text></g></g></g>; })}</>; },
  place: () => <><Board x={172} y={60} r={48} /><circle className="aim" cx="172" cy="28" r="9" /><g className="slow-place"><g transform="translate(104 48) rotate(-16)"><g className="dart"><Dart /></g></g></g></>,
  double_points: () => <><g className="gone"><Tile x={74} n={20} /></g><text className="big slam" x="126" y="77">×2</text><g className="late2"><Tile x={184} n={40} a="yes" /></g></>,
  off_hand: () => <><g transform="translate(56 76)"><g className="fade"><circle r="33" className="hand" /><text y="5" className="xs">Strong</text></g></g><g transform="translate(184 76)"><g className="light"><circle r="33" className="hand on" /><text y="5" className="xs">Weaker</text></g></g><D x={84} y={24} a="swap" /></>,
  bonus50: i => i.from > i.left ? <><text className="big old" x="66" y="76">{i.from}</text><text className="mid slam gold" x="66" y="30">−50</text><path className="arrow late" d="M112 60H140M131 51 141 60 131 69" /><text className="big new" x="188" y="76">{i.left}</text></> : <><text className="big" x="120" y="66">{i.left}</text><text className="sm" x="120" y="98">Too low for the 50</text></>,
  lose_dart: () => <><D x={84} y={26} a="in-l d0" /><D x={84} y={56} a="in-l d1" /><D x={84} y={86} a="drop" /></>,
  extra_dart: () => <>{[0, 1, 2].map(i => <D key={i} x={84} y={20 + i * 26} a={`in-l d${i}`} />)}<D x={84} y={98} a="in-r hot d4" /></>,
  double_in: () => <><Board x={120} y={60} r={52} a="only-dbl" /><D x={4} y={37} a="to-dbl" r={8} /></>,
  no_flights: () => <><D x={74} y={32} a="bare d0" s={1.25} /><D x={74} y={60} a="bare d1" s={1.25} /><D x={74} y={88} a="bare d2" s={1.25} /></>,
  flights_first: () => <><Board x={184} y={60} r={48} /><D x={16} y={60} a="flip" s={1.4} /></>,
  three_together: () => <><Board x={182} y={60} r={50} /><g className="volley">{[-13, 0, 13].map(y => <D key={y} x={82} y={60 + y} />)}</g></>,
  kneel: () => <><Board x={192} y={52} r={42} /><path className="floor" d="M18 112H226" /><g transform="translate(64 64)"><Man a="stand" /></g><g transform="translate(64 64)"><Man kneel a="down" /></g></>,
  steps_back: () => <><Board x={192} y={54} r={40} /><path className="floor" d="M10 112H232" /><path className="oche" d="M132 98V112" /><g transform="translate(108 64)"><g className="back"><Man a="" /></g></g><path className="arrow late" d="M116 104H72M80 97 71 104 80 111" /></>,
  bull_only: () => <><Board x={120} y={60} r={52} a="only-bull" /><circle className="halo" cx="120" cy="60" r="11" /></>,
};

export const DareArt = ({ k, info }: { k: Side; info: SceneInfo }) => <svg className="dda" viewBox="0 0 240 120" aria-hidden="true">{ART[k](info)}</svg>;
