import type { ThrownVisit } from "@/lib/dart-log";
import { summariseMatch, type SavedLeg, type StatRow } from "@/features/tournaments/match-stats";

/** A Practice session as the server sends it (player 1's columns are p1_*, player 2's p2_*). */
export type PracticeSession = {
  id: number; game_type_key: string | null; game_type_name: string | null; winner_idx: number | null; detail: string | null;
  created_at: string; duration_seconds: number | null; player1_id: number | null; player2_id: number | null; p1_name: string | null; p2_name: string | null;
  p1_darts: number | null; p1_score: number | null; p1_180s: number | null; p1_checkout_attempts: number | null; p1_checkout_hits: number | null;
  p2_darts: number | null; p2_score: number | null; p2_180s: number | null; p2_checkout_attempts: number | null; p2_checkout_hits: number | null;
  session_data: Record<string, any> | null; legs: (SavedLeg & { d?: string[] })[] | null;
  stats: { nightsPlayed: number; nightsWithDarts: number; players: any[]; awards: { key: string; label: string; entryId: string; value: string }[] } | null;
  throws?: ThrownVisit[] | null;
  canDelete?: boolean;
  /** The Gauntlet: each of its games, with its own darts. */
  games?: { game: string; winner: 0 | 1; throws: ThrownVisit[] | null; legs?: (SavedLeg & { d?: string[] })[] }[] | null;
  report: { headline: string; standfirst: string; paragraphs: string[] } | null;
};

const avg = (scored: number, darts: number) => (darts ? ((scored / darts) * 3).toFixed(1) : "–");

/** Both players' numbers for the stats card, the same rows a tournament night has. b is "" when there was only one player. */
export function sessionRows(s: PracticeSession): StatRow[] {
  const sd = s.session_data ?? {}, legs = s.legs ?? [];
  const seat = (p: 0 | 1) => {
    const v = legs.flatMap(l => l.v.filter(x => x[0] === p));
    const col = p === 0 ? { darts: s.p1_darts, score: s.p1_score, s180: s.p1_180s, ca: s.p1_checkout_attempts, ch: s.p1_checkout_hits }
      : { darts: s.p2_darts, score: s.p2_score, s180: s.p2_180s, ca: s.p2_checkout_attempts, ch: s.p2_checkout_hits };
    const played = v.length > 0 || col.darts != null;
    const won = legs.filter(l => l.w === p).map(l => { const m = l.v.filter(x => x[0] === p); return { darts: m.reduce((n, x) => n + x[3], 0), scored: m.reduce((n, x) => n + x[1], 0), out: m.find(x => x[2] === 0)?.[1] ?? 0 }; });
    const darts = col.darts ?? v.reduce((n, x) => n + x[3], 0), scored = col.darts != null ? col.score ?? 0 : v.reduce((n, x) => n + x[1], 0);
    const over = (n: number) => (v.length ? String(v.filter(x => x[1] >= n).length) : "–");
    return { played, darts: String(darts), avg: avg(scored, darts), s100: over(100), s140: over(140),
      s180: col.darts != null ? String(col.s180 ?? 0) : over(180),
      co: col.ca ? `${col.ch ?? 0}/${col.ca} · ${Math.round(((col.ch ?? 0) / col.ca) * 100)}%` : "–",
      high: won.length ? String(Math.max(...won.map(w => w.out))) : "–",
      best: won.length ? `${Math.min(...won.map(w => w.darts))} darts` : "–",
      bestAvg: won.length ? avg(...(won.map(w => [w.scored, w.darts] as [number, number]).sort((x, y) => y[0] / y[1] - x[0] / x[1])[0])) : "–" };
  };
  const x01 = legs.length > 0 || (s.p1_score != null && !!s.p1_darts);
  if (x01) {
    const a = seat(0), b = seat(1);
    const row = (label: string, k: Exclude<keyof typeof a, "played">, better?: "high" | "low"): StatRow => ({ label, a: a[k], b: b.played ? b[k] : "", ...(better ? { better } : {}) });
    const all = [row("3-dart average", "avg", "high"), row("Darts thrown", "darts"), row("100+", "s100", "high"), row("140+", "s140", "high"), row("180s", "s180", "high"),
      row("Checkouts", "co"), row("Highest checkout", "high", "high"), row("Best leg", "best", "low"), row("Best leg average", "bestAvg", "high")];
    return all.filter(r => !(r.a === "–" && (r.b === "–" || r.b === "")));
  }
  const gs = sd.gameStats as Record<string, number | string>[] | undefined;
  if (gs?.length === 2) {
    const cricket = summariseMatch({ sessionData: sd });
    // One player against a bot or alone: the second column is only real when a person or bot threw.
    const two = Number(gs[1]?.darts ?? 0) > 0;
    const rows: StatRow[] = cricket?.rows ?? (gs[0]?.game === "atw" ? [
      { label: "Darts thrown", a: String(gs[0].darts), b: String(gs[1].darts) },
      { label: "Best visit", a: `${gs[0].bestVisit} numbers`, b: `${gs[1].bestVisit} numbers`, better: "high" },
      { label: "Treble skips", a: String(gs[0].trebleSkips), b: String(gs[1].trebleSkips), better: "high" },
      { label: "Double skips", a: String(gs[0].doubleSkips), b: String(gs[1].doubleSkips), better: "high" },
      { label: "Blank visits", a: String(gs[0].blankVisits), b: String(gs[1].blankVisits), better: "low" },
    ] : []);
    return two ? rows : rows.map(r => ({ ...r, b: "", better: undefined }));
  }
  const two = s.player2_id != null;
  const rows: StatRow[] = [];
  const pair: [unknown, unknown] = Array.isArray(sd.goals) ? [sd.goals[0], sd.goals[1]] : [sd.p1Score, sd.p2Score];
  if (pair[0] != null) rows.push({ label: Array.isArray(sd.goals) ? "Goals" : "Score", a: String(pair[0]), b: two && pair[1] != null ? String(pair[1]) : "" });
  if (s.throws?.length) {
    const [a, b] = [throwStats(s.throws, 0), throwStats(s.throws, 1)], bv = (k: "darts" | "trebles" | "doubles" | "bulls" | "misses") => (b.darts ? String(b[k]) : "");
    rows.push({ label: "Darts thrown", a: String(a.darts), b: bv("darts") }, { label: "Trebles", a: String(a.trebles), b: bv("trebles"), better: "high" },
      { label: "Doubles", a: String(a.doubles), b: bv("doubles"), better: "high" }, { label: "Bulls", a: String(a.bulls), b: bv("bulls"), better: "high" },
      { label: "Missed the board", a: String(a.misses), b: bv("misses"), better: "low" });
  } else if (s.p1_darts != null) rows.push({ label: "Darts thrown", a: String(s.p1_darts), b: two ? String(s.p2_darts ?? "–") : "" });
  return rows;
}

