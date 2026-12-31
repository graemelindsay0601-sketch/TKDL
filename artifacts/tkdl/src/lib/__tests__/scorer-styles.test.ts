import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../..");
const files = readdirSync(SRC, { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f) && !f.includes("__tests__"));

test("the scorer's styles are only ever imported together, so the phone width can't load last and win on a PC", () => {
  const alone = files.filter(f => /import\s+"[^"]*\/(modern-x01|scorer-light|scorer-tablet|modern-cricket|modern-party|scorer-fill)\.css"/.test(readFileSync(join(SRC, f), "utf8")));
  assert.deepEqual(alone, []);
  const order = [...readFileSync(join(SRC, "lib/scorer-styles.css"), "utf8").matchAll(/@import "\.\/([\w-]+)\.css"/g)].map(m => m[1]);
  assert.ok(order.indexOf("modern-x01") === 0 && order.indexOf("scorer-tablet") > 0);
});
