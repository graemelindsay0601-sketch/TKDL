import { Router, type IRouter, type Request, type Response } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@workspace/db";
import { FEATURES, isFeatureAvailable } from "../services/feature-flags-service";
import { createNotification } from "../services/notificationService";
import { getSetting, setSetting } from "../lib/settingsService";
import { getDefaultLeagueId } from "../lib/currentLeague";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { applyVisit, average, newState, undoLast, type OnlineSettings, type OnlineState } from "../lib/online-x01";
import { logger } from "../lib/logger";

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
    )`).then(() => db.execute(sql`ALTER TABLE online_matches ADD COLUMN IF NOT EXISTS cam_keys JSONB NOT NULL DEFAULT '{}'::jsonb`)).then(() => undefined).catch(e => { ensured = null; throw e; });
  return ensured;
}

type Row = { id: number; code: string; p1_id: number; p2_id: number; settings: OnlineSettings; status: string; state: OnlineState; version: number; winner_id: number | null; cam_keys: Record<string, string>; created_at: string; updated_at: string };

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
  if (key) for (const [seat, k] of Object.entries(r.cam_keys ?? {})) if (k === key) return { playerId: seat === "0" ? r.p1_id : r.p2_id, role: "camera" };
  return null;
}

async function names(ids: number[]): Promise<Map<number, string>> {
  const rows = (await db.execute(sql`SELECT id, name FROM players WHERE id IN (${sql.join(ids.map(i => sql`${i}`), sql`, `)})`)).rows as { id: number; name: string }[];
  return new Map(rows.map(r => [Number(r.id), r.name]));
}
async function view(r: Row) {
  const n = await names([r.p1_id, r.p2_id]);
  return {
    id: r.id, code: r.code, status: r.status, version: r.version, settings: r.settings, state: r.state,
    players: [{ id: r.p1_id, name: n.get(r.p1_id) ?? "Player 1", avg: average(r.state, 0) }, { id: r.p2_id, name: n.get(r.p2_id) ?? "Player 2", avg: average(r.state, 1) }],
    winnerId: r.winner_id,
  };
}
async function load(id: number): Promise<Row | null> {
  await ensureTables();
  return ((await db.execute(sql`SELECT * FROM online_matches WHERE id = ${id}`)).rows[0] as Row | undefined) ?? null;
}
const seatOf = (r: Row, pid: number): 0 | 1 | null => (pid === r.p1_id ? 0 : pid === r.p2_id ? 1 : null);
async function save(r: Row, state: OnlineState, status = r.status): Promise<Row> {
  const winner = state.winner === null ? null : state.winner === 0 ? r.p1_id : r.p2_id;
  const done = winner !== null ? "finished" : status;
  const [u] = (await db.execute(sql`UPDATE online_matches SET state = ${JSON.stringify(state)}::jsonb, version = version + 1, status = ${done},
    winner_id = ${winner}, updated_at = NOW() WHERE id = ${r.id} AND version = ${r.version} RETURNING *`)).rows as Row[];
  if (!u) throw Object.assign(new Error("Someone else just moved: try again"), { status: 409 });
  broadcast(u.id, "match", await view(u));
  return u;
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
  await ensureTables();
  const rows = (await db.execute(sql`SELECT * FROM online_matches WHERE (p1_id = ${id} OR p2_id = ${id})
    AND (status IN ('waiting', 'live') OR updated_at > NOW() - INTERVAL '2 days') ORDER BY updated_at DESC LIMIT 12`)).rows as Row[];
  res.json({ allowed: true, loggedIn: true, me: id, matches: await Promise.all(rows.map(view)) });
});

const CreateBody = z.object({ opponentId: z.number().int().positive(), start: z.union([z.literal(301), z.literal(501)]), legs: z.number().int().min(1).max(11), doubleOut: z.boolean() });

/** Challenge someone. They get a notification, or you can send them the code. */
router.post("/online/matches", async (req, res) => {
  const id = me(req);
  if (!id) { res.status(401).json({ error: "Log in to play online" }); return; }
  if (!(await allowed(req))) { res.status(403).json({ error: "Online play isn't switched on for you yet" }); return; }
  const b = CreateBody.safeParse(req.body);
  if (!b.success || b.data.opponentId === id) { res.status(400).json({ error: "Pick an opponent and a game" }); return; }
  await ensureTables();
  const settings: OnlineSettings = { start: b.data.start, legs: b.data.legs % 2 === 0 ? b.data.legs + 1 : b.data.legs, doubleOut: b.data.doubleOut };
  let row: Row | undefined;
  for (let i = 0; i < 6 && !row; i++) {
    row = ((await db.execute(sql`INSERT INTO online_matches (code, p1_id, p2_id, settings, state) VALUES (${code()}, ${id}, ${b.data.opponentId},
      ${JSON.stringify(settings)}::jsonb, ${JSON.stringify(newState(settings, 0))}::jsonb) ON CONFLICT (code) DO NOTHING RETURNING *`)).rows[0] as Row | undefined);
  }
  if (!row) { res.status(500).json({ error: "Couldn't make the match, try again" }); return; }
  const n = await names([id]);
  void createNotification({ playerId: b.data.opponentId, type: "online_challenge", title: "🎯 Online challenge",
    body: `${n.get(id) ?? "Someone"} wants a game of ${settings.start} online. Code ${row.code}.`, data: { url: `/online/${row.id}` }, dedupeKey: `online:${row.id}` })
    .catch(err => logger.warn({ err }, "online challenge notification failed"));
  res.json(await view(row));
});

/** Join with a code (or accept the challenge). Only the challenged player can join. */
router.post("/online/join", async (req, res) => {
  const id = me(req);
  if (!id) { res.status(401).json({ error: "Log in to play online" }); return; }
  if (!(await allowed(req))) { res.status(403).json({ error: "Online play isn't switched on for you yet" }); return; }
  const c = String((req.body as { code?: string })?.code ?? "").trim().toUpperCase().replace(/\s+/g, "");
  await ensureTables();
  const r = (await db.execute(sql`SELECT * FROM online_matches WHERE code = ${c}`)).rows[0] as Row | undefined;
  if (!r) { res.status(404).json({ error: "No match with that code" }); return; }
  if (seatOf(r, id) === null) { res.status(403).json({ error: "That match is for someone else" }); return; }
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
  res.json({ matchId: r.id, key, seat, playerId: seat === 0 ? r.p1_id : r.p2_id, player: n.get(seat === 0 ? r.p1_id : r.p2_id), opponent: n.get(seat === 0 ? r.p2_id : r.p1_id) });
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
  const score = Number((req.body as { score?: number })?.score);
  const darts = Number((req.body as { darts?: number })?.darts) || undefined;
  const next = applyVisit(r.state, r.settings, seat, score, { darts });
  if (typeof next === "string") return MESSAGES[next] ?? next;
  return save(r, next);
}));

router.post("/online/matches/:id/undo", (req, res) => act(req, res, async (r, seat) => {
  if (r.status !== "live" && r.status !== "finished") return MESSAGES.finished;
  if (r.status === "finished") return MESSAGES.finished;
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
  let key = pick(6);
  while ([...camRooms.values()].some(r => r.key === key)) key = pick(6);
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
