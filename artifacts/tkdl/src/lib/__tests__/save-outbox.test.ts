import assert from "node:assert/strict";
import test from "node:test";
import { createOutbox, verdict } from "../save-outbox.ts";

function phone() { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; }
type Reply = number | "down";
function server(replies: Reply[]) { const got: string[] = []; return { got, post: async (_u: string, b: string) => { const r = replies.length > 1 ? replies.shift()! : replies[0]; if (r === "down") throw new TypeError("Failed to fetch"); got.push(b); return r; } }; }

test("saved, refused or try again", () => {
  assert.equal(verdict(200), "sent"); assert.equal(verdict(201), "sent");
  for (const s of [400, 403, 404, 409, 413]) assert.equal(verdict(s), "refused");
  for (const s of [408, 429, 500, 502, 503]) assert.equal(verdict(s), "waiting");
});
test("no signal: the game stays on the phone and goes later, exactly the same", async () => {
  const p = phone(), s = server(["down", "down", 200]), box = createOutbox(() => p, s.post);
  const id = box.add("/x", { darts: [1, 2, 3] }, "501");
  assert.equal(await box.sendOne(id), "waiting"); assert.equal(box.count(), 1);
  assert.deepEqual(await box.flush(), []);
  assert.deepEqual((await box.flush()).map(i => i.label), ["501"]);
  assert.equal(box.count(), 0); assert.deepEqual(s.got, ['{"darts":[1,2,3]}']);
});
test("the app is closed before it sends: it is still there next time", async () => {
  const p = phone(); createOutbox(() => p, server(["down"]).post).add("/x", { a: 1 }, "Cricket");
  const s = server([200]), next = createOutbox(() => p, s.post);
  assert.equal((await next.flush()).length, 1); assert.equal(s.got.length, 1); assert.equal(next.items().length, 0);
});
test("a refused one is dropped and doesn't hold up the rest; two sends at once are one request", async () => {
  const p = phone(), s = server([400, 200]), box = createOutbox(() => p, s.post);
  box.add("/bad", {}, "bad"); const good = box.add("/good", {}, "good");
  assert.deepEqual((await box.flush()).map(i => i.label), ["good"]); assert.equal(box.items().length, 0);
  assert.equal(await box.sendOne(good), "sent"); assert.equal(s.got.length, 2);
  const again = box.add("/twice", {}, "t"); await Promise.all([box.sendOne(again), box.sendOne(again)]); assert.equal(s.got.length, 3);
});
test("a phone that won't store anything still keeps trying while the app is open", async () => {
  const s = server(["down", 200]), box = createOutbox(() => ({ getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => {} }), s.post);
  assert.equal(await box.sendOne(box.add("/x", {}, "501")), "waiting");
  assert.equal((await box.flush()).length, 1);
});
test("given up on after two weeks", async () => {
  let t = 0; const p = phone(), s = server([200]), box = createOutbox(() => p, s.post, () => t);
  box.add("/x", {}, "old"); t = 15 * 24 * 3600_000;
  await box.flush(); assert.equal(s.got.length, 0); assert.equal(box.items().length, 0);
});
