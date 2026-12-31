/**
 * Every finished game, whatever the mode, kept in full (Graeme, 30 Dec 2026). Practice, Tour, Master-501 and Dice Darts save
 * theirs as sessions; everything else sends one here. Kept on the phone until the server has it (lib/save-outbox.ts).
 * GameScorer does it by itself for the modes that give it a `shadowFeed`; screens with a raw scorer use useGameLog.
 */
import { useRef, type MutableRefObject } from "react";
import type { PracticeStats } from "./stats-types";
import { packThrows, type Thrown, type ThrownVisit } from "./dart-log.ts";
import { compactLegs } from "../features/tournaments/match-stats.ts";

export type LogSource = "board_curse" | "boss_battle" | "card_clash" | "career" | "mirror_season" | "shadow_doubles" | "gauntlet" | "tournament" | "league" | "doubles" | "shift_wars" | "team" | "free_for_all";
export type LogSeat = { id: number | null; name: string; side?: number };
export type SeatStats = { darts: number; score: number | null; s180: number; coHits: number; coAttempts: number } | null;
export type FinishedGame = {
  source: LogSource; ref: string; key?: string | null; name: string; seats: LogSeat[];
  /** The seat that won, or the side in a team game. null: nobody did. */
  winner: number | null; detail?: string | null; startedAt?: number;
  stats?: PracticeStats | null; throws?: ThrownVisit[]; seatStats?: SeatStats[]; length?: { legs?: number; setsToWin?: number; legsToWinSet?: number };
  extra?: Record<string, unknown>;
  /** When the darts belong to sides rather than people: what to call each side. */
  throwNames?: string[];
  /** Seat 0 is a pair throwing turn about, and only the first of them is the player (Shadow Doubles, Career pairs): count just their visits. */
  pair?: boolean;
};

const thrown = (t: ThrownVisit[] | undefined, seat: number) => (t ?? []).filter(v => v[0] === seat).reduce((n, v) => n + v[1].length, 0);

/** What is sent. Pure, so it can be tested. */
export function gameLogBody(g: FinishedGame, now = Date.now()) {
  const s = g.stats ?? {}, crowd = g.seats.length > 2 || g.seats.some(x => x.side !== undefined), legs = crowd ? undefined : compactLegs(s.legLog);
  // Someone the scorer keeps no numbers for (a bot) still has their legs, so their darts and score come from those.
  const fromLegs = (seat: 0 | 1): SeatStats => { const v = (legs ?? []).flatMap(l => l.v.filter(x => x[0] === seat)); return v.length ? { darts: v.reduce((n, x) => n + x[3], 0), score: v.reduce((n, x) => n + x[1], 0), s180: v.filter(x => x[1] === 180).length, coHits: (legs ?? []).filter(l => l.w === seat).length, coAttempts: 0 } : null; };
  const one = (seat: 0 | 1): SeatStats => {
    const p = seat ? { d: s.p2Darts, s: s.p2Score, m: s.p2_180s, h: s.p2CheckoutHits, a: s.p2CheckoutAttempts } : { d: s.p1Darts, s: s.p1Score, m: s.p1_180s, h: s.p1CheckoutHits, a: s.p1CheckoutAttempts };
    if (p.d) return { darts: p.d, score: p.s ?? null, s180: p.m ?? 0, coHits: p.h ?? 0, coAttempts: p.a ?? 0 };
    const t = thrown(g.throws, seat); return fromLegs(seat) ?? (t ? { darts: t, score: null, s180: 0, coHits: 0, coAttempts: 0 } : null);
  };
  const own = (): SeatStats => {
    const v = (legs ?? []).flatMap(l => l.v.filter(x => x[0] === 0)).filter((_, i) => i % 2 === 0); if (!v.length) return null;
    return { darts: v.reduce((n, x) => n + x[3], 0), score: v.reduce((n, x) => n + x[1], 0), s180: v.filter(x => x[1] === 180).length, coHits: v.filter(x => x[2] === 0).length, coAttempts: v.filter(x => x[1] + x[2] <= 170).length };
  };
  const seatStats = g.pair ? [own(), one(1)] : g.seatStats ?? g.seats.map((_, i) => (crowd ? (!g.throwNames && thrown(g.throws, i) ? { darts: thrown(g.throws, i), score: null, s180: 0, coHits: 0, coAttempts: 0 } : null) : one(i as 0 | 1)));
  const l = g.length, secs = g.startedAt ? Math.round((now - g.startedAt) / 1000) : 0;
  const { x01EvidenceCandidate: _x, cricketEvidenceCandidate: _c, legLog: _l, dartLog, p2DartLog, sessionData } = s; void _x; void _c; void _l;
  return {
    ref: g.ref, source: g.source, gameTypeKey: g.key ?? null, gameTypeName: g.name.slice(0, 140), winner: g.winner, detail: g.detail?.slice(0, 300) ?? null, playedAt: now, durationSeconds: secs > 0 && secs < 4 * 3600 ? secs : null,
    seats: g.seats.map(x => ({ id: x.id && x.id > 0 ? x.id : null, name: (x.name || "Player").slice(0, 120), ...(x.side !== undefined ? { side: x.side } : {}) })), stats: seatStats.some(Boolean) ? seatStats : null,
    data: { ...(sessionData ?? {}), ...(dartLog?.length ? { dartLog } : {}), ...(p2DartLog?.length ? { p2DartLog } : {}), ...(legs ? { legs } : {}), ...(g.throws?.length ? { throws: g.throws, ...(g.throwNames ? { throwNames: g.throwNames } : {}) } : {}),
      ...(legs && l && (l.setsToWin || l.legs) ? { length: l.setsToWin ? { setsBestOf: l.setsToWin, legsPerSet: l.legsToWinSet ?? 3 } : { bestOf: l.legs } } : {}), ...(g.extra ? { extra: g.extra } : {}) },
  };
}
/** Only a game somebody in the league played is worth keeping. Loaded when needed, so the rules here stay testable on their own. */
export function saveGame(g: FinishedGame): void {
  if (!g.seats.some(s => s.id && s.id > 0)) return;
  const body = gameLogBody(g);
  void import("./save-outbox").then(m => m.saveSafely("/api/game-log", body, g.name)).catch(() => {});
}
export const newRef = (source: string) => `${source}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export type GameLogger = { recorder: MutableRefObject<Thrown[]>; stats: (s: PracticeStats) => void; done: (winner: number | null, detail?: string | null, extra?: Record<string, unknown>) => void };
/** For a screen with a raw scorer: wrap it in DartRecorderContext with `recorder`, hand it `stats`, and call `done` when it's over. One match each time it is mounted. */
export function useGameLog(g: Omit<FinishedGame, "ref" | "winner" | "detail" | "stats" | "throws">): GameLogger {
  const recorder = useRef<Thrown[]>([]), last = useRef<PracticeStats | null>(null), ref = useRef<string | null>(null), sent = useRef(false), started = useRef(Date.now()), now = useRef(g);
  now.current = g; ref.current ??= newRef(g.source);
  const api = useRef<GameLogger>({
    recorder, stats: s => { last.current = s; },
    // After this tick, because some scorers hand over their numbers just after saying who won.
    done: (winner, detail, extra) => { if (sent.current) return; sent.current = true; const at = now.current; setTimeout(() => saveGame({ startedAt: started.current, ...at, ref: ref.current!, winner, detail, stats: last.current, throws: packThrows(recorder.current), extra: { ...(at.extra ?? {}), ...(extra ?? {}) } }), 0); },
  });
  return api.current;
}
