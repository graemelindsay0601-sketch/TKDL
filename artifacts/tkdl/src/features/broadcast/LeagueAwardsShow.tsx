// TKDL LIVE: the Season Awards ceremony. The intro shows each league's champion; then every singles
// award is presented in two beats, the nominees and then the envelope ("and the winner is..."), with
// a winners' wall at the end. Awards come from the server (settled when a season closes); the season
// still in progress shows the live "awards race".
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  Award, ChevronLeft, ChevronRight, Crown, Flame, Pause, Play, Shield, Star, Swords, Target, TrendingUp, Trophy, Users, X, Zap,
} from "lucide-react";
import "./league-awards-show.css";
import "./live-side-premium.css";
import { ShareCardButton } from "@/components/ShareCardButton";

type LeagueType = "singles" | "doubles" | "shift_wars";
type Season = { id: number; name: string; isActive: boolean; championName: string | null; leagueType: LeagueType; endDate: string | null };
type Nominee = { playerId: number; name: string; value: number; stat: string };
type ServerAward = { key: string; title: string; blurb: string; icon: string; winners: Nominee[]; nominees: Nominee[] };
type AwardsResponse = { season: { id: number; name: string; isActive: boolean }; provisional: boolean; awards: ServerAward[] };
type AwardSeason = { id: number; name: string; isActive: boolean; settled: boolean };

const LEAGUES: Array<{ key: LeagueType; label: string; accent: string }> = [
  { key: "singles", label: "Singles", accent: "#ff005c" },
  { key: "doubles", label: "Doubles", accent: "#0066ff" },
  { key: "shift_wars", label: "Shift Wars", accent: "#ffd24a" },
];
const ACCENT: Record<string, string> = {
  champion: "#ffd24a", player: "#ff4fd8", wins: "#ff2d55", streak: "#ff8c00", climber: "#19c3c8", giant: "#a855f7",
  big_match: "#ffb36b", maximums: "#ff005c", tons: "#7fb4ff", checkout: "#33e08a", ever_present: "#9fb4d6", rivalry: "#ff6a00",
};
const SLIDE_MS = 9000, REVEAL_MS = 3200;

function AwardIcon({ kind }: { kind: string }) {
  if (kind === "crown") return <Crown />;
  if (kind === "trophy") return <Trophy />;
  if (kind === "target") return <Target />;
  if (kind === "flame") return <Flame />;
  if (kind === "zap") return <Zap />;
  if (kind === "swords") return <Swords />;
  if (kind === "trending") return <TrendingUp />;
  if (kind === "star") return <Star />;
  if (kind === "shield") return <Shield />;
  return <Award />;
}
const winnerNames = (a: ServerAward) => a.winners.map(w => w.name).join(a.key === "rivalry" ? " v " : " & ");

