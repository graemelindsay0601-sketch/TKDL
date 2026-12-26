/**
 * Autoscore lab: find the board by itself, so nobody has to tap it (25 Dec 2026).
 *
 * board81.onnx, trained on the dartscribe dataset (Ercan Akyurek, CC BY-SA 4.0) by autoscore-lab/train_board81.py and
 * served by TKDL itself, looks at the picture (letterboxed to 256 x 256) and marks 81 points: the bull and every wire
 * where it crosses the four ring edges. The board is fitted through all of them, dropping any that disagree, so one
 * bad point hardly matters. Then it zooms in on the board and does it again for precision. If the points don't agree
 * well enough, the lab says so and you can tap the board instead.
 */
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import mjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import { apply, fitHomography, invert, R, CAL_BOARD, type Calibration, type Pt } from "./geometry";
import { drawCropped } from "./crop";

const S = 256, N = 81, SIDE = 512, FILE = "/autoscore/board81.onnx";
/** Board mm (y down) of the 81 points, in the model's order: bull, then each wire (after ORDER[i]) at 4 ring edges. */
export const POINTS_81: Pt[] = [{ x: 0, y: 0 }];
for (let i = 0; i < 20; i++) {
  const a = ((i * 18 + 9) * Math.PI) / 180;
  for (const r of [R.doubleOut, R.doubleIn, R.trebleOut, R.trebleIn]) POINTS_81.push({ x: r * Math.sin(a), y: -r * Math.cos(a) });
}

type Ort = typeof import("onnxruntime-web/wasm");
type Sess = import("onnxruntime-web/wasm").InferenceSession;
let loading: Promise<{ ort: Ort; s: Sess } | null> | null = null;

/** Is the model file really there? (A missing file can come back as the app's own page, so check it isn't HTML.) */
const there = (u: string) => fetch(u, { method: "HEAD" }).then(r => r.ok && !(r.headers.get("content-type") ?? "").includes("html")).catch(() => false);

export function loadBoardFinder() {
  return loading ??= (async () => {
    if (!(await there(FILE))) return null;
    const ort = await import("onnxruntime-web/wasm");
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
    ort.env.wasm.numThreads = 1;
    return { ort, s: await ort.InferenceSession.create(FILE, { executionProviders: ["wasm"] }) };
  })().catch(e => { console.warn("board finder:", e); loading = null; return null; });
}

/** The camera picture (the zoomed-in part, if zoomed) at the size the model was trained on (longest side 512), as RGBA. */
export function grabForFinder(video: HTMLVideoElement): ImageData | null {
  if (!video.videoWidth) return null;
  const k = Math.min(1, SIDE / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!; drawCropped(ctx, video, w, h);   // the zoomed-in part
  return ctx.getImageData(0, 0, w, h);
}

/** A similarity: square px = k * picture px + t. */
type Box = { k: number; tx: number; ty: number };
const letterbox = (w: number, h: number): Box => { const k = S / Math.max(w, h); return { k, tx: (S - w * k) / 2, ty: (S - h * k) / 2 }; };
function boardBox(pts: Pt[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const k = S / (Math.max(x1 - x0, y1 - y0) / 0.78);
  return { k, tx: S / 2 - k * (x0 + x1) / 2, ty: S / 2 - k * (y0 + y1) / 2 };
}

/** The square the model sees (RGB planes, 0..1), sampled bilinearly from the picture; outside is black. */
function square(img: ImageData, b: Box): Float32Array {
  const out = new Float32Array(3 * S * S), { width: w, height: h, data: d } = img, P = S * S;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = (x - b.tx) / b.k, py = (y - b.ty) / b.k, o = y * S + x;
    if (px < -0.5 || py < -0.5 || px > w - 0.5 || py > h - 0.5) continue;
    const x0 = Math.max(0, Math.min(w - 1, Math.floor(px))), y0 = Math.max(0, Math.min(h - 1, Math.floor(py)));
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0));
    for (let c = 0; c < 3; c++) {
      const a = d[(y0 * w + x0) * 4 + c], bb = d[(y0 * w + x1) * 4 + c], cc = d[(y1 * w + x0) * 4 + c], e = d[(y1 * w + x1) * 4 + c];
      out[c * P + o] = ((a * (1 - fx) + bb * fx) * (1 - fy) + (cc * (1 - fx) + e * fx) * fy) / 255;
    }
  }
  return out;
}

/** Fit board mm → picture px through the points, then drop the far-off ones and fit again. */
export function robustFit(pts: Pt[]): { H: number[]; kept: number; resid: number } | null {
  let keep = pts.map(() => true), H: number[] = [], res: number[] = [];
  for (let it = 0; it < 3; it++) {
    const src = POINTS_81.filter((_, i) => keep[i]), dst = pts.filter((_, i) => keep[i]);
    try { H = fitHomography(src, dst); } catch { return null; }
    res = POINTS_81.map((p, i) => { const q = apply(H, p); return Math.hypot(q.x - pts[i].x, q.y - pts[i].y); });
    const kr = res.filter((_, i) => keep[i]).sort((a, b) => a - b), med = kr[kr.length >> 1];
    const next = res.map(r => r < Math.max(2.5 * med, 1.5));
    if (next.filter(Boolean).length < 12) break;
    keep = next;
  }
  const sorted = [...res].sort((a, b) => a - b);
  return { H, kept: keep.filter(Boolean).length, resid: sorted[sorted.length >> 1] };
}

async function predict(m: { ort: Ort; s: Sess }, img: ImageData, b: Box): Promise<Pt[]> {
  const out = await m.s.run({ image: new m.ort.Tensor("float32", square(img, b), [1, 3, S, S]) });
  const p = out.points.data as Float32Array;
  return Array.from({ length: N }, (_, i) => ({ x: (p[i * 2] * S - b.tx) / b.k, y: (p[i * 2 + 1] * S - b.ty) / b.k }));
}

export type Found = { cal: Calibration; kept: number; residPx: number; sure: boolean };

/** Find the board in `img`; the calibration comes back in the lab's picture coordinates (`labW` wide). */
export async function findBoard(img: ImageData, labW: number): Promise<Found | null> {
  const m = await loadBoardFinder(); if (!m) return null;
  const { width: w, height: h } = img;
  const first = robustFit(await predict(m, img, letterbox(w, h)));
  if (!first) return null;
  const fit = robustFit(await predict(m, img, boardBox(POINTS_81.map(p => apply(first.H, p))))) ?? first;
  const s = labW / w, toImg = [fit.H[0] * s, fit.H[1] * s, fit.H[2] * s, fit.H[3] * s, fit.H[4] * s, fit.H[5] * s, fit.H[6], fit.H[7], fit.H[8]];
  const toBoard = invert(toImg);
  if (![...toImg, ...toBoard].every(Number.isFinite)) return null;
  const img4 = CAL_BOARD.map(p => apply(toImg, p));
  const rPx = Math.hypot(img4[0].x - img4[2].x, img4[0].y - img4[2].y) / 2;
  // Sure when most points agree closely (within ~1% of the board's size) and the board isn't tiny.
  const residPx = fit.resid * s, sure = fit.kept >= 45 && residPx < Math.max(2, rPx * 0.012) && rPx > labW * 0.08;
  return { cal: { img: img4, toBoard, toImg }, kept: fit.kept, residPx, sure };
}
