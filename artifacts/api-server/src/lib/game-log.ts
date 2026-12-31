/**
 * The game log (Graeme, 30 Dec 2026: "save all darts game modes, no point only saving some and forgetting others").
 * Practice, Tour, Master-501 and Dice Darts keep each finished game in practice_sessions. Everything else (Board Curse, Boss
 * Battle, Card Clash, Career, Shadow games, tournaments, online, and league and team matches) kept a result or a running total
 * and lost the game itself. Those now save one row each here: who played, when, who won, and every leg and dart.
 * Pure; the database side is game-log-db.ts.
 */
import { matchStats, type OnlineSettings, type OnlineState } from "./online-x01.ts";
import type { CricketState } from "./online-cricket.ts";
import { sessionView, type SessionRow } from "./practice-session-view.ts";

export const LOG_SOURCES = ["board_curse", "boss_battle", "card_clash", "career", "mirror_season", "shadow_doubles", "gauntlet", "tournament", "online", "league", "doubles", "shift_wars", "team", "free_for_all"] as const;
export type LogSource = (typeof LOG_SOURCES)[number];
export const MODE_NAME: Record<string, string> = {
  board_curse: "Board Curse", boss_battle: "Boss Battle", card_clash: "Card Clash", career: "Career", mirror_season: "Mirror Season", shadow_doubles: "Shadow Doubles", gauntlet: "The Gauntlet",
  tournament: "Tournaments", online: "Online", league: "League", doubles: "Doubles", shift_wars: "Shift Wars", team: "Team games", free_for_all: "Free for all", tour: "Tour", master501: "Master-501", dice_darts: "Dice Darts",
};
/** `side` in team games. `id` is null for a bot, a guest or a team entered as one. */
export type LogSeat = { id: number | null; name: string; side?: number };
export type SeatStats = { darts: number; score: number | null; s180: number; coHits: number; coAttempts: number } | null;
export type LogRow = {
  id: number; ref: string; source: string; game_type_key: string | null; game_type_name: string; seats: LogSeat[]; winner: number | null; detail: string | null;
  duration_seconds: number | null; stats: SeatStats[] | null; created_at: string | Date;
};
export type FullRow = LogRow & { data: Record<string, unknown> | null };

const isTeam = (r: Pick<LogRow, "seats">) => r.seats.some(s => s.side !== undefined);
/** Did this seat win? null when nobody was there to beat, or it isn't known. In team games `winner` is the side. */
export function seatWon(r: Pick<LogRow, "seats" | "winner">, seat: number): boolean | null {
  if (r.winner === null || r.seats.length < 2) return null;
  return isTeam(r) ? r.seats[seat].side === r.winner : r.winner === seat;
}
const x01 = (key: string | null) => /^\d{3,4}(_|$)|x01/.test(key ?? "");
const avgOf = (r: LogRow, s: SeatStats) => (s && s.darts >= 1 && s.score !== null && x01(r.game_type_key) ? Math.round((s.score / s.darts) * 30) / 10 : null);

export type ModeGame = { kind: "log" | "practice"; id: number; source: string; game: string; won: boolean | null; detail: string | null; at: string; opponent: string | null; partners: string | null; avg: number | null; darts: number | null; s180: number; coHits: number; coAttempts: number };
/** One saved game from one player's side. */
export function modeGame(r: LogRow, playerId: number): ModeGame | null {
  const seat = r.seats.findIndex(s => s.id === playerId); if (seat < 0) return null;
  const me = r.seats[seat], s = r.stats?.[seat] ?? null, team = isTeam(r);
  const others = r.seats.filter((x, i) => i !== seat && (!team || x.side !== me.side)).map(x => x.name), mates = team ? r.seats.filter((x, i) => i !== seat && x.side === me.side).map(x => x.name) : [];
  return { kind: "log", id: r.id, source: r.source, game: r.game_type_name, won: seatWon(r, seat), detail: r.detail, at: new Date(r.created_at).toISOString(),
    opponent: others.length ? (others.length > 3 ? `${others.length} others` : others.join(" & ")) : null, partners: mates.length ? mates.join(" & ") : null, avg: avgOf(r, s), darts: s?.darts || null, s180: s?.s180 ?? 0, coHits: s?.coHits ?? 0, coAttempts: s?.coAttempts ?? 0 };
}

