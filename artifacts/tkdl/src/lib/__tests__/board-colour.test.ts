import test from "node:test";
import assert from "node:assert/strict";
import { apply, invert, homography, CAL_BOARD, type Pt } from "../../features/autoscore/geometry.ts";
import { findBoardByColour, turnNumbers } from "../../features/autoscore/board-colour.ts";

/** A board photo drawn through a known tilt: red/green doubles and trebles, black/cream singles, grey wall. */
function photo(toImg: number[], w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4), toBoard = invert(toImg);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const b = apply(toBoard, { x: x + 0.5, y: y + 0.5 }), r = Math.hypot(b.x, b.y);
    const s = Math.floor((((Math.atan2(b.x, -b.y) * 180) / Math.PI + 360 + 9) % 360) / 18), even = s % 2 === 0;
    let c = [120, 118, 112];
    if (r <= 6.35) c = [200, 30, 35]; else if (r <= 15.9) c = [30, 140, 60];
    else if (r <= 170) {
      const ring = (r >= 162) || (r >= 99 && r <= 107);
      c = ring ? (even ? [200, 30, 35] : [30, 140, 60]) : even ? [25, 25, 25] : [225, 215, 180];
    } else if (r <= 225) c = [15, 15, 15];
    const p = (y * w + x) * 4; data[p] = c[0]; data[p + 1] = c[1]; data[p + 2] = c[2]; data[p + 3] = 255;
  }
  return { width: w, height: h, data, colorSpace: "srgb" } as unknown as ImageData;
}

test("board by colour: finds a tilted board, 20 at the top, to about a pixel", () => {
  // Phone off to the side: the board looks narrower than it is tall, and a bit turned.
  const img4: Pt[] = [{ x: 200, y: 62 }, { x: 290, y: 205 }, { x: 196, y: 340 }, { x: 118, y: 200 }];
  const toImg = invert(homography(img4, CAL_BOARD));
  const found = findBoardByColour(photo(toImg, 400, 400), 400);
  assert.ok(found, "found something");
  assert.ok(found.sure, `sure (match ${found.match.toFixed(2)})`);
  assert.ok(found.numbersSure, "upright board: sure of the 20");
  for (const p of [{ x: 0, y: 0 }, ...CAL_BOARD]) {
    const a = apply(found.cal.toImg, p), b = apply(toImg, p);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1.5, `point ${JSON.stringify(p)} off by ${Math.hypot(a.x - b.x, a.y - b.y).toFixed(2)} px`);
  }
});

test("board by colour: a picture with no board isn't 'sure'", () => {
  const w = 200, h = 200, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = 90; data[i * 4 + 1] = 100; data[i * 4 + 2] = 110; data[i * 4 + 3] = 255; }
  const f = findBoardByColour({ width: w, height: h, data } as unknown as ImageData, 640);
  assert.ok(!f?.sure);
});

test("turn numbers: two segments clockwise puts the 20 where the 18 was", () => {
  const img4: Pt[] = [{ x: 200, y: 62 }, { x: 290, y: 205 }, { x: 196, y: 340 }, { x: 118, y: 200 }];
  const toImg = invert(homography(img4, CAL_BOARD));
  const cal = { img: img4, toImg, toBoard: invert(toImg) };
  const t = turnNumbers(cal, 2), a = (36 * Math.PI) / 180;
  const was18 = apply(toImg, { x: 170 * Math.sin(a), y: -170 * Math.cos(a) }), now20 = apply(t.toImg, { x: 0, y: -170 });
  assert.ok(Math.hypot(was18.x - now20.x, was18.y - now20.y) < 1e-6);
  const back = turnNumbers(t, -2), p = apply(back.toImg, { x: 0, y: -170 }), q = apply(toImg, { x: 0, y: -170 });
  assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-6);
});
