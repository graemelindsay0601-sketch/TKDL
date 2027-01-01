import test from "node:test";
import assert from "node:assert/strict";
import { mouthBeats } from "../../features/broadcast/studio3d/lip-sync.ts";

const LINE = "Good evening, and welcome to TKDL Live. One result has changed the title race.";
test("one opening per syllable, closing only for the sounds that close the lips", () => {
  assert.deepEqual(mouthBeats("Bob threw.", 9000).map(x => x.mouth), ["PP", "O", "PP", "U", null]);
});
test("talks at a human pace: never more than about five openings a second", () => {
  for (const max of [3000, 6000, 20000]) {
    const open = mouthBeats(LINE, max).filter(x => x.mouth && x.mouth !== "PP" && x.mouth !== "FF"), secs = (open[open.length - 1].to - open[0].from) / 1000;
    assert.ok(open.length / secs < 5.2, `${open.length / secs}`);
  }
});
test("numbers are spoken", () => assert.ok(mouthBeats("180", 9000).filter(x => x.mouth).length >= 3));
test("always fits inside the time the line is held, without gaps", () => {
  const b = mouthBeats("A very long line about the title race that has to be squeezed into a short hold, again and again.", 2000);
  assert.ok(b.length > 5 && b[b.length - 1].to <= 2000.02); b.slice(1).forEach((x, i) => assert.ok(Math.abs(x.from - b[i].to) < 1e-6));
});
test("no words, no movement", () => assert.deepEqual(mouthBeats(" … ", 3000), []));
