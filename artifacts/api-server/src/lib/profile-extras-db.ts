// Profile 2.0 part 2, server side: Personal Bests, Signature Finish, Last Night and the Showcase.
// Everything comes from real games: league matches (and their dart logs / Cricket-ATW stats) and,
// for the finishing habits, practice sessions scored per dart.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { loadLegFacts, type NamedLegFact } from "./leg-records-db";
import { fastest, biggestCheckout } from "./leg-records";
import { ensureMatchDartLogs } from "../routes/match-darts";
import { ensureMatchGameStats } from "../routes/match-game-stats";
import { CARD_GAMES, cardGameOf, gameCard, type CardGame, type CardMatch } from "../shared/darts-rules/player-ratings";
import { practiceSeats } from "./practice-seats";

async function rows(q: ReturnType<typeof sql>): Promise<any[]> { return (await db.execute(q)).rows as any[]; }
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);

export type PB = { key: string; label: string; value: number; display: string; at: string | null; opponent: string | null; matchId: number | null; source: "league" | "practice" | "career"; leagueRecord?: boolean };

/** A player's personal bests, each with when and against whom (league unless marked). */
export async function personalBests(pid: number): Promise<PB[]> {
  await Promise.all([ensureMatchDartLogs(), ensureMatchGameStats()]);
  const out: PB[] = [];
  const opp = sql`CASE WHEN m.winner_id = ${pid} THEN m.loser_name ELSE m.winner_name END`;
  const side = (w: string, l: string) => sql.raw(`CASE WHEN m.winner_id = ${pid} THEN m.${w} ELSE m.${l} END`);
  const one = async (key: string, label: string, q: ReturnType<typeof sql>, display: (v: number) => string, source: PB["source"] = "league") => {
    const r = (await rows(q))[0];
    if (r && r.v != null && Number(r.v) > 0) out.push({ key, label, value: Number(r.v), display: display(Number(r.v)), at: iso(r.at), opponent: r.opp ?? null, matchId: r.id == null ? null : Number(r.id), source });
  };
  // Darts and checkouts are per leg, from the recorded legs: a 3-leg match is never "67 darts".
  const [legs, allLegs] = await Promise.all([loadLegFacts({ playerId: pid }).catch(() => []), loadLegFacts().catch(() => [])]);
  const fromLeg = (key: string, label: string, f: NamedLegFact | null, value: number | null | undefined, display: (v: number) => string, leagueBest: number | null | undefined) => {
    if (f && value != null) out.push({ key, label, value, display: display(value), at: f.at, opponent: f.opponent, matchId: f.matchId, source: "league", leagueRecord: leagueBest === value });
  };
  for (const start of [501, 301] as const) {
    const f = fastest(legs, start);
    fromLeg(`fewest${start}`, `Fastest leg · ${start}`, f, f?.darts, v => `${v} darts`, fastest(allLegs, start)?.darts);
  }
  await one("most180", "Most 180s in a match", sql`SELECT m.id, ${side("winner_180s", "loser_180s")} v, m.played_at at, ${opp} opp FROM matches m
    WHERE (m.winner_id = ${pid} OR m.loser_id = ${pid}) ORDER BY v DESC NULLS LAST, m.played_at ASC LIMIT 1`, v => `${v} × 180`);
  await one("mostTons", "Most 100+ visits in a match", sql`SELECT m.id, COALESCE(${side("winner_100s", "loser_100s")}, 0) + COALESCE(${side("winner_140s", "loser_140s")}, 0)
    + COALESCE(${side("winner_170s", "loser_170s")}, 0) + COALESCE(${side("winner_180s", "loser_180s")}, 0) v, m.played_at at, ${opp} opp FROM matches m
    WHERE (m.winner_id = ${pid} OR m.loser_id = ${pid}) ORDER BY v DESC NULLS LAST, m.played_at ASC LIMIT 1`, v => `${v} visits`);
  // Highest checkout: the visit that won any leg (including legs won in a match lost).
  { const f = biggestCheckout(legs); fromLeg("checkout", "Highest checkout", f, f?.checkout, v => String(v), biggestCheckout(allLegs)?.checkout); }
  if (!out.some(p => p.key === "checkout")) {
    await one("checkout", "Highest checkout", sql`WITH s AS (SELECT ps.id, ps.created_at, ps.session_data->'dartLog' log FROM ${practiceSeats} ps
        WHERE ps.player1_id = ${pid} AND ps.session_data ? 'dartLog' AND ps.p1_checkout_hits > 0 AND ps.winner_idx = 0 AND ps.game_type_key IN (SELECT key FROM game_types WHERE engine = 'X01'))
      SELECT NULL::int id, s.created_at at, NULL opp, (SELECT SUM((d->>'val')::int) FROM jsonb_array_elements(s.log) WITH ORDINALITY t(d, ord)
        WHERE ord > jsonb_array_length(s.log) - ((jsonb_array_length(s.log) - 1) % 3 + 1)) v FROM s ORDER BY v DESC NULLS LAST LIMIT 1`,
      v => String(v), "practice");
    const p = out.find(x => x.key === "checkout");
    if (p && p.value > 170) out.splice(out.indexOf(p), 1); // not a real checkout
  }
  await one("bestMpr", "Best cricket MPR", sql`SELECT m.id, m.played_at at, ${opp} opp,
      ROUND((CASE WHEN m.winner_id = ${pid} THEN (g.winner->>'marks')::numeric / NULLIF((g.winner->>'darts')::numeric / 3, 0) ELSE (g.loser->>'marks')::numeric / NULLIF((g.loser->>'darts')::numeric / 3, 0) END) * 100) v
    FROM match_game_stats g JOIN matches m ON m.id = g.match_id WHERE g.game = 'cricket' AND (m.winner_id = ${pid} OR m.loser_id = ${pid}) ORDER BY v DESC NULLS LAST LIMIT 1`,
    v => (v / 100).toFixed(2));
  await one("fewestAtw", "Fewest darts · Around the World", sql`SELECT m.id, (g.winner->>'darts')::int v, m.played_at at, m.loser_name opp
    FROM match_game_stats g JOIN matches m ON m.id = g.match_id WHERE g.game = 'atw' AND m.winner_id = ${pid} ORDER BY v ASC NULLS LAST LIMIT 1`, v => `${v} darts`);
  await one("upset", "Biggest scalp", sql`SELECT m.id, m.elo_change v, m.played_at at, m.loser_name opp FROM matches m
    WHERE m.winner_id = ${pid} AND m.elo_change > 16 ORDER BY m.elo_change DESC, m.played_at ASC LIMIT 1`, v => `+${v} ELO`);
  const p = (await rows(sql`SELECT longest_win_streak s, career_peak_elo e FROM players WHERE id = ${pid}`))[0];
  if (p?.s > 1) out.push({ key: "streak", label: "Longest win streak", value: Number(p.s), display: `${p.s} wins`, at: null, opponent: null, matchId: null, source: "career" });
  if (p?.e) out.push({ key: "peakElo", label: "Peak ELO", value: Number(p.e), display: String(p.e), at: null, opponent: null, matchId: null, source: "career" });
  return out;
}

