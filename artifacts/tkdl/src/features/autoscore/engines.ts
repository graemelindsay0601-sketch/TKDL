/**
 * Autoscore lab: the detectors (24 Dec 2026). Each one is handed the settled picture before a dart and the settled
 * picture after it (greyscale, same size) plus the calibration, and says where the new dart's tip is and what it scores.
 * The lab runs every engine on every dart and records which ones the player agreed with, so the numbers pick the winner.
 *
 *  - "diff-pca": the classic approach most home-made scorers use. Difference the two pictures (allowing for the
 *    camera's brightness drifting and for the dart's shadow), take the biggest changed patch as the dart, find its long
 *    axis, call the narrower end the tip (the flight is the wide end), then walk on along the axis over the faint
 *    difference to reach the steel point.
 *  - "diff-shaft": same patch, but measures its width every couple of pixels, keeps only the thin run (the barrel and
 *    shaft, not the flight), fits a straight line through that and walks out along the line to the tip.
 *
 * A model engine can sit alongside these later (same inputs, same output). Pure: no DOM, so it can be tested on its own.
 */
import { apply, scoreAt, outDirection, R, type Calibration, type Hit, type Pt } from "./geometry.ts";

export type Gray = { w: number; h: number; data: Uint8Array };
export type Guess = { engine: string; tip: Pt; board: Pt; hit: Hit; confidence: number; note?: string };
export type Blob = { pixels: number[]; area: number };
export type Prepared = { d: Float32Array; mask: Uint8Array; T: number; blob: Blob | null; changed: number; gain: number };

/** Which pixels are on (or just off) the board: inside 1.35× the double ring, where a flight can still be. */
export function boardRegion(cal: Calibration, w: number, h: number, scale = 1.35): Uint8Array {
  const m = new Uint8Array(w * h), lim = (R.doubleOut * scale) ** 2;
  const H = cal.toBoard;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const W = H[6] * x + H[7] * y + H[8];
    const bx = (H[0] * x + H[1] * y + H[2]) / W, by = (H[3] * x + H[4] * y + H[5]) / W;
    if (bx * bx + by * by <= lim) m[y * w + x] = 1;
  }
  return m;
}

const grad = (g: Uint8Array, w: number, i: number) => Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + w] - g[i - w]);

/**
 * How much brighter `after` is than `before`, place by place: the median ratio in each 64 px block, tidied with its
 * neighbours and blended smoothly between blocks. Flicker bands and exposure changes vary across the picture; one
 * number for the whole board can't follow them. Medians, and kept within 25% of the picture's overall change, so a
 * dart in a block (big when zoomed in) can't be mistaken for lighting.
 */
