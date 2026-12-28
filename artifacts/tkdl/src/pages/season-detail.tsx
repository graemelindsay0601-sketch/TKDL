import { MatchLink } from "@/components/MatchLink";
import { useGetSeason, getGetSeasonQueryKey } from "@workspace/api-client-react";
import { useParams, useSearch, Link } from "wouter";
import { TierBadge } from "@/components/tier-badge";
import { RankChange } from "@/components/rank-change";
import { format } from "date-fns";
import { SeasonStats, SeasonStatsError, useSeasonStats } from "@/features/seasons/SeasonStats";
import { useState, useEffect, type ReactElement } from "react";
import { Trophy, Calendar, Hash, ArrowLeft, Medal, Flame, Zap, Crown, BarChart3, Swords, Users, Skull, Building2, Coins, BookOpen, TrendingUp } from "lucide-react";
import { useSettings } from "@/hooks/use-settings";
import { useCosmeticsCatalog, nameStyleCSS, nameStyleClassName } from "@/lib/cosmetics";
import { ShareCardButton } from "@/components/ShareCardButton";
import { readableGameType } from "@/lib/darts-rules";
import { apiFetchJson } from "@/lib/api-fetch";

function useSeasonMatches(seasonId: number) {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!seasonId) return;
    // This component is reused across /seasons/:id navigations (a param
    // change, not a remount), and previously the old season's matches stayed
    // in state until the new fetch resolved. That left a window where the
    // header's match count, and the Storylines/Preview cards below (which
    // only gate on matches.length, not a loading flag), showed data computed
    // from the PREVIOUS season under the new season's name/standings —
    // the same class of bug as the DM-thread-switching fix in account.tsx.
    setLoading(true);
    setData([]);
    apiFetchJson<any[]>(`/api/seasons/${seasonId}/matches`)
      .then(d => { setData(Array.isArray(d) ? d : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, [seasonId]);
  return { data, loading };
}

// Season Preview — the forward-looking companion to Season Storylines below.
// Storylines needs real match data to compute upsets/streaks/margins, so it
// has nothing to show right when a season opens; Preview instead surfaces
// what's already true the moment the season starts (defending champion,
// Elo favorite, hottest streak entering), backed by GET /seasons/:id/preview.
type SeasonPreview = {
  defendingChampion: { playerId: number; playerName: string; seasonName: string } | null;
  eloFavorite: { playerId: number; playerName: string; elo: number; tier: string } | null;
  hottestStreak: { playerId: number; playerName: string; streak: number } | null;
};
function useSeasonPreview(seasonId: number) {
  const [data, setData] = useState<SeasonPreview | null>(null);
  useEffect(() => {
    if (!seasonId) return;
    // Same stale-data-on-switch issue as useSeasonMatches above — clear the
    // previous season's preview immediately so the defending-champion/Elo-
    // favorite/hottest-streak card can't briefly show the wrong season's
    // players under the new season's header.
    setData(null);
    apiFetchJson<SeasonPreview>(`/api/seasons/${seasonId}/preview`)
      .then(d => setData(d ?? null))
      .catch(() => setData(null));
  }, [seasonId]);
  return data;
}

// Doubles and Shift Wars each run their own independent monthly season now
// (see db/migrations/add_season_league_type.ts) — their season ids no longer
// line up with whichever Singles season this page happens to be showing, so
// rather than pretend a fixed historical relationship these tabs always
// reflect the CURRENT Doubles/Shift Wars season, whichever Singles season
// you're browsing. This mirrors how Shift Wars was already treated here
// ("a standing 3-team competition") — Doubles now gets the same treatment.
function useCurrentLeagueSeasonId(leagueType: "doubles" | "shift_wars"): number | null {
  const [id, setId] = useState<number | null>(null);
  useEffect(() => {
    apiFetchJson<any>(`/api/seasons/current?leagueType=${leagueType}`)
      .then(d => setId(d?.id ?? null))
      .catch(() => setId(null));
  }, [leagueType]);
  return id;
}

function useDoublesTeams() {
  const currentSeasonId = useCurrentLeagueSeasonId("doubles");
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (currentSeasonId === null) return;
    if (!currentSeasonId) { setData([]); setLoading(false); return; }
    setLoading(true);
    apiFetchJson<any[]>(`/api/seasons/${currentSeasonId}/doubles/teams`)
      .then(d => { setData(Array.isArray(d) ? d : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, [currentSeasonId]);
  return { data, loading };
}

function useDoublesMatches() {
  const currentSeasonId = useCurrentLeagueSeasonId("doubles");
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (currentSeasonId === null) return;
    if (!currentSeasonId) { setData([]); setLoading(false); return; }
    setLoading(true);
    apiFetchJson<any[]>(`/api/seasons/${currentSeasonId}/doubles/matches`)
      .then(d => { setData(Array.isArray(d) ? d : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, [currentSeasonId]);
  return { data, loading };
}

// Always the live current Shift Wars standings, regardless of which Singles
// season is being browsed — see the comment above useCurrentLeagueSeasonId.
// Past Shift Wars seasons are still browsable via /api/shift-wars/history
// (the "recent champions" list) elsewhere; this tab is just "what's
// happening right now".
function useSeasonShiftWars() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    apiFetchJson<any[]>("/api/shift-wars/teams")
      .then(d => { setData(Array.isArray(d) ? d : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);
  return { data, loading, isLive: true };
}

export default function SeasonDetail() {
  const params = useParams();
  const seasonId = parseInt(params.id || "0", 10);
  // A doubles/shift-wars card elsewhere in the app (e.g. a player's profile)
  // links here with ?tab=doubles / ?tab=shiftwars since those seasons now
  // have their own ids, separate from whichever Singles season this page's
  // :id refers to — see useCurrentLeagueSeasonId above.
  const search = useSearch();
  const requestedTab = new URLSearchParams(search).get("tab");
  const [activeTab, setActiveTab] = useState<"standings" | "matches" | "doubles" | "shiftwars">(
    requestedTab === "doubles" || requestedTab === "shiftwars" ? requestedTab : "standings"
  );
  const [doublesView, setDoublesView] = useState<"standings" | "matches">("standings");
  // Standings or the season's stats, picked with the switch at the top of the Standings tab.
  const [standingsView, setStandingsView] = useState<"table" | "stats">(requestedTab === "stats" ? "stats" : "table");

  const { data: seasonDetail, isLoading } = useGetSeason(seasonId, {
    query: { enabled: !!seasonId, queryKey: getGetSeasonQueryKey(seasonId) },
  });
  const { data: matches, loading: matchesLoading } = useSeasonMatches(seasonId);
  const preview = useSeasonPreview(seasonId);
  const { data: doublesTeams, loading: doublesTeamsLoading } = useDoublesTeams();
  const { data: doublesMatches, loading: doublesMatchesLoading } = useDoublesMatches();
  const { data: shiftWarsRows, loading: shiftWarsLoading, isLive: shiftWarsIsLive } = useSeasonShiftWars();
  const { data: appSettings } = useSettings();
  const shiftWarsEnabled = appSettings?.shift_wars_enabled ?? false;
  // Season stats: only once the API answers (it's behind the season_stats switch).
  const statsState = useSeasonStats(seasonId);
  const seasonStats = statsState.status === "ready" || statsState.status === "error";

  // NAME_STYLE cosmetic for the season's Champion spotlight — the backend
  // already auto-grants the season winner an exclusive NAME_STYLE
  // ("League Champion") on season close (see cosmetics-service.ts's
  // CHAMPION_EXCLUSIVES / lib/seasonReset.ts), but until now nothing ever
  // showed it. Hooks must run unconditionally, so this fetch lives up here
  // above the isLoading/not-found early returns, keyed off the champion id
  // once seasonDetail has loaded.
  const cosmeticsCatalog = useCosmeticsCatalog();
  const championId = seasonDetail?.season?.championId ?? null;
  const [championNameStyleId, setChampionNameStyleId] = useState<string | null>(null);
  useEffect(() => {
    if (!championId) { setChampionNameStyleId(null); return; }
    fetch(`/api/players/${championId}/cosmetics`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => setChampionNameStyleId(data?.equippedNameStyleId ?? null))
      .catch(() => {});
  }, [championId]);

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="w-10 h-10 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#ff005c" }} />
      </div>
    );
  }

  if (!seasonDetail) {
    return <div className="text-center py-20" style={{ color: "rgba(255,255,255,0.3)" }}>Season not found.</div>;
  }

  const { season, standings } = seasonDetail;
  const posColors = ["#ffd24a", "#c0c8d8", "#cd7f32"];
  const championNameStyle = cosmeticsCatalog.find(c => c.id === championNameStyleId);

  return (
    <div className="space-y-6">
      <div className="pdc-divider" />

      <Link href="/seasons" className="flex items-center gap-1 text-xs hover:underline" style={{ color: "rgba(255,255,255,0.35)" }}>
        <ArrowLeft className="w-3 h-3" /> All Seasons
      </Link>

      {/* Header */}
      <div className="pdc-card p-6">
        <div className="flex flex-col md:flex-row items-start md:items-center gap-6 justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="pm-title text-4xl font-bold uppercase" style={{ fontFamily: "Oswald, sans-serif" }}>
                {season.name}
              </h1>
              {season.isActive && (
                <span
                  className="text-xs font-bold uppercase tracking-widest px-2 py-0.5 rounded animate-pulse"
                  style={{ background: "rgba(255,0,92,0.15)", color: "#ff005c", fontFamily: "Oswald, sans-serif", border: "1px solid rgba(255,0,92,0.3)" }}
                >
                  Live
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-4 text-sm" style={{ color: "rgba(255,255,255,0.35)" }}>
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5" />
                {format(new Date(season.startDate), "MMM d, yyyy")}
                {season.endDate ? ` — ${format(new Date(season.endDate), "MMM d, yyyy")}` : " — Present"}
              </div>
              <div className="flex items-center gap-2">
                <Hash className="w-3.5 h-3.5" />
                {matches.length > 0 ? matches.length : (season.totalMatches ?? 0)} matches
              </div>
            </div>
          </div>

          {season.championName && (
            <div
              className="pdc-card p-4 flex items-center gap-4 min-w-[220px]"
              style={{ borderColor: "rgba(255,210,74,0.25)", background: "rgba(255,210,74,0.04)" }}
            >
              <div className="p-2 rounded" style={{ background: "rgba(255,210,74,0.12)" }}>
                <Trophy className="w-7 h-7" style={{ color: "#ffd24a" }} />
              </div>
              <div>
                <div className="text-xs uppercase font-bold tracking-wider" style={{ color: "rgba(255,210,74,0.5)", fontFamily: "Oswald, sans-serif", fontSize: "0.6rem" }}>
                  Champion
                </div>
                <div className={`text-xl font-bold ${nameStyleClassName(championNameStyle)}`}
                  style={{ fontFamily: "Oswald, sans-serif", color: "#ffd24a", ...nameStyleCSS(championNameStyle) }}>
                  {season.championName}
                </div>
                <div className="mt-2">
                  <ShareCardButton
                    filename={`tkdl-champion-${season.championName}`}
                    label="Share champion"
                    spec={{
                      eyebrow: "League Champion",
                      title: season.championName,
                      subtitle: `${season.name} champion`,
                      badge: "Champion",
                      accent: "#ffd24a",
                      secondaryAccent: "#ff005c",
                      stats: [
                        { label: "Season", value: season.name },
                        { label: "Matches", value: String(matches.length || season.totalMatches || 0) },
                        { label: "Status", value: "Champion" },
                      ],
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Report Card — only for completed seasons */}
      {!season.isActive && standings && standings.length > 0 && (() => {
        const sorted = [...standings];
        const mostWins    = [...sorted].sort((a, b) => (b.wins  ?? 0) - (a.wins  ?? 0))[0];
        const highestElo  = [...sorted].sort((a, b) => (b.elo   ?? 0) - (a.elo   ?? 0))[0];
        const mostPoints  = [...sorted].sort((a, b) => (b.points ?? 0) - (a.points ?? 0))[0];
        const totalMatches = sorted.reduce((s, e) => s + (e.wins ?? 0), 0);
        const winPct = mostWins ? Math.round(((mostWins.wins ?? 0) / Math.max((mostWins.wins ?? 0) + (mostWins.losses ?? 0), 1)) * 100) : 0;

        const stats = [
          { icon: <Flame className="w-4 h-4" />, color: "#ff005c", label: "Season Dominator", value: mostWins?.playerName ?? "—", sub: `${mostWins?.wins ?? 0}W–${mostWins?.losses ?? 0}L · ${winPct}% win rate` },
          { icon: <Zap className="w-4 h-4" />,   color: "#0066ff", label: "Peak Elo",          value: `${highestElo?.elo ?? 0}`,    sub: highestElo?.playerName ?? "—" },
          sorted.every(e => !e.points)
            // Round robin season (before the points system): no points to lead.
            ? { icon: <Crown className="w-4 h-4" />, color: "#ffd24a", label: "Best Win Rate", value: (() => { const b = [...sorted].filter(e => (e.wins ?? 0) + (e.losses ?? 0) > 0).sort((a, b2) => (b2.wins ?? 0) / Math.max((b2.wins ?? 0) + (b2.losses ?? 0), 1) - (a.wins ?? 0) / Math.max((a.wins ?? 0) + (a.losses ?? 0), 1))[0]; return b ? `${Math.round(((b.wins ?? 0) / Math.max((b.wins ?? 0) + (b.losses ?? 0), 1)) * 100)}%` : "—"; })(), sub: [...sorted].filter(e => (e.wins ?? 0) + (e.losses ?? 0) > 0).sort((a, b2) => (b2.wins ?? 0) / Math.max((b2.wins ?? 0) + (b2.losses ?? 0), 1) - (a.wins ?? 0) / Math.max((a.wins ?? 0) + (a.losses ?? 0), 1))[0]?.playerName ?? "—" }
            : { icon: <Crown className="w-4 h-4" />, color: "#ffd24a", label: "Points Leader",     value: `${mostPoints?.points ?? 0}`, sub: mostPoints?.playerName ?? "—" },
          { icon: <BarChart3 className="w-4 h-4" />, color: "#4ade80", label: "Total Matches",  value: totalMatches,                  sub: `${sorted.length} players` },
        ];

        return (
          <div className="pdc-card p-5" style={{ borderColor: "rgba(255,210,74,0.12)", background: "rgba(255,210,74,0.02)" }}>
            <div className="flex items-center gap-2 mb-4">
              <Trophy className="w-4 h-4" style={{ color: "#ffd24a" }} />
              <h2 className="font-bold uppercase tracking-wider text-sm" style={{ fontFamily: "Oswald, sans-serif", color: "#ffd24a", letterSpacing: "0.14em" }}>
                Season Report Card
              </h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {stats.map(s => (
                <div key={s.label} className="rounded-xl px-4 py-3"
                  style={{ background: `${s.color}08`, border: `1px solid ${s.color}20` }}>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span style={{ color: s.color }}>{s.icon}</span>
                    <span className="text-xs uppercase tracking-widest font-bold"
                      style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.3)", fontSize: "0.55rem", letterSpacing: "0.16em" }}>
                      {s.label}
                    </span>
                  </div>
                  <div className="font-black leading-none mb-0.5"
                    style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.5rem", color: s.color, textShadow: `0 0 16px ${s.color}55` }}>
                    {s.value}
                  </div>
                  <div className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>{s.sub}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Season Storylines — the moments a Report Card's leaderboard-style
          stats (most wins, highest Elo, etc.) don't capture: this season's
          biggest upset, hottest win streak, closest title race margin, and
          biggest-money match. Computed entirely client-side from the
          matches this page already fetches (same most-recent-200 cap as
          the Matches tab) plus the frozen final standings — no new
          endpoint beyond adding wasUpsetWin to the existing matches
          response. A story is only shown when the data actually supports
          it (e.g. no "hottest run" card unless someone actually strung
          together 3+ wins) rather than always filling all four slots. */}
      {!season.isActive && matches.length > 0 && (() => {
        const biggestUpset = [...matches]
          .filter((m: any) => m.wasUpsetWin)
          .sort((a: any, b: any) => (b.eloChange ?? 0) - (a.eloChange ?? 0))[0] ?? null;

        // Matches come back newest-first; walk oldest-first to track each
        // player's running win streak within this season's fetched window.
        const chronological = [...matches].reverse();
        const streaks = new Map<number, { name: string; streak: number }>();
        let bestStreak: { playerName: string; streak: number } | null = null;
        for (const m of chronological as any[]) {
          const running = (streaks.get(m.winnerId)?.streak ?? 0) + 1;
          streaks.set(m.winnerId, { name: m.winnerName, streak: running });
          streaks.set(m.loserId, { name: m.loserName, streak: 0 });
          if (running >= 3 && (!bestStreak || running > bestStreak.streak)) {
            bestStreak = { playerName: m.winnerName, streak: running };
          }
        }

        const highestStake = [...matches].sort((a: any, b: any) => (b.stake ?? 0) - (a.stake ?? 0))[0] ?? null;
        const titleGap = standings && standings.length >= 2 ? (standings[0].points ?? 0) - (standings[1].points ?? 0) : null;

        const stories = [
          biggestUpset && {
            key: "upset", icon: <Zap className="w-4 h-4" />, color: "#a855f7",
            label: "Biggest Upset",
            headline: `${biggestUpset.winnerName} def. ${biggestUpset.loserName}`,
            sub: `+${biggestUpset.eloChange} Elo swing`,
          },
          bestStreak && {
            // #ff005c matches the win-streak Flame everywhere else it
            // appears in the app (leaderboard.tsx, community.tsx,
            // player-detail/index.tsx, account.tsx) — caught by a
            // visual-consistency pass right after this card was written.
            key: "streak", icon: <Flame className="w-4 h-4" />, color: "#ff005c",
            label: "Hottest Run",
            headline: bestStreak.playerName,
            sub: `${bestStreak.streak} wins in a row`,
          },
          titleGap !== null && standings.length >= 2 && {
            key: "race", icon: <Crown className="w-4 h-4" />, color: "#ffd24a",
            label: "Title Race Margin",
            headline: titleGap === 0 ? "Dead heat" : `${titleGap} pt${titleGap === 1 ? "" : "s"}`,
            sub: `${standings[0].playerName} held off ${standings[1].playerName}`,
          },
          highestStake && highestStake.stake > 0 && {
            key: "wager", icon: <Coins className="w-4 h-4" />, color: "#00c8a0",
            label: "Biggest Wager",
            headline: `${highestStake.stake} pts`,
            sub: `${highestStake.winnerName} beat ${highestStake.loserName}`,
          },
        ].filter(Boolean) as { key: string; icon: ReactElement; color: string; label: string; headline: string; sub: string }[];

        if (stories.length === 0) return null;

        return (
          <div className="pdc-card p-5" style={{ borderColor: "rgba(168,85,247,0.14)", background: "rgba(168,85,247,0.02)" }}>
            <div className="flex items-center gap-2 mb-4">
              <BookOpen className="w-4 h-4" style={{ color: "#a855f7" }} />
              <h2 className="font-bold uppercase tracking-wider text-sm" style={{ fontFamily: "Oswald, sans-serif", color: "#a855f7", letterSpacing: "0.14em" }}>
                Season Storylines
              </h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {stories.map(s => (
                <div key={s.key} className="rounded-xl px-4 py-3"
                  style={{ background: `${s.color}08`, border: `1px solid ${s.color}20` }}>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span style={{ color: s.color }}>{s.icon}</span>
                    <span className="text-xs uppercase tracking-widest font-bold"
                      style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.3)", fontSize: "0.55rem", letterSpacing: "0.16em" }}>
                      {s.label}
                    </span>
                  </div>
                  <div className="font-black leading-tight mb-0.5"
                    style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.1rem", color: s.color, textShadow: `0 0 16px ${s.color}55` }}>
                    {s.headline}
                  </div>
                  <div className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>{s.sub}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Season Preview — the inverse slot from Storylines above: shown only
          while this season is still active, since it's a snapshot of what's
          true entering it rather than a review of what happened in it (once
          the season closes, Storylines takes over this position). Elo and
          win-streak fields survive the monthly season-reset (see
          seasonReset.ts), and defendingChampion reads championId/Name off
          the previous closed season row, so all three are meaningful from
          the moment a new season opens. Singles-only — the API returns all
          nulls for Doubles/Shift Wars, so the card just doesn't render. */}
      {season.isActive && preview && (preview.defendingChampion || preview.eloFavorite || preview.hottestStreak) && (() => {
        const cards = [
          preview.defendingChampion && {
            key: "champion", icon: <Crown className="w-4 h-4" />, color: "#ffd24a",
            label: "Defending Champion",
            headline: preview.defendingChampion.playerName,
            sub: `Won ${preview.defendingChampion.seasonName}`,
          },
          preview.eloFavorite && {
            key: "elo", icon: <TrendingUp className="w-4 h-4" />, color: "#0066ff",
            label: "Elo Favorite",
            headline: preview.eloFavorite.playerName,
            sub: `${preview.eloFavorite.elo} Elo · ${preview.eloFavorite.tier}`,
          },
          preview.hottestStreak && {
            key: "streak", icon: <Flame className="w-4 h-4" />, color: "#ff005c",
            label: "Hottest Streak Entering",
            headline: preview.hottestStreak.playerName,
            sub: `${preview.hottestStreak.streak} wins in a row`,
          },
        ].filter(Boolean) as { key: string; icon: ReactElement; color: string; label: string; headline: string; sub: string }[];

        return (
          <div className="pdc-card p-5" style={{ borderColor: "rgba(0,102,255,0.14)", background: "rgba(0,102,255,0.02)" }}>
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp className="w-4 h-4" style={{ color: "#0066ff" }} />
              <h2 className="font-bold uppercase tracking-wider text-sm" style={{ fontFamily: "Oswald, sans-serif", color: "#0066ff", letterSpacing: "0.14em" }}>
                Season Preview
              </h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {cards.map(c => (
                <div key={c.key} className="rounded-xl px-4 py-3"
                  style={{ background: `${c.color}08`, border: `1px solid ${c.color}20` }}>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span style={{ color: c.color }}>{c.icon}</span>
                    <span className="text-xs uppercase tracking-widest font-bold"
                      style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.3)", fontSize: "0.55rem", letterSpacing: "0.16em" }}>
                      {c.label}
                    </span>
                  </div>
                  <div className="font-black leading-tight mb-0.5"
                    style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.1rem", color: c.color, textShadow: `0 0 16px ${c.color}55` }}>
                    {c.headline}
                  </div>
                  <div className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>{c.sub}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-xl" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}>
        {(["standings", "matches", "doubles", ...(shiftWarsEnabled ? ["shiftwars" as const] : [])] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className="flex-1 py-2 px-2 rounded-full text-xs sm:text-sm uppercase whitespace-nowrap transition-all"
            style={{
              fontFamily: "Oswald, sans-serif",
              background: activeTab === tab ? "linear-gradient(180deg, #ffe58a, #e0a800)" : "transparent",
              color: activeTab === tab ? "#1a1200" : "#cfcade",
              boxShadow: activeTab === tab ? "0 0 14px rgba(255,210,74,.4)" : undefined,
              letterSpacing: "0.08em",
            }}
          >
            {tab === "standings" ? "Standings" : tab === "matches" ? `Matches${matches.length > 0 ? ` (${matches.length})` : ""}` : tab === "doubles" ? "Doubles" : "Shift Wars"}
          </button>
        ))}
      </div>

      {/* Standings tab: the table, or the season's stats */}
      {activeTab === "standings" && seasonStats && (
        <div className="ss-view" role="tablist" aria-label="Standings or stats">
          <button type="button" role="tab" aria-selected={standingsView === "table"} className={standingsView === "table" ? "on" : ""} onClick={() => setStandingsView("table")}><Medal size={14} />Standings</button>
          <button type="button" role="tab" aria-selected={standingsView === "stats"} className={standingsView === "stats" ? "on" : ""} onClick={() => setStandingsView("stats")}><BarChart3 size={14} />Season stats</button>
        </div>
      )}
      {activeTab === "standings" && standingsView === "stats" && statsState.status === "ready" && <SeasonStats d={statsState.data} />}
      {activeTab === "standings" && standingsView === "stats" && statsState.status === "error" && <SeasonStatsError detail={statsState.detail} />}

      {activeTab === "standings" && (!seasonStats || standingsView === "table") && (
        <div className="pdc-card overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center gap-2" style={{ borderColor: "rgba(255,255,255,0.07)" }}>
            <Medal className="w-4 h-4" style={{ color: "#ff005c" }} />
            <h2 className="font-bold uppercase text-sm tracking-wider" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.7)" }}>
              {season.isActive ? "Current Standings" : "Final Standings"}
            </h2>
          </div>

          <div
            className="grid sd-grid text-xs uppercase font-bold px-4 py-2 border-b"
            style={{ borderColor: "rgba(255,255,255,0.07)", color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}
          >
            <div className="text-center">#</div>
            <div>Player</div>
            <div className="text-center sd-tier justify-center">Tier</div>
            <div className="text-center">Record</div>
            <div className="text-right">Elo</div>
            <div className="text-right">{!season.isActive && standings?.every(e => !e.points) ? "Win %" : "Points"}</div>
          </div>

          {standings?.map((entry, idx) => (
            <div
              key={entry.playerId}
              className="grid sd-grid items-center px-4 py-3 border-b transition-colors hover:bg-white/[0.025]"
              style={{
                borderColor: "rgba(255,255,255,0.05)",
                background: idx === 0 ? "rgba(255,210,74,0.04)" : undefined,
              }}
            >
              <div className="text-center">
                <span className="font-bold text-xl leading-none" style={{ fontFamily: "Oswald, sans-serif", color: posColors[idx] ?? "rgba(255,255,255,0.4)" }}>
                  {entry.position}
                </span>
                <div className="flex justify-center"><RankChange change={(entry as any).positionChange} /></div>
                {(entry as any).isChampion && <div className="text-xs" style={{ color: "#ffd24a" }}>🏆</div>}
              </div>

              <div className="min-w-0 pr-2">
                <Link href={`/players/${entry.playerId}`} className="font-bold text-base hover:underline truncate block" style={{ fontFamily: "Oswald, sans-serif", color: idx === 0 ? "#ffd24a" : "rgba(255,255,255,0.85)" }}>
                  {entry.playerName}
                </Link>
                {(entry as any).playerNickname && (
                  <div className="text-xs" style={{ color: "rgba(255,255,255,0.3)", fontStyle: "italic" }}>"{(entry as any).playerNickname}"</div>
                )}
              </div>

              <div className="sd-tier justify-center">
                <TierBadge tier={entry.tier} />
              </div>

              <div className="text-center text-sm font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
                <span style={{ color: "#22c55e" }}>{entry.wins}</span>
                <span style={{ color: "rgba(255,255,255,0.25)" }}>-</span>
                <span style={{ color: "#ff005c" }}>{entry.losses}</span>
              </div>

              <div className="text-right font-mono text-sm tabular-nums" style={{ color: "#0066ff" }}>
                {entry.elo}
              </div>

              <div className="text-right">
                {!season.isActive && standings?.every(e => !e.points) ? (
                  <span className="font-bold text-lg" style={{ fontFamily: "Oswald, sans-serif", color: idx === 0 ? "#ffd24a" : "rgba(255,255,255,0.75)" }}>
                    {(entry.wins ?? 0) + (entry.losses ?? 0) > 0 ? Math.round(((entry.wins ?? 0) / ((entry.wins ?? 0) + (entry.losses ?? 0))) * 100) : 0}%
                  </span>
                ) : (<>
                <span className="font-bold text-lg" style={{ fontFamily: "Oswald, sans-serif", color: idx === 0 ? "#ffd24a" : "#ff005c" }}>
                  {entry.points}
                </span>
                <span className="text-xs ml-0.5" style={{ color: "rgba(255,255,255,0.2)" }}>pts</span>
                </>)}
              </div>
            </div>
          ))}

          {(!standings || standings.length === 0) && (
            <div className="px-4 py-10 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
              No standings data yet.
            </div>
          )}
        </div>
      )}

      {/* Matches tab */}
      {activeTab === "matches" && (
        <div className="pdc-card overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center gap-2" style={{ borderColor: "rgba(255,255,255,0.07)" }}>
            <Swords className="w-4 h-4" style={{ color: "#ff005c" }} />
            <h2 className="font-bold uppercase text-sm tracking-wider" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.7)" }}>
              All Matches
            </h2>
          </div>

          {matchesLoading ? (
            <div className="py-10 flex justify-center">
              <div className="w-6 h-6 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#ff005c" }} />
            </div>
          ) : matches.length === 0 ? (
            <div className="py-10 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No matches recorded yet.</div>
          ) : (
            <div className="divide-y" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
              {matches.map((m: any) => (
                <div key={m.id} className="px-4 py-3 flex items-center gap-3 hover:bg-white/[0.02] transition-colors">
                  <div className="shrink-0 w-14 text-xs font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
                    {format(new Date(m.playedAt), "dd MMM")}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-sm flex-wrap">
                      <Link href={`/players/${m.winnerId}`}>
                        <span className="font-bold hover:underline" style={{ fontFamily: "Oswald, sans-serif", color: "#22c55e" }}>
                          {m.winnerName}
                        </span>
                      </Link>
                      <span className="text-xs" style={{ color: "rgba(255,255,255,0.25)" }}>beat</span>
                      <Link href={`/players/${m.loserId}`}>
                        <span className="font-bold hover:underline" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.5)" }}>
                          {m.loserName}
                        </span>
                      </Link>
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.3)" }}>
                      {readableGameType(m.gameType)}
                      {m.winnerDarts && ` · ${m.winnerDarts} darts in all`}
                      {m.winner180s > 0 && ` · ${m.winner180s}×180`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-xs font-bold font-mono" style={{ color: "#ffd24a" }}>±{m.eloChange}</div>
                    {m.stake > 0 && (
                      <div className="text-xs" style={{ color: "rgba(255,255,255,0.2)" }}>{m.stake}pts</div>
                    )}
                  </div>
                  <MatchLink id={m.id} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Doubles tab */}
      {activeTab === "doubles" && (
        <div className="space-y-3">
          <div className="flex gap-1 p-1 rounded-xl" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}>
            {(["standings", "matches"] as const).map(v => (
              <button
                key={v}
                onClick={() => setDoublesView(v)}
                className="flex-1 py-1.5 px-4 rounded-lg text-xs font-bold uppercase tracking-wider transition-all"
                style={{
                  fontFamily: "Oswald, sans-serif",
                  background: doublesView === v ? "#0066ff" : "transparent",
                  color: doublesView === v ? "#fff" : "rgba(255,255,255,0.4)",
                  letterSpacing: "0.08em",
                }}
              >
                {v === "standings" ? "Team Standings" : `Match Log${doublesMatches.length > 0 ? ` (${doublesMatches.length})` : ""}`}
              </button>
            ))}
          </div>

          {doublesView === "standings" && (
            <div className="pdc-card overflow-hidden">
              <div className="px-4 py-3 border-b flex items-center gap-2" style={{ borderColor: "rgba(255,255,255,0.07)" }}>
                <Users className="w-4 h-4" style={{ color: "#0066ff" }} />
                <h2 className="font-bold uppercase text-sm tracking-wider" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.7)" }}>
                  Doubles Standings
                </h2>
              </div>

              {doublesTeamsLoading ? (
                <div className="py-10 flex justify-center">
                  <div className="w-6 h-6 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#0066ff" }} />
                </div>
              ) : doublesTeams.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
                  Doubles draw pending — the new season teams will appear automatically when the draw completes.
                </div>
              ) : (
                <>
                  <div
                    className="grid sd-grid text-xs uppercase font-bold px-4 py-2 border-b"
                    style={{ borderColor: "rgba(255,255,255,0.07)", color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}
                  >
                    <div className="text-center">#</div>
                    <div>Team</div>
                    <div className="text-center sd-tier justify-center">Tier</div>
                    <div className="text-center">Record</div>
                    <div className="text-right">Elo</div>
                    <div className="text-right">Points</div>
                  </div>
                  {doublesTeams.map((team: any, idx: number) => (
                    <div
                      key={team.id}
                      className="grid sd-grid items-center px-4 py-3 border-b transition-colors hover:bg-white/[0.025]"
                      style={{
                        borderColor: "rgba(255,255,255,0.05)",
                        background: idx === 0 && !team.isEliminated ? "rgba(0,102,255,0.05)" : undefined,
                        opacity: team.isEliminated ? 0.5 : 1,
                      }}
                    >
                      <div className="text-center">
                        <span className="font-bold text-xl leading-none" style={{ fontFamily: "Oswald, sans-serif", color: posColors[idx] ?? "rgba(255,255,255,0.4)" }}>
                          {team.position}
                        </span>
                        {team.isEliminated && <div className="flex justify-center mt-0.5"><Skull className="w-3 h-3" style={{ color: "rgba(255,255,255,0.3)" }} /></div>}
                      </div>
                      <div className="min-w-0 pr-2">
                        <div className="font-bold text-base truncate" style={{ fontFamily: "Oswald, sans-serif", color: idx === 0 ? "#0066ff" : "rgba(255,255,255,0.85)" }}>
                          {team.players.map((p: any, i: number) => (
                            <span key={p.id}>
                              {i > 0 && <span style={{ color: "rgba(255,255,255,0.25)" }}> & </span>}
                              <Link href={`/players/${p.id}`} className="hover:underline">{p.name}</Link>
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="sd-tier justify-center">
                        <TierBadge tier={team.tier} />
                      </div>
                      <div className="text-center text-sm font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
                        <span style={{ color: "#22c55e" }}>{team.wins}</span>
                        <span style={{ color: "rgba(255,255,255,0.25)" }}>-</span>
                        <span style={{ color: "#ff005c" }}>{team.losses}</span>
                      </div>
                      <div className="text-right font-mono text-sm tabular-nums" style={{ color: "#0066ff" }}>
                        {team.elo}
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-lg" style={{ fontFamily: "Oswald, sans-serif", color: idx === 0 ? "#0066ff" : "#ff005c" }}>
                          {team.points}
                        </span>
                        <span className="text-xs ml-0.5" style={{ color: "rgba(255,255,255,0.2)" }}>pts</span>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {doublesView === "matches" && (
            <div className="pdc-card overflow-hidden">
              <div className="px-4 py-3 border-b flex items-center gap-2" style={{ borderColor: "rgba(255,255,255,0.07)" }}>
                <Swords className="w-4 h-4" style={{ color: "#0066ff" }} />
                <h2 className="font-bold uppercase text-sm tracking-wider" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.7)" }}>
                  Doubles Matches
                </h2>
              </div>

              {doublesMatchesLoading ? (
                <div className="py-10 flex justify-center">
                  <div className="w-6 h-6 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#0066ff" }} />
                </div>
              ) : doublesMatches.length === 0 ? (
                <div className="py-10 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No doubles matches recorded yet.</div>
              ) : (
                <div className="divide-y" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                  {doublesMatches.map((m: any) => (
                    <div key={m.id} className="px-4 py-3 flex items-center gap-3 hover:bg-white/[0.02] transition-colors">
                      <div className="shrink-0 w-14 text-xs font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
                        {format(new Date(m.playedAt), "dd MMM")}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-sm flex-wrap">
                          <span className="font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "#22c55e" }}>{m.winnerTeamName}</span>
                          <span className="text-xs" style={{ color: "rgba(255,255,255,0.25)" }}>beat</span>
                          <span className="font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.5)" }}>{m.loserTeamName}</span>
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.3)" }}>{readableGameType(m.gameType)}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-bold font-mono" style={{ color: "#ffd24a" }}>±{m.eloChange}</div>
                        {m.stake > 0 && (
                          <div className="text-xs" style={{ color: "rgba(255,255,255,0.2)" }}>{m.stake}pts</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Shift Wars tab */}
      {activeTab === "shiftwars" && (
        <div className="pdc-card overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center gap-2" style={{ borderColor: "rgba(255,255,255,0.07)" }}>
            <Building2 className="w-4 h-4" style={{ color: "#22c55e" }} />
            <h2 className="font-bold uppercase text-sm tracking-wider" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.7)" }}>
              Shift Wars Standings
            </h2>
            {shiftWarsIsLive && (
              <span className="text-xs font-bold uppercase tracking-widest px-2 py-0.5 rounded ml-auto"
                style={{ background: "rgba(34,197,94,0.15)", color: "#22c55e", fontFamily: "Oswald, sans-serif", border: "1px solid rgba(34,197,94,0.3)" }}>
                Live
              </span>
            )}
          </div>

          {shiftWarsLoading ? (
            <div className="py-10 flex justify-center">
              <div className="w-6 h-6 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#22c55e" }} />
            </div>
          ) : shiftWarsRows.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
              No Shift Wars data yet.
            </div>
          ) : (
            <>
              <div
                className="grid text-xs uppercase font-bold px-4 py-2 border-b"
                style={{ gridTemplateColumns: "3rem 1fr 5rem 5rem", borderColor: "rgba(255,255,255,0.07)", color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}
              >
                <div className="text-center">#</div>
                <div>Team</div>
                <div className="text-center">Record</div>
                <div className="text-right">Points</div>
              </div>
              {shiftWarsRows.map((team: any, idx: number) => (
                <div
                  key={team.teamId ?? team.id}
                  className="grid items-center px-4 py-3 border-b transition-colors hover:bg-white/[0.025]"
                  style={{
                    gridTemplateColumns: "3rem 1fr 5rem 5rem",
                    borderColor: "rgba(255,255,255,0.05)",
                    background: idx === 0 ? "rgba(34,197,94,0.05)" : undefined,
                  }}
                >
                  <div className="text-center">
                    <span className="font-bold text-xl leading-none" style={{ fontFamily: "Oswald, sans-serif", color: posColors[idx] ?? "rgba(255,255,255,0.4)" }}>
                      {team.position}
                    </span>
                    {team.isChampion && <div className="text-xs" style={{ color: "#ffd24a" }}>🏆</div>}
                  </div>
                  <div className="min-w-0 pr-2">
                    <div className="font-bold text-base truncate" style={{ fontFamily: "Oswald, sans-serif", color: idx === 0 ? "#22c55e" : "rgba(255,255,255,0.85)" }}>
                      {team.teamName ?? team.name}
                    </div>
                    {Array.isArray(team.players) && team.players.length > 0 && (
                      <div className="text-xs truncate" style={{ color: "rgba(255,255,255,0.3)" }}>
                        {team.players.map((p: any) => p.name).join(", ")}
                      </div>
                    )}
                  </div>
                  <div className="text-center text-sm font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
                    <span style={{ color: "#22c55e" }}>{team.wins}</span>
                    <span style={{ color: "rgba(255,255,255,0.25)" }}>-</span>
                    <span style={{ color: "#ff005c" }}>{team.losses}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-lg" style={{ fontFamily: "Oswald, sans-serif", color: idx === 0 ? "#22c55e" : "#ff005c" }}>
                      {team.points}
                    </span>
                    <span className="text-xs ml-0.5" style={{ color: "rgba(255,255,255,0.2)" }}>pts</span>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
