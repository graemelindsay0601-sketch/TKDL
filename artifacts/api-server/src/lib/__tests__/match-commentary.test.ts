import test from "node:test";
import assert from "node:assert/strict";
import { commentary } from "../match-commentary.ts";
import { writeMatchReport } from "../match-report.ts";
import type { LegStory, Side } from "../leg-rebuild.ts";

/** A leg won by `winner` in `darts` darts (visits of 3, last one the checkout), the other left on `otherLeft`. */
function leg(winner: Side, darts: number, opts: { starter?: Side | null; checkout?: number; otherLeft?: number; finish?: string; set?: number; maxes?: number } = {}): LegStory {
  const co = opts.checkout ?? 40, visits: LegStory["visits"] = [];
  const nW = Math.ceil(darts / 3); let leftW = 501, leftL = 501;
  const scoringW = (501 - co) / (nW - 1);
  for (let i = 0; i < nW; i++) {
    const last = i === nW - 1;
    const sc = last ? leftW : (opts.maxes && i < opts.maxes ? 180 : Math.round(scoringW));
    const real = last ? leftW : Math.min(sc, leftW - co);
    leftW -= real; visits.push({ by: winner, score: real, left: leftW, n: last ? darts - 3 * (nW - 1) : 3 });
    if (!last) { const t = Math.min(60, leftL - (opts.otherLeft ?? 100)); leftL -= Math.max(0, t); visits.push({ by: winner === "W" ? "L" : "W", score: Math.max(0, t), left: leftL, n: 3 }); }
  }
  if (opts.otherLeft != null) { const v = visits.filter(x => x.by !== winner).at(-1); if (v) v.left = opts.otherLeft; }
  return { set: opts.set ?? null, leg: 1, starter: opts.starter === undefined ? null : opts.starter, winner, visits, finish: opts.finish ?? "D20" };
}
const names = { W: "Graeme", L: "Sean" };

test("a whitewash is called a whitewash, with the opening leg and the score", () => {
  const c = commentary([leg("W", 21, { starter: "W" }), leg("W", 24, { starter: "L" }), leg("W", 22, { starter: "W" })], { unit: "legs", bestOf: 5 }, names, 3)!;
  assert.equal(c.scoreline, "3–0"); assert.equal(c.angle, "whitewash"); assert.equal(c.formatPhrase, "a best of five");
  assert.match(c.paragraphs[0], /taking the opening leg in 21 darts on D20/);
  assert.match(c.paragraphs.at(-1)!, /3–0 whitewash/);
});

test("a comeback from 2-0 down to win the decider says both", () => {
  const c = commentary([leg("L", 21), leg("L", 24), leg("W", 18), leg("W", 20), leg("W", 22, { otherLeft: 32, finish: "D16" })], { unit: "legs", bestOf: 5 }, names, 1)!;
  assert.equal(c.angle, "comeback"); assert.equal(c.comebackFrom, "2–0");
  assert.match(c.paragraphs.at(-1)!, /From 2–0 down, Graeme forced a deciding leg/);
  assert.match(c.paragraphs.at(-1)!, /on D16 as Sean waited on 32/);
});

test("breaks of throw are only mentioned when who threw first is known", () => {
  const known = commentary([leg("L", 21, { starter: "W" }), leg("W", 18, { starter: "L" }), leg("W", 20, { starter: "W" }), leg("W", 25, { starter: "L" })], null, names, 2)!;
  assert.match(known.paragraphs.join(" "), /broke throw/);
  const unknown = commentary([leg("L", 21), leg("W", 18), leg("W", 20), leg("W", 25)], null, names, 2)!;
  assert.doesNotMatch(unknown.paragraphs.join(" "), /throw/);
});

test("big checkouts are told in the leg they happened, 180s once for the match", () => {
  const big = leg("L", 24, { checkout: 121, finish: "D18" });
  const co = big.visits.filter(v => v.by === "L").at(-1)!.score; // the checkout as recorded
  assert.ok(co >= 100);
  const c = commentary([leg("W", 21), big, leg("W", 15, { maxes: 1 }), leg("W", 21)], null, names, 4)!;
  const text = c.paragraphs.join(" ");
  assert.match(text, new RegExp(`Sean took out ${co} on D18 to win the second leg`));
  assert.match(text, /Graeme hit one 180 across the match\./);
  assert.equal(c.keyStats.find(k => k.label === "Highest checkout")!.loser, String(co));
});

