import { whenActive } from "./quiet-db";
import { titleAdjustments } from "./late-joiners";
import cron from "node-cron";
import { randomUUID } from "node:crypto";
import { db } from "@workspace/db";
import { playersTable, seasonsTable, seasonStandingsTable, playerCosmeticsTable } from "@workspace/db";
import type { LeagueType } from "@workspace/db";
import { eq, and, desc, sql } from "drizzle-orm";
import { logger } from "./logger";
import { checkSeasonAchievements } from "./achievements";
import { scheduleSync as scheduleAchievementsV2Sync } from "./achievements-v2/live.ts";
import { drawDoublesTeams } from "./doublesDraw";
import { decideSinglesChampion, finalStandingsOrder } from "./singles-champion";
import { createNotification } from "../services/notificationService";
import { createSeasonLaunchInterviews } from "./interviewDeskService";
import {
  londonMonthKey,
  londonSeasonName,
  manualResetTiming,
  monthlyRolloverTiming,
  type SeasonResetTiming,
} from "./season-calendar";
import { shouldUseTeamLeadershipName } from "./shift-wars-season-name";

/**
 * Guards a single league's reset sequence against a second concurrent
 * trigger — a manual admin "reset now" racing the scheduled daily cron, or
 * a double click — from both running the whole check-then-act sequence at
 * once (see add_season_reset_lock.ts for the full rationale). Resets are
 * bounded, synchronous-ish work, so a flat staleness timeout is enough —
 * nothing like the admin build lock's unbounded, simulation-count-scaled
 * builds, which needed a heartbeat instead.
 */
const SEASON_RESET_LOCK_STALE_MS = 5 * 60 * 1000;
const DOUBLES_DRAW_RETRY_MS = 5 * 60 * 1000;
const doublesDrawLastAttempt = new Map<number, number>();
const automationStatus: { lastCheckedAt: string | null; lastSucceededAt: string | null; lastError: string | null } = {
  lastCheckedAt: null,
  lastSucceededAt: null,
  lastError: null,
};

export function getSeasonAutomationStatus() {
  return { ...automationStatus };
}

export class SeasonResetLockedError extends Error {
  constructor(leagueType: LeagueType) {
    super(`A ${leagueType} season reset is already in progress — try again shortly`);
    this.name = "SeasonResetLockedError";
  }
}

async function claimSeasonResetLock(leagueType: LeagueType, holder: string, now: Date): Promise<boolean> {
  try {
    const staleCutoff = new Date(now.getTime() - SEASON_RESET_LOCK_STALE_MS);
    const result = await db.execute(sql`
      INSERT INTO season_reset_lock (league_type, locked_by, locked_at)
      VALUES (${leagueType}, ${holder}, ${now})
      ON CONFLICT (league_type) DO UPDATE
      SET locked_by = EXCLUDED.locked_by, locked_at = EXCLUDED.locked_at
      WHERE season_reset_lock.locked_at IS NULL OR season_reset_lock.locked_at < ${staleCutoff}
    `);
    return (result.rowCount ?? 0) > 0;
  } catch (err) {
    logger.error({ err, leagueType }, "seasonReset: claimSeasonResetLock failed, refusing to reset");
    return false;
  }
}

async function releaseSeasonResetLock(leagueType: LeagueType, holder: string): Promise<void> {
  try {
    await db.execute(sql`
      UPDATE season_reset_lock SET locked_by = NULL, locked_at = NULL
      WHERE league_type = ${leagueType} AND locked_by = ${holder}
    `);
  } catch (err) {
    logger.error({ err, leagueType }, "seasonReset: releaseSeasonResetLock failed");
  }
}

function newSeasonName(overrideName: string | undefined, timing: SeasonResetTiming): { name: string; startDate: string } {
  return {
    name: overrideName ?? londonSeasonName(timing.now),
    startDate: timing.startDate,
  };
}

