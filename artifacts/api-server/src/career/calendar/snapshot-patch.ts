// Event instance snapshots are their event definition plus a few per-instance changes (venue,
// eligibility, capability, where it came from). To keep what the server sends to the database
// small, a new instance is sent as just those changes, and Postgres rebuilds the full snapshot from
// the definition it already stores (see insertDrafts). What gets stored is exactly the same: a patch
// is only used when applying it gives back the snapshot exactly; otherwise the full snapshot is sent.

/** Top-level keys to set or delete, and for object values, the sub-keys to set or delete. */
export type SnapshotPatch = { set: Record<string, unknown>; del: string[]; sub: Record<string, { set: Record<string, unknown>; del: string[] }> };

type Obj = Record<string, unknown>;
const plain = (v: unknown): unknown => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObj(a) && isObj(b)) { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every(k => k in b && same(a[k], b[k])); }
  return false;
};

/** What Postgres does with a patch (jsonb `-` and `||`), in JS, so a patch can be checked before it's used. */
export function applySnapshotPatch(definition: unknown, p: SnapshotPatch): unknown {
  const out: Obj = { ...(definition as Obj) };
  for (const k of p.del) delete out[k];
  Object.assign(out, p.set);
  for (const [k, s] of Object.entries(p.sub)) { const v: Obj = { ...(out[k] as Obj) }; for (const d of s.del) delete v[d]; Object.assign(v, s.set); out[k] = v; }
  return out;
}

/** The patch from definition to snapshot, or null when the full snapshot should be sent instead. */
export function snapshotPatch(definition: unknown, snapshot: unknown): SnapshotPatch | null {
  const d = plain(definition), s = plain(snapshot);
  if (!isObj(d) || !isObj(s)) return null;
  const p: SnapshotPatch = { set: {}, del: [], sub: {} };
  for (const [k, v] of Object.entries(s)) {
    if (!(k in d)) { p.set[k] = v; continue; }
    if (same(d[k], v)) continue;
    const dv = d[k];
    if (isObj(dv) && isObj(v)) {
      const sub = { set: {} as Obj, del: Object.keys(dv).filter(x => !(x in v)) };
      for (const [x, y] of Object.entries(v)) if (!(x in dv) || !same(dv[x], y)) sub.set[x] = y;
      p.sub[k] = sub;
    } else p.set[k] = v;
  }
  p.del = Object.keys(d).filter(k => !(k in s));
  if (!same(applySnapshotPatch(d, p), s)) return null;
  if (JSON.stringify(p).length > JSON.stringify(s).length * 0.8) return null; // not worth it
  return p;
}
