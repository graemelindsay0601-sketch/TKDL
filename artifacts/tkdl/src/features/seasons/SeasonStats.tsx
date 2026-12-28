import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Gauge, Swords, Trophy, Users } from "lucide-react";
import { Chapter, DartboardBackdrop, Glow, PmCard } from "@/components/premium/Premium";
import "@/pages/tournaments/tournaments.css";
import "./season-stats.css";

/**
 * Season stats tab (Graeme, 28 Dec 2026): the month's stats for each game it was played in, with the same premium look
 * as the tournament stats. Behind the "season_stats" switch: the API answers 404 until it's on for this person, and the
 * tab only shows once it answers.
 */

type Award = { key: string; label: string; who: number; value: string };
type SinglesLine = { playerId: number; played: number; won: number; lost: number; scored: number; average: number; s180: number; s140: number; s100: number;
  checkoutHits: number; checkoutAttempts: number; highestCheckout: number; bestLeg: number | null; bestLegAverage: number; bestRun: number };
type TeamLine = { teamId: number; played: number; won: number; lost: number; winPct: number; bestRun: number };
type TeamStats = { matches: number; teams: TeamLine[]; awards: Award[]; games: { gameType: string; played: number }[] };
type ShowdownLine = { playerId: number; team: "a" | "b"; played: number; won: number; lost: number; bestRun: number };
export type SeasonStatsData = {
  season: { id: number; name: string; leagueType: string; isActive: boolean };
  singles: { matches: number; matchesScored: number; players: SinglesLine[]; awards: Award[]; games: { gameType: string; played: number; topId: number | null; topWins: number }[] } | null;
  doubles: { teams: TeamStats; players: TeamStats } | null;
  shiftWars: { teams: TeamStats; players: TeamStats } | null;
  showdowns: { month: string; monthName: string; status: string; winner: string | null; captains: { a: number; b: number }; games: number; score: { a: number; b: number };
    players: ShowdownLine[]; awards: Award[]; byGame: { gameType: string; a: number; b: number }[] }[];
  names: { players: Record<number, string>; doublesTeams: Record<number, string>; shiftWarsTeams: Record<number, string> };
  failed?: string[];
};

/**
 * Loads the stats. "off" when the switch is off for this person (404: the button stays hidden); "error" when they
 * couldn't be worked out, so the button still shows and says so rather than nothing appearing.
 */
export type SeasonStatsState = { status: "loading" | "off" } | { status: "ready"; data: SeasonStatsData } | { status: "error"; detail: string };
export function useSeasonStats(seasonId: number): SeasonStatsState {
  const [st, setSt] = useState<SeasonStatsState>({ status: "loading" });
  useEffect(() => {
    let live = true; setSt({ status: "loading" });
    if (seasonId) fetch(`/api/seasons/${seasonId}/stats`, { credentials: "include" })
      .then(async r => {
        const body = await r.json().catch(() => null);
        if (!live) return;
        if (r.status === 404) setSt({ status: "off" });
        else if (!r.ok || !body) setSt({ status: "error", detail: [body?.error, body?.detail].filter(Boolean).join(": ") || `Error ${r.status}` });
        else setSt({ status: "ready", data: body as SeasonStatsData });
      })
      .catch(e => { if (live) setSt({ status: "error", detail: String(e?.message ?? e) }); });
    return () => { live = false; };
  }, [seasonId]);
  return st;
}

export function SeasonStatsError({ detail }: { detail: string }) {
  return <PmCard accent="#ff5a6e" className="ss-empty"><p><b>The season stats didn't load.</b> {detail}. Try again in a minute; if it keeps happening, send Claude a screenshot of this.</p></PmCard>;
}

type Game = "singles" | "doubles" | "shiftWars" | "showdown";
const GAME_LABEL: Record<Game, string> = { singles: "Singles", doubles: "Doubles", shiftWars: "Shift Wars", showdown: "Showdown" };
const GAME_ACCENT: Record<Game, string> = { singles: "#ffd24a", doubles: "#38bdf8", shiftWars: "#fb923c", showdown: "#c084fc" };
const COLOUR: Record<string, string> = { s180: "#ff5a6e", checkout: "#4ade80", coPct: "#4ade80", bestLeg: "#38bdf8", bestLegAvg: "#c084fc", run: "#fb923c",
  s140: "#f472b6", average: "#ffd24a", wins: "#ffd24a", winPct: "#4ade80", played: "#38bdf8", unbeaten: "#4ade80", mvp: "#ffd24a" };
const split = (v: string) => { const m = /^(.*?)\s+([a-z].*)$/i.exec(v); return m ? [m[1], m[2]] : [v, ""]; };
const gameName = (g: string) => g === "501" || g === "301" ? g : g.replace(/^(team_|doubles_|shift_wars_)/, "").replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());

