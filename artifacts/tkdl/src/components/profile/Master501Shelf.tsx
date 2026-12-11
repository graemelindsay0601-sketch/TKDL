import { Link } from "wouter";
import { useFetch } from "@/hooks/use-fetch";
import { Chapter } from "@/components/premium/Premium";

type Shelf = { bestTier: { tier: number; name: string; color: string } | null; bossesBeaten: number[]; cupWins: string[] };

/** Master 501 on the Trophies tab: best tier reached, bosses beaten, weekly Cup wins. Hidden until there's something to show. */
export function Master501Shelf({ playerId }: { playerId: number }) {
  const { data } = useFetch<{ shelf: Shelf | null }>(`/api/players/${playerId}/m501-shelf`);
  const s = data?.shelf;
  if (!s || !s.bestTier) return null;
  const pieces = [
    { key: "tier", img: "/achievements-v2/seal-stairs.webp", place: `Tier ${s.bestTier.tier}`, what: s.bestTier.name, when: "Best tier won", color: s.bestTier.color },
    { key: "boss", img: "/achievements-v2/seal-crownskull.webp", place: `${s.bossesBeaten.length} / 5`, what: "Bosses beaten", when: s.bossesBeaten.length === 5 ? "All five masters" : s.bossesBeaten.length ? `${s.bossesBeaten.length === 1 ? "Tier" : "Tiers"} ${s.bossesBeaten.join(", ")}` : "None yet", color: "#ff7a45" },
    { key: "cup", img: "/achievements-v2/seal-trophy.webp", place: String(s.cupWins.length), what: s.cupWins.length === 1 ? "Cup win" : "Cup wins", when: s.cupWins[0] ? `Last: w/c ${new Date(s.cupWins[0] + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Weekly Master 501 Cup", color: "#ffd24a" },
  ];
  return (
    <section id="pm-m501-shelf" style={{ scrollMarginTop: 64 }}>
      <Chapter title="Master 501" accent="#ffd24a" />
      <div className="pm-honours">
        <div className="shelf">
          {pieces.map(p => (
            <Link key={p.key} href="/master501" className="piece">
              <div className="spot" />
              <img src={p.img} alt="" loading="lazy" />
              <div className="place" style={{ color: p.color }}>{p.place}</div>
              <div className="what">{p.what}</div>
              <div className="when">{p.when}</div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
