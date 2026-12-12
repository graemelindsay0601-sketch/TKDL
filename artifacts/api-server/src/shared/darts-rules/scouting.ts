/**
 * Scouting Reports ("Darts DNA"): a plain-English read on how a player plays, built only from what the app
 * already records: league results (each league match is one leg), the scoring and checkout counts entered on
 * the scorer, and where their logged darts land. Pure, so the profile page, tests and anything else agree.
 */

export type ScoutMatch = {
  won: boolean;
  opponentId: number;
  opponent: string;
  gameType: string;
  playedAt: string; // ISO
  darts: number | null; // darts this player threw in the leg
  tons: number; // visits of 100+ (all buckets added together)
  t180: number;
  coAttempts: number | null;
  coHits: number | null;
  upsetWin?: boolean; // won as the underdog
  upsetLoss?: boolean; // lost as the favourite
};

export type ScoutCell = { seg: number; mult: number; n: number };

export type ScoutNumbers = {
  legs: number; // X01 legs with darts recorded
  avg: number | null; // 3-dart average in 501 legs won (501 / darts * 3)
  tonsPerLeg: number | null; // 100+ visits per X01 leg (each league match is one leg)
  checkoutPct: number | null; // checkout darts hit, %
  coDarts: number; // checkout darts thrown
  oneEighties: number;
};

export const SCOUT_MIN_LEGS = 8; // below this the numbers are too thin to read a style from
const MIN_MEET = 3;

const isX01 = (g: string) => /^(501|301|x01)(?!_handicap)/i.test(g) && !/handicap/i.test(g);
const is501 = (g: string) => /^501/i.test(g);
const fmt = (g: string): "501" | "301" | "cricket" | null => (/^501/i.test(g) ? "501" : /^301/i.test(g) ? "301" : /^cricket/i.test(g) ? "cricket" : null);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** The headline numbers for one player's matches. Also used for every other player to build the league baseline. */
export function scoutNumbers(ms: ScoutMatch[]): ScoutNumbers {
  let legs = 0, darts = 0, tons = 0, one80 = 0, coA = 0, coH = 0, winDarts = 0, wins501 = 0;
  for (const m of ms) {
    if (!isX01(m.gameType) || m.darts == null || m.darts <= 0) continue;
    legs++; darts += m.darts; tons += m.tons; one80 += m.t180;
    if (m.coAttempts && m.coAttempts > 0) { coA += m.coAttempts; coH += Math.min(m.coHits ?? 0, m.coAttempts); }
    if (m.won && is501(m.gameType) && m.darts >= 9) { winDarts += m.darts; wins501++; }
  }
  return {
    legs,
    avg: wins501 > 0 ? r1((501 / (winDarts / wins501)) * 3) : null,
    tonsPerLeg: legs > 0 ? r1(tons / legs) : null,
    checkoutPct: coA >= 5 ? pct(coH, coA) : null,
    coDarts: coA,
    oneEighties: one80,
  };
}

export type ScoutLeague = { players: number; avg: number[]; tonsPerLeg: number[]; checkoutPct: number[] };

/** Collect every qualifying player's numbers into sorted lists (high to low) for ranking. */
export function scoutLeague(all: ScoutNumbers[]): ScoutLeague {
  const q = all.filter(n => n.legs >= SCOUT_MIN_LEGS);
  const col = (k: "avg" | "tonsPerLeg" | "checkoutPct") => q.map(n => n[k]).filter((v): v is number => v != null).sort((a, b) => b - a);
  return { players: q.length, avg: col("avg"), tonsPerLeg: col("tonsPerLeg"), checkoutPct: col("checkoutPct") };
}