export function localGain(before: ArrayLike<number>, after: ArrayLike<number>, w: number, h: number, step = 1, block = 64): (x: number, y: number) => number {
  const bw = Math.ceil(w / block), bh = Math.ceil(h / block), raw = new Float32Array(bw * bh).fill(NaN), all: number[] = [];
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const rs: number[] = [];
    for (let y = by * block; y < Math.min(h, (by + 1) * block); y += 3) for (let x = bx * block; x < Math.min(w, (bx + 1) * block); x += 3) {
      const i = (y * w + x) * step, b = before[i]; if (b > 12) rs.push(after[i] / b);
    }
    if (rs.length >= 8) { rs.sort((a, b) => a - b); raw[by * bw + bx] = rs[rs.length >> 1]; all.push(raw[by * bw + bx]); }
  }
  all.sort((a, b) => a - b);
  const global = all.length ? all[all.length >> 1] : 1, g = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const nb: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = raw[(by + dy) * bw + bx + dx]; if (bx + dx >= 0 && bx + dx < bw && by + dy >= 0 && by + dy < bh && Number.isFinite(v)) nb.push(v); }
    nb.sort((a, b) => a - b);
    const v = nb.length ? nb[nb.length >> 1] : global;
    g[by * bw + bx] = Math.min(1.8, Math.max(0.55, Math.min(global * 1.25, Math.max(global / 1.25, v))));
  }
  return (x, y) => {
    const fx = Math.min(bw - 1, Math.max(0, x / block - 0.5)), fy = Math.min(bh - 1, Math.max(0, y / block - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(bw - 1, x0 + 1), y1 = Math.min(bh - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    return (g[y0 * bw + x0] * (1 - ax) + g[y0 * bw + x1] * ax) * (1 - ay) + (g[y1 * bw + x0] * (1 - ax) + g[y1 * bw + x1] * ax) * ay;
  };
}

/** Difference the two pictures and find the dart: the biggest changed patch on the board. */
export function prepare(before: Gray, after: Gray, region: Uint8Array, opts: { minArea?: number } = {}): Prepared {
  const { w, h } = after, n = w * h;
  // Brightness drift: the median ratio of after to before over a sample of board pixels.
  const ratios: number[] = [];
  for (let i = 0; i < n; i += 7) if (region[i] && before.data[i] > 12) ratios.push(after.data[i] / before.data[i]);
  ratios.sort((a, b) => a - b);
  const gain = ratios.length ? Math.min(1.6, Math.max(0.6, ratios[ratios.length >> 1])) : 1;
  // Place-by-place brightness change (flicker bands, exposure), so only what really changed is left.
  const lg = localGain(before.data, after.data, w, h), G = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) G[y * w + x] = lg(x, y);
  const d = new Float32Array(n);
  const absd: number[] = [];
  for (let i = 0; i < n; i++) { if (!region[i]) continue; d[i] = after.data[i] - G[i] * before.data[i]; if (i % 5 === 0) absd.push(Math.abs(d[i])); }
  absd.sort((a, b) => a - b);
  const mad = absd.length ? absd[absd.length >> 1] : 4;
  const T = Math.max(16, 5 * mad);
  const mask = new Uint8Array(n);
  let changed = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!region[i] || Math.abs(d[i]) < T) continue;
    // Shadow: uniformly darker, with the board's texture still showing through.
    const ratio = after.data[i] / Math.max(1, G[i] * before.data[i]);
    // (A dart is far darker than that, or brighter; a shadow keeps 55–90% of the light. Where the board has texture,
    // a shadow keeps it too, so a changed texture means it's a real object after all.)
    if (ratio > 0.55 && ratio < 0.9) {
      const gb = grad(before.data, w, i) * ratio * G[i], ga = grad(after.data, w, i);
      if (gb <= 10 || Math.abs(ga - gb) < 0.35 * gb) continue;
    }
    mask[i] = 1; changed++;
  }
  // Open: drop specks (a pixel needs 3+ changed neighbours to stay).
  const open = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!mask[i]) continue;
    const nb = mask[i - 1] + mask[i + 1] + mask[i - w] + mask[i + w] + mask[i - w - 1] + mask[i - w + 1] + mask[i + w - 1] + mask[i + w + 1];
    if (nb >= 3) open[i] = 1;
  }
  const blob = biggestBlob(open, w, h, opts.minArea ?? Math.max(25, Math.round(n * 0.00012)));
  return { d, mask: open, T, blob, changed, gain };
}

/**
 * The dart: the largest connected patch, plus any smaller patches lying along its line. A dart often shows up in
 * pieces (the flight barely differs from a dark bed, the steel point is thin), and the pieces line up.
 */
