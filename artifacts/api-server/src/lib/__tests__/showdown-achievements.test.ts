import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateShowdown, type ShowdownMonth } from "../achievements-v2/areas.ts";
import { CATALOGUE } from "../achievements-v2/catalogue.ts";

const at = new Date("2027-02-01T00:05:00Z");
const base: ShowdownMonth = { finished: true, finishedAt: at, team: "a", teamWon: true, captain: false, pickNo: 3, lastPickNo: 8,
  myWins: 2, myLosses: 1, teamBestWins: 4, opponents: 5, lastGameAt: at };

test("Showdown achievements are in the catalogue", () => {
  for (const k of ["showdown-wins", "showdowns-won", "skipper", "number-one-pick", "last-pick-hero", "clean-sheet"]) assert.ok(CATALOGUE.some(d => d.key === k), k);
});

test("captain of the winning team gets Skipper; first pick on the winning team gets Number One Pick", () => {
  assert.ok(evaluateShowdown([{ ...base, captain: true, pickNo: null }]).feats.skipper);
  assert.ok(evaluateShowdown([{ ...base, pickNo: 1 }]).feats.numberOnePick);
  assert.equal(evaluateShowdown([{ ...base, pickNo: 1, teamWon: false }]).feats.numberOnePick, undefined);
});

test("Last Pick Hero: picked last and top of your team for wins (win or lose the month)", () => {
  assert.ok(evaluateShowdown([{ ...base, pickNo: 8, myWins: 4, teamBestWins: 4, teamWon: false }]).feats.lastPickHero);
  assert.equal(evaluateShowdown([{ ...base, pickNo: 8, myWins: 3, teamBestWins: 4 }]).feats.lastPickHero, undefined);
  assert.equal(evaluateShowdown([{ ...base, pickNo: null, myWins: 4, teamBestWins: 4 }]).feats.lastPickHero, undefined, "shared-out players weren't picked");
});

test("Clean Sheet needs a win over every player on the other team and no losses", () => {
  assert.ok(evaluateShowdown([{ ...base, myWins: 7, myLosses: 0, opponents: 5, beaten: 5 }]).feats.cleanSheet);
  assert.equal(evaluateShowdown([{ ...base, myWins: 7, myLosses: 0, opponents: 5, beaten: 4 }]).feats.cleanSheet, undefined, "beat the same players twice");
  assert.equal(evaluateShowdown([{ ...base, myWins: 6, myLosses: 1, opponents: 5, beaten: 5 }]).feats.cleanSheet, undefined);
});

test("nothing team-based until the month is settled, but game wins count straight away", () => {
  const f = evaluateShowdown([{ ...base, finished: false, finishedAt: null, captain: true }, { ...base, myWins: 3 }]);
  assert.equal(f.feats.skipper, undefined);
  assert.equal(f.metrics.showdownWins, 5);
  assert.equal(f.metrics.showdownTitles, 1);
});
