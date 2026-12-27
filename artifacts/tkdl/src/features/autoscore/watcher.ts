/**
 * Autoscore lab: watching the camera (24 Dec 2026). Frames come in a few times a second; the watcher waits for the
 * picture to settle (a dart has landed and stopped wobbling, or a hand has moved away), then decides what happened:
 *  - a new dart: a small change against the last settled picture → run every engine on (before, after);
 *  - darts pulled: the board looks like it did at the start of the turn again → next turn;
 *  - something big (the phone moved, the light changed, someone stood in front) → just take the new picture as settled.
 * Pure, so it can be tested on its own.
 */
import { detectAll, type Gray, type Guess, type Prepared } from "./engines.ts";
import type { Calibration } from "./geometry.ts";

/**
 * How far `b` has to move to line up with `a` (px, sub-pixel): b(x - d) ≈ a(x), searched within `radius` px of
 * `guess`. Phones nudge the picture a pixel or three between frames (stabilisation, the stand settling) and drift
 * further over a session; on a board full of fine detail that alone looks like movement everywhere. Sum of absolute
 * differences over a sample of the board, then a parabola through the best three for the fraction. Kept to a small
 * search round a good guess: the board's repeating wires and segments can line up wrongly further out.
 */
export function estimateShift(a: Gray, b: Gray, region: Uint8Array, guess = { dx: 0, dy: 0 }, radius = 6, rect?: { x0: number; y0: number; x1: number; y1: number }, step = 3): { dx: number; dy: number } {
  const { w, h } = a, gx = Math.round(guess.dx), gy = Math.round(guess.dy), m = Math.max(Math.abs(gx), Math.abs(gy)) + radius + 2;
  const pts: number[] = [];
  const X0 = Math.max(m, rect?.x0 ?? 0), X1 = Math.min(w - m, rect?.x1 ?? w), Y0 = Math.max(m, rect?.y0 ?? 0), Y1 = Math.min(h - m, rect?.y1 ?? h);
  for (let y = Y0; y < Y1; y += step) for (let x = X0; x < X1; x += step) if (region[y * w + x]) pts.push(y * w + x);
  if (pts.length < 30) return { dx: guess.dx, dy: guess.dy };
  const E = new Map<number, number>();
  const err = (dx: number, dy: number) => {
    const k = (dy + 512) * 1024 + dx + 512; let e = E.get(k);
    if (e === undefined) { e = 0; const o = dy * w + dx; for (const p of pts) e += Math.abs(a.data[p] - b.data[p - o]); E.set(k, e); }
    return e;
  };
  let bx = gx, by = gy, be = err(gx, gy);
  for (let dy = gy - radius; dy <= gy + radius; dy++) for (let dx = gx - radius; dx <= gx + radius; dx++) { const e = err(dx, dy); if (e < be) { be = e; bx = dx; by = dy; } }
  const frac = (mi: number, c: number, pl: number) => { const d = mi - 2 * c + pl; return d > 1e-9 ? Math.max(-0.5, Math.min(0.5, (mi - pl) / (2 * d))) : 0; };
  return { dx: bx + frac(err(bx - 1, by), be, err(bx + 1, by)), dy: by + frac(err(bx, by - 1), be, err(bx, by + 1)) };
}

/**
 * The biggest connected patch of change between two lined-up pictures, in board pixels (sampled every 2 px, gaps of
 * one sample bridged). A dart changes one solid patch; camera grain changes scattered single pixels, which add up to
 * a similar total on a grainy live picture but never join into a big patch.
 */
