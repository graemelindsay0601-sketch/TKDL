import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Award, BarChart3, ChevronRight, Clapperboard, Film, Flame, History, Library, Mic2, Play, Radio, Sparkles, Swords, Trophy, Tv, UsersRound } from "lucide-react";
import { PowerRankingsPanel, type PowerRankings } from "./PowerRankingsPanel";
import "./channel-home.css";
import "./channel-home-v2.css";
import { ChannelHero } from "./ChannelHero";
import type { CurrentEdition } from "./types";
import "./live-side-premium.css";
import { MatchSpotlight } from "@/components/MatchSpotlight";

type LeagueType = "singles" | "doubles" | "shift_wars";
type ChannelMatch = { leagueType: LeagueType; id: number; seasonId: number | null; seasonName: string | null; winnerId: number; winnerName: string; loserId: number; loserName: string; stake: number; gameType: string; playedAt: string; wasUpsetWin: boolean };
type MatchNight = { date: string; matchCount: number; leagueTypes: LeagueType[]; pointsMoved: number; playerOfNight: null | { name: string; wins: number }; biggestWager: null | { matchId: number; leagueType: LeagueType; stake: number; winnerName: string; loserName: string }; upset: null | { matchId: number; winnerName: string; loserName: string }; matches: ChannelMatch[] };
type Rivalry = { id: string; rank: number; player1Id: number; player1Name: string; player2Id: number; player2Name: string; player1Wins: number; player2Wins: number; totalStake: number; lead: string; latestMatch: ChannelMatch; matches: ChannelMatch[] };
type Documentary = { id: number; name: string; leagueType: LeagueType; startDate: string; endDate: string | null; championId: number | null; championName: string | null; matchCount: number; standings: Array<{ playerId: number; playerName: string; position: number; wins: number; losses: number; points: number; elo: number; isChampion: boolean }>; highlights: Array<{ storyType: string; label: string; score: number; sentiment: string; facts: Record<string, unknown> }>; biggestWager: null | { stake: number; winnerName: string; loserName: string }; mostWins: null | { name: string; wins: number } };
type ChannelData = { matchNights: MatchNight[]; rivalries: Rivalry[]; documentaries: Documentary[]; powerRankings: PowerRankings };
type View = "home" | "nights" | "rivalries" | "seasons" | "rankings";

