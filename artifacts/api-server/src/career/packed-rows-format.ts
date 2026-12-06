// Packed rows: an array of row objects sent as {"k": [column names], "r": [[values], ...]}, so each
// column name crosses the wire once instead of once per row (34-45% smaller on Career's big writes,
// which Render bills as outbound bandwidth to the database). Pure; see packed-rows.ts for the SQL.

export type Packed = { k: string[]; r: unknown[][] };

export function packRows(input: readonly unknown[]): Packed {
  const rows = input as readonly Record<string, unknown>[];
  const k: string[] = [], at = new Map<string, number>();
  for (const row of rows) for (const key of Object.keys(row)) if (row[key] !== undefined && !at.has(key)) { at.set(key, k.length); k.push(key); }
  return { k, r: rows.map(row => k.map(key => (row[key] === undefined ? null : row[key]))) };
}

/** The inverse, as Postgres does it (for tests): missing and undefined both come back as null. */
export function unpackRows(p: Packed): Record<string, unknown>[] {
  return p.r.map(values => Object.fromEntries(p.k.map((key, i) => [key, values[i] ?? null])));
}
