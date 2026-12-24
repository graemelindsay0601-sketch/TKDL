/**
 * Autoscore lab: dartboard geometry and the camera-to-board mapping (24 Dec 2026).
 *
 * Board coordinates are millimetres from the bull, x to the right, y DOWN (as on screen), with the 20 at the top.
 * Calibration maps four known board points (the outer edge of the double ring in the middle of the 20, 6, 3 and 11)
 * to where they appear in the camera picture; a homography then carries any pixel to the board and back.
 * Pure, so it can be tested on its own.
 */
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** Standard board radii in mm (WDF/BDO). */
export const R = { bull: 6.35, outer: 15.9, trebleIn: 99, trebleOut: 107, doubleIn: 162, doubleOut: 170 };

export type Pt = { x: number; y: number };
export type Hit = { segment: number; multiplier: 1 | 2 | 3; value: number; label: string; ring: "bull" | "outer" | "single-in" | "treble" | "single-out" | "double" | "miss";
  /** How close the point is to the nearest wire, in mm (small = could go either way). */
  wireMm: number };

/** The four calibration points in board mm: outer double edge at the middle of 20 (top), 6 (right), 3 (bottom), 11 (left). */
export const CAL_BOARD: Pt[] = [{ x: 0, y: -R.doubleOut }, { x: R.doubleOut, y: 0 }, { x: 0, y: R.doubleOut }, { x: -R.doubleOut, y: 0 }];
export const CAL_NAMES = ["20", "6", "3", "11"];

/** What a point on the board (mm) scores. */
export function scoreAt(p: Pt): Hit {
  const r = Math.hypot(p.x, p.y);
  // Angle clockwise from straight up, in degrees.
  let a = (Math.atan2(p.x, -p.y) * 180) / Math.PI;
  if (a < 0) a += 360;
  const idx = Math.floor(((a + 9) % 360) / 18);
  const seg = ORDER[idx];
  const toEdge = Math.abs(((a + 9) % 18) - 9); // degrees from the segment's centre line... distance to the side wire is 9 - this
  const sideMm = ((9 - toEdge) * Math.PI / 180) * r;
  const rings = [R.bull, R.outer, R.trebleIn, R.trebleOut, R.doubleIn, R.doubleOut];
  const ringMm = Math.min(...rings.map(x => Math.abs(r - x)));
  const wireMm = r < R.outer ? ringMm : Math.min(ringMm, sideMm);
  const mk = (segment: number, multiplier: 1 | 2 | 3, ring: Hit["ring"]): Hit => ({ segment, multiplier, ring, wireMm,
    value: segment === 25 ? (multiplier === 2 ? 50 : 25) : segment * multiplier,
    label: segment === 0 ? "Miss" : segment === 25 ? (multiplier === 2 ? "DB" : "25") : multiplier === 1 ? String(segment) : `${multiplier === 2 ? "D" : "T"}${segment}` });
  if (r <= R.bull) return mk(25, 2, "bull");
  if (r <= R.outer) return mk(25, 1, "outer");
  if (r > R.doubleOut) return { ...mk(0, 1, "miss"), value: 0 };
  if (r >= R.doubleIn) return mk(seg, 2, "double");
  if (r >= R.trebleIn && r <= R.trebleOut) return mk(seg, 3, "treble");
  return mk(seg, 1, r < R.trebleIn ? "single-in" : "single-out");
}

/** A dart as a board point and back: the label of the dart the player confirmed, for comparing guesses. */
export const sameDart = (a: { segment: number; multiplier: number }, b: { segment: number; multiplier: number }) =>
  a.segment === b.segment && (a.segment === 0 || a.multiplier === b.multiplier);

// ── Homography ───────────────────────────────────────────────────────────────
export type H = number[]; // 3x3 row-major

/** The homography taking src[i] to dst[i] (4 points), by solving the 8x8 system. */
export function homography(src: Pt[], dst: Pt[]): H {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [...h, 1];
}
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error("Calibration points are in a line");
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}
/** Least-squares homography from many point pairs (src → dst), for calibrating from lots of board points at once. */
export function fitHomography(src: Pt[], dst: Pt[]): H {
  const N = Array.from({ length: 8 }, () => new Array(8).fill(0)), v = new Array(8).fill(0);
  for (let i = 0; i < src.length; i++) {
    const { x, y } = src[i], { x: u, y: w } = dst[i];
    for (const [row, rhs] of [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -w * x, -w * y], w]] as [number[], number][]) {
      for (let a = 0; a < 8; a++) { v[a] += row[a] * rhs; for (let b = 0; b < 8; b++) N[a][b] += row[a] * row[b]; }
    }
  }
  return [...solve(N, v), 1];
}
export function apply(h: H, p: Pt): Pt {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}
export function invert(h: H): H {
  const [a, b, c, d, e, f, g, i, j] = h;
  const A = e * j - f * i, B = -(d * j - f * g), C = d * i - e * g;
  const det = a * A + b * B + c * C;
  const inv = [A, -(b * j - c * i), b * f - c * e, B, a * j - c * g, -(a * f - c * d), C, -(a * i - b * g), a * e - b * d];
  return inv.map(x => x / det);
}

