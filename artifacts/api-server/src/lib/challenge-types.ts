/** Which challenge requirements one finished game counts towards. Shared by the award (challenge-manager.ts) and by undoing it when a practice game is deleted. */
export type ChallengeGame = { gameMode: "X01" | "CRICKET" | "PRACTICE" | "M501" | "TOUR" | "LEAGUE" | "CARD_CLASH"; won: boolean; score?: number; cardsUsed?: number; coinsEarned?: number };
export function challengeTypes(g: ChallengeGame): string[] {
  const map: Record<string, boolean> = {
    x01_wins: g.gameMode === "X01" && g.won, cricket_wins: g.gameMode === "CRICKET" && g.won, practice_wins: g.gameMode === "PRACTICE" && g.won,
    master501_wins: g.gameMode === "M501" && g.won, tour_wins: g.gameMode === "TOUR" && g.won, league_wins: g.gameMode === "LEAGUE" && g.won, card_clash_wins: g.gameMode === "CARD_CLASH" && g.won,
    total_games_played: true, // Every game counts
    cards_used: !!g.cardsUsed, streak_wins: g.won, score_threshold: (g.score ?? 0) >= 100,
  };
  return Object.keys(map).filter(k => map[k]);
}
export const practiceMode = (key: string | null | undefined): "CRICKET" | "X01" | "PRACTICE" => (key?.includes("cricket") ? "CRICKET" : key?.includes("x01") ? "X01" : "PRACTICE");
/** What a completed challenge pays, all in coins (a pack token is worth 50). */
export const challengeCoins = (coins: unknown, tokens: unknown): number => Math.max(0, Number(coins) || 0) + Math.max(0, Number(tokens) || 0) * 50;
