import test from "node:test";
import assert from "node:assert/strict";
import { mouthBeats } from "../../features/broadcast/studio3d/lip-sync.ts";

test("letters become the right mouth shapes, and a full stop closes the mouth", () => {
  const b = mouthBeats("Bob threw.", 9000);
  assert.deepEqual(b.map(x => x.mouth), ["PP", "O", "PP", null, "TH", "RR", "E", "U", null]);
  assert.ok(b[b.length - 1].to - b[b.length - 1].from > 300);
});
test("numbers are spoken", () => assert.ok(mouthBeats("180", 9000).filter(x => x.mouth).length > 6));
test("always fits inside the time the line is held, without gaps", () => {
  const b = mouthBeats("A very long line about the title race that has to be squeezed into a short hold, again and again.", 2000);
  assert.ok(b[b.length - 1].to <= 2000.01); b.slice(1).forEach((x, i) => assert.ok(Math.abs(x.from - b[i].to) < 1e-6));
});
test("no words, no movement", () => assert.deepEqual(mouthBeats(" … ", 3000), []));