// ── Singles ──────────────────────────────────────────────────────────────
// The original season reset: standings snapshot, season achievements,
// crown the champion, reset all players to 25pts, open a new season. Scoped
// to league_type='singles' — Doubles and Shift Wars each have their own
// independent lifecycle below, and no longer ride along with this one (see
// db/migrations/add_season_league_type.ts for why that used to be a bug).
export async function performSeasonReset(
  overrideName?: string,
  timing: SeasonResetTiming = manualResetTiming(),
): Promise<typeof seasonsTable.$inferSelect> {
  const lockHolder = randomUUID();
  if (!(await claimSeasonResetLock("singles", lockHolder, timing.now))) {
    throw new SeasonResetLockedError("singles");
  }
  try {
    return await performSeasonResetLocked(overrideName, timing);
  } finally {
    await releaseSeasonResetLock("singles", lockHolder);
  }
}

async function performSeasonResetLocked(
  overrideName: string | undefined,
  timing: SeasonResetTiming,
): Promise<typeof seasonsTable.$inferSelect> {
  const [currentSeason] = await db
    .select()
    .from(seasonsTable)
    .where(and(eq(seasonsTable.isActive, true), eq(seasonsTable.leagueType, "singles")))
    .limit(1);

  if (currentSeason) {
    const players = await db.select().from(playersTable).where(eq(playersTable.isActive, true));
    // Only players who played at least one match this season get a place in
    // the final table (and can be champion); see finalStandingsOrder().
    // Cross-check against match rows: anyone with a league match tagged to this
    // season, or played since it started, counts as having played.
    const playedRows = (await db.execute(sql`
      SELECT DISTINCT pid FROM (
        SELECT winner_id AS pid FROM matches WHERE season_id = ${currentSeason.id} OR (${currentSeason.startDate}::date IS NOT NULL AND played_at >= ${currentSeason.startDate}::date)
        UNION SELECT loser_id FROM matches WHERE season_id = ${currentSeason.id} OR (${currentSeason.startDate}::date IS NOT NULL AND played_at >= ${currentSeason.startDate}::date)
      ) x WHERE pid IS NOT NULL`)).rows as { pid: number }[];
    const sorted = finalStandingsOrder(players, new Set(playedRows.map(r => Number(r.pid))));
    // Late joiners (lib/late-joiners.ts) can't be champion, and points anyone won or lost against them
    // don't count in the title race: contenders are judged on those "title points".
    const { late, adj } = await titleAdjustments(currentSeason.id).catch(() => ({ late: new Set<number>(), adj: new Map<number, number>() }));
    const contenders = sorted
      .filter(p => !late.has(p.id))
      .map(p => ({ ...p, points: p.points - (adj.get(p.id) ?? 0) }))
      .filter(p => p.status === "ACTIVE" || (adj.has(p.id) && p.points > 0));

    // currentSeason.championId is only ever set here by the playoff-match
    // admin flow (POST/PATCH /api/seasons/:id/playoff) resolving an earlier
    // tie — decideSinglesChampion() honors that recorded result instead of
    // re-deriving one, and never lets Elo silently settle a tie on points.
    const decision = decideSinglesChampion(contenders, currentSeason.championId);

    if (decision.kind === "tied") {
      // The rules require a one-off no-stake tiebreaker for a tied Singles
      // championship. Hold the season open and flag it for an admin to
      // resolve via the existing playoff-match flow instead of crowning
      // anyone. Re-checked on every reset attempt (daily cron + manual
      // "reset now"), so this clears itself the moment either a recorded
      // tiebreak or further real matches break the tie.
      if (!currentSeason.playoffPending) {
        await db.update(seasonsTable).set({ playoffPending: true }).where(eq(seasonsTable.id, currentSeason.id));
        logger.warn(
          { seasonId: currentSeason.id, tied: decision.tied.map(p => p.name), points: decision.points },
          "Singles season tied for first place — holding season open pending tiebreak (resolve via admin season editor)"
        );
      }
      return currentSeason;
    }

    const champion = decision.kind === "champion" ? decision.player : null;

    // Save standings snapshot. ON CONFLICT DO NOTHING against the unique
    // (season_id, player_id) index (add_season_standings_unique.ts) is
    // defense in depth on top of the reset lock above — belt and braces
    // against this exact loop ever recording the same player twice for one
    // season, which is precisely what the sweep report flagged.
    // Only players who actually played (or the champion) go in the final table: a player
    // with 0 games isn't part of that season's story.
    const finalTable = sorted.filter(p => p.seasonWins + p.seasonLosses > 0 || (champion && p.id === champion.id));
    for (let i = 0; i < finalTable.length; i++) {
      const p = finalTable[i];
      await db.insert(seasonStandingsTable).values({
        seasonId: currentSeason.id,
        playerId: p.id,
        position: i + 1,
        wins: p.seasonWins,
        losses: p.seasonLosses,
        points: p.points,
        elo: p.elo,
        isChampion: champion ? p.id === champion.id : false,
      }).onConflictDoNothing();
    }

    // Grant season achievements
    await checkSeasonAchievements(currentSeason.id, sorted, champion?.id ?? null);
    scheduleAchievementsV2Sync(); // season feats and goals settle when a season finishes

    // Auto-grant the season-champion-exclusive "League Champion" name style
    // (see services/cosmetics-service.ts's CHAMPION_EXCLUSIVES) — a
    // purchasable=false cosmetic that only ever comes from actually being
    // crowned. onConflictDoNothing so a repeat champion (or a retried
    // reset) never errors on already owning it. Wrapped so a failure here
    // never blocks the actual season close, same reasoning as the Shift
    // Wars history snapshot below being non-fatal.
    if (champion) {
      try {
        await db.insert(playerCosmeticsTable)
          .values({ playerId: champion.id, cosmeticId: "name-crowned" })
          .onConflictDoNothing();
      } catch (err) {
        logger.error({ err, championId: champion.id }, "Failed to grant season-champion cosmetic");
      }
    }

    // Close the season, then fall through to the same
    // reset-players-and-open-new-season transaction used below regardless
    // of whether there was a previous season to close.
    await db.update(seasonsTable).set({
      isActive: false,
      endDate: timing.endDate,
      // Prefer a champion already recorded on the season row (set via the
      // playoff-match flow) over `champion` being null here — that only
      // happens if the recorded champion has since left the active roster,
      // and their playoff win shouldn't be erased by that.
      championId: champion?.id ?? currentSeason.championId ?? null,
      championName: champion?.name ?? currentSeason.championName ?? null,
    }).where(eq(seasonsTable.id, currentSeason.id));

    // Being crowned champion previously only ever showed up as a cosmetic
    // grant (the "name-crowned" style above) that a player would only ever
    // notice by happening to check Account → Cosmetics — there was no
    // notification of any kind, for the champion or anyone else, when a
    // season actually closed. Covers both ways a champion gets decided: the
    // tie-free case resolved right above (`champion`), and a tied season
    // resolved earlier via the admin playoff flow (`currentSeason.championId`,
    // which is why the fallback below matches the one used for the DB write
    // just above it. This is a rare (once-per-season), genuinely big deal
    // moment, worth a real push rather than folding into "just another
    // achievement" — wrapped so a failure here can never block the actual
    // season close.
    try {
      const finalChampionId   = champion?.id ?? currentSeason.championId ?? null;
      const finalChampionName = champion?.name ?? currentSeason.championName ?? null;

      if (finalChampionId && finalChampionName) {
        void createNotification({
          playerId: finalChampionId,
          type: "achievement_unlocked",
          title: "🏆 Season Champion!",
          body: `You're the ${currentSeason.name} champion! The exclusive crowned name style is yours.`,
          data: { seasonId: currentSeason.id, seasonName: currentSeason.name },
        }).catch(err => logger.error({ err }, "Failed to notify season champion"));

        for (const p of players) {
          if (p.id === finalChampionId) continue;
          void createNotification({
            playerId: p.id,
            type: "announcement",
            title: "🏆 New Season Champion",
            body: `${finalChampionName} is crowned champion of the ${currentSeason.name} season!`,
            data: { seasonId: currentSeason.id, championId: finalChampionId },
          }).catch(err => logger.error({ err }, "Failed to broadcast season champion announcement"));
        }
      }
    } catch (err) {
      logger.error({ err, seasonId: currentSeason.id }, "Failed to send season champion notifications");
    }

    logger.info({ seasonId: currentSeason.id, champion: champion?.name }, "Singles season closed");
  }

  // Reset every active player and open the new season as one transaction —
  // a crash partway through used to be able to leave the league with
  // players reset but no new season to play into, or vice versa. (The
  // season-close update above, and the achievement grants before it, stay
  // outside this transaction — achievements.ts writes through its own
  // module-level db handle, not easily threaded through a tx — but both run
  // before this point, so a failure there simply leaves the old season
  // still open and this whole call retryable, never a half-reset roster.)
  const newSeason = await db.transaction(async (tx) => {
    await tx.update(playersTable)
      .set({
        points: 25,
        peakPoints: 25,
        seasonWins: 0,
        seasonLosses: 0,
        seasonGamesPlayed: 0,
        // currentWinStreak/currentLossStreak are deliberately NOT reset here
        // — unlike points and seasonWins/Losses, a streak is "consecutive
        // results since my last loss/win", not a per-season tally, so it
        // shouldn't break just because the calendar rolled over. Matches.ts
        // and team-matches.ts already zero the loser's streak (and bump the
        // winner's) on every real match — that's the only thing that should
        // ever end a streak. This used to reset both to 0 here too, which
        // silently wiped a live streak on the season boundary even though
        // no actual match was lost — e.g. a player who won their last 3
        // games of one season and their first 5 of the next showed a "3W"
        // streak instead of 8, since the reset zeroed the counter in between.
        status: "ACTIVE",
      })
      .where(eq(playersTable.isActive, true));

    const { name, startDate } = newSeasonName(overrideName, timing);
    const [inserted] = await tx.insert(seasonsTable).values({
      name, startDate, isActive: true, leagueType: "singles",
    }).returning();
    return inserted;
  });

  if (currentSeason) {
    try {
      const batch = await createSeasonLaunchInterviews({
        previousSeasonId: currentSeason.id,
        previousSeasonName: currentSeason.name,
        currentSeasonId: newSeason.id,
        currentSeasonName: newSeason.name,
      });
      logger.info({ newSeasonId: newSeason.id, ...batch }, "Season Launch interview invitations prepared");
    } catch (err) {
      // The league reset is already complete at this point. A presentation
      // extra must never turn a successful reset into a misleading 500.
      logger.error({ err, newSeasonId: newSeason.id }, "Season Launch interview batch failed");
    }
  }

  logger.info({ newSeasonId: newSeason.id, name: newSeason.name }, "New singles season started");
  return newSeason;
}