const LEAGUE_LABEL: Record<LeagueType, string> = { singles: "Singles", doubles: "Doubles", shift_wars: "Shift Wars" };
function dateLabel(value: string) { return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`)); }
function shortDate(value: string) { return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(value)); }

function MatchNightDetail({ night, onBack }: { night: MatchNight; onBack: () => void }) {
  return <div className="channel-detail"><button className="channel-back" onClick={onBack}><ArrowLeft /> Match Day archive</button><div className="channel-detail__hero channel-detail__hero--night"><span>Full-time programme</span><h1>{dateLabel(night.date)}</h1><p>{night.matchCount} results across {night.leagueTypes.map(type => LEAGUE_LABEL[type]).join(", ")}.</p></div><div className="night-summary"><article><Flame /><small>Player of the day</small><strong>{night.playerOfNight?.name ?? "No winner"}</strong><span>{night.playerOfNight?.wins ?? 0} wins</span></article><article><Trophy /><small>Biggest wager</small><strong>{night.biggestWager?.stake ?? 0}</strong><span>points at stake</span></article><article><Sparkles /><small>Points moved</small><strong>{night.pointsMoved}</strong><span>across all matches</span></article>{night.upset && <article><Swords /><small>Upset of the day</small><strong>{night.upset.winnerName}</strong><span>beat {night.upset.loserName}</span></article>}</div><section className="night-timeline"><h2><Clapperboard /> How the day unfolded</h2>{night.matches.map((match, index) => <article key={`${match.leagueType}-${match.id}`}><span>{String(index + 1).padStart(2, "0")}</span><div><small>{LEAGUE_LABEL[match.leagueType]} · {match.gameType} · {new Date(match.playedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</small><strong>{match.winnerName} <b>beat</b> {match.loserName}</strong></div><em>{match.stake} pts</em></article>)}</section><section className="channel-verdict"><Mic2 /><div><small>Chalky & Ton's full-time view</small><p>{night.playerOfNight ? `${night.playerOfNight.name} supplied the result count that shaped the day.` : "Every result added a different chapter."} {night.biggestWager ? `The pressure match carried ${night.biggestWager.stake} points between ${night.biggestWager.winnerName} and ${night.biggestWager.loserName}.` : ""}</p></div></section></div>;
}

function RivalryDetail({ rivalry, onBack }: { rivalry: Rivalry; onBack: () => void }) {
  return <div className="channel-detail"><button className="channel-back" onClick={onBack}><ArrowLeft /> Rivalry Files</button><div className="rivalry-hero"><div><small>Rivalry file #{rivalry.rank}</small><strong>{rivalry.player1Name}</strong><span>{rivalry.player1Wins}</span></div><div><Swords /><b>{rivalry.matches.length}</b><small>meetings</small></div><div><small>{rivalry.lead}</small><strong>{rivalry.player2Name}</strong><span>{rivalry.player2Wins}</span></div></div><div className="rivalry-stats"><span><b>{rivalry.totalStake}</b> total points wagered</span><span><b>{rivalry.matches.filter(match => match.wasUpsetWin).length}</b> upset results</span><span><b>{rivalry.latestMatch.winnerName}</b> won the latest meeting</span></div><section className="night-timeline"><h2><History /> Every chapter</h2>{[...rivalry.matches].reverse().map((match, index) => <article key={match.id}><span>{String(rivalry.matches.length - index).padStart(2, "0")}</span><div><small>{shortDate(match.playedAt)} · {match.seasonName ?? "TKDL Singles"}</small><strong>{match.winnerName} <b>beat</b> {match.loserName}</strong></div><em>{match.stake} pts</em></article>)}</section><a className="channel-primary-link" href={`/h2h?p1=${rivalry.player1Id}&p2=${rivalry.player2Id}`}>Open complete statistical comparison <ChevronRight /></a></div>;
}

function SeasonDetail({ season, onBack }: { season: Documentary; onBack: () => void }) {
  return <div className="channel-detail"><button className="channel-back" onClick={onBack}><ArrowLeft /> Season Documentaries</button><div className="channel-detail__hero channel-detail__hero--season"><span>{LEAGUE_LABEL[season.leagueType]} documentary</span><h1>{season.name}</h1><p>{season.startDate}{season.endDate ? ` — ${season.endDate}` : ""} · {season.matchCount} matches</p><div><Trophy /><small>Champion</small><strong>{season.championName ?? season.standings.find(row => row.isChampion)?.playerName ?? "Awaiting archive record"}</strong></div></div><div className="season-film__stats"><article><small>Most wins</small><strong>{season.mostWins?.name ?? "—"}</strong><span>{season.mostWins?.wins ?? 0} wins</span></article><article><small>Biggest wager</small><strong>{season.biggestWager?.stake ?? 0}</strong><span>{season.biggestWager ? `${season.biggestWager.winnerName} vs ${season.biggestWager.loserName}` : "No recorded wager"}</span></article><article><small>Stories archived</small><strong>{season.highlights.length}</strong><span>broadcast moments</span></article></div>{season.standings.length > 0 && <section className="season-table"><h2><Trophy /> Final standings</h2>{season.standings.map(row => <div className={row.isChampion ? "is-champion" : ""} key={row.playerId}><b>{row.position}</b><strong>{row.playerName}</strong><span>{row.wins}W {row.losses}L</span><em>{row.points} pts</em></div>)}</section>}<section className="season-highlights"><h2><Film /> The season story</h2>{season.highlights.length ? <div>{season.highlights.map((highlight, index) => <article key={`${highlight.storyType}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><div><small>{highlight.sentiment} moment</small><strong>{highlight.label}</strong></div><em>{highlight.score}</em></article>)}</div> : <p>This season predates the stored TKDL LIVE story archive; its champion, table and match record remain preserved above.</p>}</section></div>;
}

