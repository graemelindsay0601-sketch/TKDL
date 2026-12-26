/**
 * Autoscore lab: find the board from its colours, no trained model needed (25 Dec 2026).
 *
 * A dartboard's doubles, trebles and bull are red and green, alternating segment by segment. So:
 *   1. pick out the red and green pixels;
 *   2. fit an ellipse to the outside of the biggest red-and-green shape (ignoring bits that stick out, like a red
 *      flight) — that's the outside of the double ring;
 *   3. try the 20 at each red segment near the top of the picture, and for each one line a drawing of a face-on board
 *      (red = +1, green = -1) up with the picture, tilt and all; keep the one that matches best.
 *   4. the colours repeat every two segments, so the 20 is taken as the red segment nearest the top of the picture.
 *      That's right whenever the phone is roughly upright (portrait or landscape). When two red segments are about
 *      equally near the top, it says the numbers need checking, and the lab offers one-tap buttons to turn them.
 * The rings and wires themselves are found either way. It uses thousands of pixels, so it's steady. Very side-on,
 * dark or blurry views fail and say so.
 */
import { apply, invert, CAL_BOARD, type Calibration, type Pt } from "./geometry.ts";

const SIDE = 512;          // work on the picture at most 512 px on its longest side
const PX = 0.8, HALF = 200; // the drawn board: 0.8 px per mm, ±200 mm
const TS = Math.round(2 * HALF * PX);

/** The face-on board drawing: red rings +1, green rings -1, everything else 0 (row-major TS x TS). */
const TEMPLATE = (() => {
  const t = new Float32Array(TS * TS);
  for (let j = 0; j < TS; j++) for (let i = 0; i < TS; i++) {
    const x = (i + 0.5) / PX - HALF, y = (j + 0.5) / PX - HALF, r = Math.hypot(x, y);
    const a = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360, red = Math.floor(((a + 9) % 360) / 18) % 2 === 0;
    let v = 0;
    if ((r >= 162 && r <= 170) || (r >= 99 && r <= 107)) v = red ? 1 : -1;
    else if (r <= 6.35) v = 1;
    else if (r <= 15.9) v = -1;
    t[j * TS + i] = v;
  }
  return t;
})();

type Gray = { w: number; h: number; d: Float32Array };
const tplCache = new Map<number, Float32Array>();
/** The board drawing blurred by `sigma` (in drawing px), so it can be matched against an equally blurred picture. */
function template(sigma: number): Float32Array {
  const key = Math.round(sigma * 10) / 10;
  let t = tplCache.get(key);
  if (!t) { t = sigma > 0.3 ? blur({ w: TS, h: TS, d: TEMPLATE }, sigma).d : TEMPLATE; tplCache.set(key, t); }
  return t;
}

/** Red minus green (1 / -1 / 0), as OpenCV's HSV thresholds would see it. */
/** The picture lightly smoothed (3 x 3) and brightened if it's dark, as RGB. */
function prepare(img: ImageData): Uint8ClampedArray {
  const { width: w, height: h, data } = img, out = new Uint8ClampedArray(w * h * 3), hist = new Uint32Array(256);
  for (let p = 0; p < w * h; p++) hist[Math.max(data[p * 4], data[p * 4 + 1], data[p * 4 + 2])]++;
  let acc = 0, p98 = 255; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= w * h * 0.98) { p98 = v; break; } }
  const gain = p98 < 220 ? Math.min(2.5, 230 / Math.max(1, p98)) : 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; s += data[(yy * w + xx) * 4 + c]; n++;
    }
    out[(y * w + x) * 3 + c] = (s / n) * gain;
  }
  return out;
}
function hsv(r: number, g: number, b: number): [number, number, number] {
  const v = Math.max(r, g, b), mn = Math.min(r, g, b), c = v - mn, s = v ? (c * 255) / v : 0;
  let hue = 0;
  if (c > 0) hue = v === r ? ((g - b) / c) * 60 : v === g ? ((b - r) / c) * 60 + 120 : ((r - g) / c) * 60 + 240;
  if (hue < 0) hue += 360;
  return [hue / 2, s, v];
}

