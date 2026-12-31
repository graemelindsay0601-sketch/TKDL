import test from "node:test";
import assert from "node:assert/strict";
import { finishBed, nameLines, onWinScene, playWin, playWinUnlessShown, sceneLeft, sceneOver, type WinScene } from "../win-scene.ts";

(globalThis as { window?: unknown }).window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) });
const w = (kind: WinScene["kind"]): WinScene => ({ kind, name: "Graeme", seat: 0 });

test("the winning bed is read from the dart's label", () => {
  assert.deepEqual(finishBed("D16"), { n: 16, ring: "double" }); assert.deepEqual(finishBed("Bull"), { n: 25, ring: "bull" }); assert.deepEqual(finishBed("T20"), { n: 20, ring: "treble" }); assert.deepEqual(finishBed("8"), { n: 8, ring: "single" });
  for (const x of [undefined, "", "Miss", "121", "D21", "0"]) assert.equal(finishBed(x), null);
});
test("pairs go on two lines", () => { assert.deepEqual(nameLines("Graeme"), ["Graeme"]); assert.deepEqual(nameLines("Graeme & Ryan"), ["Graeme", "& Ryan"]); assert.deepEqual(nameLines("A & B & C"), ["A & B", "& C"]); });
test("a bot waits for the scene, a skip lets it go, and the same win isn't shown twice", () => {
  const seen: string[] = []; onWinScene(s => seen.push(s.kind)); assert.equal(sceneLeft(), 0);
  playWin(w("leg")); assert.ok(sceneLeft() > 1000); sceneOver(); assert.equal(sceneLeft(), 0);
  playWinUnlessShown(w("match")); assert.deepEqual(seen, ["leg"]);
  onWinScene(null); playWin(w("set")); assert.equal(sceneLeft(), 0, "nothing on screen to wait for");
});
