/**
 * Old match stats that still count darts somebody undid (Graeme, 30 Dec 2026).
 *
 * Until 30 Dec 2026, Undo in 501 took a dart off the score but left it in the match totals, so an undone 180 still
 * counted as a 180. The leg-by-leg record of the same match was always right, so old matches correct themselves
 * from it at start-up, with nothing for an admin to do (his choice). Only totals that are too HIGH are corrected
 * (that is what Undo did; anything else is left alone). The old numbers are kept in stat_corrections, and
 * restoreStats puts them back. Results, points and ratings are never touched.
 */
import { sql } from "drizzle-orm";

type Db = { execute: (q: any) => Promise<{ rows: any[] }>; transaction: <T>(fn: (tx: any) => Promise<T>) => Promise<T> };
export type Totals = { darts: number; s100: number; s140: number; s170: number; s180: number };
export type SideCheck = { name: string; saved: Partial<Totals>; legs: Totals };
export type StatIssue = { key: string; kind: "league" | "tournament"; title: string; at: string | null; sides: [SideCheck, SideCheck]; fixable: boolean };
export type StatCheck = { checkedLeague: number; checkedTournament: number; issues: StatIssue[]; corrected: number };

const KEYS = ["darts", "s100", "s140", "s170", "s180"] as const;
const num = (x: unknown) => (x == null || x === "" || !Number.isFinite(Number(x)) ? undefined : Number(x));

export function totalsOf(visits: { score: number; n: number }[]): Totals {
  const over = (n: number) => visits.filter(v => v.score >= n).length;
  return { darts: visits.reduce((t, v) => t + v.n, 0), s100: over(100), s140: over(140), s170: over(170), s180: visits.filter(v => v.score === 180).length };
}
/** "same", "high" (only ever too high: what Undo did) or "other". */
export function compare(saved: Partial<Totals>, legs: Totals): "same" | "high" | "other" {
  let high = false;
  for (const k of KEYS) { const s = saved[k]; if (s === undefined || s === legs[k]) continue; if (s < legs[k]) return "other"; high = true; }
  return high ? "high" : "same";
}
const issue = (key: string, kind: StatIssue["kind"], title: string, at: unknown, sides: [SideCheck, SideCheck]): StatIssue | null => {
  const c = sides.map(s => compare(s.saved, s.legs));
  if (c.every(x => x === "same")) return null;
  return { key, kind, title, at: at ? new Date(at as string).toISOString() : null, sides, fixable: !c.includes("other") };
};

export async function ensureStatCorrections(db: Pick<Db, "execute">): Promise<void> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS stat_corrections (key TEXT PRIMARY KEY, before JSONB NOT NULL, after JSONB NOT NULL, corrected_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
}

type LegVisit = { by: "W" | "L"; score: number; n: number };
function leagueIssue(r: any): StatIssue | null {
  const visits = (r.legs as { visits: LegVisit[] }[]).flatMap(l => l.visits);
  const side = (by: "W" | "L", p: "winner" | "loser"): SideCheck => ({ name: r[`${p}_name`], legs: totalsOf(visits.filter(v => v.by === by)),
    saved: { darts: num(r[`${p}_darts`]), s100: num(r[`${p}_100s`]), s140: num(r[`${p}_140s`]), s170: num(r[`${p}_170s`]), s180: num(r[`${p}_180s`]) } });
  return issue(`match:${r.id}`, "league", "League match", r.played_at, [side("W", "winner"), side("L", "loser")]);
}

