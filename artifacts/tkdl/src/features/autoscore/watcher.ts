/**
 * Autoscore lab: watching the camera (24 Dec 2026). Frames come in a few times a second; the watcher waits for the
 * picture to settle (a dart has landed and stopped wobbling, or a hand has moved away), then decides what happened:
 *  - a new dart: a small change against the last settled picture → run every engine on (before, after);
 *  - darts pulled: the board looks like it did at the start of the turn again → next turn;
 *  - something big (the phone moved, the light changed, someone stood in front) → just take the new picture as settled.
 * Pure, so it can be tested on its own.
 */
import { changeFraction, detectAll, type Gray, type Guess, type Prepared } from "./engines.ts";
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
  darts = 0;
  private cal: Calibration; private region: Uint8Array; private opts: { stillFrames: number; moving: number; minChange: number; big: number };
  constructor(cal: Calibration, region: Uint8Array, opts = { stillFrames: 3, moving: 0.004, minChange: 0.0012, big: 0.2 }) {
    this.cal = cal; this.region = region; this.opts = opts;
  }

  /** Start a fresh turn from this picture (an empty board). */
  reset(f: Gray) { this.ref = f; this.baseline = f; this.prev = f; this.still = 0; this.darts = 0; }

  push(f: Gray): WatchEvent | null {
    if (!this.ref) { this.reset(f); return null; }
    const motion = this.prev ? changeFraction(this.prev, f, this.region) : 1;
    this.prev = f;
    if (motion > this.opts.moving) { this.still = 0; return null; }
    if (++this.still < this.opts.stillFrames) return null;
    const change = changeFraction(this.ref, f, this.region);
    if (change < this.opts.minChange) return null;
    this.still = 0;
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
