// SQL side of packed rows (packed-rows-format.ts): rebuilds the array of row objects inside Postgres,
// so `jsonb_to_recordset(${packedRows(rows)})` reads exactly what `jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)` did.
import { sql, type SQL } from "drizzle-orm";
import { packRows } from "./packed-rows-format.ts";

export function packedRows(rows: readonly unknown[]): SQL {
  return sql`(SELECT COALESCE(jsonb_agg((SELECT jsonb_object_agg(k.key, r.v -> (k.i::int - 1)) FROM jsonb_array_elements_text(p.c->'k') WITH ORDINALITY k(key, i)) ORDER BY r.o), '[]'::jsonb)
    FROM (SELECT ${JSON.stringify(packRows(rows))}::jsonb AS c) p, jsonb_array_elements(p.c->'r') WITH ORDINALITY r(v, o))`;
}
