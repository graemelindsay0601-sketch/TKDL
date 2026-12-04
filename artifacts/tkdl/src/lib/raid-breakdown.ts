// League Raid: turn a player's breakdown into "what gave that score" lines, using the damage values
// the server sends (so the numbers shown are the ones actually used).
export type RaidBreakdown = { damage: number; leagueMatches: number; leagueWins: number; maxes: number; bossWins: number; bossLosses: number; eventWins: number; eventLosses: number };
export type RaidRule = { key: string; label: string; damage: number };
export type BreakdownLine = { label: string; count: number; each: number; total: number };

const LINES: { count: keyof RaidBreakdown; rule: string; label: (n: number) => string }[] = [
  { count: "leagueMatches", rule: "leagueMatch", label: n => `League match${n === 1 ? "" : "es"} played` },
  { count: "leagueWins", rule: "leagueWin", label: n => `League win${n === 1 ? "" : "s"}` },
  { count: "maxes", rule: "perMax", label: () => "180s in league matches" },
  { count: "bossWins", rule: "bossWin", label: n => `Boss Battle${n === 1 ? "" : "s"} won` },
  { count: "bossLosses", rule: "bossLoss", label: n => `Boss Battle${n === 1 ? "" : "s"} lost` },
  { count: "eventWins", rule: "eventWin", label: n => `Daily/Weekly Boss win${n === 1 ? "" : "s"}` },
  { count: "eventLosses", rule: "eventLoss", label: n => `Daily/Weekly Boss loss${n === 1 ? "" : "es"}` },
];

/** The non-zero lines of a breakdown, in a fixed order. */
export function breakdownLines(b: RaidBreakdown, rules: RaidRule[]): BreakdownLine[] {
  const each = new Map(rules.map(r => [r.key, r.damage]));
  return LINES.map(l => ({ label: l.label(b[l.count]), count: b[l.count], each: each.get(l.rule) ?? 0 }))
    .filter(l => l.count > 0).map(l => ({ ...l, total: l.count * l.each }));
}
