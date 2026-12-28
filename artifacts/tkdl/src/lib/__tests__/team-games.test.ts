import { test } from "node:test";
import assert from "node:assert/strict";
import { teamVersion } from "../team-games.ts";

const g = (key: string, engine: string, config: object) => ({ id: 1, key, name: key, engine, category: "x01", description: "", config: JSON.stringify(config), enabled: true }) as any;

test("plain X01 and Cricket go on the team scorers", () => {
  const x = teamVersion(g("701_double_out", "X01", { startingScore: 701, doubleIn: false, doubleOut: true, trebleOut: false }), 2);
  assert.equal(x.engine, "TeamX01"); assert.deepEqual(JSON.parse(x.config as string), { startingScore: 701, doubleOut: true, teamSize: 2 });
  const straight = teamVersion(g("501_straight_out", "X01", { startingScore: 501, doubleOut: false }), 3);
  assert.equal(JSON.parse(straight.config as string).doubleOut, false);
  const c = teamVersion(g("cutthroat_cricket", "Cricket", { cutThroat: true, includesBull: true }), 2);
  assert.equal(c.engine, "TeamCricket"); assert.equal(JSON.parse(c.config as string).cutThroat, true);
});

test("anything else is played side v side on the singles scorer", () => {
  assert.equal(teamVersion(g("501_double_in", "X01", { startingScore: 501, doubleIn: true, doubleOut: true }), 2).engine, "X01");
  assert.equal(teamVersion(g("x01_handicap", "X01", { startingScore: 501, p1StartingScore: 501, p2StartingScore: 301 }), 2).engine, "X01");
  assert.equal(teamVersion(g("bull_finish", "X01", { startingScore: 501, bullFinish: true }), 2).engine, "X01");
  assert.equal(teamVersion(g("cricket_no_bull", "Cricket", { includesBull: false }), 2).engine, "Cricket");
  assert.equal(teamVersion(g("around_the_world", "AroundTheClock", {}), 2).engine, "AroundTheClock");
});
