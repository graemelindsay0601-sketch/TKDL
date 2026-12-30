/**
 * What the real dice rolled, played out (Graeme, 30 Dec 2026: "a little cutscene after the dice have been selected"). The dice
 * land, then each side acts out what it does to the visit, and it's on to throwing by itself. A tap skips it.
 */
import { useEffect, useRef, type CSSProperties } from "react";
import { isLite } from "@/lib/motion-mode";
import { brief, colourName, side, type Colour, type Side, type Visit } from "@/lib/dice-darts";
import { DareArt } from "./DareArt";
import { DiceStage } from "./DiceStage";
import "./dice-scenes.css";

const KEY = "tkdl_dice_scenes";
export const scenesOn = () => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
export const setScenes = (on: boolean) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* only a convenience */ } };

function useEnd(ms: number, onDone: () => void) {
  const done = useRef(onDone); done.current = onDone;
  useEffect(() => { const t = setTimeout(() => done.current(), ms); return () => clearTimeout(t); }, [ms]);
}
const v = (at: number) => ({ "--at": `${at}s` }) as CSSProperties;

export function RollScene({ name, roll, visit, others, thrown, short, onDone }: { name: string; roll: Side[]; visit: Visit; others: string[]; /** The app rolled it: make a show of the throw. */ thrown?: boolean; /** Cutscenes are off: just the roll and what it was. */ short?: boolean; onDone: () => void }) {
  const still = isLite(), sides = roll.map(side), n = sides.length, land = still ? 0 : thrown ? 2.05 + (n - 1) * .26 : 1.05 + (n - 1) * .13, gap = short ? .12 : .55, len = still ? 2200 + n * 500 : (land + (short ? 1.1 + n * .35 : 1.75 + (n - 1) * (gap + .35))) * 1000;
  useEnd(len, onDone);
  const info = { from: visit.from, left: visit.left, others };
  return (
    <button type="button" className={`dd-scene${n > 1 ? " multi" : ""}${thrown ? " thrown" : ""}`} style={{ "--len": `${len}ms`, "--hit": `${land - .03}s` } as CSSProperties} onClick={onDone} aria-label={`${sides.map(s => s.name).join(", ")}. ${brief(roll, visit)} Tap to start throwing`}>
      <span className="rays" /><span className="flash" />
      <p className="who">{thrown ? `${name} rolls` : `${name} rolled`}</p>
      <DiceStage dice={sides.map(s => ({ die: s.die, side: s.key }))} how={thrown ? "throw" : "tumble"} again />
      {n === 1 ? <div className={`one ${sides[0].die}`} style={v(land)}><h2>{sides[0].name}</h2>{!short && <DareArt k={sides[0].key} info={info} />}<p>{sides[0].rule}</p></div>
        : <ul className="rows">{sides.map((s, i) => <li key={s.key} className={s.die} style={v(land + i * gap)}>{short ? <i /> : <DareArt k={s.key} info={info} />}<span><b>{s.name}</b><small>{s.rule}</small></span></li>)}</ul>}
      {sides.some(s => s.clear) && <p className="safe">Keep everyone well back.</p>}
      <span className="go"><i />Tap to start throwing</span>
    </button>
  );
}

/** One dice a leg: the dice that's been picked drops in. */
export function LegScene({ colour, name, onDone }: { colour: Colour; name: string; onDone: () => void }) {
  const len = isLite() ? 1200 : 1900;
  useEnd(len, onDone);
  return (
    <button type="button" className={`dd-scene leg ${colour}`} style={{ "--len": `${len}ms` } as CSSProperties} onClick={onDone} aria-label={`${name} picks ${colourName(colour)}. Tap to carry on`}>
      <span className="rays" />
      <p className="who">{name} picks</p>
      <DiceStage dice={[{ die: colour, side: null }]} />
      <h2 style={v(.15)}>{colourName(colour)}</h2>
      <p className="who">{colour === "normal" ? "No dice this leg, just darts" : "Everyone rolls this one until the leg is won"}</p>
      <span className="go"><i />Tap to carry on</span>
    </button>
  );
}
