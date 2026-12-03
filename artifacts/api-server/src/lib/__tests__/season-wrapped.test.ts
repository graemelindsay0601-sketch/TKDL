import test from "node:test";
import assert from "node:assert/strict";
import { seasonWrapped, type WrappedMatch } from "../season-wrapped.ts";
import { unlockedThemes } from "../../shared/darts-rules/profile-themes.ts";

let n = 0;
const m = (won: boolean, opp: [number, string], o: Partial<WrappedMatch> = {}): WrappedMatch => ({
  id: ++n, winnerId: won ? 1 : opp[0], loserId: won ? opp[0] : 1, winnerName: won ? "Me" : opp[1], loserName: won ? opp[1] : "Me",
  gameType: "501", playedAt: new Date(2026, 10, 1 + Math.floor(n / 3), 12), eloChange: 16, stake: 5, winner180s: 0, loser180s: 0, winnerDarts: 30, wasUpsetWin: false, ...o });
const SAM: [number, string] = [2, "Sam"], JO: [number, string] = [3, "Jo"];

test("empty season gives nothing", () => assert.equal(seasonWrapped(1, []), null));

test("record, ELO, rivals and best leg", () => {
  const w = seasonWrapped(1, [m(true, SAM), m(true, SAM, { winnerDarts: 18 }), m(true, SAM), m(false, JO), m(false, JO), m(true, JO, { eloChange: 25, gameType: "cricket" })])!;
  assert.equal(w.played, 6); assert.equal(w.wins, 4); assert.equal(w.winPct, 67);
  assert.equal(w.eloChange, 16 * 3 - 32 + 25);
  assert.equal(w.mostPlayed!.name, "Sam");
  assert.equal(w.bunny!.name, "Sam"); assert.equal(w.nemesis!.name, "Jo");
  assert.equal(w.bestLeg!.darts, 18);
  assert.equal(w.biggestScalp!.elo, 25);
  assert.deepEqual(w.games.map(g => g.game), ["501", "Cricket"]);
});

test("personas", () => {
  assert.equal(seasonWrapped(1, Array(10).fill(0).map(() => m(true, SAM)))!.persona.title, "The Dominator");
  assert.equal(seasonWrapped(1, [m(true, SAM, { winner180s: 3 }), m(false, SAM, { loser180s: 2 })])!.persona.title, "The Maximum Machine");
  assert.equal(seasonWrapped(1, [m(false, SAM), m(false, SAM), m(true, JO)])!.persona.title, "The Battler");
});

test("themes unlock from real achievements only", () => {
  const base = { bestCardOverall: 70, champion: false, longestWinStreak: 3, bossesBeaten: 5, ownedCosmetics: [] as string[] };
  assert.deepEqual(unlockedThemes(base), ["match-night", "frostbite", "golden-hour"]); // a 70 card earns the Silver and Gold card themes
  assert.ok(unlockedThemes({ ...base, bestCardOverall: 80 }).includes("elite"));
  assert.ok(unlockedThemes({ ...base, longestWinStreak: 10 }).includes("inferno"));
  assert.ok(unlockedThemes({ ...base, ownedCosmetics: ["tag-bc-warlock-supreme"] }).includes("warlock"));
  assert.ok(unlockedThemes({ ...base, bossesBeaten: 20, champion: true }).includes("boss-slayer"));
});
