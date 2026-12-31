import { Router, type IRouter, type Request, type Response } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { createNotification } from "../services/notificationService";
import { getSetting, setSetting } from "../lib/settingsService";
import { getDefaultLeagueId } from "../lib/currentLeague";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { applyVisit, average, matchStats, newState, shadowDartsOf, undoLast, type OnlineSettings, type OnlineState } from "../lib/online-x01";
import { ensureShadowGameDarts } from "../lib/shadow-practice-rows";
import { saveOnline } from "../lib/game-log-db";
import { logger } from "../lib/logger";
import { applyCricketVisit, cricketMatchStats, mpr, newCricketState, undoCricket, type CricketDart, type CricketSettings, type CricketState } from "../lib/online-cricket";

/**
 * Online matches: two logged-in players on their own devices. Each types their own visits; the server keeps the
 * match (lib/online-x01.ts) and pushes every change to both screens over a server-sent event stream.
 * Video doesn't come through here: the two devices connect to each other directly (WebRTC), and this server only
 * passes the short "how to reach me" messages between them (signal). Friendlies for now; league results later.
 */
const router: IRouter = Router();

let ensured: Promise<void> | null = null;
function ensureTables(): Promise<void> {
  ensured ??= db.execute(sql`
    CREATE TABLE IF NOT EXISTS online_matches (
      id          SERIAL PRIMARY KEY,
      code        TEXT NOT NULL UNIQUE,
      p1_id       INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      p2_id       INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      settings    JSONB NOT NULL,
      status      TEXT NOT NULL DEFAULT 'waiting',
      state       JSONB NOT NULL,
      version     INTEGER NOT NULL DEFAULT 1,
      winner_id   INTEGER,
      cam_keys    JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`).then(() => db.execute(sql`ALTER TABLE online_matches ADD COLUMN IF NOT EXISTS cam_keys JSONB NOT NULL DEFAULT '{}'::jsonb`))
    // Open games (quick join): no opponent until someone joins with the code or from the waiting list.
    .then(() => db.execute(sql`ALTER TABLE online_matches ALTER COLUMN p2_id DROP NOT NULL`))
    // League matches: both players confirm at the end, then it's submitted as a normal league match.
    .then(() => db.execute(sql`ALTER TABLE online_matches ADD COLUMN IF NOT EXISTS confirms JSONB NOT NULL DEFAULT '{}'::jsonb`))
    .then(() => db.execute(sql`ALTER TABLE online_matches ADD COLUMN IF NOT EXISTS league_match_id INTEGER`))
    .then(() => db.execute(sql`ALTER TABLE online_matches ADD COLUMN IF NOT EXISTS league_note TEXT`))
    .then(() => undefined).catch(e => { ensured = null; throw e; });
  return ensured;
}

/** X01 matches have no `game` (older rows too); Cricket matches say game: "cricket" (lib/online-cricket.ts). */
type AnySettings = OnlineSettings & { game?: "x01" | "cricket" };
const isCricket = (s: AnySettings) => s.game === "cricket";
type Row = { id: number; code: string; p1_id: number; p2_id: number | null; settings: AnySettings; status: string; state: OnlineState; version: number; winner_id: number | null;
  cam_keys: Record<string, string>; confirms: Record<string, "yes" | "no">; league_match_id: number | null; league_note: string | null; created_at: string; updated_at: string };

const me = (req: Request): number | null => { const id = Number((req.session as { playerId?: number } | undefined)?.playerId); return Number.isInteger(id) && id > 0 ? id : null; };
const isAdmin = (req: Request) => !!(req.session as { isAdmin?: boolean } | undefined)?.isAdmin;

/** Who can use online play: everyone once the switch is live, admins in preview, and the testers the admin picks. */
async function testers(): Promise<number[]> {
  const v = await getSetting(await getDefaultLeagueId(), "online_play_testers").catch(() => null);
  return (v ?? "").split(",").map(Number).filter(n => Number.isInteger(n) && n > 0);
}
async function allowed(req: Request): Promise<boolean> {
  if (await isFeatureAvailable(FEATURES.ONLINE_PLAY, isAdmin(req))) return true;
  const id = me(req);
  return !!id && (await testers()).includes(id);
}

