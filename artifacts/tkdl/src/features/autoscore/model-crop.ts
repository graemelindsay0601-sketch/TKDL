/**
 * Autoscore lab: the close-up squares the tip model looks at (24 Dec 2026). Shared by the browser and the benchmark so
 * both cut exactly the same squares: centred on where the picture comparison thinks the tip is, sized to the board
 * (0.55 × its radius in the picture), before and after side by side as 6 channels, 128 × 128, values 0–1.
 */
import { apply, R, type Calibration, type Pt } from "./geometry.ts";

export const MODEL_IN = 128, MODEL_SIDE = 0.55;
export type Rgb = { w: number; h: number; data: Uint8Array | Uint8ClampedArray; channels: 3 | 4 };

/** The board's radius in pixels of this picture. */
export function boardRadiusPx(cal: Calibration): number {
  const c = apply(cal.toImg, { x: 0, y: 0 });
  let s = 0;
  for (let k = 0; k < 16; k++) { const p = apply(cal.toImg, { x: R.doubleOut * Math.sin(k * Math.PI / 8), y: -R.doubleOut * Math.cos(k * Math.PI / 8) }); s += Math.hypot(p.x - c.x, p.y - c.y); }
  return s / 16;
}

/** The 6 × 128 × 128 input (CHW) for a square of `side` px centred on `c`. */
export function squares(before: Rgb, after: Rgb, c: Pt, side: number): Float32Array {
  const N = MODEL_IN, out = new Float32Array(6 * N * N), step = side / N, x0 = c.x - side / 2, y0 = c.y - side / 2;
  for (const [k, img] of [[0, before], [1, after]] as const) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const sx = x0 + (x + 0.5) * step - 0.5, sy = y0 + (y + 0.5) * step - 0.5;
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
      for (let ch = 0; ch < 3; ch++) {
        const px = (xx: number, yy: number) => (xx < 0 || yy < 0 || xx >= img.w || yy >= img.h ? 0 : img.data[(yy * img.w + xx) * img.channels + ch]);
        const v = (px(ix, iy) * (1 - fx) + px(ix + 1, iy) * fx) * (1 - fy) + (px(ix, iy + 1) * (1 - fx) + px(ix + 1, iy + 1) * fx) * fy;
        out[(k * 3 + ch) * N * N + y * N + x] = v / 255;
      }
    }
  }
  return out;
}
/** The model's answer (0–1 inside the square) back to a picture point. */
export const fromSquare = (c: Pt, side: number, t: [number, number]): Pt => ({ x: c.x - side / 2 + t[0] * side, y: c.y - side / 2 + t[1] * side });

/** Where the model should look: each detector's tip and both ends and the middle of the changed patch (picture px). */
export function candidateSpots(guesses: { engine: string; tip: Pt }[], blob: { pixels: number[]; area: number } | null, w: number, minGap: number): Pt[] {
  const out: Pt[] = [];
  const add = (p: Pt) => { if (!out.some(c => Math.hypot(c.x - p.x, c.y - p.y) < minGap)) out.push(p); };
  for (const id of ["diff-pose", "diff-pca", "diff-shaft"]) { const g = guesses.find(x => x.engine === id); if (g) add(g.tip); }
  if (blob && blob.area) {
    let sx = 0, sy = 0; for (const i of blob.pixels) { sx += i % w; sy += (i / w) | 0; }
    const cx = sx / blob.area, cy = sy / blob.area; let xx = 0, yy = 0, xy = 0;
    for (const i of blob.pixels) { const dx = (i % w) - cx, dy = ((i / w) | 0) - cy; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    const th = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(th), uy = Math.sin(th);
    let lo = Infinity, hi = -Infinity; for (const i of blob.pixels) { const t = ((i % w) - cx) * ux + (((i / w) | 0) - cy) * uy; lo = Math.min(lo, t); hi = Math.max(hi, t); }
    add({ x: cx + lo * ux, y: cy + lo * uy }); add({ x: cx + hi * ux, y: cy + hi * uy }); add({ x: cx, y: cy });
  }
  return out;
}

/** The face-on board view for the "where" model: 256 × 256 covering 1.25× the double ring (as train_common.py). */
export const VIEW = 256, VIEW_R = 170 * 1.25;
export function boardView(img: Rgb, toImg: number[]): Float32Array {
  const out = new Float32Array(3 * VIEW * VIEW), k = (2 * VIEW_R) / VIEW, H = toImg;
  for (let y = 0; y < VIEW; y++) for (let x = 0; x < VIEW; x++) {
    const bx = k * x + k / 2 - VIEW_R, by = k * y + k / 2 - VIEW_R;
    const w = H[6] * bx + H[7] * by + H[8], sx = (H[0] * bx + H[1] * by + H[2]) / w, sy = (H[3] * bx + H[4] * by + H[5]) / w;
    const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
    for (let ch = 0; ch < 3; ch++) {
      const px = (xx: number, yy: number) => (xx < 0 || yy < 0 || xx >= img.w || yy >= img.h ? 0 : img.data[(yy * img.w + xx) * img.channels + ch]);
      out[ch * VIEW * VIEW + y * VIEW + x] = ((px(ix, iy) * (1 - fx) + px(ix + 1, iy) * fx) * (1 - fy) + (px(ix, iy + 1) * (1 - fx) + px(ix + 1, iy + 1) * fx) * fy) / 255;
    }
  }
  return out;
}
/** The "where" model's answer (0–1 of the view) as a board point in mm. */
export const viewToBoard = (u: number, v: number): Pt => ({ x: (u * 2 - 1) * VIEW_R, y: (v * 2 - 1) * VIEW_R });
