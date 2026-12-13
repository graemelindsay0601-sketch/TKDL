import { Router } from "express";
import { eq, desc, and, sql, inArray } from "drizzle-orm";
import { db, playersTable, matchesTable, seasonsTable, matchParticipantsTable } from "@workspace/db";
import { invalidateProgressCache } from "./players";
import { z } from "zod";
import { applyEloChange, calcTier, ELO_FLOOR } from "../lib/elo";
import { validateStake, applyWager } from "../lib/wager";
import { matchSubmitRateLimit } from "../middleware/writeRateLimit";
import { checkMatchAchievements, checkStatAchievements } from "../lib/achievements";
import { checkAndGrantTitles } from "../lib/titles";
import { checkMatchTriggersForInterview } from "../lib/interviewDeskService";
import { createAutoPost } from "../lib/communityNotify";
import { sendMatchResultNotification, sendThreatAlertNotifications, sendMatchResultBroadcast, sendRankChangeNotifications, sendOvertakenNotifications } from "../services/notificationService";
import { rankPlayersByPoints, type RankablePlayer } from "../lib/leaderboardRank";
import { addCoinsToPlayer, removeCardFromPlayer } from "../services/card-shop-service";
import { CARD_CLASH_BENCHED } from "../lib/card-clash-bench";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { logAdminAction } from "../lib/adminAudit";
import { reverseRecordedParticipant } from "../lib/match-rollback";
import { upsertResultPoster } from "../services/matchPosterService";
import { recordLiveFeat } from "../lib/achievements-v2/store.ts";
import { readableGameType } from "../shared/darts-rules/game-type-label.ts";
import { resetScoutingCache } from "../lib/scouting-db";

const SubmitMatchBody = z.object({
  winnerId:                z.number().int().positive(),
  loserId:                 z.number().int().positive(),
  stake:                   z.number().int().min(1), // Rules minimum is 1 — see wager.ts validateStake for why 0 has no legitimate case here.
  gameType:                z.string().optional().default("501"),
  notes:                   z.string().optional(),
  // Per-leg stats — all counts, so none of them can legitimately be
  // negative, and a checkout can't record more hits than attempts.
  winnerDarts:             z.number().int().nonnegative().optional(),
  winner100s:              z.number().int().nonnegative().optional(),
  winner140s:              z.number().int().nonnegative().optional(),
  winner170s:              z.number().int().nonnegative().optional(),
  winner180s:              z.number().int().nonnegative().optional(),
  winnerCheckoutAttempts:  z.number().int().nonnegative().optional(),
  winnerCheckoutHits:      z.number().int().nonnegative().optional(),
  loserDarts:              z.number().int().nonnegative().optional(),
  loser100s:               z.number().int().nonnegative().optional(),
  loser140s:               z.number().int().nonnegative().optional(),
  loser170s:               z.number().int().nonnegative().optional(),
  loser180s:               z.number().int().nonnegative().optional(),
  loserCheckoutAttempts:   z.number().int().nonnegative().optional(),
  loserCheckoutHits:       z.number().int().nonnegative().optional(),
  // Card Clash integration: cards used in this match, keyed by winner/loser
  // (not player1/player2) so cards get consumed from — and coins awarded
  // to — whichever player actually equipped them.
  // Optional client-supplied key — see db/migrations/add_match_result_idempotency.ts
  // for why. A client that doesn't send one gets no protection, exactly
  // like before this field existed.
  idempotencyKey:          z.string().min(1).max(100).optional(),
  cardsUsedInMatch:        z.object({
    winner: z.object({
      goodCards: z.array(z.object({ id: z.string(), name: z.string() })).optional().default([]),
      badCards:  z.array(z.object({ id: z.string(), name: z.string() })).optional().default([]),
    }).optional().default({ goodCards: [], badCards: [] }),
    loser: z.object({
      goodCards: z.array(z.object({ id: z.string(), name: z.string() })).optional().default([]),
      badCards:  z.array(z.object({ id: z.string(), name: z.string() })).optional().default([]),
    }).optional().default({ goodCards: [], badCards: [] }),
  }).optional(),
}).refine(
  d => d.winnerCheckoutHits === undefined || d.winnerCheckoutAttempts === undefined || d.winnerCheckoutHits <= d.winnerCheckoutAttempts,
  { message: "winnerCheckoutHits cannot exceed winnerCheckoutAttempts", path: ["winnerCheckoutHits"] },
).refine(
  d => d.loserCheckoutHits === undefined || d.loserCheckoutAttempts === undefined || d.loserCheckoutHits <= d.loserCheckoutAttempts,
  { message: "loserCheckoutHits cannot exceed loserCheckoutAttempts", path: ["loserCheckoutHits"] },
);

const ListMatchesQuery = z.object({
  limit:    z.coerce.number().int().positive().max(500).optional().default(20),
  seasonId: z.coerce.number().int().positive().optional(),
});

const router = Router();

router.get("/matches", async (req, res): Promise<void> => {
  const parsedQuery = ListMatchesQuery.safeParse(req.query);
  if (!parsedQuery.success) {
    res.status(400).json({ error: "Invalid query", details: parsedQuery.error.message });
    return;
  }
  const { limit, seasonId } = parsedQuery.data;

  let matches;
  if (seasonId) {
    matches = await db.select().from(matchesTable)
      .where(eq(matchesTable.seasonId, seasonId))
      .orderBy(desc(matchesTable.playedAt), desc(matchesTable.id))
      .limit(limit);
  } else {
    matches = await db.select().from(matchesTable)
      .orderBy(desc(matchesTable.playedAt), desc(matchesTable.id))
      .limit(limit);
  }
  res.json(matches);
});