// ── Live updates: one stream per open screen, keyed by match ──
/** One open screen: a player's scoring device, or a phone used only as their board camera. */
type Listener = { res: Response; playerId: number; cid: string; role: "player" | "camera"; camOn: boolean };
const listeners = new Map<number, Set<Listener>>();
function send(l: Listener, event: string, data: unknown) {
  l.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  (l.res as unknown as { flush?: () => void }).flush?.();
}
function broadcast(matchId: number, event: string, data: unknown, onlyTo?: number, onlyCid?: string) {
  for (const l of listeners.get(matchId) ?? []) {
    if (onlyTo !== undefined && l.playerId !== onlyTo) continue;
    if (onlyCid !== undefined && l.cid !== onlyCid) continue;
    try { send(l, event, data); } catch { /* closed */ }
  }
}
function presence(matchId: number) {
  const set = listeners.get(matchId) ?? new Set<Listener>();
  const clients = [...set].map(l => ({ cid: l.cid, playerId: l.playerId, role: l.role, camOn: l.camOn }));
  broadcast(matchId, "presence", { online: [...new Set(clients.filter(c => c.role === "player").map(c => c.playerId))], clients });
}
/** Who's asking: the logged-in player, or a camera phone holding this match's camera key for a seat. */
function who(req: Request, r: Row): { playerId: number; role: "player" | "camera" } | null {
  const id = me(req);
  if (id && seatOf(r, id) !== null) return { playerId: id, role: "player" };
  const key = String((req.query.key ?? (req.body as { key?: string } | undefined)?.key ?? "") as string);
  if (key) for (const [seat, k] of Object.entries(r.cam_keys ?? {})) if (k === key) return { playerId: seat === "0" ? r.p1_id : (r.p2_id ?? 0), role: "camera" };
  return null;
}

async function names(all: (number | null)[]): Promise<Map<number, string>> {
  const ids = all.filter((i): i is number => i != null);
  if (!ids.length) return new Map();
  const rows = (await db.execute(sql`SELECT id, name FROM players WHERE id IN (${sql.join(ids.map(i => sql`${i}`), sql`, `)})`)).rows as { id: number; name: string }[];
  return new Map(rows.map(r => [Number(r.id), r.name]));
}
/** 3-dart average for X01, marks per round for Cricket. */
const avgOf = (r: Row, seat: 0 | 1) => isCricket(r.settings) ? mpr(r.state as unknown as CricketState, seat) : average(r.state, seat);
async function view(r: Row) {
  const n = await names([r.p1_id, r.p2_id]);
  // League stakes: each player's points, so the stake picker can cap at the loser's balance like Submit.
  const bal = r.settings.league ? new Map(((await db.execute(sql`SELECT id, points FROM players WHERE id IN (${r.p1_id}, ${r.p2_id ?? r.p1_id})`)).rows as { id: number; points: number }[]).map(x => [Number(x.id), Number(x.points)])) : null;
  return {
    id: r.id, code: r.code, status: r.status, version: r.version, settings: r.settings, state: r.state,
    players: [{ id: r.p1_id, name: n.get(r.p1_id) ?? "Player 1", avg: avgOf(r, 0), points: bal?.get(r.p1_id) },
      { id: r.p2_id ?? 0, name: r.p2_id ? (n.get(r.p2_id) ?? "Player 2") : "Anyone", avg: avgOf(r, 1), points: r.p2_id ? bal?.get(r.p2_id) : undefined }],
    winnerId: r.winner_id,
    open: r.p2_id == null, createdAt: r.created_at,
    confirms: r.confirms ?? {}, leagueMatchId: r.league_match_id ?? null, leagueNote: r.league_note ?? null,
  };
}
async function load(id: number): Promise<Row | null> {
  await ensureTables();
  return ((await db.execute(sql`SELECT * FROM online_matches WHERE id = ${id}`)).rows[0] as Row | undefined) ?? null;
}
const seatOf = (r: Row, pid: number): 0 | 1 | null => (pid === r.p1_id ? 0 : r.p2_id != null && pid === r.p2_id ? 1 : null);
async function save(r: Row, state: OnlineState, status = r.status): Promise<Row> {
  const winner = state.winner === null ? null : state.winner === 0 ? r.p1_id : r.p2_id;
  const done = winner !== null ? "finished" : status;
  const [u] = (await db.execute(sql`UPDATE online_matches SET state = ${JSON.stringify(state)}::jsonb, version = version + 1, status = ${done},
    winner_id = ${winner}, updated_at = NOW() WHERE id = ${r.id} AND version = ${r.version} RETURNING *`)).rows as Row[];
  if (!u) throw Object.assign(new Error("Someone else just moved: try again"), { status: 409 });
  broadcast(u.id, "match", await view(u));
  if (done === "finished" && r.status !== "finished") { void shadowFromOnline(u); void saveOnline(u as never).catch(e => logger.warn({ err: e, match: u.id }, "online match not logged")); }
  return u;
}

