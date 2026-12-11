// Season Awards: the end-of-season honours for each singles league season, worked out from the
// season's matches. Each award has a winner and up to three nominees (shown on TKDL LIVE's awards
// show). Winning one earns an exclusive tag for that award (-sa- infix, earned only, never sold),
// and award counts unlock collection rewards.

export type AwardMatch = {
  winnerId: number; loserId: number; stake: number; upset: boolean; eloChange: number; playedAt: string;
  w180: number; l180: number; w100: number; l100: number; w140: number; l140: number; w170: number; l170: number;
  wCoA: number | null; wCoH: number | null; lCoA: number | null; lCoH: number | null;
};
export type AwardInput = { matches: AwardMatch[]; names: Record<number, string>; championId: number | null };

export type Nominee = { playerId: number; name: string; value: number; stat: string };
export type Award = { key: string; title: string; blurb: string; icon: AwardIcon; winners: Nominee[]; nominees: Nominee[] };
export type AwardIcon = "crown" | "trophy" | "target" | "flame" | "zap" | "swords" | "trending" | "star" | "shield" | "award";

export type AwardDef = { key: string; title: string; blurb: string; icon: AwardIcon; tag: string; color: string };
export const AWARD_DEFS: AwardDef[] = [
  { key: "champion", title: "League Champion", blurb: "Top of the table when the season closed.", icon: "crown", tag: "CHAMPION", color: "#ffd24a" },
  { key: "player", title: "Player of the Season", blurb: "Best win rate across the season (a fair share of games needed).", icon: "star", tag: "PLAYER OF THE SEASON", color: "#ff4fd8" },
  { key: "wins", title: "Winning Machine", blurb: "Most league wins.", icon: "trophy", tag: "WINNING MACHINE", color: "#ff2d55" },
  { key: "streak", title: "Hot Streak", blurb: "Longest run of wins in a row.", icon: "flame", tag: "HOT STREAK", color: "#ff8c00" },
  { key: "climber", title: "Climber of the Season", blurb: "Biggest ELO gain over the season.", icon: "trending", tag: "CLIMBER", color: "#19c3c8" },
  { key: "giant", title: "Giant Killer", blurb: "Most upset wins.", icon: "swords", tag: "GIANT KILLER", color: "#a855f7" },
  { key: "big_match", title: "Big-Match Player", blurb: "Most points won from the stakes.", icon: "award", tag: "BIG-MATCH PLAYER", color: "#ffb36b" },
  { key: "maximums", title: "Maximum Power", blurb: "Most 180s.", icon: "zap", tag: "MAXIMUM POWER", color: "#ff005c" },
  { key: "tons", title: "Ton Machine", blurb: "Most 100+ visits.", icon: "target", tag: "TON MACHINE", color: "#7fb4ff" },
  { key: "checkout", title: "Checkout King", blurb: "Best checkout rate (10 or more darts at a double).", icon: "target", tag: "CHECKOUT KING", color: "#33e08a" },
  { key: "ever_present", title: "Ever Present", blurb: "Most league matches played.", icon: "shield", tag: "EVER PRESENT", color: "#9fb4d6" },
  { key: "rivalry", title: "Rivalry of the Season", blurb: "The pair who met most often, closest record breaking ties.", icon: "swords", tag: "RIVALRY OF THE SEASON", color: "#ff6a00" },
];
export const AWARD_KEYS = AWARD_DEFS.map(a => a.key);
const DEF = Object.fromEntries(AWARD_DEFS.map(a => [a.key, a])) as Record<string, AwardDef>;

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

/** Rank players by a value (higher is better), ties broken by player id for a stable order. */
function rank(m: Map<number, number>, names: Record<number, string>, stat: (v: number, id: number) => string, min = 1): Nominee[] {
  return [...m.entries()].filter(([, v]) => v >= min).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3)
    .map(([id, v]) => ({ playerId: id, name: names[id] ?? `Player ${id}`, value: v, stat: stat(v, id) }));
}
function make(key: string, nominees: Nominee[], winners?: Nominee[]): Award | null {
  if (!nominees.length) return null;
  const d = DEF[key];
  // Joint winners when the top value is shared.
  const top = winners ?? nominees.filter(n => n.value === nominees[0].value);
  return { key, title: d.title, blurb: d.blurb, icon: d.icon, winners: top, nominees };
}

