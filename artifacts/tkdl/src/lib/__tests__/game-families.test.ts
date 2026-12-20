import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFamilies, familyOfKey, resolveX01, x01ChoiceOf, x01Name, CUSTOM_X01_KEY } from "../game-families.ts";

const games = JSON.parse(readFileSync(new URL("./fixtures/game-types.json", import.meta.url), "utf8"));
const fams = buildFamilies(games);
const x01 = fams.find(f => f.id === "x01")!;

test("every non-team game is offered exactly once, best-of copies left out", () => {
  const offered = fams.flatMap(f => f.members.map(m => m.key));
  assert.equal(new Set(offered).size, offered.length, "a game is in two families");
  for (const g of games) {
    if (g.category === "team" || g.enabled === false) continue;
    const hidden = ["501_bo3", "501_bo5", "501_bo7", "301_bo3", "701_bo3"].includes(g.key);
    assert.equal(offered.includes(g.key), !hidden, g.key);
  }
});

test("far fewer tiles than games", () => {
  const n = games.filter((g: any) => g.category !== "team").length;
  assert.ok(fams.length < n - 25, `${fams.length} tiles for ${n} games`);
});

test("X01 choices use the real game when one exists", () => {
  assert.equal(resolveX01({ p1: 501, p2: 501, doubleIn: false, out: "double" }, x01.members).key, "501_double_out");
  assert.equal(resolveX01({ p1: 301, p2: 301, doubleIn: true, out: "double" }, x01.members).key, "301_double_in");
  assert.equal(resolveX01({ p1: 501, p2: 501, doubleIn: false, out: "master" }, x01.members).key, "501_master_out");
  assert.equal(resolveX01({ p1: 2001, p2: 2001, doubleIn: false, out: "double" }, x01.members).key, "2001_double_out");
});

test("anything else becomes the custom X01 game with the right rules", () => {
  const g = resolveX01({ p1: 801, p2: 801, doubleIn: true, out: "treble" }, x01.members);
  assert.equal(g.key, CUSTOM_X01_KEY);
  const c = JSON.parse(g.config!);
  assert.deepEqual([c.p1StartingScore, c.p2StartingScore, c.doubleIn, c.doubleOut, c.trebleOut, c.masterOut], [801, 801, true, false, true, false]);
  const h = resolveX01({ p1: 501, p2: 301, doubleIn: false, out: "double" }, x01.members);
  assert.equal(h.key, CUSTOM_X01_KEY); assert.match(h.name, /501 v 301/);
});

test("round trip: a picked game opens the sheet on the same settings", () => {
  for (const g of x01.members) {
    const c = x01ChoiceOf(g);
    assert.equal(resolveX01(c, x01.members).key, g.key, g.key);
  }
  assert.deepEqual(x01ChoiceOf(resolveX01({ p1: 451, p2: 301, doubleIn: false, out: "straight" }, x01.members)), { p1: 451, p2: 301, doubleIn: false, out: "straight" });
});

test("names read plainly", () => {
  assert.equal(x01Name({ p1: 501, p2: 501, doubleIn: false, out: "double" }), "501 Double Out");
  assert.equal(x01Name({ p1: 701, p2: 701, doubleIn: true, out: "double" }), "701 Double In/Out");
  assert.equal(x01Name({ p1: 501, p2: 301, doubleIn: false, out: "straight" }), "501 v 301 Straight Out");
});

test("old keys still find their family", () => {
  assert.equal(familyOfKey(fams, "501_bo5")?.id, "x01");
  assert.equal(familyOfKey(fams, CUSTOM_X01_KEY)?.id, "x01");
  assert.equal(familyOfKey(fams, "tactics")?.id, "cricket");
});
