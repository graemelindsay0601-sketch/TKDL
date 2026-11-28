// Profile rival strip: nemesis (who beats you most), bunny (who you beat most) and arch rival
// (your hottest rivalry). Singles league games only. Data from GET /players/:id/rivals.
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Swords } from "lucide-react";
import type { Series } from "@/components/rivalries/RivalSeries";
import "@/components/rivalries/rival-series.css";
import "@/pages/rivalries.css";

type R = { opponentId: number; opponent: string; wins: number; losses: number; heat: number; levelName: string; meetings: number } | null;

export function RivalStrip({ playerId }: { playerId: number }) {
  const [d, setD] = useState<{ nemesis: R; bunny: R; arch: R } | null>(null);
  const [series, setSeries] = useState<Series | null>(null);
  useEffect(() => { fetch(`/api/players/${playerId}/rivals`).then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null)); }, [playerId]);
  // Their declared rival this season, if they have one.
  useEffect(() => {
    fetch("/api/rival-series").then(r => r.ok ? r.json() : null)
      .then(x => setSeries((x?.series ?? []).find((s: Series) => s.challengerId === playerId || s.rivalId === playerId) ?? null)).catch(() => setSeries(null));
  }, [playerId]);
  if (!d || (!d.nemesis && !d.bunny && !d.arch)) return null;
  const sv = series && (() => {
    const meC = series.challengerId === playerId;
    const opp = meC ? series.rival : series.challenger, oppId = meC ? series.rivalId : series.challengerId;
    const mine = meC ? series.challengerWins : series.rivalWins, theirs = meC ? series.rivalWins : series.challengerWins;
    const state = series.status === "active" ? "Season series" : series.winnerId === playerId ? "Won the series" : series.winnerId ? "Lost the series" : "Series drawn";
    return { opp, oppId, mine, theirs, state };
  })();
  const tile = (cls: string, label: string, r: R, line: (x: NonNullable<R>) => string) => r
    ? <Link href={`/h2h?p1=${playerId}&p2=${r.opponentId}`} className={`rv-tile ${cls}`}><small>{label}</small><strong>{r.opponent}</strong><b>{r.wins}–{r.losses}</b><em>{line(r)}</em></Link>
    : <div className={`rv-tile ${cls} empty`}><small>{label}</small><strong>—</strong><b>&nbsp;</b><em>Nobody yet</em></div>;
  return (
    <div>
    <div className="rv-strip">
      {tile("nem", "Nemesis", d.nemesis, () => "beats you most")}
      {tile("arch", "Arch rival", d.arch, r => `${r.levelName} · heat ${r.heat}`)}
      {tile("bun", "Bunny", d.bunny, () => "you beat most")}
    </div>
    {sv && <Link href={`/h2h?p1=${playerId}&p2=${sv.oppId}`} className="rs-banner"><Swords size={16} /><span>Declared rival: {sv.opp} · {sv.state}</span><b>{sv.mine}–{sv.theirs}</b></Link>}
    </div>
  );
}
