// The Gauntlet: best of 3 games, one leg each of 301 or 501, Around the World and Cricket.
// The bull-up winner picks the first game and throws first in it. The pick then passes across:
// the other player picks game 2 from the two left and throws first in it. Game 3 is whatever is
// left, and the throw goes back to the bull-up winner. First to win 2 games wins the match.
// The X01 game can be played as 301 or 501: whoever picks it chooses. If it's the last game (nobody
// picks it), the player throwing first chooses.
// Pure rules; the screens are in components/gauntlet/.

export type GauntletGame = "501" | "atw" | "cricket";
export const GAUNTLET_GAMES: GauntletGame[] = ["501", "atw", "cricket"];
export const GAUNTLET_LABEL: Record<GauntletGame, string> = { "501": "501", atw: "Around the World", cricket: "Cricket" };
export const GAUNTLET_BLURB: Record<GauntletGame, string> = {
  "501": "One leg, double out. You choose 301 or 501.",
  atw: "1 to 20, then 25 and the bull. Doubles and trebles skip ahead.",
  cricket: "Close 15 to 20 and the bull, score on what's open.",
};

/** Game results so far, in the order played. `starter` is the bull-up winner (0 or 1). */
export type X01Start = 301 | 501;
export type GauntletState = {
  starter: 0 | 1; played: { game: GauntletGame; winner: 0 | 1; start?: X01Start }[]; current: GauntletGame | null;
  /** 301 or 501 for the X01 game, once chosen. Older saved matches have none and play 501. */
  x01Start?: X01Start;
};

/** "301" or "501" for the X01 game, otherwise the game's name. */
export const gameLabel = (game: GauntletGame, start?: X01Start) => (game === "501" ? String(start ?? 501) : GAUNTLET_LABEL[game]);

export const newGauntlet = (starter: 0 | 1): GauntletState => ({ starter, played: [], current: null });

/** Who throws first in game n (0-based): the bull-up winner, then the other player, then the bull-up winner. */
export const throwerFor = (s: GauntletState, n: number): 0 | 1 => (n % 2 === 0 ? s.starter : (s.starter === 0 ? 1 : 0));

/** Who picks game n. The last game isn't picked: it's whatever is left. */
export const pickerFor = (s: GauntletState, n: number): 0 | 1 | null => (n >= GAUNTLET_GAMES.length - 1 ? null : throwerFor(s, n));

export const remaining = (s: GauntletState): GauntletGame[] =>
  GAUNTLET_GAMES.filter(g => !s.played.some(p => p.game === g) && g !== s.current);

export const gamesWon = (s: GauntletState): [number, number] => [
  s.played.filter(p => p.winner === 0).length, s.played.filter(p => p.winner === 1).length,
];

/** The match winner once someone has 2 games, else null. */
export function gauntletWinner(s: GauntletState): 0 | 1 | null {
  const [a, b] = gamesWon(s);
  return a >= 2 ? 0 : b >= 2 ? 1 : null;
}

/** What happens next: the match is over, someone picks, the last game starts by itself, or a game is on. */
export function nextStep(s: GauntletState):
  | { kind: "over"; winner: 0 | 1 }
  | { kind: "pick"; gameNo: number; picker: 0 | 1; options: GauntletGame[] }
  | { kind: "play"; gameNo: number; game: GauntletGame; thrower: 0 | 1 }
  | { kind: "choose"; gameNo: number; chooser: 0 | 1 } {
  const w = gauntletWinner(s);
  if (w !== null) return { kind: "over", winner: w };
  const gameNo = s.played.length;
  if (s.current) return { kind: "play", gameNo, game: s.current, thrower: throwerFor(s, gameNo) };
  const options = remaining(s);
  const picker = pickerFor(s, gameNo);
  if (picker === null || options.length === 1) {
    // The last game isn't picked. If it's the X01 game, the player throwing first chooses 301 or 501.
    if (options[0] === "501" && !s.x01Start) return { kind: "choose", gameNo, chooser: throwerFor(s, gameNo) };
    return { kind: "play", gameNo, game: options[0], thrower: throwerFor(s, gameNo) };
  }
  return { kind: "pick", gameNo, picker, options };
}

export function pickGame(s: GauntletState, game: GauntletGame, x01Start: X01Start = 501): GauntletState {
  if (s.current || !remaining(s).includes(game) || gauntletWinner(s) !== null) return s;
  return game === "501" ? { ...s, current: game, x01Start } : { ...s, current: game };
}

/** 301 or 501 for the X01 game when it comes up last and nobody picked it. */
export function chooseX01(s: GauntletState, x01Start: X01Start): GauntletState {
  return nextStep(s).kind === "choose" ? { ...s, x01Start } : s;
}

/** Record the current game's winner (0 or 1, as the players were entered, not as they threw). */
export function finishGame(s: GauntletState, winner: 0 | 1): GauntletState {
  const step = nextStep(s);
  if (step.kind !== "play") return s;
  return { ...s, current: null, played: [...s.played, step.game === "501" ? { game: step.game, winner, start: s.x01Start ?? 501 } : { game: step.game, winner }] };
}

/** The result line shown and saved with the match, e.g. "2–1 · 501 Ann, Cricket Bob, Around the World Ann". */
export function gauntletDetail(s: GauntletState, names: [string, string]): string {
  const [a, b] = gamesWon(s);
  const w = gauntletWinner(s);
  const score = w === 1 ? `${b}–${a}` : `${a}–${b}`;
  return `${score} in games · ${s.played.map(p => `${gameLabel(p.game, p.start)}: ${names[p.winner]}`).join(", ")}`;
}
