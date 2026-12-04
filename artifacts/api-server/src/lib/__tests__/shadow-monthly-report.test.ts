import test from "node:test";
import assert from "node:assert/strict";
import { monthStats, monthlyReport, prevMonth } from "../shadow-monthly-report.ts";
import type { LoggedDart } from "../shadow-profile.ts";

/** `n` scoring darts in a month: `t` trebles of 20, `m` misses, the rest single 20s; plus checkout attempts. */
function month(ym: string, n: number, t: number, m: number, dbl: { tries: number; hits: number } = { tries: 0, hits: 0 }): LoggedDart[] {
  const at = `${ym}-10T12:00:00.000Z`, out: LoggedDart[] = [];
  for (let i = 0; i < n; i++) {
    const kind = i < t ? 3 : i < t + m ? 0 : 1;
    out.push({ seg: kind ? 20 : 0, mult: kind, val: kind * 20, phase: "scoring", at, source: "practice" });
  }
  for (let i = 0; i < dbl.tries; i++) out.push({ seg: 16, mult: i < dbl.hits ? 2 : 1, val: i < dbl.hits ? 32 : 16, phase: "checkout", at, source: "practice" });
  return out;
}

test("months roll back across the year", () => {
  assert.equal(prevMonth("2026-11"), "2026-10");
  assert.equal(prevMonth("2027-01"), "2026-12");
});

test("a month's numbers come only from that month's darts", () => {
  const s = monthStats([...month("2026-11", 200, 30, 10, { tries: 25, hits: 5 }), ...month("2026-10", 50, 50, 0)], "2026-11");
  assert.equal(s.darts, 225); assert.equal(s.scoringDarts, 200);
  assert.equal(s.treblePct, 0.15); assert.equal(s.missPct, 0.05); assert.equal(s.doublePct, 0.2);
  assert.deepEqual(s.bestDouble, { seg: 16, hits: 5 });
});

test("too few darts last month: a quiet month, nothing compared", () => {
  const r = monthlyReport(month("2026-11", 80, 10, 5), "2026-11");
  assert.deepEqual(r, { status: "QUIET", month: "2026-11", darts: 80, needed: 150 });
});

test("no month before to compare with: last month's numbers only", () => {
  const r = monthlyReport([...month("2026-11", 200, 30, 10), ...month("2026-10", 40, 5, 5)], "2026-11");
  assert.equal(r.status, "FIRST");
});

test("real changes are reported with their direction; small wobbles are steady", () => {
  const r = monthlyReport([...month("2026-10", 300, 30, 30, { tries: 30, hits: 6 }), ...month("2026-11", 300, 45, 29, { tries: 30, hits: 7 })], "2026-11");
  assert.equal(r.status, "COMPARED");
  if (r.status !== "COMPARED") return;
  const by = Object.fromEntries(r.lines.map(l => [l.key, l]));
  assert.equal(by.treble.change, "up"); assert.equal(by.treble.tone, "good"); assert.equal(by.treble.before, "10%"); assert.equal(by.treble.after, "15%");
  assert.equal(by.miss.change, "steady");
  assert.equal(by.double.change, "steady", "20% to 23% is inside the wobble");
  assert.equal(by.avg.change, "up");
  assert.match(r.headline, /in November$/);
});

test("fewer misses is good, more is bad; a flat month says so", () => {
  const worse = monthlyReport([...month("2026-10", 300, 30, 15), ...month("2026-11", 300, 30, 40)], "2026-11");
  if (worse.status !== "COMPARED") throw new Error("expected a comparison");
  const miss = worse.lines.find(l => l.key === "miss")!;
  assert.equal(miss.change, "up"); assert.equal(miss.tone, "bad");
  const flat = monthlyReport([...month("2026-10", 300, 30, 15), ...month("2026-11", 300, 31, 15)], "2026-11");
  if (flat.status !== "COMPARED") throw new Error("expected a comparison");
  assert.equal(flat.headline, "Your Shadow held steady through November");
  assert.ok(!flat.lines.some(l => l.key === "double"), "doubles need 20 attempts in both months");
});