// ── Doubles Event ────────────────────────────────────────────────────────
// Its own independent monthly league: close out the current doubles season
// (the team with the most points is champion — there's no single "player"
// champion here, so championId stays null and championName carries the
// team name), then open a new one and draw fresh random pairs for it.
export async function performDoublesSeasonReset(
  overrideName?: string,
  timing: SeasonResetTiming = manualResetTiming(),
): Promise<typeof seasonsTable.$inferSelect> {
  const lockHolder = randomUUID();
  if (!(await claimSeasonResetLock("doubles", lockHolder, timing.now))) {
    throw new SeasonResetLockedError("doubles");
  }
  try {
    return await performDoublesSeasonResetLocked(overrideName, timing);
  } finally {
    await releaseSeasonResetLock("doubles", lockHolder);
  }
}

async function performDoublesSeasonResetLocked(
  overrideName: string | undefined,
  timing: SeasonResetTiming,
): Promise<typeof seasonsTable.$inferSelect> {
  const [currentSeason] = await db
    .select()
    .from(seasonsTable)
    .where(and(eq(seasonsTable.isActive, true), eq(seasonsTable.leagueType, "doubles")))
    .limit(1);

  let closedChampionName: string | null = null;
  if (currentSeason) {
    const teams = (await db.execute(sql`
      SELECT team_name, points, elo FROM doubles_teams
      WHERE season_id = ${currentSeason.id}
      ORDER BY points DESC, elo DESC
      LIMIT 1
    `)).rows as { team_name: string }[];
    closedChampionName = teams[0]?.team_name ?? null;
  }

  // Close the old season (if any) and open the new one together — a crash
  // between the two used to be able to leave the league with no active
  // doubles season at all.
  const { name, startDate } = newSeasonName(overrideName, timing);
  const newSeason = await db.transaction(async (tx) => {
    if (currentSeason) {
      await tx.update(seasonsTable).set({
        isActive: false,
        endDate: timing.endDate,
        championName: closedChampionName,
      }).where(eq(seasonsTable.id, currentSeason.id));
    }
    const [inserted] = await tx.insert(seasonsTable).values({
      name, startDate, isActive: true, leagueType: "doubles",
    }).returning();
    return inserted;
  });

  if (currentSeason) {
    logger.info({ seasonId: currentSeason.id, champion: closedChampionName }, "Doubles Event season closed");
  }

  try {
    const draw = await drawDoublesTeams(newSeason.id);
    if (draw.ok) {
      logger.info(
        { seasonId: newSeason.id, teams: draw.teams.length, defendingPairKept: draw.defendingPairKept },
        "Doubles Event drawn for new season",
      );
    } else {
      logger.warn({ seasonId: newSeason.id, error: draw.error }, "Doubles Event draw skipped");
    }
  } catch (err) {
    logger.error({ err, seasonId: newSeason.id }, "Doubles Event draw failed");
  }

  logger.info({ newSeasonId: newSeason.id, name: newSeason.name }, "New Doubles Event season started");
  return newSeason;
}