const median = (xs: number[]) => (xs.length ? xs[Math.floor((xs.length - 1) / 2)] : null);
/** 1-based rank of v in a high-to-low list (ties share the better rank). */
const rankOf = (v: number, xs: number[]) => xs.filter(x => x > v).length + 1;
/** 0 (bottom) to 1 (top); ties count half, so a league of equal numbers puts everyone in the middle. */
const pctile = (v: number, xs: number[]) => (xs.length <= 1 ? 0.5 : (xs.filter(x => x < v).length + 0.5 * (xs.filter(x => x === v).length - 1)) / (xs.length - 1));
/** How far from the league middle a number must be before it's called a strength or a weakness. */
const GAP = { avg: 2, tonsPerLeg: 0.3, checkoutPct: 4 } as const;

export type ScoutStat = { key: string; label: string; value: string; league: string | null; rank: number | null; of: number; tone: "good" | "bad" | "neutral" };
export type ScoutReport = {
  player: { id: number; name: string };
  matches: number;
  legs: number;
  archetype: { key: string; name: string; line: string };
  stats: ScoutStat[];
  formats: { key: string; label: string; played: number; winPct: number }[];
  form: { last: ("W" | "L")[]; streak: { kind: "W" | "L"; n: number } | null };
  lateNight: { early: number; late: number; earlyN: number; lateN: number } | null;
  targets: { treble: { seg: number; share: number } | null; double: { seg: number; share: number } | null; darts: number };
  opponents: { best: { id: number; name: string; wins: number; losses: number } | null; toughest: { id: number; name: string; wins: number; losses: number } | null };
  upsets: { pulled: number; suffered: number };
  strengths: string[];
  weaknesses: string[];
  beat: string[];
  vs: { opponent: string; wins: number; losses: number } | null;
};

const FORMAT_LABEL = { "501": "501", "301": "301", cricket: "Cricket" } as const;
const segName = (s: number) => (s === 25 ? "the bull" : String(s));

