// Grudge matches (Rivalries part 3). Rules in shared/darts-rules/grudge.ts. These never touch the
// matches table, league points or Elo: a grudge is called, accepted, played at the oche, reported by
// either player and confirmed by the other (or automatically after GRUDGE_CONFIRM_HOURS).
import { whenActive } from "./quiet-db";
import cron from "node-cron";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";
import { createNotification } from "./communityNotify";
import { postHighlight } from "./community-highlights-db";
import { ensureRivalSeries, grantRivalReward } from "./rival-series-db";
import { rivalRewardsOn } from "../shared/darts-rules/rival-series";
import {
  GRUDGE_ANSWER_DAYS, GRUDGE_CONFIRM_HOURS, GRUDGE_MIN_MEETINGS, GRUDGE_PLAY_DAYS, RP_LOSS, RP_WIN,
  grudgeGameName, grudgeNextStep, isGrudgeGame, rivalryPointsTable, type GrudgeStatus,
} from "../shared/darts-rules/grudge";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }

let ready: Promise<unknown> | null = null;
export const ensureGrudges = () => (ready ??= (async () => {
  await ensureRivalSeries();
  await db.execute(sql`CREATE TABLE IF NOT EXISTS grudge_matches (id SERIAL PRIMARY KEY, season_id INTEGER, challenger_id INTEGER NOT NULL, rival_id INTEGER NOT NULL,
    game TEXT NOT NULL, message TEXT, status TEXT NOT NULL DEFAULT 'pending', reported_by INTEGER, winner_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), accepted_at TIMESTAMPTZ, reported_at TIMESTAMPTZ, settled_at TIMESTAMPTZ)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS grudge_matches_players ON grudge_matches (challenger_id, rival_id, status)`);
})().catch(e => { ready = null; throw e; }));

const OPEN = ["pending", "accepted", "reported"];
const currentSeason = async () => (await rows(sql`SELECT id, name FROM seasons WHERE is_active = true AND COALESCE(league_type, 'singles') = 'singles' ORDER BY id DESC LIMIT 1`))[0] ?? null;
const names = async (ids: number[]) => new Map((await rows(sql`SELECT id, name FROM players WHERE id IN (${sql.join([...new Set(ids), 0].map(i => sql`${i}`), sql`, `)})`))
  .map(p => [Number(p.id), String(p.name)]));

/** Singles league meetings between two players (the same set Rivalries uses). */
async function meetings(a: number, b: number) {
  return Number((await rows(sql`SELECT COUNT(*)::int n FROM matches WHERE game_type !~* '^(team_|multi_killer$|killer_[0-9]+player$)'
    AND ((winner_id = ${a} AND loser_id = ${b}) OR (winner_id = ${b} AND loser_id = ${a}))`))[0].n);
}

const out = (g: any, nm: Map<number, string>, me: number | null) => ({
  id: Number(g.id), game: String(g.game), gameName: grudgeGameName(String(g.game)), message: g.message ?? null, status: g.status as GrudgeStatus,
  challengerId: Number(g.challenger_id), challenger: nm.get(Number(g.challenger_id)) ?? "?", rivalId: Number(g.rival_id), rival: nm.get(Number(g.rival_id)) ?? "?",
  winnerId: g.winner_id == null ? null : Number(g.winner_id), reportedBy: g.reported_by == null ? null : Number(g.reported_by),
  createdAt: g.created_at, reportedAt: g.reported_at, settledAt: g.settled_at,
  next: me ? grudgeNextStep({ status: g.status, challengerId: Number(g.challenger_id), rivalId: Number(g.rival_id), reportedBy: g.reported_by == null ? null : Number(g.reported_by) }, me) : null,
});

/** Confirm a reported result once: rewards, notifications, a moment. */
async function confirm(id: number, auto: boolean) {
  const g = (await rows(sql`UPDATE grudge_matches SET status = 'confirmed', settled_at = NOW() WHERE id = ${id} AND status = 'reported' RETURNING *`))[0];
  if (!g) return false;
  const w = Number(g.winner_id), l = w === Number(g.challenger_id) ? Number(g.rival_id) : Number(g.challenger_id);
  try {
    const nm = await names([w, l]);
    const won = Number((await rows(sql`SELECT COUNT(*)::int n FROM grudge_matches WHERE status = 'confirmed' AND winner_id = ${w}`))[0].n);
    for (const r of rivalRewardsOn("grudge", won)) await grantRivalReward(w, r);
    const rec = (await rows(sql`SELECT COUNT(*) FILTER (WHERE winner_id = ${w})::int w, COUNT(*) FILTER (WHERE winner_id = ${l})::int l FROM grudge_matches
      WHERE status = 'confirmed' AND ((challenger_id = ${w} AND rival_id = ${l}) OR (challenger_id = ${l} AND rival_id = ${w}))`))[0];
    const line = `${nm.get(w)} won a grudge match against ${nm.get(l)} at ${grudgeGameName(String(g.game))}. Grudge record ${rec.w}–${rec.l}.`;
    void createNotification({ playerId: w, type: "callout", actorId: l, entityId: id, entityType: "grudge", message: `Grudge settled${auto ? " (confirmed automatically)" : ""}: you beat ${nm.get(l)}. +${RP_WIN} Rivalry Points.` });
    void createNotification({ playerId: l, type: "callout", actorId: w, entityId: id, entityType: "grudge", message: `Grudge settled${auto ? " (confirmed automatically)" : ""}: ${nm.get(w)} won this one. +${RP_LOSS} Rivalry Point for turning up.` });
    await postHighlight({ key: `grudge:${id}`, kind: "grudge", playerId: w, players: [w, l], link: `/h2h?p1=${w}&p2=${l}`,
      title: "GRUDGE SETTLED", line, stat: Number(rec.w), statLabel: "grudge wins" });
  } catch (err) { logger.warn({ err }, "Grudge confirm extras failed (non-fatal)"); }
  return true;
}