type StatRow = { label: string; a: string; b: string };
type NightStats = { legs?: { v: [0 | 1, number, number, number][] }[]; summary?: { kind?: string; rows?: StatRow[] } };
const LABEL: Partial<Record<keyof Totals, string>> = { darts: "Darts thrown", s100: "100+", s140: "140+", s180: "180s" };
function nightIssue(key: string, r: any): StatIssue | null {
  const st = r.stats as NightStats | null;
  if (st?.summary?.kind !== "x01" || !st.legs?.length || !st.summary.rows?.length) return null;
  const rows = st.summary.rows;
  const side = (p: 0 | 1, name: string): SideCheck => ({ name, legs: totalsOf(st.legs!.flatMap(l => l.v).filter(v => v[0] === p).map(v => ({ score: v[1], n: v[3] }))),
    saved: Object.fromEntries(Object.entries(LABEL).map(([k, label]) => [k, num(rows.find(x => x.label === label)?.[p === 0 ? "a" : "b"])])) });
  return issue(key, "tournament", String(r.tournament ?? "Tournament"), r.at, [side(0, r.name_a ?? "Player 1"), side(1, r.name_b ?? "Player 2")]);
}
/** The saved rows with the leg record's totals (and the average they make). */
export function correctedSummary(st: NightStats): NightStats {
  const at = (p: 0 | 1) => { const v = st.legs!.flatMap(l => l.v).filter(x => x[0] === p); const t = totalsOf(v.map(x => ({ score: x[1], n: x[3] }))); return { ...t, avg: t.darts ? ((v.reduce((n, x) => n + x[1], 0) / t.darts) * 3).toFixed(1) : "0.0" }; };
  const a = at(0), b = at(1);
  const rows = st.summary!.rows!.map(r => {
    if (r.label === "3-dart average") return { ...r, a: a.avg, b: b.avg };
    const k = (Object.keys(LABEL) as (keyof Totals)[]).find(x => LABEL[x] === r.label);
    return k ? { ...r, a: String(a[k]), b: String(b[k]) } : r;
  });
  return { ...st, summary: { ...st.summary, rows } };
}

const leagueRows = (db: Pick<Db, "execute">, id?: number, lock = false) => db.execute(sql`SELECT m.id, m.winner_name, m.loser_name, m.played_at, l.legs,
    m.winner_darts, m.winner_100s, m.winner_140s, m.winner_170s, m.winner_180s, m.loser_darts, m.loser_100s, m.loser_140s, m.loser_170s, m.loser_180s
  FROM matches m JOIN match_legs l ON l.match_id = m.id WHERE l.source = 'scorer' ${id ? sql`AND m.id = ${id}` : sql``} ORDER BY m.id DESC ${lock ? sql`FOR UPDATE OF m` : sql``}`);
const fixtureRows = (db: Pick<Db, "execute">, id?: string, lock = false) => db.execute(sql`SELECT f.id, f.result_stats AS stats, f.played_at AS at, t.name AS tournament, a.display_name AS name_a, b.display_name AS name_b
  FROM tournament_fixtures f JOIN tournaments t ON t.id = f.tournament_id LEFT JOIN tournament_entries a ON a.id = f.side_a_entry_id LEFT JOIN tournament_entries b ON b.id = f.side_b_entry_id
  WHERE f.result_stats ? 'legs' ${id ? sql`AND f.id::text = ${id}` : sql``} ORDER BY f.played_at DESC ${lock ? sql`FOR UPDATE OF f` : sql``}`);
const nightRows = (db: Pick<Db, "execute">, id?: string, lock = false) => db.execute(sql`SELECT n.id, n.stats, n.played_at AS at, t.name AS tournament, a.display_name AS name_a, b.display_name AS name_b
  FROM tournament_nights n JOIN tournament_fixtures f ON f.id = n.fixture_id JOIN tournaments t ON t.id = f.tournament_id LEFT JOIN tournament_entries a ON a.id = f.side_a_entry_id LEFT JOIN tournament_entries b ON b.id = f.side_b_entry_id
  WHERE n.stats ? 'legs' ${id ? sql`AND n.id::text = ${id}` : sql``} ORDER BY n.played_at DESC ${lock ? sql`FOR UPDATE OF n` : sql``}`);

export async function checkStats(db: Db): Promise<StatCheck> {
  await ensureStatCorrections(db);
  const [m, f, n, c] = [await leagueRows(db), await fixtureRows(db), await nightRows(db), await db.execute(sql`SELECT COUNT(*)::int AS n FROM stat_corrections`)];
  const issues = [...m.rows.map(leagueIssue), ...f.rows.map(r => nightIssue(`fixture:${r.id}`, r)), ...n.rows.map(r => nightIssue(`night:${r.id}`, r))].filter((x): x is StatIssue => !!x);
  return { checkedLeague: m.rows.length, checkedTournament: f.rows.length + n.rows.length, issues, corrected: Number(c.rows[0]?.n ?? 0) };
}

