import { test } from "node:test";
import assert from "node:assert/strict";
import { seedFingerprint } from "../seed-fingerprint.ts";

test("the fingerprint changes when a definition changes, and only then", () => {
  const a = [{ key: "X", name: "One" }, { key: "Y", name: "Two" }];
  assert.equal(seedFingerprint(a), seedFingerprint(JSON.parse(JSON.stringify(a))));
  assert.notEqual(seedFingerprint(a), seedFingerprint([{ key: "X", name: "One" }, { key: "Y", name: "Two!" }]));
});
