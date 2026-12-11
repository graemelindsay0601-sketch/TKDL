/**
 * Bot simulation engine for practice mode CPU opponents.
 * Named personas are original fictional characters with distinct skill profiles.
 */
import type { Dart } from "./dartboard";
import { planBotX01Visit, planShadowX01Visit } from "./darts-rules.ts";

export type BotLevel = "beginner" | "amateur" | "club" | "county" | "pro" | "elite";

/** Per-dart profile computed from a real player's practice dart log. Once enough darts
 *  are recorded (250+ combined practice + league), this unlocks a "Shadow" bot that
 *  throws exactly like the real player — same primary target, same miss distribution,
 *  same preferred doubles. Profile updates live as more sessions are played. */
export type ShadowProfile = {
  playerId: number;
  playerName: string;
  primarySeg: number;       // segment they aim at most in scoring phase (e.g. 20)
  treblePct: number;        // fraction of throws at primary that land treble (0–1)
  singlePct: number;        // fraction that land single at primary (0–1)
  checkoutSegs: number[];   // preferred doubles in priority order (e.g. [16, 8, 4])
  doubleHitPct: number;     // real double checkout hit rate from practice data (0–1)
  computedAvg: number;      // 3-dart average computed from all practice sessions
  totalDarts: number;       // total darts profiled (practice + estimated league)
  // ── v2 (built from every logged dart, practice + league) ──
  /** Scoring outcomes to replay, seg 0 = miss. Sampled in proportion to n. */
  scoringDist?: { seg: number; mult: number; n: number }[];
  /** Real hit rate per double, keyed by segment. */
  doubleRates?: Record<string, number>;
  /** Raw per-double sample sizes/hits for smoothing sparse rates. */
  doubleRateAttempts?: Record<string, number>;
  doubleRateHits?: Record<string, number>;
  /** Number of all recorded double attempts; zero means use skill fallback. */
  doubleAttempts?: number;
  doubleHits?: number;
  /** League finishing rate: used when the opponent is waiting on a finish. */
  pressureDoubleHitPct?: number | null;
  /** True when there isn't enough dart-by-dart data: play at computedAvg instead. */
  thin?: boolean;
  eraLabel?: string;
  /** Cricket Shadow (shadow_cricket): outcomes of the player's aimed Practice Cricket darts. */
  cricket?: CricketProfile;
};

/** How a player's Cricket darts land against the number aimed at (server: lib/cricket-shadow.ts). */
export type CricketProfile = {
  darts: number; ready: boolean; pickedPct: number;
  numbers: { n: number; treble: number; double: number; single: number; other: number; miss: number };
  bull: { n: number; inner: number; outer: number; other: number; miss: number };
};

/** Raw stats that drive every visit function. */
export type BotConfig = {
  avg: number;
  sd: number;
  checkoutPct: number;
  hitAcc: number;
  shadowProfile?: ShadowProfile; // when set, uses real player targeting instead of gaussian
};

export const BOT_LEVELS: Record<BotLevel, BotConfig & { label: string; color: string }> = {
  beginner: { label: "Beginner", color: "#94a3b8", avg: 26,  sd: 18, checkoutPct: 0.05, hitAcc: 0.14 },
  amateur:  { label: "Amateur",  color: "#22c55e", avg: 45,  sd: 15, checkoutPct: 0.18, hitAcc: 0.28 },
  club:     { label: "Club",     color: "#3b82f6", avg: 62,  sd: 12, checkoutPct: 0.34, hitAcc: 0.45 },
  county:   { label: "County",   color: "#a78bfa", avg: 80,  sd: 9,  checkoutPct: 0.52, hitAcc: 0.62 },
  pro:      { label: "Pro",      color: "#ffd24a", avg: 95,  sd: 7,  checkoutPct: 0.70, hitAcc: 0.78 },
  elite:    { label: "Elite",    color: "#ff005c", avg: 108, sd: 5,  checkoutPct: 0.82, hitAcc: 0.88 },
};

export function getBotConfig(level: BotLevel): BotConfig {
  const { avg, sd, checkoutPct, hitAcc } = BOT_LEVELS[level];
  return { avg, sd, checkoutPct, hitAcc };
}

/** Map a player's measured three-dart average to the existing Shadow skill ladder. */
export function botLevelForAverage(avg: number): BotLevel {
  if (avg >= 108) return "elite";
  if (avg >= 95) return "pro";
  if (avg >= 80) return "county";
  if (avg >= 62) return "club";
  if (avg >= 45) return "amateur";
  return "beginner";
}

// ── Level Bot (1–20) ───────────────────────────────────────────────────────────
const NUM_MIN_AVG  = 18;  const NUM_MAX_AVG  = 110;
const NUM_MIN_SD   = 18;  const NUM_MAX_SD   = 4;
const NUM_MIN_CO   = 0.03; const NUM_MAX_CO  = 0.86;
const NUM_MIN_HIT  = 0.10; const NUM_MAX_HIT = 0.92;

function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

export function numLevelConfig(n: number): BotConfig {
  const t = (Math.max(1, Math.min(20, n)) - 1) / 19;
  return {
    avg:         Math.round(lerp(NUM_MIN_AVG,  NUM_MAX_AVG,  t)),
    sd:          Math.round(lerp(NUM_MIN_SD,   NUM_MAX_SD,   t)),
    checkoutPct: parseFloat(lerp(NUM_MIN_CO,   NUM_MAX_CO,   t).toFixed(3)),
    hitAcc:      parseFloat(lerp(NUM_MIN_HIT,  NUM_MAX_HIT,  t).toFixed(3)),
  };
}

