import test from "node:test";
import assert from "node:assert/strict";
import { x01RulesFrom, x01Dart, cricketRulesFrom, newCricket, cricketDart, cricketWinner, sequenceFor, sequenceDart, groupCapable } from "../group-game-rules.ts";

const D = (segment: number, multiplier: 1 | 2 | 3) => ({ segment, multiplier, value: segment === 25 ? (multiplier === 2 ? 50 : 25) : segment * multiplier, label: "" });

test("x01: double out finishes, busts revert to the visit start", () => {
  const r = x01RulesFrom({ startingScore: 501, doubleOut: true });
  assert.deepEqual(x01Dart(r, 40, true, 100, true, D(20, 2)), { kind: "win" });
  assert.deepEqual(x01Dart(r, 40, true, 100, true, D(20, 1)), { kind: "score", left: 20, started: true });
  assert.deepEqual(x01Dart(r, 40, true, 100, true, D(20, 3)), { kind: "bust", left: 100, started: true });
  assert.equal(x01Dart(r, 41, true, 41, true, D(20, 2)).kind, "bust"); // leaves 1
  assert.equal(x01Dart(r, 40, true, 40, true, D(40 / 2, 1)).kind, "score");
});

test("x01: straight out, double in, bust reset, master out default", () => {
  assert.deepEqual(x01Dart(x01RulesFrom({ doubleOut: false }), 20, true, 20, true, D(20, 1)), { kind: "win" });
  const di = x01RulesFrom({ startingScore: 301, doubleIn: true });
  assert.deepEqual(x01Dart(di, 301, false, 301, false, D(20, 3)), { kind: "score", left: 301, started: false });
  assert.deepEqual(x01Dart(di, 301, false, 301, false, D(20, 2)), { kind: "score", left: 261, started: true });
  assert.deepEqual(x01Dart(x01RulesFrom({ bustResetTo: 50, doubleOut: false }), 10, true, 30, true, D(20, 1)), { kind: "bust", left: 50, started: true });
  const mo = x01RulesFrom({ masterOut: true });
  assert.equal(mo.doubleOut, false);
  assert.deepEqual(x01Dart(mo, 60, true, 60, true, D(20, 3)), { kind: "win" });
});

test("cricket: points only while someone is still open; closed + ahead wins", () => {
  const r = cricketRulesFrom({}, "cricket");
  let s = newCricket(3, r);
  s = cricketDart(r, s, 0, D(20, 3));
  s = cricketDart(r, s, 0, D(20, 2));
  assert.equal(s.points[0], 40);
  s = cricketDart(r, s, 1, D(20, 3)); s = cricketDart(r, s, 2, D(20, 3));
  s = cricketDart(r, s, 0, D(20, 3));
  assert.equal(s.points[0], 40); // everyone's closed it
  assert.equal(cricketWinner(r, s, 0), false);
});

test("cut-throat: extra marks score on the players still open", () => {
  const r = cricketRulesFrom({ cutThroat: true }, "cutthroat_cricket");
  let s = newCricket(3, r);
  s = cricketDart(r, s, 0, D(19, 3)); s = cricketDart(r, s, 0, D(19, 1));
  assert.deepEqual(s.points, [0, 19, 19]);
});

test("around the world: skips, bull steps, finish", () => {
  const seq = sequenceFor("around_the_world");
  assert.equal(seq.length, 22);
  assert.equal(sequenceDart("around_the_world", seq, 0, D(1, 3)), 3);
  assert.equal(sequenceDart("around_the_world", seq, 19, D(20, 3)), 20); // can't skip past the 25
  assert.equal(sequenceDart("around_the_world", seq, 20, D(25, 2)), 20); // the 25 needs the outer bull
  assert.equal(sequenceDart("around_the_world", seq, 21, D(25, 2)), 22);
});

test("which games can be played as a group", () => {
  assert.equal(groupCapable({ key: "501_double_out", engine: "X01" }), true);
  assert.equal(groupCapable({ key: "pairs_501", engine: "X01" }), false);
  assert.equal(groupCapable({ key: "straight_line", engine: "Sequence" }), false);
  assert.equal(groupCapable({ key: "tennis", engine: "Custom" }), false);
});
