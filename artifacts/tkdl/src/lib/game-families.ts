/**
 * Game families (Graeme, 20 Dec 2026): the ~90 game types grouped so the picker shows one tile per
 * family instead of a scroll of near-duplicates. 20 X01 cards become one X01 tile with a starting-score
 * slider (101–2001), in/out rules and a handicap; Cricket's four versions become one Cricket tile with
 * a Version choice; and so on.
 *
 * Every choice still resolves to a real game type, so results, stats and achievements keep their keys.
 * The only exception is an X01 start or in/out mix that has no game type of its own (801, 701 Double In,
 * a handicap): that becomes the existing synthetic "x01_handicap" game, which the scorer already plays
 * and the server already labels ("Handicap X01").
 *
 * Pure: no React, no fetching, so it can be tested on its own.
 */
import type { GameTypeOption } from "@/components/game-scorer";

export type Tab = "match" | "practice" | "party" | "mini";
export const TABS: { key: Tab; label: string }[] = [
  { key: "match", label: "Match" }, { key: "practice", label: "Practice" }, { key: "party", label: "Party" }, { key: "mini", label: "Mini" },
];

export type Family = {
  id: string;
  name: string;
  tab: Tab;
  /** Tile colour. */
  color: string;
  /** One-line description on the tile. */
  blurb: string;
  kind: "x01" | "versions" | "single";
  /** The real game types in it, in the order the Version choice lists them. */
  members: GameTypeOption[];
  /** Short name for each member's Version button. */
  label: (g: GameTypeOption) => string;
};

/** The X01 game types the X01 tile covers. Best-of-N keys are left out: legs are picked on the next step. */
export const X01_KEYS = ["501_double_out", "301_double_out", "701_double_out", "1001_double_out", "2001_double_out",
  "501_straight_out", "501_double_in", "301_double_in", "501_treble_out", "501_master_out"];
/** Kept for old results and history, never offered in the picker. */
export const HIDDEN_KEYS = new Set(["501_bo3", "501_bo5", "501_bo7", "301_bo3", "701_bo3"]);
export const CUSTOM_X01_KEY = "x01_handicap";

type Def = { id: string; name: string; tab?: Tab; color: string; blurb: string; keys: string[]; labels?: Record<string, string> };
const DEFS: Def[] = [
  { id: "cricket", name: "Cricket", tab: "match", color: "#22c55e", blurb: "Close 15–20 + bull", keys: ["cricket", "cutthroat_cricket", "cricket_no_bull", "tactics"],
    labels: { cricket: "Standard", cutthroat_cricket: "Cut-Throat", cricket_no_bull: "No Bull", tactics: "Tactics 10–20" } },
  { id: "x01_twists", name: "501 Twists", color: "#ec4899", blurb: "501 with a catch", keys: ["bull_finish", "double_or_nothing", "sudden_death", "501_no_trebles"],
    labels: { bull_finish: "Bull Finish", double_or_nothing: "Double or Nothing", sudden_death: "Sudden Death", "501_no_trebles": "No Treble Ring" } },
  { id: "round_the_clock", name: "Round the Clock", tab: "match", color: "#14b8c4", blurb: "1 to 20, in order", keys: ["around_the_world", "round_the_clock", "round_clock_doubles", "around_world_trebles", "around_clock_quick", "doubles_challenge", "round_the_board"],
    labels: { around_the_world: "Around the World", round_the_clock: "Round the Clock", round_clock_doubles: "Doubles", around_world_trebles: "Trebles", around_clock_quick: "Quick", doubles_challenge: "Doubles + Bull", round_the_board: "There and Back" } },
  { id: "shanghai", name: "Shanghai", color: "#f43f5e", blurb: "Single, double, treble", keys: ["shanghai", "shanghai_20", "shanghai_sudden_death"],
    labels: { shanghai: "7 Rounds", shanghai_20: "20 Rounds", shanghai_sudden_death: "Sudden Death" } },
  { id: "99_darts", name: "99 Darts", color: "#3b82f6", blurb: "Score on each number", keys: ["99_darts_standard", "99_darts_doubles", "99_darts_trebles"],
    labels: { "99_darts_standard": "Standard", "99_darts_doubles": "Doubles", "99_darts_trebles": "Trebles" } },
  { id: "high_low", name: "High-Low", color: "#eab308", blurb: "Beat the last score", keys: ["high_low_lives", "high_low_sudden"],
    labels: { high_low_lives: "3 Lives", high_low_sudden: "Sudden Death" } },
  { id: "killer", name: "Killer", color: "#f97316", blurb: "Take everyone's lives", keys: ["killer", "killer_1_life"],
    labels: { killer: "3 Lives", killer_1_life: "Sudden Death" } },
  { id: "golf", name: "Golf", color: "#10b981", blurb: "Fewest strokes wins", keys: ["golf_darts", "golf_darts_18"],
    labels: { golf_darts: "9 Holes", golf_darts_18: "18 Holes" } },
  { id: "high_score", name: "High Score", color: "#a855f7", blurb: "Most points in set visits", keys: ["high_score", "high_score_9"],
    labels: { high_score: "3 Visits", high_score_9: "9 Darts" } },
];

