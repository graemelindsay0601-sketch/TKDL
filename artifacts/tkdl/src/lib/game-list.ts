// The game list on the scorer's setup screen: most-played games first, the rest behind "Show all".

export type ListedGame = { key: string; plays?: number };

/** Games always shown in the short list (new modes worth finding), with a "New" badge. */
export const FEATURED_GAMES = new Set(["gauntlet", "dice_darts"]);

/** Most played first; games never played keep their usual order. */
export function byPopularity<T extends ListedGame>(games: T[]): T[] {
  return games.map((g, i) => ({ g, i })).sort((a, b) => (b.g.plays ?? 0) - (a.g.plays ?? 0) || a.i - b.i).map(x => x.g);
}

/**
 * The short list: featured games, then the `top` most played, plus the selected game if it would
 * otherwise be hidden. Short tabs (no more than top + 2 games) are shown in full.
 */
export function condenseGames<T extends ListedGame>(games: T[], opts: { expanded: boolean; selectedKey?: string | null; top?: number }): { shown: T[]; hidden: number } {
  const top = opts.top ?? 6;
  const ranked = byPopularity(games);
  if (opts.expanded || ranked.length <= top + 2) return { shown: ranked, hidden: 0 };
  const featured = ranked.filter(g => FEATURED_GAMES.has(g.key));
  const rest = ranked.filter(g => !FEATURED_GAMES.has(g.key));
  const shown = [...featured, ...rest.slice(0, top)];
  const sel = opts.selectedKey ? ranked.find(g => g.key === opts.selectedKey) : undefined;
  if (sel && !shown.includes(sel)) shown.push(sel);
  return { shown, hidden: ranked.length - shown.length };
}
