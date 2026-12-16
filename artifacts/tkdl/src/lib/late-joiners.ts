import { useEffect, useState } from "react";

/** This month's late joiners (player ids), for the "Late joiner" tag. Fetched once per page load. */
let cache: Promise<Set<number>> | null = null;
function load(): Promise<Set<number>> {
  cache ??= fetch("/api/late-joiners").then(r => (r.ok ? r.json() : { players: [] }))
    .then((d: { players?: { playerId: number }[] }) => new Set((d.players ?? []).map(p => p.playerId)))
    .catch(() => new Set<number>());
  return cache;
}

export function useIsLateJoiner(playerId: number | null | undefined): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    if (playerId) void load().then(s => { if (live) setOn(s.has(playerId)); });
    return () => { live = false; };
  }, [playerId]);
  return on;
}
