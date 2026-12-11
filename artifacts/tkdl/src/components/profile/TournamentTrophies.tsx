import { Link } from "wouter";
import { useFetch } from "@/hooks/use-fetch";
import { Chapter } from "@/components/premium/Premium";
import type { Trophy } from "@/features/tournaments/api";

/** Medals with no wording on them (the plinth art says "League titles" and the like). A festive name gets the snowflake. */
const art = (t: Trophy) => (/christmas|xmas|festive|santa|new year/i.test(`${t.trophy} ${t.tournament}`) ? "/achievements-v2/seal-snow.webp" : "/achievements-v2/seal-trophy.webp");

/** Trophies from one-off tournaments (e.g. a Christmas knockout), on the same lit shelf as the league honours. Hidden until there's one. */
export function TournamentTrophies({ playerId }: { playerId: number }) {
  const { data } = useFetch<{ trophies: Trophy[] }>(`/api/players/${playerId}/tournament-trophies`);
  const list = data?.trophies ?? [];
  if (!list.length) return null;
  const rows: Trophy[][] = []; for (let i = 0; i < list.length; i += 3) rows.push(list.slice(i, i + 3));
  return (
    <section id="pm-event-trophies" style={{ scrollMarginTop: 64 }}>
      <Chapter title="Event trophies" accent="#ffd24a" aside={<span className="pm-honour-count p1">{list.length}</span>} />
      <div className="pm-honours">
        {rows.map((row, i) => (
          <div key={i} className="shelf">
            {row.map(t => (
              <Link key={t.tournamentId} href={`/tournaments/${t.tournamentId}`} className="piece">
                <div className="spot" />
                <img src={art(t)} alt="" loading="lazy" />
                <div className="place p1">Winner</div>
                <div className="what">{t.trophy}</div>
                <div className="when">{t.runnerUp ? `Beat ${t.runnerUp} in the final` : t.wonAt ? new Date(t.wonAt).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : ""}</div>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