/** Lapse stale calls, auto-confirm reported results nobody disputed. */
export async function tidyGrudges() {
  await ensureGrudges();
  await db.execute(sql`UPDATE grudge_matches SET status = 'expired', settled_at = NOW() WHERE status = 'pending' AND created_at < NOW() - (${GRUDGE_ANSWER_DAYS} || ' days')::interval`);
  await db.execute(sql`UPDATE grudge_matches SET status = 'expired', settled_at = NOW() WHERE status = 'accepted' AND accepted_at < NOW() - (${GRUDGE_PLAY_DAYS} || ' days')::interval`);
  const due = await rows(sql`SELECT id FROM grudge_matches WHERE status = 'reported' AND reported_at < NOW() - (${GRUDGE_CONFIRM_HOURS} || ' hours')::interval`);
  for (const d of due) await confirm(Number(d.id), true);
}

export function initializeGrudgeScheduler() {
  const tick = async () => { try { await tidyGrudges(); } catch (err) { logger.warn({ err }, "Grudge tidy failed"); } };
  cron.schedule("7,37 * * * *", whenActive("grudge", () => tick()));
  void tick();
}

/** Grudge state between two players: record, open grudge (if any) and the last few settled ones. */
export async function pairGrudges(a: number, b: number, me: number | null) {
  await ensureGrudges();
  const list = await rows(sql`SELECT * FROM grudge_matches WHERE ((challenger_id = ${a} AND rival_id = ${b}) OR (challenger_id = ${b} AND rival_id = ${a}))
    AND status IN ('pending', 'accepted', 'reported', 'confirmed') ORDER BY created_at DESC`);
  const nm = await names([a, b]);
  const done = list.filter(g => g.status === "confirmed");
  const open = list.find(g => OPEN.includes(g.status));
  const m = await meetings(a, b);
  return {
    aWins: done.filter(g => Number(g.winner_id) === a).length, bWins: done.filter(g => Number(g.winner_id) === b).length,
    open: open ? out(open, nm, me) : null, recent: done.slice(0, 5).map(g => out(g, nm, me)),
    canCall: m >= GRUDGE_MIN_MEETINGS && !open && me != null && (me === a || me === b), meetings: m, minMeetings: GRUDGE_MIN_MEETINGS,
  };
}

/** Everything waiting on me (to answer, report or confirm) plus my sent calls. */
export async function myGrudges(pid: number) {
  await ensureGrudges();
  const list = await rows(sql`SELECT * FROM grudge_matches WHERE (challenger_id = ${pid} OR rival_id = ${pid}) AND status IN ('pending', 'accepted', 'reported') ORDER BY created_at DESC`);
  const nm = await names(list.flatMap(g => [Number(g.challenger_id), Number(g.rival_id)]));
  // Rivalry unlock ladder progress for the hub.
  const owned = (await rows(sql`SELECT cosmetic_id FROM player_cosmetics WHERE player_id = ${pid} AND cosmetic_id LIKE '%-rv-%'`)).map(r => String(r.cosmetic_id));
  const grudgeWins = Number((await rows(sql`SELECT COUNT(*)::int n FROM grudge_matches WHERE status = 'confirmed' AND winner_id = ${pid}`))[0].n);
  const seriesWon = Number((await rows(sql`SELECT COUNT(*)::int n FROM rival_series WHERE status = 'won' AND winner_id = ${pid}`))[0].n);
  return { open: list.map(g => out(g, nm, pid)), owned, progress: { series: seriesWon, grudge: grudgeWins } };
}

/** This season's Rivalry Points table. */
export async function grudgeTable() {
  await ensureGrudges();
  const season = await currentSeason();
  if (!season) return { season: null, table: [] };
  const list = await rows(sql`SELECT challenger_id, rival_id, winner_id, status FROM grudge_matches WHERE season_id = ${season.id} AND status = 'confirmed'`);
  const t = rivalryPointsTable(list.map(g => ({ challengerId: Number(g.challenger_id), rivalId: Number(g.rival_id), winnerId: Number(g.winner_id), status: g.status })));
  const nm = await names(t.map(r => r.playerId));
  return { season: { id: Number(season.id), name: String(season.name) }, table: t.map(r => ({ ...r, name: nm.get(r.playerId) ?? "?" })) };
}

