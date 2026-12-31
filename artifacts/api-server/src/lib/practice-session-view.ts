/**
 * One Practice game looked back at the way a tournament night is (Graeme, 29 Dec 2026): both players'
 * legs, visit by visit, and the match report. Pure.
 *
 * Games from 30 Dec 2026 save their legs with the session. Older 501/301 games didn't, but both
 * players' darts were kept, so the legs are worked out from those: from the ordered dart stream when
 * there is one, otherwise by replaying each player's darts (leg-rebuild.ts), and only when the result
 * is certain. Otherwise there are no legs, just the totals.
 */
import { replayPracticeX01Candidate } from "../shadow/practice-x01-candidate-replay.ts";
import { rebuildLegs, rebuildSets, x01Start, type LogDart } from "./leg-rebuild.ts";
import { nightReport } from "./tournament-report.ts";
import { tournamentStats, type SavedLeg, type TournamentStats } from "./tournament-stats.ts";

export type SessionRow = {
  id: number | string; game_type_key: string | null; winner_idx: number | null;
  p1_name?: string | null; p2_name?: string | null;
  p1_checkout_hits?: number | null; p1_checkout_attempts?: number | null; p2_checkout_hits?: number | null; p2_checkout_attempts?: number | null;
  session_data: Record<string, any> | null; detail?: string | null;
};
/** A leg with, when they are known for certain, the darts of each visit ("T20 T20 5"), in the same order as v. */
export type ViewLeg = SavedLeg & { d?: string[] };

const isInt = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
/** Legs as the app saves them; anything malformed is dropped (this came from a phone). */
export function cleanLegs(x: unknown): SavedLeg[] | null {
  if (!Array.isArray(x) || !x.length || x.length > 100) return null;
  const out: SavedLeg[] = [];
  for (const l of x) {
    if (!l || !isInt(l.leg, 1, 100) || !isInt(l.w, 0, 1) || !Array.isArray(l.v) || l.v.length > 400) return null;
    if (!l.v.every((v: unknown) => Array.isArray(v) && isInt(v[0], 0, 1) && isInt(v[1], 0, 180) && isInt(v[2], 0, 3001) && isInt(v[3], 0, 3))) return null;
    out.push({ ...(isInt(l.set, 1, 50) ? { set: l.set } : {}), leg: l.leg, w: l.w, ...(isInt(l.s, 0, 1) ? { s: l.s } : {}),
      ...(typeof l.f === "string" && l.f.length <= 6 ? { f: l.f } : {}), v: l.v });
  }
  return out;
}

/** A party or group game's darts as the app saves them, by visit; anything malformed drops the lot (it came from a phone). */
export type ThrownVisit = [seat: number, darts: [number, number][]];
export function cleanThrows(x: unknown): ThrownVisit[] | null {
  if (!Array.isArray(x) || !x.length || x.length > 2000) return null;
  for (const v of x) if (!Array.isArray(v) || !isInt(v[0], 0, 15) || !Array.isArray(v[1]) || !v[1].length || v[1].length > 3
    || !v[1].every((d: unknown) => Array.isArray(d) && isInt(d[0], 0, 25) && isInt(d[1], 0, 3))) return null;
  return x as ThrownVisit[];
}

const label = (d: { segment: number; multiplier: number }) => d.segment === 25 ? (d.multiplier === 2 ? "Bull" : "25") : `${d.multiplier === 3 ? "T" : d.multiplier === 2 ? "D" : ""}${d.segment}`;