// ── Shift Wars ───────────────────────────────────────────────────────────
// Its own independent monthly league: snapshot the 3 departments' standing
// into shift_wars_season_history before wiping it, then reset every team's
// points/record back to its configured starting_points. The roster and
// teams themselves are permanent and never touched here.
export async function performShiftWarsSeasonReset(
  overrideName?: string,
  timing: SeasonResetTiming = manualResetTiming(),
): Promise<typeof seasonsTable.$inferSelect> {
  const lockHolder = randomUUID();
  if (!(await claimSeasonResetLock("shift_wars", lockHolder, timing.now))) {
    throw new SeasonResetLockedError("shift_wars");
  }
  try {
    return await performShiftWarsSeasonResetLocked(overrideName, timing);
  } finally {
    await releaseSeasonResetLock("shift_wars", lockHolder);
  }
}

async function performShiftWarsSeasonResetLocked(
  overrideName: string | undefined,
  timing: SeasonResetTiming,
): Promise<typeof seasonsTable.$inferSelect> {
  const [currentSeason] = await db
    .select()
    .from(seasonsTable)
    .where(and(eq(seasonsTable.isActive, true), eq(seasonsTable.leagueType, "shift_wars")))
    .limit(1);

  const { name, startDate } = newSeasonName(overrideName, timing);
  const newSeason = await db.transaction(async tx => {
    if (currentSeason) {
      const swRows = (await tx.execute(sql`
        SELECT * FROM shift_wars_teams ORDER BY points DESC, name ASC
      `)).rows as any[];
      const topPoints = swRows[0]?.points;
      const champion = swRows[0]?.name ?? null;

      // Remove any partial snapshot left by an older pre-transaction reset,
      // then recreate the final table inside this transaction.
      await tx.execute(sql`DELETE FROM shift_wars_season_history WHERE season_id = ${currentSeason.id}`);
      for (const team of swRows) {
        await tx.execute(sql`
          INSERT INTO shift_wars_season_history (season_id, team_id, team_name, points, wins, losses, is_champion)
          VALUES (${currentSeason.id}, ${team.id}, ${team.name}, ${team.points}, ${team.wins}, ${team.losses}, ${team.points === topPoints})
        `);
      }

      await tx.update(seasonsTable).set({
        isActive: false,
        endDate: timing.endDate,
        championName: champion,
      }).where(eq(seasonsTable.id, currentSeason.id));
    }

    const [inserted] = await tx.insert(seasonsTable).values({
      name, startDate, isActive: true, leagueType: "shift_wars",
    }).returning();

    // Team names are historical data too. Apply the agreed department rename
    // only when the new season starts on or after 1 November 2026, after the
    // outgoing season has been snapshotted above. Earlier season results and
    // standings therefore retain "Team Shift Leader".
    if (shouldUseTeamLeadershipName(startDate)) {
      await tx.execute(sql`
        UPDATE shift_wars_teams
        SET name = 'Team Leadership'
        WHERE name = 'Team Shift Leader'
      `);
    }

    await tx.execute(sql`
      UPDATE shift_wars_teams SET
        points      = starting_points,
        peak_points = starting_points,
        wins        = 0,
        losses      = 0
    `);

    return inserted;
  });

  if (currentSeason) {
    logger.info({ seasonId: currentSeason.id }, "Shift Wars season history snapshot saved");
  }
  logger.info("Shift Wars points reset for new season");

  logger.info({ newSeasonId: newSeason.id, name: newSeason.name }, "New Shift Wars season started");
  return newSeason;
}

