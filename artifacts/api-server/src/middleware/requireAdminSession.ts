/**
 * The one and only admin gate for the whole app.
 *
 * Previously, several route files each had their own copy of an "admin PIN"
 * check that accepted a raw PIN sent with every single request (as an
 * X-Admin-Pin header or an `adminPin` field in the body), with no rate
 * limiting and a hardcoded fallback PIN if ADMIN_PIN wasn't set in the
 * environment. Some of those routes were reachable from pages any logged-in
 * player can open (not just the PIN-gated /admin page), so a player who
 * guessed or viewed the default PIN in the shipped frontend bundle could
 * hit them directly.
 *
 * The real PIN check now lives in exactly one place: POST /admin/verify-pin
 * in routes/admin.ts, which is rate-limited and sets req.session.isAdmin
 * on success. Every other admin-only route — across every file — should
 * use THIS middleware, which only trusts that session flag. There is no PIN
 * fallback here on purpose: if you're not verified, you're not an admin.
 */
import type { Request, Response, NextFunction } from "express";

export function requireAdminSession(req: Request, res: Response, next: NextFunction): void {
  if (!(req.session as any)?.isAdmin) {
    res.status(403).json({ error: "Admin access required — verify the admin PIN first" });
    return;
  }
  next();
}

/**
 * Gate every `/admin/...` request that reaches the router it's mounted on, except the PIN check.
 *
 * Don't swap this for `router.use(/regex/, requireAdminSession)`. On Express 5 a RegExp mount path
 * that ends in "/" (as `/^\/admin\/(?!verify-pin)/` did) never matches a request, so that gate
 * silently let everything through. Testing `req.path` ourselves can't be changed by a router update.
 */
const ADMIN_PATH = /^\/admin(?:\/|$)/i;
const ADMIN_OPEN = /^\/admin\/verify-pin\/?$/i;
export function adminPathGate(req: Request, res: Response, next: NextFunction): void {
  if (ADMIN_PATH.test(req.path) && !ADMIN_OPEN.test(req.path)) { requireAdminSession(req, res, next); return; }
  next();
}