export function biggestChange(a: Gray, b: Gray, region: Uint8Array, thresh = 28): number {
  const { w, h } = a, gw = Math.floor((w - 2) / 2), gh = Math.floor((h - 2) / 2), m = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x = gx * 2 + 1, y = gy * 2 + 1, i = y * w + x; if (!region[i]) continue;
    let lo = 255, hi = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const v = b.data[i + j * w + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
    const v = a.data[i]; if (v < lo - thresh || v > hi + thresh) m[gy * gw + gx] = 1;
  }
  const seen = new Uint8Array(gw * gh), stack: number[] = [];
  let best = 0;
  for (let p = 0; p < m.length; p++) {
    if (!m[p] || seen[p]) continue;
    let size = 0; stack.push(p); seen[p] = 1;
    while (stack.length) {
      const q = stack.pop()!, x = q % gw, y = (q / gw) | 0; size++;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const n = ny * gw + nx; if (m[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    if (size > best) best = size;
  }
  return best * 4;
}

/**
 * The board area with a band along the picture's edges taken out. When the phone's stabilisation shifts the picture,
 * lining the last picture up leaves a strip at the edge with nothing in it, and when zoomed in the board reaches the
 * edge: that strip lit up as a long solid "dart". The band is 4% of the width (about 25 px at 640), well clear of
 * the few pixels the picture drifts; it only ever cuts the number ring and surround, never the scoring area.
 */
export function innerRegion(region: Uint8Array, W: number, H: number): Uint8Array {
  const out = new Uint8Array(region.length), b = Math.max(8, Math.round(W * 0.04));
  for (let y = b; y < H - b; y++) for (let x = b; x < W - b; x++) out[y * W + x] = region[y * W + x];
  return out;
}

/** 2 x 3 affine [a, b, c, d, e, f]: (x, y) → (a x + b y + c, d x + e y + f). */
export type Affine = number[];
export const IDENTITY: Affine = [1, 0, 0, 0, 1, 0];

/**
 * Where each pixel of `a` is in `b` (an affine map, a → b): phone stabilisation shifts the picture a few pixels and
 * also turns and zooms it very slightly (a tenth of a degree, a few tenths of a percent), which is enough to light up
 * the edge of the board. The shift is measured in nine patches across the board and an affine fitted through them;
 * a patch that disagrees (a dart, a hand) is dropped and the fit redone.
 */
export function estimateAffine(a: Gray, b: Gray, region: Uint8Array, guess = { dx: 0, dy: 0 }, radius = 6): Affine {
  const g = estimateShift(a, b, region, guess, radius);
  const { w, h } = a;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) if (region[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const pw = (x1 - x0) / 3, ph = (y1 - y0) / 3, pts: { x: number; y: number; u: number; v: number }[] = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const rect = { x0: Math.round(x0 + i * pw), y0: Math.round(y0 + j * ph), x1: Math.round(x0 + (i + 1) * pw), y1: Math.round(y0 + (j + 1) * ph) };
    const s = estimateShift(a, b, region, g, 2, rect, 2), cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
    pts.push({ x: cx, y: cy, u: cx - s.dx, v: cy - s.dy });
  }
  const fit = (P: typeof pts): Affine | null => {
    // Least squares for u = a x + b y + c and v = d x + e y + f.
    const N = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], ru = [0, 0, 0], rv = [0, 0, 0];
    for (const p of P) { const r = [p.x, p.y, 1]; for (let i = 0; i < 3; i++) { ru[i] += r[i] * p.u; rv[i] += r[i] * p.v; for (let k = 0; k < 3; k++) N[i][k] += r[i] * r[k]; } }
    const su = solve3(N, ru), sv = solve3(N, rv); return su && sv ? [...su, ...sv] : null;
  };
  let A = fit(pts); if (!A) return [1, 0, -g.dx, 0, 1, -g.dy];
  const res = pts.map(p => Math.hypot(A![0] * p.x + A![1] * p.y + A![2] - p.u, A![3] * p.x + A![4] * p.y + A![5] - p.v));
  const worst = Math.max(...res);
  if (worst > 1.2) { const keep = pts.filter((_, i) => res[i] < worst); const B = keep.length >= 4 ? fit(keep) : null; if (B) A = B; }
  // Only small turns and zooms are expected; anything wilder means the patches were fooled, so fall back to the shift.
  if (Math.abs(A[0] - 1) > 0.03 || Math.abs(A[4] - 1) > 0.03 || Math.abs(A[1]) > 0.03 || Math.abs(A[3]) > 0.03) return [1, 0, -g.dx, 0, 1, -g.dy];
  return A;
}
function solve3(A: number[][], b: number[]): number[] | null {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) return null; [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[3] / r[i]);
}
/** `b` resampled so it lines up with `a`: out(x) = b(T x), bilinear, edges repeated. */
export function warpGray(b: Gray, T: Affine): Gray {
  const { w, h } = b, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = Math.min(w - 1.001, Math.max(0, T[0] * x + T[1] * y + T[2])), v = Math.min(h - 1.001, Math.max(0, T[3] * x + T[4] * y + T[5]));
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0, p = y0 * w + x0;
    out[y * w + x] = (b.data[p] * (1 - fx) + b.data[p + 1] * fx) * (1 - fy) + (b.data[p + w] * (1 - fx) + b.data[p + w + 1] * fx) * fy;
  }
  return { w, h, data: out };
}
/** The calibration for picture `a`, from `b`'s, given T (a → b): a point x of a is T x in b. */
export function affineCal(cal: Calibration, T: Affine): Calibration {
  const M = [T[0], T[1], T[2], T[3], T[4], T[5], 0, 0, 1];
  const mul = (A: number[], B: number[]) => { const r = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return r; };
  const det = T[0] * T[4] - T[1] * T[3];
  const Mi = [T[4] / det, -T[1] / det, (T[1] * T[5] - T[4] * T[2]) / det, -T[3] / det, T[0] / det, (T[3] * T[2] - T[0] * T[5]) / det, 0, 0, 1];
  const toImg = mul(Mi, cal.toImg), toBoard = mul(cal.toBoard, M);
  const ap = (H: number[], p: { x: number; y: number }) => { const z = H[6] * p.x + H[7] * p.y + H[8]; return { x: (H[0] * p.x + H[1] * p.y + H[2]) / z, y: (H[3] * p.x + H[4] * p.y + H[5]) / z }; };
  return { img: cal.img.map(p => ap(Mi, p)), toImg, toBoard };
}