test("set play is told set by set", () => {
  const legs = [leg("W", 18, { set: 1 }), leg("W", 18, { set: 1 }), leg("W", 18, { set: 1 }), leg("L", 18, { set: 2 }), leg("L", 18, { set: 2 }), leg("L", 18, { set: 2 }), leg("W", 18, { set: 3 }), leg("L", 18, { set: 3 }), leg("W", 18, { set: 3 }), leg("W", 18, { set: 3 })];
  const c = commentary(legs, { unit: "sets", bestOfSets: 3, bestOfLegsPerSet: 5 }, names, 5)!;
  assert.equal(c.scoreline, "2–1 in sets"); assert.equal(c.angle, "decider");
  assert.match(c.paragraphs[0], /^Graeme (took|won|claimed) the (first|opening) set .*\. Sean .*levelling the match by taking the second set .*\. At 1–1 in sets, it went to a deciding set\.$/);
  assert.match(c.paragraphs[1], /^In the decider, Graeme .*, Sean .*, then Graeme (closed it out|sealed it|finished the job) 3–1 on D20\.$/);
  assert.deepEqual(c.keyStats.slice(0, 2), [{ label: "Sets", winner: "2", loser: "1" }, { label: "Legs", winner: "6", loser: "4" }]);
});

test("the full report uses the legs: no '67 darts', no single-leg lines in a multi-leg match", () => {
  const r = writeMatchReport({ matchId: 9, gameType: "501_double_out", stake: 5, upset: false,
    winner: { name: "Graeme", darts: 67 }, loser: { name: "Sean", darts: 63 },
    story: { format: { unit: "legs", bestOf: 5 }, legs: [leg("W", 21), leg("W", 24), leg("W", 18)] } });
  const text = r.paragraphs.join(" ");
  assert.match(r.headline, /whitewash|blanks/i);
  assert.match(text, /3–0 in a best of five|took the win over Sean 3–0/);
  assert.doesNotMatch(text, /67|It took just/);
});

test("sets play is told set by set, with the deciding set leg by leg", () => {
  const f = { unit: "sets" as const, bestOfSets: 3, bestOfLegsPerSet: 3 };
  const c = commentary([
    leg("W", 15, { set: 1 }), leg("W", 18, { set: 1 }),
    leg("L", 18, { set: 2 }), leg("L", 21, { set: 2 }),
    leg("W", 18, { set: 3 }), leg("L", 21, { set: 3, starter: "W" }), leg("W", 21, { set: 3, otherLeft: 32, finish: "D16" }),
  ], f, names, 4)!;
  assert.equal(c.scoreline, "2–1 in sets");
  assert.equal(c.formatPhrase, "a best of three sets");
  assert.equal(c.angle, "decider");
  const text = c.paragraphs.join(" ");
  assert.match(text, /^Graeme (took|won|claimed) the (first|opening) set/);
  assert.match(text, /Sean .*second set/);
  assert.match(text, /At 1–1 in sets, it went to a deciding set\./);
  assert.match(text, /In the decider, Graeme .*, Sean .* against the throw, then it all came down to one leg, and Graeme .* on D16 as Sean waited on 32\./);
  assert.deepEqual(c.keyStats.slice(0, 2).map(k => [k.label, k.winner, k.loser]), [["Sets", "2", "1"], ["Legs", "4", "3"]]);
});

test("a straight-sets win names who led and never invents a decider", () => {
  const f = { unit: "sets" as const, bestOfSets: 3, bestOfLegsPerSet: 3 };
  const c = commentary([leg("L", 18, { set: 1 }), leg("W", 18, { set: 1 }), leg("W", 18, { set: 1 }), leg("W", 18, { set: 2, maxes: 1 }), leg("W", 18, { set: 2 })], f, names, 2)!;
  assert.equal(c.scoreline, "2–0 in sets");
  assert.notEqual(c.angle, "decider");
  const text = c.paragraphs.join(" ");
  assert.match(text, /(first|opening) set 2–1 from a leg down/);
  assert.match(text, /second set .* to take the match 2–0/);
  assert.doesNotMatch(text, /decid/);
  assert.match(text, /Graeme hit one 180 across the match\./);
});
