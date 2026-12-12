// Career achievements (behind career_achievements): worked out on read from what a save already
// records (event results, sporting milestones, rankings, the prize ledger, played matches). Nothing
// is stored, so they can never drift from the Career itself. Pure and unit-tested.

export type AchResult = { season: number; definitionKey: string; circuit: string; classification: string; tier: string;
  position: number; stage: string; champion: boolean; wins: number; legsFor: number; legsAgainst: number; country: string | null; home: boolean };
export type AchMatch = { season: number; won: boolean; legsFor: number; legsAgainst: number; bestOf: number };
export type AchInput = {
  results: AchResult[];
  milestones: { kind: string; season: number }[];
  bestRank: number | null;
  prizePence: number;
  seasonsPlayed: number;
  matches: AchMatch[];
};

export type AchItem = { key: string; name: string; blurb: string; earned: boolean; season?: number | null;
  /** Tiered tracks: the tier reached (0 = none yet), the tiers, and progress to the next. */
  tier?: number; tiers?: number[]; value?: number; next?: number | null };
export type AchGroup = { key: "milestones" | "tracks" | "stories"; title: string; items: AchItem[] };

const MAJOR = (r: AchResult) => r.circuit === "MAJOR" || r.circuit === "WORLD_CHAMPIONSHIP";
const PRO = (r: AchResult) => ["PRO_CIRCUIT", "EUROPEAN_SERIES", "WORLD_SERIES", "MAJOR", "WORLD_CHAMPIONSHIP"].includes(r.circuit) && r.classification !== "QUALIFIER";
const first = (xs: AchResult[], f: (r: AchResult) => boolean) => xs.filter(f).sort((a, b) => a.season - b.season)[0];
const milestone = (input: AchInput, kind: string) => input.milestones.filter(m => m.kind === kind).sort((a, b) => a.season - b.season)[0];

function m(key: string, name: string, blurb: string, hit: { season: number } | undefined | null): AchItem {
  return { key, name, blurb, earned: !!hit, season: hit?.season ?? null };
}
function track(key: string, name: string, blurb: string, value: number, tiers: number[], lowerIsBetter = false): AchItem {
  const reached = tiers.filter(t => (lowerIsBetter ? value > 0 && value <= t : value >= t)).length;
  return { key, name, blurb, earned: reached > 0, tier: reached, tiers, value, next: reached < tiers.length ? tiers[reached] : null };
}

export function careerAchievements(input: AchInput): AchGroup[] {
  const r = input.results;
  const titles = r.filter(x => x.champion);
  const finals = r.filter(x => x.position <= 2 || x.champion);
  const rankHit = (n: number) => (input.bestRank != null && input.bestRank <= n ? { season: 0 } : null);
  const milestones: AchItem[] = [
    m("first-event", "First Night Out", "Play your first event.", first(r, () => true)),
    m("first-win", "Off the Mark", "Win your first match.", first(r, x => x.wins > 0)),
    m("first-title", "First Silverware", "Win any event.", first(r, x => x.champion)),
    m("first-pro", "Turning Pro", "Play your first professional event.", milestone(input, "FIRST_PROFESSIONAL_EVENT")),
    m("tour-card", "Card Carrier", "Win a Tour Card.", milestone(input, "TOUR_CARD_WON") ?? milestone(input, "TOUR_CARD_REGAINED")),
    m("q-school-final", "Through the Fire", "Reach Q-School's final stage.", milestone(input, "Q_SCHOOL_FINAL_STAGE_REACHED")),
    m("ranked", "On the List", "Enter the world rankings.", milestone(input, "FIRST_RANKING_ENTRY")),
    m("first-pro-title", "Tour Winner", "Win a professional title.", first(r, x => x.champion && PRO(x))),
    m("first-major", "Big Stage", "Play in a Major.", milestone(input, "FIRST_MAJOR") ?? first(r, MAJOR)),
    m("worlds", "Ally Pally Bound", "Play in the World Championship.", milestone(input, "FIRST_WORLD_CHAMPIONSHIP") ?? first(r, x => x.circuit === "WORLD_CHAMPIONSHIP")),
    m("major-title", "Major Winner", "Win a Major.", first(r, x => x.champion && MAJOR(x))),
    m("world-champion", "World Champion", "Win the World Championship.", first(r, x => x.champion && x.circuit === "WORLD_CHAMPIONSHIP")),
    m("top-32", "Top 32", "Reach the world's top 32.", rankHit(32)),
    m("world-no-1", "World Number One", "Top the world rankings.", rankHit(1)),
  ].map(x => (x.season === 0 ? { ...x, season: null } : x));

  const won = input.matches.filter(x => x.won).length;
  const tracks: AchItem[] = [
    track("titles", "Title Collector", "Events won.", titles.length, [1, 5, 10, 25]),
    track("finals", "Finals Regular", "Finals reached.", finals.length, [1, 5, 15, 40]),
    track("matches", "Match Winner", "Matches won.", won, [10, 50, 150, 400]),
    track("ranking", "Climbing the List", "Best world ranking.", input.bestRank ?? 0, [128, 64, 16, 1], true),
    track("prize", "Prize Pot", "Career prize money (£).", Math.floor(input.prizePence / 100), [10_000, 100_000, 500_000, 1_000_000]),
    track("seasons", "Long Haul", "Seasons played.", input.seasonsPlayed, [1, 3, 5, 10]),
  ];

  const deciders = input.matches.filter(x => x.won && x.bestOf > 1 && x.legsAgainst === x.legsFor - 1 && x.legsFor === (x.bestOf + 1) / 2);
  const flawless = first(titles, x => x.legsAgainst === 0 && x.wins >= 3);
  const stories: AchItem[] = [
    m("decider", "Nerves of Steel", "Win a match in a deciding leg.", deciders.sort((a, b) => a.season - b.season)[0]),
    { ...track("decider-king", "Decider King", "Deciding legs won.", deciders.length, [5, 20]), key: "decider-king" },
    m("flawless", "Flawless", "Win an event without dropping a leg (three wins or more).", flawless),
    m("home-title", "Hometown Hero", "Win an event in your home area.", first(titles, x => x.home)),
    m("abroad-title", "Passport Stamped", "Win an event abroad.", first(titles, x => x.country != null && x.country !== "GBR" && !x.home)),
    m("major-semi", "Last Four", "Reach the semi-finals of a Major.", first(r, x => MAJOR(x) && x.position <= 4)),
    m("comeback-card", "Back From the Brink", "Win your Tour Card back after losing it.", milestone(input, "TOUR_CARD_REGAINED")),
  ];

  return [
    { key: "milestones", title: "Milestones", items: milestones },
    { key: "tracks", title: "Tracks", items: tracks },
    { key: "stories", title: "Story moments", items: stories },
  ];
}