/** `b` moved by (dx, dy): out(x) = b(x - d), bilinear, edges repeated. */
export function shiftGray(b: Gray, dx: number, dy: number): Gray {
  if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) return b;
  const { w, h } = b, out = new Uint8Array(w * h), ix = Math.floor(dx), iy = Math.floor(dy), fx = dx - ix, fy = dy - iy;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(w - 2, Math.max(0, x - ix - 1)), sy = Math.min(h - 2, Math.max(0, y - iy - 1));
    // b at (x - dx, y - dy) = between (x-ix-1) and (x-ix) with weight fx on the first.
    const p = sy * w + sx;
    const v00 = b.data[p], v10 = b.data[p + 1], v01 = b.data[p + w], v11 = b.data[p + w + 1];
    out[y * w + x] = (v00 * fx + v10 * (1 - fx)) * fy + (v01 * fx + v11 * (1 - fx)) * (1 - fy);
  }
  return { w, h, data: out };
}

/**
 * How much of the board changed between two pictures already lined up (fraction of board pixels). A pixel counts
 * only if it's more than `thresh` darker than the darkest, or brighter than the brightest, of the 3 x 3 pixels around
 * the same spot in the other picture, so a leftover fraction of a pixel's shift on a wire or a number doesn't count.
 */
export function changeFraction(a: Gray, b: Gray, region: Uint8Array, thresh = 28): number {
  const { w, h } = a;
  let n = 0, c = 0;
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = y * w + x; if (!region[i]) continue;
    let lo = 255, hi = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const v = b.data[i + j * w + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
    const v = a.data[i]; n++;
    if (v < lo - thresh || v > hi + thresh) c++;
  }
  return n ? c / n : 0;
}
import { boardRegion } from "./engines.ts";

/** The calibration for a picture that has drifted by (dx, dy) since calibrating. */
export function shiftCal(cal: Calibration, dx: number, dy: number): Calibration {
  if (!dx && !dy) return cal;
  const T = [1, 0, dx, 0, 1, dy, 0, 0, 1], Ti = [1, 0, -dx, 0, 1, -dy, 0, 0, 1];
  const mul = (A: number[], B: number[]) => { const r = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return r; };
  return { img: cal.img.map(p => ({ x: p.x + dx, y: p.y + dy })), toImg: mul(T, cal.toImg), toBoard: mul(cal.toBoard, Ti) };
}

