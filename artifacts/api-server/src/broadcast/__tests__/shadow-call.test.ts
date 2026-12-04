import test from "node:test";
import assert from "node:assert/strict";
import { detectShadowCall } from "../story-detectors-filler.ts";
import { phrasesForStoryType } from "../commentary-library.ts";

test("a settled Shadow call becomes a SHADOW_CALL story with exactly one of called/missed", () => {
  const hit = detectShadowCall({ winnerId: 1, loserId: 2, called: true, shadowConfidence: 64 });
  assert.equal(hit.storyType, "SHADOW_CALL");
  assert.deepEqual(hit.subjectKeys, ["singles:1", "singles:2"]);
  assert.equal(hit.facts.shadowCalledIt, true); assert.ok(!("shadowMissed" in hit.facts));
  const miss = detectShadowCall({ winnerId: 1, loserId: 2, called: false, shadowConfidence: 71 });
  assert.equal(miss.facts.shadowMissed, true); assert.ok(!("shadowCalledIt" in miss.facts));
});

test("SHADOW_CALL lines exist for both outcomes and never look ahead", () => {
  const phrases = phrasesForStoryType("SHADOW_CALL");
  const needs = (k: string) => phrases.filter(p => (p.requires ?? []).includes(k));
  assert.ok(needs("shadowCalledIt").length >= 2 && needs("shadowMissed").length >= 2);
  for (const p of phrases) assert.doesNotMatch(p.template, /\b(will|next time|going to|tonight's match)\b/i, p.id);
});
