import test from "node:test";
import assert from "node:assert/strict";
import { matchCentreHref } from "../match-link.ts";

test("match links follow the ids the lists use", () => {
  assert.equal(matchCentreHref(935), "/match-centre/league-935");
  assert.equal(matchCentreHref(-(1_000_000 + 12)), "/match-centre/doubles-12");
  assert.equal(matchCentreHref(-(2_000_000 + 7)), "/match-centre/shift-7");
  assert.equal(matchCentreHref(0), null);
  assert.equal(matchCentreHref(-5), null);
});
