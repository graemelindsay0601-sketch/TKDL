/**
 * Autoscore lab: find the board by itself, so nobody has to tap it (24 Dec 2026).
 *
 * Two small models trained on the dartscribe dataset (Ercan Akyurek, CC BY-SA 4.0) by autoscore-lab/train_board.py,
 * served by TKDL itself:
 *   board.onnx   the whole picture (letterboxed to 256 x 256) → rough spots for the bull and the outside of the double
 *                ring in the middle of the 20, 6, 3 and 11 (the four points people used to tap);
 *   orient.onnx  (optional, not trained well enough yet) the board straightened through those spots → which way the
 *                20 points, for phones turned on their side;
 *   refine.onnx  a 64 x 64 close-up around each spot → the exact spot.
 * A board-shaped fit through all five gives the calibration. If the bull doesn't agree with the four ring points the
 * board wasn't found cleanly, and the lab falls back to tapping.
 */
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import mjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import { apply, fitHomography, invert, CAL_BOARD, type Calibration, type Pt } from "./geometry";

const S = 256, C = 64, SIDE = 512, O = 192, O_R = 170 * 1.3;
const FILES = ["/autoscore/board.onnx", "/autoscore/refine.onnx"], ORIENT = "/autoscore/orient.onnx";
/** Board mm (y down) of the five points, in the models' order: bull, 20, 6, 3, 11. */
export const FIND_BOARD: Pt[] = [{ x: 0, y: 0 }, ...CAL_BOARD];

type Ort = typeof import("onnxruntime-web/wasm");
type Sess = import("onnxruntime-web/wasm").InferenceSession;
let loading: Promise<{ ort: Ort; board: Sess; orient: Sess | null; refine: Sess } | null> | null = null;

/** Is the model file really there? (A missing file can come back as the app's own page, so check it isn't HTML.) */
const there = (u: string) => fetch(u, { method: "HEAD" }).then(r => r.ok && !(r.headers.get("content-type") ?? "").includes("html")).catch(() => false);

export function loadBoardFinder() {
  return loading ??= (async () => {
    const ok = await Promise.all(FILES.map(there));
    if (!ok.every(Boolean)) return null;
    const ort = await import("onnxruntime-web/wasm");
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
    ort.env.wasm.numThreads = 1;
    const [board, refine] = await Promise.all(FILES.map(u => ort.InferenceSession.create(u, { executionProviders: ["wasm"] })));
    const hasOrient = await there(ORIENT);
    const orient = hasOrient ? await ort.InferenceSession.create(ORIENT, { executionProviders: ["wasm"] }) : null;
    return { ort, board, orient, refine };
  })().catch(e => { console.warn("board finder:", e); loading = null; return null; });
}

/** The camera picture at the size the models were trained on (longest side 512), as RGBA. */
export function grabForFinder(video: HTMLVideoElement): ImageData | null {
  if (!video.videoWidth) return null;
  const k = Math.min(1, SIDE / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!; ctx.drawImage(video, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Sample an RGBA picture through an inverse map (out px → picture px), bilinear, edges clamped; RGB planes 0..1. */
function sample(img: ImageData, n: number, toPic: (x: number, y: number) => Pt, fill: number | null): Float32Array {
  const out = new Float32Array(3 * n * n), { width: w, height: h, data: d } = img;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = toPic(x + 0.5, y + 0.5), px = p.x - 0.5, py = p.y - 0.5, o = y * n + x;
    if (fill !== null && (px < -0.5 || py < -0.5 || px > w - 0.5 || py > h - 0.5)) { out[o] = out[n * n + o] = out[2 * n * n + o] = fill; continue; }
    const x0 = Math.max(0, Math.min(w - 1, Math.floor(px))), y0 = Math.max(0, Math.min(h - 1, Math.floor(py)));
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0));
    for (let ch = 0; ch < 3; ch++) {
      const a = d[(y0 * w + x0) * 4 + ch], b = d[(y0 * w + x1) * 4 + ch], c = d[(y1 * w + x0) * 4 + ch], e = d[(y1 * w + x1) * 4 + ch];
      out[ch * n * n + o] = ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy) / 255;
    }
  }
  return out;
}

