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
