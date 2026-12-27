/**
 * Whole-tournament stats (Graeme, 21 Dec 2026), shown as "so far" while it's on and in full at the end. Built from the legs
 * saved with each night (from 21 Dec 2026); nights played before that, or entered by hand, have no
 * darts and are left out, and the page says how many nights the figures are based on.
 * Pure: the caller passes the played nights; nothing here touches the database.
 */
export type SavedLeg = { set?: number; leg: number; w: 0 | 1; s?: 0 | 1; f?: string; v: [0 | 1, number, number, number][] };
export type PlayedNight = { sideA: string; sideB: string; winner: string | null; stats: { legs?: SavedLeg[]; summary?: { rows?: { label: string; a: string; b: string }[] } } | null };

export type PlayerLine = {
  entryId: string; nights: number; nightsWithDarts: number; legsWon: number; legsLost: number;
  darts: number; scored: number; average: number; tons: number; ton40s: number; s180: number;
  checkoutHits: number; checkoutAttempts: number; highestCheckout: number; bestLeg: number | null; bestNightAverage: number;
  /** Best 3-dart average in a single set (set play only), and the number of sets played. */
  bestSetAverage: number; sets: number;
  /** Best 3-dart average in a single won leg (lost legs are left out: two big visits before the other player checks out isn't a leg). */
  bestLegAverage: number;
};
export type Award = { key: "average" | "s180" | "checkout" | "bestLeg" | "bestNight" | "bestSet" | "bestLegAvg"; label: string; entryId: string; value: string };
export type TournamentStats = { nightsPlayed: number; nightsWithDarts: number; players: PlayerLine[]; awards: Award[] };

const blank = (entryId: string): PlayerLine => ({ entryId, nights: 0, nightsWithDarts: 0, legsWon: 0, legsLost: 0, darts: 0, scored: 0, average: 0,
  tons: 0, ton40s: 0, s180: 0, checkoutHits: 0, checkoutAttempts: 0, highestCheckout: 0, bestLeg: null, bestNightAverage: 0, bestSetAverage: 0, sets: 0, bestLegAverage: 0 });
const round1 = (n: number) => Math.round(n * 10) / 10;

/** "2/3 · 67%" → [2, 3]. */
function checkoutsOf(text: string | undefined): [number, number] {
  const m = text ? /^(\d+)\/(\d+)/.exec(text) : null;
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
}

export function tournamentStats(nights: PlayedNight[]): TournamentStats {
  const by = new Map<string, PlayerLine>();
  const line = (id: string) => { let l = by.get(id); if (!l) { l = blank(id); by.set(id, l); } return l; };
  let withDarts = 0;
  for (const n of nights) {
    const sides = [n.sideA, n.sideB] as const;
    sides.forEach(id => { line(id).nights += 1; });
    const legs = n.stats?.legs ?? [];
    if (!legs.length) continue;
    withDarts += 1;
    const coRow = n.stats?.summary?.rows?.find(r => r.label === "Checkouts");
    sides.forEach((id, seat) => {
      const l = line(id);
      l.nightsWithDarts += 1;
      let nightDarts = 0, nightScored = 0;
      for (const leg of legs) {
        if (leg.w === seat) l.legsWon += 1; else l.legsLost += 1;
        const mine = leg.v.filter(v => v[0] === seat);
        const d = mine.reduce((t, v) => t + v[3], 0), sc = mine.reduce((t, v) => t + v[1], 0);
        nightDarts += d; nightScored += sc;
        for (const v of mine) { if (v[1] >= 100) l.tons += 1; if (v[1] >= 140) l.ton40s += 1; if (v[1] === 180) l.s180 += 1; }
        if (leg.w === seat) {
          if (l.bestLeg === null || d < l.bestLeg) l.bestLeg = d;
          if (d) l.bestLegAverage = Math.max(l.bestLegAverage, round1((sc / d) * 3));
          const fin = mine.find(v => v[2] === 0);
          if (fin && fin[1] > l.highestCheckout) l.highestCheckout = fin[1];
        }
      }
      // Each set's average (set play only).
      const sets = new Map<number, [number, number]>();
      for (const leg of legs) { if (!leg.set) continue; const t = sets.get(leg.set) ?? [0, 0]; for (const v of leg.v) if (v[0] === seat) { t[0] += v[3]; t[1] += v[1]; } sets.set(leg.set, t); }
      for (const [d, sc] of sets.values()) { if (!d) continue; l.sets += 1; l.bestSetAverage = Math.max(l.bestSetAverage, round1((sc / d) * 3)); }
      l.darts += nightDarts; l.scored += nightScored;
      if (nightDarts) l.bestNightAverage = Math.max(l.bestNightAverage, round1((nightScored / nightDarts) * 3));
      const [h, a] = checkoutsOf(seat === 0 ? coRow?.a : coRow?.b);
      l.checkoutHits += h; l.checkoutAttempts += a;
    });
  }
  const players = [...by.values()].map(l => ({ ...l, average: l.darts ? round1((l.scored / l.darts) * 3) : 0 }))
    .sort((x, y) => y.average - x.average || y.legsWon - x.legsWon);
  const awards: Award[] = [];
  const top = <K extends keyof PlayerLine>(k: K, lowest = false) => {
    const pool = players.filter(p => p.nightsWithDarts > 0 && (typeof p[k] === "number" ? (p[k] as number) > 0 : p[k] !== null));
    if (!pool.length) return null;
    return pool.reduce((b, p) => (lowest ? (p[k] as number) < (b[k] as number) : (p[k] as number) > (b[k] as number)) ? p : b);
  };
  const avg = top("average"); if (avg) awards.push({ key: "average", label: "Best average", entryId: avg.entryId, value: avg.average.toFixed(1) });
  const s180 = top("s180"); if (s180) awards.push({ key: "s180", label: "Most 180s", entryId: s180.entryId, value: String(s180.s180) });
  const co = top("highestCheckout"); if (co) awards.push({ key: "checkout", label: "Highest checkout", entryId: co.entryId, value: String(co.highestCheckout) });
  const leg = top("bestLeg", true); if (leg && leg.bestLeg) awards.push({ key: "bestLeg", label: "Best leg", entryId: leg.entryId, value: `${leg.bestLeg} darts` });
  const legAvg = top("bestLegAverage"); if (legAvg) awards.push({ key: "bestLegAvg", label: "Best leg average", entryId: legAvg.entryId, value: `${legAvg.bestLegAverage.toFixed(1)} avg` });
  const night = top("bestNightAverage"); if (night) awards.push({ key: "bestNight", label: "Best night", entryId: night.entryId, value: `${night.bestNightAverage.toFixed(1)} avg` });
  const set = top("bestSetAverage"); if (set) awards.push({ key: "bestSet", label: "Best set", entryId: set.entryId, value: `${set.bestSetAverage.toFixed(1)} avg` });
  return { nightsPlayed: nights.length, nightsWithDarts: withDarts, players, awards };
}