export type WatchEvent =
  | { kind: "dart"; before: Gray; after: Gray; guesses: Guess[]; blobArea: number; prep: Prepared; cal: Calibration; beforeMap: Affine; beforeRaw: Gray }
  | { kind: "takeout" }
  | { kind: "big-change"; fraction: number };

export class Watcher {
  private prev: Gray | null = null;
  private ref: Gray | null = null;
  private baseline: Gray | null = null;
  /** How far the picture has drifted since calibrating (px), for the reference picture and the latest one. */
  private refOff = { dx: 0, dy: 0 };
  private baseOff = { dx: 0, dy: 0 };
  offset = { dx: 0, dy: 0 };
  /** The calibration as it applies to the reference picture and to the latest one (the board drifts). */
  private refCal!: Calibration;
  private baseCal!: Calibration;
  calNow!: Calibration;
  private still = 0;
  private motions: number[] = [];
  darts = 0;
  /** For the on-screen readout: the latest movement and change (fractions), and the "still" bar in use. */
  last = { motion: 0, change: 0, moving: 0, frames: 0, frozen: 0, blob: 0 };
  private cal: Calibration; private region: Uint8Array; private opts: { stillFrames: number; moving: number; minChange: number; big: number; minBlob: number };
  constructor(cal: Calibration, region: Uint8Array, opts = { stillFrames: 5, moving: 0.004, minChange: 0.0012, big: 0.2, minBlob: 120 }) {
    this.cal = cal; this.region = region; this.opts = opts; this.refCal = this.baseCal = this.calNow = cal;
  }
  /** Where change is measured: the board area, minus a band along the picture's edges (see innerRegion). */
  private inner: Uint8Array = new Uint8Array(0);

  /** Movement over the last few seconds (fractions): typical and high, for the report. */
  movementSpread() {
    const q = [...this.motions].sort((a, b) => a - b);
    return q.length ? { median: q[q.length >> 1], high: q[Math.floor(q.length * 0.9)] } : { median: 0, high: 0 };
  }

  /** The settled picture the next dart is compared with. */
  reference(): Gray | null { return this.ref; }

  /** Start a fresh turn from this picture (an empty board). */
  reset(f: Gray, off = this.offset, cal = this.calNow ?? this.cal) {
    this.ref = f; this.baseline = f; this.prev = f; this.still = 0; this.darts = 0;
    this.refOff = { ...off }; this.baseOff = { ...off }; this.offset = { ...off }; this.refCal = this.baseCal = this.calNow = cal;
  }

  /**
   * How much movement still counts as "still": the fixed bar, or 3x this camera's usual flicker and noise if that's
   * higher (taken from the quieter half of recent frames, so throws and hands don't raise it).
   */
  private noiseFloor(): number {
    if (this.motions.length < 8) return 0;
    const q = [...this.motions].sort((a, b) => a - b); return q[Math.floor(q.length * 0.3)];
  }

