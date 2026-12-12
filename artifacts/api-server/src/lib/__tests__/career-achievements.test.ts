import { test } from "node:test";
import assert from "node:assert/strict";
import { careerAchievements, type AchResult } from "../../career/achievements/rules.ts";

const R = (o: Partial<AchResult>): AchResult => ({ season: 1, definitionKey: "x", circuit: "GRASSROOTS", classification: "RANKING", tier: "STANDARD",
  position: 9, stage: "LAST_16", champion: false, wins: 1, legsFor: 3, legsAgainst: 3, country: "GBR", home: false, ...o });

test("career achievements from a save's record", () => {
  const g = careerAchievements({
    results: [R({}), R({ season: 1, champion: true, position: 1, wins: 4, legsFor: 12, legsAgainst: 0, home: true }),
      R({ season: 2, circuit: "PRO_CIRCUIT", champion: true, position: 1, wins: 6, legsFor: 30, legsAgainst: 12 }),
      R({ season: 3, circuit: "MAJOR", position: 3 })],
    milestones: [{ kind: "TOUR_CARD_WON", season: 2 }, { kind: "FIRST_PROFESSIONAL_EVENT", season: 2 }],
    bestRank: 40, prizePence: 15_000_00, seasonsPlayed: 3,
    matches: [{ season: 1, won: true, legsFor: 4, legsAgainst: 3, bestOf: 7 }, { season: 2, won: true, legsFor: 4, legsAgainst: 0, bestOf: 7 }, { season: 2, won: false, legsFor: 1, legsAgainst: 4, bestOf: 7 }],
  });
  const by = Object.fromEntries(g.flatMap(x => x.items).map(i => [i.key, i]));
  assert.equal(by["first-title"].season, 1);
  assert.equal(by["first-pro-title"].season, 2);
  assert.equal(by["tour-card"].earned, true);
  assert.equal(by["major-title"].earned, false);
  assert.equal(by["major-semi"].earned, true);
  assert.equal(by["flawless"].season, 1);
  assert.equal(by["home-title"].earned, true);
  assert.equal(by["decider"].earned, true);
  assert.equal(by["titles"].tier, 1); assert.equal(by["titles"].next, 5);
  assert.equal(by["ranking"].tier, 2); assert.equal(by["ranking"].next, 16);
  assert.equal(by["prize"].tier, 1);
  assert.equal(by["top-32"].earned, false);
  assert.equal(by["matches"].value, 2);
});
