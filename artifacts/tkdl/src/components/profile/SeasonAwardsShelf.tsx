// Season Awards won, on the profile: one trophy per award with its season, and a link to the
// ceremony on TKDL LIVE. Shows nothing for players who haven't won or been nominated yet.
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Award, ChevronRight, Crown, Flame, Shield, Star, Swords, Target, TrendingUp, Trophy, Zap } from "lucide-react";
import "./season-awards-shelf.css";

type Item = { seasonId: number; seasonName: string; key: string; title: string; icon: string; color: string; stat: string };
type Data = { won: Item[]; nominations: number; total: number };
const ICON: Record<string, typeof Award> = { crown: Crown, trophy: Trophy, target: Target, flame: Flame, zap: Zap, swords: Swords, trending: TrendingUp, star: Star, shield: Shield, award: Award };

export function SeasonAwardsShelf({ playerId }: { playerId: number }) {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => { setD(null); fetch(`/api/players/${playerId}/season-awards`).then(r => (r.ok ? r.json() : null)).then(setD).catch(() => {}); }, [playerId]);
  if (!d || (!d.total && !d.nominations)) return null;
  return (
    <section className="sa-shelf">
      <div className="sa-head"><span><Trophy size={13} /> Season Awards</span><em>{d.total} won · {d.nominations} more nomination{d.nominations === 1 ? "" : "s"}</em></div>
      {d.won.length > 0 ? (
        <div className="sa-row">
          {d.won.map(i => {
            const Ic = ICON[i.icon] ?? Award;
            return (
              <div key={`${i.seasonId}-${i.key}`} className="sa-item" style={{ ["--sa" as string]: i.color }}>
                <span className="sa-ic"><Ic size={20} /></span>
                <b>{i.title}</b>
                <small>{i.seasonName}</small>
                <em>{i.stat}</em>
              </div>
            );
          })}
        </div>
      ) : <p className="sa-none">Nominated, still chasing a first award.</p>}
      <Link href="/tkdl-live?awards=1" className="sa-watch">Watch the ceremony on TKDL LIVE <ChevronRight size={14} /></Link>
    </section>
  );
}