// ── Auto-reset, checked independently per league ────────────────────────
// Each league only resets when ITS OWN active season has rolled into a new
// calendar month — Doubles or Shift Wars starting mid-August no longer
// forces (or gets forced by) a Singles reset on September 1st just because
// they used to share one row.
async function ensureDoublesSeasonDrawn(
  season: typeof seasonsTable.$inferSelect,
  now: Date,
): Promise<void> {
  const existing = (await db.execute(sql`
    SELECT id FROM doubles_teams WHERE season_id = ${season.id} LIMIT 1
  `)).rows;
  if (existing.length > 0) {
    doublesDrawLastAttempt.delete(season.id);
    return;
  }

  // TKDL LIVE also performs the season-readiness check while looking for a
  // new Edition. If a draw cannot yet run (for example fewer than two active
  // players), avoid turning its minute poll into a minute-by-minute draw and
  // log retry. A normal rollover still attempts immediately.
  const lastAttempt = doublesDrawLastAttempt.get(season.id) ?? 0;
  if (now.getTime() - lastAttempt < DOUBLES_DRAW_RETRY_MS) return;
  doublesDrawLastAttempt.set(season.id, now.getTime());

  // Use the same cross-process lock as a reset. Startup, the broadcast
  // builder and the scheduled check can all notice an empty season at once;
  // only one of them should actually create the pairings.
  const lockHolder = randomUUID();
  if (!(await claimSeasonResetLock("doubles", lockHolder, now))) {
    logger.info({ seasonId: season.id }, "Doubles draw recovery deferred — another season task is running");
    return;
  }

  try {
    const recheck = (await db.execute(sql`
      SELECT id FROM doubles_teams WHERE season_id = ${season.id} LIMIT 1
    `)).rows;
    if (recheck.length > 0) return;

    const draw = await drawDoublesTeams(season.id);
    if (draw.ok) {
      logger.info({ seasonId: season.id, teams: draw.teams.length }, "Doubles waiting season automatically drawn");
    } else {
      logger.warn({ seasonId: season.id, error: draw.error }, "Doubles waiting season is not ready to draw yet");
    }
  } catch (err) {
    logger.error({ err, seasonId: season.id }, "Doubles automatic draw recovery failed");
  } finally {
    await releaseSeasonResetLock("doubles", lockHolder);
  }
}