function mul(a: number[], b: number[]): number[] {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

export type Found = { points: Pt[]; cal: Calibration; bullOffMm: number; sure: boolean };

/**
 * Find the board in `img`; points come back in the lab's picture coordinates (`labW` wide). Null if the models aren't
 * there or nothing board-shaped came out.
 */
export async function findBoard(img: ImageData, labW: number): Promise<Found | null> {
  const m = await loadBoardFinder(); if (!m) return null;
  const { width: w, height: h } = img;
  const k = S / Math.max(w, h), ox = (S - w * k) / 2, oy = (S - h * k) / 2;
  const x = sample(img, S, (u, v) => ({ x: (u - ox) / k, y: (v - oy) / k }), 0);
  const out = await m.board.run({ image: new m.ort.Tensor("float32", x, [1, 3, S, S]) });
  const p = out.points.data as Float32Array;
  let rough: Pt[] = Array.from({ length: 5 }, (_, i) => ({ x: (p[i * 2] * S - ox) / k, y: (p[i * 2 + 1] * S - oy) / k }));
  // Which way up: look at the board straightened through those spots, and turn the board to match.
  if (m.orient) {
    let H0: number[];
    try { H0 = fitHomography(FIND_BOARD, rough); } catch { return null; }
    const vk = (2 * O_R) / O;
    const view = sample(img, O, (u, v) => apply(H0, { x: (u - 0.5) * vk - O_R, y: (v - 0.5) * vk - O_R }), 0);
    const d = (await m.orient.run({ view: new m.ort.Tensor("float32", view, [1, 3, O, O]) })).dir.data as Float32Array;
    const phi = Math.atan2(d[0], d[1]), c = Math.cos(phi), sn = Math.sin(phi);
    const H1 = mul(H0, [c, -sn, 0, sn, c, 0, 0, 0, 1]);
    rough = FIND_BOARD.map(b => apply(H1, b));
  }
  // Sharpen each spot from a close-up about 70 mm across.
  const size = 0.4 * (rough.slice(1).reduce((s, q) => s + Math.hypot(q.x - rough[0].x, q.y - rough[0].y), 0) / 4);
  if (!(size > 4)) return null;
  const N = 8 * C * C, crops = new Float32Array(5 * N), sc = size / C;
  rough.forEach((c, i) => {
    const rgb = sample(img, C, (u, v) => ({ x: c.x - size / 2 + u * sc, y: c.y - size / 2 + v * sc }), null);
    crops.set(rgb, i * N); crops.fill(1, i * N + (3 + i) * C * C, i * N + (4 + i) * C * C);
  });
  const r = (await m.refine.run({ crop: new m.ort.Tensor("float32", crops, [5, 8, C, C]) })).point.data as Float32Array;
  const fine = rough.map((c, i) => ({ x: c.x - size / 2 + r[i * 2] * size, y: c.y - size / 2 + r[i * 2 + 1] * size }));
  const toLab = labW / w, pts = fine.map(q => ({ x: q.x * toLab, y: q.y * toLab }));
  let toImg: number[];
  try { toImg = fitHomography(FIND_BOARD, pts); } catch { return null; }
  const toBoard = invert(toImg);
  if (!toBoard.every(Number.isFinite)) return null;
  // Does the bull agree with the four ring points? And is the board a sensible size in the picture?
  let ring: number[];
  try { ring = fitHomography(CAL_BOARD, pts.slice(1)); } catch { return null; }
  const bull = apply(invert(ring), pts[0]), bullOffMm = Math.hypot(bull.x, bull.y);
  const rPx = Math.hypot(pts[1].x - pts[3].x, pts[1].y - pts[3].y) / 2;
  const sure = bullOffMm < 12 && rPx > labW * 0.08;
  return { points: pts, cal: { img: pts.slice(1), toBoard, toImg }, bullOffMm, sure };
}
