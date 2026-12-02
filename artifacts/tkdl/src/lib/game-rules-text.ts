// What the start-of-match rules card says for each Boss Battle and Board Curse match.
import type { RulesSection } from "@/components/game-rules/RulesSheet";
import { PERKS, type Boss, type PerkId } from "@/lib/boss-battles-data";
import { TWISTS, type TwistId } from "@/lib/darts-rules";
import { getCurseCompendium } from "@/lib/board-curse-data";
import { dartCurseCompendium } from "@/lib/board-curse-dart";

const GAME_GOAL: Record<string, string> = {
  X01: "501, double out.",
  CRICKET: "Cricket: close 15–20 and the bull while staying level or ahead on points.",
  ATW: "Race round the board in order. Hit each number to move on; first to finish wins.",
  HALVEIT: "Halve-It: hit each round's target. Miss them all and your score is cut in half. Highest total wins.",
  KILLER: "Killer: get your number, become a killer, then take its lives before it takes yours.",
};

export function bossRules(boss: Boss, o: { ascension?: number; perk?: PerkId | null; twist?: TwistId | null; legsToWin: number }): { intro: string; sections: RulesSection[] } {
  const cursed = boss.gameMode === "X01" || boss.gameMode === "CRICKET";
  const legs = boss.gameMode === "X01" || boss.gameMode === "CRICKET" ? ` ${o.legsToWin === 1 ? "One leg, sudden death." : `First to ${o.legsToWin} legs.`}` : "";
  const damage = boss.gameMode === "X01" ? "Every point you score knocks its health down. A leg it wins heals it."
    : boss.gameMode === "CRICKET" ? "Every mark you score knocks its health down. A leg it wins heals it."
    : "Your progress in the game knocks its health down.";
  const how: RulesSection = { label: "How to win", rows: [
    { title: "The game", text: (GAME_GOAL[boss.gameMode] ?? "") + legs },
    { title: "The health bar", text: damage, tone: "good" },
    { title: "It gets angrier", text: o.ascension && o.ascension >= 2 ? "On this Ascension it changes tactics at ⅔ health and enrages earlier." : o.ascension === 1 ? "It changes tactics at ⅔ health and enrages at ½." : "It changes tactics at ⅔ health and enrages at ⅓.", tone: "warn" },
  ] };
  if (cursed) how.rows.push(boss.gameMode === "X01"
    ? { title: "Fight back", text: "A 100+ visit stuns its curse for your next visit. A 180 breaks it for the rest of the phase.", tone: "good" }
    : { title: "Fight back", text: "6 marks in a visit stuns its curse for your next visit. 9 marks breaks it for the phase.", tone: "good" });
  const moves: RulesSection = { label: cursed ? "Its curses on you" : "Its tactics", rows: [
    ...boss.moves.map((m, i) => ({ title: `${i === 0 ? "Phase 1" : "Phase 2"} · ${m.name}`, text: m.description, tone: "bad" as const })),
    ...(boss.enrageMove ? [{ title: `Enraged · ${boss.enrageMove.name}`, text: boss.enrageMove.description, tone: "bad" as const }] : []),
  ] };
  const mods: RulesSection = { label: "This fight", rows: [] };
  if (o.ascension) mods.rows.push({ title: `Ascension ${o.ascension}`, text: "It throws better and turns nasty sooner than the standard fight.", tone: "warn" });
  if (o.twist) { const t = TWISTS.find(x => x.id === o.twist); if (t) mods.rows.push({ title: `Twist · ${t.name}`, text: t.description, tone: "warn" }); }
  if (o.perk) { const p = PERKS.find(x => x.id === o.perk); if (p) mods.rows.push({ title: `Your perk · ${p.name}`, text: p.description, tone: "good" }); }
  return { intro: boss.tagline, sections: [how, moves, mods] };
}

const TIER_NAME = { 1: "Mild", 2: "Nasty", 3: "Severe" } as const;

export function curseRules(mode: "X01" | "CRICKET" | "ATW" | "HALVEIT", o: {
  format: "solo" | "bot" | "local"; legs?: number; visitLimit?: number; endless?: boolean; daily?: boolean; hex?: boolean; challenge?: string; wards?: number; run?: boolean;
}): { intro: string; sections: RulesSection[] } {
  const game = mode === "X01" ? "501, double out" : mode === "CRICKET" ? "Cricket" : mode === "ATW" ? "Around the World" : "Halve-It";
  const goal = o.format === "solo"
    ? (mode === "HALVEIT" ? "Score as many points as you can across all eight rounds." : o.visitLimit ? `Finish inside ${o.visitLimit} visits. Run out and the board wins.` : "Finish the game in as few visits as you can.")
    : `${o.legs && o.legs > 1 ? `Best of ${o.legs} legs` : "One leg"}. Beat ${o.format === "bot" ? "the bot" : "your opponent"} while the board fights you both.`;
  const how: RulesSection = { label: "How it works", rows: [
    { title: "The game", text: `${game}. ${goal}` },
    { title: "Every visit is cursed", text: o.format === "solo" ? "Before each visit the board puts a fresh curse on you. It lasts until the next one lands." : o.hex ? "Before each visit, the thrower picks one of two curses for their opponent's next visit." : "Before each visit the board curses one of you at random (never the same player three times running).", tone: "bad" },
    { title: "It escalates", text: "Visits 1–3 bring mild curses, 4–6 nasty ones, and from visit 7 it's severe. The wheel spins each time it steps up.", tone: "warn" },
  ] };
  if (o.wards) how.rows.push({ title: "Ward", text: `You hold ${o.wards === 1 ? "a ward" : `${o.wards} wards`}. Tap Ward on the curse readout to wipe the curse on you.`, tone: "good" });
  const mods: RulesSection = { label: "This match", rows: [] };
  if (o.run) mods.rows.push(
    { title: "Curse Run", text: "Clear each leg inside the visit limit to bank points, boosted by your multiplier. Fail a leg and the run ends.", tone: "warn" },
    { title: "Between legs", text: "Pick a Blessing to help you, or take a Dark Pact for a bigger multiplier at a cost.", tone: "good" },
  );
  if (o.daily) mods.rows.push({ title: "Daily Curse", text: "Everyone gets the same curses in the same order today. Fewest visits tops the board.", tone: "warn" });
  if (o.endless) mods.rows.push({ title: "Endless", text: "Clear a leg inside the visit limit to go again. The limit gets tighter each leg; cash out whenever you like.", tone: "warn" });
  if (o.challenge) mods.rows.push({ title: `${o.challenge}'s curse`, text: "You face the exact curses they faced. Beat their visit count to win (a tie goes to them).", tone: "warn" });
  const sample: RulesSection = { label: "What the board can do", rows: [] };
  const comp = mode === "X01" || mode === "CRICKET" ? getCurseCompendium(mode) : dartCurseCompendium();
  for (const t of comp) {
    const c = t.curses[0];
    if (c) sample.rows.push({ title: `${TIER_NAME[t.tier]} · ${c.name}`, text: c.sampleDescription, tone: t.tier === 1 ? "warn" : "bad" });
  }
  return { intro: "Random curses corrupt every visit, and they get nastier the longer the game goes on.", sections: [how, mods, sample] };
}