export function LeagueAwardsShow({ onClose }: { onClose: () => void }) {
  const [champions, setChampions] = useState<Season[]>([]);
  const [list, setList] = useState<AwardSeason[]>([]);
  const [seasonId, setSeasonId] = useState<number | null>(null);
  const [data, setData] = useState<AwardsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [slide, setSlide] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [playing, setPlaying] = useState(true);

  // Champions for the intro, and the seasons that have awards.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [lists, seasons] = await Promise.all([
          Promise.all(LEAGUES.map(({ key }) => fetch(`/api/seasons?leagueType=${key}`).then(r => (r.ok ? r.json() as Promise<Season[]> : [])))),
          fetch("/api/season-awards/seasons").then(r => (r.ok ? r.json() as Promise<AwardSeason[]> : [])),
        ]);
        if (cancelled) return;
        setChampions(lists.map(l => l.find(s => !s.isActive) ?? l[0]).filter(Boolean) as Season[]);
        setList(seasons);
        const firstSettled = seasons.find(s => s.settled) ?? seasons[0];
        setSeasonId(firstSettled?.id ?? null);
        if (!firstSettled) setLoading(false);
      } catch { if (!cancelled) { setError(true); setLoading(false); } }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (seasonId == null) return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/seasons/${seasonId}/awards`).then(r => (r.ok ? r.json() : null)).then((d: AwardsResponse | null) => {
      if (cancelled) return;
      setData(d); setSlide(0); setRevealed(false); setLoading(false);
    }).catch(() => { if (!cancelled) { setError(true); setLoading(false); } });
    return () => { cancelled = true; };
  }, [seasonId]);

  const awards = data?.awards ?? [];
  const slides = 1 + awards.length + (awards.length ? 1 : 0);
  const current = slide > 0 && slide <= awards.length ? awards[slide - 1] : null;
  const onWall = awards.length > 0 && slide === slides - 1;

  // Autoplay: nominees, then the envelope, then the next award.
  useEffect(() => {
    if (!playing || slides <= 1) return;
    if (current && !revealed) { const t = window.setTimeout(() => setRevealed(true), REVEAL_MS); return () => window.clearTimeout(t); }
    const t = window.setTimeout(() => { setSlide(s => (s + 1) % slides); setRevealed(false); }, current ? SLIDE_MS - REVEAL_MS : SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [playing, slides, slide, revealed, current]);

  const go = (to: number) => { setSlide((to + slides) % slides); setRevealed(false); setPlaying(false); };
  const next = () => { if (current && !revealed) { setRevealed(true); setPlaying(false); return; } go(slide + 1); };

  const seasonName = data?.season.name ?? "League season";
  const shareSpec = useMemo(() => current ? {
    eyebrow: current.title, title: winnerNames(current), subtitle: current.winners[0]?.stat ?? "", badge: "Season Award",
    accent: ACCENT[current.key] ?? "#ffd24a",
    stats: [{ label: "Award", value: current.title }, { label: "Winning mark", value: current.winners[0]?.stat ?? "" }, { label: "Season", value: seasonName }],
    footer: "TKDL Season Awards",
  } : {
    eyebrow: "End of Season Special", title: "Season Awards", subtitle: `${seasonName} · ${awards.length} awards`, badge: "TKDL Live",
    accent: "#ffd24a", secondaryAccent: "#ff005c",
    stats: LEAGUES.map(league => ({ label: league.label, value: champions.find(s => s.leagueType === league.key)?.championName ?? "To be crowned" })),
  }, [current, seasonName, awards.length, champions]);

  return (
    <div className="league-awards" role="dialog" aria-label="TKDL Season Awards">
      <div className="league-awards__spotlight league-awards__spotlight--left" />
      <div className="league-awards__spotlight league-awards__spotlight--right" />
      <div className="league-awards__grid" />

      <header className="league-awards__header">
        <div className="league-awards__brand"><span>TKDL</span> LIVE</div>
        <div className="league-awards__programme"><Award size={15} /> Season Awards</div>
        <button className="league-awards__close" onClick={onClose} aria-label="Return to TKDL LIVE"><X /></button>
      </header>

      {loading ? (
        <div className="league-awards__state"><Trophy className="league-awards__loading" /><strong>Preparing the ceremony…</strong></div>
      ) : error || !data ? (
        <div className="league-awards__state"><Trophy /><strong>The awards room is being prepared.</strong><span>Awards appear once a season has results.</span></div>
      ) : (
        <main className="league-awards__stage" onClick={e => { if ((e.target as HTMLElement).closest("button,a,select")) return; next(); }}>
          {slide === 0 ? (
            <section className="league-awards__intro">
              <div className="league-awards__eyebrow"><span /> {data.provisional ? "The race so far" : "End of season special"} <span /></div>
              <h1>Season <em>Awards</em></h1>
              <p className="league-awards__lead">
                {data.provisional ? `${seasonName} is still going. This is who'd win if it ended tonight.` : `${seasonName}: ${awards.length} awards, the nominees and the winners.`}
              </p>
              {list.length > 1 && (
                <div className="la2-seasons" role="group" aria-label="Choose a season">
                  {list.map(s => (
                    <button key={s.id} className={s.id === seasonId ? "on" : ""} onClick={() => setSeasonId(s.id)}>
                      {s.isActive ? "Race so far" : s.name}{!s.isActive && list.filter(x => x.name === s.name).length > 1 ? ` #${s.id}` : ""}
                    </button>
                  ))}
                </div>
              )}
              <div className="league-awards__champions">
                {LEAGUES.map(league => {
                  const season = champions.find(item => item.leagueType === league.key);
                  return (
                    <article key={league.key} className="league-awards__champion" style={{ "--league-accent": league.accent } as CSSProperties}>
                      <div className="league-awards__champion-top"><span>{league.label}</span><Crown /></div>
                      <strong>{season?.championName ?? "To be crowned"}</strong>
                      <small>{season?.name ?? "Current season"}</small>
                    </article>
                  );
                })}
              </div>
              {awards.length > 0 && <button className="la2-start" onClick={() => go(1)}>Start the ceremony <ChevronRight size={16} /></button>}
              {awards.length === 0 && <p className="league-awards__lead">No awards yet: a few league matches are needed first.</p>}
            </section>
          ) : onWall ? (
            <Wall awards={awards} seasonName={seasonName} onPick={i => { go(i + 1); setRevealed(true); }} />
          ) : current ? (
            revealed ? <Winner award={current} seasonName={seasonName} provisional={data.provisional} /> : <Nominees award={current} seasonName={seasonName} />
          ) : null}
        </main>
      )}

      {!loading && !error && data && (
        <footer className="league-awards__controls">
          <div className="league-awards__share">
            <ShareCardButton spec={shareSpec} filename={current ? `tkdl-award-${winnerNames(current)}` : "tkdl-season-awards"} label="Share" />
          </div>
          <button onClick={() => go(slide - 1)} aria-label="Previous award"><ChevronLeft /></button>
          <div className="league-awards__progress">
            {Array.from({ length: slides }, (_, index) => (
              <button key={index} className={index === slide ? "is-active" : ""} onClick={() => go(index)} aria-label={`Show awards slide ${index + 1}`} />
            ))}
          </div>
          <button onClick={() => setPlaying(value => !value)} aria-label={playing ? "Pause awards show" : "Play awards show"}>{playing ? <Pause /> : <Play />}</button>
          <button onClick={next} aria-label="Next">{current && !revealed ? <Star /> : <ChevronRight />}</button>
        </footer>
      )}

      <div className="league-awards__bug"><span>Season Awards</span><Users size={14} /> TKDL</div>
    </div>
  );
}