/** Legs from the ordered dart stream, replayed through the X01 rules. */
function fromStream(candidate: unknown): SavedLeg[] | null {
  let r: ReturnType<typeof replayPracticeX01Candidate>;
  try { r = replayPracticeX01Candidate(candidate); } catch { return null; }
  const sets = r.format.unit === "SETS";
  const legs: SavedLeg[] = [];
  let leg: SavedLeg | null = null, key = "", visit = "", from = 0;
  for (const d of r.darts) {
    if (d.visitNumber === null) return null; // a cork throw decided a leg: not shown visit by visit
    const pre = d.preState as { scores: number[]; setNo: number; legNo: number; totalLegs: number[] };
    const post = d.postState as { scores: number[]; totalLegs: number[] };
    const k = `${pre.setNo}-${pre.legNo}`;
    if (k !== key || !leg) { key = k; leg = { ...(sets ? { set: pre.setNo } : {}), leg: sets ? legs.filter(l => l.set === pre.setNo).length + 1 : pre.legNo, w: 0, s: d.thrower, v: [] }; legs.push(leg); visit = ""; }
    if (visit !== `${d.thrower}-${d.visitNumber}`) { visit = `${d.thrower}-${d.visitNumber}`; from = pre.scores[d.thrower]; leg.v.push([d.thrower, 0, from, 0]); }
    const won = post.totalLegs[d.thrower] > pre.totalLegs[d.thrower];
    const v = leg.v[leg.v.length - 1];
    v[2] = won ? 0 : post.scores[d.thrower]; v[1] = from - v[2]; v[3] += 1;
    if (won) { leg.w = d.thrower; leg.f = label(d.dart); }
  }
  return legs;
}

export function sessionLegs(row: SessionRow): SavedLeg[] | null {
  const sd = row.session_data ?? {};
  const saved = cleanLegs(sd.legs);
  if (saved) return saved;
  if (sd.x01EvidenceCandidate) { const l = fromStream(sd.x01EvidenceCandidate); if (l) return l; }
  const start = x01Start(row.game_type_key ?? "");
  const logs = [sd.dartLog, sd.p2DartLog] as (LogDart[] | undefined)[];
  if (!start || !logs[0]?.length || !logs[1]?.length || (row.winner_idx !== 0 && row.winner_idx !== 1)) return null;
  const w = row.winner_idx, l = (w === 0 ? 1 : 0) as 0 | 1;
  const seat = (s: "W" | "L") => (s === "W" ? w : l);
  const sets = /^(\d)\s*[–-]\s*(\d) sets/.exec(row.detail ?? "");
  const log = sets ? rebuildSets(logs[w]!, logs[l]!, start, [Number(sets[1]), Number(sets[2])], { typed: true }) : rebuildLegs(logs[w]!, logs[l]!, start, { typed: true });
  // Who threw first is uncertain: the loser's visits would be a guess, so leave the legs out.
  if (!log || log.legs.some(x => x.loserVisits === false)) return null;
  return log.legs.map(x => ({ ...(x.set ? { set: x.set } : {}), leg: x.leg, w: seat(x.winner), ...(x.starter ? { s: seat(x.starter) } : {}), ...(x.finish ? { f: x.finish } : {}),
    v: x.visits.map(v => [seat(v.by), v.score, v.left, v.n] as [0 | 1, number, number, number]) }));
}

/** Each visit's darts, read off in order. Only when every dart is accounted for (an undone dart in an old log would shift them). */
function withDarts(legs: SavedLeg[], row: SessionRow): ViewLeg[] {
  const sd = row.session_data ?? {}, ordered = sd.x01EvidenceCandidate?.darts as { segment: number; multiplier: number; value: number }[] | undefined;
  const total = (p: 0 | 1) => legs.reduce((n, l) => n + l.v.reduce((m, v) => m + (v[0] === p ? v[3] : 0), 0), 0);
  type D = { label: string; val: number };
  const own = [sd.dartLog, sd.p2DartLog].map(log => (Array.isArray(log) ? log as LogDart[] : []).map((d): D => ({ label: d.typed ? "" : label({ segment: d.seg, multiplier: d.mult }), val: d.val })));
  const from: (() => D | undefined)[] = [];
  if (Array.isArray(ordered) && ordered.length === total(0) + total(1)) { let i = 0; const next = () => { const d = ordered[i++]; return d && { label: label(d), val: d.value }; }; from.push(next, next); }
  else for (const p of [0, 1] as const) { if (own[p].length !== total(p)) return legs; let i = 0; from.push(() => own[p][i++]); }
  const out: ViewLeg[] = [];
  for (const l of legs) {
    const d: string[] = [];
    for (const v of l.v) {
      const darts = Array.from({ length: v[3] }, () => from[v[0]]());
      if (darts.some(x => !x)) return legs;
      const sum = darts.reduce((n, x) => n + x!.val, 0);
      if (v[1] !== 0 && sum !== v[1]) return legs; // 0 is a bust (or three misses)
      d.push(darts.some(x => !x!.label) ? "" : darts.map(x => (x!.label === "0" ? "Miss" : x!.label)).join(" "));
    }
    out.push({ ...l, d });
  }
  return out;
}

