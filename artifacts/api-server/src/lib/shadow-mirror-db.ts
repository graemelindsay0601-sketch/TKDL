// Mirror Season storage: the month's fixtures (made the first time anyone looks), reveals as they fall
// due, taking over your Shadow's match, and the table. Rules live in shadow-mirror.ts.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { entrants } from "./shadow-cup-db";
import { londonMidnightUtc } from "./londonDate";
import { londonDay } from "./shadow-ghost-run";
import { simulateMatch } from "./shadow-cup";
import { MIRROR_LEGS_TO_WIN, revealTimes, roundRobin, standings, validScore } from "./shadow-mirror";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_mirror_seasons (
    month TEXT PRIMARY KEY, label TEXT NOT NULL, players JSONB NOT NULL, ends_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_mirror_fixtures (
    id SERIAL PRIMARY KEY, month TEXT NOT NULL, round INTEGER NOT NULL, a_id INTEGER NOT NULL, b_id INTEGER NOT NULL,
    reveal_at TIMESTAMPTZ NOT NULL, legs_a INTEGER, legs_b INTEGER, played_by INTEGER, revealed_at TIMESTAMPTZ,
    UNIQUE (month, a_id, b_id))`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS shadow_mirror_fixtures_due ON shadow_mirror_fixtures (month, reveal_at)`);
})().catch(e => { ready = null; throw e; }));

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as any[];
const nextMonth = (ym: string) => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const making = new Map<string, Promise<void>>();

async function makeSeason(month: string, now: Date): Promise<void> {
  if ((await rows(sql`SELECT 1 FROM shadow_mirror_seasons WHERE month = ${month}`)).length) return;
  const field = await entrants();
  if (field.length < 2) return;
  const label = (await rows(sql`SELECT name FROM seasons WHERE league_type = 'singles' AND is_active = true ORDER BY id DESC LIMIT 1`))[0]?.name ?? monthName(month);
  const ends = londonMidnightUtc(`${nextMonth(month)}-01`);
  const rounds = roundRobin(field.map(e => e.playerId));
  const times = revealTimes(rounds.length, now, ends);
  const claimed = await db.execute(sql`INSERT INTO shadow_mirror_seasons (month, label, players, ends_at)
    VALUES (${month}, ${String(label)}, ${JSON.stringify(field.map(e => ({ id: e.playerId, name: e.name })))}::jsonb, ${ends.toISOString()}) ON CONFLICT DO NOTHING RETURNING month`);
  if (!claimed.rows.length) return;
  for (let r = 0; r < rounds.length; r++) for (const [a, b] of rounds[r]) {
    await db.execute(sql`INSERT INTO shadow_mirror_fixtures (month, round, a_id, b_id, reveal_at) VALUES (${month}, ${r + 1}, ${a}, ${b}, ${times[r].toISOString()}) ON CONFLICT DO NOTHING`);
  }
}

/** Play out every fixture that's fallen due: the two Shadows, as they are today. */
async function revealDue(month: string, now: Date): Promise<void> {
  const due = await rows(sql`SELECT id, a_id, b_id FROM shadow_mirror_fixtures WHERE month = ${month} AND legs_a IS NULL AND reveal_at <= ${now.toISOString()} ORDER BY reveal_at, id`);
  if (!due.length) return;
  const prof = new Map((await entrants()).map(e => [e.playerId, e.profile]));
  for (const f of due) {
    const A = prof.get(Number(f.a_id)), B = prof.get(Number(f.b_id));
    // A Shadow that's no longer available (player inactive) concedes.
    const [la, lb] = A && B ? simulateMatch(A, B, `mirror:${month}:${f.id}`, MIRROR_LEGS_TO_WIN).score : A ? [MIRROR_LEGS_TO_WIN, 0] : [0, MIRROR_LEGS_TO_WIN];
    await db.execute(sql`UPDATE shadow_mirror_fixtures SET legs_a = ${la}, legs_b = ${lb}, revealed_at = NOW() WHERE id = ${f.id} AND legs_a IS NULL`);
  }
}