export function numLevelLabel(n: number): string {
  if (n <= 2)  return "Pub Rookie";
  if (n <= 4)  return "Casual";
  if (n <= 7)  return "Regular";
  if (n <= 10) return "Club Player";
  if (n <= 13) return "County";
  if (n <= 16) return "Semi-Pro";
  if (n <= 18) return "Pro Tour";
  if (n <= 19) return "Top 32";
  return "World Class";
}

export function numLevelColor(n: number): string {
  if (n <= 3)  return "#94a3b8";
  if (n <= 6)  return "#22c55e";
  if (n <= 10) return "#3b82f6";
  if (n <= 13) return "#a78bfa";
  if (n <= 17) return "#ffd24a";
  return "#ff005c";
}

// ── Persona type ───────────────────────────────────────────────────────────────
export type BotPersona = {
  id: string;
  name: string;
  nickname: string;
  nationality: string;
  flag: string;
  tagline: string;
  level: BotLevel;
  avg: number;
};

/** Original fictional opponents — sorted elite → beginner. IDs remain stable for saved selections. */
export const BOT_PERSONAS: BotPersona[] = [
  // ── Elite ────────────────────────────────────────────────────────────────────
  {
    id: "luke_harbours",
    name: "Rook Calder",
    nickname: "Quiet Storm",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Patient under pressure. Clinical on the finish.",
    level: "elite",
    avg: 109,
  },
  {
    id: "luca_scrawler",
    name: "Mara Vale",
    nickname: "Deadeye",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Young, fearless, and quick to punish a miss.",
    level: "elite",
    avg: 107,
  },
  {
    id: "mikkel_van_garwin",
    name: "Niko Verdan",
    nickname: "Iron Tempo",
    nationality: "Dutch",
    flag: "🇳🇱",
    tagline: "A relentless pace that never lets up.",
    level: "elite",
    avg: 104,
  },
  {
    id: "bill_tailor",
    name: "Gideon Vale",
    nickname: "The Architect",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Every visit planned. Every finish deliberate.",
    level: "elite",
    avg: 101,
  },
  // ── Pro ───────────────────────────────────────────────────────────────────────
  {
    id: "geert_van_veen",
    name: "Tomas Verner",
    nickname: "First Strike",
    nationality: "Dutch",
    flag: "🇳🇱",
    tagline: "Fast hands and fearless first darts.",
    level: "pro",
    avg: 95,
  },
  {
    id: "nathan_aspley",
    name: "Callum Rook",
    nickname: "Quickstep",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Lightning fast. Bites when cornered.",
    level: "pro",
    avg: 93,
  },
  {
    id: "perry_wight",
    name: "Ezra Fenwick",
    nickname: "Redline",
    nationality: "Scottish",
    flag: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
    tagline: "The spikiest player in the game.",
    level: "pro",
    avg: 92,
  },
  {
    id: "gareth_prise",
    name: "Rhys Merritt",
    nickname: "Cold Front",
    nationality: "Welsh",
    flag: "🏴󠁧󠁢󠁷󠁬󠁳󠁿",
    tagline: "Ice in his veins, fire in his eyes.",
    level: "pro",
    avg: 90,
  },
  {
    id: "josh_stone",
    name: "Jory Flint",
    nickname: "Stonewall",
    nationality: "Northern Irish",
    flag: "🇮🇪",
    tagline: "Hard as rock. Harder to beat.",
    level: "pro",
    avg: 89,
  },
  {
    id: "barry_anderson",
    name: "Ewan Drummond",
    nickname: "North Star",
    nationality: "Scottish",
    flag: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
    tagline: "Steady aim. A stubborn streak.",
    level: "pro",
    avg: 88,
  },
  {
    id: "steve_bunton",
    name: "Owen Hales",
    nickname: "Quickdraw",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Gritty, passionate, and very good.",
    level: "pro",
    avg: 87,
  },
  {
    id: "danny_hera",
    name: "Kade Mercer",
    nickname: "Afterburn",
    nationality: "Australian",
    flag: "🇦🇺",
    tagline: "Turning up the heat from down under.",
    level: "pro",
    avg: 85,
  },
  // ── County ────────────────────────────────────────────────────────────────────
  {
    id: "ryan_searsley",
    name: "Lennox Shaw",
    nickname: "Heavy Hitter",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "A big scorer with a streaky finish.",
    level: "county",
    avg: 83,
  },
  {
    id: "dmitri_van_den_berg",
    name: "Soren Valk",
    nickname: "Night Shift",
    nationality: "Belgian",
    flag: "🇧🇪",
    tagline: "Dreams big. Throws bigger.",
    level: "county",
    avg: 81,
  },
  {
    id: "ronny_clapton",
    name: "Finn Carter",
    nickname: "Slipstream",
    nationality: "Welsh",
    flag: "🏴󠁧󠁢󠁷󠁬󠁳󠁿",
    tagline: "Small, quick, deadly.",
    level: "county",
    avg: 79,
  },
  {
    id: "jono_de_souza",
    name: "Marcel Duarte",
    nickname: "The Tactician",
    nationality: "Portuguese",
    flag: "🇵🇹",
    tagline: "He knows exactly what he's doing.",
    level: "county",
    avg: 77,
  },
  {
    id: "bob_frost",
    name: "Eli Ransom",
    nickname: "Livewire",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "A dangerous scorer who thrives on momentum.",
    level: "county",
    avg: 75,
  },
  // ── Club ──────────────────────────────────────────────────────────────────────
  {
    id: "dave_chiselton",
    name: "Kit Morrow",
    nickname: "The Carpenter",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Consistent. Underestimated. Dangerous.",
    level: "club",
    avg: 74,
  },
  {
    id: "james_blade",
    name: "Silas Ward",
    nickname: "Clockwork",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Cold. Calculated. Reliable.",
    level: "club",
    avg: 70,
  },
  {
    id: "simon_whitfield",
    name: "Orion Wells",
    nickname: "The Showman",
    nationality: "Australian",
    flag: "🇦🇺",
    tagline: "Makes darts look like magic. Sometimes.",
    level: "club",
    avg: 67,
  },
  // ── Amateur ───────────────────────────────────────────────────────────────────
  {
    id: "fallon_sherrick",
    name: "Tessa Roe",
    nickname: "Steel Rose",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "A composed finisher with a point to prove.",
    level: "amateur",
    avg: 62,
  },
  {
    id: "lisa_ashford",
    name: "Nia Calder",
    nickname: "Bright Spark",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "All heart, all grit.",
    level: "amateur",
    avg: 55,
  },
  {
    id: "ned_bankley",
    name: "Cormac Bell",
    nickname: "Old Hands",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Old-school patience and a tidy setup shot.",
    level: "amateur",
    avg: 49,
  },
  // ── Beginner ──────────────────────────────────────────────────────────────────
  {
    id: "andy_hamish",
    name: "Rafe Moore",
    nickname: "The Starter",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Hits the board. Mostly.",
    level: "beginner",
    avg: 32,
  },
  {
    id: "terry_jenkins_jr",
    name: "Halley Barker",
    nickname: "New Leaf",
    nationality: "English",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    tagline: "Still learning the board, one visit at a time.",
    level: "beginner",
    avg: 28,
  },
];

