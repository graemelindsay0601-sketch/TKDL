// Aim recording: how a player's darts land against what they were aimed at. Pure; the darts come
// from Practice dart logs that carry an `aim` ("T20", "D16", "S5", "25", "DB").

const BOARD = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export type AimedDart = { aim: string; seg: number; mult: number };
export type AimTargetStats = {
  aim: string; n: number;
  /** Hit exactly what was aimed at. */
  hit: number;
  /** Right number, other ring (e.g. single 20 when aiming T20; 25 when aiming the bull). */
  bed: number;
  /** Either neighbouring number on the board, e.g. 1 and 5 around the 20. */
  neighbours: { seg: number; n: number }[];
  /** Anywhere else, misses included. */
  other: number;
};
export type AimSummary = { darts: number; targets: AimTargetStats[]; doubles: { n: number; hit: number } };

export function parseAim(t: string): { seg: number; mult: number } | null {
  const s = t.trim().toUpperCase();
  if (s === "DB") return { seg: 25, mult: 2 };
  if (s === "25") return { seg: 25, mult: 1 };
  const m = /^([SDT])(\d{1,2})$/.exec(s);
  if (!m || +m[2] < 1 || +m[2] > 20) return null;
  return { seg: +m[2], mult: m[1] === "T" ? 3 : m[1] === "D" ? 2 : 1 };
}

const around = (seg: number): [number, number] | null => {
  const i = BOARD.indexOf(seg);
  return i < 0 ? null : [BOARD[(i + 19) % 20], BOARD[(i + 1) % 20]];
};

export function aimSummary(darts: AimedDart[], top = 6): AimSummary {
  const by = new Map<string, AimTargetStats>();
  const doubles = { n: 0, hit: 0 };
  let total = 0;
  for (const d of darts) {
    const t = parseAim(d.aim);
    if (!t) continue;
    total++;
    const key = d.aim.toUpperCase();
    let s = by.get(key);
    if (!s) {
      const nb = around(t.seg);
      s = { aim: key, n: 0, hit: 0, bed: 0, neighbours: nb ? nb.map(seg => ({ seg, n: 0 })) : [], other: 0 };
      by.set(key, s);
    }
    s.n++;
    const exact = d.seg === t.seg && d.mult === t.mult;
    if (t.mult === 2) { doubles.n++; if (exact) doubles.hit++; }
    if (exact) s.hit++;
    else if (d.seg === t.seg) s.bed++;
    else { const nb = s.neighbours.find(x => x.seg === d.seg); if (nb) nb.n++; else s.other++; }
  }
  const targets = [...by.values()].sort((a, b) => b.n - a.n || a.aim.localeCompare(b.aim)).slice(0, top);
  return { darts: total, targets, doubles };
}