// ── Flashback ────────────────────────────────────────────────────────────
// A small nostalgia hit for the dashboard: resurfaces a real match played on
// today's calendar date in an earlier year. Deliberately distinct from the
// Hub's existing personal "On This Day" nudge (GET /hub/on-this-day/:playerId
// — a viewer-relative "you beat X today, N years back" that only fires for
// the logged-in player's own anniversary match): this one is league-wide,
// surfacing ANY match on today's date regardless of who's viewing, so it
// still has something to show for players who don't happen to have a
// personal anniversary today. Prefers a genuine "N years ago" anniversary;
// if the league isn't old enough yet for one to exist on any given day,
// falls back to "this day, one month ago" so the widget still has something
// most weeks rather than sitting empty through the league's first year.
// Picks are deterministic (earliest match found), never random, so the
// dashboard shows the same throwback all day instead of a different one on
// every refresh.
router.get("/matches/flashback", async (req, res): Promise<void> => {
  const now = new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const year = now.getFullYear();

  // immutable_month_utc/immutable_day_utc (added in add_performance_indexes_5)
  // mirror idx_matches_flashback_month_day's indexed expression exactly —
  // using raw EXTRACT(... FROM played_at) here instead would still work
  // (same result), but wouldn't match the index's expression, so Postgres
  // would silently fall back to a sequential scan of matches for every call.
  const anniversary = await db.execute(sql`
    SELECT * FROM matches
    WHERE immutable_month_utc(played_at) = ${month}
      AND immutable_day_utc(played_at) = ${day}
      AND EXTRACT(YEAR FROM played_at) < ${year}
    ORDER BY played_at ASC
  `);
  let rows = anniversary.rows as any[];
  let unit: "years" | "months" = "years";

  if (rows.length === 0) {
    const lastMonth = new Date(now);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    const monthly = await db.execute(sql`
      SELECT * FROM matches
      WHERE immutable_month_utc(played_at) = ${lastMonth.getMonth() + 1}
        AND immutable_day_utc(played_at) = ${lastMonth.getDate()}
        AND EXTRACT(YEAR FROM played_at) = ${lastMonth.getFullYear()}
      ORDER BY played_at ASC
    `);
    rows = monthly.rows as any[];
    unit = "months";
  }

  if (rows.length === 0) { res.json(null); return; }

  const m = rows[0] as any;
  const playedAt = new Date(m.played_at);
  const unitsAgo = unit === "years" ? year - playedAt.getFullYear() : 1;

  res.json({
    id: m.id,
    winnerName: m.winner_name,
    loserName: m.loser_name,
    stake: m.stake,
    gameType: m.game_type,
    eloChange: m.elo_change,
    wasUpsetWin: m.was_upset_win,
    playedAt: m.played_at,
    unitsAgo,
    unit: unit === "years" ? (unitsAgo === 1 ? "year" : "years") : "month",
  });
});

