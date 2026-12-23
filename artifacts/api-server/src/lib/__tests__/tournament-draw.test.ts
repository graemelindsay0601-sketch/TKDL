import { test } from "node:test";
import assert from "node:assert/strict";
import { planDraw, snakeGroups, groupStandings, knockoutQualifiers, knockoutRoundName, validateDrawSettings } from "../tournament-draw.ts";
import { pairedOpeningRound, tieState } from "../tournament-draw.ts";

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, seed: i + 1 }));

test("knockout of 6: an 8-slot bracket, top two seeds get byes, winners feed the right slots", () => {
  const plan = planDraw(players(6), { format: "single_elimination" });
  assert.equal(plan.knockoutSize, 8);
  assert.equal(plan.fixtures.length, 7);
  const r1 = plan.fixtures.filter(f => f.round === 1);
  assert.deepEqual(r1.map(f => [f.sideA, f.sideB, f.byeWinner]), [["p1", null, "p1"], ["p4", "p5", null], ["p2", null, "p2"], ["p3", "p6", null]]);
  assert.deepEqual(r1.map(f => f.next), [{ number: 5, slot: "a" }, { number: 5, slot: "b" }, { number: 6, slot: "a" }, { number: 6, slot: "b" }]);
  assert.deepEqual(plan.fixtures.find(f => f.number === 7), { number: 7, stage: "knockout", groupKey: null, round: 3, sideA: null, sideB: null, next: null, byeWinner: null });
});

test("groups: snake seeding, every pair in a group meets once, knockout sized to the qualifiers", () => {
  assert.deepEqual(snakeGroups(players(8), 2).map(g => g.entryIds), [["p1", "p4", "p5", "p8"], ["p2", "p3", "p6", "p7"]]);
  const plan = planDraw(players(8), { format: "groups_then_knockout", groups: 2, qualifiersPerGroup: 2 });
  const groupFixtures = plan.fixtures.filter(f => f.stage === "group");
  assert.equal(groupFixtures.length, 12);
  const pairs = new Set(groupFixtures.map(f => [f.sideA, f.sideB].sort().join("-")));
  assert.equal(pairs.size, 12);
  assert.equal(plan.knockoutSize, 4);
  const ko = plan.fixtures.filter(f => f.stage === "knockout");
  assert.deepEqual(ko.map(f => [f.number, f.round, f.sideA, f.sideB]), [[13, 1, null, null], [14, 1, null, null], [15, 2, null, null]]);
});

test("settings that can't work are explained", () => {
  assert.match(validateDrawSettings(1, { format: "single_elimination" })!, /at least two/);
  assert.match(validateDrawSettings(5, { format: "groups_then_knockout", groups: 3, qualifiersPerGroup: 1 })!, /at least 6/);
  assert.match(validateDrawSettings(8, { format: "groups_then_knockout", groups: 2, qualifiersPerGroup: 4 })!, /fewer than 4/);
  assert.equal(validateDrawSettings(9, { format: "groups_then_knockout", groups: 2, qualifiersPerGroup: 2 }), null);
});

test("group table: points, then leg difference, then the result between the two", () => {
  const ids = ["a", "b", "c"];
  const t = groupStandings(ids, [
    { sideA: "a", sideB: "b", winner: "b", legsA: 1, legsB: 2 },
    { sideA: "b", sideB: "c", winner: "c", legsA: 0, legsB: 2 },
    { sideA: "a", sideB: "c", winner: "a", legsA: 2, legsB: 1 },
  ]);
  // All on 2 points. Leg difference: a 0, b -1, c +1.
  assert.deepEqual(t.map(r => [r.entryId, r.points, r.legsFor - r.legsAgainst]), [["c", 2, 1], ["a", 2, 0], ["b", 2, -1]]);
  const tied = groupStandings(["x", "y"], [{ sideA: "x", sideB: "y", winner: "y", legsA: null, legsB: null }]);
  assert.deepEqual(tied.map(r => r.entryId), ["y", "x"]);
});

