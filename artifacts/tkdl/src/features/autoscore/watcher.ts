/**
 * Autoscore lab: watching the camera (24 Dec 2026). Frames come in a few times a second; the watcher waits for the
 * picture to settle (a dart has landed and stopped wobbling, or a hand has moved away), then decides what happened:
 *  - a new dart: a small change against the last settled picture → run every engine on (before, after);
 *  - darts pulled: the board looks like it did at the start of the turn again → next turn;
 *  - something big (the phone moved, the light changed, someone stood in front) → just take the new picture as settled.
 * Pure, so it can be tested on its own.
 */
import { detectAll, type Gray, type Guess, type Prepared } from "./engines.ts";

const LOG = Float32Array.from({ length: 256 }, (_, v) => Math.log(v + 12));
/**
 * How much of the board changed between two pictures, ignoring flicker and exposure changes. Those multiply the
 * brightness (bright parts change more than dark ones), so pictures are compared as brightness ratios (logs), and the
 * ratio's own smooth blur (about 31 px) is taken off, leaving sharp, local changes: a dart. Then the share of board
 * pixels still more than `thresh` out (0.2 ≈ a fifth brighter or darker).
 */
export function changeFraction(a: Gray, b: Gray, region: Uint8Array, thresh = 0.2): number {
  const { w, h } = a, d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = LOG[a.data[i]] - LOG[b.data[i]];
  // Box blur of the difference via a summed-area table.
  const S = new Float64Array((w + 1) * (h + 1)), r = 15;
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += d[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row; } }
  let n = 0, c = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = y * w + x; if (!region[i]) continue;
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    const m = (S[y1 * (w + 1) + x1] - S[y0 * (w + 1) + x1] - S[y1 * (w + 1) + x0] + S[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    n++; if (Math.abs(d[i] - m) > thresh) c++;
  }
  return n ? c / n : 0;
}
import type { Calibration } from "./geometry.ts";

export type WatchEvent =
  | { kind: "dart"; before: Gray; after: Gray; guesses: Guess[]; blobArea: number; prep: Prepared }
  | { kind: "takeout" }
  | { kind: "big-change"; fraction: number };

export class Watcher {
  private prev: Gray | null = null;
  private ref: Gray | null = null;
  private baseline: Gray | null = null;
  private still = 0;
  private motions: number[] = [];
  darts = 0;
  /** For the on-screen readout: the latest movement and change (fractions), and the "still" bar in use. */
  last = { motion: 0, change: 0, moving: 0, frames: 0, frozen: 0 };
  private cal: Calibration; private region: Uint8Array; private opts: { stillFrames: number; moving: number; minChange: number; big: number };
  constructor(cal: Calibration, region: Uint8Array, opts = { stillFrames: 3, moving: 0.004, minChange: 0.0012, big: 0.2 }) {
    this.cal = cal; this.region = region; this.opts = opts;
  }

  /** Movement over the last few seconds (fractions): typical and high, for the report. */
  movementSpread() {
    const q = [...this.motions].sort((a, b) => a - b);
    return q.length ? { median: q[q.length >> 1], high: q[Math.floor(q.length * 0.9)] } : { median: 0, high: 0 };
  }

  /** The settled picture the next dart is compared with. */
  reference(): Gray | null { return this.ref; }

  /** Start a fresh turn from this picture (an empty board). */
  reset(f: Gray) { this.ref = f; this.baseline = f; this.prev = f; this.still = 0; this.darts = 0; }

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
    const motion = this.prev ? changeFraction(this.prev, f, this.region) : 1;
    this.prev = f;
    this.motions.push(motion); if (this.motions.length > 40) this.motions.shift();
    const floor = this.noiseFloor(), moving = Math.min(0.05, Math.max(this.opts.moving, floor * 3));
    this.last = { motion, change: changeFraction(this.ref, f, this.region), moving, frames: this.last.frames + 1, frozen: motion === 0 ? this.last.frozen + 1 : 0 };
    if ((globalThis as { __aslTrace?: boolean }).__aslTrace) console.log(`W m=${(motion * 100).toFixed(2)} c=${(this.last.change * 100).toFixed(2)} bar=${(moving * 100).toFixed(2)} min=${(Math.max(this.opts.minChange, floor * 1.5) * 100).toFixed(2)} still=${this.still} darts=${this.darts}`);
    if (motion > moving) { this.still = 0; return null; }
    if (++this.still < this.opts.stillFrames) return null;
    const change = this.last.change;
    // The smallest change that counts as a dart rises with the camera's noise too (not with the fixed bar).
    if (change < Math.max(this.opts.minChange, floor * 1.5)) return null;
    this.still = 0;
    if ((globalThis as { __aslTrace?: boolean }).__aslTrace) console.log(`W settled c=${(change * 100).toFixed(2)} vsStart=${(changeFraction(this.baseline!, f, this.region) * 100).toFixed(2)} refVsStart=${(changeFraction(this.baseline!, this.ref, this.region) * 100).toFixed(2)}`);
    // Darts pulled: back to how the board looked at the start of the turn.
    if (this.darts > 0 && changeFraction(this.baseline!, f, this.region) < this.opts.minChange * 2) {
      this.reset(f);
      return { kind: "takeout" };
    }
    if (change > this.opts.big) { this.ref = f; return { kind: "big-change", fraction: change }; }
    const before = this.ref;
    // A dart taken out rather than thrown: the board has gone back towards how the turn started.
    if (this.darts > 0 && changeFraction(this.baseline!, f, this.region) < changeFraction(this.baseline!, before, this.region) * 0.6) {
      this.reset(f);
      return { kind: "takeout" };
    }
    this.ref = f;
    const { guesses, prep } = detectAll(before, f, this.cal, this.region);
    if (!guesses.length) return null;
    this.darts++;
    return { kind: "dart", before, after: f, guesses, blobArea: prep.blob?.area ?? 0, prep };
  }
}