// ── Helpers ────────────────────────────────────────────────────────────────────
function gauss(mean: number, sd: number): number {
  const u1 = Math.max(Math.random(), 1e-10);
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * Math.random());
  return mean + sd * z;
}

function makeDart(seg: number, mult: 1 | 2 | 3, ring?: "inner" | "outer"): Dart {
  if (seg === 25 && mult === 3) mult = 2; // there's no treble bull: the best a bull dart can be is the double (inner) bull
  const val = seg === 25 ? (mult === 2 ? 50 : 25) : seg * mult;
  const lbl =
    seg === 25 ? (mult === 2 ? "DB" : "Bull") :
    mult === 3 ? `T${seg}` : mult === 2 ? `D${seg}` : (ring === "inner" ? `${seg}i` : `${seg}`);
  return { segment: seg, multiplier: mult, value: val, label: lbl, ring: mult === 1 ? ring : undefined };
}

export const BOT_MISS: Dart = { segment: 0, multiplier: 1, value: 0, label: "Miss" };

// Clockwise dartboard segment order — used to derive adjacent miss targets
export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
export function getAdjacentSegs(seg: number): [number, number] {
  const i = BOARD_ORDER.indexOf(seg);
  if (i === -1) return [5, 1];
  return [BOARD_ORDER[(i - 1 + 20) % 20], BOARD_ORDER[(i + 1) % 20]];
}

/** The segment physically opposite another one, straight across the bull
 *  (10 places around the 20-segment wheel). E.g. 11 and 6, 20 and 3. Used
 *  by the Straight Line game to build its target sequence from whichever
 *  number a player picks to start on. */
export function getOppositeSeg(seg: number): number {
  const i = BOARD_ORDER.indexOf(seg);
  if (i === -1) return seg;
  return BOARD_ORDER[(i + 10) % 20];
}

function dartForValue(v: number): Dart {
  if (v === 0)  return BOT_MISS;
  if (v === 50) return makeDart(25, 2);
  if (v === 25) return makeDart(25, 1);
  if (v <= 20)  return makeDart(v, 1);
  if (v <= 40 && v % 2 === 0)  return makeDart(v / 2, 2);
  if (v <= 57 && v % 3 === 0)  return makeDart(v / 3, 3);
  if (v <= 40)  return makeDart(20, 1);
  return makeDart(20, 3);
}

// Every single-dart value a real dart can actually produce — singles 1-20,
// doubles 2-40 (even), trebles 3-60 (multiples of 3), plus bull (25) and
// bullseye (50). Sorted descending so splitTotalIntoDarts tries the biggest,
// most natural-looking hits first.
const REACHABLE_DART_VALUES: number[] = (() => {
  const values = new Set<number>([0, 25, 50]);
  for (let seg = 1; seg <= 20; seg++) {
    values.add(seg);
    values.add(seg * 2);
    values.add(seg * 3);
  }
  return Array.from(values).sort((a, b) => b - a);
})();

/** Three real dart values summing exactly to `target`, or null if no such
 *  combination exists. */
function tryDecompose(target: number): [number, number, number] | null {
  for (const v1 of REACHABLE_DART_VALUES) {
    if (v1 > target) continue;
    const rem1 = target - v1;
    for (const v2 of REACHABLE_DART_VALUES) {
      if (v2 > rem1) continue;
      const rem2 = rem1 - v2;
      if (REACHABLE_DART_VALUES.includes(rem2)) return [v1, v2, rem2];
    }
  }
  return null;
}