  push(f: Gray): WatchEvent | null {
    if (!this.ref) { this.reset(f); return null; }
    if (this.inner.length !== f.w * f.h) this.inner = innerRegion(this.region, f.w, f.h);
    const R = this.region, I = this.inner, trace = (globalThis as { __aslTrace?: boolean }).__aslTrace;
    // Line the last picture and the reference up with this one first (shift, and the slight turn and zoom).
    const sp = estimateShift(f, this.prev!, R), prevAligned = shiftGray(this.prev!, sp.dx, sp.dy), motion = changeFraction(f, prevAligned, I);
    const guess = { dx: this.offset.dx + sp.dx - this.refOff.dx, dy: this.offset.dy + sp.dy - this.refOff.dy };
    const Tr = estimateAffine(f, this.ref, R, guess, 2), refAligned = warpGray(this.ref, Tr);
    // Drift (for drawing the lines): where the reference's centre went.
    const c = { x: f.w / 2, y: f.h / 2 }, dRef = { dx: c.x - (Tr[0] * c.x + Tr[1] * c.y + Tr[2]), dy: c.y - (Tr[3] * c.x + Tr[4] * c.y + Tr[5]) };
    this.offset = { dx: this.refOff.dx + dRef.dx, dy: this.refOff.dy + dRef.dy };
    this.calNow = affineCal(this.refCal, Tr);
    this.prev = f;
    this.motions.push(motion); if (this.motions.length > 40) this.motions.shift();
    const floor = this.noiseFloor(), moving = Math.min(0.05, Math.max(this.opts.moving, floor * 3));
    const changeNow = changeFraction(f, refAligned, I);
    this.last = { motion, change: changeNow, moving, frames: this.last.frames + 1, frozen: motion === 0 && sp.dx === 0 && sp.dy === 0 ? this.last.frozen + 1 : 0, blob: this.last.blob };
    if (trace) console.log(`W m=${(motion * 100).toFixed(2)} c=${(changeNow * 100).toFixed(2)} bar=${(moving * 100).toFixed(2)} still=${this.still} darts=${this.darts} drift=${this.offset.dx.toFixed(1)},${this.offset.dy.toFixed(1)}`);
    if (motion > moving) { this.still = 0; return null; }
    // A dart arriving is a small but solid change from one picture to the next: that's movement too, however small
    // a share of the board it is (otherwise the half-arrived dart is scored, then the dart again a moment later).
    if (motion > this.opts.minChange && biggestChange(f, prevAligned, I) >= this.opts.minBlob) { this.still = 0; return null; }
    if (++this.still < this.opts.stillFrames) return null;
    // The smallest change that counts as a dart rises with the camera's noise too (not with the fixed bar).
    if (changeNow < Math.max(this.opts.minChange, floor * 1.5)) return null;
    // And it has to be one solid patch (a dart), not camera grain scattered across the board.
    const blob = biggestChange(f, refAligned, I);
    if (trace) console.log(`W candidate c=${(changeNow * 100).toFixed(2)} blob=${blob}`);
    this.last = { ...this.last, blob };
    if (blob < this.opts.minBlob) { this.still = 0; return null; }
    this.still = 0;
    const Tb = estimateAffine(f, this.baseline!, R, { dx: this.offset.dx - this.baseOff.dx, dy: this.offset.dy - this.baseOff.dy }, 2);
    const baseAligned = warpGray(this.baseline!, Tb);
    const vsStart = changeFraction(f, baseAligned, I);
    if (trace) console.log(`W settled c=${(changeNow * 100).toFixed(2)} vsStart=${(vsStart * 100).toFixed(2)}`);
    // Darts pulled: back to how the board looked at the start of the turn (nothing dart-sized left, or almost no change).
    if (this.darts > 0 && (vsStart < this.opts.minChange * 2 || biggestChange(f, baseAligned, I) < this.opts.minBlob)) { this.reset(f); return { kind: "takeout" }; }
    if (changeNow > this.opts.big) { this.ref = f; this.refOff = { ...this.offset }; this.refCal = this.calNow; return { kind: "big-change", fraction: changeNow }; }
    // A dart taken out rather than thrown: the board has gone back towards how the turn started.
    const refVsStart = changeFraction(refAligned, baseAligned, I);
    if (this.darts > 0 && vsStart < refVsStart * 0.6) { this.reset(f); return { kind: "takeout" }; }
    const beforeRaw = this.ref;
    this.ref = f; this.refOff = { ...this.offset }; this.refCal = this.calNow;
    // Score on lined-up pictures, with the calibration moved to where the board is now.
    const cal = this.calNow, region = boardRegion(cal, f.w, f.h);
    const { guesses, prep } = detectAll(refAligned, f, cal, region);
    if (!guesses.length) return null;
    this.darts++;
    return { kind: "dart", before: refAligned, after: f, guesses, blobArea: prep.blob?.area ?? 0, prep, cal, beforeMap: Tr, beforeRaw };
  }
}