function colourMasks(rgb: Uint8ClampedArray, w: number, h: number): { sig: Gray; mask: Uint8Array } {
  const sig = new Float32Array(w * h), mask = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const r = rgb[p * 3], g = rgb[p * 3 + 1], b = rgb[p * 3 + 2];
    const [H, s, v] = hsv(r, g, b);
    const isRed = (H <= 10 || H >= 165) && s >= 90 && v >= 50, isGreen = H >= 38 && H <= 95 && s >= 60 && v >= 35;
    sig[p] = isRed ? 1 : isGreen ? -1 : 0; mask[p] = isRed || isGreen ? 1 : 0;
  }
  return { sig: { w, h, d: sig }, mask };
}

function boxFilter(m: Uint8Array, w: number, h: number, r: number, max: boolean): Uint8Array {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = max ? 0 : 1;
    for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { const q = m[y * w + k]; if (max ? q > v : q < v) v = q; }
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = max ? 0 : 1;
    for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { const q = tmp[k * w + x]; if (max ? q > v : q < v) v = q; }
    out[y * w + x] = v;
  }
  return out;
}

/** The outside edge of the biggest red-and-green shape, as points (one per ray from its middle). */
function outline(mask: Uint8Array, w: number, h: number): Pt[] | null {
  const closed = boxFilter(boxFilter(mask, w, h, 4, true), w, h, 4, false);
  const lab = new Int32Array(w * h), stack: number[] = [];
  let best = 0, bestSize = 0, id = 0;
  for (let p = 0; p < w * h; p++) {
    if (!closed[p] || lab[p]) continue;
    id++; let size = 0; stack.push(p); lab[p] = id;
    while (stack.length) {
      const q = stack.pop()!, x = q % w, y = (q / w) | 0; size++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx; if (closed[n] && !lab[n]) { lab[n] = id; stack.push(n); }
      }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  if (bestSize < 400) return null;
  let sx = 0, sy = 0;
  for (let p = 0; p < w * h; p++) if (lab[p] === best) { sx += p % w; sy += (p / w) | 0; }
  const cx = sx / bestSize, cy = sy / bestSize, far = Math.hypot(w, h), pts: Pt[] = [];
  for (let k = 0; k < 720; k++) {
    const a = (k * Math.PI) / 360, dx = Math.cos(a), dy = Math.sin(a);
    let last: Pt | null = null;
    for (let t = 0; t < far; t += 0.5) {
      const x = Math.round(cx + dx * t), y = Math.round(cy + dy * t);
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      if (lab[y * w + x] === best) last = { x, y };
    }
    if (last) pts.push(last);
  }
  return pts.length > 50 ? pts : null;
}

type Ellipse = { cx: number; cy: number; r1: number; r2: number; t: number };
/** Least-squares conic a x² + b xy + c y² + d x + e y = 1 through the points (centred and scaled first). */
function fitEllipse(pts: Pt[]): Ellipse | null {
  let mx = 0, my = 0; for (const p of pts) { mx += p.x; my += p.y; } mx /= pts.length; my /= pts.length;
  let sc = 0; for (const p of pts) sc += Math.hypot(p.x - mx, p.y - my); sc = sc / pts.length || 1;
  const N = Array.from({ length: 5 }, () => new Array(5).fill(0)), v = new Array(5).fill(0);
  for (const p of pts) {
    const x = (p.x - mx) / sc, y = (p.y - my) / sc, row = [x * x, x * y, y * y, x, y];
    for (let i = 0; i < 5; i++) { v[i] += row[i]; for (let j = 0; j < 5; j++) N[i][j] += row[i] * row[j]; }
  }
  const s = solve(N, v); if (!s) return null;
  const [a, b, c, d, e] = s, det = 4 * a * c - b * b;
  if (!(det > 1e-12)) return null;
  const x0 = (b * e - 2 * c * d) / det, y0 = (b * d - 2 * a * e) / det;
  const k = a * x0 * x0 + b * x0 * y0 + c * y0 * y0 + d * x0 + e * y0 - 1;
  const tr = a + c, df = Math.sqrt(((a - c) / 2) ** 2 + (b / 2) ** 2), l1 = tr / 2 + df, l2 = tr / 2 - df;
  if (!(-k / l1 > 0 && -k / l2 > 0)) return null;
  const t = Math.abs(b) < 1e-12 ? (a <= c ? 0 : Math.PI / 2) : Math.atan2(l1 - a, b / 2);
  return { cx: x0 * sc + mx, cy: y0 * sc + my, r1: Math.sqrt(-k / l1) * sc, r2: Math.sqrt(-k / l2) * sc, t };
}
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
const rho = (e: Ellipse, p: Pt) => {
  const dx = p.x - e.cx, dy = p.y - e.cy, c = Math.cos(e.t), s = Math.sin(e.t);
  return Math.hypot((dx * c + dy * s) / e.r1, (-dx * s + dy * c) / e.r2);
};
/** Ellipse through most of the outline, ignoring what sticks out. Seeded, so the same picture gives the same answer. */
function ransacEllipse(pts: Pt[]): Ellipse | null {
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let best: Pt[] = [];
  for (let it = 0; it < 400; it++) {
    const sub = Array.from({ length: 6 }, () => pts[Math.floor(rnd() * pts.length)]);
    const e = fitEllipse(sub); if (!e || e.r1 < 10 || e.r2 < 10 || Math.max(e.r1, e.r2) / Math.min(e.r1, e.r2) > 4) continue;
    const inl = pts.filter(p => Math.abs(rho(e, p) - 1) < 0.03);
    if (inl.length > best.length) best = inl;
  }
  return best.length >= 30 ? fitEllipse(best) : null;
}

function blur(g: Gray, sigma: number): Gray {
  const r = Math.ceil(sigma * 3), k: number[] = []; let s = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); s += v; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const { w, h, d } = g, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * d[y * w + Math.min(w - 1, Math.max(0, x + i))]; tmp[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]; out[y * w + x] = v; }
  return { w, h, d: out };
}
function bilinear(g: Gray, x: number, y: number): number {
  if (x < 0 || y < 0 || x > g.w - 1 || y > g.h - 1) return 0;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(g.w - 1, x0 + 1), y1 = Math.min(g.h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  return (g.d[y0 * g.w + x0] * (1 - fx) + g.d[y0 * g.w + x1] * fx) * (1 - fy) + (g.d[y1 * g.w + x0] * (1 - fx) + g.d[y1 * g.w + x1] * fx) * fy;
}

/**
 * Line the board drawing up with the picture: Levenberg-Marquardt on the homography numbers (board mm → picture px),
 * with a brightness gain and offset solved each step. A step is only kept if the match improves; otherwise a smaller
 * one is tried. `affine` leaves out the tilt (first stages); the full homography comes in once it's close.
 * Returns the fit and how well it matches (correlation, -1..1).
 */
function align(img: Gray, H0: number[], iters: number, tpl: Float32Array = TEMPLATE, affine = false): { H: number[]; cc: number } {
  const STEP = 2, us: number[] = [], vs: number[] = [], ts: number[] = [];
  for (let j = 0; j < TS; j += STEP) for (let i = 0; i < TS; i += STEP) { us.push(((i + 0.5) / PX - HALF) / 200); vs.push(((j + 0.5) / PX - HALF) / 200); ts.push(tpl[j * TS + i]); }
  const n = ts.length, gx: Gray = { ...img, d: new Float32Array(img.w * img.h) }, gy: Gray = { ...img, d: new Float32Array(img.w * img.h) };
  for (let y = 1; y < img.h - 1; y++) for (let x = 1; x < img.w - 1; x++) {
    gx.d[y * img.w + x] = (img.d[y * img.w + x + 1] - img.d[y * img.w + x - 1]) / 2;
    gy.d[y * img.w + x] = (img.d[(y + 1) * img.w + x] - img.d[(y - 1) * img.w + x]) / 2;
  }
  let st = 0, stt = 0; for (const t of ts) { st += t; stt += t * t; }
  const X = new Float32Array(n), Y = new Float32Array(n), D = new Float32Array(n), I = new Float32Array(n);
  /** Warp, sample, and score h: correlation, best gain/offset, and the squared error left with them. */
  const evaluate = (h: number[]) => {
    let si = 0, sii = 0, sit = 0;
    for (let k = 0; k < n; k++) {
      const u = us[k], v = vs[k], d = h[6] * u + h[7] * v + 1;
      X[k] = (h[0] * u + h[1] * v + h[2]) / d; Y[k] = (h[3] * u + h[4] * v + h[5]) / d; D[k] = d;
      const iv = bilinear(img, X[k], Y[k]); I[k] = iv; si += iv; sii += iv * iv; sit += iv * ts[k];
    }
    const ci = sii - (si * si) / n, ct = stt - (st * st) / n, cit = sit - (si * st) / n;
    const cc = ci > 1e-9 && ct > 1e-9 ? cit / Math.sqrt(ci * ct) : 0;
    const alpha = ci > 1e-9 ? cit / ci : 1, beta = (st - alpha * si) / n;
    return { cc, alpha, beta, cost: ct * (1 - cc * cc) };
  };
  // Parameters scaled so each is about the same size: u, v are mm / 200.
  let h = [H0[0] * 200, H0[1] * 200, H0[2], H0[3] * 200, H0[4] * 200, H0[5], H0[6] * 200, H0[7] * 200];
  if (affine) { h[6] = 0; h[7] = 0; }
  let cur = evaluate(h), lambda = 1e-3;
  const P = affine ? 6 : 8;
  for (let it = 0; it < iters; it++) {
    const { alpha, beta } = cur;
    const JtJ = Array.from({ length: P }, () => new Array(P).fill(0)), Jtr = new Array(P).fill(0), J = new Array(8);
    for (let k = 0; k < n; k++) {
      const u = us[k], v = vs[k], d = D[k], ix = alpha * bilinear(gx, X[k], Y[k]), iy = alpha * bilinear(gy, X[k], Y[k]);
      if (ix === 0 && iy === 0) continue;
      const r = alpha * I[k] + beta - ts[k];
      J[0] = ix * u / d; J[1] = ix * v / d; J[2] = ix / d; J[3] = iy * u / d; J[4] = iy * v / d; J[5] = iy / d;
      J[6] = -(ix * X[k] + iy * Y[k]) * u / d; J[7] = -(ix * X[k] + iy * Y[k]) * v / d;
      for (let a = 0; a < P; a++) { Jtr[a] += J[a] * r; for (let b = a; b < P; b++) JtJ[a][b] += J[a] * J[b]; }
    }
    for (let a = 0; a < P; a++) for (let b = 0; b < a; b++) JtJ[a][b] = JtJ[b][a];
    let improved = false;
    for (let tries = 0; tries < 6 && !improved; tries++) {
      const A = JtJ.map((row, a) => row.map((x, b) => (a === b ? x * (1 + lambda) + 1e-9 : x)));
      const dh = solve(A, Jtr.map(x => -x));
      if (!dh) { lambda *= 10; continue; }
      const next = h.map((x, i) => (i < P ? x + dh[i] : x)), ev = evaluate(next);
      if (ev.cost < cur.cost) { h = next; cur = ev; lambda = Math.max(1e-6, lambda / 3); improved = true; }
      else { lambda *= 8; evaluate(h); }
    }
    if (!improved) break;
  }
  evaluate(h);
  return { H: [h[0] / 200, h[1] / 200, h[2], h[3] / 200, h[4] / 200, h[5], h[6] / 200, h[7] / 200, 1], cc: cur.cc };
}

export type ColourFound = { cal: Calibration; match: number; numbersSure: boolean; sure: boolean };

/** The same board with its numbers turned by `segments` (positive = clockwise), for the "turn the numbers" buttons. */
export function turnNumbers(cal: Calibration, segments: number): Calibration {
  const a = (segments * 18 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), H = cal.toImg;
  // board point b is now drawn where (b turned by a) was: toImg' = toImg · Rot(a)
  const R = [c, -s, 0, s, c, 0, 0, 0, 1], M = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) M[i * 3 + j] += H[i * 3 + k] * R[k * 3 + j];
  const toBoard = invert(M);
  return { img: CAL_BOARD.map(p => apply(M, p)), toBoard, toImg: M };
}

