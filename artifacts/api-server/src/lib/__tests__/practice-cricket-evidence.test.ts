import { test } from "node:test";
import assert from "node:assert/strict";
import { replayPracticeCricketCandidate } from "../../shadow/practice-cricket-candidate-replay.ts";
import { assessPracticeCricketSession, assessPracticeSession } from "../../shadow/practice-cricket-quarantine.ts";
import { practiceCricketSnapshotForPlayer, buildCricketCoachReport } from "../../shadow/practice-cricket-evidence-profile.ts";
import { buildCricketPlayerProfile } from "../../shadow/cricket-player-profile.ts";
import type { PracticeSessionRow } from "../../shadow/practice-x01-quarantine.ts";

const D = (segment: number, multiplier = 1) => ({ segment, multiplier, value: segment === 25 ? 25 * multiplier : segment * multiplier });
const M = D(0);
const cand = (darts: unknown[], firstThrower: 0 | 1 = 0) => ({ schemaVersion: 1, capture: "ORDERED_SCORER_LOG", verification: "UNVERIFIED", game: "CRICKET", variant: "STANDARD", firstThrower, darts });
// P1 closes everything in 8 darts (T20 T19 T18 / T17 T16 T15 / DB Bull) while P2 misses.
const quick = [D(20, 3), D(19, 3), D(18, 3), M, M, M, D(17, 3), D(16, 3), D(15, 3), M, M, M, D(25, 2), D(25)];
// P2 also closes the 20, so P1's later S20 is a dead hit.
const withDead = [D(20, 3), M, M, D(20, 3), M, M, D(20), D(19, 3), D(18, 3), M, M, M, D(17, 3), D(16, 3), D(15, 3), M, M, M, D(25, 2), D(25)];
const row = (c: unknown, o: Partial<PracticeSessionRow> = {}): PracticeSessionRow => ({ id: 9, player1Id: 1, player2Id: 2, gameTypeKey: "cricket",
  winnerIdx: 0, p1Darts: null, p2Darts: null, sessionData: { cricketEvidenceCandidate: c, x01EvidenceSubmission: { accountPlayerId: 1 } }, ...o });

test("a legal game replays: winner, visits and the winning dart", () => {
  const r = replayPracticeCricketCandidate(cand(quick));
  assert.equal(r.winner, 0);
  assert.equal(r.darts.length, 14);
  assert.equal(r.darts.at(-1)!.outcome, "WON");
  assert.deepEqual(r.darts.slice(3, 6).map(d => d.thrower), [1, 1, 1]);
  assert.equal(r.darts[12].visitNumber, 3); assert.equal(r.darts[13].dartNumber, 2);
});

test("marks that score points count; a dart after the win or an unfinished game is rejected", () => {
  const r = replayPracticeCricketCandidate(cand([D(20, 3), D(20, 3), D(19, 3), M, M, M, D(18, 3), D(17, 3), D(16, 3), M, M, M, D(15, 3), D(25, 2), D(25)]));
  assert.equal(r.darts[1].points, 60); assert.equal(r.darts[1].effectiveMarks, 3);
  assert.throws(() => replayPracticeCricketCandidate(cand([...quick, M])), /after the game was already won/);
  assert.throws(() => replayPracticeCricketCandidate(cand(quick.slice(0, 10))), /finished game/);
  assert.throws(() => replayPracticeCricketCandidate(cand([{ segment: 21, multiplier: 1, value: 21 }])), /invalid physical dart/);
});

test("the second player can start, and the saved winner must match", () => {
  const r = replayPracticeCricketCandidate(cand([M, M, M, ...quick], 1));
  assert.equal(r.winner, 0);
  assert.equal(assessPracticeCricketSession(row(cand(quick))).status, "REPLAY_VALID");
  const bad = assessPracticeCricketSession(row(cand(quick), { winnerIdx: 1 }));
  assert.equal(bad.reason, "WINNER_MISMATCH");
});

test("a session with both an X01 and a Cricket candidate is rejected either way", () => {
  const both = row(cand(quick), { sessionData: { cricketEvidenceCandidate: cand(quick), x01EvidenceCandidate: {} } });
  assert.equal(assessPracticeSession(both).reason, "AMBIGUOUS_CANDIDATE");
  assert.equal(assessPracticeCricketSession(row(cand(quick), { player2Id: null })).reason, "NOT_TWO_HUMAN_PLAYERS");
  assert.equal(assessPracticeCricketSession(row(cand(quick), { gameTypeKey: "tactics" })).reason, "GAME_TYPE_MISMATCH");
});

test("profile: only your own darts; MPR counts marks that mattered; dead hits are counted", () => {
  const r = replayPracticeCricketCandidate(cand(withDead));
  const mine = buildCricketPlayerProfile([practiceCricketSnapshotForPlayer(1, r, 0, [1, 2], null)], 1);
  assert.equal(mine.evidence.dartCount, 11);
  // 6 trebles closing 18 marks + DB (2) + Bull (1) = 21; the dead S20 adds nothing. 21 / 11 * 3
  assert.equal(Math.round((mine.scoring.marksPerRound as { value: number }).value * 1000) / 1000, Math.round(21 / 11 * 3 * 1000) / 1000);
  assert.equal((mine.scoring.deadHitRate as { value: number }).value, 1 / 11);
  const theirs = buildCricketPlayerProfile([practiceCricketSnapshotForPlayer(1, r, 1, [1, 2], null)], 2);
  assert.equal(theirs.evidence.dartCount, 9);
  assert.equal(buildCricketPlayerProfile([practiceCricketSnapshotForPlayer(1, r, 1, [1, 2], null)], 1).evidence.dartCount, 0);
});

test("coach: nothing below the thresholds; tactics and pressure always withheld", () => {
  const r = replayPracticeCricketCandidate(cand(quick));
  const one = buildCricketCoachReport(buildCricketPlayerProfile([practiceCricketSnapshotForPlayer(1, r, 0, [1, 2], null)], 1));
  assert.equal(one.insights.length, 0);
  assert.ok(one.withheld.some(w => w.id === "TACTICS") && one.withheld.some(w => w.id === "PRESSURE"));
  const many = buildCricketCoachReport(buildCricketPlayerProfile(Array.from({ length: 20 }, (_, i) => practiceCricketSnapshotForPlayer(100 + i, r, 0, [1, 2], null)), 1));
  const mpr = many.insights.find(i => i.id === "MARKS_PER_ROUND")!;
  assert.equal(mpr.value, 7.88); // 21 marks in 8 darts
  assert.ok(many.insights.find(i => i.id === "TREBLES"));
});