/**
 * Split a visit total into three dart values that are each individually
 * reachable by a real dart and sum exactly to `total`.
 *
 * This used to be `split3`, which dumped the WHOLE total into one dart
 * (dartForValue(total)) whenever total <= 60 — the common case for most
 * visits. But most integers in that range aren't a real dart's value at
 * all (23, 29, 31, 35, 37, 41, 43...; roughly a third of 21-59), and
 * dartForValue() was silently substituting Single 20 or Treble 20 instead
 * of flagging the mismatch. scorers.tsx's handleDart() then deducts the
 * live score by that dart's actual .value, not the visit total this was
 * meant to represent — so a bot's real deduction could be off by up to
 * ±37 points from its configured avg/sd on a large fraction of all
 * visits, in every mode that uses non-shadow bots (Practice, Tour,
 * Master 501). This instead searches for a genuine three-dart
 * combination that adds up to exactly `total`.
 */
function split3(total: number): [Dart, Dart, Dart] {
  if (total <= 0) return [BOT_MISS, BOT_MISS, BOT_MISS];
  const target = Math.min(180, total);
  const hit = tryDecompose(target);
  if (hit) return [dartForValue(hit[0]), dartForValue(hit[1]), dartForValue(hit[2])];

  // Every integer 0-180 decomposes into three real darts except nine exact
  // totals — 163, 166, 169, 172, 173, 175, 176, 178, 179 — the same "bogey"
  // numbers darts players already know can't be hit with any three darts at
  // all (not just as a double-out checkout, which is the stricter, more
  // famous version of this same trivia that checkoutDarts() above already
  // accounts for). A bot's randomly-generated visit score can still land on
  // one of these nine by chance, so step down to the nearest total that IS
  // reachable rather than ever returning a wrong one.
  for (let adjust = 1; adjust <= 3 && target - adjust >= 0; adjust++) {
    const retry = tryDecompose(target - adjust);
    if (retry) return [dartForValue(retry[0]), dartForValue(retry[1]), dartForValue(retry[2])];
  }
  // Unreachable in practice given the above, but cap at a single real dart
  // rather than ever fabricating a wrong one.
  return [dartForValue(Math.min(60, target)), BOT_MISS, BOT_MISS];
}

function checkoutDarts(remaining: number): [Dart, Dart, Dart] | null {
  if (remaining === 50) return [BOT_MISS, BOT_MISS, makeDart(25, 2)];
  if (remaining >= 2 && remaining <= 40 && remaining % 2 === 0)
    return [BOT_MISS, BOT_MISS, makeDart(remaining / 2, 2)];
  if (remaining > 60 && remaining <= 110) {
    const rest = remaining - 60;
    if (rest === 50) return [makeDart(20, 3), BOT_MISS, makeDart(25, 2)];
    if (rest <= 40 && rest % 2 === 0) return [makeDart(20, 3), BOT_MISS, makeDart(rest / 2, 2)];
  }
  if (remaining > 57 && remaining <= 107) {
    const rest = remaining - 57;
    if (rest <= 40 && rest % 2 === 0) return [makeDart(19, 3), BOT_MISS, makeDart(rest / 2, 2)];
  }
  if (remaining % 2 === 1 && remaining >= 3 && remaining <= 41)
    return [makeDart(1, 1), BOT_MISS, makeDart((remaining - 1) / 2, 2)];
  if (remaining > 100 && remaining <= 170) {
    const r2 = remaining - 120;
    if (r2 === 50) return [makeDart(20, 3), makeDart(20, 3), makeDart(25, 2)];
    if (r2 >= 2 && r2 <= 40 && r2 % 2 === 0) return [makeDart(20, 3), makeDart(20, 3), makeDart(r2 / 2, 2)];
    const r3 = remaining - 117;
    if (r3 >= 2 && r3 <= 40 && r3 % 2 === 0) return [makeDart(20, 3), makeDart(19, 3), makeDart(r3 / 2, 2)];
    const r4 = remaining - 60 - 40;
    if (r4 >= 1 && r4 <= 20) return [makeDart(20, 3), makeDart(r4, 1), makeDart(20, 2)];
  }
  return null;
}

// ── Shadow bot ───────────────────────────────────────────────────────────────
// The visit planner lives in the shared darts rules (shadow.ts) so the Shadow Cup
// on the server plays a shadow exactly as the scorer does.
/** Simulate a 3-dart visit using real player targeting data. */
export function botShadowX01Visit(remaining: number, doubleOut: boolean, p: ShadowProfile, pressure = false): [Dart, Dart, Dart] {
  return planShadowX01Visit(remaining, p, { doubleOut, pressure }) as [Dart, Dart, Dart];
}

// ── X01 visit ─────────────────────────────────────────────────────────────────
/**
 * X01 bot visit. Delegates to the shared planner in darts-rules (the same code the
 * Career server uses to verify a live match). `opened: false` = double-in leg not
 * yet opened: the bot then aims at a double dart by dart instead of scoring blind.
 */
export function botX01Visit(
  remaining: number,
  doubleOut: boolean,
  cfg: BotConfig,
  options: { opened?: boolean; rng?: () => number; pressure?: boolean } = {},
): [Dart, Dart, Dart] {
  // A shadow without enough dart-by-dart data plays at the player's average with the standard planner.
  // Practice bots and Shadows grade their finishing (a 121 is harder than a 40); Career bots don't use this path.
  if (cfg.shadowProfile?.thin) return planBotX01Visit(remaining, { ...cfg, avg: cfg.shadowProfile.computedAvg || cfg.avg }, { doubleOut, opened: options.opened, rng: options.rng, gradedFinish: true }) as [Dart, Dart, Dart];
  if (cfg.shadowProfile && options.opened !== false) return planShadowX01Visit(remaining, cfg.shadowProfile, { doubleOut, pressure: !!options.pressure, rng: options.rng, skill: cfg }) as [Dart, Dart, Dart];
  return planBotX01Visit(remaining, cfg, { doubleOut, opened: options.opened, rng: options.rng, gradedFinish: true }) as [Dart, Dart, Dart];
}