const TAB_OF: Record<string, Tab> = { competitive: "match", practice: "practice", party: "party", "mini-games": "mini" };
const SINGLE_COLORS: Record<Tab, string[]> = {
  match: ["#f97316", "#a855f7", "#14b8c4"],
  practice: ["#22c55e", "#14b8c4", "#3b82f6", "#a855f7"],
  party: ["#ec4899", "#f97316", "#eab308", "#a855f7"],
  mini: ["#3b82f6", "#14b8c4", "#f43f5e", "#22c55e"],
};
const SINGLE_BLURB: Record<string, string> = { three_darts: "Highest visit wins", gauntlet: "Best of 3 games", dice_darts: "Roll, then throw",
  two_thirds: "2 of 3 darts in the double", big_fish: "Two to score, one at the bull", doubles_lock: "D20 down, like a checkout",
  catch_40: "Finish 61 to 100", nine_dart_121: "Nine darts, then up one", matchplay_checkouts: "Random 61–120 finishes" };

/** Group the game types the page can offer (already filtered for the mode) into families. */
export function buildFamilies(games: GameTypeOption[]): Family[] {
  const byKey = new Map(games.filter(g => g.enabled !== false && !HIDDEN_KEYS.has(g.key)).map(g => [g.key, g]));
  const used = new Set<string>();
  const out: Family[] = [];

  const x01 = X01_KEYS.map(k => byKey.get(k)).filter((g): g is GameTypeOption => !!g);
  if (x01.length) {
    x01.forEach(g => used.add(g.key));
    out.push({ id: "x01", name: "X01", tab: "match", color: "#2f6bff", blurb: "101 to 2001 · any in or out · handicap", kind: "x01", members: x01, label: g => g.name });
  }
  for (const d of DEFS) {
    const members = d.keys.map(k => byKey.get(k)).filter((g): g is GameTypeOption => !!g);
    if (!members.length) continue;
    members.forEach(g => used.add(g.key));
    const tab = d.tab ?? TAB_OF[members[0].category] ?? "party";
    out.push({ id: d.id, name: d.name, tab, color: d.color, blurb: d.blurb, kind: members.length > 1 ? "versions" : "single", members,
      label: g => d.labels?.[g.key] ?? g.name });
  }
  const count: Record<Tab, number> = { match: 0, practice: 0, party: 0, mini: 0 };
  for (const g of byKey.values()) {
    if (used.has(g.key) || g.key === CUSTOM_X01_KEY) continue;
    const tab = TAB_OF[g.category];
    if (!tab) continue; // team games have their own setup
    const pal = SINGLE_COLORS[tab];
    out.push({ id: g.key, name: g.name.replace(/^The /, ""), tab, color: pal[count[tab]++ % pal.length], blurb: SINGLE_BLURB[g.key] ?? shortBlurb(g.description),
      kind: "single", members: [g], label: x => x.name });
  }
  return out;
}

