/**
 * Match commentary (pure, unit-tested): the story of an X01 match told leg by leg from its log
 * (leg-rebuild.ts). Every line comes from something recorded: who won each leg, who threw first
 * (when known), the darts, the finish, what the other player had left, 180s and ton-plus visits.
 * Nothing is said that the log can't back up: an older rebuilt match doesn't know who threw first,
 * so it never mentions breaks of throw.
 */
import type { LegStory, MatchFormat, Side } from "./leg-rebuild.ts";

export type Commentary = {
  /** e.g. "3–0", or "2–1 in sets". */
  scoreline: string;
  /** e.g. "a best of five" / "a best of three sets". */
  formatPhrase: string | null;
  /** The match told leg by leg, one paragraph per phase. */
  paragraphs: string[];
  /** The strongest angle for a headline, if there is one. */
  angle: "comeback" | "whitewash" | "decider" | null;
  comebackFrom: string | null;
  keyStats: { label: string; winner: string; loser: string }[];
};

const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen"];
const ORD = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth"];
const word = (k: number) => NUM[k] ?? String(k);
const ordinal = (k: number) => ORD[k] ?? `${k}th`;
const pick = <T,>(seed: number, list: T[]): T => list[Math.abs(seed) % list.length];
const other = (s: Side): Side => (s === "W" ? "L" : "W");

type LegFacts = {
  leg: LegStory; index: number; winner: Side; darts: number; checkout: number; finish: string | null;
  otherLeft: number | null; maxes: Record<Side, number>; broke: boolean | null; before: Record<Side, number>; after: Record<Side, number>;
};

function legFacts(legs: LegStory[]): LegFacts[] {
  const run: Record<Side, number> = { W: 0, L: 0 };
  let set: number | null = null;
  return legs.map((leg, index) => {
    if (leg.set !== set) { set = leg.set; if (leg.set != null) { run.W = 0; run.L = 0; } } // per-set leg score in set play
    const before = { ...run };
    run[leg.winner]++;
    const mine = leg.visits.filter(v => v.by === leg.winner);
    const theirs = leg.loserVisits === false ? null : leg.visits.filter(v => v.by !== leg.winner);
    const maxes = { W: leg.visits.filter(v => v.by === "W" && v.score === 180).length, L: leg.visits.filter(v => v.by === "L" && v.score === 180).length };
    return {
      leg, index, winner: leg.winner, darts: mine.reduce((n, v) => n + v.n, 0), checkout: mine.at(-1)?.score ?? 0, finish: leg.finish,
      otherLeft: theirs ? (theirs.at(-1)?.left ?? null) : null, maxes,
      broke: leg.starter ? leg.starter !== leg.winner : null, before, after: { ...run },
    };
  });
}