/** The score: sets if it was played in sets, else legs, else whatever the game saved ("3–2 sets"). null when there's none. */
export function sessionScore(s: PracticeSession): { a: number; b: number; unit: string } | null {
  if (s.games?.length) return { a: s.games.filter(g => g.winner === 0).length, b: s.games.filter(g => g.winner === 1).length, unit: "games" };
  const legs = s.legs ?? [];
  const w = s.winner_idx === 1 ? 1 : 0;
  if (legs.some(l => l.set)) {
    const by = new Map<number, [number, number]>(), t = [0, 0];
    for (const l of legs) { const x = by.get(l.set!) ?? [0, 0]; x[l.w] += 1; by.set(l.set!, x); }
    for (const x of by.values()) t[x[0] > x[1] ? 0 : 1] += 1;
    return { a: t[0], b: t[1], unit: "sets" };
  }
  if (legs.length > 1) return { a: legs.filter(l => l.w === 0).length, b: legs.filter(l => l.w === 1).length, unit: "legs" };
  const m = /^(\d+)\s*[–-]\s*(\d+)\s*(sets|legs)/.exec(s.detail ?? "");
  return m ? { a: Number(m[w === 0 ? 1 : 2]), b: Number(m[w === 0 ? 2 : 1]), unit: m[3] } : null;
}

export type ThrowStats = { darts: number; trebles: number; doubles: number; bulls: number; misses: number; favourite: string | null };
/** What one person's darts in a party or group game add up to. */
export function throwStats(throws: ThrownVisit[], seat: number): ThrowStats {
  const mine = throws.filter(v => v[0] === seat).flatMap(v => v[1]);
  const on = new Map<number, number>();
  for (const [seg] of mine) if (seg) on.set(seg, (on.get(seg) ?? 0) + 1);
  const top = [...on].sort((x, y) => y[1] - x[1] || y[0] - x[0])[0];
  return { darts: mine.length, trebles: mine.filter(d => d[1] === 3).length, doubles: mine.filter(d => d[1] === 2 && d[0] !== 25).length,
    bulls: mine.filter(d => d[0] === 25).length, misses: mine.filter(d => d[0] === 0).length,
    favourite: top && top[1] > 1 ? `${top[0] === 25 ? "Bull" : top[0]} (${top[1]} darts)` : null };
}
export const throwLabel = ([seg, mult]: [number, number]) => (seg === 0 ? "Miss" : seg === 25 ? (mult === 2 ? "Bull" : "25") : `${mult === 3 ? "T" : mult === 2 ? "D" : ""}${seg}`);
