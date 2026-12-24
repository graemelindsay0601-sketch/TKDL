/**
 * Autoscore lab: the trained tip model in the browser (24 Dec 2026). Trained on the dartscribe dataset (Ercan Akyurek,
 * CC BY-SA 4.0) by autoscore-lab/train.py; served from TKDL itself (/autoscore/tip.onnx), with the ONNX runtime's
 * WebAssembly file also served by TKDL, so nothing is fetched from anywhere else. Loaded only on the lab page.
 */
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import mjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import { apply, scoreAt, invert, type Calibration, type Pt } from "./geometry";
import { boardRadiusPx, candidateSpots, squares, fromSquare, MODEL_SIDE, MODEL_IN, type Rgb } from "./model-crop";
import type { Guess, Prepared } from "./engines";

type Ort = typeof import("onnxruntime-web/wasm");
let loading: Promise<{ ort: Ort; s: import("onnxruntime-web/wasm").InferenceSession } | null> | null = null;

export function loadTipModel() {
  return loading ??= (async () => {
    const head = await fetch("/autoscore/tip.onnx", { method: "HEAD" }).catch(() => null);
    if (!head?.ok) return null;
    const ort = await import("onnxruntime-web/wasm");
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
    ort.env.wasm.numThreads = 1;
    const s = await ort.InferenceSession.create("/autoscore/tip.onnx", { executionProviders: ["wasm"] });
    return { ort, s };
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