// ── Cricket visit ─────────────────────────────────────────────────────────────
const CRICKET_NUMS = [20, 19, 18, 17, 16, 15, 25];

export function botCricketVisit(
  myMarks: number[],
  cfg: BotConfig,
  nums: number[] = CRICKET_NUMS,
  /** The opponent's marks, for a Cricket Shadow choosing where to score once its numbers are closed. */
  oppMarks?: number[],
  rand: () => number = Math.random,
): [Dart, Dart, Dart] {
  const prof = cfg.shadowProfile?.cricket;
  if (prof?.ready) return shadowCricketVisit(myMarks, oppMarks ?? myMarks.map(() => 0), prof, nums, rand);
  const darts: Dart[] = [];
  for (let i = 0; i < 3; i++) {
    if (Math.random() > cfg.hitAcc) {
      darts.push(BOT_MISS);
    } else {
      const priority = nums.filter((_, idx) => myMarks[idx] < 3);
      const pool = priority.length > 0 ? priority : nums;
      const seg = pool[Math.floor(Math.random() * Math.min(3, pool.length))];
      const roll = Math.random();
      const mult: 1 | 2 | 3 = roll < cfg.hitAcc * 0.45 ? 3 : roll < cfg.hitAcc * 0.7 ? 2 : 1;
      darts.push(makeDart(seg, mult));
    }
  }
  return darts as [Dart, Dart, Dart];
}

/**
 * A Cricket Shadow's visit: each dart aims where the player would (cricketAutoAim's order: first
 * unclosed number, then a number to score on, then the bull) and lands by the player's own measured
 * rates. Counts are smoothed towards a club-level shape so a small sample can't give certainties.
 * A dart that hits "another number" lands on a neighbouring number in play, when there is one.
 */
export function shadowCricketVisit(myMarks: number[], oppMarks: number[], prof: CricketProfile, nums: number[] = CRICKET_NUMS, rand: () => number = Math.random): [Dart, Dart, Dart] {
  const marks = myMarks.slice();
  const pick = (w: number[]) => { const t = w.reduce((a, b) => a + b, 0); let r = rand() * t; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return w.length - 1; };
  const out: Dart[] = [];
  for (let i = 0; i < 3; i++) {
    const open = nums.findIndex((_, k) => (marks[k] ?? 0) < 3);
    const scoring = nums.findIndex((_, k) => (oppMarks[k] ?? 0) < 3);
    const aim = open >= 0 ? nums[open] : scoring >= 0 ? nums[scoring] : 25;
    let dart: Dart;
    if (aim === 25) {
      const b = prof.bull, k = 2; // prior: a club player's bull, 10% inner, 25% outer
      const o = pick([b.inner + k * 0.1, b.outer + k * 0.25, b.other + k * 0.15, b.miss + k * 0.5]);
      dart = o === 0 ? makeDart(25, 2) : o === 1 ? makeDart(25, 1) : o === 2 ? makeDart(nums[Math.floor(rand() * Math.max(1, nums.length - 1))] ?? 20, 1) : BOT_MISS;
    } else {
      const n = prof.numbers, k = 3; // prior: 12% treble, 6% double, 42% single, 15% another number, 25% miss
      const o = pick([n.treble + k * 0.12, n.double + k * 0.06, n.single + k * 0.42, n.other + k * 0.15, n.miss + k * 0.25]);
      if (o <= 2) dart = makeDart(aim, (3 - o) as 1 | 2 | 3);
      else if (o === 3) { const others = nums.filter(x => x !== aim && x !== 25); dart = others.length ? makeDart(others[Math.floor(rand() * others.length)], 1) : BOT_MISS; }
      else dart = BOT_MISS;
    }
    out.push(dart);
    const k = nums.indexOf(dart.segment);
    if (k >= 0) marks[k] = (marks[k] ?? 0) + dart.multiplier;
  }
  return out as [Dart, Dart, Dart];
}

// ── Sequence visit ────────────────────────────────────────────────────────────
export function botSequenceVisit(
  targetSeg: number,
  targetMult: 1 | 2 | 3,
  cfg: BotConfig,
  targetRing?: "inner" | "outer",
): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () =>
    Math.random() < cfg.hitAcc ? makeDart(targetSeg, targetMult, targetRing) : BOT_MISS
  ) as [Dart, Dart, Dart];
}

// ── Hare and Hounds visit ───────────────────────────────────────────────────
// Aims at the chaser's target position, same as botSequenceVisit, but rolls
// for multiplier the way botBaseballVisit does instead of always throwing a
// single — a double or treble on target now advances 2 or 3 lengths instead
// of 1 (see HareHoundsScorer), so a CPU that only ever threw singles would
// fall behind a skilled human purely from never cashing in on that bonus.
export function botHareHoundsVisit(target: number, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const roll = Math.random();
    const mult: 1 | 2 | 3 = roll < cfg.hitAcc * 0.3 ? 3 : roll < cfg.hitAcc * 0.55 ? 2 : 1;
    return makeDart(target, mult);
  }) as [Dart, Dart, Dart];
}

