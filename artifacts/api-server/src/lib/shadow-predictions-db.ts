// Shadow Predictions storage: this week's forecasts (made the first time anyone looks, then fixed),
// scored against real matches as they're played. Rules live in shadow-predictions.ts.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { entrants } from "./shadow-cup-db";
import { mondayOf } from "./community-roundup";
import { londonMidnightUtc } from "./londonDate";
import { called, confidence, forecast, topPairs, PREDICTION_PAIRS } from "./shadow-predictions";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS shadow_predictions (
    week TEXT NOT NULL,
    a_id INTEGER NOT NULL, a_name TEXT NOT NULL,
    b_id INTEGER NOT NULL, b_name TEXT NOT NULL,
    p_a REAL NOT NULL,
    pick_id INTEGER NOT NULL,
    likely TEXT NOT NULL,
    meetings INTEGER NOT NULL,
    match_id INTEGER,
    real_winner_id INTEGER,
    correct BOOLEAN,
    settled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (week, a_id, b_id))`);
})().catch(e => { ready = null; throw e; }));

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as any[];
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
const making = new Map<string, Promise<void>>();

/** Make this week's forecasts once: the most-played pairings of the last 60 days between unlocked Shadows. */
async function makeWeek(week: string): Promise<void> {
  if ((await rows(sql`SELECT 1 FROM shadow_predictions WHERE week = ${week} LIMIT 1`)).length) return;
  const field = await entrants();
  const byId = new Map(field.map(e => [e.playerId, e]));
  const since = addDays(londonMidnightUtc(week), -60);
  const meetings = (await rows(sql`SELECT winner_id, loser_id, played_at FROM matches WHERE played_at >= ${since.toISOString()} AND played_at < ${londonMidnightUtc(week).toISOString()}`))
    .map(r => ({ a: Number(r.winner_id), b: Number(r.loser_id), at: new Date(r.played_at).toISOString() }));
  for (const p of topPairs(meetings, new Set(byId.keys()), PREDICTION_PAIRS)) {
    const A = byId.get(p.a)!, B = byId.get(p.b)!;
    const f = forecast(A.profile, B.profile, `${week}:${p.a}:${p.b}`);
    await db.execute(sql`INSERT INTO shadow_predictions (week, a_id, a_name, b_id, b_name, p_a, pick_id, likely, meetings)
      VALUES (${week}, ${p.a}, ${A.name}, ${p.b}, ${B.name}, ${f.pA}, ${f.pick === "A" ? p.a : p.b}, ${f.likely}, ${p.n}) ON CONFLICT DO NOTHING`);
  }
}

/** Score any forecast whose pairing has since played for real (the first match between them that week). */
async function settle(): Promise<void> {
  const open = await rows(sql`SELECT week, a_id, b_id, pick_id FROM shadow_predictions WHERE match_id IS NULL`);
  for (const f of open) {
    const from = londonMidnightUtc(String(f.week)), to = addDays(from, 7);
    const m = (await rows(sql`SELECT id, winner_id FROM matches
      WHERE ((winner_id = ${f.a_id} AND loser_id = ${f.b_id}) OR (winner_id = ${f.b_id} AND loser_id = ${f.a_id}))
        AND played_at >= ${from.toISOString()} AND played_at < ${to.toISOString()} ORDER BY played_at ASC LIMIT 1`))[0];
    if (!m) continue;
    await db.execute(sql`UPDATE shadow_predictions SET match_id = ${m.id}, real_winner_id = ${m.winner_id}, correct = ${called(Number(f.pick_id), Number(m.winner_id))}, settled_at = NOW()
      WHERE week = ${f.week} AND a_id = ${f.a_id} AND b_id = ${f.b_id} AND match_id IS NULL`);
  }
}

const toRow = (r: any, week: string) => {
  const pick = Number(r.pick_id) === Number(r.a_id) ? "A" : "B";
  const thisWeek = String(r.week) === week;
  return { a: { id: Number(r.a_id), name: String(r.a_name) }, b: { id: Number(r.b_id), name: String(r.b_name) },
    pickId: Number(r.pick_id), pickName: pick === "A" ? String(r.a_name) : String(r.b_name),
    confidence: confidence({ pA: Number(r.p_a), pick }), likely: String(r.likely), meetings: Number(r.meetings),
    result: r.match_id == null ? (thisWeek ? null : "NOT_PLAYED") : (r.correct ? "RIGHT" : "WRONG"),
    matchId: r.match_id == null ? null : Number(r.match_id),
    realWinner: r.real_winner_id == null ? null : (Number(r.real_winner_id) === Number(r.a_id) ? String(r.a_name) : String(r.b_name)) };
};

export async function predictionsView(now = new Date()) {
  await ensure();
  const week = mondayOf(now);
  let p = making.get(week);
  if (!p) { p = makeWeek(week).finally(() => making.delete(week)); making.set(week, p); }
  await p;
  await settle();
  const current = (await rows(sql`SELECT * FROM shadow_predictions WHERE week = ${week} ORDER BY meetings DESC, a_name`)).map(r => toRow(r, week));
  const last = (await rows(sql`SELECT * FROM shadow_predictions WHERE week = (SELECT MAX(week) FROM shadow_predictions WHERE week < ${week}) ORDER BY meetings DESC, a_name`)).map(r => toRow(r, week));
  const rec = (await rows(sql`SELECT COUNT(*) FILTER (WHERE correct)::int right_n, COUNT(*) FILTER (WHERE correct IS NOT NULL)::int scored FROM shadow_predictions`))[0];
  return { week, current, last, record: { right: Number(rec?.right_n ?? 0), scored: Number(rec?.scored ?? 0) } };
}
