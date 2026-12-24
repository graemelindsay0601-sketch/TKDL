/** Autoscore lab: how each engine did against the darts players confirmed. Pure, so it can be tested on its own. */
export type G = { engine: string; segment: number; multiplier: number; label: string; confidence: number };
const same = (a: { segment: number; multiplier: number }, b: { segment: number; multiplier: number }) => a.segment === b.segment && (a.segment === 0 || a.multiplier === b.multiplier);

export function engineTable(rows: { confirmed: { segment: number; multiplier: number }; guesses: G[]; angle: number | null }[]) {
  const t = new Map<string, { engine: string; darts: number; right: number; numberRight: number; missed: number; byAngle: Record<string, { darts: number; right: number }> }>();
  const engines = new Set(rows.flatMap(r => r.guesses.map(g => g.engine)));
  for (const r of rows) for (const e of engines) {
    const x = t.get(e) ?? { engine: e, darts: 0, right: 0, numberRight: 0, missed: 0, byAngle: {} };
    const g = r.guesses.find(q => q.engine === e);
    x.darts++;
    const bucket = r.angle === null ? "unknown" : r.angle < 25 ? "under 25°" : r.angle <= 50 ? "25–50°" : "over 50°";
    const ba = x.byAngle[bucket] ??= { darts: 0, right: 0 }; ba.darts++;
    if (!g) x.missed++;
    else { if (same(g, r.confirmed)) { x.right++; ba.right++; } if (g.segment === r.confirmed.segment) x.numberRight++; }
    t.set(e, x);
  }
  return [...t.values()].sort((a, b) => b.right / Math.max(1, b.darts) - a.right / Math.max(1, a.darts));
}

