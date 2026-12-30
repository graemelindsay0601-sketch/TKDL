import assert from "node:assert/strict";
import test from "node:test";
import { addDart, packThrows, undoTo, type Thrown } from "../dart-log.ts";
const d = (segment: number, multiplier = 1) => ({ segment, multiplier });
const visit = (log: Thrown[], seat: number, ...darts: [number, number?][]) => darts.forEach((x, i) => addDart(log, seat, i, d(...x)));

test("each person's darts are kept apart, visit by visit, misses included", () => {
  const log: Thrown[] = [];
  visit(log, 0, [20, 3], [5], [0]); visit(log, 1, [16, 2]); visit(log, 2, [25, 2], [1], [18]);
  assert.deepEqual(packThrows(log), [[0, [[20, 3], [5, 1], [0, 0]]], [1, [[16, 2]]], [2, [[25, 2], [1, 1], [18, 1]]]]);
});
test("undo inside a visit takes one dart; undo at the start of the next player's visit takes the last player's last dart", () => {
  const log: Thrown[] = [];
  visit(log, 0, [20], [20]); undoTo(log, 0, 1); assert.equal(log.length, 1);
  addDart(log, 0, 1, d(19)); addDart(log, 0, 2, d(18));
  undoTo(log, 0, 2); // the screen went from (player 2, 0 darts) back to (player 1, 2 darts)
  assert.deepEqual(packThrows(log), [[0, [[20, 1], [19, 1]]]]);
});
test("undoing a bot's dart leaves the person's darts alone", () => {
  const log: Thrown[] = [];
  visit(log, 0, [20], [20], [20]);
  undoTo(log, 1, 2);
  assert.equal(log.length, 3);
});
test("an undo that jumps a whole visit takes the whole visit", () => {
  const log: Thrown[] = [];
  visit(log, 0, [1], [2], [3]); visit(log, 0, [4], [5], [6]);
  undoTo(log, 0, 0);
  assert.deepEqual(packThrows(log), [[0, [[1, 1], [2, 1], [3, 1]]]]);
});
test("one-dart turns, long turns and swapped seats", () => {
  const log: Thrown[] = [[0, 0, 5, 1], [1, 0, 6, 1], [0, 0, 7, 1], [0, 0, 8, 1]];
  assert.equal(packThrows(log).length, 4);
  assert.deepEqual(packThrows(log, true).map(v => v[0]), [1, 0, 1, 1]);
  assert.deepEqual(packThrows([0, 1, 2, 3, 4].map(i => [0, i, i + 1, 1] as Thrown)).map(v => v[1].length), [3, 2]);
});