/** A finished online X01 match: each player's dart-by-dart visits go to their Shadow (Graeme, 21 Dec 2026). Best effort. */
async function shadowFromOnline(r: Row): Promise<void> {
  if (isCricket(r.settings) || !r.p2_id) return;
  try {
    await ensureShadowGameDarts();
    for (const [seat, pid] of [[0, r.p1_id], [1, r.p2_id]] as const) {
      const sd = shadowDartsOf(r.state, seat);
      if (!sd.dartLog.length) continue;
      await db.execute(sql`INSERT INTO shadow_game_darts (source, ref, player_id, game_type_key, game_type_name, darts, score, s180, checkout_hits, checkout_attempts, dart_log)
        VALUES ('online', ${`online:${r.id}`}, ${pid}, ${String(r.settings.start)}, ${`${r.settings.start} online`}, ${sd.darts}, ${sd.score}, ${sd.s180}, ${sd.checkoutHits}, ${sd.checkoutAttempts}, ${JSON.stringify(sd.dartLog)}::jsonb)
        ON CONFLICT (ref, player_id) DO NOTHING`);
    }
  } catch (e) { logger.warn({ err: e, match: r.id }, "online match darts not saved for Shadow"); }
}
function code(): string {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join("");
}

// ── Endpoints ──

/** Can I use it, and my open matches (invites to answer, matches to rejoin). */
router.get("/online/me", async (req, res) => {
  const id = me(req);
  res.set("Cache-Control", "no-store");
  if (!id) { res.json({ allowed: false, loggedIn: false, matches: [] }); return; }
  if (!(await allowed(req))) { res.json({ allowed: false, loggedIn: true, matches: [] }); return; }
  // ?check=1: just "can I play online, and who am I" (the menu asks this on every page; no match states).
  if (req.query.check) { res.json({ allowed: true, loggedIn: true, me: id, matches: [] }); return; }
  await ensureTables();
  const rows = (await db.execute(sql`SELECT * FROM online_matches WHERE (p1_id = ${id} OR p2_id = ${id})
    AND (status IN ('waiting', 'live') OR updated_at > NOW() - INTERVAL '2 days') ORDER BY updated_at DESC LIMIT 12`)).rows as Row[];
  res.json({ allowed: true, loggedIn: true, me: id, matches: await Promise.all(rows.map(view)) });
});

const CreateBody = z.object({
  /** Leave out for an open game: anyone can join with the code or from the waiting list. */
  opponentId: z.number().int().positive().optional(),
  start: z.union([z.literal(301), z.literal(501)]), legs: z.number().int().min(1).max(11), doubleOut: z.boolean(),
  /** "cricket" for online Cricket (start and doubleOut are then ignored). */
  game: z.enum(["x01", "cricket"]).optional(),
  // Stake: any whole number (capped at the loser's balance when it's saved, same as Submit). Leave it out to agree it at the end.
  league: z.boolean().optional(), stake: z.number().int().min(1).max(100000).optional(),
});

/** Can these two play a league match? (Same rules as Submit: neither eliminated, someone has points to lose.) */
async function leagueCheck(ids: number[], stake: number): Promise<string | null> {
  const rows = (await db.execute(sql`SELECT id, name, status, points FROM players WHERE id IN (${sql.join(ids.map(i => sql`${i}`), sql`, `)})`)).rows as { id: number; name: string; status: string; points: number }[];
  for (const p of rows) if (p.status === "ELIMINATED") return `${p.name} is eliminated, so it can't be a league match`;
  if (rows.length === 2 && stake > Math.max(...rows.map(p => Number(p.points)))) return `A ${stake} pt stake is more than either player has`;
  return null;
}

