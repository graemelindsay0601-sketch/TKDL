/**
 * Autoscore lab benchmark: run TKDL's detectors (artifacts/tkdl/src/features/autoscore) on real labelled throws from
 * the dartscribe dataset (Ercan Akyurek, CC BY-SA 4.0). For every dart and every camera: before = the picture before
 * the dart, after = the picture after it, calibration = the 81 labelled board points (so only the detector is tested).
 * Writes results.json (accuracy per engine, per camera type) and a few annotated pictures of misses.
 *
 * Usage: node bench.ts <dataset dir> <out dir> [max groups]
 */
import { readdirSync, readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { ORDER, fitHomography, invert, apply, scoreAt, type Pt, type Calibration } from "../artifacts/tkdl/src/features/autoscore/geometry.ts";
import { boardRegion, detectAll, type Gray } from "../artifacts/tkdl/src/features/autoscore/engines.ts";
import { boardRadiusPx, squares, fromSquare, boardView, viewToBoard, VIEW, MODEL_SIDE, type Rgb } from "../artifacts/tkdl/src/features/autoscore/model-crop.ts";

const require = createRequire(process.env.BENCH_DEPS ? join(process.env.BENCH_DEPS, "x.js") : import.meta.url);
const sharp = require("sharp");
const ort = process.env.MODEL ? require("onnxruntime-node") : null;
const session = ort ? await ort.InferenceSession.create(process.env.MODEL) : null;
const where = ort && process.env.WHERE ? await ort.InferenceSession.create(process.env.WHERE) : null;
const ENGINE_IDS = ["diff-pca", "diff-shaft", "diff-pose", ...(session ? ["diff-model", "diff-model-1spot"] : []), ...(where ? ["where-only", "where+tip"] : [])];
async function rgb(path: string): Promise<Rgb> { const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { w: info.width, h: info.height, data: new Uint8Array(data), channels: 3 }; }
const YAML = require("yaml");

const [root, out, maxArg] = process.argv.slice(2);
const MAX = Number(maxArg || 1e9);
const W = 640;
mkdirSync(join(out, "misses"), { recursive: true });

async function gray(path: string): Promise<{ g: Gray; scale: number }> {
  const img = sharp(path); const meta = await img.metadata();
  const h = Math.round((W * meta.height) / meta.width);
  const data = await img.resize(W, h).greyscale().raw().toBuffer();
  return { g: { w: W, h, data: new Uint8Array(data) }, scale: W / meta.width };
}

const RING_R: Record<string, number> = {};
function radii(board: any) {
  RING_R.DoubleOuter = board.double_outer_diameter / 2; RING_R.DoubleInner = board.double_outer_diameter / 2 - board.double_bed_size;
  RING_R.TrebleOuter = board.treble_outer_diameter / 2; RING_R.TrebleInner = board.treble_outer_diameter / 2 - board.treble_bed_size;
}
/** Board mm (our convention: y down, 20 at the top) for a labelled crossing. */
function crossingMm(ring: string, radial: string): Pt | null {
  const m = /^Between(\d+)And(\d+)$/.exec(radial); if (!m) return null;
  const i = ORDER.indexOf(Number(m[1])); if (i < 0 || ORDER[(i + 1) % 20] !== Number(m[2])) return null;
  const a = ((i * 18 + 9) * Math.PI) / 180, r = RING_R[ring]; if (!r) return null;
  return { x: r * Math.sin(a), y: -r * Math.cos(a) };
}
function calFor(cam: any, scale: number): Calibration | null {
  const src: Pt[] = [], dst: Pt[] = [];
  const bp = cam.board_points; if (!bp) return null;
  if (bp.bull) { src.push({ x: bp.bull.x * scale, y: bp.bull.y * scale }); dst.push({ x: 0, y: 0 }); }
  for (const c of bp.crossings ?? []) { const mm = crossingMm(c.ring_wire, c.radial_wire); if (mm) { src.push({ x: c.position.x * scale, y: c.position.y * scale }); dst.push(mm); } }
  if (src.length < 8) return null;
  const toBoard = fitHomography(src, dst);
  return { img: [], toBoard, toImg: invert(toBoard) };
}

type Rec = { cam: string; kind: string; engine: string; right: boolean; numberRight: boolean; errMm: number | null; found: boolean };
const recs: Rec[] = [];
let groupsDone = 0, darts = 0;
const missesSaved: Record<string, number> = {};

// With a model: only sessions it never saw in training, so the comparison is fair.
const only = process.env.TEST_SESSIONS ? new Set<string>(JSON.parse(readFileSync(process.env.TEST_SESSIONS, "utf8"))) : null;
const sessions = readdirSync(root).filter(s => !s.startsWith(".") && (!only || only.has(s)));
outer: for (const s of sessions) {
  for (const g of readdirSync(join(root, s))) {
    const dir = join(root, s, g), yml = join(dir, "data.yaml");
    if (!existsSync(yml)) continue;
    const data = YAML.parse(readFileSync(yml, "utf8"));
    radii(data.board);
    const throws = (data.dart_throws ?? []).filter((t: any) => t.hit && t.throw_number >= 1);
    for (const cam of data.cameras ?? []) {
      const name: string = cam.name, kind = name.startsWith("iphone") ? "iphone" : "ring-cam";
      for (const t of throws) {
        const n = t.throw_number, bf = join(dir, `throw-${n - 1}-${name}.jpg`), af = join(dir, `throw-${n}-${name}.jpg`);
        if (!existsSync(bf) || !existsSync(af)) continue;
        const [b, a] = [await gray(bf), await gray(af)];
        const cal = calFor(cam, a.scale); if (!cal) continue;
        const region = boardRegion(cal, a.g.w, a.g.h);
        const { guesses, prep } = detectAll(b.g, a.g, cal, region);
        // The hybrid: the comparison says roughly where the new dart is; the model looks at a few spots there (each
        // detector's tip and both ends of the changed patch) and the spot it's surest about wins.
        if (session) {
          const sc = a.scale, Hs = cal.toBoard;
          const toBoardFull = [Hs[0] * sc, Hs[1] * sc, Hs[2], Hs[3] * sc, Hs[4] * sc, Hs[5], Hs[6] * sc, Hs[7] * sc, Hs[8]];
          const fullCal = { img: [], toBoard: toBoardFull, toImg: invert(toBoardFull) };
          const side = MODEL_SIDE * boardRadiusPx(fullCal as any);
          const cands: { x: number; y: number }[] = [];
          const add = (p: { x: number; y: number }) => { const q = { x: p.x / sc, y: p.y / sc }; if (!cands.some(c => Math.hypot(c.x - q.x, c.y - q.y) < side * 0.15)) cands.push(q); };
          for (const id of ["diff-pose", "diff-pca", "diff-shaft"]) { const g = guesses.find(x => x.engine === id); if (g) add(g.tip); }
          if (prep.blob) {
            let sx = 0, sy = 0; for (const i of prep.blob.pixels) { sx += i % a.g.w; sy += (i / a.g.w) | 0; }
            const cx = sx / prep.blob.area, cy = sy / prep.blob.area; let xx = 0, yy = 0, xy = 0;
            for (const i of prep.blob.pixels) { const dx = (i % a.g.w) - cx, dy = ((i / a.g.w) | 0) - cy; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
            const th = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(th), uy = Math.sin(th);
            let lo = Infinity, hi = -Infinity; for (const i of prep.blob.pixels) { const t = ((i % a.g.w) - cx) * ux + (((i / a.g.w) | 0) - cy) * uy; lo = Math.min(lo, t); hi = Math.max(hi, t); }
            add({ x: cx + lo * ux, y: cy + lo * uy }); add({ x: cx + hi * ux, y: cy + hi * uy }); add({ x: cx, y: cy });
          }
          if (cands.length) {
            const [B, A] = [await rgb(bf), await rgb(af)];
            const N = 6 * 128 * 128, inp = new Float32Array(cands.length * N);
            cands.forEach((c, k) => inp.set(squares(B, A, c, side), k * N));
            const out = await session.run({ squares: new ort.Tensor("float32", inp, [cands.length, 6, 128, 128]) });
            const t = out.tip.data as Float32Array, per = out.tip.dims[1];
            let best = 0; for (let k = 1; k < cands.length; k++) if (t[k * per + 2] > t[best * per + 2]) best = k;
            const tip = fromSquare(cands[best], side, [t[best * per], t[best * per + 1]]);
            const board = apply(fullCal.toBoard, tip);
            guesses.push({ engine: "diff-model", tip: { x: tip.x * sc, y: tip.y * sc }, board, hit: scoreAt(board), confidence: per > 2 ? t[best * per + 2] : 0 });
            // For comparison: the model at the camera-angle detector's spot only.
            const k0 = 0, tip0 = fromSquare(cands[k0], side, [t[k0 * per], t[k0 * per + 1]]), b0 = apply(fullCal.toBoard, tip0);
            guesses.push({ engine: "diff-model-1spot", tip: { x: tip0.x * sc, y: tip0.y * sc }, board: b0, hit: scoreAt(b0), confidence: 0 });
          }
        }
        // Two models: "where" finds the new dart on the straightened board; the tip model pinpoints it in the picture.
        if (where && session) {
          const [B, A] = [await rgb(bf), await rgb(af)];
          const sc = a.scale, Hs = cal.toBoard;
          const toBoardFull = [Hs[0] * sc, Hs[1] * sc, Hs[2], Hs[3] * sc, Hs[4] * sc, Hs[5], Hs[6] * sc, Hs[7] * sc, Hs[8]];
          const toImgFull = invert(toBoardFull);
          const V = VIEW * VIEW * 3, inp = new Float32Array(2 * V);
          inp.set(boardView(B, toImgFull), 0); inp.set(boardView(A, toImgFull), V);
          const w = (await where.run({ views: new ort.Tensor("float32", inp, [1, 6, VIEW, VIEW]) })).where.data as Float32Array;
          const bp = viewToBoard(w[0], w[1]);
          guesses.push({ engine: "where-only", tip: apply(cal.toImg, bp), board: bp, hit: scoreAt(bp), confidence: w[2] });
          const c = apply(toImgFull, bp), side = MODEL_SIDE * boardRadiusPx({ img: [], toBoard: toBoardFull, toImg: toImgFull } as any);
          const t = (await session.run({ squares: new ort.Tensor("float32", squares(B, A, c, side), [1, 6, 128, 128]) })).tip.data as Float32Array;
          const tip = fromSquare(c, side, [t[0], t[1]]), board = apply(toBoardFull, tip);
          guesses.push({ engine: "where+tip", tip: { x: tip.x * sc, y: tip.y * sc }, board, hit: scoreAt(board), confidence: t[2] ?? 0 });
        }
        const truth = { segment: Number(t.hit.segment), multiplier: Number(t.hit.multiplier) };
        const truthMm = t.hit.board_position ? { x: t.hit.board_position.x * 170, y: -t.hit.board_position.y * 170 } : null;
        darts++;
        for (const e of ENGINE_IDS) {
          const q = guesses.find(x => x.engine === e);
          const right = !!q && q.hit.segment === truth.segment && (truth.segment === 0 || q.hit.multiplier === truth.multiplier);
          recs.push({ cam: name, kind, engine: e, found: !!q, right, numberRight: !!q && q.hit.segment === truth.segment,
            errMm: q && truthMm ? Math.hypot(q.board.x - truthMm.x, q.board.y - truthMm.y) : null });
          // Keep a few pictures of misses to see what goes wrong.
          const key = `${kind}-${e}`;
          if (!right && (missesSaved[key] ?? 0) < 12 && truthMm) {
            missesSaved[key] = (missesSaved[key] ?? 0) + 1;
            const tp = apply(cal.toImg, truthMm), gp = q?.tip;
            const svg = `<svg width="${a.g.w}" height="${a.g.h}" xmlns="http://www.w3.org/2000/svg">
              <circle cx="${tp.x}" cy="${tp.y}" r="6" stroke="#00ff66" stroke-width="2" fill="none"/>
              ${gp ? `<circle cx="${gp.x}" cy="${gp.y}" r="6" stroke="#ff2e73" stroke-width="2" fill="none"/>` : ""}
              <text x="8" y="20" fill="#fff" font-size="16" font-family="sans-serif">${e}: guessed ${q?.hit.label ?? "nothing"}, really ${scoreAt(truthMm).label} (label ${truth.multiplier}x${truth.segment})</text></svg>`;
            await sharp(af).resize(a.g.w, a.g.h).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 70 }).toFile(join(out, "misses", `${key}-${missesSaved[key]}.jpg`));
          }
        }
      }
    }
    if (++groupsDone >= MAX) break outer;
    if (groupsDone % 25 === 0) console.log(`${groupsDone} visits, ${darts} camera-darts`);
  }
}

const summary: any = { groups: groupsDone, cameraDarts: darts, engines: {} };
for (const e of ENGINE_IDS) for (const kind of ["ring-cam", "iphone", "all"]) {
  const rs = recs.filter(r => r.engine === e && (kind === "all" || r.kind === kind)); if (!rs.length) continue;
  const errs = rs.map(r => r.errMm).filter((x): x is number => x !== null).sort((x, y) => x - y);
  (summary.engines[e] ??= {})[kind] = { darts: rs.length, right: +(rs.filter(r => r.right).length / rs.length).toFixed(3),
    numberRight: +(rs.filter(r => r.numberRight).length / rs.length).toFixed(3), found: +(rs.filter(r => r.found).length / rs.length).toFixed(3),
    medianMm: errs.length ? +errs[errs.length >> 1].toFixed(1) : null, p90Mm: errs.length ? +errs[Math.floor(errs.length * 0.9)].toFixed(1) : null };
}
writeFileSync(join(out, "results.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
