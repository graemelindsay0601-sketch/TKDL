import { useEffect } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { apiFetchJson } from "@/lib/api-fetch";
import { useSettings } from "@/hooks/use-settings";
import { LEAGUES, sameTime, type League, type SeasonLite } from "@/lib/season-leagues";
import "./team-season.css";

export type LeagueSeason = SeasonLite & { leagueType: League; championId: number | null; championName: string | null; totalMatches: number; notes?: string | null };
export const useLeagueSeasons = (league: League, on = true) => useQuery<LeagueSeason[]>({
  queryKey: ["league-seasons", league], enabled: on, queryFn: () => apiFetchJson<LeagueSeason[]>(`/api/seasons?leagueType=${league}`),
});
/** Shift Wars has its own on/off setting. */
export function useLeagues() {
  const { data } = useSettings();
  return LEAGUES.filter(l => l.key !== "shift_wars" || data?.shift_wars_enabled);
}

/** Along the top of a season: the same month in the other leagues. */
export function LeagueSwitch({ season, league }: { season: SeasonLite; league: League }) {
  const leagues = useLeagues();
  const singles = useLeagueSeasons("singles", league !== "singles"), doubles = useLeagueSeasons("doubles", league !== "doubles"), shift = useLeagueSeasons("shift_wars", league !== "shift_wars");
  const lists = { singles: singles.data, doubles: doubles.data, shift_wars: shift.data };
  // Older links ask a Singles season for its Doubles or Shift Wars tab: take them to that month's own page.
  const tab = new URLSearchParams(useSearch()).get("tab"), [, go] = useLocation();
  const asked: League | null = tab === "doubles" ? "doubles" : tab === "shiftwars" ? "shift_wars" : null;
  const to = asked && asked !== league && lists[asked] ? sameTime(season, lists[asked]!) : null;
  useEffect(() => { if (to) go(`/seasons/${to.id}`, { replace: true }); }, [to, go]);
  return (
    <nav className="sl-switch" aria-label="This month in each league">
      {leagues.map(l => {
        const s = l.key === league ? season : lists[l.key] && sameTime(season, lists[l.key]!);
        const style = { ["--l" as string]: l.colour };
        return l.key === league ? <span key={l.key} className="on" aria-current="page" style={style}>{l.label}</span>
          : s ? <Link key={l.key} href={`/seasons/${s.id}`} style={style}>{l.label}</Link>
            : <span key={l.key} className="none" title="No season that month">{l.label}</span>;
      })}
    </nav>
  );
}
