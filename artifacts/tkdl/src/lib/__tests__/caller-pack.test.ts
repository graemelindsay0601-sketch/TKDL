import { test } from "node:test";
import assert from "node:assert/strict";
import { isCallableFinish, nameClip, requireKeys, visitKeys } from "../caller-pack.ts";

test("finishes: 2 to 170, never the bogey numbers", () => {
  assert.equal(isCallableFinish(170), true);
  assert.equal(isCallableFinish(2), true);
  for (const n of [169, 168, 166, 165, 163, 162, 159, 171, 1, 0]) assert.equal(isCallableFinish(n), false, String(n));
});

test("name clips use the first name, and unknown players get none", () => {
  assert.equal(nameClip("Graeme Lindsay"), "name_graeme");
  assert.equal(nameClip("sean"), "name_sean");
  assert.equal(nameClip("Perf 1"), null);
  assert.equal(nameClip(""), null);
});

test("'Graeme, you require 40'; a new player is called without a name", () => {
  assert.deepEqual(requireKeys("Graeme", 40), ["name_graeme", "require_40"]);
  assert.deepEqual(requireKeys("Newbie", 40), ["require_40"]);
  assert.deepEqual(requireKeys("Graeme", 169), []);
  assert.deepEqual(requireKeys("Graeme", 301), []);
});

test("visit calls: the score, nothing on a checkout", () => {
  assert.deepEqual(visitKeys(0, 301), ["score_0"]);
  assert.deepEqual(visitKeys(180, 321), ["score_180"]);
  assert.deepEqual(visitKeys(40, 0), []);
});

import { cricketVisitKeys } from "../caller-pack.ts";
const N = [20, 19, 18, 17, 16, 15, 25];
const d = (segment: number, multiplier: number) => ({ segment, multiplier });

test("cricket: marks, white horse, closed", () => {
  const z = [0, 0, 0, 0, 0, 0, 0];
  assert.deepEqual(cricketVisitKeys([d(20, 3), d(20, 1), d(5, 1)], N, z, [4, 0, 0, 0, 0, 0, 0]), ["marks_4", "closed_20"]);
  assert.deepEqual(cricketVisitKeys([d(20, 3), d(19, 3), d(18, 3)], N, z, [3, 3, 3, 0, 0, 0, 0]), ["white_horse", "closed_20"]);
  assert.deepEqual(cricketVisitKeys([d(20, 3), d(20, 3), d(20, 3)], N, [3, 0, 0, 0, 0, 0, 0], [12, 0, 0, 0, 0, 0, 0]), ["marks_9"], "already closed: no closed call");
  assert.deepEqual(cricketVisitKeys([d(25, 2), d(25, 1), d(3, 1)], N, z, [0, 0, 0, 0, 0, 0, 3]), ["marks_3", "closed_bull"]);
  assert.deepEqual(cricketVisitKeys([d(1, 1), d(2, 1), d(0, 1)], N, z, z), []);
});
