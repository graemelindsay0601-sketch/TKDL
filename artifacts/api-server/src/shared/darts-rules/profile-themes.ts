// Profile themes (Profile 2.0): an exclusive look for the whole profile page, earned, never bought.
// The server works out which a player has unlocked; the app draws them (profile-themes.css).

export type ThemeId = "match-night" | "elite" | "champion" | "inferno" | "boss-slayer" | "phantom" | "warlock";
export type ThemeDef = { id: ThemeId; name: string; how: string; accent: string };

export const PROFILE_THEMES: ThemeDef[] = [
  { id: "match-night", name: "Match Night", how: "Everyone has this one", accent: "#ffd24a" },
  { id: "elite", name: "Elite Holo", how: "Get any Player Card to Elite (80+)", accent: "#b388ff" },
  { id: "champion", name: "Champion Gold", how: "Win a league season (Singles, Doubles or Shift Wars)", accent: "#ffd24a" },
  { id: "inferno", name: "Inferno", how: "Win 10 league games in a row", accent: "#ff6a00" },
  { id: "boss-slayer", name: "Boss Slayer", how: "Beat all 20 bosses in Boss Battle", accent: "#ff2d55" },
  { id: "phantom", name: "Phantom", how: "Slay a Shadow legend", accent: "#7fe9ff" },
  { id: "warlock", name: "Warlock", how: "Top the Weekly Curse League, or complete the Curse Codex", accent: "#7c3aed" },
];
export const themeById = (id: string) => PROFILE_THEMES.find(t => t.id === id);

/** What a player has done, as far as themes care. */
export type ThemeFacts = { bestCardOverall: number; champion: boolean; longestWinStreak: number; bossesBeaten: number; ownedCosmetics: string[] };

export function unlockedThemes(f: ThemeFacts): ThemeId[] {
  const own = new Set(f.ownedCosmetics);
  return PROFILE_THEMES.filter(t => {
    switch (t.id) {
      case "match-night": return true;
      case "elite": return f.bestCardOverall >= 80;
      case "champion": return f.champion;
      case "inferno": return f.longestWinStreak >= 10;
      case "boss-slayer": return f.bossesBeaten >= 20;
      case "phantom": return own.has("tag-sh-legend-slayer");
      case "warlock": return own.has("tag-bc-warlock-supreme") || own.has("name-bc-cursebound");
    }
  }).map(t => t.id);
}
