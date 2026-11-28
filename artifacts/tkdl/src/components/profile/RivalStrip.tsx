// Profile rival strip: nemesis (who beats you most), bunny (who you beat most) and arch rival
// (your hottest rivalry). Singles league games only. Data from GET /players/:id/rivals.
import { useEffect, useState } from "react";
import { Link } from "wouter";
import "@/pages/rivalries.css";

type R = { opponentId: number; opponent: string; wins: number; losses: number; heat: number; levelName: string; meetings: number } | null;

export function RivalStrip({ playerId }: { playerId: number }) {
  const [d, setD] = useState<{ nemesis: R; bunny: R; arch: R } | null>(null);
  useEffect(() => { fetch(`/api/players/${playerId}/rivals`).then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null)); }, [playerId]);
  if (!d || (!d.nemesis && !d.bunny && !d.arch)) return null;
  const tile = (cls: string, label: string, r: R, line: (x: NonNullable<R>) => string) => r
    ? <Link href={`/h2h?p1=${playerId}&p2=${r.opponentId}`} className={`rv-tile ${cls}`}><small>{label}</small><strong>{r.opponent}</strong><b>{r.wins}–{r.losses}</b><em>{line(r)}</em></Link>
    : <div className={`rv-tile ${cls} empty`}><small>{label}</small><strong>—</strong><b>&nbsp;</b><em>Nobody yet</em></div>;
  return (
    <div className="rv-strip">
      {tile("nem", "Nemesis", d.nemesis, () => "beats you most")}
      {tile("arch", "Arch rival", d.arch, r => `${r.levelName} · heat ${r.heat}`)}
      {tile("bun", "Bunny", d.bunny, () => "you beat most")}
    </div>
  );
}
