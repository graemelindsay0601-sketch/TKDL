import { test } from "node:test";
import assert from "node:assert/strict";
import { condenseGames, byPopularity } from "../game-list.ts";

const g = (key: string, plays = 0) => ({ key, plays });
const many = [g("a", 1), g("b", 50), g("c"), g("d", 9), g("e"), g("f", 300), g("g"), g("h", 2), g("i"), g("gauntlet"), g("j")];

test("most played first, unplayed keep their order", () => {
  assert.deepEqual(byPopularity(many).map(x => x.key), ["f", "b", "d", "h", "a", "c", "e", "g", "i", "gauntlet", "j"]);
});

test("short list: featured, then the top 6, then the selected game if hidden", () => {
  const r = condenseGames(many, { expanded: false, selectedKey: "j" });
  assert.deepEqual(r.shown.map(x => x.key), ["gauntlet", "f", "b", "d", "h", "a", "c", "j"]);
  assert.equal(r.hidden, 3);
});

test("expanded or short tabs show everything", () => {
  assert.equal(condenseGames(many, { expanded: true }).hidden, 0);
  assert.equal(condenseGames(many.slice(0, 8), { expanded: false }).shown.length, 8);
});