export async function callGrudge(pid: number, b: any) {
  await ensureGrudges();
  const rivalId = Number(b?.rivalId);
  if (!Number.isInteger(rivalId) || rivalId === pid) return { error: "Pick someone else" };
  if (!isGrudgeGame(b?.game)) return { error: "Pick a game" };
  const target = (await rows(sql`SELECT status, is_active FROM players WHERE id = ${rivalId}`))[0];
  if (!target || target.status === "INACTIVE" || target.is_active === false) return { error: "That player isn't active" };
  if ((await meetings(pid, rivalId)) < GRUDGE_MIN_MEETINGS) return { error: `You need ${GRUDGE_MIN_MEETINGS} league meetings first` };
  const open = await rows(sql`SELECT 1 FROM grudge_matches WHERE status IN ('pending', 'accepted', 'reported')
    AND ((challenger_id = ${pid} AND rival_id = ${rivalId}) OR (challenger_id = ${rivalId} AND rival_id = ${pid}))`);
  if (open.length) return { error: "There's already a grudge on between you" };
  const season = await currentSeason();
  const msg = typeof b?.message === "string" ? b.message.trim().slice(0, 100) || null : null;
  const id = Number((await rows(sql`INSERT INTO grudge_matches (season_id, challenger_id, rival_id, game, message)
    VALUES (${season?.id ?? null}, ${pid}, ${rivalId}, ${b.game}, ${msg}) RETURNING id`))[0].id);
  const nm = await names([pid]);
  void createNotification({ playerId: rivalId, type: "callout", actorId: pid, entityId: id, entityType: "grudge",
    message: `${nm.get(pid)} has called you out for a grudge match at ${grudgeGameName(b.game)}.${msg ? ` "${msg}"` : ""} Rivalry points only, no league points.` });
  return { id };
}

type Act = "accept" | "decline" | "report" | "confirm" | "dispute";
export async function actOnGrudge(pid: number, id: number, act: Act, b: any) {
  await ensureGrudges();
  const g = (await rows(sql`SELECT * FROM grudge_matches WHERE id = ${id}`))[0];
  if (!g) return { error: "Not found" };
  const c = Number(g.challenger_id), r = Number(g.rival_id), other = pid === c ? r : c;
  if (pid !== c && pid !== r) return { error: "Not your grudge" };
  const step = grudgeNextStep({ status: g.status, challengerId: c, rivalId: r, reportedBy: g.reported_by == null ? null : Number(g.reported_by) }, pid);
  const nm = await names([pid]);
  const tell = (message: string) => void createNotification({ playerId: other, type: "callout", actorId: pid, entityId: id, entityType: "grudge", message });
  const upd = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows.length > 0;
  switch (act) {
    case "accept": case "decline":
      if (step !== "answer") return { error: "Not yours to answer" };
      if (!(await upd(act === "accept"
        ? sql`UPDATE grudge_matches SET status = 'accepted', accepted_at = NOW() WHERE id = ${id} AND status = 'pending' RETURNING id`
        : sql`UPDATE grudge_matches SET status = 'declined', settled_at = NOW() WHERE id = ${id} AND status = 'pending' RETURNING id`))) return { error: "Already answered" };
      tell(act === "accept" ? `${nm.get(pid)} accepted your grudge match. Play it, then either of you can report the result.` : `${nm.get(pid)} turned down your grudge match.`);
      return { ok: true };
    case "report": {
      if (step !== "report") return { error: "Can't report this one" };
      const winnerId = Number(b?.winnerId);
      if (winnerId !== c && winnerId !== r) return { error: "Pick the winner" };
      if (!(await upd(sql`UPDATE grudge_matches SET status = 'reported', reported_by = ${pid}, winner_id = ${winnerId}, reported_at = NOW()
        WHERE id = ${id} AND status = 'accepted' RETURNING id`))) return { error: "Already reported" };
      tell(`${nm.get(pid)} reported the grudge match: ${winnerId === pid ? "they won" : "you won"}. Confirm or dispute it within ${GRUDGE_CONFIRM_HOURS} hours.`);
      return { ok: true };
    }
    case "confirm":
      if (step !== "confirm") return { error: "Nothing to confirm" };
      return (await confirm(id, false)) ? { ok: true } : { error: "Already settled" };
    case "dispute":
      if (step !== "confirm") return { error: "Nothing to dispute" };
      // A dispute sends it back to be reported again rather than voiding it: the game still happened.
      if (!(await upd(sql`UPDATE grudge_matches SET status = 'accepted', reported_by = NULL, winner_id = NULL, reported_at = NULL
        WHERE id = ${id} AND status = 'reported' RETURNING id`))) return { error: "Already settled" };
      tell(`${nm.get(pid)} disputed the grudge result. Sort it out and report it again.`);
      return { ok: true };
  }
}
