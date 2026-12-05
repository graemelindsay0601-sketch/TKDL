import { test } from "node:test";
import assert from "node:assert/strict";
import { planBotX01Visit, gradedCheckoutChance, seededRandom } from "../../shared/darts-rules/index.ts";

const club = { avg: 62, sd: 12, checkoutPct: 0.34, hitAcc: 0.45 };

test("graded finishing: one-dart finishes keep the full chance; each extra dart needed costs one more hit", () => {
  assert.equal(gradedCheckoutChance(40, club), 0.34);
  assert.ok(Math.abs(gradedCheckoutChance(81, club) - 0.34 * 0.45) < 1e-9);
  assert.ok(Math.abs(gradedCheckoutChance(141, club) - 0.34 * 0.45 * 0.45) < 1e-9);
  assert.equal(gradedCheckoutChance(169, club), 0, "no finish from 169");
});

test("without the option the planner is unchanged, dart for dart (Career's seeded replays depend on it)", () => {
  for (const rem of [40, 81, 121, 170, 301, 501]) {
    const a = planBotX01Visit(rem, club, { doubleOut: true, rng: seededRandom(`flat:${rem}`) });
    const b = planBotX01Visit(rem, club, { doubleOut: true, rng: seededRandom(`flat:${rem}`), gradedFinish: false });
    assert.deepEqual(a, b);
  }
});

test("graded finishing makes big finishes rarer and leaves small ones alone", () => {
  const rate = (rem: number, graded: boolean) => {
    const rng = seededRandom(`rate:${rem}:${graded}`); let n = 0;
    for (let i = 0; i < 4000; i++) if (planBotX01Visit(rem, club, { doubleOut: true, rng, gradedFinish: graded }).reduce((s, d) => s + d.value, 0) === rem) n++;
    return n / 4000;
  };
  assert.ok(Math.abs(rate(40, true) - rate(40, false)) < 0.05);
  assert.ok(rate(141, true) < 0.12 && rate(141, false) > 0.28);
});
