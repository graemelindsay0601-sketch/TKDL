import { cleanOptions, colourName, coloursOf, DICE, LEAFLET, SIDES, sidesOf, type DiceOptions, type DieKey, type Every, type Side } from "@/lib/dice-darts";
import { DIE_INFO, InfoButton, type Info } from "./DiceInfo";
import "./dice-darts.css";

const EVERY: [Every, string][] = [["visit", "Visit"], ["leg", "Leg"], ["set", "Set"], ["match", "Match"]];
const SAYS: Record<Every, string> = {
  visit: "A new roll before every visit.", leg: "Roll at the start of a leg and you're stuck with it until the next one.",
  set: "Roll at the start of a set and you're stuck with it until the next one.", match: "One roll each, for the whole match.",
};
const FIVE: [number, string][] = [[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]];
const HOW: Record<DiceOptions["use"], string> = {
  leg: "Whoever throws first picks the dice, and everyone is stuck with it for the whole leg.", stack: "Roll them all and every effect counts at once.", choose: "Roll whichever one you fancy each time.",
};
/** Three ready-made ways to play; anything else is your own mix. */
const WAYS: { key: string; name: string; text: string; set: Partial<DiceOptions>; info: string[] }[] = [
  { key: "leaflet", name: "Official rules", text: "One dice for the whole leg, rolled before every visit", set: LEAFLET, info: [
    "Whoever throws first picks one dice for the leg: Noob, Casual or Corrupt.", "Everyone rolls that same dice before every visit, right up to the finish. No swapping once the first roll is in.",
    "Do what it lands on, then throw. Win the leg on a double as usual.", "New leg, new choice: the next player picks."] },
  { key: "stack", name: "All three at once", text: "Roll the lot, and every effect counts", set: { ...LEAFLET, use: "stack" }, info: [
    "Roll all three dice before every visit.", "All three effects count together. Extra Turn with Lose a Dart, say, is four darts.", "Do everything they say, then throw. Win the leg on a double as usual."] },
  { key: "colours", name: "Every colour", text: "One colour for each leg, no swapping. Win legs on them all", set: { ...LEAFLET, colours: 2 }, info: [
    "Whoever throws first picks one colour for the leg: green Noob, blue Casual or red Corrupt.", "Everyone is stuck with that colour until the leg is won. You can't switch to an easier dice for the finish.",
    "Win the leg and it goes down as a win in that colour.", "First to the target on every colour wins the match. Extra wins on one colour don't make up for another.", "The next player picks for the next leg. A colour drops out once everyone has the wins they need on it."] },
];
const wayOf = (o: DiceOptions) => WAYS.find(w => (Object.keys(w.set) as (keyof DiceOptions)[]).every(k => (k === "colours" && w.key === "colours" ? o.colours > 0 : k === "normal" && w.key === "colours" ? true : JSON.stringify(o[k]) === JSON.stringify(w.set[k]))))?.key ?? null;
/** Dice Darts choices, on its own page. */
export function DiceSetup({ value: o, onChange, players, bullUp }: { value: DiceOptions; onChange: (o: DiceOptions) => void; players: number; bullUp?: { on: boolean; flip: () => void } }) {
  const set = (x: Partial<DiceOptions>) => onChange(cleanOptions({ ...o, ...x, ...(x.sets === 0 && o.every === "set" ? { every: "leg" as const } : {}) }));
  const toggleDie = (d: DieKey) => { const dice = o.dice.includes(d) ? o.dice.filter(x => x !== d) : DICE.map(x => x.key).filter(x => x === d || o.dice.includes(x)); if (dice.length) set({ dice }); };
  const toggleSide = (k: Side, d: DieKey) => {
    const out = o.out.includes(k) ? o.out.filter(x => x !== k) : [...o.out, k];
    if (sidesOf(d).some(s => !out.includes(s.key))) set({ out }); // every dice needs somewhere to land
  };
  const Seg = <T extends string | number>({ label, items, now, pick, off }: { label: string; items: [T, string][]; now: T; pick: (v: T) => void; off?: (v: T) => boolean }) =>
    <div className="dd-seg" role="group" aria-label={label}>{items.map(([v, l]) => <button type="button" key={v} aria-pressed={now === v} className={now === v ? "on" : ""} disabled={off?.(v)} onClick={() => pick(v)}>{l}</button>)}</div>;
  const Switch = ({ on, title, text, flip }: { on: boolean; title: string; text: string; flip: () => void }) =>
    <button type="button" role="switch" aria-checked={on} className="dd-switch" onClick={flip}><span><b>{title}</b><small>{text}</small></span><em aria-hidden="true"><i /></em></button>;
  const inPlay = SIDES.filter(s => o.dice.includes(s.die)), noob = o.dice.includes("noob");
  const counterTip = players >= 6 && o.every === "visit" && noob && !o.out.includes("counter");
  const way = wayOf(o);
  return (
    <div className="dd-setup">
      <section><h3>Got the dice?</h3>
        <div className="dd-got" role="group" aria-label="Got the dice?">
          <button type="button" aria-pressed={!o.virtual} className={o.virtual ? "" : "on"} onClick={() => set({ virtual: false })}><b>We've got them</b><small>Roll the real dice and tap in what you got</small></button>
          <button type="button" aria-pressed={o.virtual} className={o.virtual ? "on" : ""} onClick={() => set({ virtual: true })}><b>Roll them for us</b><small>No dice needed, the app rolls</small></button>
        </div></section>
      <section><h3>How to play it</h3>
        <div className="dd-ways">{WAYS.map(w => <div className="dd-opt" key={w.key}><button type="button" aria-pressed={way === w.key} className={`${w.key}${way === w.key ? " on" : ""}`} onClick={() => set(w.set)}>
          <span className="pips" aria-hidden="true"><i className="noob" /><i className="casual" /><i className="corrupt" /></span><span><b>{w.name}</b><small>{w.text}</small></span></button><InfoButton info={{ title: w.name, points: w.info } satisfies Info} /></div>)}</div>
        {!way && <p className="own">You're on your own mix. Tap one of these to go back to it.</p>}
      </section>
      {o.colours > 0 && <section><h3>Wins on each colour</h3>{Seg({ label: "Wins needed on each colour", items: [[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]], now: o.colours, pick: colours => set({ colours }) })}<p>That's at least {o.colours * coloursOf(o).length} legs.</p></section>}
      {!o.colours && <section className="dd-len"><h3>Match length</h3>
        {Seg({ label: "Legs or sets", items: [["legs", "Legs"], ["sets", "Sets"]], now: o.sets ? "sets" : "legs", pick: v => set(v === "sets" ? { sets: 3, legs: 3 } : { sets: 0, legs: 1 }) })}
        {o.sets ? <>
          <div className="row"><b>Sets to win</b>{Seg({ label: "Sets to win", items: FIVE, now: o.sets, pick: sets => set({ sets }) })}</div>
          <div className="row"><b>Legs per set</b>{Seg({ label: "Legs per set", items: FIVE, now: o.legs, pick: legs => set({ legs }) })}</div>
          <p>First to {o.sets} {o.sets === 1 ? "set" : "sets"}, first to {o.legs} {o.legs === 1 ? "leg" : "legs"} in each set.</p>
        </> : <>
          {Seg({ label: "Legs, first to", items: FIVE, now: o.legs, pick: legs => set({ legs }) })}
          <div className="row"><b>Or first to</b><div className="step">
            <button type="button" aria-label="Fewer legs" disabled={o.legs <= 1} onClick={() => set({ legs: o.legs - 1 })}>−</button><strong aria-live="polite">{o.legs}</strong><button type="button" aria-label="More legs" disabled={o.legs >= 15} onClick={() => set({ legs: o.legs + 1 })}>+</button></div></div>
          <p>{o.legs === 1 ? "One leg." : players > 2 ? `First to ${o.legs} legs.` : `First to ${o.legs} legs (best of ${o.legs * 2 - 1}).`}</p>
        </>}</section>}
      <section><h3>Start from</h3>{Seg({ label: "Start from", items: [[301, "301"], [501, "501"], [701, "701"]], now: o.start, pick: start => set({ start }) })}</section>
      {bullUp && Switch({ on: bullUp.on, title: "Bull-up first", flip: bullUp.flip, text: "Closest to the bull throws first. Otherwise it's the order you picked." })}
      {counterTip && <div className="dd-tip"><span>With {players} players, Counter Attack can make a leg go on for a very long time.</span><button type="button" onClick={() => toggleSide("counter", "noob")}>Leave it out</button></div>}
      <details className="dd-more"><summary>Change the rules<small>Dice, rolls, finishes and sides</small></summary><div>
      <section><h3>Dice in play</h3>
        <div className="dd-pick">{DICE.map(d => { const on = o.dice.includes(d.key); return (
          <div className="dd-opt die" key={d.key}><button type="button" aria-pressed={on} className={`${d.key}${on ? " on" : ""}`} onClick={() => toggleDie(d.key)}><span className="dd-die"><i /></span><strong>{d.name}</strong><small>{on ? "In play" : "Off"}</small></button><InfoButton info={DIE_INFO(d.key)} /></div>); })}</div>
      </section>
      {o.dice.length > 1 && <section><h3>How you use them</h3>
        {Seg({ label: "How you use them", items: [["leg", "One each leg"], ["stack", "Stack them"], ["choose", "Pick each roll"]], now: o.use, pick: use => set({ use }) })}
        <p>{HOW[o.use]}</p></section>}
      <section><h3>Roll every</h3>
        {Seg({ label: "Roll every", items: EVERY, now: o.every, pick: every => set({ every }), off: v => (v === "set" && !o.sets) || (o.use === "leg" && (v === "set" || v === "match")) })}
        <p>{SAYS[o.every]}</p></section>
      {o.use === "leg" && Switch({ on: o.normal, title: "Normal legs too", flip: () => set({ normal: !o.normal }), text: "A plain leg with no dice can be picked as well." })}
      {o.use === "leg" && <div className="dd-cw">
        {Switch({ on: o.colours > 0, title: "Wins on every colour", flip: () => set({ colours: o.colours ? 0 : 3 }), text: o.colours
          ? `First to ${o.colours} ${o.colours === 1 ? "win" : "wins"} on each: ${coloursOf(o).map(colourName).join(", ")}. That's at least ${o.colours * coloursOf(o).length} legs.` : "One colour for each leg, no swapping. Each leg you win counts for its colour, and you need them all." })}
      </div>}
      {o.every !== "visit" && Switch({ on: o.finishRoll, title: "Roll every visit on a finish", flip: () => set({ finishRoll: !o.finishRoll }),
        text: o.finishRoll ? "From 170 down, a fresh roll each visit, so nobody gets stuck." : "Even Only, Double Points and Bullseye Only could never finish, so land on one and you roll again." })}
      {noob && !o.out.includes("place") && Switch({ on: o.placeWins, title: "A placed dart can win", flip: () => set({ placeWins: !o.placeWins }),
        text: o.placeWins ? "Roll Place a Dart on a double and it's yours." : "The first dart can go anywhere except the winning double." })}
      <section><h3>Sides in play</h3>
        <div className="dd-out">{inPlay.map(s => { const on = !o.out.includes(s.key); return <button type="button" key={s.key} aria-pressed={on} className={`${s.die}${on ? "" : " off"}`} onClick={() => toggleSide(s.key, s.die)}>{s.name}</button>; })}</div>
        <p>Tap any you'd rather not have. Land on one and you roll again.</p></section>
      </div></details>
    </div>
  );
}
