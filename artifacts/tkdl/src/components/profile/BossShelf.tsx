import { Link } from "wouter";
import { useFetch } from "@/hooks/use-fetch";
import { Chapter } from "@/components/premium/Premium";

type Shelf = { beaten: number; total: number; worlds: string[]; ascension: { one: number; two: number }; rush: { bestSeconds: number | null; mostBosses: number } };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Boss Battle on the Trophies tab: bestiary, Ascension medals and Boss Rush best. Hidden until a boss is beaten. */
export function BossShelf({ playerId }: { playerId: number }) {
  const { data } = useFetch<{ shelf: Shelf | null }>(`/api/players/${playerId}/boss-shelf`);
  const s = data?.shelf;
  if (!s) return null;
  const pieces = [
    { key: "bestiary", img: "/achievements-v2/seal-skull.webp", place: `${s.beaten} / ${s.total}`, what: "Bosses beaten", color: "#ff7a45",
      when: s.worlds.length ? `${s.worlds.length} world${s.worlds.length === 1 ? "" : "s"} cleared` : "No world cleared yet" },
    { key: "ascension", img: "/achievements-v2/seal-flame.webp", place: String(s.ascension.one + s.ascension.two), what: "Ascension medals", color: "#ff2d55",
      when: s.ascension.two ? `${s.ascension.two} at Ascension 2` : s.ascension.one ? "All at Ascension 1" : "Beat a boss on Ascension" },
    { key: "rush", img: "/achievements-v2/seal-stopwatch.webp", place: s.rush.bestSeconds != null ? mmss(s.rush.bestSeconds) : s.rush.mostBosses ? `${s.rush.mostBosses}` : "–",
      what: "Boss Rush", color: "#ffd24a",
      when: s.rush.bestSeconds != null ? "Best full clear" : s.rush.mostBosses ? `Most bosses in one run` : s.beaten === s.total ? "Ladder cleared: Rush is open" : "Clear the ladder to enter" },
  ];
  return (
    <section id="pm-boss-shelf" style={{ scrollMarginTop: 64 }}>
      <Chapter title="Boss Battle" accent="#ff7a45" />
      <div className="pm-honours">
        <div className="shelf">
          {pieces.map(p => (
            <Link key={p.key} href="/boss-battle" className="piece">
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
