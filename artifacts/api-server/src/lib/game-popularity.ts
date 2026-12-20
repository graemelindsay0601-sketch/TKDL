// How often each game type has been played. Saved matches name their game in a few ways over the
// years ("501_double_out", "501", "Around the world"), so each is matched to a game type's key,
// then its name, then a few old short forms.

const OLD: Record<string, string> = { "501": "501_double_out", "301": "301_double_out", "701": "701_double_out", "1001": "1001_double_out" };
const norm = (s: string) => s.trim().toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ");

export function gamePopularity(counts: { raw: string; n: number }[], types: { key: string; name: string }[]): Record<string, number> {
  const byKey = new Map(types.map(t => [t.key.toLowerCase(), t.key]));
  const byName = new Map(types.map(t => [norm(t.name), t.key]));
  const out: Record<string, number> = {};
  for (const { raw, n } of counts) {
    const r = norm(raw);
    const key = byKey.get(r) ?? byName.get(r) ?? (OLD[r] && byKey.get(OLD[r]));
    if (key) out[key] = (out[key] ?? 0) + n;
  }
  return out;
}

/** Which game type a saved name stands for (key, then name, then an old short form), or null. */
export function gameKeyFor(raw: string, types: { key: string; name: string }[]): string | null {
  const r = norm(raw);
  const k = types.find(t => t.key.toLowerCase() === r) ?? types.find(t => norm(t.name) === r) ?? (OLD[r] ? types.find(t => t.key === OLD[r]) : undefined);
  return k?.key ?? null;
}
