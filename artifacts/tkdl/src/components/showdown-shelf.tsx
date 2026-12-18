import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Chapter } from "@/components/premium/Premium";
import "@/styles/showdown.css";

export type ShowdownRecord = {
  enabled: boolean; played?: number; wins?: number; losses?: number; captained?: number; captainWins?: number;
  titles?: { month: string; monthName: string; captain: boolean; for: number; against: number; opponent: string }[];
};

export function useShowdownRecord(playerId: number) {
  const [d, setD] = useState<ShowdownRecord | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/showdown/players/${playerId}`, { credentials: "include" }).then(r => (r.ok ? r.json() : { enabled: false }))
      .then(x => { if (live) setD(x); }).catch(() => { if (live) setD({ enabled: false }); });
    return () => { live = false; };
  }, [playerId]);
  return d;
}

const short = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleString("en-GB", { month: "short", timeZone: "UTC" }).toUpperCase();

/** Profile (Trophies tab): Showdown Champion badges and the player's Showdown record. Hidden until they've been in one. */
export function ShowdownShelf({ playerId }: { playerId: number }) {
  const d = useShowdownRecord(playerId);
  if (!d?.enabled || !d.played) return null;
  const titles = d.titles ?? [];
  return (
    <div className="sd">
      <Chapter title="Showdown" id="pm-showdown" accent="#ff005c" aside={<Link href="/showdown" className="pm-chip">Open</Link>} />
      {titles.map(t => (
        <div key={t.month} className="sd-badge">
          <div className="medal">{short(t.month)}</div>
          <div><b>Showdown Champion</b><small>{t.monthName} {t.month.slice(0, 4)}{t.captain ? " · Captain" : ""} · {t.for}–{t.against} win over {t.opponent}</small></div>
        </div>
      ))}
      <div className="sd-stat">
        <div><strong>{titles.length}</strong><small>Showdowns won</small></div>
        <div><strong>{d.captainWins ?? 0}<span>/{d.captained ?? 0}</span></strong><small>Won as captain</small></div>
        <div><strong>{d.wins ?? 0}–{d.losses ?? 0}</strong><small>Showdown W–L</small></div>
      </div>
    </div>
  );
}