// ── High-Low visit ───────────────────────────────────────────────────────────
// Picks a direction (go under the low target or over the high one — whichever
// gap looks easier, with a little randomness so the bot isn't perfectly
// predictable) then throws 3 darts aimed at landing a visit total on the
// right side of that target. Reuses split3's realistic dart breakdown; it
// doesn't need to know about the "treble 1 scores 0" house rule since it's
// aiming for real point totals, not trying to game the rule.
export function botHighLowVisit(low: number, high: number | null, cfg: BotConfig): [Dart, Dart, Dart] {
  // high===null means this is the game's opening visit — nothing to beat
  // yet (that visit is what SETS the high target), so just throw a normal
  // representative visit, same distribution botCountUpVisit uses.
  if (high === null) {
    return split3(Math.max(0, Math.min(180, Math.round(gauss(cfg.avg, cfg.sd)))));
  }
  const roomBelow = low;                 // 0..low-1 is the safe "go low" zone
  const roomAbove = 180 - high;          // high+1..180 is the safe "go high" zone
  const goLow = roomBelow <= 0 ? false : roomAbove <= 0 ? true : Math.random() < roomBelow / (roomBelow + roomAbove);
  const skillNoise = (1 - cfg.hitAcc) * 15; // weaker bots overshoot/undershoot more
  let total: number;
  if (goLow) {
    total = Math.round(Math.max(0, gauss(Math.max(0, low - 1 - skillNoise * 0.4), skillNoise)));
  } else {
    total = Math.round(Math.min(180, gauss(high + 1 + skillNoise * 0.4, skillNoise)));
  }
  return split3(Math.max(0, Math.min(180, total)));
}

// ── HalveIt visit ─────────────────────────────────────────────────────────────
export function botHalveItVisit(
  targetSeg: number,
  targetMult: 1 | 2 | 3,
  cfg: BotConfig,
): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () =>
    Math.random() < cfg.hitAcc ? makeDart(targetSeg, targetMult) : BOT_MISS
  ) as [Dart, Dart, Dart];
}

// ── CountUp visit ─────────────────────────────────────────────────────────────
export function botCountUpVisit(cfg: BotConfig, max = 180): [Dart, Dart, Dart] {
  const total = Math.max(0, Math.min(max, Math.round(gauss(cfg.avg, cfg.sd))));
  return split3(total);
}

// ── Football visit ─────────────────────────────────────────────────────────────
// hasPossession=false → aim at 25/Bull to gain possession
// hasPossession=true  → aim at doubles to score a goal
export function botFootballVisit(hasPossession: boolean, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (!hasPossession) {
      if (Math.random() < cfg.hitAcc * 0.55) return Math.random() < 0.35 ? makeDart(25, 2) : makeDart(25, 1);
      return BOT_MISS;
    } else {
      if (Math.random() < cfg.hitAcc * 0.6) return makeDart(Math.ceil(Math.random() * 20), 2);
      return BOT_MISS;
    }
  }) as [Dart, Dart, Dart];
}

// ── Golf visit ─────────────────────────────────────────────────────────────────
export function botGolfVisit(hole: number, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () =>
    Math.random() < cfg.hitAcc ? makeDart(hole, 1) : BOT_MISS
  ) as [Dart, Dart, Dart];
}

// ── Killer visit ───────────────────────────────────────────────────────────────
// isKiller=false → aim at own double to become Killer
// isKiller=true  → aim at opponent's double to take a life
export function botKillerVisit(
  myNum: number | null,
  oppNum: number | null,
  isKiller: boolean,
  cfg: BotConfig,
): [Dart, Dart, Dart] {
  const target = isKiller ? oppNum : myNum;
  if (!target) return [BOT_MISS, BOT_MISS, BOT_MISS];
  return Array.from({ length: 3 }, () =>
    Math.random() < cfg.hitAcc * 0.7 ? makeDart(target, 2) : BOT_MISS
  ) as [Dart, Dart, Dart];
}

// ── Gotcha visit ──────────────────────────────────────────────────────────────
// Aims for high value; avoids matching opponent score (GOTCHA) or busting
export function botGotchaVisit(
  myScore: number, target: number, oppScore: number, cfg: BotConfig,
): [Dart, Dart, Dart] {
  const darts: Dart[] = [];
  let sim = myScore;
  for (let i = 0; i < 3; i++) {
    if (Math.random() > cfg.hitAcc) { darts.push(BOT_MISS); continue; }
    const seg = [20, 19, 18][Math.floor(Math.random() * 3)];
    const roll = Math.random();
    const mult: 1|2|3 = roll < cfg.hitAcc * 0.4 ? 3 : roll < cfg.hitAcc * 0.65 ? 2 : 1;
    const d = makeDart(seg, mult);
    const proj = sim + d.value;
    if (proj === oppScore || proj > target) { darts.push(BOT_MISS); continue; }
    sim = proj;
    darts.push(d);
  }
  return darts as [Dart, Dart, Dart];
}

// ── Baseball visit ────────────────────────────────────────────────────────────
// Aims at the current inning number
export function botBaseballVisit(inning: number, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const roll = Math.random();
    const mult: 1|2|3 = roll < cfg.hitAcc * 0.3 ? 3 : roll < cfg.hitAcc * 0.55 ? 2 : 1;
    return makeDart(inning, mult);
  }) as [Dart, Dart, Dart];
}

// ── Scram visit ───────────────────────────────────────────────────────────────
// Stopper: close open numbers; Scorer: score on open numbers
const SCRAM_SEGS_B = [20, 19, 18, 17, 16, 15, 25];
export function botScramVisit(isStopper: boolean, closed: boolean[], cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    if (isStopper) {
      const open = SCRAM_SEGS_B.filter((_, i) => !closed[i]);
      if (!open.length) return BOT_MISS;
      return makeDart(open[Math.floor(Math.random() * Math.min(3, open.length))], 1);
    } else {
      const open = SCRAM_SEGS_B.filter((_, i) => !closed[i]);
      if (!open.length) return BOT_MISS;
      const roll = Math.random();
      return makeDart(open[0], roll < cfg.hitAcc * 0.35 ? 3 : roll < 0.6 ? 2 : 1);
    }
  }) as [Dart, Dart, Dart];
}

