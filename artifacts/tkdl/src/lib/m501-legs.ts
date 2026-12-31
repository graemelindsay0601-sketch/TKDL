// Master-501's legs, worked out from its darts. The scorer keeps one long list of darts, so this plays them back by the same
// rules (three a visit, busts, double out, a limit on darts). Only kept when the legs won and lost match what really happened.
import type { DartThrow } from "./stats-types.ts";
import type { SavedLeg } from "../features/tournaments/match-stats.ts";

/** Seat 1 is the dart limit: it "wins" a leg when the darts run out. */
export function m501Legs(log: DartThrow[] | undefined, limit: number, won: number, lost: number, bigDoubles = false): SavedLeg[] | undefined {
  if (!log?.length) return undefined;
  const legs: SavedLeg[] = [];
  let left = 501, used = 0, visit: DartThrow[] = [], v: SavedLeg["v"] = [];
  const end = (w: 0 | 1, f?: string) => { legs.push({ leg: legs.length + 1, w, s: 0, ...(f ? { f } : {}), v }); left = 501; used = 0; v = []; };
  for (const d of log) {
    visit.push(d);
    const got = visit.reduce((n, x) => n + x.val, 0), rem = left - got, bull = d.seg === 25 && d.val === 50;
    const out = rem === 0 && (bull || (d.mult === 2 && (!bigDoubles || d.seg >= 10)));
    if (out) { v.push([0, got, 0, visit.length]); visit = []; end(0, d.typed ? undefined : bull ? "Bull" : `D${d.seg}`); continue; }
    const bust = rem < 2;
    if (!bust && visit.length < 3) continue;
    if (!bust) left = rem;
    v.push([0, bust ? 0 : got, left, visit.length]); used += visit.length; visit = [];
    if (used >= limit) end(1);
  }
  if (visit.length || v.length) return undefined; // darts left over: something wasn't kept
  return legs.filter(l => l.w === 0).length === won && legs.filter(l => l.w === 1).length === lost ? legs : undefined;
}