export function buildScoutingReport(args: {
  player: { id: number; name: string };
  matches: ScoutMatch[]; // this player's matches, any order
  league: ScoutLeague;
  cells?: ScoutCell[];
  viewer?: { id: number; name: string } | null; // someone else looking: adds "you vs them"
}): ScoutReport {
  const { player, league } = args;
  const ms = [...args.matches].sort((a, b) => a.playedAt.localeCompare(b.playedAt));
  const n = scoutNumbers(ms);
  const enough = n.legs >= SCOUT_MIN_LEGS;

  // Headline numbers against the league
  const stat = (key: "avg" | "tonsPerLeg" | "checkoutPct", label: string, unit: string): ScoutStat | null => {
    const v = n[key];
    if (v == null) return null;
    const col = league[key];
    const med = median(col);
    const ranked = enough && col.length >= 3;
    const p = pctile(v, col);
    return {
      key, label, value: `${v}${unit}`,
      league: med != null ? `${med}${unit}` : null,
      rank: ranked ? rankOf(v, col) : null, of: col.length,
      tone: !ranked || med == null ? "neutral" : p >= 0.67 && v - med >= GAP[key] ? "good" : p <= 0.33 && med - v >= GAP[key] ? "bad" : "neutral",
    };
  };
  const stats = [stat("avg", "Average (501 legs won)", ""), stat("tonsPerLeg", "Tons per leg", ""), stat("checkoutPct", "Checkout darts hit", "%")].filter((s): s is ScoutStat => !!s);
  if (n.oneEighties > 0) stats.push({ key: "180s", label: "180s", value: String(n.oneEighties), league: null, rank: null, of: 0, tone: "neutral" });

  // Win rate by format
  const byFmt = new Map<string, { w: number; p: number }>();
  for (const m of ms) { const f = fmt(m.gameType); if (!f) continue; const e = byFmt.get(f) ?? { w: 0, p: 0 }; e.p++; if (m.won) e.w++; byFmt.set(f, e); }
  const formats = [...byFmt.entries()].filter(([, e]) => e.p >= MIN_MEET)
    .map(([k, e]) => ({ key: k, label: FORMAT_LABEL[k as keyof typeof FORMAT_LABEL], played: e.p, winPct: Math.round((e.w / e.p) * 100) }))
    .sort((a, b) => b.played - a.played);
  const overall = ms.length ? Math.round((ms.filter(m => m.won).length / ms.length) * 100) : 0;

  // Form
  const last = ms.slice(-10).map(m => (m.won ? "W" : "L") as "W" | "L");
  let streak: ScoutReport["form"]["streak"] = null;
  if (ms.length) { const k = ms[ms.length - 1].won ? "W" : "L"; let c = 0; for (let i = ms.length - 1; i >= 0 && (ms[i].won ? "W" : "L") === k; i--) c++; streak = { kind: k, n: c }; }

  // Early in the night (first two matches on a date) against later on
  const byNight = new Map<string, ScoutMatch[]>();
  for (const m of ms) { const d = m.playedAt.slice(0, 10); (byNight.get(d) ?? byNight.set(d, []).get(d)!).push(m); }
  let eW = 0, eN = 0, lW = 0, lN = 0;
  for (const night of byNight.values()) night.forEach((m, i) => { if (i < 2) { eN++; if (m.won) eW++; } else { lN++; if (m.won) lW++; } });
  const lateNight = eN >= 6 && lN >= 6 ? { early: Math.round((eW / eN) * 100), late: Math.round((lW / lN) * 100), earlyN: eN, lateN: lN } : null;

  // Favourite treble bed and double, from logged darts
  const cells = args.cells ?? [];
  const darts = cells.reduce((s, c) => s + c.n, 0);
  const fav = (mult: number) => {
    const xs = cells.filter(c => c.mult === mult && c.seg >= 1 && (c.seg <= 20 || (mult === 2 && c.seg === 25)));
    const tot = xs.reduce((s, c) => s + c.n, 0);
    if (tot < 10) return null;
    const top = xs.reduce((a, c) => (c.n > a.n ? c : a));
    return { seg: top.seg, share: Math.round((top.n / tot) * 100) };
  };
  const targets = { treble: fav(3), double: fav(2), darts };

  // Opponents
  const opp = new Map<number, { id: number; name: string; wins: number; losses: number }>();
  for (const m of ms) { const e = opp.get(m.opponentId) ?? { id: m.opponentId, name: m.opponent, wins: 0, losses: 0 }; e.name = m.opponent; if (m.won) e.wins++; else e.losses++; opp.set(m.opponentId, e); }
  const met = [...opp.values()].filter(o => o.wins + o.losses >= MIN_MEET);
  const rate = (o: { wins: number; losses: number }) => o.wins / (o.wins + o.losses);
  const bestO = [...met].sort((a, b) => rate(b) - rate(a) || b.wins - a.wins)[0] ?? null;
  const toughO = [...met].sort((a, b) => rate(a) - rate(b) || b.losses - a.losses)[0] ?? null;
  const best = bestO && rate(bestO) > 0.5 ? bestO : null;
  const toughest = toughO && rate(toughO) < 0.5 && toughO.id !== best?.id ? toughO : null;

  const upsets = { pulled: ms.filter(m => m.won && m.upsetWin).length, suffered: ms.filter(m => !m.won && m.upsetLoss).length };

  // Style
  const sP = n.tonsPerLeg != null && league.tonsPerLeg.length >= 3 ? pctile(n.tonsPerLeg, league.tonsPerLeg) : null;
  const fP = n.checkoutPct != null && league.checkoutPct.length >= 3 ? pctile(n.checkoutPct, league.checkoutPct) : null;
  const archetype = !enough || sP == null || fP == null
    ? { key: "unknown", name: "Unknown Quantity", line: `Only ${n.legs} scored leg${n.legs === 1 ? "" : "s"} on record so far. The read sharpens after ${SCOUT_MIN_LEGS}.` }
    : sP >= 0.6 && fP >= 0.6 ? { key: "complete", name: "The Complete Package", line: "Scores heavily and finishes clinically. No obvious hole to aim at." }
    : sP >= 0.6 ? { key: "scorer", name: "The Heavy Scorer", line: "Gets to a finish fast, then can leave the door open on the doubles." }
    : fP >= 0.6 ? { key: "assassin", name: "The Assassin", line: "Not the biggest scorer, but give them a look at a double and it's gone." }
    : overall >= 55 ? { key: "grinder", name: "The Grinder", line: "No fireworks, just keeps winning legs. Hard to shake off." }
    : { key: "allround", name: "The All-Rounder", line: "Nothing extreme either way. Wins it on the night." };

  // Plain-English lines
  const strengths: string[] = [], weaknesses: string[] = [], beat: string[] = [];
  const s = (k: string) => stats.find(x => x.key === k);
  const co = s("checkoutPct"), sc = s("tonsPerLeg"), av = s("avg");
  if (co?.tone === "good") strengths.push(`Clinical on the doubles: ${co.value} of checkout darts hit (league ${co.league}).`);
  if (co?.tone === "bad") { weaknesses.push(`Leaky on the doubles: ${co.value} of checkout darts hit (league ${co.league}).`); beat.push("Keep the pressure on at the finish. Their doubles are the weak spot, so make them take a few looks."); }
  if (sc?.tone === "good") strengths.push(`Big scorer: ${sc.value} tons a leg (league ${sc.league}).`);
  if (sc?.tone === "bad") { weaknesses.push(`Light on the heavy scores: ${sc.value} tons a leg (league ${sc.league}).`); beat.push("Get ahead early. They rarely score fast enough to haul you back."); }
  if (av?.tone === "good" && sc?.tone !== "good") strengths.push(`Quick to finish a leg: averaging ${av.value} in 501 legs they win.`);
  const fs = formats.filter(f => f.played >= 5);
  const top = [...fs].sort((a, b) => b.winPct - a.winPct)[0], low = [...fs].sort((a, b) => a.winPct - b.winPct)[0];
  if (top && top.winPct >= overall + 10) strengths.push(`Best at ${top.label}: wins ${top.winPct}% (${top.played} played).`);
  if (low && low !== top && low.winPct <= overall - 10) { weaknesses.push(`Weaker at ${low.label}: wins ${low.winPct}% (${low.played} played).`); beat.push(`If you get the choice, play ${low.label}.`); }
  if (lateNight && lateNight.late <= lateNight.early - 15) { weaknesses.push(`Fades as the night goes on: ${lateNight.early}% early, ${lateNight.late}% later.`); beat.push("Catch them later in the night, when their win rate drops."); }
  if (lateNight && lateNight.late >= lateNight.early + 15) strengths.push(`Gets stronger as the night goes on: ${lateNight.early}% early, ${lateNight.late}% later.`);
  if (upsets.pulled >= 2) strengths.push(`Giant-killer: ${upsets.pulled} wins as the underdog.`);
  if (upsets.suffered >= 2) { weaknesses.push(`Can be caught cold: ${upsets.suffered} losses as the favourite.`); }
  if (toughest) beat.push(`${toughest.name} has their number: ${toughest.wins}–${toughest.losses} to them.`);
  if (targets.treble && targets.treble.seg !== 20 && targets.treble.share >= 30) strengths.push(`Lives on the ${segName(targets.treble.seg)}s, not the 20s: ${targets.treble.share}% of their trebles.`);
  if (targets.double && targets.double.share >= 25) strengths.push(`Favourite double: D${targets.double.seg === 25 ? "B" : targets.double.seg} (${targets.double.share}% of doubles hit).`);

  let vs: ScoutReport["vs"] = null;
  if (args.viewer && args.viewer.id !== player.id) {
    const mine = ms.filter(m => m.opponentId === args.viewer!.id);
    vs = { opponent: args.viewer.name, wins: mine.filter(m => !m.won).length, losses: mine.filter(m => m.won).length };
  }

  return {
    player, matches: ms.length, legs: n.legs, archetype, stats, formats, form: { last, streak }, lateNight, targets,
    opponents: { best, toughest }, upsets,
    strengths: strengths.slice(0, 4), weaknesses: weaknesses.slice(0, 4), beat: beat.slice(0, 3), vs,
  };
}
