// Where a replayed dart lands on the board. A replay only knows the bed (segment + multiplier), so
// the exact spot inside that bed is picked from a seeded random number: believable, and the same
// every time the same match is replayed. Board sizes are the regulation ones, in metres.

export const BOARD = {
  bull: 0.00635, outerBull: 0.0159, trebleIn: 0.099, trebleOut: 0.107, doubleIn: 0.162, doubleOut: 0.170, surround: 0.225,
} as const;

/** Segments clockwise from the top. */
export const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

export type ReplayDart = { seg: number; mult: number; val: number };

/** Small, fast, seeded PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable seed for one dart of one replay. */
export function dartSeed(matchId: number, leg: number, visit: number, dart: number) {
  return (Math.imul(matchId + 1, 2654435761) ^ Math.imul(leg + 1, 40503) ^ Math.imul(visit + 1, 9176) ^ (dart + 1) * 131) >>> 0;
}

/** Angle (radians, 0 = straight up, clockwise positive) at the centre of a segment. */
export function segmentAngle(seg: number) {
  const i = SEGMENTS.indexOf(seg as (typeof SEGMENTS)[number]);
  return i < 0 ? 0 : (i * Math.PI) / 10;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Board-plane position of a dart, x to the right and y up from the bull, in metres.
 * `missed` is true for a dart that scored nothing (it lands in the black surround).
 */
export function landing(d: ReplayDart, seed: number): { x: number; y: number; r: number; angle: number; missed: boolean } {
  const rand = rng(seed);
  const wedge = Math.PI / 10, keep = 0.82; // stay clear of the wires
  let angle: number, r: number, missed = false;
  if (d.val === 0 || d.seg === 0) {
    // A miss: just outside the scoring area, near where it was aimed if we know.
    missed = true;
    angle = d.seg > 0 && d.seg <= 20 ? segmentAngle(d.seg) + (rand() - 0.5) * wedge * keep : rand() * Math.PI * 2;
    r = lerp(BOARD.doubleOut + 0.006, BOARD.surround - 0.012, rand());
  } else if (d.seg === 25) {
    angle = rand() * Math.PI * 2;
    r = d.mult === 2 ? lerp(0, BOARD.bull * 0.8, Math.sqrt(rand())) : lerp(BOARD.bull + 0.0015, BOARD.outerBull - 0.0015, rand());
  } else {
    angle = segmentAngle(d.seg) + (rand() - 0.5) * wedge * keep;
    const pad = 0.0012;
    if (d.mult === 3) r = lerp(BOARD.trebleIn + pad, BOARD.trebleOut - pad, rand());
    else if (d.mult === 2) r = lerp(BOARD.doubleIn + pad, BOARD.doubleOut - pad, rand());
    else r = rand() < 0.55
      ? lerp(BOARD.trebleOut + 0.004, BOARD.doubleIn - 0.004, rand()) // outer single (bigger, where most land)
      : lerp(BOARD.outerBull + 0.004, BOARD.trebleIn - 0.004, rand()); // inner single
  }
  return { x: Math.sin(angle) * r, y: Math.cos(angle) * r, r, angle, missed };
}

/** Pure inverse, for tests: which bed a board-plane point falls in. */
export function bedAt(x: number, y: number): { seg: number; mult: number } | null {
  const r = Math.hypot(x, y);
  if (r > BOARD.doubleOut) return null;
  if (r <= BOARD.bull) return { seg: 25, mult: 2 };
  if (r <= BOARD.outerBull) return { seg: 25, mult: 1 };
  let a = Math.atan2(x, y); if (a < 0) a += Math.PI * 2;
  const seg = SEGMENTS[Math.round(a / (Math.PI / 10)) % 20];
  const mult = r >= BOARD.doubleIn ? 2 : r >= BOARD.trebleIn && r <= BOARD.trebleOut ? 3 : 1;
  return { seg, mult };
}