function Nominees({ award, seasonName }: { award: ServerAward; seasonName: string }) {
  const accent = ACCENT[award.key] ?? "#ffd24a";
  return (
    <section className="la2-noms" key={`n-${award.key}`} style={{ "--award-accent": accent } as CSSProperties}>
      <div className="league-awards__eyebrow"><span /> {seasonName} <span /></div>
      <div className="la2-noms-icon"><AwardIcon kind={award.icon} /></div>
      <h2>{award.title}</h2>
      <p>{award.blurb}</p>
      <div className="la2-noms-k">{award.nominees.length > 1 ? "The nominees" : "The nominee"}</div>
      <div className="la2-noms-list">
        {award.nominees.map((n, i) => (
          <article key={n.playerId} style={{ animationDelay: `${0.25 + i * 0.35}s` }}>
            <strong>{n.name}</strong>
            <small>{n.stat}</small>
          </article>
        ))}
      </div>
      <div className="la2-envelope"><span>And the winner is…</span></div>
    </section>
  );
}

function Winner({ award, seasonName, provisional }: { award: ServerAward; seasonName: string; provisional: boolean }) {
  const accent = ACCENT[award.key] ?? "#ffd24a";
  const lead = award.winners[0];
  return (
    <section className="league-awards__award la2-win" key={`w-${award.key}`} style={{ "--award-accent": accent } as CSSProperties}>
      <div className="la2-burst" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--a": `${i * (360 / 14)}deg`, "--d": `${(i % 3) * 0.08}s` } as CSSProperties} />)}</div>
      <div className="league-awards__award-number">TKDL / {seasonName}</div>
      <div className="league-awards__award-icon"><AwardIcon kind={award.icon} /></div>
      <div className="league-awards__award-copy">
        <div className="league-awards__eyebrow"><span /> {provisional ? "Leading the race" : "Season award"} <span /></div>
        <h2>{award.title}</h2>
        <h3>{winnerNames(award)}</h3>
        <div className="league-awards__stat">{lead?.stat}</div>
        <p>{award.blurb}{award.winners.length > 1 && award.key !== "rivalry" ? " Shared: tied at the top." : ""}</p>
      </div>
      <div className="league-awards__winner-stamp"><Crown /> {provisional ? "Leading" : "Winner"}</div>
    </section>
  );
}

function Wall({ awards, seasonName, onPick }: { awards: ServerAward[]; seasonName: string; onPick: (i: number) => void }) {
  return (
    <section className="la2-wall">
      <div className="league-awards__eyebrow"><span /> {seasonName} <span /></div>
      <h2>The <em>winners</em></h2>
      <div className="la2-wall-grid">
        {awards.map((a, i) => (
          <button key={a.key} onClick={() => onPick(i)} style={{ "--award-accent": ACCENT[a.key] ?? "#ffd24a", animationDelay: `${i * 0.06}s` } as CSSProperties}>
            <span className="la2-wall-ic"><AwardIcon kind={a.icon} /></span>
            <small>{a.title}</small>
            <strong>{winnerNames(a)}</strong>
            <em>{a.winners[0]?.stat}</em>
          </button>
        ))}
      </div>
    </section>
  );
}
