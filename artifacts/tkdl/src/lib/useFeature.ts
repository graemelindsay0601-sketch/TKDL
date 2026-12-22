import { useEffect, useState } from "react";

// One request per switch per 30 s, shared by every component that asks (pages often check the same
// switch in several places). Cleared when the admin PIN is unlocked, since that changes the answer.
const cache = new Map<string, { at: number; p: Promise<boolean> }>();
const TTL = 30_000;

// Switches asked for in the same moment go in one request (/api/feature-status?names=a,b,c): the Hub
// checks six or so as it opens, and on the free server each request counts.
let batch: { names: Set<string>; resolve: Map<string, (v: boolean) => void> } | null = null;

function flush(b: NonNullable<typeof batch>) {
  const names = [...b.names];
  fetch(`/api/feature-status?names=${names.join(",")}`, { credentials: "include" })
    .then(r => (r.ok ? r.json() : null))
    .then((all: Record<string, { available?: boolean }> | null) => {
      for (const n of names) { if (!all) cache.delete(n); b.resolve.get(n)?.(!!all?.[n]?.available); }
    })
    .catch(() => { for (const n of names) { cache.delete(n); b.resolve.get(n)?.(false); } });
}

function featureStatus(name: string): Promise<boolean> {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  if (!batch) { const b = { names: new Set<string>(), resolve: new Map<string, (v: boolean) => void>() }; batch = b; setTimeout(() => { batch = null; flush(b); }, 0); }
  const b = batch;
  b.names.add(name);
  const p = new Promise<boolean>(res => b.resolve.set(name, res));
  cache.set(name, { at: Date.now(), p });
  return p;
}

/** One switch, for code outside React (same cache and batching). */
export const isFeatureOn = featureStatus;

/** Forget cached switch answers (after the admin PIN is unlocked). */
export function clearFeatureCache() { cache.clear(); }

/** Whether a staged feature is on for this session (everyone, or admin preview). Fails closed. */
export function useFeature(name: string): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    featureStatus(name).then(v => { if (live) setOn(v); });
    return () => { live = false; };
  }, [name]);
  return on;
}
