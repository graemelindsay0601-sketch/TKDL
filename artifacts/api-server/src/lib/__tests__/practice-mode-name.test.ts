import { test } from "node:test";
import assert from "node:assert/strict";
import { practiceModeName } from "../practice-mode-name.ts";

test("practice mode names: real names kept, placeholders replaced", () => {
  assert.equal(practiceModeName("301_double_out", "301 – Double Out"), "301 – Double Out");
  assert.equal(practiceModeName("bobs27", "x"), "Bob's 27");
  assert.equal(practiceModeName("atc", null), "Around the Clock");
  assert.equal(practiceModeName("501", "x"), "501");
  assert.equal(practiceModeName("halve_it", ""), "Halve It");
});
