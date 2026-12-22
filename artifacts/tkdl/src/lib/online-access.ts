import { useEffect, useState } from "react";

/** Can this player use online play? (live for everyone, admin preview, or picked as a tester). Kept out of the page so the sidebar doesn't load it.
 *  One check shared by every card on the page, refreshed at most once a minute. */
let cached: { at: number; p: Promise<boolean> } | null = null;
function check(): Promise<boolean> {
  if (!cached || Date.now() - cached.at > 60_000) {
    cached = { at: Date.now(), p: fetch("/api/online/me?check=1", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(d => !!d?.allowed).catch(() => false) };
  }
  return cached.p;
}
export function useOnlineAllowed(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => { let live = true; void check().then(v => { if (live) setOk(v); }); return () => { live = false; }; }, []);
  return ok;
}