/** Calibration from the four tapped pixels (in CAL_NAMES order). */
export type Calibration = { img: Pt[]; toBoard: H; toImg: H };
export function calibrate(img: Pt[]): Calibration {
  const toBoard = homography(img, CAL_BOARD);
  return { img, toBoard, toImg: invert(toBoard) };
}

/**
 * How the phone is placed, from the board's outline in the picture: how round it looks (1 = straight on) and how much
 * of the picture it fills. Side-on at 30–50° is best: the dart's barrel shows, and the board is still a clear oval.
 */
export function placement(cal: Calibration, w: number, h: number) {
  const pts = Array.from({ length: 72 }, (_, k) => apply(cal.toImg, { x: R.doubleOut * Math.cos(k * Math.PI / 36), y: R.doubleOut * Math.sin(k * Math.PI / 36) }));
  // Principal axes of the outline.
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length, my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; sxy += (p.x - mx) * (p.y - my); }
  const tr = sxx + syy, det = sxx * syy - sxy * sxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const roundness = Math.sqrt(Math.max(0, tr / 2 - disc) / (tr / 2 + disc));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const fill = ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / (w * h);
  const inside = pts.every(p => p.x >= 0 && p.y >= 0 && p.x < w && p.y < h);
  const angle = Math.round((Math.acos(Math.min(1, roundness)) * 180) / Math.PI);
  const advice = !inside ? "Move back: the whole double ring has to be in the picture"
    : angle < 22 ? "Move the phone further round to the side (aim for 30–45°)"
    : angle > 60 ? "Too far round: come back towards the front a little"
    : fill < 0.12 ? "Move closer, or the darts will be too small"
    : "Good position";
  return { roundness, angle, fill, inside, ok: advice === "Good position", advice };
}

/**
 * The camera's position from the calibration (a pinhole camera with its centre in the middle of the picture). From it,
 * which way a dart sticking straight out of the board points in the picture: the tip is the end nearest the board, the
 * flight the end furthest along this direction. Null if the calibration doesn't give a sensible camera.
 */
export function cameraPose(cal: Calibration, w: number, h: number): { f: number; R: number[][]; t: number[] } | null {
  const cx = w / 2, cy = h / 2, H = cal.toImg;
  // Move the principal point to the origin.
  const h1 = [H[0] - cx * H[6], H[3] - cy * H[6], H[6]], h2 = [H[1] - cx * H[7], H[4] - cy * H[7], H[7]], h3 = [H[2] - cx * H[8], H[5] - cy * H[8], H[8]];
  const fa = -(h1[0] * h2[0] + h1[1] * h2[1]) / (h1[2] * h2[2]);
  const fb = (h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2) / (h2[2] ** 2 - h1[2] ** 2);
  const cands = [fa, fb].filter(x => Number.isFinite(x) && x > 0);
  const f = cands.length ? Math.sqrt(cands.reduce((s, x) => s + x, 0) / cands.length) : w; // straight-on: any focal length will do
  const k = (v: number[]) => [v[0] / f, v[1] / f, v[2]];
  let r1 = k(h1), r2 = k(h2), t = k(h3);
  const lam = (Math.hypot(...r1) + Math.hypot(...r2)) / 2;
  r1 = r1.map(x => x / lam); r2 = r2.map(x => x / lam); t = t.map(x => x / lam);
  if (t[2] < 0) { r1 = r1.map(x => -x); r2 = r2.map(x => -x); t = t.map(x => -x); }
  const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  const R = [[r1[0], r2[0], r3[0]], [r1[1], r2[1], r3[1]], [r1[2], r2[2], r3[2]]];
  if (![f, ...t, ...r3].every(Number.isFinite)) return null;
  return { f, R, t };
}
/** Unit direction in the picture, at board point p, that a dart sticking out towards the camera points along. */
export function outDirection(cal: Calibration, w: number, h: number, p: Pt): Pt | null {
  const pose = cameraPose(cal, w, h); if (!pose) return null;
  const { f, R, t } = pose;
  const proj = (X: number[]) => { const c = R.map((row, i) => row[0] * X[0] + row[1] * X[1] + row[2] * X[2] + t[i]); return { x: (f * c[0]) / c[2] + w / 2, y: (f * c[1]) / c[2] + h / 2 }; };
  // The camera is on the side the normal points to when it faces the camera.
  const C = [0, 1, 2].map(i => -(R[0][i] * t[0] + R[1][i] * t[1] + R[2][i] * t[2]));
  const sgn = C[2] >= 0 ? 1 : -1;
  const a = proj([p.x, p.y, 0]), b = proj([p.x, p.y, sgn * 40]);
  const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy);
  return n > 1e-6 ? { x: dx / n, y: dy / n } : null;
}