/** Finishing habits from every per-dart leg the player won (league dart logs and practice). */
export async function signatureFinish(pid: number) {
  await ensureMatchDartLogs();
  const legs = await rows(sql`
    SELECT l.winner_darts log FROM match_dart_logs l JOIN matches m ON m.id = l.match_id
      WHERE m.winner_id = ${pid} AND m.game_type ~* '^(501|301)' AND jsonb_array_length(l.winner_darts) > 0
    UNION ALL
    SELECT ps.session_data->'dartLog' FROM ${practiceSeats} ps
      WHERE ps.player1_id = ${pid} AND ps.session_data ? 'dartLog' AND ps.winner_idx = 0 AND ps.p1_checkout_hits > 0
        AND ps.game_type_key IN (SELECT key FROM game_types WHERE engine = 'X01')`);
  const doubles = new Map<string, number>(), checkouts = new Map<number, number>();
  let finishes = 0;
  for (const { log } of legs) {
    const darts = Array.isArray(log) ? log.filter((d: any) => d && !d.typed && d.seg != null) : [];
    if (!darts.length) continue;
    const last = darts[darts.length - 1];
    const isDouble = Number(last.mult) === 2 || (Number(last.seg) === 25 && Number(last.mult) === 2);
    if (!isDouble) continue;
    finishes++;
    const lab = Number(last.seg) === 25 ? "Bull" : `D${last.seg}`;
    doubles.set(lab, (doubles.get(lab) ?? 0) + 1);
    const n = darts.length, inVisit = (n - 1) % 3 + 1;
    const co = darts.slice(n - inVisit).reduce((s: number, d: any) => s + Number(d.val ?? 0), 0);
    if (co >= 2 && co <= 170) checkouts.set(co, (checkouts.get(co) ?? 0) + 1);
  }
  const trebles = await rows(sql`SELECT (d->>'seg')::int seg, COUNT(*)::int n FROM (
      SELECT jsonb_array_elements(session_data->'dartLog') d FROM ${practiceSeats} ps WHERE player1_id = ${pid} AND session_data ? 'dartLog'
      UNION ALL SELECT jsonb_array_elements(CASE WHEN m.winner_id = ${pid} THEN l.winner_darts ELSE l.loser_darts END)
      FROM match_dart_logs l JOIN matches m ON m.id = l.match_id WHERE m.winner_id = ${pid} OR m.loser_id = ${pid}) t
    WHERE NOT (d ? 'typed') AND (d->>'mult')::int = 3 GROUP BY 1 ORDER BY n DESC LIMIT 3`);
  const top = <K,>(m: Map<K, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  const fav = top(doubles), cos = top(checkouts);
  return {
    finishes,
    favouriteDouble: fav[0] ? { label: fav[0][0], count: fav[0][1], share: Math.round((fav[0][1] / finishes) * 100) } : null,
    otherDoubles: fav.slice(1, 4).map(([label, count]) => ({ label, count })),
    commonCheckout: cos[0] && cos[0][1] > 1 ? { value: cos[0][0], count: cos[0][1] } : null,
    bestCheckout: cos.length ? Math.max(...cos.map(c => c[0])) : null,
    moneyTreble: trebles[0] ? { seg: Number(trebles[0].seg), count: Number(trebles[0].n) } : null,
  };
}

/** The player's most recent league match and what it changed. */
export async function lastNight(pid: number) {
  await ensureMatchGameStats();
  const m = (await rows(sql`SELECT m.*, (m.winner_id = ${pid}) won FROM matches m WHERE m.winner_id = ${pid} OR m.loser_id = ${pid}
    ORDER BY m.played_at DESC LIMIT 1`))[0];
  if (!m) return null;
  const won = !!m.won, stake = Number(m.stake ?? 0), elo = Number(m.elo_change ?? 0);
  const oppId = won ? Number(m.loser_id) : Number(m.winner_id);
  // League position now, and before this match (put this match's points back).
  const table = await rows(sql`SELECT id, points FROM players WHERE COALESCE(is_active, true) AND status NOT IN ('INACTIVE')`);
  const posOf = (pts: Map<number, number>) => [...pts.entries()].sort((a, b) => b[1] - a[1]).findIndex(([id]) => id === pid) + 1;
  const now = new Map(table.map(t => [Number(t.id), Number(t.points)]));
  const before = new Map(now);
  if (before.has(pid)) before.set(pid, before.get(pid)! - (won ? stake : -stake));
  if (before.has(oppId)) before.set(oppId, before.get(oppId)! - (won ? -stake : stake));
  const posNow = now.has(pid) ? posOf(now) : null, posBefore = before.has(pid) ? posOf(before) : null;
  // That game's card overall, with and without this match.
  let card: { game: CardGame; now: number; before: number | null } | null = null;
  const game = cardGameOf(String(m.game_type));
  if (game) {
    const hist = await rows(sql`SELECT (mt.winner_id = ${pid}) won, mt.game_type, mt.elo_change,
        CASE WHEN mt.winner_id = ${pid} THEN mt.winner_darts ELSE mt.loser_darts END darts,
        COALESCE(CASE WHEN mt.winner_id = ${pid} THEN mt.winner_100s ELSE mt.loser_100s END, 0) t100,
        COALESCE(CASE WHEN mt.winner_id = ${pid} THEN mt.winner_140s ELSE mt.loser_140s END, 0) t140,
        COALESCE(CASE WHEN mt.winner_id = ${pid} THEN mt.winner_180s ELSE mt.loser_180s END, 0) t180,
        CASE WHEN mt.winner_id = ${pid} THEN mt.winner_checkout_attempts ELSE mt.loser_checkout_attempts END co_att,
        CASE WHEN mt.winner_id = ${pid} THEN mt.winner_checkout_hits ELSE mt.loser_checkout_hits END co_hit,
        g.game dg, CASE WHEN mt.winner_id = ${pid} THEN g.winner ELSE g.loser END d
      FROM matches mt LEFT JOIN match_game_stats g ON g.match_id = mt.id WHERE mt.winner_id = ${pid} OR mt.loser_id = ${pid} ORDER BY mt.played_at DESC LIMIT 120`);
    const list: CardMatch[] = hist.flatMap(r => {
      const g = cardGameOf(String(r.game_type)); if (!g) return [];
      const d = r.d as any;
      return [{ game: g, won: !!r.won, eloChange: Number(r.elo_change ?? 16), darts: r.darts == null ? null : Number(r.darts), t100: +r.t100, t140: +r.t140, t180: +r.t180,
        coAttempts: r.co_att == null ? null : +r.co_att, coHits: r.co_hit == null ? null : +r.co_hit,
        cricket: r.dg === "cricket" && d ? { darts: +d.darts, visits: +d.visits, marks: +d.marks, bestVisit: +d.bestVisit, nineMarkVisits: +d.nineMarkVisits, blankVisits: +d.blankVisits } : null,
        atw: r.dg === "atw" && d ? { darts: +d.darts, visits: +d.visits, trebleSkips: +d.trebleSkips, doubleSkips: +d.doubleSkips, bullDarts: +d.bullDarts, blankVisits: +d.blankVisits } : null }];
    });
    const a = gameCard(game, list), b = gameCard(game, list.slice(1));
    if (a) card = { game, now: a.overall, before: b?.overall ?? null };
  }
  const mine = (w: string, l: string) => (won ? m[w] : m[l]);
  return {
    matchId: Number(m.id), at: iso(m.played_at), won, opponent: won ? String(m.loser_name) : String(m.winner_name), opponentId: oppId,
    gameType: String(m.game_type), elo: won ? elo : -elo, points: won ? stake : -stake, posNow, posBefore, card,
    darts: mine("winner_darts", "loser_darts") == null ? null : Number(mine("winner_darts", "loser_darts")),
    t180: Number(mine("winner_180s", "loser_180s") ?? 0), upset: won && !!m.was_upset_win,
  };
}

// ── Showcase: up to 3 pinned items, chosen by the player ──
export type ShowcaseItem = { kind: "card"; game: CardGame } | { kind: "pb"; key: string } | { kind: "unlock"; id: string };
let ready: Promise<unknown> | null = null;
const ensureShowcase = () => (ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS player_showcase (player_id INTEGER PRIMARY KEY, items JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch(e => { ready = null; throw e; }));
/** Exclusive (earned, not bought) cosmetics: the same infixes the app treats as exclusive. */
export const EXCLUSIVE_RE = /-(lt|gf|oo|sh|bb|bc|rv|cm|pl|sa)-/;

export async function getShowcase(pid: number): Promise<ShowcaseItem[]> {
  await ensureShowcase();
  const r = (await rows(sql`SELECT items FROM player_showcase WHERE player_id = ${pid}`))[0];
  return Array.isArray(r?.items) ? r.items : [];
}

/** What a player could pin: their unlocked cards, their PBs and the exclusive unlocks they own. */
export async function showcaseOptions(pid: number) {
  const pbs = await personalBests(pid);
  const owned = await rows(sql`SELECT c.id, c.name, c.category, c.rarity, c.color FROM player_cosmetics pc JOIN cosmetic_definitions c ON c.id = pc.cosmetic_id WHERE pc.player_id = ${pid}`);
  return { pbs, unlocks: owned.filter(o => EXCLUSIVE_RE.test(String(o.id))).map(o => ({ id: String(o.id), name: String(o.name), category: String(o.category), rarity: String(o.rarity), color: o.color })) };
}

export async function setShowcase(pid: number, raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 3) return { error: "Pick up to 3" };
  const opts = await showcaseOptions(pid);
  const items: ShowcaseItem[] = [];
  for (const x of raw as any[]) {
    if (x?.kind === "card" && CARD_GAMES.includes(x.game)) items.push({ kind: "card", game: x.game });
    else if (x?.kind === "pb" && opts.pbs.some(p => p.key === x.key)) items.push({ kind: "pb", key: x.key });
    else if (x?.kind === "unlock" && opts.unlocks.some(u => u.id === x.id)) items.push({ kind: "unlock", id: x.id });
    else return { error: "One of those isn't yours to pin" };
  }
  await ensureShowcase();
  await db.execute(sql`INSERT INTO player_showcase (player_id, items, updated_at) VALUES (${pid}, ${JSON.stringify(items)}::jsonb, NOW())
    ON CONFLICT (player_id) DO UPDATE SET items = EXCLUDED.items, updated_at = NOW()`);
  return { items };
}

/** Showcase items with what's needed to draw them (card overall, PB, unlock details). */
export async function resolveShowcase(pid: number, items: ShowcaseItem[], bests: PB[], cards: { game: CardGame; locked: boolean; overall?: number; band?: { id: string; name: string } }[]) {
  const ids = items.flatMap(i => (i.kind === "unlock" ? [i.id] : []));
  const defs = ids.length ? await rows(sql`SELECT c.id, c.name, c.category, c.rarity, c.color, c.gradient FROM cosmetic_definitions c
    JOIN player_cosmetics pc ON pc.cosmetic_id = c.id AND pc.player_id = ${pid} WHERE c.id = ANY(${ids})`) : [];
  return items.flatMap((i): Record<string, unknown>[] => {
    if (i.kind === "card") { const c = cards.find(x => x.game === i.game && !x.locked); return c ? [{ ...i, overall: c.overall, band: c.band }] : []; }
    if (i.kind === "pb") { const b = bests.find(x => x.key === i.key); return b ? [{ ...i, pb: b }] : []; }
    const d = defs.find(x => x.id === i.id);
    return d ? [{ ...i, name: String(d.name), category: String(d.category), rarity: String(d.rarity), color: d.color ?? null, gradient: d.gradient ?? null }] : [];
  });
}
