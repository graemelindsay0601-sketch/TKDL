// Card Mastery (Profile rewards, part A): each per-game Player Card earns exclusive finishes at its
// PEAK band. Peaks never go down, so a bad month never takes a finish away. Exclusive (-cm- infix):
// earned only, never in the Store.
import { CARD_GAMES, CARD_GAME_NAME, cardBand, type CardGame } from "./player-ratings.ts";

export type MasteryBand = "silver" | "gold" | "elite";
export const MASTERY_BANDS: MasteryBand[] = ["silver", "gold", "elite"];
const RANK: Record<string, number> = { bronze: 0, silver: 1, gold: 2, elite: 3 };
export const bandRank = (b: string) => RANK[b] ?? 0;
export const MASTERY_MIN: Record<MasteryBand, number> = { silver: 60, gold: 70, elite: 80 };

export type MasteryReward = { id: string; category: "PLAYER_CARD_FINISH" | "FRAME" | "BANNER"; name: string; rarity: string; color?: string; glow?: string; gradient?: string;
  earnedBy: string; game?: CardGame; band?: MasteryBand };

const slug = (g: CardGame) => g.toLowerCase();
const FINISH_STYLE: Record<MasteryBand, { rarity: string; color: string; glow: string }> = {
  silver: { rarity: "RARE", color: "#dfe6f2", glow: "#9fb4d6" },
  gold: { rarity: "EPIC", color: "#ffd24a", glow: "#ffb400" },
  elite: { rarity: "LEGENDARY", color: "#ff4fd8", glow: "#7f5bff" },
};

export const finishId = (g: CardGame, b: MasteryBand) => `finish-cm-${slug(g)}-${b}`;
export const MASTERY_REWARDS: MasteryReward[] = [
  ...CARD_GAMES.flatMap(g => MASTERY_BANDS.map(b => ({
    id: finishId(g, b), category: "PLAYER_CARD_FINISH" as const, name: `${CARD_GAME_NAME[g]} ${b[0].toUpperCase()}${b.slice(1)} Mastery`,
    ...FINISH_STYLE[b], earnedBy: `Reach ${b[0].toUpperCase()}${b.slice(1)} (${MASTERY_MIN[b]}+) on your ${CARD_GAME_NAME[g]} Player Card`, game: g, band: b,
  }))),
  { id: "frame-cm-full-deck", category: "FRAME", name: "Full Deck", rarity: "LEGENDARY", color: "#ffd24a", glow: "#ff4fd8",
    earnedBy: "Reach Gold (70+) on all four Player Cards" },
  { id: "banner-cm-elite-deck", category: "BANNER", name: "Elite Deck", rarity: "LEGENDARY", glow: "#ff4fd8",
    gradient: "linear-gradient(120deg,rgba(127,91,255,.85),rgba(14,8,28,.95) 45%,rgba(255,79,216,.55) 80%,rgba(0,217,255,.35))",
    earnedBy: "Reach Elite (80+) on all four Player Cards" },
];
export const MASTERY_EARNED_BY: Record<string, string> = Object.fromEntries(MASTERY_REWARDS.map(r => [r.id, r.earnedBy]));

/** Peak band for one game from a peak overall (null = no card yet). */
export const peakBand = (overall: number | null) => (overall == null ? null : cardBand(overall).id);

/** Every mastery unlock a set of peak overalls has earned. */
export function masteryUnlocks(peaks: Partial<Record<CardGame, number | null>>): string[] {
  const out: string[] = [];
  for (const g of CARD_GAMES) {
    const b = peakBand(peaks[g] ?? null);
    for (const m of MASTERY_BANDS) if (b && bandRank(b) >= bandRank(m)) out.push(finishId(g, m));
  }
  const all = (min: number) => CARD_GAMES.every(g => (peaks[g] ?? 0) >= min);
  if (all(70)) out.push("frame-cm-full-deck");
  if (all(80)) out.push("banner-cm-elite-deck");
  return out;
}