/** Challenge someone. They get a notification, or you can send them the code. */
router.post("/online/matches", async (req, res) => {
  const id = me(req);
  if (!id) { res.status(401).json({ error: "Log in to play online" }); return; }
  if (!(await allowed(req))) { res.status(403).json({ error: "Online play isn't switched on for you yet" }); return; }
  const b = CreateBody.safeParse(req.body);
  if (!b.success || b.data.opponentId === id) { res.status(400).json({ error: "Pick a game" }); return; }
  await ensureTables();
  const league = !!b.data.league;
  const cricket = b.data.game === "cricket";
  const settings: AnySettings = { start: b.data.start, legs: b.data.legs % 2 === 0 ? b.data.legs + 1 : b.data.legs, doubleOut: b.data.doubleOut,
    ...(cricket ? { game: "cricket" as const } : {}),
    ...(league ? { league: true, ...(b.data.stake ? { stake: b.data.stake } : {}) } : {}) };
  if (league) {
    const err = await leagueCheck(b.data.opponentId ? [id, b.data.opponentId] : [id], settings.stake ?? 1);
    if (err) { res.status(409).json({ error: err }); return; }
  }
  const opp = b.data.opponentId ?? null;
  let row: Row | undefined;
  for (let i = 0; i < 6 && !row; i++) {
    row = ((await db.execute(sql`INSERT INTO online_matches (code, p1_id, p2_id, settings, state) VALUES (${code()}, ${id}, ${opp},
      ${JSON.stringify(settings)}::jsonb, ${JSON.stringify(cricket ? newCricketState(0) : newState(settings, 0))}::jsonb) ON CONFLICT (code) DO NOTHING RETURNING *`)).rows[0] as Row | undefined);
  }
  if (!row) { res.status(500).json({ error: "Couldn't make the match, try again" }); return; }
  if (opp) {
    const n = await names([id]);
    void createNotification({ playerId: opp, type: "online_challenge", title: league ? "🎯 Online league challenge" : "🎯 Online challenge",
      body: `${n.get(id) ?? "Someone"} wants a ${league ? `league game${settings.stake ? ` (${settings.stake} pts)` : ""}` : "game"} of ${cricket ? "Cricket" : settings.start} online. Code ${row.code}.`, data: { url: `/online/${row.id}` }, dedupeKey: `online:${row.id}` })
      .catch(err => logger.warn({ err }, "online challenge notification failed"));
  }
  res.json(await view(row));
});

/** Quick join: open games waiting for anyone (last 2 hours), newest first. */
router.get("/online/open", async (req, res) => {
  const id = me(req);
  res.set("Cache-Control", "no-store");
  if (!id || !(await allowed(req))) { res.json({ games: [] }); return; }
  await ensureTables();
  const rows = (await db.execute(sql`SELECT * FROM online_matches WHERE p2_id IS NULL AND status = 'waiting' AND p1_id <> ${id}
    AND created_at > NOW() - INTERVAL '2 hours' ORDER BY created_at DESC LIMIT 10`)).rows as Row[];
  res.json({ games: await Promise.all(rows.map(view)) });
});

/** Join with a code: an open game (anyone), or a challenge sent to you. */
router.post("/online/join", async (req, res) => {
  const id = me(req);
  if (!id) { res.status(401).json({ error: "Log in to play online" }); return; }
  if (!(await allowed(req))) { res.status(403).json({ error: "Online play isn't switched on for you yet" }); return; }
  const c = String((req.body as { code?: string })?.code ?? "").trim().toUpperCase().replace(/\s+/g, "");
  await ensureTables();
  const r = (await db.execute(sql`SELECT * FROM online_matches WHERE code = ${c}`)).rows[0] as Row | undefined;
  if (!r) { res.status(404).json({ error: "No match with that code" }); return; }
  // Open game: the first person to join takes the other seat.
  if (r.p2_id == null && r.status === "waiting" && id !== r.p1_id) {
    if (r.settings.league) {
      const err = await leagueCheck([r.p1_id, id], r.settings.stake ?? 1);
      if (err) { res.status(409).json({ error: err }); return; }
    }
    const [u] = (await db.execute(sql`UPDATE online_matches SET p2_id = ${id}, status = 'live', version = version + 1, updated_at = NOW()
      WHERE id = ${r.id} AND p2_id IS NULL AND status = 'waiting' RETURNING *`)).rows as Row[];
    if (!u) { res.status(409).json({ error: "Someone else just took that game" }); return; }
    const n = await names([id]);
    void createNotification({ playerId: r.p1_id, type: "online_challenge", title: "🎯 Game on", body: `${n.get(id) ?? "Someone"} joined your online game.`,
      data: { url: `/online/${u.id}` }, dedupeKey: `online:${u.id}:joined` }).catch(() => {});
    broadcast(u.id, "match", await view(u)); res.json(await view(u)); return;
  }
  if (seatOf(r, id) === null) { res.status(403).json({ error: r.p2_id == null ? "That game has already finished" : "That match is for someone else" }); return; }
  if (r.status === "waiting" && id === r.p2_id) {
    const [u] = (await db.execute(sql`UPDATE online_matches SET status = 'live', version = version + 1, updated_at = NOW() WHERE id = ${r.id} AND status = 'waiting' RETURNING *`)).rows as Row[];
    if (u) { broadcast(u.id, "match", await view(u)); res.json(await view(u)); return; }
  }
  res.json(await view(r));
});

