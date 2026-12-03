import { test } from "node:test";
import assert from "node:assert/strict";
import { createMatch, throwDart } from "../../shared/darts-rules/index.ts";
import { replayPracticeX01Candidate } from "../../shadow/practice-x01-candidate-replay.ts";
import { practiceSnapshotForPlayer } from "../../shadow/practice-x01-evidence-profile.ts";
import { buildX01PlayerProfile } from "../../shadow/x01-player-profile.ts";
import { buildCoachReport } from "../../shadow/x01-coach-insights.ts";

const D = (segment: number, multiplier = 1) => ({ segment, multiplier, value: segment * multiplier });
const format = { startingScore: 501, inRule: "STRAIGHT", outRule: "DOUBLE", unit: "LEGS", bestOfLegs: 1 } as const;

// Player 1 scores with a fixed T20 / S20 / S5 pattern and finishes cleanly; player 2 misses everything.
function game(): unknown {
  let s = createMatch(format as never, 0); const darts: ReturnType<typeof D>[] = []; let k = 0;
  while (!s.complete) {
    const rem = s.scores[s.turn];
    const d = s.turn === 1 ? D(0)
      : rem <= 40 && rem % 2 === 0 ? D(rem / 2, 2)
      : rem <= 40 ? D(1)
      : rem <= 61 ? D(Math.min(20, rem - 40))
      : [D(20, 3), D(20), D(5)][k++ % 3];
    darts.push(d); s = throwDart(s, d as never).state;
  }
  return { schemaVersion: 1, capture: "ORDERED_SCORER_LOG", verification: "UNVERIFIED", firstThrower: 0, format, darts };
}
const profileFrom = (games: number) => {
  const replay = replayPracticeX01Candidate(game());
  return buildX01PlayerProfile(Array.from({ length: games }, (_, i) => practiceSnapshotForPlayer(100 + i, replay, 0, [1, 2], null)), 1);
};

test("thin evidence: every finding is withheld, with what's missing", () => {
  const r = buildCoachReport(profileFrom(1));
  assert.equal(r.insights.length, 0);
  const avg = r.withheld.find(w => w.id === "SCORING_AVERAGE")!;
  assert.equal(avg.need?.darts, 100); assert.equal(avg.need?.activities, 3); assert.equal(avg.have?.activities, 1);
});

test("one long run of darts in too few games still isn't enough", () => {
  // Two games is under the 3-game minimum however many darts they hold.
  const r = buildCoachReport(profileFrom(2));
  assert.ok(!r.insights.some(i => i.id === "SCORING_AVERAGE"));
});

test("enough evidence: measured findings carry their numbers", () => {
  const r = buildCoachReport(profileFrom(12));
  const avg = r.insights.find(i => i.id === "SCORING_AVERAGE")!;
  assert.equal(avg.value, 85); // T20 + S20 + S5 on every ordinary scoring visit
  assert.equal(avg.basis, "MEASURED");
  assert.match(avg.detail, /County band/);
  const t = r.insights.find(i => i.id === "TREBLE_RATE")!;
  assert.equal(t.value, 33.3);
  const area = r.insights.find(i => i.id === "TWENTY_AREA_SPREAD")!;
  assert.equal(area.value, 33.3); // S5 is one of every three darts in the 20 area
  assert.match(area.detail, /not what you aimed at/);
  assert.ok(r.insights.find(i => i.id === "OFF_BOARD"));
});

test("finishing, consistency and pressure are never inferred", () => {
  const r = buildCoachReport(profileFrom(12));
  for (const id of ["FINISHING", "CONSISTENCY", "PRESSURE"] as const) assert.ok(r.withheld.some(w => w.id === id));
  assert.ok(!r.insights.some(i => (i.id as string) === "FINISHING"));
});
