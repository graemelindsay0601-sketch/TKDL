// Profile themes (Profile 2.0): an exclusive look for the whole profile page, earned, never bought.
// The server works out which a player has unlocked; the app draws them (profile-themes.css).

export type ThemeId = "match-night" | "chalk" | "arcade" | "maximum" | "frostbite" | "golden-hour" | "big-fish" | "blood-feud" | "centurion" | "full-deck"
  | "elite" | "champion" | "inferno" | "boss-slayer" | "phantom" | "warlock";
/** tier: how hard it is to earn, so the picker can show easy → legendary. */
export type ThemeTier = "starter" | "earned" | "hard" | "legendary";
export type ThemeDef = { id: ThemeId; name: string; how: string; accent: string; tier: ThemeTier };

export const PROFILE_THEMES: ThemeDef[] = [
  { id: "match-night", name: "Match Night", how: "Everyone has this one", accent: "#ffd24a", tier: "starter" },
  { id: "chalk", name: "Chalk & Slate", how: "Play 10 league games", accent: "#e8e4d8", tier: "starter" },
  { id: "arcade", name: "Neon Arcade", how: "Play 25 practice games", accent: "#00f0ff", tier: "starter" },
  { id: "maximum", name: "Maximum", how: "Hit a 180 in a league game", accent: "#ff1744", tier: "earned" },
  { id: "frostbite", name: "Frostbite", how: "Reach Silver (60+) on any Player Card", accent: "#9fe7ff", tier: "earned" },
  { id: "golden-hour", name: "Golden Hour", how: "Reach Gold (70+) on any Player Card", accent: "#ffb347", tier: "earned" },
  { id: "big-fish", name: "Big Fish", how: "Check out 100+ in a league game", accent: "#2ee6a6", tier: "earned" },
  { id: "blood-feud", name: "Blood Feud", how: "Win a season series against your rival, or 5 grudge matches", accent: "#ff2d55", tier: "hard" },
  { id: "centurion", name: "Centurion", how: "Play 100 league games", accent: "#c0c8d8", tier: "hard" },
  { id: "elite", name: "Elite Holo", how: "Get any Player Card to Elite (80+)", accent: "#b388ff", tier: "hard" },
  { id: "inferno", name: "Inferno", how: "Win 10 league games in a row", accent: "#ff6a00", tier: "hard" },
  { id: "phantom", name: "Phantom", how: "Slay a Shadow legend", accent: "#7fe9ff", tier: "hard" },
  { id: "warlock", name: "Warlock", how: "Top the Weekly Curse League, or complete the Curse Codex", accent: "#7c3aed", tier: "hard" },
  { id: "full-deck", name: "Full Deck", how: "Reach Gold (70+) on all four Player Cards", accent: "#ff4fd8", tier: "legendary" },
  { id: "champion", name: "Champion Gold", how: "Win a league season (Singles, Doubles or Shift Wars)", accent: "#ffd24a", tier: "legendary" },
  { id: "boss-slayer", name: "Boss Slayer", how: "Beat all 20 bosses in Boss Battle", accent: "#ff2d55", tier: "legendary" },
];
export const themeById = (id: string) => PROFILE_THEMES.find(t => t.id === id);

/** What a player has done, as far as themes care. */
export type ThemeFacts = { bestCardOverall: number; champion: boolean; longestWinStreak: number; bossesBeaten: number; ownedCosmetics: string[];
  leagueGames?: number; practiceGames?: number; league180s?: number; bestCheckout?: number; seriesWon?: number; grudgeWins?: number;
  /** Peak overall per Player Card (Card Mastery), so a theme earned on form is kept. */
  cardPeaks?: number[] };

export function unlockedThemes(f: ThemeFacts): ThemeId[] {
  const own = new Set(f.ownedCosmetics);
  const best = Math.max(f.bestCardOverall, ...(f.cardPeaks ?? []));
  const peaks = f.cardPeaks ?? [];
  return PROFILE_THEMES.filter(t => {
    switch (t.id) {
      case "match-night": return true;
      case "chalk": return (f.leagueGames ?? 0) >= 10;
      case "arcade": return (f.practiceGames ?? 0) >= 25;
      case "maximum": return (f.league180s ?? 0) >= 1;
      case "frostbite": return best >= 60;
      case "golden-hour": return best >= 70;
      case "big-fish": return (f.bestCheckout ?? 0) >= 100;
      case "blood-feud": return (f.seriesWon ?? 0) >= 1 || (f.grudgeWins ?? 0) >= 5;
      case "centurion": return (f.leagueGames ?? 0) >= 100;
      case "full-deck": return peaks.length === 4 && peaks.every(p => p >= 70);
      case "elite": return best >= 80;
      case "champion": return f.champion;
      case "inferno": return f.longestWinStreak >= 10;
      case "boss-slayer": return f.bossesBeaten >= 20;
      case "phantom": return own.has("tag-sh-legend-slayer");
      case "warlock": return own.has("tag-bc-warlock-supreme") || own.has("name-bc-cursebound");
    }
  }).map(t => t.id);
}