router.get("/online/matches/:id", async (req, res) => {
  const id = me(req); const r = await load(Number(req.params.id));
  if (!id || !r || seatOf(r, id) === null) { res.status(404).json({ error: "Match not found" }); return; }
  res.set("Cache-Control", "no-store");
  res.json(await view(r));
});

/** Live stream of the match for one screen (server-sent events). Also carries the camera set-up messages. */
router.get("/online/matches/:id/stream", async (req, res) => {
  const r = await load(Number(req.params.id));
  const w = r ? who(req, r) : null;
  if (!r || !w) { res.status(404).end(); return; }
  const cid = String(req.query.cid ?? "").slice(0, 40) || Math.random().toString(36).slice(2);
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders?.();
  const role = req.query.role === "camera" || w.role === "camera" ? "camera" : "player";
  const l: Listener = { res, playerId: w.playerId, cid, role, camOn: role === "camera" };
  const set = listeners.get(r.id) ?? new Set(); set.add(l); listeners.set(r.id, set);
  send(l, "match", await view(r));
  presence(r.id);
  const ping = setInterval(() => { try { res.write(": ping\n\n"); (res as unknown as { flush?: () => void }).flush?.(); } catch { /* closed */ } }, 25000);
  req.on("close", () => {
    clearInterval(ping); set.delete(l);
    if (!set.size) listeners.delete(r.id); else presence(r.id);
  });
});

/** A screen says whether its camera is on (so the other side knows to connect to it). */
router.post("/online/matches/:id/client", async (req, res) => {
  const r = await load(Number(req.params.id));
  const w = r ? who(req, r) : null;
  if (!r || !w) { res.status(404).end(); return; }
  const { cid, camOn } = req.body as { cid?: string; camOn?: boolean };
  for (const l of listeners.get(r.id) ?? []) if (l.cid === cid && l.playerId === w.playerId) l.camOn = !!camOn;
  presence(r.id);
  res.json({ ok: true });
});

/** A key that lets a second phone be this player's board camera (no login on that phone). */
router.post("/online/matches/:id/camera-key", async (req, res) => {
  const id = me(req); const r = await load(Number(req.params.id));
  const seat = r && id ? seatOf(r, id) : null;
  if (!r || seat === null) { res.status(404).json({ error: "Match not found" }); return; }
  let key = r.cam_keys?.[String(seat)];
  if (!key) {
    const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    key = Array.from({ length: 6 }, () => A[Math.floor(Math.random() * A.length)]).join("");
    await db.execute(sql`UPDATE online_matches SET cam_keys = cam_keys || ${JSON.stringify({ [String(seat)]: key })}::jsonb WHERE id = ${r.id}`);
  }
  res.json({ key });
});

/** Camera phone: which match and whose board this key is for. */
router.get("/online/cam/:key", async (req, res) => {
  await ensureTables();
  const key = String(req.params.key).toUpperCase();
  const r = (await db.execute(sql`SELECT * FROM online_matches WHERE (cam_keys->>'0' = ${key} OR cam_keys->>'1' = ${key}) AND status IN ('waiting', 'live') ORDER BY id DESC LIMIT 1`)).rows[0] as Row | undefined;
  if (!r) { res.status(404).json({ error: "No live match with that camera code" }); return; }
  const seat = r.cam_keys["0"] === key ? 0 : 1;
  const n = await names([r.p1_id, r.p2_id]);
  const mine = seat === 0 ? r.p1_id : (r.p2_id ?? 0), theirs = seat === 0 ? r.p2_id : r.p1_id;
  res.json({ matchId: r.id, key, seat, playerId: mine, player: n.get(mine), opponent: theirs ? n.get(theirs) : "your opponent" });
});

async function act(req: Request, res: Response, fn: (r: Row, seat: 0 | 1) => Promise<Row | string>) {
  const id = me(req); const r = await load(Number(req.params.id));
  if (!id || !r) { res.status(404).json({ error: "Match not found" }); return; }
  const seat = seatOf(r, id);
  if (seat === null) { res.status(403).json({ error: "Not your match" }); return; }
  try {
    const out = await fn(r, seat);
    if (typeof out === "string") { res.status(400).json({ error: out }); return; }
    res.json(await view(out));
  } catch (e) {
    const status = (e as { status?: number }).status ?? 500;
    res.status(status).json({ error: e instanceof Error ? e.message : "Something went wrong" });
  }
}

const MESSAGES: Record<string, string> = {
  not_your_turn: "It's not your throw", finished: "This match is over", bad_score: "That score isn't possible in one visit",
  bad_checkout: "That can't be checked out", nothing_to_undo: "Only your own last visit can be undone, before the other player throws",
};

