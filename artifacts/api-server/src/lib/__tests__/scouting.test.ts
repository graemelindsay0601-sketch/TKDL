import test from "node:test";
import assert from "node:assert/strict";
import { buildScoutingReport, scoutNumbers, scoutLeague, SCOUT_MIN_LEGS, type ScoutMatch } from "../../shared/darts-rules/scouting.ts";

let d = 0;
const M = (o: Partial<ScoutMatch> = {}): ScoutMatch => ({
  won: true, opponentId: 2, opponent: "Jamie", gameType: "501", playedAt: `2026-11-${String(1 + Math.floor(d / 3)).padStart(2, "0")}T20:${String(d++ % 60).padStart(2, "0")}:00Z`,
  darts: 18, tons: 2, t180: 0, coAttempts: 3, coHits: 1, ...o,
});
const many = (k: number, o: Partial<ScoutMatch> = {}) => Array.from({ length: k }, () => M(o));

test("numbers: average from 501 legs won, tons per leg, checkout %", () => {
  d = 0;
  const n = scoutNumbers([M({ darts: 15, tons: 3, coAttempts: 2, coHits: 1 }), M({ darts: 15, tons: 2, coAttempts: 3, coHits: 1 }), M({ won: false, darts: 18, tons: 1, coAttempts: 0, coHits: 0 })]);
  assert.equal(n.legs, 3);
  assert.equal(n.avg, 100.2); // 501 / 15 * 3
  assert.equal(n.tonsPerLeg, 2); // 6 tons in 3 legs
  assert.equal(n.checkoutPct, 40);
});

test("handicap and cricket legs don't count towards X01 numbers", () => {
  d = 0;
  const n = scoutNumbers([M({ gameType: "x01_handicap" }), M({ gameType: "cricket" }), M({ gameType: "301_double_out" })]);
  assert.equal(n.legs, 1);
  assert.equal(n.avg, null); // the 301 leg isn't a 501 leg
});

test("too few legs reads as Unknown Quantity with no ranks", () => {
  d = 0;
  const league = scoutLeague([scoutNumbers(many(10)), scoutNumbers(many(10, { tons: 5 })), scoutNumbers(many(10, { tons: 0 }))]);
  const r = buildScoutingReport({ player: { id: 1, name: "Graeme" }, matches: many(SCOUT_MIN_LEGS - 1), league });
  assert.equal(r.archetype.key, "unknown");
  assert.ok(r.stats.every(s => s.rank === null && s.tone === "neutral"));
});

test("a big scorer with leaky doubles is The Heavy Scorer, and the tips say so", () => {
  d = 0;
  const others = [
    scoutNumbers(many(10, { tons: 1, coAttempts: 3, coHits: 2 })),
    scoutNumbers(many(10, { tons: 2, coAttempts: 3, coHits: 1 })),
    scoutNumbers(many(10, { tons: 1, coAttempts: 2, coHits: 1 })),
  ];
  const mine = many(12, { tons: 4, coAttempts: 6, coHits: 1 });
  const league = scoutLeague([...others, scoutNumbers(mine)]);
  const r = buildScoutingReport({ player: { id: 1, name: "Graeme" }, matches: mine, league });
  assert.equal(r.archetype.key, "scorer");
  assert.equal(r.stats.find(s => s.key === "tonsPerLeg")?.rank, 1);
  assert.equal(r.stats.find(s => s.key === "checkoutPct")?.tone, "bad");
  assert.ok(r.beat.some(b => /doubles/.test(b)));
});

test("formats, toughest opponent and the viewer's own record", () => {
  d = 0;
  const ms = [...many(6, { gameType: "501" }), ...many(5, { gameType: "cricket", won: false, opponentId: 3, opponent: "Cavan" }), ...many(1, { gameType: "cricket" })];
  const r = buildScoutingReport({ player: { id: 1, name: "Graeme" }, matches: ms, league: scoutLeague([]), viewer: { id: 3, name: "Cavan" } });
  assert.deepEqual(r.formats.map(f => [f.label, f.winPct]), [["501", 100], ["Cricket", 17]]);
  assert.ok(r.weaknesses.some(w => /Cricket/.test(w)));
  assert.equal(r.opponents.toughest?.name, "Cavan");
  assert.equal(r.opponents.best?.name, "Jamie");
  assert.deepEqual(r.vs, { opponent: "Cavan", wins: 5, losses: 0 });
});

test("a league of equal numbers calls nobody good or bad", () => {
  d = 0;
  const same = () => scoutNumbers(many(10, { darts: 45, tons: 1, coAttempts: 5, coHits: 2 }));
  const league = scoutLeague([same(), same(), same(), same()]);
  const r = buildScoutingReport({ player: { id: 1, name: "Graeme" }, matches: many(10, { darts: 45, tons: 1, coAttempts: 5, coHits: 2 }), league });
  assert.ok(r.stats.every(s => s.tone === "neutral"));
  assert.equal(r.strengths.length + r.weaknesses.length, 0);
});

test("late-night fade needs enough matches either side", () => {
  d = 0;
  const ms: ScoutMatch[] = [];
  for (let night = 1; night <= 4; night++) for (let i = 0; i < 4; i++)
    ms.push(M({ playedAt: `2026-10-${String(night).padStart(2, "0")}T${19 + i}:00:00Z`, won: i < 2 }));
  const r = buildScoutingReport({ player: { id: 1, name: "Graeme" }, matches: ms, league: scoutLeague([]) });
  assert.deepEqual(r.lateNight && [r.lateNight.early, r.lateNight.late], [100, 0]);
  assert.ok(r.beat.some(b => /later in the night/.test(b)));
});

test("favourite treble and double come from logged darts", () => {
  d = 0;
  const cells = [{ seg: 19, mult: 3, n: 30 }, { seg: 20, mult: 3, n: 10 }, { seg: 16, mult: 2, n: 12 }, { seg: 20, mult: 2, n: 3 }];
  const r = buildScoutingReport({ player: { id: 1, name: "Graeme" }, matches: many(3), league: scoutLeague([]), cells });
  assert.deepEqual(r.targets.treble, { seg: 19, share: 75 });
  assert.deepEqual(r.targets.double, { seg: 16, share: 80 });
  assert.ok(r.strengths.some(s => /19s/.test(s)) && r.strengths.some(s => /D16/.test(s)));
});
