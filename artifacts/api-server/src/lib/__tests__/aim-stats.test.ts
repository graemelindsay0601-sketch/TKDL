import { test } from "node:test";
import assert from "node:assert/strict";
import { aimSummary } from "../aim-stats.ts";

test("each dart counts as a hit, same number, a neighbour or elsewhere", () => {
  const s = aimSummary([
    { aim: "T20", seg: 20, mult: 3 }, { aim: "T20", seg: 20, mult: 1 }, { aim: "T20", seg: 20, mult: 1 },
    { aim: "T20", seg: 5, mult: 1 }, { aim: "T20", seg: 1, mult: 3 }, { aim: "T20", seg: 0, mult: 1 },
    { aim: "D16", seg: 16, mult: 2 }, { aim: "D16", seg: 8, mult: 1 }, { aim: "DB", seg: 25, mult: 1 },
    { aim: "nonsense", seg: 20, mult: 1 },
  ]);
  assert.equal(s.darts, 9);
  assert.deepEqual(s.targets[0], { aim: "T20", n: 6, hit: 1, bed: 2, neighbours: [{ seg: 5, n: 1 }, { seg: 1, n: 1 }], other: 1 });
  assert.deepEqual(s.targets[1], { aim: "D16", n: 2, hit: 1, bed: 0, neighbours: [{ seg: 7, n: 0 }, { seg: 8, n: 1 }], other: 0 });
  assert.deepEqual(s.targets[2], { aim: "DB", n: 1, hit: 0, bed: 1, neighbours: [], other: 0 });
  assert.deepEqual(s.doubles, { n: 3, hit: 1 });
});