/** Your visit total. `darts` = darts used on a checkout (optional). */
router.post("/online/matches/:id/visit", (req, res) => act(req, res, async (r, seat) => {
  if (r.status === "waiting") return "Waiting for your opponent to join";
  if (r.status !== "live") return MESSAGES.finished;
  if (isCricket(r.settings)) {
    // Cricket: the three darts themselves ({ seg, mult }, seg 0 = miss).
    const list = (req.body as { cricket?: CricketDart[] })?.cricket;
    const nextC = applyCricketVisit(r.state as unknown as CricketState, r.settings as unknown as CricketSettings, seat, Array.isArray(list) ? list.map(d => ({ seg: Number(d?.seg), mult: Number(d?.mult) as CricketDart["mult"] })) : []);
    if (typeof nextC === "string") return nextC === "bad_darts" ? "Those darts don't look right" : MESSAGES[nextC] ?? nextC;
    return save(r, nextC as unknown as OnlineState);
  }
  const score = Number((req.body as { score?: number })?.score);
  const darts = Number((req.body as { darts?: number })?.darts) || undefined;
  const bust = (req.body as { bust?: boolean })?.bust === true;
  const dartList = (req.body as { dartList?: unknown })?.dartList;
  const next = applyVisit(r.state, r.settings, seat, score, { darts, bust, dartList });
  if (typeof next === "string") return MESSAGES[next] ?? next;
  return save(r, next);
}));

router.post("/online/matches/:id/undo", (req, res) => act(req, res, async (r, seat) => {
  if (r.status !== "live" && r.status !== "finished") return MESSAGES.finished;
  if (r.status === "finished") return MESSAGES.finished;
  if (isCricket(r.settings)) {
    const u = undoCricket(r.state as unknown as CricketState, r.settings as unknown as CricketSettings, seat);
    if (typeof u === "string") return MESSAGES[u];
    return save(r, u as unknown as OnlineState);
  }
  const next = undoLast(r.state, r.settings, seat);
  if (typeof next === "string") return MESSAGES[next];
  return save(r, next);
}));

/** Query the other player's last visit: shows on their screen so they can check and undo it. */
router.post("/online/matches/:id/query", (req, res) => act(req, res, async (r, seat) => {
  const last = r.state.visits.length - 1;
  if (last < 0 || r.state.visits[last].seat === seat) return "You can only query the other player's last visit";
  return save(r, { ...r.state, query: { visit: last, by: seat, at: new Date().toISOString() } });
}));

router.post("/online/matches/:id/leave", (req, res) => act(req, res, async r => {
  if (r.status === "finished") return r;
  const [u] = (await db.execute(sql`UPDATE online_matches SET status = 'abandoned', version = version + 1, updated_at = NOW() WHERE id = ${r.id} RETURNING *`)).rows as Row[];
  broadcast(u.id, "match", await view(u));
  return u;
}));

/** League match: each player confirms the result (or says it's wrong). When both confirm it's submitted. */
router.post("/online/matches/:id/confirm", (req, res) => act(req, res, async (r, seat) => {
  if (!r.settings.league) return "This was a friendly";
  if (r.status !== "finished" || r.state.winner === null) return "The match isn't finished yet";
  if (r.league_match_id) return r;
  const agree = (req.body as { agree?: boolean })?.agree !== false;
  if (agree && !r.settings.stake) return "Pick the stake first";
  const confirms = { ...(r.confirms ?? {}), [String(seat)]: agree ? "yes" : "no" } as Row["confirms"];
  const [u] = (await db.execute(sql`UPDATE online_matches SET confirms = ${JSON.stringify(confirms)}::jsonb, version = version + 1, updated_at = NOW()
    WHERE id = ${r.id} RETURNING *`)).rows as Row[];
  if (confirms["0"] === "yes" && confirms["1"] === "yes") await submitLeague(u);
  const fresh = (await load(r.id))!;
  broadcast(fresh.id, "match", await view(fresh));
  return fresh;
}));

/** League match: change the stake at the end (either player). Both confirms reset so you both agree the new amount. */
router.post("/online/matches/:id/stake", (req, res) => act(req, res, async r => {
  if (!r.settings.league) return "This was a friendly";
  if (r.league_match_id) return "Already saved to the league";
  const stake = Number((req.body as { stake?: number })?.stake);
  if (!Number.isInteger(stake) || stake < 1) return "Stake must be at least 1";
  if (r.status === "finished" && r.state.winner !== null) {
    const loser = r.state.winner === 0 ? r.p2_id : r.p1_id;
    const pts = (await db.execute(sql`SELECT name, points FROM players WHERE id = ${loser}`)).rows[0] as { name: string; points: number } | undefined;
    if (pts && stake > Number(pts.points)) return `Maximum stake is ${pts.points}: ${pts.name}'s balance is the limit`;
  }
  const settings = { ...r.settings, stake };
  const [u] = (await db.execute(sql`UPDATE online_matches SET settings = ${JSON.stringify(settings)}::jsonb, confirms = '{}'::jsonb, league_note = NULL,
    version = version + 1, updated_at = NOW() WHERE id = ${r.id} RETURNING *`)).rows as Row[];
  broadcast(u.id, "match", await view(u));
  return u;
}));

