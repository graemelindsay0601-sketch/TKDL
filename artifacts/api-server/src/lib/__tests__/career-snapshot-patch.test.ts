import { test } from "node:test";
import assert from "node:assert/strict";
import { applySnapshotPatch, snapshotPatch } from "../../career/calendar/snapshot-patch.ts";

const def = { key: "open-1", name: "Open", format: { legs: 5, outRule: "DOUBLE" }, content: { summary: "A long summary ".repeat(40), trophyId: "t1" },
  eligibility: { all: [{ type: "tour-card" }] }, capability: { engine: "a" }, fieldSize: 64, gone: true };
const snap = { key: "open-1", name: "Open", format: { legs: 5, outRule: "DOUBLE" }, content: { summary: "A long summary ".repeat(40), trophyId: "t1", venue: { key: "v", city: "Ayr" } },
  eligibility: { all: [{ type: "tour-card" }, { type: "country", countries: ["GBR"] }] }, capability: { engine: "b", liveScorer: true }, fieldSize: 64, resolvedFrom: { version: 3 } };

test("a snapshot patch rebuilds the snapshot exactly, and only carries what changed", () => {
  const p = snapshotPatch(def, snap)!;
  assert.ok(p);
  assert.deepEqual(applySnapshotPatch(def, p), snap);
  assert.deepEqual(p.del, ["gone"]);
  assert.deepEqual(Object.keys(p.set).sort(), ["resolvedFrom"]);
  assert.deepEqual(p.sub.content, { set: { venue: { key: "v", city: "Ayr" } }, del: [] });
  assert.ok(!("summary" in p.sub.content.set), "unchanged text isn't sent");
  assert.ok(JSON.stringify(p).length < JSON.stringify(snap).length / 2);
});

test("no patch when it wouldn't help or the shapes don't fit", () => {
  assert.equal(snapshotPatch(def, { totally: "different" }), null);
  assert.equal(snapshotPatch(null, snap), null);
  assert.equal(snapshotPatch([1, 2], snap), null);
});