test("knockout from groups: winners first, then runners-up, so A1 meets B2", () => {
  const tables = [
    { key: "A", standings: groupStandings(["a1", "a2", "a3"], []) },
    { key: "B", standings: groupStandings(["b1", "b2", "b3"], []) },
  ];
  const q = knockoutQualifiers(tables, 2);
  assert.deepEqual(q, [{ id: "a1", seed: 1 }, { id: "b1", seed: 2 }, { id: "a2", seed: 3 }, { id: "b2", seed: 4 }]);
  const plan = planDraw(q, { format: "single_elimination" });
  assert.deepEqual(plan.fixtures.filter(f => f.round === 1).map(f => [f.sideA, f.sideB]), [["a1", "b2"], ["b1", "a2"]]);
});

test("round names", () => {
  assert.deepEqual([1, 2, 3, 4].map(r => knockoutRoundName(r, 4)), ["Last 16", "Quarter-finals", "Semi-finals", "Final"]);
});

test("own pairings: 1st v 2nd, 3rd v 4th, and the final joins the two winners", () => {
  const e = ["graeme", "ryan", "sean", "richard"].map(id => ({ id, seed: null }));
  const plan = planDraw(e, { format: "single_elimination", pairInOrder: true });
  const r1 = plan.fixtures.filter(f => f.round === 1);
  assert.deepEqual(r1.map(f => [f.sideA, f.sideB]), [["graeme", "ryan"], ["sean", "richard"]]);
  assert.deepEqual(r1.map(f => f.next), [{ number: 3, slot: "a" }, { number: 3, slot: "b" }]);
  assert.equal(plan.fixtures.length, 3);
  const odd = pairedOpeningRound(["a", "b", "c"].map(id => ({ id, seed: null })));
  assert.deepEqual(odd, [{ sideA: "a", sideB: null, byeWinner: "a" }, { sideA: "b", sideB: "c", byeWinner: null }]);
  assert.match(validateDrawSettings(4, { format: "groups_then_knockout", groups: 1, qualifiersPerGroup: 2, pairInOrder: true }) ?? "", /straight knockout/);
});

test("ties over nights: most nights wins, all nights are played, level needs a deciding leg", () => {
  const n = (w: "a" | "b") => ({ kind: "night" as const, winner: w });
  assert.deepEqual(tieState(4, []), { nightsA: 0, nightsB: 0, played: 0, winner: null, next: "night", nextNight: 1, deadRubber: false });
  // 23 Dec 2026: out of reach = through. The 4th night can still be played for the stats.
  const clinched = tieState(4, [n("a"), n("a"), n("a")]);
  assert.equal(clinched.winner, "a", "3-0 of 4 can't be caught");
  assert.equal(clinched.deadRubber, true); assert.equal(clinched.next, "night"); assert.equal(clinched.nextNight, 4);
  const rubberPlayed = tieState(4, [n("a"), n("a"), n("a"), n("b")]);
  assert.equal(rubberPlayed.winner, "a", "losing the dead rubber changes nothing"); assert.equal(rubberPlayed.next, null); assert.equal(rubberPlayed.deadRubber, false);
  assert.equal(tieState(4, [n("a"), n("a")]).winner, null, "2-0 of 4 can still be caught");
  assert.equal(tieState(5, [n("b"), n("b"), n("b")]).winner, "b", "3-0 of 5 is out of reach");
  assert.equal(tieState(5, [n("b"), n("a"), n("b")]).winner, null);
  assert.equal(tieState(4, [n("a"), n("b"), n("a"), n("a")]).winner, "a");
  const level = tieState(4, [n("a"), n("b"), n("b"), n("a")]);
  assert.equal(level.winner, null); assert.equal(level.next, "decider");
  assert.equal(tieState(4, [n("a"), n("b"), n("b"), n("a"), { kind: "decider", winner: "b" }]).winner, "b");
  assert.equal(tieState(1, [n("b")]).winner, "b");
});