router.post("/matches", matchSubmitRateLimit, async (req, res): Promise<void> => {
  const parsed = SubmitMatchBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.message });
    return;
  }

  const {
    winnerId, loserId, stake, gameType, notes,
    winnerDarts, winner100s, winner140s, winner170s, winner180s, winnerCheckoutAttempts, winnerCheckoutHits,
    loserDarts, loser100s, loser140s, loser170s, loser180s, loserCheckoutAttempts, loserCheckoutHits,
    cardsUsedInMatch, idempotencyKey,
  } = parsed.data;

  // A retried submission (the frontend's own "Retry" link after a
  // failed/timed-out request, most realistically a slow Render cold start)
  // reuses the same key, so return the match already recorded instead of
  // re-running the whole handler — which would both insert a genuine
  // duplicate (double points/Elo) and re-fire every achievement/title/
  // notification/community-post side effect below for a second time. This
  // check has to happen before ANY of that other work, not just before the
  // insert. The partial unique index added in
  // add_match_result_idempotency.ts is the real backstop against a true
  // concurrent double-submit; this is just the fast, common sequential-retry
  // path that skips redoing the transaction entirely.
  if (idempotencyKey) {
    const [existing] = await db.select().from(matchesTable).where(eq(matchesTable.idempotencyKey, idempotencyKey)).limit(1);
    if (existing) {
      res.status(200).json({
        ...existing,
        newWinnerPoints: null, newLoserPoints: null,
        newWinnerRank: null, newLoserRank: null,
        winnerRankChange: 0, loserRankChange: 0,
      });
      return;
    }
  }

  if (winnerId === loserId) {
    res.status(400).json({ error: "Winner and loser must be different players" });
    return;
  }

  const [winner] = await db.select().from(playersTable).where(eq(playersTable.id, winnerId));
  const [loser]  = await db.select().from(playersTable).where(eq(playersTable.id, loserId));
  if (!winner) { res.status(400).json({ error: "Winner not found" }); return; }
  if (!loser)  { res.status(400).json({ error: "Loser not found" });  return; }

  if (winner.status === "ELIMINATED") {
    res.status(400).json({ error: `${winner.name} is eliminated and cannot play` });
    return;
  }
  if (loser.status === "ELIMINATED") {
    res.status(400).json({ error: `${loser.name} is eliminated and cannot play` });
    return;
  }

  const stakeErr = validateStake(stake, winner, loser);
  if (stakeErr) { res.status(400).json({ error: stakeErr }); return; }

  const [activeSeason] = await db.select().from(seasonsTable)
    .where(and(eq(seasonsTable.isActive, true), eq(seasonsTable.leagueType, "singles")))
    .limit(1);
  if (!activeSeason) { res.status(400).json({ error: "No active season found" }); return; }

  // The checks above use a plain, unlocked read — fine as a cheap early
  // reject for obviously bad requests, but not safe to build the actual
  // writes from: two matches for the same player submitted close together
  // (e.g. two boards finishing at once, or a double-tap) could both read
  // the same starting elo/points/streak here and the second write would
  // silently clobber the first match's stat gains. The transaction below
  // re-reads both players FOR UPDATE (in a fixed id order, to avoid two
  // concurrent transactions deadlocking on each other's locks) and
  // recomputes every derived value from that locked, authoritative state.
  class MatchConflictError extends Error {}
  let match: typeof matchesTable.$inferSelect;
  let eloChange: number, newWinnerElo: number, newLoserElo: number;
  let newWinnerPoints: number, newLoserPoints: number, loserEliminated: boolean;
  let winnerPointsBefore: number, loserPointsBefore: number;
  let winnerEloBefore: number, loserEloBefore: number;
  let winnerStreakAfter: number;
  let loserWinStreakBefore = 0;

  try {
    const result = await db.transaction(async (tx) => {
      const [lowerId, higherId] = winnerId < loserId ? [winnerId, loserId] : [loserId, winnerId];
      const [lowerRow] = await tx.select().from(playersTable).where(eq(playersTable.id, lowerId)).for("update");
      const [higherRow] = await tx.select().from(playersTable).where(eq(playersTable.id, higherId)).for("update");
      const rowById = new Map([lowerRow, higherRow].map(r => [r.id, r]));
      const w = rowById.get(winnerId)!;
      const l = rowById.get(loserId)!;

      if (w.status === "ELIMINATED") throw new MatchConflictError(`${w.name} is eliminated and cannot play`);
      if (l.status === "ELIMINATED") throw new MatchConflictError(`${l.name} is eliminated and cannot play`);
      const lockedStakeErr = validateStake(stake, w, l);
      if (lockedStakeErr) throw new MatchConflictError(lockedStakeErr);

      const eloResult = applyEloChange(w.elo, l.elo);
      const wagerResult = applyWager(stake, w, l);
      const winnerStreak = w.currentWinStreak + 1;
      const loserStreak = l.currentLossStreak + 1;

      const [newMatch] = await tx.insert(matchesTable).values({
        seasonId:               activeSeason.id,
        winnerId,
        loserId,
        winnerName:             w.name,
        loserName:              l.name,
        stake,
        eloChange:              eloResult.change,
        gameType:               gameType ?? "501",
        notes:                  notes ?? null,
        idempotencyKey:         idempotencyKey ?? null,
        winnerDarts:            winnerDarts ?? null,
        winner100s:             winner100s ?? null,
        winner140s:             winner140s ?? null,
        winner170s:             winner170s ?? null,
        winner180s:             winner180s ?? null,
        winnerCheckoutAttempts: winnerCheckoutAttempts ?? null,
        winnerCheckoutHits:     winnerCheckoutHits ?? null,
        loserDarts:             loserDarts ?? null,
        loser100s:              loser100s ?? null,
        loser140s:              loser140s ?? null,
        loser170s:              loser170s ?? null,
        loser180s:              loser180s ?? null,
        loserCheckoutAttempts:  loserCheckoutAttempts ?? null,
        loserCheckoutHits:      loserCheckoutHits ?? null,
        wasUpsetWin:            w.points < l.points,
      }).returning();

      await tx.update(playersTable).set({
        elo:              eloResult.newWinnerElo,
        careerPeakElo:    Math.max(w.careerPeakElo, eloResult.newWinnerElo),
        points:           wagerResult.newWinnerPoints,
        peakPoints:       Math.max(w.peakPoints, wagerResult.newWinnerPoints),
        seasonWins:       w.seasonWins + 1,
        seasonGamesPlayed: w.seasonGamesPlayed + 1,
        careerWins:       w.careerWins + 1,
        careerGamesPlayed: w.careerGamesPlayed + 1,
        careerPoints:     w.careerPoints + stake,
        currentWinStreak: winnerStreak,
        longestWinStreak: Math.max(w.longestWinStreak, winnerStreak),
        currentLossStreak: 0,
      }).where(eq(playersTable.id, winnerId));

      await tx.update(playersTable).set({
        elo:              eloResult.newLoserElo,
        points:           wagerResult.newLoserPoints,
        seasonLosses:     l.seasonLosses + 1,
        seasonGamesPlayed: l.seasonGamesPlayed + 1,
        careerLosses:     l.careerLosses + 1,
        careerGamesPlayed: l.careerGamesPlayed + 1,
        careerPoints:     l.careerPoints - stake,
        currentWinStreak: 0,
        currentLossStreak: loserStreak,
        longestLossStreak: Math.max(l.longestLossStreak, loserStreak),
        careerBiggestPointsFall: Math.max(l.careerBiggestPointsFall, l.peakPoints - wagerResult.newLoserPoints),
        status:           wagerResult.loserEliminated ? "ELIMINATED" : l.status,
        eliminationsCount: l.eliminationsCount,
        timesEliminated:  l.timesEliminated + (wagerResult.loserEliminated ? 1 : 0),
      }).where(eq(playersTable.id, loserId));

      if (wagerResult.loserEliminated) {
        await tx.update(playersTable).set({
          eliminationsCount: w.eliminationsCount + 1,
        }).where(eq(playersTable.id, winnerId));
      }

      await tx.update(seasonsTable).set({
        totalMatches: sql`${seasonsTable.totalMatches} + 1`,
      }).where(eq(seasonsTable.id, activeSeason.id));

      return {
        newMatch,
        eloChange: eloResult.change,
        newWinnerElo: eloResult.newWinnerElo,
        newLoserElo: eloResult.newLoserElo,
        newWinnerPoints: wagerResult.newWinnerPoints,
        newLoserPoints: wagerResult.newLoserPoints,
        loserEliminated: wagerResult.loserEliminated,
        winnerPointsBefore: w.points,
        loserPointsBefore: l.points,
        winnerEloBefore: w.elo,
        loserEloBefore: l.elo,
        winnerStreakAfter: winnerStreak,
        loserWinStreakBefore: l.currentWinStreak,
      };
    });

    match               = result.newMatch;
    eloChange           = result.eloChange;
    newWinnerElo        = result.newWinnerElo;
    newLoserElo         = result.newLoserElo;
    newWinnerPoints     = result.newWinnerPoints;
    newLoserPoints      = result.newLoserPoints;
    loserEliminated     = result.loserEliminated;
    winnerPointsBefore  = result.winnerPointsBefore;
    loserPointsBefore   = result.loserPointsBefore;
    winnerEloBefore     = result.winnerEloBefore;
    loserEloBefore      = result.loserEloBefore;
    winnerStreakAfter   = result.winnerStreakAfter;
    loserWinStreakBefore = result.loserWinStreakBefore;
    // Achievements v2: Back from the brink can only be seen at the moment it happens (points before aren't stored)
    if (result.winnerPointsBefore === 1) void recordLiveFeat(db as never, winnerId, "backFromBrink", new Date()).catch(() => {});
  } catch (err) {
    if (err instanceof MatchConflictError) {
      res.status(400).json({ error: err.message });
      return;
    }
    // A true concurrent double-submit with the same idempotencyKey (two
    // requests that both passed the pre-check above before either had
    // inserted) hits the partial unique index from
    // add_match_result_idempotency.ts instead — the real backstop the
    // pre-check can't cover. Postgres' unique-violation code is '23505'.
    if (idempotencyKey && (err as { code?: string }).code === "23505") {
      const [existing] = await db.select().from(matchesTable).where(eq(matchesTable.idempotencyKey, idempotencyKey)).limit(1);
      if (existing) {
        res.status(200).json({
          ...existing,
          newWinnerPoints: null, newLoserPoints: null,
          newWinnerRank: null, newLoserRank: null,
          winnerRankChange: 0, loserRankChange: 0,
        });
        return;
      }
    }
    throw err;
  }

  // Bust achievement-progress cache for both players
  invalidateProgressCache([winnerId, loserId]);
  resetScoutingCache();

  // Leaderboard-position rank diff for winner & loser — computed once here
  // (awaited, not fire-and-forget) so it's available both for the response
  // the frontend needs immediately (RANK_UP_EFFECT celebration on the
  // result screen) and for sendRankChangeNotifications() below. Only these
  // two players' points/elo/status actually changed, so rather than a
  // second query for the "before" state we patch this one fetched roster
  // back to its pre-match values for that half of the diff — see
  // lib/leaderboardRank.ts.
  let winnerRankChange = 0, loserRankChange = 0, newWinnerRank = 0, newLoserRank = 0;
  try {
    const roster: RankablePlayer[] = (await db
      .select({ id: playersTable.id, points: playersTable.points, elo: playersTable.elo, status: playersTable.status })
      .from(playersTable)
      .where(eq(playersTable.isActive, true)));

    const afterRanks = rankPlayersByPoints(roster);
    const beforeRoster = roster.map(p => {
      if (p.id === winnerId) return { ...p, points: winnerPointsBefore, elo: winnerEloBefore };
      if (p.id === loserId)  return { ...p, points: loserPointsBefore,  elo: loserEloBefore, status: loserEliminated ? "ACTIVE" : p.status };
      return p;
    });
    const beforeRanks = rankPlayersByPoints(beforeRoster);

    newWinnerRank = afterRanks.get(winnerId) ?? 0;
    newLoserRank  = afterRanks.get(loserId) ?? 0;
    const oldWinnerRank = beforeRanks.get(winnerId) ?? 0;
    const oldLoserRank  = beforeRanks.get(loserId) ?? 0;
    winnerRankChange = oldWinnerRank - newWinnerRank; // positive = moved up
    loserRankChange  = oldLoserRank  - newLoserRank;

    // Overtaken alerts: everyone else the winner just climbed past hears who did it.
    if (winnerRankChange > 0) {
      const passed = roster.filter(p => p.id !== winnerId && p.id !== loserId && (afterRanks.get(p.id) ?? 0) > (beforeRanks.get(p.id) ?? 0)
        // Only players who were genuinely ahead on points, not just on a tiebreak (start of month everyone is level).
        && p.points > winnerPointsBefore);
      void sendOvertakenNotifications(match.id, winner.name, passed.map(p => ({ id: p.id, newRank: afterRanks.get(p.id) ?? 0 })));
    }
    if (winnerRankChange !== 0 || loserRankChange !== 0) {
      void sendRankChangeNotifications([
        ...(winnerRankChange !== 0 ? [{ id: winnerId, name: winner.name, newRank: newWinnerRank, oldRank: oldWinnerRank }] : []),
        ...(loserRankChange  !== 0 ? [{ id: loserId,  name: loser.name,  newRank: newLoserRank,  oldRank: oldLoserRank  }] : []),
      ]);
    }
  } catch (err) {
    console.error("Rank-change computation error:", err);
  }

  // Handle Card Clash integration (fire and forget — never delay the response)
  // Cards are attributed per-side: whichever player equipped them is who
  // gets the coin bonus and who has them consumed from their own inventory
  // (previously this always charged the winner's inventory for every card
  // used by either player, and only fired at all if a "cardsUsedInMatch"
  // field was sent — which the frontend never actually sent, so this whole
  // block was silently dead for every regular match).
  void (async () => {
    const winnerCards = cardsUsedInMatch?.winner ?? { goodCards: [], badCards: [] };
    const loserCards  = cardsUsedInMatch?.loser  ?? { goodCards: [], badCards: [] };
    const winnerAllCards = [...winnerCards.goodCards, ...winnerCards.badCards];
    const loserAllCards  = [...loserCards.goodCards,  ...loserCards.badCards];

    if (CARD_CLASH_BENCHED || (winnerAllCards.length === 0 && loserAllCards.length === 0)) {
      return; // No cards used (or Card Clash is benched)
    }

    try {
      if (winnerAllCards.length > 0) {
        await addCoinsToPlayer(winnerId, 50 + winnerAllCards.length * 10, "card_clash_card_bonus", "League match win — Card Clash bonus"); // 50 base + 10 per card
        for (const card of winnerAllCards) {
          try {
            await removeCardFromPlayer(winnerId, card.id, 1);
          } catch (e) {
            console.error(`Failed to consume card ${card.id} for winner ${winnerId}:`, e);
          }
        }
      }

      if (loserAllCards.length > 0) {
        await addCoinsToPlayer(loserId, 25 + loserAllCards.length * 10, "card_clash_card_bonus", "League match loss — Card Clash bonus"); // 25 base + 10 per card
        for (const card of loserAllCards) {
          try {
            await removeCardFromPlayer(loserId, card.id, 1);
          } catch (e) {
            console.error(`Failed to consume card ${card.id} for loser ${loserId}:`, e);
          }
        }
      }
    } catch (e) {
      console.error("Card Clash integration error:", e);
      // Silently fail — don't disrupt match submission
    }
  })();

  // Achievement checks perform several historical aggregate queries per
  // player. The match and standings are already committed above, and no
  // achievement data is part of this response, so waiting for both complete
  // scans only holds the scorer on "Submitting" and delays its leaderboard
  // refresh. Keep them reliable but outside the response path, matching the
  // existing title/interview/community/notification follow-up work below.
  void Promise.all([
    checkMatchAchievements(winnerId, loserId, true,  stake, loserPointsBefore, winnerPointsBefore, loserEliminated, match.seasonId, eloChange),
    checkMatchAchievements(loserId,  winnerId, false, stake, loserPointsBefore, winnerPointsBefore, false, match.seasonId, eloChange),
  ]).catch(err => console.error("Post-match achievement check error:", err));
  // .catch() required on both — unlike the Promise.all above, these were
  // bare `void` calls with no handler, so a throw inside checkAndGrantTitles
  // would become an unhandled promise rejection and crash the whole Node
  // process (Node >=15 default behavior) after this match already committed
  // and responded successfully.
  void checkAndGrantTitles(winnerId).catch(err => console.error("Title grant check error:", err));
  void checkAndGrantTitles(loserId).catch(err => console.error("Title grant check error:", err));

  // Match Poster Library — auto-generates (or refreshes, if this is a
  // corrected re-submission) the shareable result graphic for this match.
  // Fire-and-forget, same reasoning as the title checks above: never delay
  // the response, and upsertResultPoster already swallows its own errors.
  void upsertResultPoster({
    resultRef: `league-${match.id}`,
    leagueType: "singles",
    format: "Singles",
    resultType: "standard",
    winnerName: winner.name,
    loserName: loser.name,
    stake,
    gameType,
    seasonId: match.seasonId,
  }).catch(err => console.error("Match poster error:", err));

  // Interview Desk — real trigger hook (MAJOR_UPSET / WIN_STREAK /
  // 180_MILESTONE). Fire-and-forget, same reasoning as checkAndGrantTitles
  // above: never delay the response, never let a problem here fail a real
  // match submission (checkMatchTriggersForInterview itself never throws).
  void checkMatchTriggersForInterview({
    matchId: match.id,
    seasonId: match.seasonId,
    gameType: match.gameType,
    playedAt: match.playedAt,
    winnerId,
    loserId,
    winnerStreakAfter,
  });

  // Auto community posts (fire and forget — never delay the response)
  void (async () => {
    const winnerTierBefore = calcTier(winnerEloBefore);
    const winnerTierAfter  = calcTier(newWinnerElo);
    const loserTierAfter   = calcTier(newLoserElo);

    // Match result post
    const parts: string[] = [`🎯 ${winner.name} defeated ${loser.name} (+${eloChange} Elo, +${stake} pts)`];
    const winner180 = winner180s ?? 0;
    const loser180  = loser180s  ?? 0;
    if (winner180 > 0) parts.push(`${winner.name} scored ${winner180} × 180${winner180 > 1 ? "s" : ""}! 🏹`);
    if (loser180  > 0) parts.push(`${loser.name} scored ${loser180} × 180${loser180 > 1 ? "s" : ""}! 🏹`);
    if (loserEliminated) parts.push(`💀 ${loser.name} has been ELIMINATED!`);

    await createAutoPost({
      playerId:        winnerId,
      content:         parts.join(" · "),
      autoMeta:        { type: "match", matchId: match.id, winnerId, loserId, eloChange, stake, loserEliminated },
      notifyPlayerIds: [loserId], // notify loser; winner submitted so they know
    });

    // Tier upgrade post
    if (winnerTierAfter !== winnerTierBefore) {
      await createAutoPost({
        playerId:        winnerId,
        content:         `🏆 ${winner.name} has reached ${winnerTierAfter} tier!`,
        // matchId is required here, not just nice-to-have: createAutoPost's
        // INSERT relies on ON CONFLICT DO NOTHING against the partial
        // unique index community_posts_auto_match_idx, which only covers
        // rows where auto_meta->>'matchId' IS NOT NULL. Without matchId
        // this post wasn't deduplicated at all — any retry/duplicate
        // delivery of this same match event posted the tier change twice.
        autoMeta:        { type: "tier_up", matchId: match.id, playerId: winnerId, from: winnerTierBefore, to: winnerTierAfter },
        notifyPlayerIds: [winnerId],
      });
    }

    // Tier drop post (losing can drop tier)
    const loserTierBefore = calcTier(loserEloBefore);
    if (loserTierAfter !== loserTierBefore && !loserEliminated) {
      await createAutoPost({
        playerId:        loserId,
        content:         `📉 ${loser.name} dropped to ${loserTierAfter} tier`,
        // Same idempotency gap as the tier_up post above — matchId is what
        // makes the unique index (and therefore ON CONFLICT DO NOTHING)
        // actually apply to this post.
        autoMeta:        { type: "tier_drop", matchId: match.id, playerId: loserId, from: loserTierBefore, to: loserTierAfter },
        notifyPlayerIds: [loserId],
      });
    }
  })();

  // League records this result may have broken (Hub banner + TKDL LIVE ticker), then
  // the Off the Oche "league moments" for this result (records included). Fire and forget.
  void (async () => {
    const broken = await import("../lib/league-records-db").then(m => m.detectRecords(match.id)).catch(err => { console.error("League record check error:", err); return []; });
    const { postMatchHighlights } = await import("../lib/community-highlights-db");
    await postMatchHighlights({
      matchId: match.id, gameType: match.gameType, winnerId, winnerName: winner.name, loserId, loserName: loser.name,
      winner180s: winner180s ?? 0, loser180s: loser180s ?? 0, wasUpset: !!match.wasUpsetWin,
      winnerPointsBefore, loserPointsBefore, winnerStreakAfter, loserStreakBefore: loserWinStreakBefore, loserEliminated,
    }, broken);
    const extras = await import("../lib/oche-extras-db");
    await extras.claimBounty({ id: match.id, winnerId, loserId, winnerName: winner.name, loserName: loser.name });
    const { settleCallouts } = await import("../lib/community-callouts-db");
    await settleCallouts({ id: match.id, winnerId, loserId, winnerName: winner.name, loserName: loser.name, playedAt: new Date(match.playedAt) });
    await extras.syncBounties();
  })().catch(err => console.error("League moments error:", err));

  // Send push notifications (fire and forget)
  void (async () => {
    try {
      // Match result notification
      const resultSourceKey = `singles:${match.id}`;
      await sendMatchResultNotification(winnerId, loserId, winner.name, loser.name, stake, eloChange, resultSourceKey);

      // League-wide ping — every other opted-in player, not just the two
      // who played. Uses the same "Match Results" preference toggle as the
      // personal notification above.
      void sendMatchResultBroadcast(
        [winnerId, loserId],
        "🎯 Match Result",
        `${winner.name} beat ${loser.name} • ${gameType === "gauntlet" ? "The Gauntlet" : readableGameType(gameType) || "Singles"}`,
        { winnerId, loserId, gameType },
        resultSourceKey,
      );

      // Threat alert notifications (if gap < 15 points) — sent to whichever
      // player is now ahead, warning them the other is closing in. This used
      // to compare Elo instead of points — Elo is just the leaderboard's
      // tiebreak (see lib/leaderboardRank.ts), points is what actually
      // determines rank, and the two drift apart over a career (most
      // visibly right after a season reset, when every player's points go
      // back to 25 but career Elo doesn't move at all — the exact moment
      // this alert should be firing constantly, it was going silent
      // instead). dashboard.tsx's own "Being Chased"/"Chasing" widget
      // already computes this same gap from points, so this now matches it.
      const pointGap = Math.abs(newWinnerPoints - newLoserPoints);
      const winnerIsAhead = newWinnerPoints >= newLoserPoints;
      await sendThreatAlertNotifications([
        {
          playerId: winnerIsAhead ? winnerId : loserId,
          playerName: winnerIsAhead ? winner.name : loser.name,
          threatenerId: winnerIsAhead ? loserId : winnerId,
          threateningPlayerName: winnerIsAhead ? loser.name : winner.name,
          pointGap,
        },
      ]);

      // Award Card Clash coins (fire and forget)
      try {
        const winCoins = 20; // League win bonus
        const lossCoins = 10; // League loss bonus
        await addCoinsToPlayer(winnerId, winCoins, "match_win", "League match win");
        await addCoinsToPlayer(loserId, lossCoins, "match_win", "League match loss");

        // Update challenge progress using new manager system
        const { challengeManager } = await import("../services/challenge-manager");
        
        // Map game type to game mode for challenges
        let gameMode: "X01" | "CRICKET" | "LEAGUE" = "LEAGUE";
        if (gameType === "501") gameMode = "X01";
        if (gameType === "Cricket") gameMode = "CRICKET";
        
        // Update winner's challenges
        await challengeManager.updateProgressFromGameResult(winnerId, {
          gameMode,
          won: true,
          score: winnerDarts || 0,
        });
        
        // Update loser's challenges
        await challengeManager.updateProgressFromGameResult(loserId, {
          gameMode,
          won: false,
          score: loserDarts || 0,
        });

        // Update seasonal quests
        if (!CARD_CLASH_BENCHED) {
          const { seasonalQuestService } = await import("../services/seasonal-quest-service");
          await seasonalQuestService.updateSeasonalProgress(winnerId, "league_dominator", 1);
        }
      } catch (coinErr) {
        // Log coin errors but don't fail the match
        console.error("Card Clash coin/challenge/quest awarding error:", coinErr);
      }
    } catch (err) {
      // Log notification errors but don't fail the match submission
      console.error("Notification send error:", err);
    }
  })();

  res.status(201).json({
    ...match,
    loserEliminated,
    newWinnerPoints,
    newLoserPoints,
    newWinnerRank,
    newLoserRank,
    winnerRankChange, // positive = moved up the leaderboard, 0 = no change
    loserRankChange,
  });
});