export function biggestBlob(m: Uint8Array, w: number, h: number, minArea: number): Blob | null {
  const seen = new Uint8Array(w * h), comps: number[][] = [];
  const stack: number[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const px: number[] = []; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!; px.push(i);
      const x = i % w, y = (i / w) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if (m[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (px.length >= 6) comps.push(px);
  }
  if (!comps.length) return null;
  comps.sort((a, b) => b.length - a.length);
  let main = comps[0];
  for (let pass = 0; pass < 2; pass++) {
    const a = axisOf(main, w);
    let tMin = Infinity, tMax = -Infinity;
    for (const i of main) { const t = ((i % w) - a.cx) * a.ux + (((i / w) | 0) - a.cy) * a.uy; tMin = Math.min(tMin, t); tMax = Math.max(tMax, t); }
    const merged = [...main];
    for (const c of comps.slice(1)) {
      if (c === main) continue;
      let sx = 0, sy = 0; for (const i of c) { sx += i % w; sy += (i / w) | 0; }
      const dx = sx / c.length - a.cx, dy = sy / c.length - a.cy;
      const t = dx * a.ux + dy * a.uy, perp = Math.abs(-dx * a.uy + dy * a.ux);
      const gap = t < tMin ? tMin - t : t > tMax ? t - tMax : 0;
      if (perp <= 4 + c.length ** 0.5 * 0.5 && gap <= 45 && a.elong > 2) merged.push(...c);
    }
    if (merged.length === main.length) break;
    main = merged;
  }
  return main.length >= minArea ? { pixels: main, area: main.length } : null;
}

type Axis = { cx: number; cy: number; ux: number; uy: number; elong: number };
function axisOf(px: number[], w: number): Axis {
  let sx = 0, sy = 0; for (const i of px) { sx += i % w; sy += (i / w) | 0; }
  const cx = sx / px.length, cy = sy / px.length;
  let xx = 0, yy = 0, xy = 0;
  for (const i of px) { const dx = (i % w) - cx, dy = ((i / w) | 0) - cy; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
  const th = 0.5 * Math.atan2(2 * xy, xx - yy);
  const ux = Math.cos(th), uy = Math.sin(th);
  const tr = xx + yy, det = xx * yy - xy * xy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const l1 = tr / 2 + disc, l2 = Math.max(1e-6, tr / 2 - disc);
  return { cx, cy, ux, uy, elong: Math.sqrt(l1 / l2) };
}

/** Walk on from p along direction (ux,uy) while the difference stays above a low threshold. */
function walk(p: Pt, ux: number, uy: number, prep: Prepared, w: number, h: number, max = 60): Pt {
  let last = p;
  const lo = prep.T * 0.45;
  for (let k = 1; k <= max; k++) {
    const x = Math.round(p.x + ux * k), y = Math.round(p.y + uy * k);
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) break;
    let hit = false;
    for (let dy = -1; dy <= 1 && !hit; dy++) for (let dx = -1; dx <= 1; dx++) if (Math.abs(prep.d[(y + dy) * w + x + dx]) >= lo) { hit = true; break; }
    if (hit) last = { x: p.x + ux * k, y: p.y + uy * k }; else if (k - Math.hypot(last.x - p.x, last.y - p.y) > 3) break;
  }
  return last;
}

/** Width of the patch in slices along the axis: [t, width, mean perpendicular offset]. */
function profile(px: number[], w: number, a: Axis, bin = 2) {
  const rows = new Map<number, number[]>();
  for (const i of px) {
    const dx = (i % w) - a.cx, dy = ((i / w) | 0) - a.cy;
    const t = Math.round((dx * a.ux + dy * a.uy) / bin), s = -dx * a.uy + dy * a.ux;
    (rows.get(t) ?? rows.set(t, []).get(t)!).push(s);
  }
  return [...rows.entries()].sort((x, y) => x[0] - y[0]).map(([t, ss]) => ({ t: t * bin, width: Math.max(...ss) - Math.min(...ss) + 1, mid: (Math.max(...ss) + Math.min(...ss)) / 2, n: ss.length }));
}

/** Which way darts stick out towards the camera at this patch (from the calibration), or null. */
function outAt(prep: Prepared, cal: Calibration, w: number, h: number, a: Axis): Pt | null {
  return outDirection(cal, w, h, apply(cal.toBoard, { x: a.cx, y: a.cy }));
}
/** Is the low-t end of the axis the tip? By the camera pose when it's clear, else null. */
function lowEndIsTipByPose(a: Axis, out: Pt | null): boolean | null {
  if (!out) return null;
  const c = a.ux * out.x + a.uy * out.y;
  return Math.abs(c) < 0.25 ? null : c > 0; // the axis points out of the board, so its low end is on the board
}

const conf = (elong: number, area: number) => Math.max(0, Math.min(1, (elong - 1.5) / 4)) * Math.min(1, area / 120);

export function diffPca(prep: Prepared, cal: Calibration, w: number, h: number): Guess | null {
  if (!prep.blob) return null;
  const a = axisOf(prep.blob.pixels, w), prof = profile(prep.blob.pixels, w, a);
  const span = prof[prof.length - 1].t - prof[0].t, edge = Math.max(4, span * 0.15);
  const widthNear = (fromLow: boolean) => {
    const rows = prof.filter(r => fromLow ? r.t <= prof[0].t + edge : r.t >= prof[prof.length - 1].t - edge);
    return rows.reduce((s, r) => s + r.width, 0) / Math.max(1, rows.length);
  };
  const lowIsTip = lowEndIsTipByPose(a, outAt(prep, cal, w, h, a)) ?? widthNear(true) < widthNear(false);
  const end = lowIsTip ? prof[0] : prof[prof.length - 1];
  const sgn = lowIsTip ? -1 : 1;
  const start = { x: a.cx + end.t * a.ux - end.mid * a.uy, y: a.cy + end.t * a.uy + end.mid * a.ux };
  const tip = walk(start, sgn * a.ux, sgn * a.uy, prep, w, h);
  const board = apply(cal.toBoard, tip);
  return { engine: "diff-pca", tip, board, hit: scoreAt(board), confidence: conf(a.elong, prep.blob.area) };
}

export function diffShaft(prep: Prepared, cal: Calibration, w: number, h: number): Guess | null {
  if (!prep.blob) return null;
  const a = axisOf(prep.blob.pixels, w), prof = profile(prep.blob.pixels, w, a);
  if (prof.length < 4) return diffPca(prep, cal, w, h);
  // The flight is the widest part; the tip is at the far end from it. Keep the thin rows on the tip side.
  const widest = prof.reduce((b, r) => (r.width > b.width ? r : b), prof[0]);
  const lowIsTip = lowEndIsTipByPose(a, outAt(prep, cal, w, h, a)) ?? Math.abs(prof[0].t - widest.t) > Math.abs(prof[prof.length - 1].t - widest.t);
  const side = prof.filter(r => (lowIsTip ? r.t < widest.t : r.t > widest.t));
  const minW = Math.min(...side.map(r => r.width), widest.width);
  const thin = side.filter(r => r.width <= Math.max(2, minW * 1.8));
  const pts = (thin.length >= 3 ? thin : side.length ? side : prof).map(r => ({ x: a.cx + r.t * a.ux - r.mid * a.uy, y: a.cy + r.t * a.uy + r.mid * a.ux }));
  // Straight line through the shaft (least squares along its own principal direction).
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length, my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let xx = 0, yy = 0, xy = 0; for (const p of pts) { xx += (p.x - mx) ** 2; yy += (p.y - my) ** 2; xy += (p.x - mx) * (p.y - my); }
  const th = 0.5 * Math.atan2(2 * xy, xx - yy);
  let ux = Math.cos(th), uy = Math.sin(th);
  // Point the line towards the tip end.
  if ((ux * a.ux + uy * a.uy) * (lowIsTip ? -1 : 1) < 0) { ux = -ux; uy = -uy; }
  const far = pts.reduce((b, p) => ((p.x - mx) * ux + (p.y - my) * uy > (b.x - mx) * ux + (b.y - my) * uy ? p : b), pts[0]);
  const proj = (far.x - mx) * ux + (far.y - my) * uy;
  const tip = walk({ x: mx + proj * ux, y: my + proj * uy }, ux, uy, prep, w, h);
  const board = apply(cal.toBoard, tip);
  return { engine: "diff-shaft", tip, board, hit: scoreAt(board), confidence: conf(a.elong, prep.blob.area) * (thin.length >= 3 ? 1 : 0.6) };
}

/**
 * "diff-pose": uses the camera's position (from the calibration) to know which way darts stick out in the picture.
 * The tip is the part of the patch furthest back towards the board along that direction; then walk on over the faint
 * difference to the steel point.
 */
export function diffPose(prep: Prepared, cal: Calibration, w: number, h: number): Guess | null {
  if (!prep.blob) return null;
  const a = axisOf(prep.blob.pixels, w);
  const out = outAt(prep, cal, w, h, a);
  if (!out) return null;
  let lo = Infinity;
  for (const i of prep.blob.pixels) lo = Math.min(lo, (i % w) * out.x + ((i / w) | 0) * out.y);
  let sx = 0, sy = 0, n = 0;
  for (const i of prep.blob.pixels) { const x = i % w, y = (i / w) | 0; if (x * out.x + y * out.y <= lo + 2) { sx += x; sy += y; n++; } }
  // Walk along the dart's own line (its long axis, pointed back towards the board).
  let ux = a.ux, uy = a.uy; if (ux * out.x + uy * out.y > 0) { ux = -ux; uy = -uy; }
  if (a.elong < 2.2) { ux = -out.x; uy = -out.y; }
  const tip = walk({ x: sx / n, y: sy / n }, ux, uy, prep, w, h, 25);
  const board = apply(cal.toBoard, tip);
  return { engine: "diff-pose", tip, board, hit: scoreAt(board), confidence: conf(a.elong, prep.blob.area) };
}

export const ENGINES = [
  { id: "diff-pca", name: "Compare + long axis", run: diffPca },
  { id: "diff-shaft", name: "Compare + shaft line", run: diffShaft },
  { id: "diff-pose", name: "Compare + camera angle", run: diffPose },
] as const;

/** Run every engine on one dart. */
export function detectAll(before: Gray, after: Gray, cal: Calibration, region: Uint8Array): { guesses: Guess[]; prep: Prepared } {
  const prep = prepare(before, after, region);
  const guesses = ENGINES.map(e => e.run(prep, cal, after.w, after.h)).filter((g): g is Guess => !!g);
  return { guesses, prep };
}

/** How much of the board changed between two pictures (0–1), for spotting hands in the way and darts being pulled. */
export function changeFraction(a: Gray, b: Gray, region: Uint8Array, thresh = 28): number {
  let n = 0, c = 0;
  for (let i = 0; i < a.data.length; i += 3) { if (!region[i]) continue; n++; if (Math.abs(a.data[i] - b.data[i]) > thresh) c++; }
  return n ? c / n : 0;
}