async function maybeAutoResetLeague(
  leagueType: LeagueType,
  resetFn: (timing: SeasonResetTiming) => Promise<typeof seasonsTable.$inferSelect>,
  now: Date,
  ensureReady?: (season: typeof seasonsTable.$inferSelect, now: Date) => Promise<void>,
): Promise<void> {
  const [current] = await db
    .select()
    .from(seasonsTable)
    .where(and(eq(seasonsTable.isActive, true), eq(seasonsTable.leagueType, leagueType)))
    .orderBy(desc(seasonsTable.id))
    .limit(1);

  if (!current) {
    logger.info({ leagueType }, "No active season found — creating the current month's season automatically");
    const created = await resetFn(monthlyRolloverTiming(now));
    await ensureReady?.(created, now);
    return;
  }

  // startDate is a calendar date, so compare its YYYY-MM portion directly.
  // Parsing it through Date would move it between dates in some server
  // time zones around midnight.
  const sameMonth = current.startDate.slice(0, 7) === londonMonthKey(now);

  if (!sameMonth) {
    logger.info({ leagueType, currentSeasonId: current.id }, "Auto season reset triggered (new month)");
    try {
      const created = await resetFn(monthlyRolloverTiming(now));
      await ensureReady?.(created, now);
    } catch (err) {
      if (err instanceof SeasonResetLockedError) {
        // Expected, not a failure: something else (a manual admin reset, or
        // another instance of this same scheduled check) is already
        // resetting this league. Whatever's holding the lock will finish
        // the job; tomorrow's check confirms it did.
        logger.info({ leagueType }, "Auto season reset skipped — a reset for this league is already in progress");
        return;
      }
      throw err;
    }
    return;
  }

  await ensureReady?.(current, now);
}

