// Compact transport for long lists whose rows repeat the same sub-objects (e.g. 4,000 Career events
// sharing ~130 venues). Each listed field is sent once in a table and rows refer to it by index;
// unpackRows rebuilds exactly the same rows. Pure, shared by the server and the app.
export type PackedRows = { v: 1; fields: string[]; dict: Record<string, unknown[]>; rows: Record<string, unknown>[] };

export function packRows(rows: Record<string, unknown>[], fields: string[]): PackedRows {
  const dict: Record<string, unknown[]> = {}, seen: Record<string, Map<string, number>> = {};
  for (const f of fields) { dict[f] = []; seen[f] = new Map(); }
  const out = rows.map(r => {
    const o: Record<string, unknown> = { ...r };
    for (const f of fields) {
      if (!(f in r)) continue;
      const k = JSON.stringify(r[f]);
      let i = seen[f].get(k);
      if (i === undefined) { i = dict[f].length; dict[f].push(r[f]); seen[f].set(k, i); }
      o[f] = i;
    }
    return o;
  });
  return { v: 1, fields, dict, rows: out };
}

export function unpackRows<T = Record<string, unknown>>(p: PackedRows): T[] {
  return p.rows.map(r => {
    const o: Record<string, unknown> = { ...r };
    for (const f of p.fields) if (typeof r[f] === "number") o[f] = p.dict[f][r[f] as number];
    return o as T;
  });
}
