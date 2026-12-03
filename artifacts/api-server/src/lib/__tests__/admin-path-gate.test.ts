import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { adminPathGate } from "../../middleware/requireAdminSession.ts";

// A stand-in for routes/admin.ts: the gate, then routes that must not be reachable without a session.
async function call(path: string, method = "GET", isAdmin = false) {
  const app = express();
  app.use((req, _res, next) => { (req as any).session = { isAdmin }; next(); });
  const r = express.Router();
  r.post("/admin/verify-pin", (_req, res) => { res.json({ pin: true }); });
  r.use(adminPathGate);
  r.get("/admin/seasons", (_req, res) => { res.json({ open: true }); });
  r.delete("/admin/players/:id", (_req, res) => { res.json({ deleted: true }); });
  r.get("/public", (_req, res) => { res.json({ public: true }); });
  r.get("/administrators", (_req, res) => { res.json({ notAdmin: true }); });
  const outer = express.Router(); outer.use(r); app.use("/api", outer);
  const server = app.listen(0);
  try {
    const port = (server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api${path}`, { method });
    return res.status;
  } finally { server.close(); }
}

test("admin routes need an admin session", async () => {
  assert.equal(await call("/admin/seasons"), 403);
  assert.equal(await call("/admin/players/3", "DELETE"), 403);
  assert.equal(await call("/ADMIN/seasons"), 403); // Express routes are case-insensitive
  assert.equal(await call("/admin/seasons/"), 403);
});

test("an admin session gets through", async () => {
  assert.equal(await call("/admin/seasons", "GET", true), 200);
  assert.equal(await call("/admin/players/3", "DELETE", true), 200);
});

test("the PIN check and non-admin routes stay open", async () => {
  assert.equal(await call("/admin/verify-pin", "POST"), 200);
  assert.equal(await call("/public"), 200);
  assert.equal(await call("/administrators"), 200);
});

test("the old RegExp mount really did let everything through on Express 5 (why this gate exists)", async () => {
  const app = express(); const r = express.Router();
  r.use(/^\/admin\/(?!verify-pin)/, (_req, res) => { res.status(403).end(); });
  r.get("/admin/seasons", (_req, res) => { res.json({}); });
  app.use("/api", r);
  const server = app.listen(0);
  try { assert.equal((await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/admin/seasons`)).status, 200); }
  finally { server.close(); }
});
