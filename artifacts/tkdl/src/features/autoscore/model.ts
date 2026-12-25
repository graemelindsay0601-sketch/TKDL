/**
 * Autoscore lab: the trained tip model in the browser (24 Dec 2026). Trained on the dartscribe dataset (Ercan Akyurek,
 * CC BY-SA 4.0) by autoscore-lab/train.py; served from TKDL itself (/autoscore/tip.onnx), with the ONNX runtime's
 * WebAssembly file also served by TKDL, so nothing is fetched from anywhere else. Loaded only on the lab page.
 */
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import mjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import { apply, scoreAt, invert, type Calibration, type Pt } from "./geometry";
import { boardRadiusPx, candidateSpots, squares, fromSquare, boardView, viewToBoard, VIEW, MODEL_SIDE, MODEL_IN, type Rgb } from "./model-crop";
import type { Guess, Prepared } from "./engines";

type Ort = typeof import("onnxruntime-web/wasm");
type Sess = import("onnxruntime-web/wasm").InferenceSession;
let loading: Promise<{ ort: Ort; s: Sess; where: Sess | null } | null> | null = null;

export function loadTipModel() {
  return loading ??= (async () => {
    const head = await fetch("/autoscore/tip.onnx", { method: "HEAD" }).catch(() => null);
    if (!head?.ok || (head.headers.get("content-type") ?? "").includes("html")) return null;
    const ort = await import("onnxruntime-web/wasm");
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
    ort.env.wasm.numThreads = 1;
    const s = await ort.InferenceSession.create("/autoscore/tip.onnx", { executionProviders: ["wasm"] });
    const w = await fetch("/autoscore/where.onnx", { method: "HEAD" }).catch(() => null);
    const hasWhere = !!w?.ok && !(w.headers.get("content-type") ?? "").includes("html");
    const where = hasWhere ? await ort.InferenceSession.create("/autoscore/where.onnx", { executionProviders: ["wasm"] }) : null;
    return { ort, s, where };
  })().catch(() => null);
}

/**
 * The hybrid detector: look at a few spots where the comparison found the new dart, and keep the tip the model is
 * surest about. `scale` is hi-res pixels per lab pixel (the comparison works at 640 wide; the model gets the full picture).
 */
export async function modelGuess(before: Rgb, after: Rgb, guesses: Guess[], prep: Prepared, cal: Calibration, labW: number, scale: number): Promise<Guess | null> {
  const m = await loadTipModel(); if (!m) return null;
  const H = cal.toBoard, s = 1 / scale;
  const toBoardHi = [H[0] * s, H[1] * s, H[2], H[3] * s, H[4] * s, H[5], H[6] * s, H[7] * s, H[8]];
  const hiCal = { img: [], toBoard: toBoardHi, toImg: invert(toBoardHi) } as Calibration;
  const side = MODEL_SIDE * boardRadiusPx(hiCal);
  const spots = candidateSpots(guesses, prep.blob, labW, (side * 0.15) / scale).map(p => ({ x: p.x * scale, y: p.y * scale }));
  if (!spots.length) return null;
  const N = 6 * MODEL_IN * MODEL_IN, inp = new Float32Array(spots.length * N);
  spots.forEach((c, k) => inp.set(squares(before, after, c, side), k * N));
  const out = await m.s.run({ squares: new m.ort.Tensor("float32", inp, [spots.length, 6, MODEL_IN, MODEL_IN]) });
  const t = out.tip.data as Float32Array, per = out.tip.dims[1] as number;
  let best = 0; for (let k = 1; k < spots.length; k++) if (per > 2 && t[k * per + 2] > t[best * per + 2]) best = k;
  const tipHi: Pt = fromSquare(spots[best], side, [t[best * per], t[best * per + 1]]);
  const board = apply(toBoardHi, tipHi);
  return { engine: "diff-model", tip: { x: tipHi.x / scale, y: tipHi.y / scale }, board, hit: scoreAt(board), confidence: per > 2 ? t[best * per + 2] : 0.5 };
}

/**
 * The two-model detector: the "where" model finds the new dart on the straightened, face-on board (both pictures),
 * then the tip model pinpoints it in the real picture. Needs no picture comparison at all.
 */
export async function whereTipGuess(before: Rgb, after: Rgb, cal: Calibration, scale: number): Promise<Guess | null> {
  const m = await loadTipModel(); if (!m?.where) return null;
  const H = cal.toBoard, s = 1 / scale;
  const toBoardHi = [H[0] * s, H[1] * s, H[2], H[3] * s, H[4] * s, H[5], H[6] * s, H[7] * s, H[8]], toImgHi = invert(toBoardHi);
  const V = 3 * VIEW * VIEW, inp = new Float32Array(2 * V);
  inp.set(boardView(before, toImgHi), 0); inp.set(boardView(after, toImgHi), V);
  const w = (await m.where.run({ views: new m.ort.Tensor("float32", inp, [1, 6, VIEW, VIEW]) })).where.data as Float32Array;
  const c = apply(toImgHi, viewToBoard(w[0], w[1]));
  const side = MODEL_SIDE * boardRadiusPx({ img: [], toBoard: toBoardHi, toImg: toImgHi } as Calibration);
  const t = (await m.s.run({ squares: new m.ort.Tensor("float32", squares(before, after, c, side), [1, 6, MODEL_IN, MODEL_IN]) })).tip.data as Float32Array;
  const tipHi = fromSquare(c, side, [t[0], t[1]]), board = apply(toBoardHi, tipHi);
  return { engine: "where+tip", tip: { x: tipHi.x / scale, y: tipHi.y / scale }, board, hit: scoreAt(board), confidence: t[2] ?? 0.5 };
}
