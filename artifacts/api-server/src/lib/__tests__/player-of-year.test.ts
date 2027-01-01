import test from "node:test";
import assert from "node:assert/strict";
import { playerOfYear } from "../player-of-year.ts";
const p = (name: string, titles: number, points: number, won: number, played: number) => ({ name, titles, points, won, played });

test("level on titles goes to season points, not to whoever played most (2026's real figures)", () => {
  const r = playerOfYear([p("Sean", 4, 675, 71, 95), p("Graeme", 4, 848, 58, 74), p("Richard", 1, 154, 60, 110)])!;
  assert.equal(r.name, "Graeme"); assert.equal(r.detail, "4 monthly titles");
  assert.equal(r.why, "Level with Sean on titles. Decided on season points, 848 to 675.");
});
test("more titles always wins, whatever the points", () => {
  assert.deepEqual(playerOfYear([p("A", 3, 10, 5, 20), p("B", 2, 900, 80, 90)]), { name: "A", detail: "3 monthly titles", why: null });
});
test("then win rate, then it's shared", () => {
  const r = playerOfYear([p("A", 2, 100, 30, 60), p("B", 2, 100, 9, 10)])!; assert.equal(r.name, "B"); assert.match(r.why!, /win rate, 90% to 50%/);
  const s = playerOfYear([p("A", 2, 100, 5, 10), p("B", 2, 100, 10, 20)])!; assert.equal(s.name, "A and B"); assert.match(s.why!, /shared/);
});
test("no titles yet: season points; nobody at all: no award", () => {
  assert.equal(playerOfYear([p("A", 0, 20, 9, 10), p("B", 0, 50, 3, 10)])!.name, "B"); assert.equal(playerOfYear([]), null);
});