/**
 * Submit a confirmed online league match through the normal match route, so points, Elo, achievements,
 * notifications and everything else happen exactly as for a result entered on Submit. The idempotency key
 * means it can only ever be recorded once.
 */
async function submitLeague(r: Row): Promise<void> {
  const st = r.state, s = r.settings;
  const w = st.winner as 0 | 1, l = (w === 0 ? 1 : 0) as 0 | 1;
  const ids = [r.p1_id, r.p2_id!];
  const pts = (await db.execute(sql`SELECT id, points FROM players WHERE id = ${ids[l]}`)).rows[0] as { points: number } | undefined;
  const stake = Math.max(1, Math.min(s.stake ?? 1, Number(pts?.points ?? 1)));
  if (isCricket(s)) {
    // Cricket: darts and marks per round (MPR) go in the notes; there are no 100s or checkouts.
    const cs = st as unknown as CricketState;
    const wc = cricketMatchStats(cs, w), lc = cricketMatchStats(cs, l);
    return postLeague(r, s, stake, {
      winnerId: ids[w], loserId: ids[l], stake, gameType: "cricket",
      notes: `Played online (${cs.legsWon[w]}–${cs.legsWon[l]} in legs). Marks per round ${wc.mpr.toFixed(2)} v ${lc.mpr.toFixed(2)}. Both players confirmed.`,
      winnerDarts: wc.darts, loserDarts: lc.darts, idempotencyKey: `online:${r.id}`,
    });
  }
  const ws = matchStats(st, w, s), ls = matchStats(st, l, s);
  const body = {
    winnerId: ids[w], loserId: ids[l], stake, gameType: String(s.start),
    notes: `Played online (${st.legsWon[w]}–${st.legsWon[l]} in legs). Both players confirmed.`,
    winnerDarts: ws.darts, winner100s: ws.s100, winner140s: ws.s140, winner170s: ws.s170, winner180s: ws.s180, winnerCheckoutAttempts: ws.coAttempts, winnerCheckoutHits: ws.coHits,
    loserDarts: ls.darts, loser100s: ls.s100, loser140s: ls.s140, loser170s: ls.s170, loser180s: ls.s180, loserCheckoutAttempts: ls.coAttempts, loserCheckoutHits: ls.coHits,
    idempotencyKey: `online:${r.id}`,
  };
  return postLeague(r, s, stake, body);
}

