import { test } from "node:test";
import assert from "node:assert/strict";
import { beats, drillScore, pbText } from "../drill-pb.ts";

test("Round the Clock: darts to finish, fewer is better", () => {
  const p = drillScore("Sequence", null, "Finished in 34 darts")!;
  assert.deepEqual(p, { value: 34, better: "low", unit: "darts" });
  assert.ok(beats({ ...p, value: 30 }, p)); assert.ok(!beats({ ...p, value: 40 }, p));
  assert.equal(drillScore("Sequence", null, "Finished the sequence!"), null);
});

test("score games and 99 Darts: higher is better", () => {
  assert.deepEqual(drillScore("HalveIt", { sessionData: { p1Score: 212 } }, ""), { value: 212, better: "high", unit: "pts" });
  assert.equal(drillScore("CountUp", { sessionData: { mode: "countup" } }, ""), null);
  assert.deepEqual(drillScore("CountUp", { sessionData: { visits: 9 } }, ""), { value: 9, better: "low", unit: "visits" });
  assert.equal(drillScore("NinetyNine", { sessionData: { mode: "99darts" } }, "412/891 (46%)")!.value, 412);
  assert.equal(drillScore("NinetyNine", { sessionData: { p1Score: 300 } }, "")!.value, 300);
});

test("X01 average and Cricket MPR", () => {
  assert.equal(drillScore("X01", { p1Darts: 18, p1Score: 501 }, "")!.value, 83.5);
  assert.equal(drillScore("X01", { p1Darts: 3, p1Score: 100 }, ""), null, "too few darts to count");
  assert.equal(drillScore("Cricket", { sessionData: { gameStats: [{ marks: 24, visits: 10 }] } }, "")!.value, 2.4);
});

test("other games have no PB", () => {
  assert.equal(drillScore("Killer", null, "x"), null);
});

test("text", () => {
  assert.equal(pbText({ value: 34, unit: "darts" }), "34 darts");
  assert.equal(pbText({ value: 83.5, unit: "avg" }), "83.5 avg");
  assert.equal(pbText({ value: 2.4, unit: "MPR" }), "2.40 MPR");
});
