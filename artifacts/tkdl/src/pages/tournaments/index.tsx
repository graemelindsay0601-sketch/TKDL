// Tournaments list. Admins see drafts and a "New tournament" button.
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Crown, Plus, Swords, Trophy } from "lucide-react";
import { PageHero, PmEmpty } from "@/components/premium/Premium";
import { useAuth } from "@/context/auth";
import { api, formatLabel, type Tournament } from "@/features/tournaments/api";
import "./tournaments.css";

const pill = (t: Tournament) => t.lifecycle === "in_progress" ? <span className="tn-pill live">Live</span>
  : t.lifecycle === "completed" ? <span className="tn-pill done">Finished</span> : <span className="tn-pill draft">Draft</span>;

export default function Tournaments() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["tournaments"], queryFn: api.list, staleTime: 30_000 });
  const list = q.data?.tournaments ?? [];
  return (
    <div className="tn-page">
      <PageHero kicker="Knockouts and group nights" icon={<Swords className="w-3.5 h-3.5" />} title="Tournaments" gold
        sub="One-off tournaments, played on the normal scorer. Results stay in the tournament and don't change league stats or Elo.">
        {q.data?.canManage && <div className="tn-actions"><Link href="/tournaments/new" className="tn-btn"><Plus size={15} /> New tournament</Link></div>}
        {!q.data?.canManage && user?.isAdmin && <p className="tn-note" style={{ marginTop: 12 }}>To create or manage tournaments, unlock <Link href="/admin" style={{ color: "#ffd24a" }}>Admin</Link> with your PIN first.</p>}
      </PageHero>
      {q.isError && <p className="tn-err">{(q.error as Error).message}</p>}
      {q.isSuccess && !list.length && <PmEmpty icon={<Trophy className="w-6 h-6" />} title="No tournaments yet" line={q.data?.canManage ? "Create the first one with New tournament." : "Knockouts and group nights show up here when one starts."} />}
      <div className="tn-list">
        {list.map(t => (
          <Link key={t.id} href={`/tournaments/${t.id}`} className={`tn-card${t.lifecycle === "in_progress" ? " live" : ""}`}>
            {pill(t)}
            <h3>{t.name}</h3>
            <p>{t.gameName} · {formatLabel(t)} · {t.entryCount} players</p>
            {t.championName && <div className="tn-champ-line"><Crown size={14} /> {t.championName}</div>}
          </Link>
        ))}
      </div>
    </div>
  );
}
