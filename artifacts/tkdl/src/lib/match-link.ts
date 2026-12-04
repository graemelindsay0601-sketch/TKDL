// Where a match row links to: its full match page.
/**
 * The match page for a match id as the lists use them: league (and team) matches by their own id;
 * the Hub's recent activity also carries Doubles as -(1,000,000 + id) and Shift Wars as -(2,000,000 + id).
 */
export function matchCentreHref(id: number): string | null {
  if (!Number.isFinite(id) || id === 0) return null;
  if (id > 0) return `/match-centre/league-${id}`;
  if (id <= -2_000_000) return `/match-centre/shift-${-id - 2_000_000}`;
  if (id <= -1_000_000) return `/match-centre/doubles-${-id - 1_000_000}`;
  return null;
}

