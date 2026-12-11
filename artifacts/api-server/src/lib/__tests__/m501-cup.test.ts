import { test } from "node:test";
import assert from "node:assert/strict";
import { rankCup, cupChampion } from "../m501-cup.ts";

test("Cup ranks by points, then wins, then who got there first", () => {
  const r = rankCup([
    { playerId: 1, name: "A", points: 40, wins: 3, lastAt: "2026-12-09T20:00:00Z" },
    { playerId: 2, name: "B", points: 40, wins: 2, lastAt: "2026-12-08T20:00:00Z" },
    { playerId: 3, name: "C", points: 40, wins: 3, lastAt: "2026-12-08T19:00:00Z" },
    { playerId: 4, name: "D", points: 55, wins: 1, lastAt: "2026-12-10T20:00:00Z" },
    { playerId: 5, name: "E", points: 0, wins: 0, lastAt: "2026-12-10T20:00:00Z" },
  ]);
  assert.deepEqual(r.map(x => x.playerId), [4, 3, 1, 2]);
  assert.deepEqual(r.map(x => x.pos), [1, 2, 3, 4]);
  assert.equal(cupChampion([])?.playerId, undefined);
  assert.equal(cupChampion([{ playerId: 9, name: "Z", points: 0, wins: 0, lastAt: "" }]), null);
});