export function seasonAwards(input: AwardInput): Award[] {
  const { matches, names } = input;
  const add = (m: Map<number, number>, id: number, v: number) => m.set(id, (m.get(id) ?? 0) + v);
  const played = new Map<number, number>(), wins = new Map<number, number>(), upsets = new Map<number, number>(), stake = new Map<number, number>();
  const s180 = new Map<number, number>(), tons = new Map<number, number>(), elo = new Map<number, number>();
  const coA = new Map<number, number>(), coH = new Map<number, number>();
  for (const m of matches) {
    add(played, m.winnerId, 1); add(played, m.loserId, 1); add(wins, m.winnerId, 1);
    if (m.upset) add(upsets, m.winnerId, 1);
    add(stake, m.winnerId, m.stake || 0);
    add(s180, m.winnerId, m.w180 || 0); add(s180, m.loserId, m.l180 || 0);
    add(tons, m.winnerId, (m.w100 || 0) + (m.w140 || 0) + (m.w170 || 0) + (m.w180 || 0));
    add(tons, m.loserId, (m.l100 || 0) + (m.l140 || 0) + (m.l170 || 0) + (m.l180 || 0));
    add(elo, m.winnerId, m.eloChange || 0); add(elo, m.loserId, -(m.eloChange || 0));
    if (m.wCoA != null) { add(coA, m.winnerId, m.wCoA); add(coH, m.winnerId, m.wCoH ?? 0); }
    if (m.lCoA != null) { add(coA, m.loserId, m.lCoA); add(coH, m.loserId, m.lCoH ?? 0); }
  }
  const most = Math.max(0, ...played.values());
  const out: (Award | null)[] = [];

  if (input.championId != null && names[input.championId] != null) {
    const c = { playerId: input.championId, name: names[input.championId], value: 1, stat: `${wins.get(input.championId) ?? 0}W–${(played.get(input.championId) ?? 0) - (wins.get(input.championId) ?? 0)}L` };
    out.push({ key: "champion", title: DEF.champion.title, blurb: DEF.champion.blurb, icon: "crown", winners: [c], nominees: [c] });
  }
  // Player of the Season: win rate, with at least 5 games and a third of the busiest player's games.
  const need = Math.max(5, Math.ceil(most / 3));
  const rate = new Map<number, number>();
  for (const [id, n] of played) if (n >= need) rate.set(id, (wins.get(id) ?? 0) / n);
  out.push(make("player", rank(rate, names, (v, id) => `${pct(v)} · ${wins.get(id) ?? 0}W from ${played.get(id)}`, 0.0001)));
  out.push(make("wins", rank(wins, names, v => `${v} win${v === 1 ? "" : "s"}`)));
  // Longest win streak, in date order.
  const streak = new Map<number, number>(), cur = new Map<number, number>();
  for (const m of [...matches].sort((a, b) => a.playedAt.localeCompare(b.playedAt))) {
    const w = (cur.get(m.winnerId) ?? 0) + 1; cur.set(m.winnerId, w); streak.set(m.winnerId, Math.max(streak.get(m.winnerId) ?? 0, w));
    cur.set(m.loserId, 0);
  }
  out.push(make("streak", rank(streak, names, v => `${v} wins in a row`, 3)));
  out.push(make("climber", rank(elo, names, v => `+${v} ELO`)));
  out.push(make("giant", rank(upsets, names, v => `${v} upset win${v === 1 ? "" : "s"}`)));
  out.push(make("big_match", rank(stake, names, v => `${v} points won`)));
  out.push(make("maximums", rank(s180, names, v => `${v} × 180`)));
  out.push(make("tons", rank(tons, names, v => `${v} visits of 100+`)));
  const co = new Map<number, number>();
  for (const [id, a] of coA) if (a >= 10) co.set(id, (coH.get(id) ?? 0) / a);
  out.push(make("checkout", rank(co, names, (v, id) => `${pct(v)} (${coH.get(id) ?? 0}/${coA.get(id)})`, 0.0001)));
  out.push(make("ever_present", rank(played, names, v => `${v} matches`)));
  // Rivalry: the pair with most meetings; closest head-to-head breaks ties. Both players win it.
  const pairs = new Map<string, { a: number; b: number; n: number; aw: number }>();
  for (const m of matches) {
    const [a, b] = m.winnerId < m.loserId ? [m.winnerId, m.loserId] : [m.loserId, m.winnerId];
    const p = pairs.get(`${a}-${b}`) ?? { a, b, n: 0, aw: 0 };
    p.n++; if (m.winnerId === a) p.aw++;
    pairs.set(`${a}-${b}`, p);
  }
  const best = [...pairs.values()].filter(p => p.n >= 3).sort((x, y) => y.n - x.n || Math.abs(2 * x.aw - x.n) - Math.abs(2 * y.aw - y.n) || x.a - y.a)[0];
  if (best) {
    // Name who leads, so the line reads the same on both players' cards.
    const lead = best.aw === best.n - best.aw ? "level" : `${names[best.aw > best.n - best.aw ? best.a : best.b] ?? "Player"} leads`;
    const hi = Math.max(best.aw, best.n - best.aw), lo = Math.min(best.aw, best.n - best.aw);
    const stat = `${best.n} meetings · ${lead === "level" ? `level ${hi}–${lo}` : `${lead} ${hi}–${lo}`}`;
    const both = [best.a, best.b].map(id => ({ playerId: id, name: names[id] ?? `Player ${id}`, value: best.n, stat }));
    out.push({ key: "rivalry", title: DEF.rivalry.title, blurb: DEF.rivalry.blurb, icon: "swords", winners: both, nominees: both });
  }
  return out.filter((a): a is Award => !!a);
}