function shortBlurb(d: string): string {
  const first = (d || "").split(/(?<=[.!?])\s/)[0].replace(/[.!]$/, "");
  if (first.length <= 30) return first;
  const cut = first.slice(0, 30); return `${cut.slice(0, cut.lastIndexOf(" ") > 15 ? cut.lastIndexOf(" ") : 30).replace(/[,:;—–-]+$/, "").trimEnd()}…`;
}

/** Which family a game key belongs to (x01_handicap counts as X01). */
export function familyOfKey(families: Family[], key: string | null | undefined): Family | null {
  if (!key) return null;
  if (key === CUSTOM_X01_KEY || HIDDEN_KEYS.has(key)) return families.find(f => f.id === "x01") ?? null;
  return families.find(f => f.members.some(m => m.key === key)) ?? null;
}

// ── X01 ──────────────────────────────────────────────────────────────────────

export type Out = "straight" | "double" | "treble" | "master";
export type X01Choice = { p1: number; p2: number; doubleIn: boolean; out: Out };
export const X01_MIN = 2, X01_MAX = 2001;
export const X01_QUICK = [101, 301, 501, 701, 1001, 2001];

const cfg = (g: GameTypeOption): Record<string, unknown> => { try { return g.config ? JSON.parse(g.config) : {}; } catch { return {}; } };
const outOf = (c: Record<string, unknown>): Out => c.masterOut ? "master" : c.trebleOut ? "treble" : c.doubleOut === false ? "straight" : "double";
const OUT_NAME: Record<Out, string> = { straight: "Straight Out", double: "Double Out", treble: "Treble Out", master: "Master Out" };
export const outName = (o: Out) => OUT_NAME[o];

/** The X01 settings a game stands for (for opening the sheet on what's already picked). */
export function x01ChoiceOf(g: GameTypeOption | null | undefined): X01Choice {
  if (!g) return { p1: 501, p2: 501, doubleIn: false, out: "double" };
  const c = cfg(g);
  const s = Number(c.startingScore ?? 501);
  return { p1: Number(c.p1StartingScore ?? s), p2: Number(c.p2StartingScore ?? s), doubleIn: !!c.doubleIn, out: outOf(c) };
}

/** Plain name for a choice: "501 Double Out", "701 Double In/Out", "501 v 301 Double Out". */
export function x01Name(c: X01Choice): string {
  const start = c.p1 === c.p2 ? `${c.p1}` : `${c.p1} v ${c.p2}`;
  if (c.doubleIn && c.out === "double") return `${start} Double In/Out`;
  return `${start}${c.doubleIn ? " Double In," : ""} ${OUT_NAME[c.out]}`;
}

/** The game type to play for a choice: a real one when it exists, otherwise the custom X01 game. */
export function resolveX01(c: X01Choice, members: GameTypeOption[]): GameTypeOption {
  if (c.p1 === c.p2) {
    const real = members.find(g => {
      const k = cfg(g);
      return Number(k.startingScore) === c.p1 && !!k.doubleIn === c.doubleIn && outOf(k) === c.out && !k.legs;
    });
    if (real) return real;
  }
  const config = {
    startingScore: Math.max(c.p1, c.p2), p1StartingScore: c.p1, p2StartingScore: c.p2,
    doubleIn: c.doubleIn, doubleOut: c.out === "double", trebleOut: c.out === "treble", masterOut: c.out === "master",
  };
  const name = x01Name(c);
  return {
    id: -1, key: CUSTOM_X01_KEY, name: c.p1 === c.p2 ? name : `Handicap ${name}`, engine: "X01", category: "custom",
    description: c.p1 === c.p2 ? `Both start on ${c.p1}` : `Player 1 starts on ${c.p1}, Player 2 on ${c.p2}`,
    config: JSON.stringify(config), enabled: true,
    rulesText: `X01 from ${c.p1 === c.p2 ? c.p1 : `${c.p1} and ${c.p2}`}. ${c.doubleIn ? "Start each leg on a double. " : ""}${c.out === "straight" ? "Finish on anything." : c.out === "double" ? "Finish on a double or the bull." : c.out === "treble" ? "Finish on a treble." : "Finish on a double, a treble or the bull."}`,
  };
}

export function clampStart(n: number): number { return Math.min(X01_MAX, Math.max(X01_MIN, Math.round(n))); }
