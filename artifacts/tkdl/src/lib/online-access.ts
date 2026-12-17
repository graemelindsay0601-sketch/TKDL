import { useEffect, useState } from "react";

/** Can this player use online play? (live for everyone, admin preview, or picked as a tester). Kept out of the page so the sidebar doesn't load it. */
export function useOnlineAllowed(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    fetch("/api/online/me", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(d => setOk(!!d?.allowed)).catch(() => {});
  }, []);
  return ok;
}