export type ModeTotals = { source: string; name: string; played: number; won: number; lost: number; darts: number; s180: number; coHits: number; coAttempts: number; avg: number | null; best: number | null; last: string };
/** Each mode's totals, most played first. The average is by darts, so a long game counts for more than a short one. */
export function modeTotals(games: ModeGame[]): ModeTotals[] {
  const by = new Map<string, ModeTotals & { pts: number; ad: number }>();
  for (const g of games) {
    const t = by.get(g.source) ?? { source: g.source, name: MODE_NAME[g.source] ?? g.source, played: 0, won: 0, lost: 0, darts: 0, s180: 0, coHits: 0, coAttempts: 0, avg: null, best: null, last: g.at, pts: 0, ad: 0 };
    t.played++; if (g.won === true) t.won++; if (g.won === false) t.lost++;
    t.darts += g.darts ?? 0; t.s180 += g.s180; t.coHits += g.coHits; t.coAttempts += g.coAttempts;
    if (g.avg !== null && g.darts) { t.pts += g.avg * g.darts; t.ad += g.darts; if (g.darts >= 9) t.best = Math.max(t.best ?? 0, g.avg); }
    if (g.at > t.last) t.last = g.at;
    by.set(g.source, t);
  }
  return [...by.values()].map(({ pts, ad, ...t }) => ({ ...t, avg: ad ? Math.round((pts / ad) * 10) / 10 : null })).sort((a, b) => b.played - a.played || a.name.localeCompare(b.name));
}

/** A logged game in the shape the look-back screen opens (the same one Practice games use). */
export function logView(r: FullRow) {
  const team = isTeam(r), two = r.seats.length === 2 && !team, crowd = r.seats.length > 2 || team, s = (i: number) => (crowd ? null : r.stats?.[i] ?? null);
  const winners = r.winner === null ? [] : team ? r.seats.filter(x => x.side === r.winner) : [r.seats[r.winner]].filter(Boolean);
  const row = {
    id: r.id, game_type_key: r.game_type_key, game_type_name: r.game_type_name, winner_idx: crowd || (r.winner !== 0 && r.winner !== 1) ? null : r.winner, detail: r.detail, duration_seconds: r.duration_seconds, created_at: r.created_at,
    p1_name: r.seats[0]?.name ?? "Player", p2_name: two ? r.seats[1].name : null,
    ...Object.fromEntries([0, 1].flatMap(i => { const p = `p${i + 1}`, x = s(i); return [[`${p}_darts`, x?.darts ?? null], [`${p}_score`, x?.score ?? null], [`${p}_180s`, x?.s180 ?? null], [`${p}_checkout_hits`, x?.coHits ?? null], [`${p}_checkout_attempts`, x?.coAttempts ?? null]]; })),
    session_data: { ...(r.data ?? {}), mode: r.source, modeName: MODE_NAME[r.source] ?? "Game", ...(crowd ? { group: r.seats.map((x, i) => ({ id: x.id ?? -1 - i, name: x.name, side: x.side })), wonBy: winners.length ? winners.map(x => x.name).join(" & ") : null, winnerSeats: r.seats.flatMap((x, i) => (winners.includes(x) ? [i] : [])), throwers: r.stats } : {}) },
  };
  return { ...row, ...sessionView(row as unknown as SessionRow) };
}

/** A finished online match, from the state both phones shared. */
export function onlineLog(settings: OnlineSettings & { game?: string }, st: OnlineState | CricketState): { key: string; name: string; stats: SeatStats[]; data: Record<string, unknown>; detail: string } {
  const detail = `${st.legsWon[st.winner ?? 0]}–${st.legsWon[st.winner === 1 ? 0 : 1]} legs`;
  if (settings.game === "cricket") {
    const c = st as CricketState, n = (seat: number) => c.visits.filter(v => v.seat === seat).reduce((a, v) => a + v.darts.length, 0);
    return { key: "cricket", name: "Online Cricket", detail, stats: [0, 1].map(i => ({ darts: n(i), score: null, s180: 0, coHits: 0, coAttempts: 0 })), data: { throws: c.visits.filter(v => v.darts.length).map(v => [v.seat, v.darts.map(d => [d.seg, d.mult])]) } };
  }
  const x = st as OnlineState, legs = new Map<number, { leg: number; w: 0 | 1; s: 0 | 1; f?: string; v: number[][] }>();
  for (const v of x.visits) {
    const l = legs.get(v.leg) ?? { leg: v.leg, w: 0 as 0 | 1, s: v.seat, v: [] }; legs.set(v.leg, l);
    l.v.push([v.seat, v.bust ? 0 : v.score, v.left, v.darts ?? 3]);
    if (v.checkout) { l.w = v.seat; const d = v.d?.at(-1); if (d) l.f = d.seg === 25 ? "Bull" : `${d.mult === 2 ? "D" : d.mult === 3 ? "T" : ""}${d.seg}`; }
  }
  const stat = (seat: 0 | 1): SeatStats => { const m = matchStats(x, seat, settings); return { darts: m.darts, score: x.visits.filter(v => v.seat === seat).reduce((a, v) => a + (v.bust ? 0 : v.score), 0), s180: m.s180, coHits: m.coHits, coAttempts: m.coAttempts }; };
  return { key: String(settings.start), name: `Online ${settings.start}`, detail, stats: [stat(0), stat(1)], data: { legs: [...legs.values()], length: { bestOf: Math.max(1, settings.legs) } } };
}
