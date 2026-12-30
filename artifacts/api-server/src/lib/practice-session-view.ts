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
import { rebuildLegs, x01Start, type LogDart } from "./leg-rebuild.ts";
import { nightReport } from "./tournament-report.ts";
import type { SavedLeg } from "./tournament-stats.ts";

export type SessionRow = {
  id: number | string; game_type_key: string | null; winner_idx: number | null;
  p1_name?: string | null; p2_name?: string | null;
  p1_checkout_hits?: number | null; p1_checkout_attempts?: number | null; p2_checkout_hits?: number | null; p2_checkout_attempts?: number | null;
  session_data: Record<string, any> | null;
};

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
    if (k !== key || !leg) { key = k; leg = { ...(sets ? { set: pre.setNo } : {}), leg: pre.legNo, w: 0, s: d.thrower, v: [] }; legs.push(leg); visit = ""; }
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
  const log = rebuildLegs(logs[w]!, logs[l]!, start, { typed: true });
  // Who threw first is uncertain: the loser's visits would be a guess, so leave the legs out.
  if (!log || log.legs.some(x => x.loserVisits === false)) return null;
  return log.legs.map(x => ({ leg: x.leg, w: seat(x.winner), ...(x.starter ? { s: seat(x.starter) } : {}), ...(x.finish ? { f: x.finish } : {}),
    v: x.visits.map(v => [seat(v.by), v.score, v.left, v.n] as [0 | 1, number, number, number]) }));
}

/** What the look-back screen needs on top of the session row. */
export function sessionView(row: SessionRow): { legs: SavedLeg[] | null; report: { headline: string; standfirst: string; paragraphs: string[] } | null } {
  const legs = sessionLegs(row);
  const names: [string | null | undefined, string | null | undefined] = [row.p1_name, row.p2_name];
  if (!legs || !names[0] || !names[1] || (row.winner_idx !== 0 && row.winner_idx !== 1)) return { legs, report: null };
  const len = row.session_data?.length as { bestOf?: number; setsBestOf?: number; legsPerSet?: number } | undefined;
  try {
    const r = nightReport({ key: `practice:${row.id}`, gameType: row.game_type_key ?? "501", names: [names[0], names[1]], winnerSeat: row.winner_idx, legs,
      setsBestOf: len?.setsBestOf ?? null, legsPerSet: len?.legsPerSet ?? null, bestOf: len?.bestOf ?? null,
      checkouts: [`${row.p1_checkout_hits ?? 0}/${row.p1_checkout_attempts ?? 0}`, `${row.p2_checkout_hits ?? 0}/${row.p2_checkout_attempts ?? 0}`] });
    return { legs, report: r ? { headline: r.headline, standfirst: r.standfirst, paragraphs: r.paragraphs } : null };
  } catch { return { legs, report: null }; }
}
