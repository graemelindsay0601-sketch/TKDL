/** A Doubles or Shift Wars season: how it finished (or stands) and every match in it. Data: GET /api/seasons/:id/team-season. */
import { Fragment, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft, Calendar, Hash, Skull, Trophy } from "lucide-react";
import { apiFetchJson } from "@/lib/api-fetch";
import { readableGameType } from "@/lib/darts-rules";
import { championOf, LEAGUES, type League } from "@/lib/season-leagues";
import { LeagueSwitch, type LeagueSeason } from "./leagues";
import "./team-season.css";

type Team = { position: number; id: number; name: string; points: number; wins: number; losses: number; elo: number | null; out: boolean; champion: boolean; players: { id: number; name: string }[] };
type Side = { teamId: number; name: string; players: string[]; points: number | null };
type Match = { id: string; playedAt: string; gameType: string; stake: number; winners: Side[]; losers: Side[] };
export type TeamSeasonData = { season: LeagueSeason; teams: Team[]; matches: Match[] };
export const useTeamSeason = (id: number) => useQuery<TeamSeasonData>({ queryKey: ["team-season", id], enabled: id > 0, queryFn: () => apiFetchJson<TeamSeasonData>(`/api/seasons/${id}/team-season`) });

export function TeamTable({ d }: { d: TeamSeasonData }) {
  const doubles = d.season.leagueType === "doubles", champ = championOf({ ...d.season, totalMatches: d.matches.length }, d.season.leagueType);
  if (!d.teams.length) return <p className="ts-none">{d.season.isActive && doubles ? "The draw hasn't been made yet. The pairs show here once it has." : "No table was kept for this season."}</p>;
  return (
    <ol className="ts-table">
      {d.teams.map(t => (
        <li key={t.id} className={`${t.position <= 3 && !t.out ? `p${t.position}` : ""}${t.out ? " out" : ""}`}>
          <span className="pos">{t.out ? <Skull size={15} aria-label="Knocked out" /> : t.position}</span>
          <div className="who">
            <b>{doubles && t.players.length ? t.players.map((p, i) => <Fragment key={p.id}>{i > 0 && " & "}<Link href={`/players/${p.id}`}>{p.name}</Link></Fragment>) : t.name}{champ && t.champion && <Trophy size={14} aria-label="Champion" />}</b>
            {!doubles && t.players.length > 0 && <small>{t.players.map(p => p.name).join(", ")}</small>}
            {doubles && t.elo != null && <small>Rating {t.elo}</small>}
          </div>
          <span className="rec"><i>{t.wins}</i> won<br /><em>{t.losses}</em> lost</span>
          <span className="pts"><b>{t.points}</b>pts</span>
        </li>
      ))}
    </ol>
  );
}

const Sides = ({ sides }: { sides: Side[] }) => <>{sides.map((s, i) => <Fragment key={s.teamId}>{i > 0 && <u> and </u>}{s.name}</Fragment>)}</>;
const threw = (sides: Side[]) => sides.flatMap(s => s.players).join(", ");

export function TeamMatches({ matches, doubles }: { matches: Match[]; doubles: boolean }) {
  const [all, setAll] = useState(false);
  if (!matches.length) return <p className="ts-none">No matches played.</p>;
  return <>
    <ul className="ts-matches">
      {(all ? matches : matches.slice(0, 20)).map(m => {
        // A pair's name already says who they are; a department's doesn't.
        const w = doubles ? "" : threw(m.winners), l = doubles ? "" : threw(m.losers);
        return (
          <li key={m.id}>
            <time dateTime={m.playedAt}>{format(new Date(m.playedAt), "d MMM")}</time>
            <div><p><b><Sides sides={m.winners} /></b> beat <span><Sides sides={m.losers} /></span></p>
              <small>{readableGameType(m.gameType)}{w || l ? ` · ${w || "?"} v ${l || "?"}` : ""}</small></div>
            {m.stake > 0 && <span className="stake"><b>{m.stake}</b>{m.stake === 1 ? "pt" : "pts"}</span>}
          </li>
        );
      })}
    </ul>
    {!all && matches.length > 20 && <button type="button" className="ts-more" onClick={() => setAll(true)}>Show all {matches.length} matches</button>}
  </>;
}

export function TeamSeason({ id }: { id: number }) {
  const { data: d, isLoading, isError, refetch } = useTeamSeason(id);
  if (isLoading) return <div className="flex justify-center items-center h-64" role="status" aria-label="Loading season"><div className="w-10 h-10 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#ffd24a" }} /></div>;
  if (isError || !d) return <p className="ts-none">Couldn't load this season. <button type="button" className="ts-more" onClick={() => void refetch()}>Try again</button></p>;
  const s = d.season, league = s.leagueType as League, meta = LEAGUES.find(l => l.key === league)!;
  const champ = championOf({ ...s, totalMatches: d.matches.length }, league), on = (x: string) => format(new Date(x), "d MMM yyyy");
  const [first, second] = d.teams;
  return (
    <div className="ts-page" style={{ ["--l" as string]: meta.colour }}>
      <Link href={`/seasons?league=${league}`} className="ts-back"><ArrowLeft size={14} /> All {meta.label} seasons</Link>
      <LeagueSwitch season={s} league={league} />
      <header className="ts-hero">
        <p>{meta.label}{s.isActive && <span>Live</span>}</p>
        <h1>{s.name}</h1>
        <ul><li><Calendar size={14} />{on(s.startDate)} to {s.endDate ? on(s.endDate) : "now"}</li><li><Hash size={14} />{d.matches.length} {d.matches.length === 1 ? "match" : "matches"}</li></ul>
        {champ ? <div className="ts-champ"><Trophy size={26} /><div><small>Champions</small><strong>{champ}</strong></div></div>
          : s.isActive && d.matches.length > 0 && second ? <div className="ts-champ"><Trophy size={26} /><div><small>{first.points === second.points ? "Level at the top" : "Leading"}</small><strong>{first.points === second.points ? `${first.name}, ${second.name}` : first.name}</strong></div></div>
            : <p className="ts-quiet">{s.isActive ? "No matches yet this month." : "Nobody played this month, so there was no champion."}</p>}
      </header>
      <section><h2>{s.isActive ? "Standings" : "Final table"}</h2><TeamTable d={d} /></section>
      <section><h2>Matches</h2><TeamMatches matches={d.matches} doubles={league === "doubles"} /></section>
    </div>
  );
}
