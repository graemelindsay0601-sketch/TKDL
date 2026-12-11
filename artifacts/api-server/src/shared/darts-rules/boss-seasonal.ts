// Seasonal bosses (Boss Battle part 4, behind boss_extras): a limited-time boss for a window of
// the year, fought as an event (it never touches the ladder). Beating it earns its own tag, and
// five kills in one window earn a sticker; both earned only, never sold. Shared by app and server.

export type SeasonalUnlock = { id: string; category: string; name: string; rarity: string; color?: string; iconKey?: string; sortOrder: number; who: string };
export type SeasonalBoss = {
  id: string; name: string; title: string;
  /** Window as month-day, inclusive. A window that wraps the new year (12-01 to 01-06) belongs to the year it starts in. */
  from: string; to: string;
  unlocks: { slayer: SeasonalUnlock; hunter: SeasonalUnlock };
};
export const HUNTER_KILLS = 5;

const u = (id: string, name: string, color: string, icon: string, sort: number, who: string) => ({
  slayer: { id: `tag-bs-${id}`, category: "LEADERBOARD_TAG", name: `${name} SLAYER`, rarity: "EPIC", color, sortOrder: sort, who: `Beat ${who}` },
  hunter: { id: `sticker-bs-${id}`, category: "STICKER", name: `${name.charAt(0)}${name.slice(1).toLowerCase()} Hunter`, rarity: "LEGENDARY", iconKey: icon, sortOrder: sort + 1, who: `Beat ${who} ${HUNTER_KILLS} times in one season` },
});

export const SEASONAL_BOSSES: SeasonalBoss[] = [
  { id: "krampus", name: "Krampus", title: "The Christmas Boss", from: "12-01", to: "01-06", unlocks: u("krampus", "KRAMPUS", "#ff3b3b", "🎄", 240, "Krampus") },
  { id: "jack-o-lantern", name: "Jack o' Lantern", title: "The Halloween Boss", from: "10-17", to: "10-31", unlocks: u("jack-o-lantern", "LANTERN", "#ff8c00", "🎃", 242, "Jack o' Lantern") },
  { id: "cupid", name: "Cupid", title: "The Valentine's Boss", from: "02-07", to: "02-14", unlocks: u("cupid", "CUPID", "#ff4fd8", "💘", 244, "Cupid") },
];
export const SEASONAL_UNLOCKS = SEASONAL_BOSSES.flatMap(b => [b.unlocks.slayer, b.unlocks.hunter]);
export const SEASONAL_EARNED_BY: Record<string, string> = Object.fromEntries(SEASONAL_UNLOCKS.map(x => [x.id, `${x.who} (seasonal boss)`]));

const md = (ymd: string) => ymd.slice(5);
const addDay = (ymd: string) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + 1)).toISOString().slice(0, 10);

/** The seasonal boss on a London date (YYYY-MM-DD), with its window key and the day after it ends. */
export function seasonalOn(londonYmd: string): { boss: SeasonalBoss; period: string; endsOn: string } | null {
  const d = md(londonYmd), y = Number(londonYmd.slice(0, 4));
  for (const b of SEASONAL_BOSSES) {
    const wraps = b.from > b.to;
    const inside = wraps ? d >= b.from || d <= b.to : d >= b.from && d <= b.to;
    if (!inside) continue;
    const startYear = wraps && d <= b.to ? y - 1 : y;
    const endYear = wraps ? startYear + 1 : startYear;
    return { boss: b, period: `${b.id}-${startYear}`, endsOn: addDay(`${endYear}-${b.to}`) };
  }
  return null;
}