/** Find the board in `img` (any size; worked on at up to 512 px). The calibration is in the lab's `labW`-wide picture. */
export function findBoardByColour(img: ImageData, labW: number): ColourFound | null {
  let work = img;
  const k0 = Math.min(1, SIDE / Math.max(img.width, img.height));
  if (k0 < 1) {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.getContext("2d")!.putImageData(img, 0, 0);
    const d = document.createElement("canvas"); d.width = Math.round(img.width * k0); d.height = Math.round(img.height * k0);
    const ctx = d.getContext("2d", { willReadFrequently: true })!; ctx.drawImage(c, 0, 0, d.width, d.height); work = ctx.getImageData(0, 0, d.width, d.height);
  }
  const { width: w, height: h } = work, rgb = prepare(work), { sig, mask } = colourMasks(rgb, w, h);
  const out = outline(mask, w, h); if (!out) return null;
  const e = ransacEllipse(out); if (!e) return null;
  // Coarse to fine: blurred picture and drawing first (so they overlap even when the first guess is a few px out),
  // then sharper. Blur sizes in picture px; the drawing gets the same blur in board terms.
  const pxPerMm = (e.r1 + e.r2) / 2 / 170, ladder = [6, 3, 1.5, 0.8].map(sg => ({ img: blur(sig, sg), tpl: template((sg * PX) / pxPerMm), it: sg >= 3 ? 14 : 10 }));
  const fits: { H: number[]; cc: number; up: number }[] = [];
  for (let s = 0; s < 20; s++) {
    // Board mm → picture: circle of 170 mm onto the ellipse, the 20 turned by s segments.
    const phi = (s * 18 * Math.PI) / 180, c = Math.cos(e.t), sn = Math.sin(e.t), cp = Math.cos(phi), sp = Math.sin(phi);
    const A = [[c * e.r1 / 170, -sn * e.r2 / 170], [sn * e.r1 / 170, c * e.r2 / 170]];
    const M = [[A[0][0] * cp + A[0][1] * sp, -A[0][0] * sp + A[0][1] * cp], [A[1][0] * cp + A[1][1] * sp, -A[1][0] * sp + A[1][1] * cp]];
    const H0 = [M[0][0], M[0][1], e.cx, M[1][0], M[1][1], e.cy, 0, 0, 1];
    const top = apply(H0, { x: 0, y: -170 });
    if (Math.abs((Math.atan2(top.x - e.cx, -(top.y - e.cy)) * 180) / Math.PI) > 60) continue;
    let a2 = { H: H0, cc: 0 };
    ladder.forEach((st, i) => { a2 = align(st.img, a2.H, st.it, st.tpl, i < 2); });
    a2 = align(ladder[ladder.length - 1].img, a2.H, 0);   // how well the sharp drawing matches
    // How far the 20 is from "up" in the picture, measured round the board itself in degrees (0 = upright phone).
    // On the board, not in the picture: seen side-on the board is squashed and segments look closer together.
    const m0 = apply(a2.H, { x: 0, y: 0 }), u = apply(invert(a2.H), { x: m0.x, y: m0.y - 20 });
    const up = Math.abs((Math.atan2(u.x, -u.y) * 180) / Math.PI);
    fits.push({ ...a2, up });
  }
  if (!fits.length) return null;
  // The colours fit equally well every two segments: of the fits that line up with them, the 20 nearest the top.
  // Sure of the numbers only if no other red segment is nearly as close to the top.
  const topCc = Math.max(...fits.map(f => f.cc)), good = fits.filter(f => f.cc >= topCc - 0.05 && f.H.every(Number.isFinite));
  if (!good.length) return null;
  good.sort((a, b) => a.up - b.up);
  const pick = good[0];
  const numbersSure = pick.up <= 12;   // the next red segment is then at least 24° further round
  const s = labW / w, toImg = [pick.H[0] * s, pick.H[1] * s, pick.H[2] * s, pick.H[3] * s, pick.H[4] * s, pick.H[5] * s, pick.H[6], pick.H[7], pick.H[8]];
  const toBoard = invert(toImg);
  if (!toBoard.every(Number.isFinite)) return null;
  const img4 = CAL_BOARD.map(p => apply(toImg, p)), rPx = Math.hypot(img4[0].x - img4[2].x, img4[0].y - img4[2].y) / 2;
  return { cal: { img: img4, toBoard, toImg }, match: pick.cc, numbersSure, sure: pick.cc >= 0.5 && rPx > labW * 0.08 };
}
