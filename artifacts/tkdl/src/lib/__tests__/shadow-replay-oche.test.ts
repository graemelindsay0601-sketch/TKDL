import test from "node:test";
import assert from "node:assert/strict";
import { BOARD, SEGMENTS, bedAt, dartSeed, landing } from "../../components/shadow/oche3d/landing.ts";

test("every recorded bed lands inside that bed, for many seeds", () => {
  const beds: { seg: number; mult: number }[] = [{ seg: 25, mult: 1 }, { seg: 25, mult: 2 }];
  for (const seg of SEGMENTS) for (const mult of [1, 2, 3]) beds.push({ seg, mult });
  for (const b of beds) for (let s = 0; s < 200; s++) {
    const l = landing({ ...b, val: b.seg * b.mult }, dartSeed(7, 0, s, s % 3));
    assert.deepEqual(bedAt(l.x, l.y), b, `${JSON.stringify(b)} seed ${s} landed at r=${l.r.toFixed(4)}`);
  }
});

test("a miss lands off the scoring area but on the board surround", () => {
  for (let s = 0; s < 200; s++) {
    const l = landing({ seg: s % 21, mult: 1, val: 0 }, dartSeed(3, 1, s, 0));
    assert.equal(l.missed, true); assert.equal(bedAt(l.x, l.y), null);
    assert.ok(l.r < BOARD.surround, "still on the board face");
  }
});

test("the same dart of the same match always lands in the same spot", () => {
  const d = { seg: 20, mult: 3, val: 60 };
  assert.deepEqual(landing(d, dartSeed(62, 2, 5, 1)), landing(d, dartSeed(62, 2, 5, 1)));
  assert.notDeepEqual(landing(d, dartSeed(62, 2, 5, 1)), landing(d, dartSeed(62, 2, 5, 2)));
});

test("20 is at the top and 6 is on the right", () => {
  const top = landing({ seg: 20, mult: 2, val: 40 }, 1), right = landing({ seg: 6, mult: 2, val: 12 }, 1);
  assert.ok(top.y > 0.15 && Math.abs(top.x) < 0.03); assert.ok(right.x > 0.15 && Math.abs(right.y) < 0.03);
});