async function current(now: Date): Promise<string> {
  await ensure();
  const month = londonDay(now).slice(0, 7);
  let p = making.get(month);
  if (!p) { p = makeSeason(month, now).finally(() => making.delete(month)); making.set(month, p); }
  await p;
  await revealDue(month, now);
  return month;
}

export async function mirrorView(playerId: number, now = new Date()) {
  const month = await current(now);
  const season = (await rows(sql`SELECT * FROM shadow_mirror_seasons WHERE month = ${month}`))[0];
  if (!season) return { season: null };
  const players = season.players as { id: number; name: string }[];
  const name = new Map(players.map(p => [p.id, p.name]));
  const all = await rows(sql`SELECT * FROM shadow_mirror_fixtures WHERE month = ${month} ORDER BY reveal_at, id`);
  const done = all.filter(f => f.legs_a != null);
  const table = standings(players.map(p => p.id), done.map(f => ({ a: Number(f.a_id), b: Number(f.b_id), legsA: Number(f.legs_a), legsB: Number(f.legs_b) })))
    .map((s, i) => ({ ...s, position: i + 1, name: name.get(s.playerId) ?? "?" }));
  const fx = (f: any) => {
    const mine = Number(f.a_id) === playerId || Number(f.b_id) === playerId;
    const youA = Number(f.a_id) === playerId;
    return { id: Number(f.id), round: Number(f.round), a: { id: Number(f.a_id), name: name.get(Number(f.a_id)) }, b: { id: Number(f.b_id), name: name.get(Number(f.b_id)) },
      revealAt: new Date(f.reveal_at).toISOString(), legsA: f.legs_a == null ? null : Number(f.legs_a), legsB: f.legs_b == null ? null : Number(f.legs_b),
      playedBy: f.played_by == null ? null : name.get(Number(f.played_by)) ?? null,
      ...(mine ? { opponent: youA ? { id: Number(f.b_id), name: name.get(Number(f.b_id)) } : { id: Number(f.a_id), name: name.get(Number(f.a_id)) } } : {}) };
  };
  const yours = all.filter(f => Number(f.a_id) === playerId || Number(f.b_id) === playerId);
  return {
    season: { month, label: String(season.label), endsAt: new Date(season.ends_at).toISOString(), total: all.length, played: done.length },
    inSeason: name.has(playerId),
    table,
    next: yours.filter(f => f.legs_a == null).slice(0, 3).map(fx),
    yourResults: yours.filter(f => f.legs_a != null).sort((x, y) => +new Date(y.revealed_at) - +new Date(x.revealed_at)).slice(0, 3).map(fx),
    latest: done.sort((x, y) => +new Date(y.revealed_at) - +new Date(x.revealed_at) || y.id - x.id).slice(0, 5).map(fx),
  };
}

/** Step in: play one of your Shadow's matches yourself before it's revealed. */
export async function takeOver(playerId: number, fixtureId: number, legsFor: number, legsAgainst: number, now = new Date()): Promise<{ ok: true } | { error: string; status: number }> {
  const month = await current(now);
  if (!validScore(legsFor, legsAgainst)) return { error: "That score doesn't add up (best of three)", status: 400 };
  const f = (await rows(sql`SELECT * FROM shadow_mirror_fixtures WHERE id = ${fixtureId} AND month = ${month}`))[0];
  if (!f || (Number(f.a_id) !== playerId && Number(f.b_id) !== playerId)) return { error: "That isn't one of your matches", status: 404 };
  if (f.legs_a != null) return { error: "That match has already been played", status: 409 };
  const youA = Number(f.a_id) === playerId;
  const [la, lb] = youA ? [legsFor, legsAgainst] : [legsAgainst, legsFor];
  const up = await db.execute(sql`UPDATE shadow_mirror_fixtures SET legs_a = ${la}, legs_b = ${lb}, played_by = ${playerId}, revealed_at = NOW()
    WHERE id = ${fixtureId} AND legs_a IS NULL AND reveal_at > ${now.toISOString()} RETURNING id`);
  if (!up.rows.length) return { error: "That match has already been played", status: 409 };
  return { ok: true };
}
