import test from "node:test";
import assert from "node:assert/strict";
import { scoreAt, calibrate, apply, placement, R, CAL_BOARD, sameDart } from "../../features/autoscore/geometry.ts";
import { boardRegion, detectAll, changeFraction, type Gray } from "../../features/autoscore/engines.ts";
import { renderBoard, addDart, side } from "./autoscore-render.ts";

test("scores: bull, outer bull, treble 20, double 3, single 11, miss", () => {
  assert.equal(scoreAt({ x: 0, y: 0 }).label, "DB");
  assert.equal(scoreAt({ x: 10, y: 0 }).label, "25");
  assert.equal(scoreAt({ x: 0, y: -103 }).label, "T20");
  assert.equal(scoreAt({ x: 0, y: 166 }).label, "D3");
  assert.equal(scoreAt({ x: -60, y: 0 }).label, "11");
  assert.equal(scoreAt({ x: 0, y: -175 }).label, "Miss");
  assert.equal(scoreAt({ x: 103 * Math.sin(Math.PI / 10), y: -103 * Math.cos(Math.PI / 10) }).label, "T1");
  assert.ok(scoreAt({ x: 0, y: -99.5 }).wireMm < 1);
  assert.ok(sameDart({ segment: 0, multiplier: 1 }, { segment: 0, multiplier: 3 }));
});

test("calibration maps the four taps exactly and round-trips", () => {
  const img = [{ x: 400, y: 80 }, { x: 640, y: 300 }, { x: 410, y: 520 }, { x: 230, y: 290 }];
  const cal = calibrate(img);
  CAL_BOARD.forEach((b, i) => { const p = apply(cal.toImg, b); assert.ok(Math.hypot(p.x - img[i].x, p.y - img[i].y) < 1e-6); });
  const q = apply(cal.toBoard, apply(cal.toImg, { x: 33, y: -71 }));
  assert.ok(Math.hypot(q.x - 33, q.y + 71) < 1e-6);
});

test("placement: straight on is flagged, 40° to the side is good", () => {
  const front = calibrate([{ x: 320, y: 60 }, { x: 580, y: 320 }, { x: 320, y: 580 }, { x: 60, y: 320 }]);
  assert.match(placement(front, 640, 640).advice, /further round/);
  const s = side(40);
  const p = placement(s.cal, s.w, s.h);
  assert.ok(p.angle > 30 && p.angle < 50, String(p.angle));
  assert.equal(p.ok, true, p.advice);
});

test("engines find synthetic darts thrown into the middle of beds, from the side", () => {
  const s = side(40);
  const region = boardRegion(s.cal, s.w, s.h);
  const targets = [{ x: 0, y: -103 }, { x: 60, y: 40 }, { x: -120, y: -30 }, { x: 0, y: 0 }, { x: 30, y: 135 }, { x: -50, y: 120 }, { x: 140, y: -60 }, { x: 8, y: -8 }];
  const right: Record<string, number> = {};
  let before: Gray = renderBoard(s);
  for (const [k, t] of targets.entries()) {
    const after = addDart(before, s, t, k);
    const { guesses } = detectAll(before, after, s.cal, region);
    for (const g of guesses) if (sameDart(g.hit, scoreAt(t))) right[g.engine] = (right[g.engine] ?? 0) + 1;
    before = after;
  }
  for (const e of ["diff-pca", "diff-shaft"]) assert.ok((right[e] ?? 0) >= targets.length - 2, `${e}: ${right[e] ?? 0}/${targets.length}`);
});

test("change fraction: same picture 0, a big hand lots", () => {
  const s = side(40), region = boardRegion(s.cal, s.w, s.h), a = renderBoard(s);
  assert.equal(changeFraction(a, a, region), 0);
  const b = { ...a, data: a.data.map((v, i) => (i % s.w < s.w / 2 ? 255 - v : v)) };
  assert.ok(changeFraction(a, b, region) > 0.2);
  void R;
});

import { Watcher } from "../../features/autoscore/watcher.ts";
test("watcher: waits for the picture to settle, reports each dart once, then the takeout", () => {
  const s = side(40), region = boardRegion(s.cal, s.w, s.h);
  const empty = renderBoard(s);
  const w = new Watcher(s.cal, region);
  w.reset(empty);
  const one = addDart(empty, s, { x: 0, y: -103 }, 0);
  // A hand moving in front: big changes every frame, nothing reported.
  const hand = { ...empty, data: empty.data.map((v, i) => (i % s.w < 200 ? 255 - v : v)) };
  assert.equal(w.push(hand), null); assert.equal(w.push(empty), null);
  // (It waits for 5 still pictures before deciding, so a dart that's still wobbling isn't counted twice.)
  const evs = [one, one, one, one, one, one, one].map(f => w.push(f)).filter(Boolean);
  assert.equal(evs.length, 1); assert.equal(evs[0]!.kind, "dart");
  if (evs[0]!.kind === "dart") assert.ok(evs[0]!.guesses.some(g => g.hit.label === "T20"));
  const two = addDart(one, s, { x: 60, y: 40 }, 1);
  const evs2 = [two, two, two, two, two, two].map(f => w.push(f)).filter(Boolean);
  assert.equal(evs2.length, 1);
  if (evs2[0]!.kind === "dart") assert.ok(evs2[0]!.guesses.some(g => g.hit.label === scoreAt({ x: 60, y: 40 }).label));
  const back = [empty, empty, empty, empty, empty, empty].map(f => w.push(f)).filter(Boolean);
  assert.deepEqual(back.map(e => e!.kind), ["takeout"]);
  assert.equal(w.darts, 0);
});

import { estimateAffine, warpGray, changeFraction as lined } from "../../features/autoscore/watcher.ts";
test("watcher: lines up a picture that shifted, turned and zoomed slightly (phone stabilisation)", () => {
  const s = side(40), region = boardRegion(s.cal, s.w, s.h), a = renderBoard(s);
  // b = a moved 4.6 px right, 2.3 px down, turned 0.12° and zoomed 0.4%, about the middle.
  const th = 0.12 * Math.PI / 180, k = 1.004, cx = s.w / 2, cy = s.h / 2;
  const T = [Math.cos(th) / k, Math.sin(th) / k, 0, -Math.sin(th) / k, Math.cos(th) / k, 0];
  T[2] = cx - T[0] * (cx + 4.6) - T[1] * (cy + 2.3); T[5] = cy - T[3] * (cx + 4.6) - T[4] * (cy + 2.3);
  const b = warpGray(a, T);   // b(x) = a(T x)
  const before = lined(b, a, region), Tm = estimateAffine(b, a, region), after = lined(b, warpGray(a, Tm), region);
  assert.ok(before > 0.002, `misaligned pictures differ (${before})`);
  assert.ok(after < 0.0006, `lined up they match (${after})`);
});