export function SeasonStats({ d }: { d: SeasonStatsData }) {
  const has: Record<Game, boolean> = {
    singles: !!d.singles?.matches, doubles: !!d.doubles?.teams.matches, shiftWars: !!d.shiftWars?.teams.matches, showdown: d.showdowns.some(s => s.games > 0),
  };
  const games = (Object.keys(has) as Game[]).filter(g => has[g]);
  const [game, setGame] = useState<Game>(games[0] ?? "singles");
  const pick = games.includes(game) ? game : games[0];
  if (!pick) return <PmCard className="ss-empty"><p>No games played this season yet, so there are no stats to show.</p></PmCard>;
  return (
    <section className="tn-ts ss">
      <Chapter title={`${d.season.name} stats`} accent={GAME_ACCENT[pick]} aside={d.season.isActive ? <span className="pm-chip tn-ts-live"><i />So far</span> : undefined} />
      {games.length > 1 && (
        <div className="ss-games" role="tablist">
          {games.map(g => <button key={g} type="button" role="tab" aria-selected={g === pick} className={g === pick ? "on" : ""} style={{ ["--c" as string]: GAME_ACCENT[g] }} onClick={() => setGame(g)}>{GAME_LABEL[g]}</button>)}
        </div>
      )}
      {pick === "singles" && d.singles && <Singles s={d.singles} n={d.names.players} live={d.season.isActive} />}
      {pick === "doubles" && d.doubles && <Teams s={d.doubles} teamName={id => d.names.doublesTeams[id] ?? "Team"} playerName={id => d.names.players[id] ?? "?"} accent={GAME_ACCENT.doubles} label="Doubles" />}
      {pick === "shiftWars" && d.shiftWars && <Teams s={d.shiftWars} teamName={id => d.names.shiftWarsTeams[id] ?? "Team"} playerName={id => d.names.players[id] ?? "?"} accent={GAME_ACCENT.shiftWars} label="Shift Wars" />}
      {d.failed?.length ? <p className="tn-ts-key">Couldn't work out {d.failed.join(", ")} this time.</p> : null}
      {pick === "showdown" && d.showdowns.filter(s => s.games > 0).map(s => <Showdown key={s.month} s={s} n={d.names.players} many={d.showdowns.length > 1} />)}
    </section>
  );
}

function Hero({ label, value, who, sub, accent, icon }: { label: string; value: string; who: ReactNode; sub?: ReactNode; accent: string; icon?: ReactNode }) {
  const [v, unit] = split(value);
  return (
    <PmCard accent={accent} className="tn-ts-hero">
      <Glow x="92%" y="0%" color={accent} size={360} opacity={0.3} />
      <Glow x="0%" y="110%" color="#a855f7" size={320} opacity={0.2} />
      <DartboardBackdrop size={340} opacity={0.08} style={{ right: -120, top: -90, transform: "rotate(10deg)" }} />
      <div className="tn-ts-hero-in">
        <span className="pm-lab" style={{ color: accent }}>{icon ?? <Gauge size={12} />}{label}</span>
        <b className="pm-num pm-metal">{v}{unit && <small className="ss-hero-unit">{unit}</small>}</b>
        <span className="pm-chrome tn-ts-hero-name">{who}</span>
        {sub && <span className="tn-ts-hero-sub">{sub}</span>}
      </div>
    </PmCard>
  );
}

function Tiles({ awards, name }: { awards: Award[]; name: (id: number) => string }) {
  if (!awards.length) return null;
  // One row to swipe through, so the awards don't push the tables a long way down.
  return (
    <div className="ss-awards" aria-label="Awards">
      {awards.map(a => { const [v, unit] = split(a.value); const c = COLOUR[a.key] ?? "#ffd24a"; return (
        <PmCard key={a.key} accent={c} className="ss-award" style={{ ["--c" as string]: c }}>
          <small><i />{a.label}</small>
          <b className="pm-num">{v}{unit && <em>{unit}</em>}</b>
          <span>{name(a.who)}</span>
        </PmCard>
      ); })}
    </div>
  );
}

type Col<R> = { key: string; label: string; get: (r: R) => number | null; show?: (v: number) => string; low?: boolean; wide?: boolean; noLead?: boolean };

/** A ranked table in a premium card; the best in each column is boxed in gold. */
function Board<R>({ title, rows, id, name, sub, cols, accent, note, wrap }: { wrap?: boolean; title: string; rows: R[]; id: (r: R) => number; name: (r: R) => ReactNode; sub?: (r: R) => ReactNode;
  cols: Col<R>[]; accent: string; note?: ReactNode }) {
  // Gold only means something when one or two share the best: a value half the table has is left plain.
  const lead = useMemo(() => new Map(cols.map(c => {
    const v = rows.map(c.get).filter((x): x is number => x != null && x > 0);
    if (c.noLead || !v.length || rows.length < 2) return [c.key, null];
    const best = c.low ? Math.min(...v) : Math.max(...v);
    return [c.key, v.filter(x => x === best).length <= 2 ? best : null];
  })), [rows, cols]);
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const TOP = 5, shown = all ? rows : rows.slice(0, TOP);
  const narrow = cols.filter(c => !c.wide).length, nCols = cols.length;
  return (
    <>
      <div className="tn-ts-sub"><span className="pm-lab">{title}</span><span className="pm-hair" /></div>
      <PmCard accent={accent} className="tn-ts-board">
        <div className={`ss-table${wrap ? " wrap" : ""}`} role="table" aria-label={title} style={{ ["--n" as string]: narrow, ["--all" as string]: nCols }}>
          <div className="hd" role="row"><span>{title === "Players" || title === "The field" ? "Player" : "Team"}</span>{cols.map(c => <span key={c.key} className={c.wide ? "wide" : undefined}>{c.label}</span>)}</div>
          {shown.map((r, i) => (
            <div key={id(r)} className={`r rank${Math.min(i + 1, 4)}`} role="row">
              <span className="n"><i>{i + 1}</i><span>{name(r)}{sub && <small>{sub(r)}</small>}</span></span>
              {cols.map((c, k) => { const v = c.get(r); const isLead = v != null && v === lead.get(c.key); return (
                <span key={c.key} className={[c.wide ? "wide" : "", isLead ? "lead" : "", k === 0 ? "first" : ""].join(" ").trim() || undefined}>{v == null ? "–" : c.show ? c.show(v) : String(v)}</span>
              ); })}
            </div>
          ))}
        </div>
        {rows.length > TOP && <button type="button" className="ss-more" onClick={() => setAll(v => !v)}>{all ? "Show top 5" : `Show all ${rows.length}`}</button>}
      </PmCard>
      {note && <p className="tn-ts-key">{note}</p>}
    </>
  );
}

function Singles({ s, n, live }: { s: NonNullable<SeasonStatsData["singles"]>; n: Record<number, string>; live: boolean }) {
  const name = (id: number) => n[id] ?? "?";
  const hero = s.awards.find(a => a.key === "average") ?? s.awards.find(a => a.key === "wins");
  const rest = s.awards.filter(a => a !== hero);
  const cols: Col<SinglesLine>[] = [
    { key: "w", label: "Won", get: p => p.won },
    { key: "avg", label: "Avg", get: p => p.average || null, show: v => v.toFixed(1) },
    { key: "180", label: "180s", get: p => p.s180 || null },
    { key: "140", label: "140+", get: p => p.s140 || null, wide: true },
    { key: "100", label: "100+", get: p => p.s100 || null, wide: true },
    { key: "co", label: "Checkout %", get: p => (p.checkoutAttempts >= 3 ? Math.round((p.checkoutHits / p.checkoutAttempts) * 100) : null), show: v => `${v}%`, wide: true },
    { key: "hi", label: "High finish", get: p => p.highestCheckout || null },
    { key: "leg", label: "Best leg darts", get: p => p.bestLeg, low: true },
    { key: "run", label: "Best run", get: p => p.bestRun || null, wide: true },
  ];
  return (
    <>
      {hero && <Hero label={hero.label + (live ? " so far" : "")} value={hero.value} who={name(hero.who)} accent="#ffd24a"
        sub={<>{s.matches} match{s.matches === 1 ? "" : "es"} played{s.matchesScored ? ` · averages from the ${s.matchesScored} on the scorer` : ""}</>} />}
      <Tiles awards={rest} name={name} />
      <Board title="The field" rows={s.players} id={p => p.playerId} name={p => name(p.playerId)} sub={p => `${p.won}–${p.lost}`} cols={cols} accent="#a855f7"
        note={<><b className="tn-ts-goldkey">Gold</b> best this season{live ? " so far" : ""}. Averages, finishes and best legs come from matches played on the scorer.</>} />
      {s.games.length > 1 && (
        <>
          <div className="tn-ts-sub"><span className="pm-lab">By game</span><span className="pm-hair" /></div>
          <div className="ss-bygame">
            {s.games.map(g => (
              <PmCard key={g.gameType} accent="#ffd24a" className="ss-g">
                <small>{gameName(g.gameType)}</small><b className="pm-num pm-chrome">{g.played}</b><em>games</em>
                {g.topId != null && <span><Trophy size={11} /> {name(g.topId)} · {g.topWins} win{g.topWins === 1 ? "" : "s"}</span>}
              </PmCard>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Teams({ s, teamName, playerName, accent, label }: { s: { teams: TeamStats; players: TeamStats }; teamName: (id: number) => string; playerName: (id: number) => string; accent: string; label: string }) {
  const t = s.teams, hero = t.awards.find(a => a.key === "wins"), rest = t.awards.filter(a => a !== hero);
  const cols: Col<TeamLine>[] = [
    { key: "p", label: "Played", get: r => r.played, noLead: true },
    { key: "w", label: "Won", get: r => r.won },
    { key: "l", label: "Lost", get: r => r.lost, low: true, wide: true },
    { key: "pct", label: "Win %", get: r => (r.played ? r.winPct : null), show: v => `${v}%` },
    { key: "run", label: "Best run", get: r => r.bestRun || null },
  ];
  return (
    <>
      {hero && <Hero label={`${label} · ${hero.label}`} value={hero.value} who={teamName(hero.who)} accent={accent} icon={<Users size={12} />}
        sub={<>{t.matches} match{t.matches === 1 ? "" : "es"} played</>} />}
      <Tiles awards={rest} name={teamName} />
      <Board wrap title="Teams" rows={t.teams} id={r => r.teamId} name={r => teamName(r.teamId)} cols={cols} accent={accent} />
      <Board title="Players" rows={s.players.teams} id={r => r.teamId} name={r => playerName(r.teamId)} cols={cols} accent="#a855f7"
        note={<><b className="tn-ts-goldkey">Gold</b> best this season. {label} keeps the result of each match, not the darts, so these are wins and losses. Players' own records count the games they threw in.</>} />
    </>
  );
}

function Showdown({ s, n, many }: { s: SeasonStatsData["showdowns"][number]; n: Record<number, string>; many: boolean }) {
  const name = (id: number) => n[id] ?? "?";
  const team = (t: "a" | "b") => `Team ${name(s.captains[t]).split(" ")[0]}`;
  const lead = s.score.a === s.score.b ? null : s.score.a > s.score.b ? "a" : "b";
  const cols: Col<ShowdownLine>[] = [
    { key: "p", label: "Played", get: r => r.played, noLead: true },
    { key: "w", label: "Points", get: r => r.won },
    { key: "l", label: "Lost", get: r => r.lost, low: true, wide: true },
    { key: "pct", label: "Win %", get: r => (r.played ? Math.round((r.won / r.played) * 100) : null), show: v => `${v}%` },
    { key: "run", label: "Best run", get: r => r.bestRun || null },
  ];
  const done = s.status === "finished";
  return (
    <div className="ss-sd">
      <PmCard accent="#c084fc" className="tn-ts-hero ss-sd-hero">
        <Glow x="0%" y="0%" color="#38bdf8" size={300} opacity={0.22} />
        <Glow x="100%" y="100%" color="#fb923c" size={300} opacity={0.22} />
        <div className="tn-ts-hero-in">
          <span className="pm-lab" style={{ color: "#c084fc" }}><Swords size={12} />{many ? `${s.monthName} ` : ""}Showdown{done ? "" : " so far"}</span>
          <div className="ss-sd-score">
            <div className={lead === "a" ? "win" : ""}><span><i className="ss-dot a" />{team("a")}</span><b className={`pm-num ${lead === "a" ? "pm-metal" : "pm-chrome"}`}>{s.score.a}</b></div>
            <em>v</em>
            <div className={lead === "b" ? "win" : ""}><span><i className="ss-dot b" />{team("b")}</span><b className={`pm-num ${lead === "b" ? "pm-metal" : "pm-chrome"}`}>{s.score.b}</b></div>
          </div>
          <span className="tn-ts-hero-sub">{done ? (s.winner === "tie" ? "Finished level" : s.winner ? `${team(s.winner as "a" | "b")} won` : "Finished") : "Every win v the other team is a point"} · {s.games} game{s.games === 1 ? "" : "s"}</span>
        </div>
      </PmCard>
      <Tiles awards={s.awards} name={name} />
      <Board title="Players" rows={s.players} id={r => r.playerId} name={r => <><span className={`ss-dot ${r.team}`} aria-hidden />{name(r.playerId)}</>} sub={r => team(r.team)} cols={cols} accent="#c084fc"
        note={<><b className="tn-ts-goldkey">Gold</b> best in the Showdown. Points are wins against the other team: Showdown games and league games between the teams.</>} />
      {s.byGame.length > 1 && (
        <>
          <div className="tn-ts-sub"><span className="pm-lab">By game</span><span className="pm-hair" /></div>
          <div className="ss-bygame">
            {s.byGame.map(g => (
              <PmCard key={g.gameType} accent="#c084fc" className="ss-g">
                <small>{gameName(g.gameType)}</small><b className="pm-num pm-chrome">{g.a}<i>–</i>{g.b}</b>
                <span>{g.a === g.b ? "Level" : `${team(g.a > g.b ? "a" : "b")} ahead`}</span>
              </PmCard>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
