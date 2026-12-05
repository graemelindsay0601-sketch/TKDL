import { test } from "node:test";
import assert from "node:assert/strict";
import { gamePopularity } from "../game-popularity.ts";

const types = [{ key: "501_double_out", name: "501 – Double Out" }, { key: "cricket", name: "Cricket" }, { key: "around_the_world", name: "Around the World" }];

test("keys, names and old short forms all count for the same game", () => {
  const p = gamePopularity([
    { raw: "501", n: 300 }, { raw: "501_double_out", n: 5 }, { raw: "Cricket", n: 8 }, { raw: "cricket", n: 260 },
    { raw: "Around the world", n: 2 }, { raw: "atc", n: 10 }, { raw: "Treble out (Double or nothing)", n: 1 },
  ], types);
  assert.deepEqual(p, { "501_double_out": 305, cricket: 268, around_the_world: 2 });
});
