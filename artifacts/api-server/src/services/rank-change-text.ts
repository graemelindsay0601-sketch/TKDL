/** Rank-change notification wording (pure, so it can be unit tested). */
export function rankChangeText(oldRank: number, newRank: number, table?: { who: string; where: string }): { title: string; body: string } {
  const up = oldRank > newRank; // a smaller number is higher up the table
  const who = table?.who ?? "You", where = table ? ` in ${table.where}` : "";
  const places = Math.abs(oldRank - newRank);
  const by = places > 1 ? ` (${places} places)` : "";
  return up
    ? { title: "🎉 Rank Up!", body: `${who} climbed to #${newRank}${where}${by}` }
    : { title: "📍 Rank Changed", body: `${who} slipped to #${newRank}${where}${by}` };
}