export async function maybeAutoResetLeagueSeasons(now = new Date()): Promise<void> {
  automationStatus.lastCheckedAt = new Date().toISOString();
  try {
    await maybeAutoResetLeague("singles", timing => performSeasonReset(undefined, timing), now);
    await maybeAutoResetLeague(
      "doubles",
      timing => performDoublesSeasonReset(undefined, timing),
      now,
      ensureDoublesSeasonDrawn,
    );
    await maybeAutoResetLeague("shift_wars", timing => performShiftWarsSeasonReset(undefined, timing), now);
    automationStatus.lastSucceededAt = new Date().toISOString();
    automationStatus.lastError = null;
  } catch (error) {
    automationStatus.lastError = error instanceof Error ? error.message : String(error);
    throw error;
  }
}

// ── Scheduled auto-reset ─────────────────────────────────────────────────
// maybeAutoResetLeagueSeasons() used to only run at server startup, which
// meant a month could roll over with no reset (and, for Shift Wars, no
// history snapshot) if the server just stayed up the whole time — the same
// class of bug fixed for the featured card shop in
// featured-card-shop-service.ts. This runs the same check daily so a new
// month is always caught within a day of it starting, regardless of
// deploys/restarts. Each per-league check is already idempotent (it only
// resets when the active season's start month differs from the current
// month), so a daily cadence is safe to run indefinitely.
export function initializeSeasonResetScheduler(): void {
  try {
    // Run at league midnight when the service is awake.
    cron.schedule("0 0 * * *", async () => {
      try {
        await maybeAutoResetLeagueSeasons();
        logger.info("Season auto-reset: midnight check complete");
      } catch (error) {
        logger.error({ error }, "Season auto-reset: midnight check failed");
      }
    }, {
      runOnInit: false,
      timezone: "Europe/London",
    });

    // A failed midnight database call should not leave the old season open
    // for a whole day. This cheap idempotent check also handles a free Render
    // instance that wakes later in the morning: three indexed season reads
    // per hour are negligible, and only a stale month performs writes.
    // Only while the app is in use (lib/quiet-db.ts); a skipped check runs when the next person arrives.
    cron.schedule("5 * * * *", whenActive("season-reset-recovery", async () => {
      try {
        await maybeAutoResetLeagueSeasons();
      } catch (error) {
        logger.error({ error }, "Season auto-reset: hourly recovery check failed");
      }
    }), {
      runOnInit: false,
      timezone: "Europe/London",
    });

    logger.info("Season auto-reset scheduler initialized (midnight + hourly recovery, Europe/London)");
  } catch (error) {
    logger.error({ error }, "Failed to initialize season auto-reset scheduler");
  }
}
