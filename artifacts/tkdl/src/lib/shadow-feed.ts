/**
 * Every game played on the scorer counts towards each human player's Shadow (Graeme, 21 Dec 2026),
 * not just Practice and league games. Pages say who is in each seat (null for a bot or nobody) and
 * the finished game's darts are sent once (the server ignores a repeat of the same ref).
 */
import { useRef } from "react";
import type { PracticeStats } from "./stats-types";
import { saveSafely } from "./save-outbox";
import { useCurrentPlayerId } from "@/context/auth";

export type ShadowSource = "tournament" | "online" | "career" | "boss_battle" | "board_curse" | "mirror_season" | "shadow_doubles" | "gauntlet" | "team";
/** playerIds: who is in each seat (null for a bot or nobody), or "me" for the logged-in player in seat 1 against a bot. */
export type ShadowFeed = { source: ShadowSource; ref: string; playerIds: [number | null, number | null] | "me" };
export type ResolvedFeed = ShadowFeed & { playerIds: [number | null, number | null] };

type Side = { playerId: number; darts: number; score: number; s180: number; checkoutHits: number; checkoutAttempts: number; dartLog: unknown[] };

/** Each seat's darts from the scorer's end-of-game numbers (seat 0 = p1, seat 1 = p2). */
export function shadowSides(feed: ResolvedFeed, s: PracticeStats): Side[] {
  const out: Side[] = [];
  const a = feed.playerIds[0], b = feed.playerIds[1];
  if (a && s.dartLog?.length) out.push({ playerId: a, darts: s.p1Darts ?? s.dartLog.length, score: s.p1Score ?? 0, s180: s.p1_180s ?? 0,
    checkoutHits: s.p1CheckoutHits ?? 0, checkoutAttempts: s.p1CheckoutAttempts ?? 0, dartLog: s.dartLog });
  if (b && b !== a && s.p2DartLog?.length) out.push({ playerId: b, darts: s.p2Darts ?? s.p2DartLog.length, score: s.p2Score ?? 0, s180: s.p2_180s ?? 0,
    checkoutHits: s.p2CheckoutHits ?? 0, checkoutAttempts: s.p2CheckoutAttempts ?? 0, dartLog: s.p2DartLog });
  return out;
}

/** Kept on the phone until sent: the game itself is already saved wherever it belongs; this only feeds Shadow. */
export function sendShadowDarts(feed: ResolvedFeed, game: { key?: string; name?: string } | null | undefined, s: PracticeStats): void {
  const players = shadowSides(feed, s);
  if (!players.length) return;
  void saveSafely("/api/shadow-darts", { source: feed.source, ref: feed.ref, gameTypeKey: game?.key ?? null, gameTypeName: game?.name ?? null, players }, "Shadow darts");
}

/** For screens that use a raw scorer against a bot: send the logged-in player's darts (seat 1) once this game ends. */
/** `seats`: who is really in each seat. Without it, the logged-in player is in seat 1 (which is wrong when somebody else is picked on a shared screen). */
export function useShadowSender(source: ShadowSource, game: { key?: string; name?: string } | null, seats?: [number | null, number | null]): (s: PracticeStats) => void {
  const me = useCurrentPlayerId();
  const ref = useRef(`${source}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  return (s: PracticeStats) => { const ids: [number | null, number | null] = seats ?? [me ?? null, null]; if (ids[0] || ids[1]) sendShadowDarts({ source, ref: ref.current, playerIds: ids }, game, s); };
}

/**
 * Team games (2v2, Doubles, Shift Wars, Uneven Teams): each thrower's own darts, matched from scorer
 * names to real players. Names that aren't a real player (a department stand-in) are skipped.
 */
export function sendTeamShadowDarts(ref: string, game: { key?: string; name?: string } | null | undefined,
  throwers: Record<string, { darts: number; points: number; oneEighties: number; checkoutAttempts: number; checkoutHits: number; dartLog?: unknown[] }>,
  people: { id: number | string; name: string }[]): void {
  const players = Object.entries(throwers).flatMap(([name, st]) => {
    const p = people.find(x => x.name === name);
    const id = p ? Number(p.id) : 0;
    return id > 0 && st.dartLog?.length ? [{ playerId: id, darts: st.darts, score: st.points, s180: st.oneEighties,
      checkoutHits: st.checkoutHits, checkoutAttempts: st.checkoutAttempts, dartLog: st.dartLog }] : [];
  });
  if (!players.length) return;
  void saveSafely("/api/shadow-darts", { source: "team", ref, gameTypeKey: game?.key ?? null, gameTypeName: game?.name ?? null, players }, "Shadow darts");
}