/** Tell the match. `names` are the match winner's and loser's names. */
export function commentary(legs: LegStory[], format: MatchFormat | null, names: Record<Side, string>, seed: number): Commentary | null {
  if (!legs.length) return null;
  const facts = legFacts(legs);
  const N = (s: Side) => names[s];
  const total = { W: facts.filter(f => f.winner === "W").length, L: facts.filter(f => f.winner === "L").length };
  const setPlay = format?.unit === "sets" && legs.every(l => l.set != null);

  // Scoreline and format.
  let scoreline = `${total.W}–${total.L}`;
  let setsWon: Record<Side, number> | null = null;
  if (setPlay) {
    setsWon = { W: 0, L: 0 };
    for (const s of new Set(legs.map(l => l.set!))) {
      const inSet = facts.filter(f => f.leg.set === s);
      const w = inSet.filter(f => f.winner === "W").length, l = inSet.length - w;
      if (w !== l) setsWon[w > l ? "W" : "L"]++;
    }
    scoreline = `${setsWon.W}–${setsWon.L} in sets`;
  }
  const formatPhrase = format ? (format.unit === "sets" ? `a best of ${word(format.bestOfSets)} sets` : format.bestOf > 1 ? `a best of ${word(format.bestOf)}` : "a single leg") : null;

  // Shape of the match (legs play): comeback, whitewash, decider.
  let worstDeficit = 0;
  for (const f of facts) worstDeficit = Math.max(worstDeficit, f.after.L - f.after.W);
  const comeback = !setPlay && worstDeficit >= 2;
  const comebackFrom = comeback ? `${facts.find(f => f.after.L - f.after.W === worstDeficit)!.after.L}–${facts.find(f => f.after.L - f.after.W === worstDeficit)!.after.W}` : null;
  const last = facts.at(-1)!;
  const decider = setPlay ? !!setsWon && setsWon.L === setsWon.W - 1 && setsWon.L > 0 : last.before.W === last.before.L && last.before.W > 0;
  const whitewash = !setPlay && total.L === 0 && total.W >= 3;
  const angle = comeback ? "comeback" : whitewash ? "whitewash" : decider ? "decider" : null;

  const finishText = (f: LegFacts) => {
    const out = f.finish ? (f.finish === "Bull" ? "the bull" : f.finish) : null;
    if (f.checkout >= 100) return `, finishing ${f.checkout}${out ? ` on ${out}` : ""}`;
    return out ? ` on ${out}` : "";
  };
  const waiting = (f: LegFacts) => (f.otherLeft != null && f.otherLeft > 1 && f.otherLeft <= 40 ? ` as ${N(other(f.winner))} waited on ${f.otherLeft}` : "");

  const paragraphs: string[] = [];
  if (!setPlay) {
    // 1. The opening leg.
    const first = facts[0];
    if (facts.length > 1) {
      const opener = pick(seed + 1, ["drew first blood", "struck first", "made the stronger start"]);
      const breakTxt = first.broke ? ` and broke throw straight away` : "";
      paragraphs.push(`${N(first.winner)} ${opener}${breakTxt}, taking the opening leg in ${first.darts} darts${finishText(first)}${waiting(first)}.`);
    }
    // 2. The middle: only what stood out, in order.
    const middle: string[] = [];
    for (let i = 1; i < facts.length - 1; i++) {
      const f = facts[i], who = N(f.winner), legNo = ordinal(i + 1);
      // A run of three or more on the bounce, said once at the end of the run.
      let runLen = 1; for (let j = i; j > 0 && facts[j - 1].winner === f.winner; j--) runLen++;
      const runEnds = facts[i + 1].winner !== f.winner;
      if (runLen >= 3 && runEnds) { middle.push(`${who} ${pick(seed + i, ["reeled off", "won", "rattled off"])} ${word(runLen)} legs on the bounce to lead ${f.after[f.winner]}–${f.after[other(f.winner)]}.`); continue; }
      if (runLen >= 3) continue;
      if (f.checkout >= 100) { middle.push(`${who} took out ${f.checkout}${f.finish ? ` on ${f.finish === "Bull" ? "the bull" : f.finish}` : ""} to win the ${legNo} leg${waiting(f)}.`); continue; }
      if (f.after[f.winner] === f.after[other(f.winner)]) { middle.push(`${who} ${pick(seed + i, ["hit back", "levelled", "drew level"])} at ${f.after.W}–${f.after.L}${f.broke ? " with a break of throw" : ""}${finishText(f)}${waiting(f)}.`); continue; }
      if (f.darts <= 15) { middle.push(`${who} won the ${legNo} leg in just ${f.darts} darts.`); continue; }
      if (f.broke) { middle.push(`${who} broke throw in the ${legNo} leg${finishText(f)}${waiting(f)}.`); continue; }
      if (f.otherLeft != null && f.otherLeft <= 40 && f.otherLeft > 1) { middle.push(`${who} edged the ${legNo} leg${finishText(f)}${waiting(f)}.`); continue; }
    }
    if (middle.length) paragraphs.push(middle.slice(0, 4).join(" "));
    // 3. How it ended.
    const W = N("W");
    if (facts.length === 1) paragraphs.push(`${W} won the only leg in ${last.darts} darts${finishText(last)}${waiting(last)}.`);
    else if (decider && comeback) paragraphs.push(`From ${comebackFrom} down, ${W} forced a deciding leg and ${pick(seed + 8, ["held their nerve", "got there first", "kept their cool"])}${finishText(last)}${waiting(last)}.`);
    else if (decider) paragraphs.push(`${pick(seed + 7, ["It went all the way to a deciding leg", "It came down to a last-leg decider", "Everything rode on the final leg"])} at ${last.before.W}–${last.before.L}, and ${W} ${pick(seed + 8, ["held their nerve", "got there first", "kept their cool"])}${finishText(last)}${waiting(last)}.`);
    else if (comeback) paragraphs.push(`From ${comebackFrom} down, ${W} turned it round and sealed it ${scoreline}${finishText(last)}${waiting(last)}.`);
    else if (whitewash) paragraphs.push(`${W} completed the ${scoreline} whitewash${finishText(last)}${last.darts <= 18 ? ` in ${last.darts} darts` : ""}.`);
    else paragraphs.push(`${W} ${pick(seed + 9, ["sealed it", "closed it out", "finished the job"])} ${scoreline} in the ${ordinal(facts.length)} leg${finishText(last)}${waiting(last)}.`);
  } else {
    // Set play: the story set by set, then the deciding set leg by leg.
    const sets = [...new Set(legs.map(l => l.set!))];
    const runSets: Record<Side, number> = { W: 0, L: 0 };
    const lines: string[] = [];
    let deciderPara: string | null = null;
    let saidQuick = false, saidTon = false;
    sets.forEach((s, i) => {
      const inSet = facts.filter(f => f.leg.set === s);
      const w = inSet.filter(f => f.winner === "W").length, l = inSet.length - w;
      const sw: Side = w > l ? "W" : "L"; const so = other(sw);
      const beforeSets = { ...runSets }; runSets[sw]++;
      const lastLeg = inSet.at(-1)!;
      const sc = `${Math.max(w, l)}–${Math.min(w, l)}`;
      const clean = Math.min(w, l) === 0;
      const fromBehind = inSet[0].winner === so; // lost the set's opening leg
      const isLast = i === sets.length - 1;
      const how = clean ? pick(seed + i, ["without dropping a leg", "without reply", `${sc}`]) : fromBehind ? `${sc} from a leg down` : `${sc}`;
      const quick = inSet.filter(f => f.winner === sw && f.darts <= 15).sort((x, y) => x.darts - y.darts)[0];
      const quickTxt = quick && !isLast && !saidQuick ? `, including a ${quick.darts}-dart leg` : ""; if (quickTxt) saidQuick = true;
      const ton = inSet.filter(f => f.winner === sw && f.checkout >= 100).sort((x, y) => y.checkout - x.checkout)[0];
      const tonTxt = ton && !isLast && !saidTon ? `${quickTxt ? " and" : ","} a ${ton.checkout} checkout` : ""; if (tonTxt) saidTon = true;
      if (isLast && decider && inSet.length >= 2) {
        lines.push(`At ${beforeSets.W}–${beforeSets.L} in sets, it went to a deciding set.`);
        const bits: string[] = [];
        inSet.forEach((f, k) => {
          const who = N(f.winner);
          if (k === inSet.length - 1) return;
          if (k === 0) bits.push(`${who} ${pick(seed + 20, ["struck first", "took the opening leg", "drew first blood"])}${f.darts <= 15 ? ` in ${f.darts} darts` : ""}${f.checkout >= 100 ? ` with a ${f.checkout} finish` : ""}`);
          else if (f.after.W === f.after.L) bits.push(`${who} ${pick(seed + 21 + k, ["pulled level", "levelled it up", "drew level"])}${f.broke ? " against the throw" : ""}`);
          else bits.push(`${who} went ${f.after[f.winner]}–${f.after[other(f.winner)]} up`);
        });
        const decidingLeg = lastLeg.before.W === lastLeg.before.L && lastLeg.before.W > 0;
        const end = decidingLeg
          ? `it all came down to one leg, and ${N(sw)} ${pick(seed + 8, ["held their nerve", "got there first", "kept their cool"])}${finishText(lastLeg)}${waiting(lastLeg)}`
          : `${N(sw)} ${pick(seed + 9, ["closed it out", "sealed it", "finished the job"])} ${sc}${finishText(lastLeg)}${waiting(lastLeg)}`;
        deciderPara = bits.length ? `${bits.join(", ")}, then ${end}.` : `${end}.`;
        deciderPara = `In the decider, ${deciderPara}`;
        return;
      }
      if (i === 0) { lines.push(`${N(sw)} ${pick(seed + 2, ["took the first set", "won the opening set", "claimed the first set"])} ${how}${quickTxt}${tonTxt}.`); return; }
      if (isLast) { lines.push(`${N(sw)} won the ${ordinal(i + 1)} set ${how} to take the match ${runSets.W}–${runSets.L}${finishText(lastLeg)}${waiting(lastLeg)}.`); return; }
      if (runSets.W === runSets.L) lines.push(`${N(sw)} ${pick(seed + 3 + i, ["hit back", "replied", "responded"])}, levelling the match by taking the ${ordinal(i + 1)} set ${how}${quickTxt}${tonTxt}.`);
      else lines.push(`${N(sw)} won the ${ordinal(i + 1)} set ${how}${quickTxt}${tonTxt} to lead ${runSets[sw]}–${runSets[so]}.`);
    });
    paragraphs.push(lines.join(" "));
    if (deciderPara) paragraphs.push(deciderPara);
  }

  // 180s across the match, said once.
  const max180 = { W: facts.reduce((n, f) => n + f.maxes.W, 0), L: facts.reduce((n, f) => n + f.maxes.L, 0) };
  if (facts.length > 1 && max180.W + max180.L > 0) {
    const say = (s: Side) => `${N(s)} hit ${max180[s] === 1 ? "one 180" : `${word(max180[s])} 180s`}`;
    paragraphs.push(max180.W && max180.L ? `${say("W")} to ${N("L")}'s ${word(max180.L)}.` : `${say(max180.W ? "W" : "L")} across the match.`);
  }

  // Key stats from the legs.
  const keyStats: Commentary["keyStats"] = [];
  if (setPlay && setsWon) keyStats.push({ label: "Sets", winner: String(setsWon.W), loser: String(setsWon.L) });
  if (facts.length > 1) keyStats.push({ label: "Legs", winner: String(total.W), loser: String(total.L) });
  const best = (s: Side) => { const d = facts.filter(f => f.winner === s).map(f => f.darts); return d.length ? `${Math.min(...d)} darts` : "—"; };
  if (facts.length > 1) keyStats.push({ label: "Best leg", winner: best("W"), loser: best("L") });
  const hiCo = (s: Side) => { const c = facts.filter(f => f.winner === s).map(f => f.checkout); return c.length ? String(Math.max(...c)) : "—"; };
  keyStats.push({ label: "Highest checkout", winner: hiCo("W"), loser: hiCo("L") });

  return { scoreline, formatPhrase, paragraphs, angle, comebackFrom, keyStats };
}