async function postLeague(r: Row, s: AnySettings, stake: number, body: Record<string, unknown>): Promise<void> {
  try {
    const resp = await fetch(`http://127.0.0.1:${process.env.PORT ?? 8080}/api/matches`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const out = await resp.json().catch(() => ({})) as { id?: number; error?: string };
    if (resp.ok && out.id) await db.execute(sql`UPDATE online_matches SET league_match_id = ${out.id}, league_note = ${stake !== (s.stake ?? 1) ? `Stake cut to ${stake} (the loser's balance)` : null} WHERE id = ${r.id}`);
    else await db.execute(sql`UPDATE online_matches SET league_note = ${out.error ?? "Couldn't submit it"} WHERE id = ${r.id}`);
  } catch (err) {
    logger.error({ err, onlineMatchId: r.id }, "online league submit failed");
    await db.execute(sql`UPDATE online_matches SET league_note = ${"Couldn't reach the league just now. Tap Confirm again to retry."}, confirms = confirms - ${String(r.state.winner === 0 ? 1 : 0)} WHERE id = ${r.id}`);
  }
}

/** Camera set-up messages between two screens (offer / answer / network candidates), passed straight to the named screen. */
router.post("/online/matches/:id/signal", async (req, res) => {
  const r = await load(Number(req.params.id));
  const w = r ? who(req, r) : null;
  if (!r || !w) { res.status(404).end(); return; }
  const body = req.body as { from?: string; to?: string; data?: unknown };
  const raw = JSON.stringify(body?.data ?? null);
  if (raw.length > 20000 || !body?.to) { res.status(400).end(); return; }
  broadcast(r.id, "signal", { from: body.from, data: body.data ?? null }, undefined, body.to);
  res.json({ ok: true });
});

// ── Practice board camera ───────────────────────────────────────────────
// A second phone pointed at the board, shown on the device you're practising on. No login needed on
// either device (shared-device Practice keeps working): the practice screen holds a secret token, the
// camera phone a 6-character key. Rooms live in memory only and expire after 12 hours; video goes
// phone to phone as in online matches.
type CamRoom = { id: number; token: string; key: string; at: number };
const camRooms = new Map<number, CamRoom>();
let nextRoom = 1;
const roomFor = (id: number, auth: string) => {
  const r = camRooms.get(id);
  if (!r || Date.now() - r.at > 12 * 3600_000) return null;
  return auth === r.token ? { r, role: "player" as const } : auth === r.key ? { r, role: "camera" as const } : null;
};
const tidyRooms = () => { for (const [id, r] of camRooms) if (Date.now() - r.at > 12 * 3600_000) camRooms.delete(id); };

router.get("/practice-cam/allowed", async (req, res) => { res.set("Cache-Control", "no-store"); res.json({ allowed: await allowed(req) }); });

router.post("/practice-cam", async (req, res) => {
  if (!(await allowed(req))) { res.status(403).json({ error: "The board camera isn't switched on yet" }); return; }
  tidyRooms();
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const pick = (n: number) => Array.from({ length: n }, () => A[Math.floor(Math.random() * A.length)]).join("");
  // A screen reconnecting after the server restarted can ask for its old code back, so the camera phone finds it again.
  const want = String((req.body as { key?: unknown } | undefined)?.key ?? "").toUpperCase();
  const free = (k: string) => ![...camRooms.values()].some(r => r.key === k);
  let key = /^[A-HJ-NP-Z2-9]{6}$/.test(want) && free(want) ? want : pick(6);
  while (!free(key)) key = pick(6);
  const room: CamRoom = { id: -(nextRoom++), token: pick(24), key, at: Date.now() };
  camRooms.set(room.id, room);
  res.json({ room: room.id, token: room.token, key: room.key });
});

/** Camera phone: which practice screen this key belongs to. */
router.get("/practice-cam/key/:key", (req, res) => {
  const key = String(req.params.key).toUpperCase();
  const r = [...camRooms.values()].find(x => x.key === key && Date.now() - x.at < 12 * 3600_000);
  if (!r) { res.status(404).json({ error: "No practice screen with that camera code" }); return; }
  res.json({ room: r.id, key: r.key, practice: true });
});

router.get("/practice-cam/:room/stream", (req, res) => {
  const w = roomFor(Number(req.params.room), String(req.query.auth ?? ""));
  if (!w) { res.status(404).end(); return; }
  const cid = String(req.query.cid ?? "").slice(0, 40) || Math.random().toString(36).slice(2);
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders?.();
  const l: Listener = { res, playerId: 0, cid, role: w.role, camOn: w.role === "camera" };
  const set = listeners.get(w.r.id) ?? new Set(); set.add(l); listeners.set(w.r.id, set);
  presence(w.r.id);
  const ping = setInterval(() => { try { res.write(": ping\n\n"); (res as unknown as { flush?: () => void }).flush?.(); } catch { /* closed */ } }, 25000);
  req.on("close", () => { clearInterval(ping); set.delete(l); if (!set.size) listeners.delete(w.r.id); else presence(w.r.id); });
});

router.post("/practice-cam/:room/signal", (req, res) => {
  const body = req.body as { auth?: string; from?: string; to?: string; data?: unknown };
  const w = roomFor(Number(req.params.room), String(body?.auth ?? ""));
  if (!w) { res.status(404).end(); return; }
  if (JSON.stringify(body?.data ?? null).length > 20000 || !body?.to) { res.status(400).end(); return; }
  broadcast(w.r.id, "signal", { from: body.from, data: body.data ?? null }, undefined, body.to);
  res.json({ ok: true });
});

/** Admin: who can try online play before it's switched on for everyone. */
router.get("/admin/online/testers", requireAdminSession, async (_req, res) => { res.json({ testers: await testers() }); });
router.put("/admin/online/testers", requireAdminSession, async (req, res) => {
  const ids = z.array(z.number().int().positive()).max(50).safeParse((req.body as { testers?: unknown })?.testers);
  if (!ids.success) { res.status(400).json({ error: "List of player ids" }); return; }
  await setSetting(await getDefaultLeagueId(), "online_play_testers", ids.data.join(","));
  res.json({ testers: ids.data });
});

export default router;