const COLS = ["winner_darts", "winner_100s", "winner_140s", "winner_170s", "winner_180s", "loser_darts", "loser_100s", "loser_140s", "loser_170s", "loser_180s"] as const;
const setMatch = (tx: Pick<Db, "execute">, id: number, v: Record<string, unknown>) => tx.execute(sql`UPDATE matches SET ${sql.join(COLS.map(c => sql`${sql.raw(c)} = ${(v[c] ?? null) as number | null}`), sql`, `)} WHERE id = ${id}`);
const setStats = (tx: Pick<Db, "execute">, kind: string, id: string, st: unknown) => kind === "fixture"
  ? tx.execute(sql`UPDATE tournament_fixtures SET result_stats = ${JSON.stringify(st)}::jsonb WHERE id::text = ${id}`)
  : tx.execute(sql`UPDATE tournament_nights SET stats = ${JSON.stringify(st)}::jsonb WHERE id::text = ${id}`);

/** Correct the listed ones. Each is worked out again here, so a match that changed in between can't be written wrongly. */
export async function correctStats(db: Db, keys: string[]): Promise<{ corrected: string[] }> {
  await ensureStatCorrections(db);
  const corrected: string[] = [];
  for (const key of [...new Set(keys)]) {
    const [kind, id] = key.split(":");
    await db.transaction(async tx => {
      let before: unknown, after: unknown;
      if (kind === "match" && Number(id) > 0) {
        const r = (await leagueRows(tx, Number(id), true)).rows[0], i = r && leagueIssue(r);
        if (!i?.fixable) return;
        const next: Record<string, unknown> = {};
        // A total that was never saved stays blank rather than being filled in.
        (["winner", "loser"] as const).forEach((p, s) => { const l = i.sides[s].legs; for (const [c, k] of [["darts", "darts"], ["100s", "s100"], ["140s", "s140"], ["170s", "s170"], ["180s", "s180"]] as const) next[`${p}_${c}`] = r[`${p}_${c}`] == null ? null : l[k]; });
        before = Object.fromEntries(COLS.map(c => [c, r[c]])); after = next;
        await setMatch(tx, Number(id), next);
      } else if ((kind === "fixture" || kind === "night") && id) {
        const r = (await (kind === "fixture" ? fixtureRows : nightRows)(tx, id, true)).rows[0], i = r && nightIssue(key, r);
        if (!i?.fixable) return;
        before = r.stats; after = correctedSummary(r.stats);
        await setStats(tx, kind, id, after);
      } else return;
      await tx.execute(sql`INSERT INTO stat_corrections (key, before, after) VALUES (${key}, ${JSON.stringify(before)}::jsonb, ${JSON.stringify(after)}::jsonb) ON CONFLICT (key) DO NOTHING`);
      corrected.push(key);
    });
  }
  return { corrected };
}

/** Start-up: correct every old match that needs it. Running it again finds nothing left to do. */
export async function correctOldStats(db: Db): Promise<{ checked: number; corrected: number; leftAlone: number }> {
  const c = await checkStats(db);
  const r = await correctStats(db, c.issues.filter(i => i.fixable).map(i => i.key));
  return { checked: c.checkedLeague + c.checkedTournament, corrected: r.corrected.length, leftAlone: c.issues.length - r.corrected.length };
}

/** Put every correction back to exactly what it was. */
export async function restoreStats(db: Db): Promise<number> {
  await ensureStatCorrections(db);
  return db.transaction(async tx => {
    const rows = (await tx.execute(sql`SELECT key, before FROM stat_corrections FOR UPDATE`)).rows;
    for (const r of rows) { const [kind, id] = String(r.key).split(":"); if (kind === "match") await setMatch(tx, Number(id), r.before); else await setStats(tx, kind, id, r.before); }
    await tx.execute(sql`DELETE FROM stat_corrections`);
    return rows.length;
  });
}
