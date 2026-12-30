import { DICE, SIDES, sidesOf, type DiceOptions, type DieKey, type Every, type Side } from "@/lib/dice-darts";
import "./dice-darts.css";

const EVERY: [Every, string][] = [["visit", "Visit"], ["leg", "Leg"], ["set", "Set"], ["match", "Match"]];
const SAYS: Record<Every, string> = {
  visit: "A new roll before every visit.", leg: "Roll at the start of a leg and you're stuck with it until the next one.",
  set: "Roll at the start of a set and you're stuck with it until the next one.", match: "One roll each, for the whole match.",
};
/** Dice Darts choices, on the practice Ready step. */
export function DiceSetup({ value: o, onChange, players }: { value: DiceOptions; onChange: (o: DiceOptions) => void; players: number }) {
  const set = (x: Partial<DiceOptions>) => onChange({ ...o, ...x });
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
  return (
    <div className="dd-setup">
      <section><h3>Dice in play</h3>
        <div className="dd-pick">{DICE.map(d => { const on = o.dice.includes(d.key); return (
          <button type="button" key={d.key} aria-pressed={on} className={`${d.key}${on ? " on" : ""}`} onClick={() => toggleDie(d.key)}><span className="dd-die"><i /></span><strong>{d.name}</strong><small>{on ? "In play" : "Off"}</small></button>); })}</div>
      </section>
      {o.dice.length > 1 && <section><h3>With more than one dice</h3>
        {Seg({ label: "With more than one dice", items: [["stack", "Roll all, stack them"], ["choose", "Pick one each roll"]], now: o.use, pick: use => set({ use }) })}</section>}
      <section><h3>Roll every</h3>
        {Seg({ label: "Roll every", items: EVERY, now: o.every, pick: every => set({ every }), off: v => v === "set" && !o.sets })}
        <p>{SAYS[o.every]}{!o.sets && " Set needs a match played in sets."}</p></section>
      {o.every !== "visit" && Switch({ on: o.finishRoll, title: "Roll every visit on a finish", flip: () => set({ finishRoll: !o.finishRoll }),
        text: o.finishRoll ? "From 170 down, a fresh roll each visit, so nobody gets stuck." : "Even Only, Double Points and Bullseye Only could never finish, so land on one and you roll again." })}
      {noob && !o.out.includes("place") && Switch({ on: o.placeWins, title: "A placed dart can win", flip: () => set({ placeWins: !o.placeWins }),
        text: o.placeWins ? "Roll Place a Dart on a double and it's yours." : "The first dart can go anywhere except the winning double." })}
      <section><h3>Start from</h3>{Seg({ label: "Start from", items: [[301, "301"], [501, "501"], [701, "701"]], now: o.start, pick: start => set({ start }) })}</section>
      <div className="dd-two">
        <section><h3>Sets, first to</h3>{Seg({ label: "Sets, first to", items: [[0, "None"], [2, "2"], [3, "3"]], now: o.sets, pick: sets => set({ sets, ...(!sets && o.every === "set" ? { every: "leg" as const } : {}) }) })}</section>
        <section><h3>Legs, first to</h3>{Seg({ label: "Legs, first to", items: [[1, "1"], [2, "2"], [3, "3"], [4, "4"]], now: o.legs, pick: legs => set({ legs }) })}</section>
      </div>
      {counterTip && <div className="dd-tip"><span>With {players} players, Counter Attack can make a leg go on for a very long time.</span><button type="button" onClick={() => toggleSide("counter", "noob")}>Leave it out</button></div>}
      <section><h3>Sides in play</h3>
        <div className="dd-out">{inPlay.map(s => { const on = !o.out.includes(s.key); return <button type="button" key={s.key} aria-pressed={on} className={`${s.die}${on ? "" : " off"}`} onClick={() => toggleSide(s.key, s.die)}>{s.name}</button>; })}</div>
        <p>Tap any you'd rather not have. Land on one and you roll again.</p></section>
    </div>
  );
}
