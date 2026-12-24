/** A crude synthetic camera view of a dartboard (from the side) and darts, for the autoscore tests. */
import { apply, calibrate, scoreAt, outDirection, R, type Calibration, type Pt } from "../../features/autoscore/geometry.ts";
import type { Gray } from "../../features/autoscore/engines.ts";

export type Scene = { w: number; h: number; cal: Calibration; deg: number };

/** A camera `deg` degrees round to the side: the board squashed horizontally by cos(deg), with a little perspective. */
export function side(deg: number): Scene {
  const w = 640, h = 480, c = Math.cos((deg * Math.PI) / 180), r = 200, cx = 330, cy = 240, k = 0.06 * Math.sin((deg * Math.PI) / 180);
  const img = [{ x: cx, y: cy - r * (1 + k) }, { x: cx + r * c, y: cy }, { x: cx, y: cy + r * (1 + k) }, { x: cx - r * c * (1 - k * 2), y: cy }];
  return { w, h, cal: calibrate(img), deg };
}

export function renderBoard(s: Scene): Gray {
  const data = new Uint8Array(s.w * s.h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const b = apply(s.cal.toBoard, { x, y }), r = Math.hypot(b.x, b.y);
    let v = 35;
    if (r <= R.doubleOut + 25) {
      const hit = scoreAt(b), idx = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5].indexOf(hit.segment);
      const dark = idx % 2 === 0;
      v = hit.ring === "miss" ? 25 : hit.ring === "bull" ? 90 : hit.ring === "outer" ? 120 : hit.multiplier > 1 ? (dark ? 95 : 135) : (dark ? 45 : 205);
      if (hit.ring !== "miss" && hit.wireMm < 0.7) v = 225;
    }
    data[y * s.w + x] = v + (((x * 7 + y * 13) % 5) - 2);
  }
  return { w: s.w, h: s.h, data };
}

/** A dart: faint steel point, dark barrel, thin shaft, wide flight, pointing up and away from the camera side, with a soft shadow. */
export function addDart(img: Gray, s: Scene, tipMm: Pt, k: number): Gray {
  const out = new Uint8Array(img.data);
  const tip = apply(s.cal.toImg, tipMm);
  // Out of the board towards the camera, give or take a few degrees (darts land at an angle).
  const o = outDirection(s.cal, s.w, s.h, tipMm)!, wob = ((k % 5) - 2) * 0.06;
  const ux = o.x * Math.cos(wob) - o.y * Math.sin(wob), uy = o.x * Math.sin(wob) + o.y * Math.cos(wob);
  const seg = (t0: number, t1: number, half: number, val: number, off = { x: 0, y: 0 }, mix = 1) => {
    const done = new Set<number>();
    for (let t = t0; t <= t1; t += 0.5) for (let s2 = -half; s2 <= half; s2 += 0.5) {
      const x = Math.round(tip.x + off.x + ux * t - uy * s2), y = Math.round(tip.y + off.y + uy * t + ux * s2);
      if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
      const i = y * img.w + x; if (done.has(i)) continue; done.add(i);
      out[i] = Math.round(out[i] * (1 - mix) + val * mix);
    }
  };
  // Shadow first (darker copy, offset down-right), then the dart on top.
  if (!process.env.NOSHADOW) seg(6, 70, 3, 0, { x: 6, y: 5 }, 0.3);
  seg(0, 7, 0.6, 150);      // steel point
  seg(7, 32, 2.5, 18);      // barrel
  seg(32, 52, 1, 30);       // shaft
  for (let t = 52; t <= 72; t += 1) seg(t, t, 1 + (t - 52) * 0.45, 60); // flight, widening
  return { w: img.w, h: img.h, data: out };
}
