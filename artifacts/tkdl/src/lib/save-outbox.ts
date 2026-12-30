/**
 * Saves that must not be lost (Graeme, 30 Dec 2026). A finished practice game, or a league match's darts, used to
 * be sent once: if the signal dropped at that moment it was gone. Now it is written to this phone first, then sent,
 * and stays here until the server has it. It is tried again when the signal returns, when the app is opened or
 * brought back to the front, and every minute while something is waiting.
 *
 * Only for requests that are safe to send twice: the server ignores a repeat of each of these.
 */
import { useSyncExternalStore } from "react";

export type OutboxItem = { id: string; url: string; body: string; label: string; at: number; tries: number };
export type SendResult = "sent" | "waiting" | "refused";

const KEY = "tkdl:save-outbox";
const MAX_AGE = 14 * 24 * 3600_000; // the server takes a late practice game for this long
const RETRY_MS = 60_000;

/** What a reply means: saved, not worth sending again, or try later. */
export function verdict(status: number): SendResult {
  if (status >= 200 && status < 300) return "sent";
  if (status === 408 || status === 425 || status === 429 || status >= 500 || status === 401 || status < 200 || (status >= 300 && status < 400)) return "waiting";
  return "refused";
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Post = (url: string, body: string) => Promise<number>;

/** The queue itself, without the browser, so it can be tested. */
export function createOutbox(store: () => Store | null, post: Post, now: () => number = Date.now) {
  const listeners = new Set<() => void>();
  const memory = new Map<string, OutboxItem>(); // when the phone won't store it, keep trying while the app is open
  const sending = new Map<string, Promise<SendResult>>();
  let count = 0;

  const stored = (): OutboxItem[] => {
    try {
      const x = JSON.parse(store()?.getItem(KEY) ?? "[]");
      return Array.isArray(x) ? x.filter(i => i && typeof i.id === "string" && typeof i.url === "string" && typeof i.body === "string") : [];
    } catch { return []; }
  };
  const write = (items: OutboxItem[]): boolean => {
    try { const s = store(); if (!s) return false; if (items.length) s.setItem(KEY, JSON.stringify(items)); else s.removeItem(KEY); return true; } catch { return false; }
  };
  const items = (): OutboxItem[] => { const s = stored(); return [...s, ...[...memory.values()].filter(m => !s.some(i => i.id === m.id))]; };
  const changed = () => { count = items().length; listeners.forEach(l => l()); };
  const drop = (id: string) => { memory.delete(id); write(stored().filter(i => i.id !== id)); changed(); };

  const add = (url: string, body: unknown, label: string): string => {
    const item: OutboxItem = { id: `${now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, url, body: JSON.stringify(body), label, at: now(), tries: 0 };
    if (!write([...stored(), item])) memory.set(item.id, item);
    changed();
    return item.id;
  };

  const sendOne = (id: string): Promise<SendResult> => {
    const busy = sending.get(id);
    if (busy) return busy;
    const item = items().find(i => i.id === id);
    if (!item) return Promise.resolve("sent"); // another tab got there first
    const run = (async (): Promise<SendResult> => {
      let v: SendResult;
      try { v = verdict(await post(item.url, item.body)); } catch { v = "waiting"; }
      if (v !== "waiting") { drop(id); return v; }
      const kept = stored();
      if (kept.some(i => i.id === id)) write(kept.map(i => (i.id === id ? { ...i, tries: i.tries + 1 } : i)));
      else { const m = memory.get(id); if (m) m.tries += 1; }
      return v;
    })().finally(() => sending.delete(id));
    sending.set(id, run);
    return run;
  };

  /** Send everything waiting, oldest first. Returns the ones that got through this time. */
  const flush = async (): Promise<OutboxItem[]> => {
    const done: OutboxItem[] = [];
    for (const i of items()) {
      if (sending.has(i.id)) continue;
      if (now() - i.at > MAX_AGE) { drop(i.id); continue; }
      if ((await sendOne(i.id)) === "sent") done.push(i);
    }
    return done;
  };

  return { add, sendOne, flush, items, count: () => count, refresh: changed, subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; } };
}

const box = createOutbox(
  () => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } },
  async (url, body) => {
    const stop = new AbortController();
    const t = setTimeout(() => stop.abort(), 30_000); // a half-dead signal must not hold it for ever
    try { return (await fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body, signal: stop.signal })).status; }
    finally { clearTimeout(t); }
  },
);

/** Keep it on this phone and send it. Resolves with what happened to the first try; a "waiting" one goes on trying by itself. */
export function saveSafely(url: string, body: unknown, label: string): Promise<SendResult> {
  return box.sendOne(box.add(url, body, label));
}

/** The same in two steps: it is safe on this phone at once, and sent when `send` is called. */
export function holdSafely(url: string, body: unknown, label: string): { send: () => Promise<SendResult>; delivered: () => boolean } {
  const id = box.add(url, body, label);
  return { send: () => box.sendOne(id), delivered: () => !box.items().some(i => i.id === id) };
}

/** How many saves are still waiting on this phone. */
export const useWaitingSaves = (): number => useSyncExternalStore(box.subscribe, box.count, () => 0);

/** Call once at start-up. `onLate` hears about saves that got through on a later try. */
export function startSaveOutbox(onLate?: (items: OutboxItem[]) => void): () => void {
  let running = false;
  const go = async () => {
    if (running || !box.items().length) return;
    running = true;
    try { const done = (await box.flush()).filter(i => i.tries > 0 || Date.now() - i.at > 60_000); if (done.length) onLate?.(done); }
    finally { running = false; }
  };
  const onShow = () => { if (document.visibilityState === "visible") void go(); };
  const onOnline = () => void go();
  box.refresh();
  const first = setTimeout(() => void go(), 4000);
  const timer = setInterval(onShow, RETRY_MS);
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onShow);
  return () => { clearTimeout(first); clearInterval(timer); window.removeEventListener("online", onOnline); document.removeEventListener("visibilitychange", onShow); };
}