const IdParam = z.object({ id: z.coerce.number().int().positive() });

router.get("/matches/:id", async (req, res): Promise<void> => {
  const params = IdParam.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid id" }); return; }
  const { id } = params.data;
  const [match] = await db.select().from(matchesTable).where(eq(matchesTable.id, id));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }
  res.json(match);
});

// Reverses ELO/points/streaks/season totals for both players — previously
// had no auth at all AND no rate limit, so anyone could erase league history
// and desync every affected player's stats with a single unauthenticated
// request. No frontend page currently calls this route at all (match
// corrections go through admin.ts's PATCH /admin/matches/:id instead), so
// gating it behind admin closes the hole with no change to real usage.
router.delete("/matches/:id", requireAdminSession, async (req, res): Promise<void> => {
  const params = IdParam.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid id" }); return; }
  const { id } = params.data;

  // Fetch match before deleting so we can revert stats
  const [match] = await db.select().from(matchesTable).where(eq(matchesTable.id, id));
  if (!match) { res.status(404).json({ error: "Match not found" }); return; }

  const [activeSinglesSeason] = await db.select({ id: seasonsTable.id }).from(seasonsTable)
    .where(and(eq(seasonsTable.isActive, true), eq(seasonsTable.leagueType, "singles"))).limit(1);
  if (!activeSinglesSeason || match.seasonId !== activeSinglesSeason.id) {
    res.status(409).json({ error: "Historical results are locked. Only matches in the active Singles season can be deleted." });
    return;
  }
  const [latestMatch] = await db.select({ id: matchesTable.id }).from(matchesTable)
    .where(eq(matchesTable.seasonId, activeSinglesSeason.id))
    .orderBy(desc(matchesTable.playedAt), desc(matchesTable.id)).limit(1);
  if (!latestMatch || latestMatch.id !== id) {
    res.status(409).json({ error: "Only the newest result can be deleted safely. Undo newer results first." });
    return;
  }

  const [winner] = await db.select().from(playersTable).where(eq(playersTable.id, match.winnerId));
  const [loser]  = await db.select().from(playersTable).where(eq(playersTable.id, match.loserId));
  if (!winner || !loser) { res.status(404).json({ error: "Player not found" }); return; }

  // Team matches (gameType team_501 / multi_killer, submitted via
  // team-matches.ts) record every player involved in match_participants —
  // matchesTable.winnerId/loserId here are only the two team "captains".
  // Reversing just those two captains at a flat `stake` used to leave every
  // other participant's points/elo/streak changes uncorrected (and their
  // participant rows orphaned once the match row was gone), and even got
  // the captain's own share wrong for uneven teams — team-matches.ts pays
  // each WINNING player an uneven per-player SHARE of the pot (see the
  // comment there), never a flat `stake`. Look up every participant and
  // reverse each one's own share, reconstructed with the exact same
  // pot-splitting math the forward path used.
  const participants = await db.select().from(matchParticipantsTable)
    .where(eq(matchParticipantsTable.matchId, id));

  // All of this — delete the match, recompute streaks, revert every
  // affected player's stats, decrement the season counter — used to run as
  // separate unguarded statements. A crash or DB error partway through
  // (e.g. after the match row was gone but before the winner's stats were
  // reverted) would leave the league in a half-reverted state with no
  // record of what happened, since the match that would explain the
  // discrepancy is already deleted.
  await db.transaction(async (tx) => {
    // Delete the match record and its participant rows together — leaving
    // participant rows behind once the match is gone orphans them with
    // nothing left to explain what they refer to.
    await tx.delete(matchesTable).where(eq(matchesTable.id, id));
    if (participants.length > 0) {
      await tx.delete(matchParticipantsTable).where(eq(matchParticipantsTable.matchId, id));
    }

    // A corrected/deleted result must disappear from generated surfaces too.
    // Push notifications already delivered cannot be recalled, but the in-app
    // community card and any pending/live broadcast story can be retired.
    await tx.execute(sql`
      UPDATE community_posts
      SET status = 'rejected'
      WHERE post_type = 'auto'
        AND auto_meta->>'matchId' = ${String(id)}
        AND auto_meta->>'type' IN ('match', 'team_match')
    `);
    await tx.execute(sql`
      UPDATE broadcast_stories
      SET lifecycle = 'RESOLVED', resolved_at = COALESCE(resolved_at, NOW()), updated_at = NOW()
      WHERE league_type = 'singles'
        AND anchor_match_id = ${id}
        AND lifecycle <> 'RESOLVED'
    `);

    // Recalculate from both direct Singles rows and match_participants so a
    // non-captain's team results count in the same order as their Singles.
    const calcStreak = async (pid: number) => {
      const result = await tx.execute(sql`
        SELECT m.played_at,
               CASE WHEN mp.player_id IS NOT NULL THEN mp.team = 'winner'
                    ELSE m.winner_id = ${pid} END AS won
        FROM matches m
        LEFT JOIN match_participants mp
          ON mp.match_id = m.id AND mp.player_id = ${pid}
        WHERE m.winner_id = ${pid} OR m.loser_id = ${pid} OR mp.player_id = ${pid}
        ORDER BY m.played_at DESC
      `);
      const remaining = result.rows as { won: boolean }[];
      if (!remaining.length) return { winStreak: 0, lossStreak: 0 };
      const firstWon = remaining[0].won;
      let count = 0;
      for (const m of remaining) {
        if (m.won !== firstWon) break;
        count++;
      }
      return firstWon ? { winStreak: count, lossStreak: 0 } : { winStreak: 0, lossStreak: count };
    };

    if (participants.length > 0) {
      // ── Team match: reverse every participant's own recorded change ────
      const winnerParticipants = participants.filter(p => p.team === "winner").sort((a, b) => a.position - b.position);
      const loserParticipants  = participants.filter(p => p.team === "loser").sort((a, b) => a.position - b.position);

      // Same pot-splitting math team-matches.ts used when paying winners
      // out of what the losing side actually staked — see that file's
      // comment for why a flat `stake` per winner is wrong for uneven teams.
      //
      // This used to be `match.stake * loserParticipants.length`, which only
      // matches the real forward-path pot (wagerPot in lib/wager-pot.ts:
      // `stake * Math.max(winnerCount, loserCount)`) when the losing side is
      // the larger (or equal) one. Whenever the WINNING team was bigger
      // (e.g. 3 winners vs 1 loser), the true pot was stake × 3, but this
      // reconstructed a too-small stake × 1 — winners' shares were split out
      // of a shrunken pot (under-crediting them) while the single loser was
      // flat-restored `points + stake` (under-charging them relative to what
      // they actually staked), permanently corrupting both sides' standings
      // for any such legacy row. Only reachable for rows predating the
      // pointsDelta/eloDelta columns (the hasExactDeltas branch above
      // handles every match recorded today exactly, from its stored
      // deltas) — this branch is the best reconstruction possible for that
      // legacy data, using "per-player" mode's formula since that was the
      // only mode that existed before stakeMode was introduced (a legacy
      // row predating per-participant deltas necessarily predates stakeMode
      // too, which — see team-matches.ts — is accepted but never itself
      // persisted on the match row; only the resulting deltas are, and
      // those are exactly what's missing here).
      const pot = match.stake * Math.max(winnerParticipants.length, loserParticipants.length);
      const baseShare = Math.floor(pot / winnerParticipants.length);
      const remainder = pot - baseShare * winnerParticipants.length;
      const winnerShares = winnerParticipants.map((_, i) => baseShare + (i < remainder ? 1 : 0));
      // Same split applied to the losing side — the loser restoration loop
      // below used to add back a flat `match.stake` per loser, which is only
      // right when loserCount >= winnerCount (where pot/loserCount does
      // reduce to exactly `stake`). With more winners than losers, each
      // loser actually staked pot/loserCount — more than the nominal
      // `stake` — and was being under-charged (over-credited on restore) by
      // this flat formula.
      const loserBaseShare = Math.floor(pot / loserParticipants.length);
      const loserRemainder = pot - loserBaseShare * loserParticipants.length;
      const loserShares = loserParticipants.map((_, i) => loserBaseShare + (i < loserRemainder ? 1 : 0));

      const allPlayerIds = [...winnerParticipants, ...loserParticipants].map(p => p.playerId);
      const allPlayerRows = await tx.select().from(playersTable).where(inArray(playersTable.id, allPlayerIds));
      const playerById = new Map(allPlayerRows.map(p => [p.id, p]));

      const hasExactDeltas = participants.every(p => p.pointsDelta !== null && p.eloDelta !== null);
      if (hasExactDeltas) {
        const anyLoserWasEliminated = loserParticipants.some(p => p.causedElimination === true);
        for (const participant of participants) {
          const p = playerById.get(participant.playerId);
          if (!p) continue;
          const won = participant.team === "winner";
          const streak = await calcStreak(p.id);
          const restored = reverseRecordedParticipant(p, participant.pointsDelta!, participant.eloDelta!);
          await tx.update(playersTable).set({
            elo:               restored.elo,
            points:            restored.points,
            seasonWins:        Math.max(0, p.seasonWins - (won ? 1 : 0)),
            seasonLosses:      Math.max(0, p.seasonLosses - (won ? 0 : 1)),
            seasonGamesPlayed: Math.max(0, p.seasonGamesPlayed - 1),
            careerWins:        Math.max(0, p.careerWins - (won ? 1 : 0)),
            careerLosses:      Math.max(0, p.careerLosses - (won ? 0 : 1)),
            careerGamesPlayed: Math.max(0, p.careerGamesPlayed - 1),
            careerPoints:      restored.careerPoints,
            currentWinStreak:  streak.winStreak,
            currentLossStreak: streak.lossStreak,
            ...(!won && participant.causedElimination
              ? { timesEliminated: Math.max(0, p.timesEliminated - 1) }
              : {}),
            ...(!won && participant.causedElimination && p.status === "ELIMINATED" && restored.points > 0
              ? { status: "ACTIVE" }
              : {}),
            ...(won && anyLoserWasEliminated ? { eliminationsCount: Math.max(0, p.eliminationsCount - 1) } : {}),
          }).where(eq(playersTable.id, p.id));
        }
      } else {

      // Did any losing participant get eliminated by this match? The
      // forward path bumps every winner's eliminationsCount once when at
      // least one losing player is eliminated, so mirror that going back.
      const eliminatedLoserIds = new Set<number>();
      for (let i = 0; i < loserParticipants.length; i++) {
        const lp = loserParticipants[i];
        const p = playerById.get(lp.playerId);
        if (!p) continue; // player deleted since — nothing to revert for them
        if (p.status === "ELIMINATED" && p.points + loserShares[i] > 0) eliminatedLoserIds.add(p.id);
      }
      const anyLoserWasEliminated = eliminatedLoserIds.size > 0;

      for (let i = 0; i < winnerParticipants.length; i++) {
        const wp = winnerParticipants[i];
        const p = playerById.get(wp.playerId);
        if (!p) continue;
        const share = winnerShares[i];
        const streak = await calcStreak(p.id);
        await tx.update(playersTable).set({
          elo:               Math.max(ELO_FLOOR, p.elo - match.eloChange),
          points:            Math.max(0, p.points - share),
          seasonWins:        Math.max(0, p.seasonWins - 1),
          seasonGamesPlayed: Math.max(0, p.seasonGamesPlayed - 1),
          careerWins:        Math.max(0, p.careerWins - 1),
          careerGamesPlayed: Math.max(0, p.careerGamesPlayed - 1),
          careerPoints:      p.careerPoints - share,
          currentWinStreak:  streak.winStreak,
          currentLossStreak: streak.lossStreak,
          ...(anyLoserWasEliminated ? { eliminationsCount: Math.max(0, p.eliminationsCount - 1) } : {}),
        }).where(eq(playersTable.id, p.id));
      }

      for (let i = 0; i < loserParticipants.length; i++) {
        const lp = loserParticipants[i];
        const p = playerById.get(lp.playerId);
        if (!p) continue;
        const restoredPoints = p.points + loserShares[i];
        const wasEliminated = eliminatedLoserIds.has(p.id);
        const streak = await calcStreak(p.id);
        await tx.update(playersTable).set({
          // The forward path clamps a loser's Elo loss at ELO_FLOOR, so a
          // participant already at (or pushed to) the floor had less than
          // the nominal `eloChange` actually taken from them — blindly
          // adding the full amount back would over-credit them. We can't
          // recover the exact pre-match value once it's been floor-clamped,
          // so leave them at the floor rather than risk crediting more than
          // they legitimately lost; otherwise the subtraction was never
          // clamped and reversing it is exact.
          elo:               p.elo > ELO_FLOOR ? p.elo + match.eloChange : ELO_FLOOR,
          points:            restoredPoints,
          seasonLosses:      Math.max(0, p.seasonLosses - 1),
          seasonGamesPlayed: Math.max(0, p.seasonGamesPlayed - 1),
          careerLosses:      Math.max(0, p.careerLosses - 1),
          careerGamesPlayed: Math.max(0, p.careerGamesPlayed - 1),
          careerPoints:      p.careerPoints + loserShares[i],
          currentWinStreak:  streak.winStreak,
          currentLossStreak: streak.lossStreak,
          ...(wasEliminated ? { status: "ACTIVE" } : {}),
          ...(wasEliminated ? { timesEliminated: Math.max(0, p.timesEliminated - 1) } : {}),
        }).where(eq(playersTable.id, p.id));
      }
      }
    } else {
      // ── Regular 1v1 match: revert the two recorded players ─────────────
      const [wStreak, lStreak] = await Promise.all([calcStreak(match.winnerId), calcStreak(match.loserId)]);

      // Did this match cause the loser's elimination?
      const restoredLoserPoints = loser.points + match.stake;
      const loserWasEliminated  = loser.status === "ELIMINATED" && restoredLoserPoints > 0;

      // Revert winner
      await tx.update(playersTable).set({
        elo:               Math.max(ELO_FLOOR, winner.elo - match.eloChange),
        points:            Math.max(0, winner.points - match.stake),
        seasonWins:        Math.max(0, winner.seasonWins - 1),
        seasonGamesPlayed: Math.max(0, winner.seasonGamesPlayed - 1),
        careerWins:        Math.max(0, winner.careerWins - 1),
        careerGamesPlayed: Math.max(0, winner.careerGamesPlayed - 1),
        careerPoints:      winner.careerPoints - match.stake,
        currentWinStreak:  wStreak.winStreak,
        currentLossStreak: wStreak.lossStreak,
        ...(loserWasEliminated ? { eliminationsCount: Math.max(0, winner.eliminationsCount - 1) } : {}),
      }).where(eq(playersTable.id, match.winnerId));

      // Revert loser — see the team-match branch above for why this isn't
      // always an exact `loser.elo + match.eloChange`.
      await tx.update(playersTable).set({
        elo:               loser.elo > ELO_FLOOR ? loser.elo + match.eloChange : ELO_FLOOR,
        points:            restoredLoserPoints,
        seasonLosses:      Math.max(0, loser.seasonLosses - 1),
        seasonGamesPlayed: Math.max(0, loser.seasonGamesPlayed - 1),
        careerLosses:      Math.max(0, loser.careerLosses - 1),
        careerGamesPlayed: Math.max(0, loser.careerGamesPlayed - 1),
        careerPoints:      loser.careerPoints + match.stake,
        currentWinStreak:  lStreak.winStreak,
        currentLossStreak: lStreak.lossStreak,
        ...(loserWasEliminated ? { status: "ACTIVE" } : {}),
        ...(loserWasEliminated ? { timesEliminated: Math.max(0, loser.timesEliminated - 1) } : {}),
      }).where(eq(playersTable.id, match.loserId));
    }

    // Decrement season match count
    await tx.update(seasonsTable).set({
      totalMatches: sql`GREATEST(0, ${seasonsTable.totalMatches} - 1)`,
    }).where(eq(seasonsTable.id, match.seasonId));
  });

  resetScoutingCache();
  invalidateProgressCache(participants.length > 0
    ? participants.map(p => p.playerId)
    : [match.winnerId, match.loserId]);

  void logAdminAction(req, "match.delete", "match", id, {
    winner: match.winnerName,
    loser: match.loserName,
    gameType: match.gameType,
    stake: match.stake,
    seasonId: match.seasonId,
    wasTeamMatch: participants.length > 0,
  });

  res.sendStatus(204);
});

export default router;
