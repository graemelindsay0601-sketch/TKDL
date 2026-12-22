#!/usr/bin/env node
/**
 * Restore a TKDL league backup into an EMPTY TKDL database (Graeme, 22 Dec 2026).
 *
 *   DATABASE_URL=postgres://... node scripts/restore-backup.mjs <backup.json | backup.tkdl-backup> [password]
 *
 * The target must already have TKDL's tables (start the app against it once) and no league data in
 * them: the script refuses to load into a database that has players or matches, so it can never
 * overwrite a live league. Tables are loaded in passes, so foreign keys sort themselves out; then every
 * id sequence is moved past the restored rows. Accounts come back as a list only (no passwords are ever
 * in a backup): set fresh passwords afterwards.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { webcrypto } from "node:crypto";
import { createRequire } from "node:module";
// pg lives with the database package (lib/db), not the API itself.
const pg = createRequire(new URL("../../../lib/db/package.json", import.meta.url))("pg");

const [file, password] = process.argv.slice(2);
if (!file || !process.env.DATABASE_URL) {
  console.error("Usage: DATABASE_URL=... node scripts/restore-backup.mjs <backup.json|backup.tkdl-backup> [password]");
  process.exit(2);
}

async function readBackup() {
  const raw = readFileSync(file);
  if (raw.subarray(0, 8).toString() !== "Salted__") return JSON.parse(raw.toString("utf8"));
  if (!password) throw new Error("This is an encrypted automatic backup: give the password after the file name");
  const salt = raw.subarray(8, 16), body = raw.subarray(16);
  const base = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await webcrypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 200_000 }, base, 384));
  const key = await webcrypto.subtle.importKey("raw", bits.slice(0, 32), "AES-CBC", false, ["decrypt"]);
  const gz = await webcrypto.subtle.decrypt({ name: "AES-CBC", iv: bits.slice(32, 48) }, key, body).catch(() => { throw new Error("Wrong password, or the file is damaged"); });
  return JSON.parse(gunzipSync(Buffer.from(gz)).toString("utf8"));
}

const backup = await readBackup();
if (backup.format !== "tkdl-league-backup") throw new Error("Not a TKDL league backup");
console.log(`Backup from ${backup.exportedAt}: ${Object.keys(backup.data).length} tables, ${Object.values(backup.manifest).reduce((a, b) => a + b, 0)} rows`);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const count = async t => Number((await client.query(`SELECT count(*)::int n FROM "${t}"`)).rows[0].n);
for (const t of ["players", "matches"]) {
  if ((await client.query(`SELECT to_regclass($1) r`, [`public.${t}`])).rows[0].r === null) throw new Error(`The target has no "${t}" table: start TKDL against it once first`);
  if (await count(t) > 0) throw new Error(`The target already has ${t}. This only restores into an empty TKDL database.`);
}

// Column types, so json/jsonb values go in as JSON and array columns as arrays.
const cols = new Map();
for (const r of (await client.query(`SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema='public'`)).rows) {
  if (!cols.has(r.table_name)) cols.set(r.table_name, new Map());
  cols.get(r.table_name).set(r.column_name, r.data_type);
}

// Optional (nullable) foreign-key columns and primary keys, for tables that point at each other.
const fkNullable = new Map(), pkOf = new Map();
for (const r of (await client.query(`SELECT c.conrelid::regclass::text t, a.attname col FROM pg_constraint c
  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
  WHERE c.contype='f' AND NOT a.attnotnull AND c.connamespace='public'::regnamespace`)).rows) {
  const t = r.t.replace(/"/g, ""); if (!fkNullable.has(t)) fkNullable.set(t, new Set()); fkNullable.get(t).add(r.col);
}
for (const r of (await client.query(`SELECT i.indrelid::regclass::text t, array_agg(a.attname::text ORDER BY a.attnum) cols FROM pg_index i
  JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indisprimary GROUP BY 1`)).rows) pkOf.set(r.t.replace(/"/g, ""), r.cols);

async function load(table, rows, blank = new Set()) {
  const types = cols.get(table);
  if (!types) return { skipped: "no such table here" };
  const names = Object.keys(rows[0] ?? {}).filter(c => types.has(c));
  if (!rows.length || !names.length) return { rows: 0 };
  await client.query("BEGIN");
  try {
    // Seeded tables (definitions the app fills on start) are replaced by the backup's copy.
    await client.query(`DELETE FROM "${table}"`);
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200), vals = [];
      const tuples = chunk.map(row => `(${names.map(c => {
        const v = blank.has(c) ? null : row[c], t = types.get(c);
        vals.push(v === null || v === undefined ? null : (t === "json" || t === "jsonb") ? JSON.stringify(v) : v);
        return `$${vals.length}`;
      }).join(",")})`);
      await client.query(`INSERT INTO "${table}" (${names.map(c => `"${c}"`).join(",")}) VALUES ${tuples.join(",")}`, vals);
    }
    await client.query("COMMIT");
    return { rows: rows.length };
  } catch (e) { await client.query("ROLLBACK"); return { error: e }; }
}

const pending = Object.entries(backup.data).filter(([t]) => t !== "account_directory");
let pass = 0;
while (pending.length && pass < 8) {
  pass += 1;
  const failed = [];
  for (const [t, rows] of pending) {
    const r = await load(t, rows);
    if (r.error) failed.push([t, rows, r.error]);
    else if (r.skipped) console.log(`  skipped ${t} (${r.skipped})`);
  }
  if (failed.length === pending.length) {
    console.log(`  ${failed.length} table(s) point at each other: loading them with their links blank first`);
    break;
  }
  pending.length = 0; pending.push(...failed.map(([t, rows]) => [t, rows]));
}

// Tables that point at each other (a tournament names its champion entry; each entry names its
// tournament): load them with those optional links blank, then put the links back.
if (pending.length) {
  const later = [];
  let left = [...pending];
  for (let round = 0; round < 8 && left.length; round++) {
    const next = [];
    for (const [t, rows] of left) {
      const blank = fkNullable.get(t) ?? new Set();
      const r = await load(t, rows, blank);
      if (r.error) next.push([t, rows, r.error]); else later.push([t, rows, blank]);
    }
    if (next.length === left.length) { for (const [t, , e] of next) console.error(`  could not load ${t}: ${e.message}`); break; }
    left = next.map(([t, rows]) => [t, rows]);
  }
  for (const [t, rows, blank] of later) {
    const pk = pkOf.get(t), cs = [...blank].filter(c => rows.some(r => r[c] != null));
    if (!pk || !cs.length) continue;
    for (const row of rows) {
      const set = cs.filter(c => row[c] != null);
      if (!set.length) continue;
      const vals = [...set.map(c => row[c]), ...pk.map(k => row[k])];
      await client.query(`UPDATE "${t}" SET ${set.map((c, i) => `"${c}" = $${i + 1}`).join(", ")} WHERE ${pk.map((k, i) => `"${k}" = $${set.length + i + 1}`).join(" AND ")}`, vals);
    }
  }
}

// Move every id sequence past the restored rows.
const seqs = (await client.query(`SELECT c.relname t, a.attname col, pg_get_serial_sequence(format('%I', c.relname), a.attname) seq
  FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname='public' AND c.relkind='r' AND a.attnum > 0 AND pg_get_serial_sequence(format('%I', c.relname), a.attname) IS NOT NULL`)).rows;
for (const s of seqs) await client.query(`SELECT setval($1, GREATEST(COALESCE((SELECT max("${s.col}") FROM "${s.t}"), 0), 1))`, [s.seq]);

let bad = 0;
for (const [t, n] of Object.entries(backup.manifest)) {
  if (t === "account_directory" || !cols.has(t)) continue;
  const now = await count(t);
  if (now !== n) { bad += 1; console.error(`  ${t}: backup ${n}, restored ${now}`); }
}
await client.end();
console.log(bad ? `Finished with ${bad} table(s) not matching.` : `Restored: every table matches the backup. Accounts: ${backup.data.account_directory?.length ?? 0} to set passwords for.`);
process.exit(bad ? 1 : 0);
