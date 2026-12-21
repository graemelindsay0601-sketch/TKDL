/**
 * What a played match or night keeps: the stats card and, from 21 Dec 2026, every leg (sets, who threw
 * first, each visit, the finishing dart). A very long match drops the legs before it would be cut short;
 * the old code sliced the text, which could leave it unreadable.
 */
export function statsJson(stats: Record<string, unknown> | null | undefined): string | null {
  if (!stats) return null;
  const LIMIT = 120000;
  let text = JSON.stringify(stats);
  if (text.length > LIMIT && "legs" in stats) { const { legs: _drop, ...rest } = stats; text = JSON.stringify(rest); }
  return text.length > LIMIT ? null : text;
}

