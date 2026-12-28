/**
 * Team versions of the singles games (Graeme, 28 Dec 2026): Doubles, Shift Wars and Teams pick from the same game
 * picker as singles. Plain X01 (any start, double or straight out) and Cricket (with or without cut-throat) go on the
 * team scorers, where each side takes turns through its throwers; anything those don't do (double in, treble out,
 * a handicap, every other game) is played side v side on the singles scorer, each team as one player.
 */
import type { GameTypeOption } from "@/components/game-scorer";

const cfgOf = (g: GameTypeOption): Record<string, unknown> => {
  const c = (g as { config?: unknown }).config;
  if (!c) return {};
  if (typeof c === "string") { try { return JSON.parse(c) as Record<string, unknown>; } catch { return {}; } }
  return c as Record<string, unknown>;
};

/** Keys in a game's config that the team X01 scorer plays exactly as written. */
const TEAM_X01_OK = new Set(["startingScore", "p1StartingScore", "p2StartingScore", "doubleOut", "doubleIn", "trebleOut", "masterOut"]);

export function teamVersion(g: GameTypeOption, teamSize: number): GameTypeOption {
  const c = cfgOf(g);
  if (g.engine === "X01") {
    const plain = Object.keys(c).every(k => TEAM_X01_OK.has(k)) && !c.doubleIn && !c.trebleOut && !c.masterOut
      && (c.p1StartingScore == null || c.p1StartingScore === c.p2StartingScore);
    if (plain) return { ...g, key: `team_${g.key}`, engine: "TeamX01", category: "team",
      config: JSON.stringify({ startingScore: Number(c.startingScore ?? 501), doubleOut: !!c.doubleOut, teamSize }) } as GameTypeOption;
    return g;
  }
  if (g.engine === "Cricket" && c.includesBull !== false && g.key !== "tactics") {
    return { ...g, key: `team_${g.key}`, engine: "TeamCricket", category: "team", config: JSON.stringify({ cutThroat: !!c.cutThroat, teamSize }) } as GameTypeOption;
  }
  return g;
}

/** Whether a game goes on a team scorer (each side's throwers take turns) rather than side v side. */
export const onTeamScorer = (g: GameTypeOption | null | undefined) => g?.engine === "TeamX01" || g?.engine === "TeamCricket";