// ── JDC Challenge 41 visit ────────────────────────────────────────────────────
// Phase-aware: hit doubles in dbl phase, Shanghai in sh1/sh2
export function botJDCVisit(phase: "sh1"|"dbl"|"sh2", target: number, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    if (phase === "dbl") return makeDart(target, 2);
    const roll = Math.random();
    const mult: 1|2|3 = roll < 0.28 ? 3 : roll < 0.52 ? 2 : 1;
    return makeDart(target, mult);
  }) as [Dart, Dart, Dart];
}

// ── Exponential Bundle visit ──────────────────────────────────────────────────
// Aims at target; prefers doubles/trebles for exponential scoring
export function botExponentialVisit(target: number, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const roll = Math.random();
    const mult: 1|2|3 = roll < cfg.hitAcc * 0.35 ? 3 : roll < cfg.hitAcc * 0.6 ? 2 : 1;
    return makeDart(target, mult);
  }) as [Dart, Dart, Dart];
}

// ── Shooting Gallery dart ─────────────────────────────────────────────────────
// Returns a single dart for the current remaining score (called once per dart)
export function botShootingGalleryDart(remain: number, cfg: BotConfig): Dart {
  if (Math.random() > cfg.hitAcc) return BOT_MISS;
  if (remain <= 40 && remain % 2 === 0 && Math.random() < cfg.checkoutPct * 0.9)
    return makeDart(remain / 2, 2);
  if (remain <= 20 && remain % 2 === 0) return makeDart(remain / 2, 2);
  const seg = Math.min(20, remain > 60 ? 20 : Math.ceil(remain / 3));
  if (remain > 60 && Math.random() < cfg.hitAcc * 0.4) return makeDart(20, 3);
  return makeDart(Math.min(20, seg), 1);
}

// ── Pick a Double visit ────────────────────────────────────────────────────────
// The leg can only be finished on the double the player called at the start of
// the leg, not just any double, so the bot has to hold back rather than taking
// an easier checkout: it never scores past (remaining - calledValue), and once
// remaining === calledValue it throws at that specific double only.
export function botPickADoubleVisit(remaining: number, calledSeg: number, calledMult: 2, cfg: BotConfig): [Dart, Dart, Dart] {
  const calledValue = calledSeg === 25 ? 50 : calledSeg * calledMult;
  if (remaining === calledValue) {
    return Array.from({ length: 3 }, () =>
      Math.random() < cfg.hitAcc * 0.7 ? makeDart(calledSeg, calledMult) : BOT_MISS
    ) as [Dart, Dart, Dart];
  }
  const maxScore = Math.max(0, remaining - calledValue);
  const visitScore = Math.max(0, Math.min(maxScore, Math.round(gauss(cfg.avg, cfg.sd))));
  return split3(visitScore);
}

// ── Noughts & Crosses dart ─────────────────────────────────────────────────────
// One dart at a time (called 3x per visit) — simple heuristic: take a winning
// cell if one's open, else block the opponent's, else the center, else random.
const NC_LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
export function botNoughtsCrossesDart(cells: (0 | 1 | null)[], myTurn: 0 | 1, cfg: BotConfig): Dart {
  if (Math.random() > cfg.hitAcc) return BOT_MISS;
  const opp: 0 | 1 = myTurn === 0 ? 1 : 0;
  const emptyOf = (line: number[]) => line.filter(i => cells[i] === null);
  for (const line of NC_LINES) {
    const empties = emptyOf(line);
    if (empties.length === 1 && line.filter(i => cells[i] === myTurn).length === 2) return makeDart(empties[0] + 1, 1);
  }
  for (const line of NC_LINES) {
    const empties = emptyOf(line);
    if (empties.length === 1 && line.filter(i => cells[i] === opp).length === 2) return makeDart(empties[0] + 1, 1);
  }
  if (cells[4] === null) return makeDart(5, 1);
  const open = cells.map((c, i) => (c === null ? i : null)).filter((x): x is number => x !== null);
  if (!open.length) return BOT_MISS;
  return makeDart(open[Math.floor(Math.random() * open.length)] + 1, 1);
}

// ── Oche Roulette visit ────────────────────────────────────────────────────────
// Aims every dart at whatever number the round's spin landed on.
export function botOcheRouletteVisit(target: number, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    if (target === 25) return Math.random() < 0.4 ? makeDart(25, 2) : makeDart(25, 1);
    const roll = Math.random();
    const mult: 1 | 2 | 3 = roll < cfg.hitAcc * 0.3 ? 3 : roll < cfg.hitAcc * 0.55 ? 2 : 1;
    return makeDart(target, mult);
  }) as [Dart, Dart, Dart];
}

// ── 180 Challenge visit ─────────────────────────────────────────────────────────
// Swings for treble 20 every dart — the whole game is chasing one perfect visit.
export function botOneEightyVisit(cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() < cfg.hitAcc * 0.5) return makeDart(20, 3);
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    return makeDart(20, Math.random() < 0.5 ? 1 : 2);
  }) as [Dart, Dart, Dart];
}

// ── Fives visit ────────────────────────────────────────────────────────────────
// Only aims at segment 5 — single/double/treble all land on a multiple of 5, so
// the bot never wastes a visit on a total that can't score.
export function botFivesVisit(cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const mult: 1 | 2 | 3 = ([1, 2, 3] as const)[Math.floor(Math.random() * 3)];
    return makeDart(5, mult);
  }) as [Dart, Dart, Dart];
}