// ── Rewards ──────────────────────────────────────────────────────────────────

export type SeasonAwardReward = { id: string; category: string; name: string; rarity: string; color?: string; glow?: string; gradient?: string; iconKey?: string; earnedBy: string; key?: string; need?: number };
export const awardTagId = (key: string) => `tag-sa-${key.replace(/_/g, "-")}`;
export const SEASON_AWARD_REWARDS: SeasonAwardReward[] = [
  ...AWARD_DEFS.map(a => ({ id: awardTagId(a.key), category: "LEADERBOARD_TAG", name: a.tag, rarity: a.key === "champion" || a.key === "player" ? "LEGENDARY" : "EPIC",
    color: a.color, earnedBy: `Win ${a.title} at the Season Awards`, key: a.key })),
  { id: "sticker-sa-nominated", category: "STICKER", name: "Nominated", rarity: "RARE", iconKey: "🏅", earnedBy: "Be nominated at the Season Awards", need: 0 },
  { id: "banner-sa-decorated", category: "BANNER", name: "Decorated", rarity: "LEGENDARY", glow: "#ffd24a", need: 3,
    gradient: "linear-gradient(125deg,rgba(255,210,74,.7) 0%,rgba(20,12,4,.95) 45%,rgba(255,45,85,.35) 100%)", earnedBy: "Win 3 Season Awards" },
  { id: "frame-sa-hall-of-fame", category: "FRAME", name: "Hall of Fame", rarity: "LEGENDARY", color: "#ffd24a", glow: "#ff4fd8", need: 10, earnedBy: "Win 10 Season Awards" },
  { id: "name-sa-legend", category: "NAME_STYLE", name: "Legend of the Oche", rarity: "LEGENDARY", glow: "#ffd24a", need: 25,
    gradient: "linear-gradient(90deg,#b67f00,#ffd24a,#fff6cf,#ffd24a,#b67f00)", earnedBy: "Win 25 Season Awards" },
];
export const SEASON_AWARD_EARNED_BY: Record<string, string> = Object.fromEntries(SEASON_AWARD_REWARDS.map(r => [r.id, r.earnedBy]));

/** Unlocks from the awards a player has won (keys, one per award won) and whether they've been nominated. */
export function seasonAwardUnlocks(wonKeys: string[], nominated: boolean): string[] {
  const out = new Set<string>();
  for (const k of wonKeys) out.add(awardTagId(k));
  if (nominated || wonKeys.length) out.add("sticker-sa-nominated");
  for (const r of SEASON_AWARD_REWARDS) if (r.need && wonKeys.length >= r.need) out.add(r.id);
  return [...out];
}
