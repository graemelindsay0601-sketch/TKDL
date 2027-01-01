import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// Studio3D imports three.js, so the pure shot picker is checked from its source text.
const src = readFileSync(new URL("../../features/broadcast/studio3d/Studio3D.tsx", import.meta.url), "utf8");
const body = /export function directShot\(p:[\s\S]*?\): StudioShot \{([\s\S]*?)\n\}/.exec(src)![1];
const shot = new Function("p", body) as (p: object) => string;
const base = { look: "main", speaker: "A", turnIndex: 0, takeover: false, transition: false };
test("a story card never shares the screen with a host behind it", () => {
  for (let turnIndex = 0; turnIndex < 6; turnIndex++) {
    assert.equal(shot({ ...base, turnIndex, card: true, wideScreen: true }), "left");
    assert.equal(shot({ ...base, speaker: "B", turnIndex, card: true, wideScreen: true }), "right");
    assert.equal(shot({ ...base, turnIndex, card: true, wideScreen: false }), "two");
  }
});
test("without a card the show opens on both hosts", () => assert.equal(shot(base), "two"));
test("headline scenes seat the hosts low", () => assert.equal(shot({ ...base, look: "breaking" }), "low"));