// ── Darts Tennis visit ──────────────────────────────────────────────────────
// Aims at the "in play" half of the board (10 segments) for the round — the
// target segment varies dart-to-dart the way a real return would spread
// across the half rather than camping one number, with the same skill-scaled
// multiplier roll botOcheRouletteVisit uses.
export function botTennisVisit(half: number[], cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const seg = half[Math.floor(Math.random() * half.length)];
    const roll = Math.random();
    const mult: 1 | 2 | 3 = roll < cfg.hitAcc * 0.3 ? 3 : roll < cfg.hitAcc * 0.55 ? 2 : 1;
    return makeDart(seg, mult);
  }) as [Dart, Dart, Dart];
}

// ── Battleship Darts shot ───────────────────────────────────────────────────
// One dart at a time (called per-dart, same cadence as botNoughtsCrossesDart)
// — fires at a segment (1–20) that hasn't been shot at yet on the opponent's
// grid. The bot doesn't "see" the fleet any more than a player does; it just
// avoids repeating a wasted shot.
export function botBattleshipShot(revealed: boolean[], cfg: BotConfig): Dart {
  if (Math.random() > cfg.hitAcc) return BOT_MISS;
  const open = revealed.map((r, i) => (r ? null : i)).filter((x): x is number => x !== null);
  if (!open.length) return BOT_MISS;
  const cell = open[Math.floor(Math.random() * open.length)];
  return makeDart(cell + 1, 1);
}

// ── Blind Killers visit ─────────────────────────────────────────────────────
// The bot is blind too — it has no more idea which double matters than a
// human player would, so it just throws at doubles at random across the
// board, same as everyone else in this game.
export function botBlindKillerVisit(cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const seg = Math.ceil(Math.random() * 20);
    return makeDart(seg, 2);
  }) as [Dart, Dart, Dart];
}

// ── Donkey Derby visit (Flight Club) ────────────────────────────────────────
// Mostly chases its own racing number to advance, the same way
// botSequenceVisit does for Hare and Hounds — but a Donkey Derby bot that
// never went for the spoiler play would be an easy race to win outright, so
// once it's clearly behind it starts mixing in shots at the opponent's
// number to knock them back instead of only ever helping itself along.
export function botDonkeyDerbyVisit(ownNum: number, oppNum: number, behind: boolean, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const target = behind && Math.random() < 0.35 ? oppNum : ownNum;
    return makeDart(target, 1);
  }) as [Dart, Dart, Dart];
}

// ── Limbo visit (Flight Club) ───────────────────────────────────────────────
// The whole game rewards scoring LOW, the opposite of every other game here
// — so once the bar gets tight the bot deliberately goes for single 1 (the
// smallest scoring hit on the board) rather than its usual scoring target.
export function botLimboVisit(bar: number, cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    if (bar <= 25) return makeDart(1, 1);
    const seg = 1 + Math.floor(Math.random() * 5); // 1-5, still a deliberately low aim
    return makeDart(seg, 1);
  }) as [Dart, Dart, Dart];
}

// ── Snakes and Ladders die roll (Flight Club) ───────────────────────────────
// One dart at a time, called per-throw the same cadence as
// botBattleshipShot/botNoughtsCrossesDart — any live segment (1-20) converts
// to a die roll (see SnakesLaddersScorer), so the bot just needs to land
// anywhere on the board, not chase a specific number.
export function botSnakesLaddersDart(cfg: BotConfig): Dart {
  if (Math.random() > cfg.hitAcc) return BOT_MISS;
  const seg = 1 + Math.floor(Math.random() * 20);
  return makeDart(seg, 1);
}

// ── Quackshot visit (Flight Club) ───────────────────────────────────────────
// Zone-scored: Double Bull/Bull/Inner Single score positive, Treble/Outer
// Single score negative, Double/Miss score zero (see QuackshotScorer) — so a
// good bot camps the bull and a poor one scatters outward into the treble
// trap exactly the way a real player who "aims for the middle" but lacks the
// accuracy would.
export function botQuackshotVisit(cfg: BotConfig): [Dart, Dart, Dart] {
  return Array.from({ length: 3 }, () => {
    const r = Math.random();
    if (r < cfg.hitAcc * 0.15) return makeDart(25, 2);
    if (r < cfg.hitAcc * 0.4) return makeDart(25, 1);
    if (r < cfg.hitAcc * 0.8) return makeDart(20, 1, "inner");
    if (r < cfg.hitAcc) return makeDart(20, 1, "outer");
    if (Math.random() < 0.35) return makeDart(20, 3);
    return BOT_MISS;
  }) as [Dart, Dart, Dart];
}

// ── Fight Game visit (Dartsee) ───────────────────────────────────────────────
// Mostly aims at the opponent's number to deal damage; once its own HP gets
// low it starts mixing in shots at its own number to heal instead, the same
// heal-vs-attack tradeoff a human player weighs each visit.
export function botFightGameVisit(ownNum: number, oppNum: number, ownHp: number, cfg: BotConfig): [Dart, Dart, Dart] {
  const lowHp = ownHp <= 3;
  return Array.from({ length: 3 }, () => {
    if (Math.random() > cfg.hitAcc) return BOT_MISS;
    const target = lowHp && Math.random() < 0.5 ? ownNum : oppNum;
    const roll = Math.random();
    const mult: 1 | 2 | 3 = roll < cfg.hitAcc * 0.3 ? 3 : roll < cfg.hitAcc * 0.55 ? 2 : 1;
    return makeDart(target, mult);
  }) as [Dart, Dart, Dart];
}
