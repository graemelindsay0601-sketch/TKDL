import { useEffect, useState } from "react";

// One request per switch per 30 s, shared by every component that asks (pages often check the same
// switch in several places). Cleared when the admin PIN is unlocked, since that changes the answer.
const cache = new Map<string, { at: number; p: Promise<boolean> }>();
const TTL = 30_000;

function featureStatus(name: string): Promise<boolean> {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = fetch(`/api/feature-status/${name}`, { credentials: "include" })
    .then(r => (r.ok ? r.json() : null))
    .then((s: { available?: boolean } | null) => !!s?.available)
    .catch(() => { cache.delete(name); return false; });
  cache.set(name, { at: Date.now(), p });
  return p;
}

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