export function ChannelHome({ onWatchLive, onOpenExtras, onOpenReplays, onOpenAwards }: { onWatchLive: () => void; onOpenExtras: () => void; onOpenReplays: () => void; onOpenAwards: () => void }) {
  const [data, setData] = useState<ChannelData | null>(null); const [error, setError] = useState(false); const [view, setView] = useState<View>("home"); const [nightDate, setNightDate] = useState<string | null>(null); const [rivalryId, setRivalryId] = useState<string | null>(null); const [seasonId, setSeasonId] = useState<number | null>(null);
  const [edition, setEdition] = useState<CurrentEdition | null | undefined>(undefined);
  useEffect(() => { let cancelled = false; fetch("/api/broadcast/current", { credentials: "include" }).then(r => r.ok ? r.json() : Promise.reject()).then(v => { if (!cancelled) setEdition(v.edition ?? null); }).catch(() => { if (!cancelled) setEdition(null); }); return () => { cancelled = true; }; }, []);
  useEffect(() => { let cancelled = false; fetch("/api/broadcast/channel", { credentials: "include" }).then(response => response.ok ? response.json() : Promise.reject()).then(value => { if (!cancelled) setData(value); }).catch(() => { if (!cancelled) setError(true); }); return () => { cancelled = true; }; }, []);
  const selectedNight = useMemo(() => data?.matchNights.find(item => item.date === nightDate) ?? null, [data, nightDate]); const selectedRivalry = useMemo(() => data?.rivalries.find(item => item.id === rivalryId) ?? null, [data, rivalryId]); const selectedSeason = useMemo(() => data?.documentaries.find(item => item.id === seasonId) ?? null, [data, seasonId]);
  if (selectedNight) return <div className="channel-home"><ChannelHeader onWatchLive={onWatchLive} /><main className="channel-home__content"><MatchNightDetail night={selectedNight} onBack={() => setNightDate(null)} /></main></div>;
  if (selectedRivalry) return <div className="channel-home"><ChannelHeader onWatchLive={onWatchLive} /><main className="channel-home__content"><RivalryDetail rivalry={selectedRivalry} onBack={() => setRivalryId(null)} /></main></div>;
  if (selectedSeason) return <div className="channel-home"><ChannelHeader onWatchLive={onWatchLive} /><main className="channel-home__content"><SeasonDetail season={selectedSeason} onBack={() => setSeasonId(null)} /></main></div>;
  const loading = !data && !error;
  if (view === "rankings") return <div className="channel-home"><ChannelHeader onWatchLive={onWatchLive} /><main className="channel-home__content"><PowerRankingsPanel rankings={data?.powerRankings ?? null} loading={loading} onBack={() => setView("home")} /></main></div>;
  return <div className="channel-home"><ChannelHeader onWatchLive={onWatchLive} />{view === "home" && <ChannelHero edition={edition} onWatch={onWatchLive} />}<main className={`channel-home__content${view === "home" ? " ch2-content" : ""}`}>{view !== "home" && <button className="channel-back" onClick={() => setView("home")}><ArrowLeft /> Channel Home</button>}{view === "home" ? <HomeRows data={data} loading={loading} error={error} onNights={() => setView("nights")} onRivalries={() => setView("rivalries")} onSeasons={() => setView("seasons")} onRankings={() => setView("rankings")} onNight={setNightDate} onRivalry={setRivalryId} onSeason={setSeasonId} onOpenExtras={onOpenExtras} onOpenReplays={onOpenReplays} onOpenAwards={onOpenAwards} /> : view === "nights" ? <ArchiveList title="Match Day Review" eyebrow="Every result becomes a story" icon={<Clapperboard />} empty={loading ? "Loading match days…" : "No match days recorded yet."}>{data?.matchNights.map(night => <button className="archive-row archive-row--night" key={night.date} onClick={() => setNightDate(night.date)}><span>{night.date.slice(8, 10)}</span><div><small>{dateLabel(night.date)}</small><strong>{night.matchCount} result{night.matchCount === 1 ? "" : "s"} · {night.pointsMoved} points moved</strong><p>{night.playerOfNight ? `${night.playerOfNight.name} led the day with ${night.playerOfNight.wins} wins.` : "Open the complete running order."}</p></div><ChevronRight /></button>)}</ArchiveList> : view === "rivalries" ? <ArchiveList title="Rivalry Files" eyebrow="History between the same two names" icon={<Swords />} empty={loading ? "Loading rivalries…" : "No repeated rivalries recorded yet."}>{data?.rivalries.map(rivalry => <button className="archive-row archive-row--rivalry" key={rivalry.id} onClick={() => setRivalryId(rivalry.id)}><span>#{rivalry.rank}</span><div><small>{rivalry.matches.length} meetings · {rivalry.lead}</small><strong>{rivalry.player1Name} {rivalry.player1Wins}–{rivalry.player2Wins} {rivalry.player2Name}</strong><p>Latest: {rivalry.latestMatch.winnerName} beat {rivalry.latestMatch.loserName}.</p></div><ChevronRight /></button>)}</ArchiveList> : <ArchiveList title="Season Documentaries" eyebrow="Every campaign has a permanent ending" icon={<Film />} empty={loading ? "Loading seasons…" : "No completed seasons archived yet."}>{data?.documentaries.map(season => <button className="archive-row archive-row--season" key={season.id} onClick={() => setSeasonId(season.id)}><span><Trophy /></span><div><small>{LEAGUE_LABEL[season.leagueType]} · {season.matchCount} matches</small><strong>{season.name}</strong><p>Champion: {season.championName ?? season.standings.find(row => row.isChampion)?.playerName ?? "Archive pending"}</p></div><ChevronRight /></button>)}</ArchiveList>}</main></div>;
}

function ChannelHeader({ onWatchLive }: { onWatchLive: () => void }) { return <header className="channel-home__header"><div><span>TKDL</span> LIVE</div><nav><button onClick={onWatchLive}><Tv /> Watch live</button><a href="/">Back to Hub</a></nav></header>; }
function ArchiveList({ title, eyebrow, icon, empty, children }: { title: string; eyebrow: string; icon: React.ReactNode; empty: string; children: React.ReactNode }) { return <section className="channel-archive"><div className="channel-archive__title"><span>{icon} {eyebrow}</span><h1>{title}</h1></div><div className="channel-archive__list">{children || <div className="channel-loading">{empty}</div>}</div></section>; }

// ── Home rows: streaming-style shelves under the hero ─────────────────────────────────────────────
function Row({ title, sub, onAll, children }: { title: string; sub?: string; onAll?: () => void; children: React.ReactNode }) {
  return (
    <section className="ch2-row">
      <div className="ch2-row__head">
        <div><h2>{title}</h2>{sub && <small>{sub}</small>}</div>
        {onAll && <button onClick={onAll}>See all <ChevronRight size={14} /></button>}
      </div>
      <div className="ch2-row__track">{children}</div>
    </section>
  );
}

const LEAGUE_DOT: Record<LeagueType, string> = { singles: "#ff2d6f", doubles: "#3b82f6", shift_wars: "#f59e0b" };
function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const h = Math.round(mins / 60); if (h < 24) return `${h}h ago`;
  return shortDate(iso);
}

function HomeRows(p: { data: ChannelData | null; loading: boolean; error: boolean; onNights: () => void; onRivalries: () => void; onSeasons: () => void; onRankings: () => void; onNight: (d: string) => void; onRivalry: (id: string) => void; onSeason: (id: number) => void; onOpenExtras: () => void; onOpenReplays: () => void; onOpenAwards: () => void }) {
  const results = (p.data?.matchNights ?? []).flatMap(n => n.matches).sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 14);
  const days = (p.data?.matchNights ?? []).slice(0, 10);
  return (
    <>
      <MatchSpotlight channel />
      {p.loading && <div className="channel-loading">Preparing the channel…</div>}
      {p.error && <div className="channel-loading">The archive is temporarily unavailable. Watching still works.</div>}

      {results.length > 0 && (
        <Row title="Latest results" sub="Straight from the oche" onAll={p.onNights}>
          {results.map(m => (
            <article key={`${m.leagueType}-${m.id}`} className="ch2-result">
              <small><i style={{ background: LEAGUE_DOT[m.leagueType] }} />{LEAGUE_LABEL[m.leagueType]} · {ago(m.playedAt)}</small>
              <strong>{m.winnerName}</strong>
              <span>beat {m.loserName}</span>
              <em>{m.wasUpsetWin ? "Upset" : m.stake ? `${m.stake} pt${m.stake === 1 ? "" : "s"}` : m.gameType}</em>
            </article>
          ))}
        </Row>
      )}

      {(p.data?.rivalries.length ?? 0) > 0 && (
        <Row title="Rivalry Files" sub="The same two names, again" onAll={p.onRivalries}>
          {p.data!.rivalries.slice(0, 10).map(r => (
            <button key={r.id} className="ch2-rival" onClick={() => p.onRivalry(r.id)}>
              <small>File #{r.rank} · {r.matches.length} meetings</small>
              <div className="ch2-rival__vs">
                <span><b>{r.player1Name}</b><em>{r.player1Wins}</em></span>
                <Swords size={16} />
                <span><em>{r.player2Wins}</em><b>{r.player2Name}</b></span>
              </div>
              <p>{r.lead}</p>
            </button>
          ))}
        </Row>
      )}

      {days.length > 0 && (
        <Row title="Match Day Review" sub="Every day's results as a story" onAll={p.onNights}>
          {days.map(n => (
            <button key={n.date} className="ch2-day" onClick={() => p.onNight(n.date)}>
              <span className="ch2-day__date"><b>{n.date.slice(8, 10)}</b>{new Intl.DateTimeFormat("en-GB", { month: "short" }).format(new Date(`${n.date}T12:00:00`))}</span>
              <div><strong>{n.matchCount} result{n.matchCount === 1 ? "" : "s"}</strong><small>{n.playerOfNight ? `${n.playerOfNight.name} led the day` : `${n.pointsMoved} points moved`}</small></div>
            </button>
          ))}
        </Row>
      )}

      {(p.data?.documentaries.length ?? 0) > 0 && (
        <Row title="Season Documentaries" sub="Every campaign, preserved" onAll={p.onSeasons}>
          {p.data!.documentaries.slice(0, 10).map(d => (
            <button key={d.id} className={`ch2-doc ch2-doc--${d.leagueType}`} onClick={() => p.onSeason(d.id)}>
              <Trophy size={18} />
              <small>{LEAGUE_LABEL[d.leagueType]} · {d.matchCount} match{d.matchCount === 1 ? "" : "es"}</small>
              <strong>{d.name}</strong>
              <span>{d.championName ?? d.standings.find(row => row.isChampion)?.playerName ?? "Champion pending"}</span>
            </button>
          ))}
        </Row>
      )}

      <Row title="More on the channel">
        <button className="ch2-tile" onClick={p.onRankings}><BarChart3 /><b>Power Rankings</b><small>Form beyond the table</small></button>
        <button className="ch2-tile" onClick={p.onOpenExtras}><UsersRound /><b>Inside the League</b><small>Player Focus and voices</small></button>
        <button className="ch2-tile" onClick={p.onOpenReplays}><Library /><b>Replay Library</b><small>Previous shows on demand</small></button>
        <button className="ch2-tile" onClick={p.onOpenAwards}><Award /><b>League Awards</b><small>The end-of-season show</small></button>
      </Row>
    </>
  );
}
