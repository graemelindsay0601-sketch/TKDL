/**
 * Player of the year (Graeme, 1 Jan 2027). Most monthly singles titles wins it. Level on titles used to go to
 * whoever had most wins, which only rewarded playing more often. Now: season points added up over the year's
 * finished months (what decides each month anyway), then win rate, and if that's level too it's shared.
 */
export type YearPlayer = { name: string; titles: number; points: number; won: number; played: number };
export type PlayerOfYear = { name: string; detail: string; why: string | null };

const list = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
const rate = (p: YearPlayer) => (p.played ? p.won / p.played : 0);
const pct = (p: YearPlayer) => `${Math.round(rate(p) * 100)}%`;

export function playerOfYear(players: YearPlayer[]): PlayerOfYear | null {
  const best = (l: YearPlayer[], f: (p: YearPlayer) => number) => { const top = Math.max(...l.map(f)); return l.filter(p => f(p) === top); };
  const live = players.filter(p => p.titles || p.played);
  if (!live.length) return null;
  const onTitles = best(live, p => p.titles), onPoints = best(onTitles, p => p.points), last = best(onPoints, rate);
  const w = last[0], t = w.titles;
  const detail = t ? `${t} monthly title${t === 1 ? "" : "s"}` : `${w.points} points`;
  const name = list(last.map(p => p.name));
  if (onTitles.length === 1 || !t) return { name, detail, why: null };
  const others = onTitles.filter(p => !last.includes(p)).sort((a, b) => b.points - a.points || rate(b) - rate(a));
  if (last.length > 1) return { name, detail, why: "Level on titles, season points and win rate, so it's shared." };
  const level = `Level with ${list(others.map(p => p.name))} on titles.`;
  return { name, detail, why: onPoints.length === 1
    ? `${level} Decided on season points, ${[w, ...others].map(p => p.points).join(" to ")}.`
    : `${level} Level on season points too, so decided on win rate, ${pct(w)} to ${pct(onPoints.filter(p => p !== w).sort((a, b) => rate(b) - rate(a))[0])}.` };
}