/** The Gauntlet's games, each with its own darts. */
export type GauntletGame = { game: string; winner: 0 | 1; throws: ThrownVisit[] | null; legs?: ViewLeg[] };
function cleanGames(x: unknown): GauntletGame[] | null {
  if (!Array.isArray(x) || !x.length || x.length > 9) return null;
  return x.every(g => g && typeof g.game === "string" && isInt(g.winner, 0, 1)) ? x.map(g => ({ game: g.game.slice(0, 60), winner: g.winner, throws: cleanThrows(g.throws) })) : null;
}

export type SessionView = { games?: GauntletGame[]; throws: ThrownVisit[] | null; legs: ViewLeg[] | null; stats: TournamentStats | null; report: { headline: string; standfirst: string; paragraphs: string[] } | null };
/** What the look-back screen needs on top of the session row: legs, the tournament-style stats and the report. */
export function sessionView(row: SessionRow): SessionView {
  const throws = cleanThrows(row.session_data?.throws);
  // The Gauntlet: its games one by one. The 501 on its own can go the other way from the match, so no legs or report from that.
  const games = cleanGames(row.session_data?.games);
  if (games) {
    const own = cleanLegs(row.session_data?.legs), x01 = games.find(g => /^\d{3}\b/.test(g.game)); // 301 or 501: its visits
    if (own && x01) x01.legs = withDarts(own, row);
    return { games, throws, legs: null, stats: null, report: null };
  }
  const plain = sessionLegs(row);
  if (!plain) return { throws, legs: null, stats: null, report: null };
  const legs = withDarts(plain, row);
  const co: [string, string] = [`${row.p1_checkout_hits ?? 0}/${row.p1_checkout_attempts ?? 0}`, `${row.p2_checkout_hits ?? 0}/${row.p2_checkout_attempts ?? 0}`];
  // The same sums as a tournament night. Seats stand in for entries: "0" is player 1, "1" the other side.
  const stats = tournamentStats([{ sideA: "0", sideB: "1", winner: row.winner_idx == null ? null : String(row.winner_idx),
    stats: { legs: plain, summary: { rows: [{ label: "Checkouts", a: co[0], b: co[1] }] } } }]);
  const names: [string | null | undefined, string | null | undefined] = [row.p1_name, row.p2_name];
  if (!names[0] || !names[1] || (row.winner_idx !== 0 && row.winner_idx !== 1)) return { throws, legs, stats, report: null };
  const len = row.session_data?.length as { bestOf?: number; setsBestOf?: number; legsPerSet?: number } | undefined;
  const f = row.session_data?.x01EvidenceCandidate?.format as { bestOfLegs?: number; bestOfSets?: number; bestOfLegsPerSet?: number } | undefined;
  try {
    const r = nightReport({ key: `practice:${row.id}`, gameType: row.game_type_key ?? "501", names: [names[0], names[1]], winnerSeat: row.winner_idx, legs: plain,
      setsBestOf: len?.setsBestOf ?? f?.bestOfSets ?? null, legsPerSet: len?.legsPerSet ?? f?.bestOfLegsPerSet ?? null, bestOf: len?.bestOf ?? f?.bestOfLegs ?? null, checkouts: co });
    return { throws, legs, stats, report: r ? { headline: r.headline, standfirst: r.standfirst, paragraphs: r.paragraphs } : null };
  } catch { return { throws, legs, stats, report: null }; }
}
