import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../scorers.tsx", import.meta.url), "utf8");

// One Undo covers every party game (useGameUndo in snap-state.tsx), but only for state it can see.
test("party games keep everything that matters where Undo can put it back", () => {
  const party = src.slice(src.indexOf("export function KillerScorer"), src.indexOf("export function TeamX01Scorer"));
  assert.ok(party.length > 100_000);
  const loose = [...party.matchAll(/const \[(\w+),\s*\w+\]\s*=\s*useState\b/g)].map(m => m[1]).filter(n => !/^(flash|msg|halvMsg|classic\w*)$/.test(n));
  assert.deepEqual(loose, [], "use useSnapState for game state, so Undo and resume both keep it");
  const messages = [...party.matchAll(/const \[(?:flash|msg|halvMsg),\s*(\w+)\]\s*=\s*useState\b[^\n]*\n\s*useOnUndo\(/g)].length;
  assert.equal(messages, [...party.matchAll(/const \[(?:flash|msg|halvMsg),\s*\w+\]\s*=\s*useState\b/g)].length, "clear on-screen messages with useOnUndo");
});
