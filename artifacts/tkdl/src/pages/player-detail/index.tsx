import { PlayOnlineCard } from "@/components/play-online-card";
import { ShowdownShelf, useShowdownRecord } from "@/components/showdown-shelf";
import { MatchLink } from "@/components/MatchLink";
import { CARD_CLASH_BENCHED } from "@/lib/card-clash-bench";
import { GafferArmband } from "@/components/gaffer/Armband";
import { WantedChip } from "@/components/community/WantedChip";
import { HonoursCabinet } from "@/components/profile/HonoursCabinet";
import { TournamentTrophies } from "@/components/profile/TournamentTrophies";
import { Master501Shelf } from "@/components/profile/Master501Shelf";
import { BossShelf } from "@/components/profile/BossShelf";
import { ClubhouseDoor } from "@/components/clubhouse/ClubhouseDoor";
import { DartMap } from "@/components/profile/DartMap";
import { AimCard } from "@/components/profile/AimCard";
import { PlayerCard } from "@/components/profile/PlayerCard";
import { ProfileLevel, LevelChip, useLevel } from "@/components/profile/ProfileLevel";
import { SeasonAwardsShelf } from "@/components/profile/SeasonAwardsShelf";
import { LastNight, Showcase, PersonalBests, SignatureFinish, useProfileExtras } from "@/components/profile/ProfileExtras";
import { WrappedLauncher } from "@/components/profile/SeasonWrapped";
import { ThemePicker, useProfileTheme } from "@/components/profile/ProfileThemes";
import { RivalStrip } from "@/components/profile/RivalStrip";
import { AchievementsShelf } from "@/components/achievements-v2/AchievementsShelf";
import { useAchievementsV2Status, useAchievementsV2, useAchievementsV2Access } from "@/components/achievements-v2/api";
import { useGetPlayerStats, getGetPlayerStatsQueryKey } from "@workspace/api-client-react";
import { useParams, Link } from "wouter";
import { TierBadge } from "@/components/tier-badge";
import { format } from "date-fns";
import { useState, useEffect, useMemo, useRef, type CSSProperties } from "react";
import { Trophy, Skull, Flame, ArrowLeft, ChevronDown, Zap, Dumbbell, CircuitBoard, X, MessageSquare, Sparkles, Building2, Pin, Layers, Users, Ghost, Calendar, Swords, Fingerprint } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { useAuth } from "@/context/auth";
import {
  FormStrip, EloSparkline, AchievementCard,
  BigStat, StatPanel, ModeTile, TIER_GLOW, CollapsibleSection, ScorecardView, RARITY_COLORS,
} from "./helpers";
import { CategoryStatsEnhanced } from "@/components/stats";
import { Chapter, PmCard, Glow, DartboardBackdrop, Ring, Bar, Dots, Tile } from "@/components/premium/Premium";
import { useCosmeticsCatalog, nameStyleCSS, nameStyleClassName, bannerCSS, taglineStyleCSS, playerCardFinish } from "@/lib/cosmetics";
import { TrophyCase } from "@/components/TrophyCase";
import { FeaturedStatBadge } from "@/components/FeaturedStatBadge";
import { useSpotlightValues } from "@/lib/statSpotlight";
import { SeasonRecapModal } from "@/components/SeasonRecapCard";
import { DartsLocker } from "@/components/DartsLocker";
import { readableGameType } from "@/lib/darts-rules";
import { BOSSES } from "@/lib/boss-battles-data";
import { useIsLateJoiner } from "@/lib/late-joiners";
import { LateTag } from "@/components/standings/SeasonBoard";

// Renders a GitHub-style contribution calendar: 7 rows (Sun–Sat) x up to 53
// columns covering the trailing 365 days, padded at the front so the grid
// always starts on a Sunday. Deliberately client-side date-range generation
// (rather than asking the API for a padded/complete grid) so a player who
// hasn't played in weeks still gets a full, evenly-spaced calendar instead
// of a lopsided one built only from the days they have data for.
function ActivityHeatmap({ days }: { days: { date: string; count: number }[] }) {
  const countByDate = useMemo(() => new Map(days.map(d => [d.date, d.count])), [days]);
  const cells = useMemo(() => {
    const today = new Date();
    const out: { date: string; count: number }[] = [];
    for (let i = 364; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      out.push({ date: key, count: countByDate.get(key) ?? 0 });
    }
    return out;
  }, [countByDate]);

  const firstDow = new Date(cells[0].date + "T00:00:00").getDay();
  const padded: ({ date: string; count: number } | null)[] = [...Array(firstDow).fill(null), ...cells];
  const weeks: ({ date: string; count: number } | null)[][] = [];
  for (let i = 0; i < padded.length; i += 7) weeks.push(padded.slice(i, i + 7));

  const colorFor = (count: number) => {
    if (count === 0) return "rgba(255,255,255,0.05)";
    if (count === 1) return "rgba(0,229,160,0.35)";
    if (count === 2) return "rgba(0,229,160,0.6)";
    return "rgba(0,229,160,0.95)";
  };

  return (
    <div className="flex gap-[3px] overflow-x-auto pb-1">
      {weeks.map((week, wi) => (
        <div key={wi} className="flex flex-col gap-[3px]">
          {week.map((day, di) => (
            <div
              key={di}
              title={day ? `${format(new Date(day.date + "T00:00:00"), "d MMM yyyy")} — ${day.count} match${day.count === 1 ? "" : "es"}` : undefined}
              style={{
                width: "11px", height: "11px", borderRadius: "2px",
                background: day ? colorFor(day.count) : "transparent",
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

// Profile 2.0: the page is split into tabs instead of one very long scroll.
type ProfileTab = "overview" | "stats" | "matches" | "modes" | "trophies" | "history";
const PROFILE_TABS: { id: ProfileTab; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "stats", label: "Stats" }, { id: "matches", label: "Matches" },
  { id: "modes", label: "Modes" }, { id: "trophies", label: "Trophies" }, { id: "history", label: "History" },
];
const tabFromUrl = (): ProfileTab => {
  if (typeof window === "undefined") return "overview";
  const t = new URLSearchParams(window.location.search).get("tab");
  return PROFILE_TABS.some(x => x.id === t) ? (t as ProfileTab) : "overview";
};

export default function PlayerDetail() {
  const params = useParams<{ id: string }>();
  const playerId = Number(params.id);
  const { user } = useAuth();
  const scoutingOn = useFeature("scouting_reports");
  const showdownRec = useShowdownRecord(playerId);

  const { data: stats, isLoading } = useGetPlayerStats(playerId, {
    query: { staleTime: 5 * 60 * 1000, queryKey: getGetPlayerStatsQueryKey(playerId) },
  });
  const cosmeticsCatalog = useCosmeticsCatalog();
  const [tab, setTab] = useState<ProfileTab>(tabFromUrl);
  const extras = useProfileExtras(playerId);
  const profileTheme = useProfileTheme(playerId);
  const pickTab = (t: ProfileTab) => {
    setTab(t);
    // Keep the tab in the address so a shared link or Back lands on the same tab.
    const u = new URL(window.location.href);
    if (t === "overview") u.searchParams.delete("tab"); else u.searchParams.set("tab", t);
    window.history.replaceState(window.history.state, "", u.toString());
    tabJumpRef.current = true;
  };
  // After a tab change renders, bring the top of the new tab into view (the bar is sticky, so
  // measure the spot just above it). Done after render, or the old tab's height throws it off.
  const tabJumpRef = useRef(false);
  useEffect(() => {
    if (!tabJumpRef.current) return;
    tabJumpRef.current = false;
    const mark = document.getElementById("pf-tabs-mark");
    // Only scroll up (never yank someone down the page), and use scrollIntoView since the app may
    // scroll an inner container rather than the window.
    if (mark && mark.getBoundingClientRect().top < 0) mark.scrollIntoView({ block: "start" });
  }, [tab]);
  // Featured Stat Spotlight — free profile customization, separate from the
  // coin-cosmetics catalog above (see lib/statSpotlight.ts).
  const spotlightValues = useSpotlightValues(playerId);
  // Season Recap Card — opened from a Season History row below.
  const [recapSeasonId, setRecapSeasonId] = useState<number | null>(null);

  const [achProgress, setAchProgress] = useState<any[]>([]);
  const [achFilter, setAchFilter] = useState<"all" | "unlocked" | "locked" | "close">("all");
  const [achTab, setAchTab] = useState<"all" | "league" | "m501" | "bot" | "tour">("league");
  const [showAllAch, setShowAllAch] = useState(false);
  const v2Live = useAchievementsV2Status();
  // Once the new achievements are live the old ones are frozen Classics, and the profile only shows the ones
  // earned, so it asks for just those (?earned=1): a few KB instead of ~430 KB of every old badge with progress.
  const v2Access = useAchievementsV2Access();
  const classicsQ = v2Access.loaded ? (v2Access.enabled ? "?earned=1" : "") : null;
  // One points number: the new achievement points once they're live (the old Gamerscore lives in Classics).
  const { data: v2Data } = useAchievementsV2(v2Live ? playerId : null, true);
  const v2Score = v2Data && "view" in v2Data ? v2Data.view.score : null;
  const [openAchievements, setOpenAchievements] = useState(true);

  const [expandedH2H, setExpandedH2H] = useState<number | null>(null);
  const [openSeasonHistory, setOpenSeasonHistory] = useState(true);
  const [openPractice, setOpenPractice] = useState(true);
  const [openShadowBot, setOpenShadowBot] = useState(false);
  const [openTrophy, setOpenTrophy] = useState(true);
  const [openCareerJourney, setOpenCareerJourney] = useState(true);

  const [careerJourney, setCareerJourney] = useState<any[]>([]);
  // Activity Heatmap — a GitHub-style rolling-365-day calendar of match
  // frequency (see GET /players/:id/activity). Its own state/effect rather
  // than folding into the batch Promise.all below, since it's independent
  // of everything else that block fetches and keeping it separate means a
  // slow activity query never blocks practice stats, trophies, etc. from
  // rendering.
  const [activity, setActivity] = useState<{ days: { date: string; count: number }[]; totalMatches: number } | null>(null);
  const [openActivity, setOpenActivity] = useState(true);
  useEffect(() => {
    if (!playerId) return;
    setActivity(null);
    fetch(`/api/players/${playerId}/activity`)
      .then(r => r.json())
      .then(d => setActivity(d && Array.isArray(d.days) ? d : null))
      .catch(() => setActivity(null));
  }, [playerId]);

  // Nemesis Badge — the opponent who beats this player most, career-wide
  // (see GET /players/:id/nemesis). Rendered as a small pill next to the
  // existing win/loss streak pills in the header, since it's the same kind
  // of at-a-glance profile fact rather than a deep-dive stat.
  const [nemesis, setNemesis] = useState<{ playerId: number; playerName: string; losses: number; winsAgainst: number } | null>(null);
  useEffect(() => {
    if (!playerId) return;
    setNemesis(null);
    fetch(`/api/players/${playerId}/nemesis`)
      .then(r => r.json())
      .then(d => setNemesis(d ?? null))
      .catch(() => setNemesis(null));
  }, [playerId]);

  const [practiceAgg, setPracticeAgg] = useState<any>(null);
  const [practiceSessions, setPracticeSessions] = useState<any[]>([]);
  const [gamerscore, setGamerscore] = useState<any>(null);
  const [tourTrophies, setTourTrophies] = useState<any[]>([]);
  const [shadowAchs, setShadowAchs] = useState<any[]>([]);
  const [tourAchs, setTourAchs] = useState<any[]>([]);

  // Trophy case — a curated highlight of up to 5 achievements, spanning all
  // achievement systems (see /api/players/:id/pinned-achievements). Owner
  // can pin/unpin from the achievement grid below; anyone viewing the
  // profile sees the resulting highlight strip read-only.
  type PinEntry = { system: string; key: string; name?: string; icon?: string; rarity?: string | null };
  const [pins, setPins] = useState<PinEntry[]>([]);
  useEffect(() => {
    if (!playerId) return;
    // Reset before fetching — otherwise navigating from one player to
    // another briefly shows the PREVIOUS player's pinned achievements under
    // the new player's name, since this component doesn't unmount between
    // profile visits (same route, just a changed :id param).
    setPins([]);
    fetch(`/api/players/${playerId}/pinned-achievements`)
      .then(r => r.json())
      .then(d => setPins(Array.isArray(d?.pins) ? d.pins : []))
      .catch(() => {});
  }, [playerId]);

  const [expandedGame, setExpandedGame] = useState<string | null>(null);
  const [gameSessionsCache, setGameSessionsCache] = useState<Record<string, any[]>>({});
  const [gameSessionsLoading, setGameSessionsLoading] = useState<Record<string, boolean>>({});
  // From the stats already loaded above (this used to fetch /stats a second time).
  const gameTypes: any[] = Array.isArray((stats as any)?.gameTypes) ? (stats as any).gameTypes : [];

  const [selectedSession, setSelectedSession] = useState<any | null>(null);
  const [sessionDetailLoading, setSessionDetailLoading] = useState(false);

  const openSession = (sessionId: number) => {
    setSessionDetailLoading(true);
    setSelectedSession({ id: sessionId });
    fetch(`/api/practice/sessions/${sessionId}`)
      .then(r => r.json())
      .then(d => { setSelectedSession(d); setSessionDetailLoading(false); })
      .catch(() => setSessionDetailLoading(false));
  };

  const toggleGame = (key: string) => {
    if (expandedGame === key) { setExpandedGame(null); return; }
    setExpandedGame(key);
    if (gameSessionsCache[key]) return;
    setGameSessionsLoading(prev => ({ ...prev, [key]: true }));
    fetch(`/api/players/${playerId}/practice-sessions?gameTypeKey=${encodeURIComponent(key)}`)
      .then(r => r.json())
      .then(d => {
        setGameSessionsCache(prev => ({ ...prev, [key]: Array.isArray(d) ? d : [] }));
        setGameSessionsLoading(prev => ({ ...prev, [key]: false }));
      })
      .catch(() => setGameSessionsLoading(prev => ({ ...prev, [key]: false })));
  };

  const [checkouts, setCheckouts]           = useState<any[] | null>(null);
  const [checkoutsOpen, setCheckoutsOpen]   = useState(false);
  const [checkoutsLoading, setCheckoutsLoading] = useState(false);

  const loadCheckouts = () => {
    if (checkouts !== null) { setCheckoutsOpen(v => !v); return; }
    setCheckoutsOpen(true);
    setCheckoutsLoading(true);
    fetch(`/api/players/${playerId}/checkouts?minScore=80`)
      .then(r => r.json())
      .then(d => { setCheckouts(Array.isArray(d) ? d : []); setCheckoutsLoading(false); })
      .catch(() => { setCheckouts([]); setCheckoutsLoading(false); });
  };

  const [dartProfile, setDartProfile] = useState<any>(null);
  const [playerCurrency, setPlayerCurrency] = useState<any>(null);
  useEffect(() => {
    if (!playerId) return;
    // Reset every field this fetch populates before firing it — see the pins
    // effect above for why. Without this, switching players shows the old
    // player's practice stats, gamerscore, trophies, achievements, currency
    // and career journey until the new fetches resolve.
    setPracticeAgg(null);
    setPracticeSessions([]);
    setDartProfile(null);
    setGamerscore(null);
    setTourTrophies([]);
    setShadowAchs([]);
    setTourAchs([]);
    setPlayerCurrency(null);
    setCareerJourney([]);
    Promise.all([
      fetch(`/api/players/${playerId}/practice-stats`).then(r => r.json()),
      fetch(`/api/players/${playerId}/practice-sessions`).then(r => r.json()),
      fetch(`/api/players/${playerId}/dart-profile`).then(r => r.json()),
      fetch(`/api/players/${playerId}/gamerscore`).then(r => r.json()),
      fetch(`/api/tour/trophies/${playerId}`).then(r => r.json()),
      classicsQ != null ? fetch(`/api/players/${playerId}/shadow-achievements${classicsQ}`).then(r => r.json()) : Promise.resolve([]),
      classicsQ != null ? fetch(`/api/tour/achievements/${playerId}${classicsQ}`).then(r => r.json()) : Promise.resolve([]),
      fetch(`/api/card-clash/shop/currency/${playerId}`).then(r => r.json()).catch(() => null),
      fetch(`/api/players/${playerId}/career-journey`).then(r => r.json()).catch(() => null),
    ]).then(([practiceStats, sessions, dartProf, gScore, trophies, shadowA, tourA, currency, journey]) => {
      setPracticeAgg(practiceStats);
      setPracticeSessions(Array.isArray(sessions) ? sessions : []);
      setDartProfile(dartProf);
      setGamerscore(gScore);
      setTourTrophies(Array.isArray(trophies) ? trophies : []);
      setShadowAchs(Array.isArray(shadowA) ? shadowA : []);
      setTourAchs(Array.isArray(tourA) ? tourA : []);
      setPlayerCurrency(currency);
      setCareerJourney(Array.isArray(journey?.events) ? journey.events : []);
    }).catch(() => {});
  }, [playerId, classicsQ]);

  useEffect(() => {
    if (!playerId || classicsQ == null) return;
    setAchProgress([]);
    fetch(`/api/players/${playerId}/achievement-progress${classicsQ}`)
      .then(r => r.json())
      .then(d => setAchProgress(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, [playerId, classicsQ]);


  const [doublesTeam, setDoublesTeam] = useState<any | null>(null);
  useEffect(() => {
    if (!playerId) return;
    setDoublesTeam(null);
    fetch("/api/seasons/current?leagueType=doubles")
      .then(r => r.json())
      .then(season => {
        if (!season?.id) return null;
        return fetch(`/api/seasons/${season.id}/doubles/teams`).then(r => r.json());
      })
      .then(teams => {
        if (!Array.isArray(teams)) { setDoublesTeam(null); return; }
        const mine = teams.find((t: any) => t.players?.some((p: any) => p.id === Number(playerId)));
        setDoublesTeam(mine ?? null);
      })
      .catch(() => setDoublesTeam(null));
  }, [playerId]);

  // Shift Wars — a player's department team, if assigned (not season-scoped, so this
  // is a flat fetch of every team rather than the current-season lookup doubles uses).
  const [shiftWarsTeam, setShiftWarsTeam] = useState<any | null>(null);
  useEffect(() => {
    if (!playerId) return;
    setShiftWarsTeam(null);
    fetch("/api/shift-wars/teams")
      .then(r => r.ok ? r.json() : [])
      .then(teams => {
        if (!Array.isArray(teams)) { setShiftWarsTeam(null); return; }
        const mine = teams.find((t: any) => t.players?.some((p: any) => p.id === Number(playerId)));
        setShiftWarsTeam(mine ?? null);
      })
      .catch(() => setShiftWarsTeam(null));
  }, [playerId]);

  // Games this player actually threw in for their pairing / department.
  // Separate from the team's own record (which every member shares).
  const [teamEvents, setTeamEvents] = useState<any | null>(null);
  useEffect(() => {
    if (!playerId) return;
    setTeamEvents(null);
    fetch(`/api/players/${playerId}/team-events`)
      .then(r => r.ok ? r.json() : null)
      .then(setTeamEvents)
      .catch(() => setTeamEvents(null));
  }, [playerId]);

  // The rest of the app's game modes — previously invisible on this page
  // even though every one of them records real per-player data server-side.
  // Each fetch is caught independently so one missing/erroring mode never
  // blanks out the others.
  const [master501, setMaster501] = useState<any>(null);
  const [shadowStats, setShadowStats] = useState<any>(null);
  const [hauntRec, setHauntRec] = useState<{ won: number; lost: number } | null>(null);
  const [bossBattle, setBossBattle] = useState<{ defeated: string[]; stats?: Record<string, { bestSeconds: number | null; cleanSweep: boolean }> } | null>(null);
  const [boardCurseRecord, setBoardCurseRecord] = useState<{ wins: number; losses: number; bestStreak: number | null; bestVisits: number | null } | null>(null);
  const [cardClashStats, setCardClashStats] = useState<any>(null);
  const [tourRuns, setTourRuns] = useState<any[]>([]);
  useEffect(() => {
    if (!playerId) return;
    setMaster501(null);
    setShadowStats(null);
    setBossBattle(null);
    setBoardCurseRecord(null);
    setCardClashStats(null);
    setTourRuns([]);
    fetch(`/api/master501/progress/${playerId}`).then(r => r.ok ? r.json() : null).then(setMaster501).catch(() => setMaster501(null));
    fetch(`/api/players/${playerId}/shadow-bot-stats`).then(r => r.ok ? r.json() : null).then(setShadowStats).catch(() => setShadowStats(null));
    fetch(`/api/players/${playerId}/haunt-record`).then(r => r.ok ? r.json() : null).then(setHauntRec).catch(() => setHauntRec(null));
    fetch(`/api/boss-battles/progress/${playerId}`).then(r => r.ok ? r.json() : null).then(setBossBattle).catch(() => setBossBattle(null));
    if (!CARD_CLASH_BENCHED) fetch(`/api/card-clash/player/${playerId}/stats`).then(r => r.ok ? r.json() : null).then(setCardClashStats).catch(() => setCardClashStats(null));
    fetch(`/api/tour/runs/${playerId}`).then(r => r.ok ? r.json() : []).then(d => setTourRuns(Array.isArray(d) ? d : [])).catch(() => setTourRuns([]));
    Promise.all([
      fetch(`/api/board-curse/record/${playerId}/bot`).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(`/api/board-curse/record/${playerId}/local`).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(`/api/board-curse/best/${playerId}/X01`).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(`/api/board-curse/best/${playerId}/CRICKET`).then(r => r.ok ? r.json() : null).catch(() => null),
    ]).then(([bot, local, x01, cricket]) => {
      if (!bot && !local && !x01 && !cricket) { setBoardCurseRecord(null); return; }
      const visits = [x01?.bestVisits, cricket?.bestVisits].filter((v): v is number => typeof v === "number");
      const streaks = [x01?.bestStreak, cricket?.bestStreak].filter((v): v is number => typeof v === "number");
      setBoardCurseRecord({
        wins: (bot?.wins ?? 0) + (local?.wins ?? 0), losses: (bot?.losses ?? 0) + (local?.losses ?? 0),
        bestVisits: visits.length ? Math.min(...visits) : null,
        bestStreak: streaks.length ? Math.max(...streaks) : null,
      });
    });
  }, [playerId]);

  // Interaction-scoped state below (practice game breakdown, session detail,
  // high-checkouts list) is never fetched automatically by playerId — each
  // piece only loads when the viewer clicks into it. But none of it is keyed
  // by player either, so if a panel is left open while navigating from one
  // player to another, it keeps showing the PREVIOUS player's cached game
  // sessions / selected session / checkouts under the new player's page.
  // Clearing it on playerId change forces a fresh fetch next time it's opened.
  useEffect(() => {
    setExpandedGame(null);
    setGameSessionsCache({});
    setGameSessionsLoading({});
    setSelectedSession(null);
    setSessionDetailLoading(false);
    setCheckouts(null);
    setCheckoutsOpen(false);
    setCheckoutsLoading(false);
  }, [playerId]);

  const level = useLevel(playerId);
  // Achievement-grid derived data — hoisted above the early returns below and
  // memoized (this file otherwise has zero useMemo anywhere, despite ~1900
  // lines: these were previously plain consts recomputed on every render,
  // including every toggle of achTab/achFilter/showAllAch). None of this
  // depends on `stats`/`player`, only on shadowAchs/tourAchs/achProgress
  // (state, set once the achievement fetches resolve) and the three filter/
  // tab/toggle state values below — so it's safe to compute unconditionally
  // here, before `stats` is known to exist, without changing behavior.
  const normalizedBotAchs = useMemo(() => shadowAchs.map((a: any) => ({
    ...a,
    id: `bot_${a.key}`,
    isUnlocked: a.unlocked,
    currentProgress: a.currentValue,
    hidden: false,
    category: "Shadow Bot",
    _pinSystem: "shadow-bot",
  })), [shadowAchs]);
  const normalizedTourAchs = useMemo(() => tourAchs
    .map((a: any) => ({
      ...a,
      id: `tour_${a.key}`,
      isUnlocked: a.unlocked,
      unlockedAt: a.awardedAt,
      currentProgress: a.unlocked ? 1 : 0,
      criteriaValue: 1,
      progressPct: a.unlocked ? 100 : 0,
      hidden: false,
      rarity: a.gamerscore >= 100 ? "Legendary" : a.gamerscore >= 50 ? "Epic" : a.gamerscore >= 25 ? "Rare" : "Common",
      _pinSystem: "tour",
    })), [tourAchs]);

  // Same "core" system tag for both — M501 achievements live in the same
  // achievements table as league ones, just filtered client-side by key
  // prefix, and the pinned-achievements API only knows the two apart by key.
  const leagueAchs = useMemo(() => achProgress.filter((a: any) => !a.key?.startsWith("M501_")).map((a: any) => ({ ...a, _pinSystem: "core" })), [achProgress]);
  const m501Achs   = useMemo(() => achProgress.filter((a: any) =>  a.key?.startsWith("M501_")).map((a: any) => ({ ...a, _pinSystem: "core" })), [achProgress]);
  const achSourceMap: Record<string, any[]> = useMemo(() => ({
    all:    [...leagueAchs, ...m501Achs, ...normalizedBotAchs, ...normalizedTourAchs],
    league: leagueAchs,
    m501:   m501Achs,
    bot:    normalizedBotAchs,
    tour:   normalizedTourAchs,
  }), [leagueAchs, m501Achs, normalizedBotAchs, normalizedTourAchs]);
  const activeAchs = useMemo(() => achSourceMap[achTab] ?? achSourceMap.league, [achSourceMap, achTab]);

  /** The frozen Classics this player earned, rarest first: the profile shelf once the new achievements are live. */
  const classicsEarned = useMemo(() => {
    const R: Record<string, number> = { Mythic: 0, Legendary: 1, Epic: 2, Rare: 3, Common: 4 };
    return achSourceMap.all.filter((a: any) => a.isUnlocked)
      .sort((a: any, b: any) => (R[a.rarity] ?? 5) - (R[b.rarity] ?? 5) || String(b.unlockedAt ?? "").localeCompare(String(a.unlockedAt ?? "")));
  }, [achSourceMap]);
  const unlockedCount = useMemo(() => activeAchs.filter((a: any) => a.isUnlocked).length, [activeAchs]);
  const closeCount = useMemo(() => activeAchs.filter((a: any) => !a.isUnlocked && (a.progressPct ?? 0) >= 50).length, [activeAchs]);

  const filteredAch = useMemo(() => activeAchs.filter((a: any) => {
    if (achFilter === "unlocked") return a.isUnlocked;
    if (achFilter === "locked") return !a.isUnlocked && !a.hidden;
    if (achFilter === "close") return !a.isUnlocked && (a.progressPct ?? 0) >= 50;
    return true;
  }), [activeAchs, achFilter]);
  const displayedAch = useMemo(() => showAllAch ? filteredAch : filteredAch.slice(0, 18), [showAllAch, filteredAch]);

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="w-10 h-10 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#ff005c" }} />
      </div>
    );
  }
  if (!stats) return <div className="text-center py-20" style={{ color: "rgba(255,255,255,0.3)" }}>Player not found.</div>;

  const { player, seasonHistory, recentMatches } = stats;
  const identity = (stats as any).identity ?? {};
  const headToHead = (stats as any).headToHead ?? [];
  const isEliminated = player.status === "ELIMINATED";
  // The API now returns the canonical tier (same calcTier() thresholds used
  // by the leaderboard, season standings, doubles, etc. — see api-server's
  // lib/elo.ts). This fallback only matters for a moment right after
  // deploy, before the server has restarted with the new field; it mirrors
  // calcTier() exactly across the full 5-tier ladder.
  const fallbackTier =
    player.elo >= 1400 ? "Diamond" :
    player.elo >= 1250 ? "Platinum" :
    player.elo >= 1100 ? "Gold" :
    player.elo >= 950  ? "Silver" : "Bronze";
  const tier = (player as any).tier || fallbackTier;
  const tierColor = TIER_GLOW[tier] ?? "#ff005c";

  const totalGames = player.careerGamesPlayed ?? 0;
  const winRate = totalGames > 0 ? Math.round(((player.careerWins ?? 0) / totalGames) * 100) : 0;

  const isOwnProfile = !!user && user.playerId === playerId;
  const isPinned = (system: string, key: string) => pins.some(p => p.system === system && p.key === key);
  const togglePin = (system: string, key: string, display: { name: string; icon: string; rarity: string | null }) => {
    if (!isOwnProfile) return;
    const already = isPinned(system, key);
    if (!already && pins.length >= 5) return;
    const next = already
      ? pins.filter(p => !(p.system === system && p.key === key))
      : [...pins, { system, key, ...display }];
    setPins(next); // optimistic — reverted below if the save fails
    fetch(`/api/players/${playerId}/pinned-achievements`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ pins: next.map(p => ({ system: p.system, key: p.key })) }),
    }).catch(() => setPins(pins));
  };

  const streak = player.currentWinStreak ?? 0;
  const seasonWinPct = (player.seasonGamesPlayed ?? 0) > 0 ? Math.round(((player.seasonWins ?? 0) / Math.max(1, player.seasonGamesPlayed ?? 1)) * 100) : 0;
  const lossStreak = player.currentLossStreak ?? 0;
  const equippedNameStyle = cosmeticsCatalog.find(c => c.id === (player as any).equippedNameStyleId);
  // Banner is the one cosmetic slot this page actually has room for — there's
  // no avatar square here (unlike account.tsx) for FRAME/PROFILE_ICON to sit
  // on. Only applied when NOT eliminated, same reasoning as the name style
  // below: elimination's red treatment is real game state a cosmetic should
  // never paper over.
  const equippedBanner = cosmeticsCatalog.find(c => c.id === (player as any).equippedBannerId);
  const equippedTaglineStyle = cosmeticsCatalog.find(c => c.id === (player as any).equippedTaglineStyleId);
  // PLAYER_CARD_FINISH cosmetic — a texture overlay layered on top of the
  // hero block, independent of whatever BANNER is equipped underneath.
  // Same "not while eliminated" reasoning as the banner/name style above.
  const equippedFinishCosmetic = cosmeticsCatalog.find(c => c.id === (player as any).equippedPlayerCardFinishId);
  const finish = isEliminated ? null : playerCardFinish(equippedFinishCosmetic);
  // TROPHY_CASE_STYLE cosmetic — a skin for the shared <TrophyCase> strip below.
  const equippedTrophyCaseStyle = cosmeticsCatalog.find(c => c.id === (player as any).equippedTrophyCaseStyleId);

  return (
    <>
    <div className={`pm-page space-y-5 pb-8 ${profileTheme.theme !== "match-night" ? `pf-themed pf-theme-${profileTheme.theme}` : ""}`}>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Link href="/players" className="inline-flex items-center gap-1.5 text-xs hover:underline whitespace-nowrap"
          style={{ color: "rgba(255,255,255,0.3)" }}>
          <ArrowLeft className="w-3 h-3" /> All Players
        </Link>
        <div className="flex items-center gap-2 flex-wrap justify-end [&>a]:whitespace-nowrap">
        <Link href={user && user.playerId !== playerId ? `/compare/${user.playerId}/${playerId}` : `/compare/${playerId}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-opacity hover:opacity-75"
          style={{ background: "rgba(255,210,74,0.1)", border: "1px solid rgba(255,210,74,0.3)", color: "#ffd24a", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
          <Swords className="w-3.5 h-3.5" /> {user && user.playerId !== playerId ? "Compare with me" : "Compare"}
        </Link>
        {scoutingOn && (
          <Link href={`/players/${playerId}/scouting`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-opacity hover:opacity-75"
            style={{ background: "rgba(34,211,238,0.1)", border: "1px solid rgba(34,211,238,0.3)", color: "#22d3ee", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
            <Fingerprint className="w-3.5 h-3.5" /> Scout
          </Link>
        )}
        {user && user.playerId !== playerId && (
          <Link href={`/account?dm=${playerId}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-opacity hover:opacity-75"
            style={{ background: "rgba(255,0,92,0.1)", border: "1px solid rgba(255,0,92,0.28)",
              color: "#ff005c", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
            <MessageSquare className="w-3.5 h-3.5" /> Message
          </Link>
        )}
        </div>
      </div>

      {/* ══ HERO ══ */}
      <div className="relative overflow-hidden"
        style={{
          borderRadius: 24,
          border: `1px solid ${isEliminated ? "rgba(255,0,92,0.35)" : `${tierColor}44`}`,
          background: isEliminated
            ? "linear-gradient(160deg, #2a0b16 0%, #12080e 45%, #06060b 100%)"
            : `linear-gradient(160deg, ${tierColor}2e 0%, #14102a 42%, #06060b 100%)`,
          boxShadow: `0 20px 50px rgba(0,0,0,.55), 0 0 50px ${isEliminated ? "rgba(255,0,92,0.12)" : `${tierColor}14`}`,
          ...(isEliminated ? {} : bannerCSS(equippedBanner)),
        }}>
        <Glow x="85%" y="12%" color={isEliminated ? "#ff005c" : tierColor} size={460} opacity={0.32} />
        <Glow x="5%" y="65%" color="#a855f7" size={420} opacity={0.3} />
        <Glow x="80%" y="105%" color="#ff005c" size={360} opacity={0.16} />
        <DartboardBackdrop size={520} opacity={0.07} style={{ right: -190, top: -70, transform: "rotate(8deg)" }} />
        <div className="absolute inset-0 pointer-events-none" style={{ opacity: 0.05, background: "repeating-linear-gradient(115deg,#fff 0 1px,transparent 1px 12px)" }} />

        {/* PLAYER_CARD_FINISH overlay — above the banner/backdrop, below the content. */}
        {finish && (
          <div
            className={`absolute inset-0 pointer-events-none ${finish.key === "holo" || finish.key === "prismatic" ? "player-card-finish-shimmer" : ""}`}
            style={{
              zIndex: 0,
              ...(finish.key === "matte" ? {
                background: `radial-gradient(circle at 50% 30%, transparent 40%, ${finish.color}33 100%)`,
                mixBlendMode: "multiply",
              } : finish.key === "foil" ? {
                backgroundImage: `linear-gradient(115deg, transparent 25%, ${finish.color}40 40%, ${finish.color}80 48%, ${finish.color}40 56%, transparent 70%)`,
              } : finish.key === "holo" ? {
                backgroundImage: `linear-gradient(100deg, transparent 15%, ${finish.color}55 35%, #ffffff77 45%, ${finish.color}55 55%, transparent 85%)`,
              } : {
                backgroundImage: `linear-gradient(100deg, transparent 5%, #ff005c40 22%, #ffd24a40 39%, #22c55e40 56%, #38bdf840 73%, #a78bfa40 90%, transparent 100%)`,
              }),
            }}
          />
        )}

        <div className="relative p-5 md:p-7 flex flex-col gap-4" style={{ zIndex: 1 }}>
          {/* Badges */}
          <div className="flex items-center gap-2 flex-wrap">
            <TierBadge tier={tier} />
            {level.d && <LevelChip d={level.d} />}
            {identity.archetype && <span className="pm-chip" style={{ color: "#e4e0f0", background: "rgba(0,0,0,.25)", borderColor: "rgba(255,255,255,.28)" }}>{identity.archetype}</span>}
            {identity.aura && <span className="pm-chip" style={{ color: "#d6fbff", borderColor: "rgba(143,240,255,.6)", background: "linear-gradient(90deg, rgba(143,240,255,.25), rgba(143,240,255,.06))", boxShadow: "0 0 12px rgba(143,240,255,.3)" }}>{identity.aura}</span>}
            {isEliminated && (
              <span className="pm-chip animate-pulse" style={{ color: "#ff5c8a", borderColor: "rgba(255,0,92,0.5)", background: "rgba(255,0,92,0.14)" }}>
                <Skull className="w-3 h-3" />Eliminated
              </span>
            )}
          </div>

          {/* Avatar + name */}
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0" style={{ width: 96, height: 96 }}>
              <div className="absolute pointer-events-none" style={{ inset: -8, borderRadius: "50%", background: `conic-gradient(from 0deg, transparent, ${tierColor}99, transparent 30%, #c4b5fd99, transparent 65%)`, filter: "blur(6px)" }} />
              <div className="relative w-full h-full rounded-full" style={{ padding: 4, background: isEliminated ? "conic-gradient(from 200deg,#ff005c,#7a0f2e,#ff005c)" : `conic-gradient(from 200deg, ${tierColor}, #c4b5fd, ${tierColor}, #ffffff, ${tierColor})` }}>
                <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center" style={{ background: "radial-gradient(circle at 35% 30%, #2f2850, #0f0d18)" }}>
                  {(player as any).avatarUpdatedAt
                    ? <img src={`/api/players/${player.id}/avatar-image?v=${encodeURIComponent((player as any).avatarUpdatedAt)}`} alt="" className="w-full h-full object-cover" />
                    : <span className="pm-chrome" style={{ fontFamily: "Oswald, sans-serif", fontSize: 42, fontWeight: 700 }}>{player.name.slice(0, 1).toUpperCase()}</span>}
                </div>
              </div>
              {(stats as any).rank && (
                <div className="absolute flex items-center justify-center" style={{ right: -6, bottom: -2, width: 36, height: 36, borderRadius: "50%", background: "linear-gradient(180deg,#ffe58a,#d99a00)", color: "#1a1200", fontFamily: "Oswald, sans-serif", fontSize: 14, border: "2px solid #0c0a12", boxShadow: "0 0 12px rgba(255,210,74,.6)" }}>
                  #{(stats as any).rank}
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              {identity.title && (
                <div className="pm-metal" style={{ fontFamily: "Oswald, sans-serif", fontStyle: "italic", fontSize: 17 }}>“{identity.title}”</div>
              )}
              <h1 className={`uppercase leading-none ${!isEliminated ? nameStyleClassName(equippedNameStyle) : ""} ${!isEliminated && !equippedNameStyle ? "pm-chrome" : ""}`}
                style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "clamp(2.4rem, 11vw, 4.6rem)", letterSpacing: "0.02em",
                  overflowWrap: "anywhere",
                  ...(isEliminated ? { color: "#ff005c", textShadow: "0 0 40px rgba(255,0,92,0.5)" } : { filter: "drop-shadow(0 4px 10px rgba(0,0,0,.6))" }),
                  // An eliminated player's red treatment communicates real game state — a cosmetic never overrides it.
                  ...(isEliminated ? {} : nameStyleCSS(equippedNameStyle)) }}>
                {player.name}
              </h1>
              <div className="mt-1.5 empty:hidden flex gap-1.5"><GafferArmband playerId={playerId} size="lg" /><WantedChip playerId={playerId} size="lg" /><LateJoinerTag playerId={playerId} /></div>
              {(player as any).tagline && (
                <div className="mt-1" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.85rem",
                  letterSpacing: "0.06em", fontStyle: "italic", opacity: 0.9,
                  color: isEliminated ? "#ff005c" : tierColor, ...(isEliminated ? {} : taglineStyleCSS(equippedTaglineStyle)) }}>
                  "{(player as any).tagline}"
                </div>
              )}
              {identity.prestige && (
                <div className="mt-2"><span className="pm-chip" style={{ color: "#ffd24a", borderColor: "rgba(255,210,74,0.4)", background: "rgba(255,210,74,0.08)" }}>★ {identity.prestige}</span></div>
              )}
            </div>
          </div>

          <FormStrip matches={recentMatches ?? []} playerId={player.id} />

          {/* Points and ELO plaques */}
          <div className="grid grid-cols-2 gap-2.5">
            {([
              { label: "Points", value: player.points, color: "#ff5c93", bg: "linear-gradient(180deg,#2a0f1d,#12080f)", sub: `Season ${player.seasonWins ?? 0}–${player.seasonLosses ?? 0}` },
              { label: "ELO", value: player.elo, color: "#7fb4ff", bg: "linear-gradient(180deg,#0e1830,#080b14)", sub: `Peak ${player.careerPeakElo ?? player.elo}` },
            ]).map(p => (
              <div key={p.label} style={{ padding: 1, borderRadius: 16, background: `linear-gradient(140deg, ${p.color}, ${p.color}26 50%, ${p.color})` }}>
                <div style={{ borderRadius: 15, padding: "12px 14px", background: p.bg }}>
                  <span className="pm-lab">{p.label}</span>
                  <BigStat value={p.value} label="" color={p.color} />
                  <div style={{ fontSize: 11.5, color: "#a9a4bd", marginTop: 2 }}>{p.sub}</div>
                </div>
              </div>
            ))}
          </div>
          {((v2Live ? v2Score : gamerscore?.total) || playerCurrency) && (
            <div className="flex gap-2 flex-wrap">
              {v2Live ? (v2Score ? <Link href={`/achievements?player=${playerId}`} className="pm-chip" style={{ color: "#ffe9a3", borderColor: "rgba(255,210,74,.45)", background: "rgba(255,210,74,.08)" }}>{v2Score.toLocaleString("en-GB")} achievement pts</Link> : null)
                : gamerscore?.total ? <span className="pm-chip" style={{ color: "#ffe9a3", borderColor: "rgba(255,210,74,.45)", background: "rgba(255,210,74,.08)" }}>Gamerscore {gamerscore.total.toLocaleString("en-GB")}G</span> : null}
              {playerCurrency && <span className="pm-chip" style={{ color: "#a5f3ff", borderColor: "rgba(0,217,255,.4)", background: "rgba(0,217,255,.08)" }}>{(playerCurrency.cardPoints ?? 0).toLocaleString("en-GB")} coins</span>}
            </div>
          )}

          {/* Streak and nemesis */}
          {(streak >= 3 || lossStreak >= 3 || nemesis) && (
            <div className="flex gap-2 flex-wrap">
              {streak >= 3 && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-2xl" style={{ background: "linear-gradient(90deg, rgba(255,92,147,.3), rgba(255,92,147,.05))", border: "1px solid rgba(255,92,147,.5)", boxShadow: "0 0 16px rgba(255,92,147,.18)", color: "#ffd0df", fontFamily: "Oswald, sans-serif", fontSize: 13, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                  <Flame className="w-4 h-4 streak-fire" style={{ color: "#ff7aa6" }} />{streak}-win streak
                </div>
              )}
              {lossStreak >= 3 && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-2xl" style={{ background: "linear-gradient(90deg, rgba(255,107,107,.2), rgba(255,107,107,.04))", border: "1px solid rgba(255,107,107,.4)", color: "#ffc2c2", fontFamily: "Oswald, sans-serif", fontSize: 13, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                  <Skull className="w-3.5 h-3.5" />{lossStreak}-loss cold run
                </div>
              )}
              {nemesis && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-2xl" title={`${nemesis.winsAgainst}W–${nemesis.losses}L in this rivalry`}
                  style={{ background: "linear-gradient(90deg, rgba(196,181,253,.28), rgba(196,181,253,.05))", border: "1px solid rgba(196,181,253,.5)", color: "#e7e0ff", fontFamily: "Oswald, sans-serif", fontSize: 13, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                  <Swords className="w-3.5 h-3.5" style={{ color: "#c4b5fd" }} />Nemesis: {nemesis.playerName} ({nemesis.losses}L)
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div id="pf-tabs-mark" style={{ scrollMarginTop: 64 }} />
      <nav className="pf-tabs" aria-label="Profile sections">
        {PROFILE_TABS.map(t => (
          <button key={t.id} type="button" className={tab === t.id ? "on" : ""} aria-pressed={tab === t.id} onClick={() => pickTab(t.id)}>{t.label}</button>
        ))}
      </nav>

      {tab === "overview" && (<>
      {extras.data && <LastNight latest={extras.data.latest} />}
      <WrappedLauncher playerId={player.id} own={isOwnProfile} name={player.name} />
      {extras.data && <Showcase playerId={player.id} items={extras.data.showcase as any} own={isOwnProfile} onChanged={extras.reload} />}
      <RivalStrip playerId={player.id} />
      {!isOwnProfile && <PlayOnlineCard opp={player.id} oppName={player.name} title={`Challenge ${player.name} online`} />}
      <ProfileLevel playerId={player.id} own={isOwnProfile} data={level} />
      <SeasonAwardsShelf playerId={player.id} />
      <PlayerCard playerId={player.id} tier={tier} elo={player.elo} title={identity.title ?? null}
        avatarUrl={(player as any).avatarUpdatedAt ? `/api/players/${player.id}/avatar-image?v=${encodeURIComponent((player as any).avatarUpdatedAt)}` : null} />
      {extras.data && extras.data.bests.length > 0 && (<div>
        <Chapter title="Personal bests" id="pm-bests" accent="#ffd24a" aside={<span className="pm-chip">Tap for the match</span>} />
        <PersonalBests bests={extras.data.bests} />
      </div>)}
      {extras.data && (<div>
        <Chapter title="Signature finish" id="pm-signature" accent="#00d9ff" />
        <SignatureFinish s={extras.data.signature} />
      </div>)}
      {isOwnProfile && <ThemePicker playerId={player.id} equipped={profileTheme.theme} themes={profileTheme.themes} onPicked={profileTheme.setLocal} />}
      <DartsLocker playerId={player.id} setup={(player as any).dartsSetup ?? null} editable={isOwnProfile} />

      <ClubhouseDoor playerId={playerId} />
      </>)}
      {tab === "trophies" && (<>
      <HonoursCabinet playerId={playerId} />
      <ShowdownShelf playerId={playerId} />
      <TournamentTrophies playerId={playerId} />
      <Master501Shelf playerId={playerId} />
      <BossShelf playerId={playerId} />

      </>)}
      {tab === "modes" && (<>
      {/* ══ GAME MODES ══ */}
      {/* One tile per mode instead of a full-width card each — same colors
          the Hub uses for these modes (dashboard.tsx's GAME_MODES), so a
          mode reads the same everywhere in the app. Always shown, even with
          no data yet, so this page stays the full picture of a player
          whether you're looking at yourself or someone else. */}
      <div>
        <Chapter title="Game modes" id="pm-modes" accent="#3ee0b4" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          <ModeTile href="/master501" icon={<Zap className="w-3.5 h-3.5" />} accent="#00c8a0" label="Master-501">
            {master501 ? `Tier ${master501.currentTier} · Round ${master501.currentRound}` : "Not started"}
          </ModeTile>
          <ModeTile href={`/shadow-bot/${playerId}`} icon={<CircuitBoard className="w-3.5 h-3.5" />} accent="#00e5a0" label="Shadow Bot">
            {shadowStats?.locked === false || (shadowStats && !shadowStats.locked)
              ? `${shadowStats.totalMatches ?? 0} matches · ${shadowStats.matchWinRate ?? 0}% win`
              : shadowStats?.locked ? "Locked — keep practicing" : "Not started"}
            {hauntRec && hauntRec.won + hauntRec.lost > 0 && <span style={{ display: "block", color: "#c4b5fd" }}>👻 Hauntings {hauntRec.won}-{hauntRec.lost}</span>}
          </ModeTile>
          {!CARD_CLASH_BENCHED && <ModeTile href="/card-clash" icon={<Layers className="w-3.5 h-3.5" />} accent="#f97316" label="Card Clash">
            {cardClashStats ? `${cardClashStats.cardsOwned} cards · ${cardClashStats.wins}-${cardClashStats.losses}` : "Not started"}
          </ModeTile>}
          <ModeTile href={doublesTeam ? `/seasons/${doublesTeam.seasonId}?tab=doubles` : "/leaderboard?mode=doubles"} icon={<Users className="w-3.5 h-3.5" />} accent="#0066ff" label="Doubles Event">
            {doublesTeam ? `${doublesTeam.wins}-${doublesTeam.losses} · ${doublesTeam.points}pts${doublesTeam.isEliminated ? " · Eliminated" : ""}` : "No team this season"}
          </ModeTile>
          <ModeTile href="/leaderboard?mode=shiftwars" icon={<Building2 className="w-3.5 h-3.5" />} accent="#22c55e" label="Shift Wars">
            {shiftWarsTeam ? `${shiftWarsTeam.wins}-${shiftWarsTeam.losses} · ${shiftWarsTeam.points}pts` : "Unassigned"}
          </ModeTile>
          {showdownRec?.enabled && (
            <ModeTile href="/showdown" icon={<Swords className="w-3.5 h-3.5" />} accent="#ff005c" label="Showdown">
              {showdownRec.played ? `${showdownRec.wins ?? 0}-${showdownRec.losses ?? 0} · ${showdownRec.titles?.length ?? 0} won` : "Not in one yet"}
            </ModeTile>
          )}
          <ModeTile href="/boss-battle" icon={<Skull className="w-3.5 h-3.5" />} accent="#ef4444" label="Boss Battle">
            {bossBattle ? (() => {
              const medals = BOSSES.reduce((total, boss) => {
                const stat = bossBattle.stats?.[boss.id];
                return total + Number(bossBattle.defeated?.includes(boss.id)) + Number(stat?.cleanSweep === true) + Number(stat?.bestSeconds != null && stat.bestSeconds <= boss.masterySeconds);
              }, 0);
              return `${bossBattle.defeated?.length ?? 0}/${BOSSES.length} bosses · ${medals}/${BOSSES.length * 3} mastery`;
            })() : "Not started"}
          </ModeTile>
          <ModeTile href="/board-curse" icon={<Ghost className="w-3.5 h-3.5" />} accent="#8b5cf6" label="Board Curse">
            {boardCurseRecord ? `${boardCurseRecord.wins}-${boardCurseRecord.losses} · streak ${boardCurseRecord.bestStreak ?? "—"} · best ${boardCurseRecord.bestVisits ?? "—"} visits` : "Not started"}
          </ModeTile>
        </div>
      </div>

      {/* ══ TEAM EVENTS — YOUR GAMES ══ */}
      {teamEvents && (teamEvents.doubles?.played > 0 || teamEvents.shift_wars?.played > 0) && (
        <div>
          <Chapter title="Team events — your games" id="pm-team-events" accent="#38bdf8" />
          <PmCard accent="#38bdf8" className="p-4">
            <div className="team-events-grid">
              {([["doubles", "Doubles", "#0066ff"], ["shift_wars", "Shift Wars", "#22c55e"]] as const).map(([k, label, c]) => {
                const l = teamEvents[k];
                return (
                  <div key={k} className="team-events-tile" style={{ borderColor: `${c}40` }}>
                    <div className="k" style={{ color: c }}>{label}</div>
                    <div className="v">{l.won}<span style={{ color: "rgba(255,255,255,0.35)", fontSize: "1rem" }}>–{l.lost}</span></div>
                    <div className="s">{l.played ? `${l.played} played · ${l.winPct}% won` : "No games yet"}</div>
                  </div>
                );
              })}
            </div>
            {Array.isArray(teamEvents.recent) && teamEvents.recent.length > 0 && (
              <div className="team-events-list">
                {teamEvents.recent.map((g: any, i: number) => (
                  <div key={i} className="team-events-row">
                    <span className={g.won ? "res w" : "res l"}>{g.won ? "W" : "L"}</span>
                    <span className="who">{g.teamName ?? (g.competition === "doubles" ? "Doubles" : "Shift Wars")}{g.partners ? ` · with ${g.partners}` : " · alone"}</span>
                    <span className="tag">{g.competition === "doubles" ? "Doubles" : "Shift Wars"}{g.playedAt ? ` · ${new Date(g.playedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs mt-3" style={{ color: "rgba(255,255,255,0.35)" }}>
              Only games you threw in. Team totals stay on the team tables.
            </p>
          </PmCard>
        </div>
      )}

      </>)}
      {tab === "overview" && (<>
      {/* ══ ELO JOURNEY ══ */}
      {recentMatches && recentMatches.length >= 2 && (
        <div>
          <Chapter title="ELO journey" id="pm-elo" accent="#7fb4ff" />
          <PmCard accent="#7fb4ff" className="p-4">
            <EloSparkline currentElo={player.elo} matches={recentMatches} playerId={player.id} />
          </PmCard>
        </div>
      )}

      {/* ══ SEASON STATS ══ */}
      <StatPanel
        title="This season"
        id="pm-season"
        accent="#4ade80"
        cols={[3, 6]}
        stats={[
          { label: "Wins",     value: player.seasonWins ?? 0,   accent: "#4ade80", viz: <Bar value={(player.seasonWins ?? 0) / Math.max(1, player.seasonGamesPlayed ?? 0)} color="#4ade80" /> },
          { label: "Losses",   value: player.seasonLosses ?? 0, accent: "#ff6b6b", viz: <Bar value={(player.seasonLosses ?? 0) / Math.max(1, player.seasonGamesPlayed ?? 0)} color="#ff6b6b" /> },
          { label: "Played",   value: player.seasonGamesPlayed ?? 0, viz: <Dots count={player.seasonGamesPlayed ?? 0} color="#e4e0f0" /> },
          { label: "Win %",    value: seasonWinPct, suffix: "%", accent: "#ffd24a", viz: <Ring value={seasonWinPct / 100} color="#ffd24a" /> },
          { label: "W-Streak", value: streak,     accent: "#4ade80", viz: <Dots count={streak} color="#4ade80" /> },
          { label: "L-Streak", value: lossStreak, accent: "#ff6b6b", viz: <Dots count={lossStreak} color="#ff6b6b" /> },
        ]}
      />

      </>)}
      {tab === "stats" && (<>
      {/* ══ CAREER STATS ══ */}
      <StatPanel
        title="Career"
        id="pm-career"
        accent="#7fb4ff"
        cols={[4, 8]}
        stats={[
          { label: "Wins",       value: player.careerWins ?? 0,   accent: "#4ade80", viz: <Bar value={(player.careerWins ?? 0) / Math.max(1, totalGames)} color="#4ade80" /> },
          { label: "Losses",     value: player.careerLosses ?? 0, accent: "#ff6b6b", viz: <Bar value={(player.careerLosses ?? 0) / Math.max(1, totalGames)} color="#ff6b6b" /> },
          { label: "Played",     value: totalGames },
          { label: "Win %",      value: winRate, suffix: "%", accent: "#ffd24a", viz: <Ring value={winRate / 100} color="#ffd24a" /> },
          { label: "Peak ELO",   value: player.careerPeakElo ?? player.elo, accent: "#7fb4ff" },
          { label: "Career Pts", value: player.careerPoints ?? 0, accent: (player.careerPoints ?? 0) >= 0 ? "#ff5c93" : "#ff6b6b" },
          { label: "Gamerscore", value: gamerscore?.total ?? 0, suffix: "G", accent: "#ffd24a" },
          { label: "Best CO",    value: (practiceAgg as any)?.highest_checkout > 0 ? (practiceAgg as any).highest_checkout : null, accent: "#ffd24a", placeholder: "—" },
        ]}
      />

      </>)}
      {tab === "history" && (<>
      <WrappedLauncher playerId={player.id} own={isOwnProfile} name={player.name} />
      {/* ══ CAREER JOURNEY ══ */}
      {careerJourney.length > 0 && (
        <CollapsibleSection
          title="Career journey"
          icon={<Sparkles className="w-4 h-4" />}
          open={openCareerJourney}
          onToggle={() => setOpenCareerJourney(v => !v)}
          badge={String(careerJourney.length)}
          accentColor="#a78bfa"
        >
          <div className="px-4 py-3">
            {careerJourney.map((ev, idx) => {
              const rc = ev.type === "achievement"
                ? (RARITY_COLORS[ev.rarity] ?? RARITY_COLORS.Common)
                : ev.type === "champion" ? { color: "#ffd24a", glow: "rgba(255,210,74,0.4)", bg: "rgba(255,210,74,0.08)" }
                : ev.type === "tier" ? { color: "#0066ff", glow: "rgba(0,102,255,0.3)", bg: "rgba(0,102,255,0.07)" }
                : ev.type === "peak_elo" ? { color: "#22c55e", glow: "rgba(34,197,94,0.3)", bg: "rgba(34,197,94,0.07)" }
                : ev.type === "milestone" ? { color: "#00d9ff", glow: "rgba(0,217,255,0.3)", bg: "rgba(0,217,255,0.07)" }
                : { color: "#a78bfa", glow: "rgba(167,139,250,0.3)", bg: "rgba(167,139,250,0.07)" };
              const isLast = idx === careerJourney.length - 1;
              let dateLabel = "—";
              try { dateLabel = format(new Date(ev.date), "d MMM yyyy"); } catch { /* keep fallback */ }
              return (
                <div key={idx} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-sm"
                      style={{ background: rc.bg, border: `1px solid ${rc.color}55`, boxShadow: `0 0 10px ${rc.glow}` }}>
                      {ev.icon ?? "•"}
                    </div>
                    {!isLast && <div className="w-px flex-1" style={{ background: "rgba(255,255,255,0.08)", minHeight: "1rem" }} />}
                  </div>
                  <div className="pb-4 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {ev.type === "achievement" && ev.achievementKey ? (
                        <Link href={`/achievements/core/${ev.achievementKey}`}
                          className="font-bold text-sm hover:underline"
                          style={{ fontFamily: "Oswald, sans-serif", color: rc.color }}>
                          {ev.title}
                        </Link>
                      ) : (
                        <span className="font-bold text-sm" style={{ fontFamily: "Oswald, sans-serif", color: rc.color }}>
                          {ev.title}
                        </span>
                      )}
                      {ev.rarity && (
                        <span className="text-[0.6rem] px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider"
                          style={{ background: rc.bg, color: rc.color, border: `1px solid ${rc.color}44` }}>
                          {ev.rarity}
                        </span>
                      )}
                    </div>
                    {ev.description && (
                      <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>{ev.description}</div>
                    )}
                    <div className="text-xs mt-0.5 tabular-nums" style={{ color: "rgba(255,255,255,0.2)" }}>{dateLabel}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </CollapsibleSection>
      )}

      </>)}
      {tab === "stats" && (<>
      {/* ══ ACTIVITY HEATMAP ══ */}
      {activity && activity.totalMatches > 0 && (
        <CollapsibleSection
          title="Activity"
          icon={<Calendar className="w-4 h-4" />}
          open={openActivity}
          onToggle={() => setOpenActivity(v => !v)}
          badge={`${activity.totalMatches} in the last year`}
          accentColor="#00e5a0"
        >
          <div className="px-4 py-3">
            <ActivityHeatmap days={activity.days} />
          </div>
        </CollapsibleSection>
      )}

      <DartMap playerId={playerId} own={isOwnProfile} />
      <AimCard playerId={playerId} own={isOwnProfile} />

      {/* ══ HIGH CHECKOUTS ══ */}
      {((practiceAgg as any)?.highest_checkout > 0) && (
        <div className="pm-card" style={{ ["--pm-acc" as string]: "#ffd24a" } as CSSProperties}>
          <button
            onClick={loadCheckouts}
            className="w-full flex items-center justify-between px-4 py-3 transition-all hover:bg-white/[0.03]"
            style={{ borderBottom: checkoutsOpen ? "1px solid rgba(255,255,255,0.07)" : undefined }}
          >
            <div className="flex items-center gap-2.5">
              <span style={{ color: "#ff005c", fontSize: "1.1rem" }}>🎯</span>
              <span className="font-black uppercase text-sm tracking-wider" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.75)" }}>
                High Checkouts
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full font-bold" style={{ background: "rgba(255,0,92,0.12)", color: "#ff005c", border: "1px solid rgba(255,0,92,0.25)" }}>
                80+
              </span>
              {checkouts !== null && (
                <span className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>
                  {checkouts.length} recorded
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.5rem", color: "#ff005c" }}>
                {(practiceAgg as any).highest_checkout}
              </span>
              <ChevronDown className="w-4 h-4 transition-transform" style={{ color: "rgba(255,255,255,0.3)", transform: checkoutsOpen ? "rotate(180deg)" : undefined }} />
            </div>
          </button>

          {checkoutsOpen && (
            <div>
              {checkoutsLoading ? (
                <div className="px-4 py-8 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>Loading…</div>
              ) : checkouts && checkouts.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No 80+ checkouts recorded yet.</div>
              ) : checkouts && (
                <div>
                  <div className="grid grid-cols-12 px-4 py-1.5 text-xs font-bold uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.18)", fontFamily: "Oswald, sans-serif", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <div className="col-span-2 text-center">#</div>
                    <div className="col-span-3 text-center">Score</div>
                    <div className="col-span-4">Game</div>
                    <div className="col-span-3 text-right">Date</div>
                  </div>
                  {checkouts.map((co: any, idx: number) => {
                    const score = Number(co.checkout_score);
                    const scoreColor = score >= 160 ? "#ff005c" : score >= 100 ? "#ffd24a" : score >= 80 ? "#00e5a0" : "rgba(255,255,255,0.55)";
                    const date = co.created_at ? new Date(co.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—";
                    const isFirst = idx === 0;
                    return (
                      <div key={idx} className="grid grid-cols-12 items-center px-4 py-2.5 transition-colors hover:bg-white/[0.02]"
                        style={{ borderBottom: "1px solid rgba(255,255,255,0.035)", background: isFirst ? "rgba(255,0,92,0.04)" : undefined }}>
                        <div className="col-span-2 text-center">
                          {isFirst
                            ? <span className="text-base">🥇</span>
                            : <span className="text-xs tabular-nums font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)" }}>{idx + 1}</span>
                          }
                        </div>
                        <div className="col-span-3 text-center">
                          <span className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: isFirst ? "1.6rem" : "1.25rem", color: scoreColor, textShadow: isFirst ? `0 0 12px ${scoreColor}60` : undefined, lineHeight: 1 }}>
                            {score}
                          </span>
                        </div>
                        <div className="col-span-4 truncate text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>
                          {co.game_type_name ?? "—"}
                        </div>
                        <div className="col-span-3 text-right text-xs tabular-nums" style={{ color: "rgba(255,255,255,0.25)" }}>
                          {date}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      </>)}
      {tab === "matches" && (<>
      {/* ══ RECENT MATCHES + H2H ══ */}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent matches */}
        <div className="min-w-0">
          <Chapter title="Recent matches" id="pm-matches" accent="#4ade80" aside={<span className="pm-chip">Last {Math.min(8, recentMatches?.length ?? 0)}</span>} />
          <PmCard accent="#4ade80">
          <div>
            {recentMatches?.slice(0, 8).map((m: any) => {
              const isWin = m.isWin !== undefined ? m.isWin : m.winnerId === player.id;
              const opponent = isWin ? m.loserName : m.winnerName;
              return (
                <div key={m.id} className="pm-row relative" style={{ background: `linear-gradient(90deg, ${isWin ? "rgba(74,222,128,.08)" : "rgba(255,107,107,.08)"}, transparent 45%)` }}>
                  <i className="absolute left-0 rounded" style={{ top: 10, bottom: 10, width: 3, background: isWin ? "#4ade80" : "#ff6b6b", boxShadow: `0 0 10px ${isWin ? "#4ade80" : "#ff6b6b"}` }} />
                  <div className="shrink-0 flex items-center justify-center" style={{ width: 46, height: 46, borderRadius: 13, fontFamily: "Oswald, sans-serif", fontSize: 12, letterSpacing: "0.12em", color: "#fff",
                    background: `radial-gradient(circle at 30% 20%, ${isWin ? "rgba(74,222,128,.4)" : "rgba(255,107,107,.4)"}, ${isWin ? "rgba(74,222,128,.08)" : "rgba(255,107,107,.08)"})`,
                    border: `1px solid ${isWin ? "rgba(74,222,128,.55)" : "rgba(255,107,107,.55)"}`, textShadow: `0 0 8px ${isWin ? "#4ade80" : "#ff6b6b"}` }}>
                    {isWin ? "WIN" : "LOSS"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate" style={{ fontFamily: "Oswald, sans-serif", fontSize: 16, letterSpacing: "0.03em" }}>vs {opponent}</span>
                      {m.isTeamMatch && <span className="pm-chip shrink-0" style={{ minHeight: 18, padding: "0 6px", fontSize: 9, color: "#7ff5d3", borderColor: "rgba(62,224,180,.4)", background: "rgba(62,224,180,.12)" }}>Team</span>}
                    </div>
                    <div className="truncate" style={{ fontSize: 12, color: "#a9a4bd", marginTop: 2 }}>
                      {m.gameType ? `${readableGameType(m.gameType)} · ` : ""}{format(new Date(m.playedAt), "d MMM yy")}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {m.stake > 0 && (
                      <div className="pm-num" style={{ fontSize: 18, color: isWin ? "#4ade80" : "#ff6b6b", textShadow: `0 0 10px ${isWin ? "rgba(74,222,128,.4)" : "rgba(255,107,107,.4)"}` }}>
                        {isWin ? "+" : "−"}{m.stake} pts
                      </div>
                    )}
                    <div style={{ fontSize: 11, color: "#9cc6ff", marginTop: 2 }}>
                      {isWin ? "+" : "−"}{m.eloChange} ELO
                    </div>
                  </div>
                  <MatchLink id={m.id} />
                </div>
              );
            })}
            {(!recentMatches || recentMatches.length === 0) && (
              <div className="px-4 py-8 text-center text-sm" style={{ color: "rgba(255,255,255,0.35)" }}>No matches yet</div>
            )}
          </div>
          </PmCard>
        </div>

        {/* Head-to-head */}
        <div className="min-w-0">
          <Chapter title="Head to head" id="pm-h2h" accent="#ff6b6b" aside={<span className="pm-chip">Most played</span>} />
          <PmCard accent="#ff6b6b">
          <div>
            {headToHead.slice(0, 8).map((h: any) => {
              const total = h.wins + h.losses;
              const winPct = total > 0 ? Math.round((h.wins / total) * 100) : 0;
              const dominant = winPct >= 65;
              const struggling = winPct <= 35;
              const isExpanded = expandedH2H === h.opponentId;
              const barColor = dominant ? "#22c55e" : struggling ? "#ff005c" : "#0066ff";
              return (
                <div key={h.opponentId} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                  <button
                    onClick={() => setExpandedH2H(isExpanded ? null : h.opponentId)}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/[0.02] transition-colors text-left"
                    style={{ background: isExpanded ? "rgba(255,255,255,0.025)" : undefined }}>
                    <span className="text-sm font-bold shrink-0 w-20 truncate"
                      style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.65)" }}>
                      {h.opponentName}
                    </span>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono w-5 text-right" style={{ color: "#22c55e" }}>{h.wins}W</span>
                        <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                          <div className="h-full rounded-full transition-all" style={{ width: `${winPct}%`, background: barColor }} />
                        </div>
                        <span className="text-xs font-mono w-5" style={{ color: "#ff005c" }}>{h.losses}L</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-bold w-8 text-right"
                        style={{ fontFamily: "Oswald, sans-serif", color: dominant ? "#22c55e" : struggling ? "#ff005c" : "rgba(255,255,255,0.35)" }}>
                        {winPct}%
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 transition-transform duration-200"
                        style={{ color: "rgba(255,255,255,0.2)", transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)" }} />
                    </div>
                  </button>

                  {isExpanded && (
                    <div style={{ background: "rgba(255,255,255,0.015)", borderTop: "1px solid rgba(255,255,255,0.05)" }}>
                      <div className="px-4 pt-3 pb-2 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Link href={`/players/${h.opponentId}`}
                            className="text-xs font-bold uppercase tracking-widest hover:underline"
                            style={{ fontFamily: "Oswald, sans-serif", color: barColor, letterSpacing: "0.1em" }}
                            onClick={e => e.stopPropagation()}>
                            vs {h.opponentName} →
                          </Link>
                          <Link href={`/h2h?p1=${playerId}&p2=${h.opponentId}`}
                            className="text-xs font-bold uppercase tracking-widest hover:underline"
                            style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.25)", letterSpacing: "0.1em" }}
                            onClick={e => e.stopPropagation()}>
                            Full H2H ↗
                          </Link>
                        </div>
                        <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>
                          {total} match{total !== 1 ? "es" : ""}
                        </span>
                      </div>
                      {h.matches.slice(0, 10).map((m: any) => (
                        <div key={m.id}
                          className="px-4 py-2 flex items-center gap-3 border-t"
                          style={{ borderColor: "rgba(255,255,255,0.04)" }}>
                          <div className="w-1 h-6 rounded-full shrink-0" style={{ background: m.isWin ? "#22c55e" : "#ff005c" }} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black uppercase"
                                style={{ fontFamily: "Oswald, sans-serif", color: m.isWin ? "#22c55e" : "#ff005c", fontSize: "0.6rem" }}>
                                {m.isWin ? "WIN" : "LOSS"}
                              </span>
                              <span className="text-xs truncate" style={{ color: "rgba(255,255,255,0.35)", fontStyle: "italic" }}>
                                {readableGameType(m.gameType)}
                              </span>
                            </div>
                            <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.2)" }}>
                              {format(new Date(m.playedAt), "d MMM yy")}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {m.stake > 0 && (
                              <div className="text-xs font-bold" style={{ fontFamily: "Oswald, sans-serif", color: m.isWin ? "#22c55e" : "#ff005c" }}>
                                {m.isWin ? "+" : "-"}{m.stake}pts
                              </div>
                            )}
                            <div className="text-xs font-mono" style={{ color: "rgba(0,102,255,0.6)" }}>
                              {m.isWin ? "+" : "-"}{m.eloChange} ELO
                            </div>
                          </div>
                          <MatchLink id={m.id} />
                        </div>
                      ))}
                      {h.matches.length > 10 && (
                        <div className="px-4 py-2 text-xs text-center" style={{ color: "rgba(255,255,255,0.15)" }}>
                          + {h.matches.length - 10} older matches
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {headToHead.length === 0 && (
              <div className="px-4 py-8 text-center text-sm" style={{ color: "rgba(255,255,255,0.35)" }}>No match history</div>
            )}
          </div>
          </PmCard>
        </div>
      </div>

      </>)}
      {tab === "modes" && (<>
      {/* ══ PRACTICE STATS ══ */}
      <div>
      <Chapter title="Practice" id="pm-practice" accent="#ff5c93" onClick={() => setOpenPractice(v => !v)}
        aside={<span className="flex items-center gap-2">
          {practiceAgg && Number(practiceAgg.total_sessions) > 0 && <span className="pm-chip">{practiceAgg.total_sessions} sessions</span>}
          <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200" style={{ color: "rgba(255,255,255,0.45)", transform: openPractice ? "rotate(180deg)" : "rotate(0deg)" }} />
        </span>} />
      <PmCard accent="#ff5c93">
        <div className="flex justify-end px-3 pt-3">
          <Link href={`/shadow-bot/${playerId}`} className="pm-chip" style={{ color: "#ff8fb3", borderColor: "rgba(255,92,147,.45)" }} title="My Shadow Bot">
            <CircuitBoard className="w-3.5 h-3.5" /> My bot
          </Link>
        </div>

        {openPractice && <>
        {practiceAgg && Number(practiceAgg.total_sessions) > 0 ? (
          <>
            {/* ── Row 1: core averages ── */}
            <div className="grid grid-cols-3 divide-x divide-white/[0.07]" style={{ borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
              {[
                { label: "3-Dart Avg",  value: practiceAgg.avg_three_dart,   color: "#ffd24a", fmt: (v: number|null) => v != null ? Number(v).toFixed(1) : "—" },
                { label: "Best session", value: practiceAgg.best_session_avg, color: "#ff8fb3", fmt: (v: number|null) => v != null ? Number(v).toFixed(1) : "—" },
                { label: "First 9 avg", value: practiceAgg.visit_stats?.first9_avg, color: "#c4b5fd", fmt: (v: number|null) => v != null ? Number(v).toFixed(1) : "—" },
              ].map(({ label, value, color, fmt }) => (
                <Tile key={label} label={label} value={fmt(value as any)} color={color}
                  viz={value != null ? <Bar value={Math.min(1, Number(value) / 100)} color={color} /> : undefined} />
              ))}
            </div>

            {/* ── Row 2: key counts ── */}
            <div className="grid grid-cols-3 sm:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-white/[0.07]" style={{ borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
              {[
                { label: "Sessions",     value: practiceAgg.total_sessions ?? 0,   color: "#e4e0f0", fmt: (v: number) => String(v) },
                { label: "180s",         value: practiceAgg.total_180s ?? 0,        color: "#ffd24a",              fmt: (v: number) => String(v) },
                { label: "140+",         value: practiceAgg.visit_stats?.v140 ?? 0, color: "#f97316",              fmt: (v: number) => String(v) },
                { label: "100+",         value: practiceAgg.visit_stats?.v100 ?? 0, color: "#fb923c",              fmt: (v: number) => String(v) },
                { label: "CO %",         value: practiceAgg.total_co_attempts > 0 ? Math.round((practiceAgg.total_co_hits / practiceAgg.total_co_attempts) * 100) : null, color: "#4ade80", fmt: (v: number|null) => v != null ? `${v}%` : "—" },
                { label: "Best CO",      value: (practiceAgg as any).highest_checkout ?? 0, color: "#ffd24a", fmt: (v: number) => v > 0 ? String(v) : "—" },
              ].map(({ label, value, color, fmt }) => (
                <Tile key={label} label={label} value={fmt(value as any)} color={color}
                  viz={label === "CO %" && value != null ? <Ring value={Number(value) / 100} color={color} size={34} /> : undefined} />
              ))}
            </div>

            {/* ── Visit Score Distribution ── */}
            {practiceAgg.visit_stats && Number(practiceAgg.visit_stats.total_visits) > 0 && (() => {
              const vs = practiceAgg.visit_stats;
              const total = Number(vs.total_visits);
              const buckets = [
                { label: "180",    val: Number(vs.v180 ?? 0),  color: "#ffd24a" },
                { label: "140–179",val: Number(vs.v140 ?? 0),  color: "#f97316" },
                { label: "100–139",val: Number(vs.v100 ?? 0),  color: "#fb923c" },
                { label: "60–99",  val: Number(vs.v60  ?? 0),  color: "#a78bfa" },
                { label: "40–59",  val: Number(vs.v40  ?? 0),  color: "rgba(167,139,250,0.45)" },
                { label: "1–39",   val: Number(vs.v_low ?? 0), color: "rgba(255,255,255,0.2)" },
                { label: "0",      val: Number(vs.v_zero ?? 0),color: "rgba(255,0,92,0.3)" },
              ];
              const maxVal = Math.max(...buckets.map(b => b.val), 1);
              return (
                <div className="border-t px-4 py-3" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)", fontSize: "0.52rem" }}>
                      Visit score distribution
                    </span>
                    <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.58rem" }}>
                      {total} visits · best {vs.best_visit ?? "—"}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {buckets.map(b => {
                      const pct = total > 0 ? Math.round((b.val / total) * 100) : 0;
                      const barW = Math.round((b.val / maxVal) * 100);
                      return (
                        <div key={b.label} className="flex items-center gap-2">
                          <span className="text-xs font-bold shrink-0 text-right" style={{ width: 52, fontFamily: "Oswald, sans-serif", color: b.color, fontSize: "0.62rem" }}>
                            {b.label}
                          </span>
                          <div className="flex-1 h-4 rounded overflow-hidden" style={{ background: "rgba(255,255,255,0.04)" }}>
                            <div className="h-full rounded transition-all" style={{ width: `${barW}%`, background: `linear-gradient(90deg, ${b.color}99, ${b.color})`, boxShadow: barW > 0 ? `0 0 10px ${b.color}66` : undefined }} />
                          </div>
                          <div className="shrink-0 flex gap-1.5 items-center" style={{ width: 52 }}>
                            <span className="text-xs font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: b.color, fontSize: "0.65rem" }}>{b.val}</span>
                            <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.58rem" }}>{pct}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* ── Dart Profile ── */}
            {dartProfile && (dartProfile.hasEnoughData || (dartProfile.totalDarts > 0 && !dartProfile.hasEnoughData)) && (
              <div className="border-t" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                <div className="px-4 py-2 border-b flex items-center justify-between" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                  <span className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)", fontSize: "0.55rem" }}>
                    🎯 Dart Profile
                  </span>
                  {!dartProfile.hasEnoughData && (
                    <span className="text-xs" style={{ color: "rgba(167,139,250,0.4)", fontSize: "0.6rem" }}>
                      {dartProfile.totalDarts}/{dartProfile.minRequired} darts to unlock
                    </span>
                  )}
                </div>

                {dartProfile.hasEnoughData ? (
                  <div className="px-4 py-3 space-y-4">
                    <div className="flex items-start gap-4">
                      {dartProfile.primaryTarget && (
                        <div className="shrink-0 text-center">
                          <div className="text-2xl font-black leading-none" style={{ fontFamily: "Oswald, sans-serif", color: "#a78bfa" }}>
                            T{dartProfile.primaryTarget.seg === 25 ? "Bull" : dartProfile.primaryTarget.seg}
                          </div>
                          <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.3)", fontSize: "0.6rem" }}>PRIMARY</div>
                        </div>
                      )}
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center justify-between text-xs" style={{ color: "rgba(255,255,255,0.4)", fontSize: "0.65rem" }}>
                          <span>Treble accuracy</span>
                          <span style={{ color: "#a78bfa", fontFamily: "Oswald, sans-serif" }}>{dartProfile.primaryTarget?.treblePct ?? 0}%</span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                          <div className="h-full rounded-full transition-all" style={{ width: `${dartProfile.primaryTarget?.treblePct ?? 0}%`, background: "linear-gradient(90deg,#7c3aed,#a78bfa)" }} />
                        </div>
                        <div className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.58rem" }}>{dartProfile.totalDarts.toLocaleString()} darts profiled</div>
                      </div>
                    </div>

                    {dartProfile.scoringDistribution?.length > 0 && (
                      <div>
                        <div className="text-xs mb-1.5 uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.15)", fontSize: "0.55rem", fontFamily: "Oswald, sans-serif" }}>Scoring targets</div>
                        <div className="space-y-1">
                          {dartProfile.scoringDistribution.slice(0, 5).map((seg: any) => (
                            <div key={seg.seg} className="flex items-center gap-2">
                              <span className="text-xs font-bold w-8 text-right shrink-0" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.5)", fontSize: "0.65rem" }}>{seg.label}</span>
                              <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.05)" }}>
                                <div className="h-full rounded-full" style={{ width: `${seg.pct}%`, background: seg === dartProfile.scoringDistribution[0] ? "#a78bfa" : "rgba(167,139,250,0.35)" }} />
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 w-24">
                                <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.35)", fontSize: "0.6rem" }}>{seg.pct}%</span>
                                {seg.treble > 0 && <span className="text-xs font-mono" style={{ color: "#a78bfa", fontSize: "0.58rem" }}>{seg.treblePct}%T</span>}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {dartProfile.checkoutPrefs?.length > 0 && (
                      <div>
                        <div className="text-xs mb-1.5 uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.15)", fontSize: "0.55rem", fontFamily: "Oswald, sans-serif" }}>Preferred doubles</div>
                        <div className="flex flex-wrap gap-1.5">
                          {dartProfile.checkoutPrefs.map((co: any, i: number) => (
                            <div key={co.seg} className="flex items-center gap-1 px-2 py-0.5 rounded-full"
                              style={{ background: i === 0 ? "rgba(167,139,250,0.18)" : "rgba(255,255,255,0.05)", border: `1px solid ${i === 0 ? "rgba(167,139,250,0.35)" : "rgba(255,255,255,0.06)"}` }}>
                              <span className="text-xs font-bold" style={{ fontFamily: "Oswald, sans-serif", color: i === 0 ? "#a78bfa" : "rgba(255,255,255,0.4)", fontSize: "0.65rem" }}>{co.label}</span>
                              <span className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontSize: "0.58rem" }}>{co.pct}%</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="px-4 py-3">
                    <div className="h-1.5 rounded-full overflow-hidden mb-1" style={{ background: "rgba(255,255,255,0.06)" }}>
                      <div className="h-full rounded-full transition-all" style={{ width: `${Math.round((dartProfile.totalDarts / dartProfile.minRequired) * 100)}%`, background: "rgba(167,139,250,0.4)" }} />
                    </div>
                    <p className="text-xs text-center" style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.62rem" }}>
                      Keep practising — profile unlocks at {dartProfile.minRequired} darts
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* ── By Game Mode ── */}
            {Array.isArray(practiceAgg.byGame) && practiceAgg.byGame.length > 0 && (() => {
              const GAME_ICONS: Record<string, string> = {
                x01: "⚡", "501": "⚡", "301": "🎯", "1001": "🌠", "2001": "🌌",
                cricket: "🦗", killer: "💀", golf_darts: "⛳", golf: "⛳",
                football_darts: "⚽", football: "⚽", sequence: "🔢",
                halve_it: "✂️", count_up: "📈", around_the_world: "🌍",
                shanghai: "🐉", bull_finish: "🎪", bob_27: "🎳",
                chase_the_dragon: "🐲", snooker_darts: "🎱", baseball: "⚾",
                scram: "💨", three_in_a_bed: "🛏️", nearest_the_bull: "🎯",
                jdc_challenge_41: "🏆", exponential_bundle: "🔥",
                shooting_gallery: "🎠", dead_centre: "💀",
                checkout_challenge: "✅", fives: "5️⃣",
              };
              const icon = (key: string) => {
                const lower = key.toLowerCase();
                for (const [k, v] of Object.entries(GAME_ICONS)) {
                  if (lower.includes(k)) return v;
                }
                return "🎯";
              };
              return (
                <div className="border-t" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                  <div className="px-4 py-2 border-b flex items-center justify-between" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                    <span className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)", fontSize: "0.55rem" }}>
                      By Game Mode
                    </span>
                    <span className="text-xs" style={{ color: "rgba(255,255,255,0.15)", fontSize: "0.58rem" }}>
                      {practiceAgg.byGame.length} mode{practiceAgg.byGame.length !== 1 ? "s" : ""}
                    </span>
                  </div>
                  <div>
                    {practiceAgg.byGame.map((g: any) => {
                      const wins    = Number(g.wins ?? 0);
                      const losses  = Number(g.losses ?? 0);
                      const total   = Number(g.sessions ?? 0);
                      const hasWL   = wins + losses > 0;
                      const avg     = g.avg_three_dart != null ? Number(g.avg_three_dart).toFixed(1) : null;
                      const bestAvg = g.best_session_avg != null ? Number(g.best_session_avg).toFixed(1) : null;
                      const s180s   = Number(g.total_180s ?? 0);
                      const coAtt   = Number(g.total_co_att ?? 0);
                      const coHits  = Number(g.total_co_hits ?? 0);
                      const coPct   = coAtt > 0 ? Math.round((coHits / coAtt) * 100) : null;
                      const lastPlayed = g.last_played ? format(new Date(g.last_played), "d MMM") : null;
                      const winRate = hasWL ? Math.round((wins / (wins + losses)) * 100) : null;
                      const isOpen  = expandedGame === g.game_type_key;
                      const sessions = gameSessionsCache[g.game_type_key] ?? [];
                      const loading  = gameSessionsLoading[g.game_type_key] ?? false;
                      return (
                        <div key={g.game_type_key} className="border-b" style={{ borderColor: "rgba(255,255,255,0.04)" }}>
                          <button
                            onClick={() => toggleGame(g.game_type_key)}
                            className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-white/[0.02] transition-colors text-left">
                            <span className="text-base shrink-0 w-6 text-center">{icon(g.game_type_key)}</span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold truncate" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.8)" }}>
                                  {g.game_type_name}
                                </span>
                                {avg && (
                                  <span className="text-xs font-mono" style={{ color: "#a78bfa" }}>{avg} avg</span>
                                )}
                                {s180s > 0 && (
                                  <span className="text-xs font-bold" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif", fontSize: "0.6rem" }}>{s180s}×180</span>
                                )}
                              </div>
                              <div className="flex items-center gap-3 mt-0.5">
                                <span className="text-xs" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif", fontSize: "0.62rem" }}>
                                  {total} session{total !== 1 ? "s" : ""}
                                </span>
                                {hasWL && (
                                  <span className="text-xs font-bold" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.62rem", color: winRate! >= 50 ? "#22c55e" : "#ff005c" }}>
                                    {wins}W–{losses}L · {winRate}%
                                  </span>
                                )}
                              </div>
                            </div>
                            {hasWL && (
                              <div className="shrink-0 w-14">
                                <div className="h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                                  <div className="h-full rounded-full transition-all"
                                    style={{ width: `${winRate}%`, background: winRate! >= 50 ? "#22c55e" : "#ff005c" }} />
                                </div>
                              </div>
                            )}
                            {lastPlayed && !isOpen && (
                              <span className="text-xs shrink-0" style={{ color: "rgba(255,255,255,0.18)", fontFamily: "Oswald, sans-serif", fontSize: "0.58rem" }}>
                                {lastPlayed}
                              </span>
                            )}
                            <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform" style={{ color: "rgba(255,255,255,0.2)", transform: isOpen ? "rotate(180deg)" : undefined }} />
                          </button>

                          {isOpen && (
                            <div style={{ background: "rgba(0,0,0,0.25)", borderTop: "1px solid rgba(255,255,255,0.04)" }}>
                              <div className="px-4 py-2 flex items-center gap-4 flex-wrap" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                                {bestAvg && (
                                  <div className="text-xs">
                                    <span style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>BEST </span>
                                    <span className="font-mono font-bold" style={{ color: "#a78bfa" }}>{bestAvg} avg</span>
                                  </div>
                                )}
                                {coPct !== null && (
                                  <div className="text-xs">
                                    <span style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>CHECKOUT </span>
                                    <span className="font-mono font-bold" style={{ color: "#22c55e" }}>{coPct}%</span>
                                    <span style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.6rem" }}> ({coHits}/{coAtt})</span>
                                  </div>
                                )}
                                {s180s > 0 && (
                                  <div className="text-xs">
                                    <span style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>180s </span>
                                    <span className="font-mono font-bold" style={{ color: "#ffd24a" }}>{s180s}</span>
                                  </div>
                                )}
                              </div>
                              {loading ? (
                                <div className="px-4 py-4 text-center">
                                  <div className="w-4 h-4 rounded-full border border-transparent animate-spin mx-auto" style={{ borderTopColor: "#a78bfa" }} />
                                </div>
                              ) : sessions.length === 0 ? (
                                <div className="px-4 py-3 text-xs text-center" style={{ color: "rgba(255,255,255,0.2)" }}>No sessions recorded</div>
                              ) : (
                                <div>
                                  {sessions.slice(0, 15).map((s: any) => {
                                    const won  = s.won;
                                    const sAvg = s.avg != null ? Number(s.avg).toFixed(1) : null;
                                    const coH  = Number(s.co_hits ?? 0);
                                    const coA  = Number(s.co_attempts ?? 0);
                                    const sCo  = coA > 0 ? Math.round((coH / coA) * 100) : null;
                                    return (
                                      <div key={s.id} className="px-4 py-1.5 flex items-center gap-2 border-b cursor-pointer transition-all hover:bg-white/[0.03]"
                                        style={{ borderColor: "rgba(255,255,255,0.03)" }}
                                        onClick={() => openSession(s.id)}>
                                        <div className="w-1 h-5 rounded-full shrink-0"
                                          style={{ background: won === null ? "rgba(255,255,255,0.12)" : won ? "#22c55e" : "#ff005c" }} />
                                        <span className="text-xs font-bold w-8 shrink-0" style={{ fontFamily: "Oswald, sans-serif", color: won === null ? "rgba(255,255,255,0.3)" : won ? "#22c55e" : "#ff005c", fontSize: "0.62rem" }}>
                                          {won === null ? "DNF" : won ? "WIN" : "LOSS"}
                                        </span>
                                        {s.detail && <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.35)", fontSize: "0.6rem" }}>{s.detail}</span>}
                                        {sAvg && <span className="text-xs font-mono" style={{ color: "#a78bfa" }}>{sAvg} avg</span>}
                                        {Number(s.s180s) > 0 && <span className="text-xs font-mono" style={{ color: "#ffd24a" }}>{s.s180s}×180</span>}
                                        {sCo !== null && <span className="text-xs font-mono" style={{ color: "#22c55e" }}>{sCo}%co</span>}
                                        <span className="flex-1" />
                                        <span className="text-xs shrink-0" style={{ color: "rgba(255,255,255,0.18)", fontFamily: "Oswald, sans-serif", fontSize: "0.58rem" }}>
                                          {format(new Date(s.created_at), "d MMM")}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* ── Favourite Doubles ── */}
            {Array.isArray(practiceAgg.fav_doubles) && practiceAgg.fav_doubles.length > 0 && (
              <div className="border-t" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                <div className="px-4 py-2 border-b flex items-center justify-between" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                  <span className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)", fontSize: "0.55rem" }}>
                    Favourite Doubles
                  </span>
                  <span className="text-xs" style={{ color: "rgba(255,255,255,0.12)", fontSize: "0.58rem" }}>
                    by checkout attempts
                  </span>
                </div>
                <div className="px-4 py-3 grid grid-cols-3 gap-2">
                  {practiceAgg.fav_doubles.slice(0, 6).map((d: any) => {
                    const seg   = Number(d.seg);
                    const att   = Number(d.attempts ?? 0);
                    const hits  = Number(d.hits ?? 0);
                    const pct   = att > 0 ? Math.round((hits / att) * 100) : 0;
                    return (
                      <div key={seg} className="rounded-lg py-2.5 px-2 text-center"
                        style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                        <div className="font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1rem", color: "#38bdf8" }}>
                          {d.label}
                        </div>
                        <div className="mt-0.5" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1rem", color: pct >= 50 ? "#22c55e" : pct >= 30 ? "#ffd24a" : "#ff005c", fontWeight: 800 }}>
                          {pct}%
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.58rem" }}>
                          {hits}/{att}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {practiceSessions.length > 0 && (
              <div>
                <div className="px-4 py-2 border-b" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                  <span className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)", fontSize: "0.55rem" }}>
                    Recent Sessions
                  </span>
                </div>
                {practiceSessions.slice(0, 10).map((s: any) => {
                  const won   = s.won;
                  const avg   = s.avg != null ? Number(s.avg).toFixed(1) : null;
                  const coH   = Number(s.co_hits ?? 0);
                  const coA   = Number(s.co_attempts ?? 0);
                  const coPct = coA > 0 ? Math.round((coH / coA) * 100) : null;
                  return (
                    <div key={s.id} className="px-4 py-2.5 flex items-center gap-3 border-b hover:bg-white/[0.02] transition-colors cursor-pointer"
                      style={{ borderColor: "rgba(255,255,255,0.04)" }}
                      onClick={() => openSession(s.id)}>
                      <div className="w-1 h-7 rounded-full shrink-0"
                        style={{ background: won === null ? "rgba(255,255,255,0.15)" : won ? "#22c55e" : "#ff005c" }} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.75)" }}>
                            {s.game_type_name}
                          </span>
                          {won !== null && (
                            <span className="text-xs font-black" style={{ fontFamily: "Oswald, sans-serif", color: won ? "#22c55e" : "#ff005c", fontSize: "0.62rem" }}>
                              {won ? "WIN" : "LOSS"}
                            </span>
                          )}
                          {(s as any).session_mode && (() => {
                            const META: Record<string, { label: string; color: string }> = {
                              master501: { label: "M-501", color: "#00c8a0" },
                              tour:      { label: "TOUR",  color: "#ffd24a" },
                            };
                            const m = META[(s as any).session_mode];
                            return m ? (
                              <span className="font-black px-1 py-0 rounded" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.5rem", background: m.color + "18", color: m.color, border: `1px solid ${m.color}30` }}>
                                {m.label}
                              </span>
                            ) : null;
                          })()}
                          {s.detail && <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.25)", fontSize: "0.6rem" }}>{s.detail}</span>}
                        </div>
                        <div className="flex items-center gap-3 mt-0.5">
                          {avg && <span className="text-xs font-mono" style={{ color: "#a78bfa" }}>{avg} avg</span>}
                          {Number(s.s180s) > 0 && <span className="text-xs font-mono" style={{ color: "#ffd24a" }}>{s.s180s}×180</span>}
                          {coPct !== null && <span className="text-xs font-mono" style={{ color: "#22c55e" }}>{coPct}% co</span>}
                        </div>
                      </div>
                      <div className="text-xs shrink-0 text-right" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", fontSize: "0.6rem" }}>
                        {format(new Date(s.created_at), "d MMM")}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <div className="px-4 py-10 text-center">
            <Dumbbell className="w-8 h-8 mx-auto mb-3 opacity-10" style={{ color: "#a78bfa" }} />
            <p className="text-sm" style={{ color: "rgba(255,255,255,0.2)" }}>No practice sessions yet</p>
            <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>Complete a practice game to start tracking stats</p>
          </div>
        )}
        </>}
      </PmCard>
      </div>

      {/* ══ SHADOW BOT ACHIEVEMENTS (old system; once the new achievements are live these are Classics, on the shelf) ══ */}
      {!v2Live && <div>
      <Chapter title="Bot achievements" id="pm-bot" accent="#4ade80" />
      <div className="pm-card" style={{ ["--pm-acc" as string]: "#4ade80" } as CSSProperties}>
        <button className="w-full px-4 py-3 flex items-center justify-between" style={{ borderBottom: openShadowBot ? "1px solid rgba(255,255,255,0.07)" : undefined }} onClick={() => setOpenShadowBot(v => !v)}>
          <div className="flex items-center gap-2">
            <CircuitBoard className="w-3.5 h-3.5" style={{ color: "rgba(255,0,92,0.6)" }} />
            <span style={{ fontFamily: "Oswald, sans-serif", fontSize: 14, letterSpacing: "0.06em", textTransform: "uppercase", color: "#e4e0f0" }}>
              {openShadowBot ? "Hide list" : "Show all"}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {shadowAchs.length > 0 && (
              <>
                <span className="text-xs font-bold whitespace-nowrap" style={{ color: "#a9a4bd", fontFamily: "Oswald, sans-serif" }}>
                  {shadowAchs.filter(a => a.unlocked).length}/{shadowAchs.length}
                </span>
                <span className="text-xs px-2 py-0.5 rounded whitespace-nowrap" style={{ background: "rgba(255,210,74,0.12)", color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>
                  {shadowAchs.filter(a => a.unlocked).reduce((s: number, a: any) => s + (a.gamerscore ?? 0), 0)}G
                </span>
              </>
            )}
            <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200" style={{ color: "rgba(255,255,255,0.3)", transform: openShadowBot ? "rotate(180deg)" : "rotate(0deg)" }} />
          </div>
        </button>
        <div className={`p-3${openShadowBot ? "" : " hidden"}`}>
          {shadowAchs.length === 0 ? (
            <div className="py-8 text-center">
              <CircuitBoard className="w-8 h-8 mx-auto mb-3 opacity-10" style={{ color: "#ff005c" }} />
              <p className="text-sm" style={{ color: "rgba(255,255,255,0.2)" }}>No data yet — log a practice session to start earning bot achievements</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {shadowAchs.map((a: any) => {
                const RARITY_COLOR: Record<string, string> = { Mythic: "#ff005c", Legendary: "#ffd24a", Epic: "#a855f7", Rare: "#0066ff", Common: "#9ca3af" };
                const color = RARITY_COLOR[a.rarity] ?? "#9ca3af";
                return (
                  <div key={a.key}
                    className="relative rounded-xl overflow-hidden flex flex-col"
                    style={{
                      background: a.unlocked ? `${color}0a` : "rgba(255,255,255,0.02)",
                      border: `1px solid ${a.unlocked ? `${color}30` : "rgba(255,255,255,0.06)"}`,
                      opacity: a.unlocked ? 1 : 0.6,
                    }}>
                    <div className="h-0.5 w-full" style={{ background: a.unlocked ? color : "rgba(255,255,255,0.06)" }} />
                    <div className="p-3 flex flex-col gap-1.5 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-black uppercase" style={{ fontFamily: "Oswald, sans-serif", color, fontSize: "0.5rem", letterSpacing: "0.18em", opacity: 0.8 }}>
                          {a.rarity}
                        </span>
                        <span className="font-black text-xs" style={{ fontFamily: "Oswald, sans-serif", color: a.unlocked ? "#ffd24a" : "rgba(255,255,255,0.2)" }}>
                          {a.gamerscore}G
                        </span>
                      </div>
                      <div className="text-2xl leading-none select-none" style={{ filter: a.unlocked ? undefined : "grayscale(1) brightness(0.4)" }}>
                        {a.icon}
                      </div>
                      <div className="font-black text-xs leading-tight" style={{ fontFamily: "Oswald, sans-serif", color: a.unlocked ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.3)" }}>
                        {a.name.replace(/^[^\s]+\s/, "")}
                      </div>
                      <div className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.3)", fontSize: "0.65rem" }}>
                        {a.description}
                      </div>
                      {!a.unlocked && (
                        <div className="mt-auto pt-1.5">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Share Tech Mono, monospace", fontSize: "0.6rem" }}>
                              {a.currentValue} / {a.criteriaValue}
                            </span>
                            <span className="text-xs font-bold" style={{ color: a.progressPct >= 80 ? "#ffd24a" : "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", fontSize: "0.6rem" }}>
                              {a.progressPct}%
                            </span>
                          </div>
                          <div className="h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.07)" }}>
                            <div className="h-full rounded-full transition-all" style={{ width: `${a.progressPct}%`, background: a.progressPct >= 80 ? "#ffd24a" : color }} />
                          </div>
                        </div>
                      )}
                      {a.unlocked && (
                        <div className="mt-auto pt-1.5">
                          <span className="text-xs font-black uppercase" style={{ color, fontFamily: "Oswald, sans-serif", fontSize: "0.55rem", letterSpacing: "0.1em" }}>
                            ✓ Unlocked
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      </div>}

      </>)}
      {tab === "stats" && (<>
      {/* Stats Tab */}
      <div>
        <Chapter title="Performance" id="pm-stats" accent="#ffd24a" />
        <PmCard accent="#ffd24a" className="p-4">
          <CategoryStatsEnhanced playerId={playerId} />
        </PmCard>
      </div>


      {/* ══ FORMAT STATS ══ */}
      {gameTypes.length > 0 && (() => {
        const FORMAT_ICONS: Record<string, string> = {
          Cricket: "🦗", "301": "🎯", "501": "⚡", "Around the World": "🌍",
          Killer: "💀", Shanghai: "🐉", "Bull Finish": "🎪", Treble: "⚔️", "1001": "🌠",
        };
        const best = [...gameTypes].sort((a, b) => b.wins - a.wins || b.winRate - a.winRate)[0];
        const worst = [...gameTypes].filter(g => g.losses > g.wins).sort((a, b) => a.winRate - b.winRate)[0];
        return (
          <div>
            <Chapter title="Format stats" accent="#7fb4ff" aside={<span className="pm-chip">{gameTypes.length} formats</span>} />
            <div className="pm-card" style={{ ["--pm-acc" as string]: "#7fb4ff" } as CSSProperties}>
            <div>
              {gameTypes.map((g: any) => {
                const isBest  = best  && g.gameType === best.gameType;
                const isWorst = worst && g.gameType === worst.gameType;
                const barColor = g.winRate >= 60 ? "#22c55e" : g.winRate >= 40 ? "#0066ff" : "#ff005c";
                return (
                  <div key={g.gameType}
                    className="px-4 py-2.5 flex items-center gap-3 border-b hover:bg-white/[0.015] transition-colors"
                    style={{ borderColor: "rgba(255,255,255,0.04)", background: isBest ? "rgba(255,210,74,0.02)" : undefined }}>
                    <span className="text-base shrink-0 w-5 text-center leading-none">
                      {FORMAT_ICONS[g.gameType] ?? "🎯"}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="text-sm font-bold truncate"
                          style={{ fontFamily: "Oswald, sans-serif", color: isBest ? "#ffd24a" : isWorst ? "rgba(255,0,92,0.7)" : "rgba(255,255,255,0.75)" }}>
                          {readableGameType(g.gameType)}
                        </span>
                        {isBest && (
                          <span className="px-1.5 py-0.5 rounded font-black"
                            style={{ background: "rgba(255,210,74,0.15)", color: "#ffd24a", fontSize: "0.52rem", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
                            BEST
                          </span>
                        )}
                        {isWorst && (
                          <span className="px-1.5 py-0.5 rounded font-black"
                            style={{ background: "rgba(255,0,92,0.1)", color: "rgba(255,0,92,0.6)", fontSize: "0.52rem", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
                            NEMESIS
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.07)", maxWidth: 100 }}>
                          <div className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${g.winRate}%`, background: barColor }} />
                        </div>
                        <span className="text-xs font-mono tabular-nums"
                          style={{ color: barColor === "#22c55e" ? "rgba(34,197,94,0.7)" : barColor === "#ff005c" ? "rgba(255,0,92,0.7)" : "rgba(0,102,255,0.7)", fontSize: "0.6rem" }}>
                          {g.winRate}%
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold">
                        <span style={{ color: "#22c55e" }}>{g.wins}</span>
                        <span style={{ color: "rgba(255,255,255,0.18)" }}>–</span>
                        <span style={{ color: "#ff005c" }}>{g.losses}</span>
                      </div>
                      {g.netPoints !== 0 && (
                        <div className="text-xs font-bold tabular-nums"
                          style={{ color: g.netPoints > 0 ? "rgba(34,197,94,0.55)" : "rgba(255,0,92,0.55)", fontSize: "0.62rem" }}>
                          {g.netPoints > 0 ? "+" : ""}{g.netPoints}pts
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            </div>
          </div>
        );
      })()}

      </>)}
      {tab === "history" && (<>
      {/* ══ SEASON HISTORY ══ */}
      {seasonHistory && seasonHistory.length > 0 && (
        <CollapsibleSection
          title="Season history"
          id="pm-history"
          icon={<Trophy className="w-3.5 h-3.5" />}
          open={openSeasonHistory}
          onToggle={() => setOpenSeasonHistory(v => !v)}
          accentColor="#ffd24a"
          badge={`${seasonHistory.length} season${seasonHistory.length !== 1 ? "s" : ""}`}
        >
          {/* One row per season: medal, name, record and ELO, points, recap. Fits a phone (the old six-column table didn't). */}
          {seasonHistory.map((s: any) => {
            const medal = s.position === 1 ? "linear-gradient(180deg,#ffe58a,#d99a00)" : s.position === 2 ? "linear-gradient(180deg,#ffffff,#9aa6bd)" : s.position === 3 ? "linear-gradient(180deg,#f0b27a,#9c5a2a)" : "linear-gradient(180deg,#3a3550,#1d1a2b)";
            return (
              <div key={s.seasonId} className="pm-row">
                <div className="shrink-0 flex items-center justify-center" style={{ width: 42, height: 42, borderRadius: "50%", background: medal, color: s.position <= 3 ? "#141018" : "#e4e0f0", fontFamily: "Oswald, sans-serif", fontSize: 14, boxShadow: "0 0 12px rgba(255,255,255,.12)" }}>
                  #{s.position}
                </div>
                <div className="flex-1 min-w-0">
                  <Link href={`/seasons/${s.seasonId}`} className="truncate block hover:underline" style={{ fontFamily: "Oswald, sans-serif", fontSize: 15, color: "#fff" }}>
                    {s.seasonName}{s.isChampion && <span style={{ color: "#ffd24a" }}> · 👑 Champion</span>}
                  </Link>
                  <div style={{ fontSize: 12, color: "#a9a4bd", marginTop: 2 }}>
                    <span style={{ color: "#4ade80" }}>{s.wins}</span>–<span style={{ color: "#ff6b6b" }}>{s.losses}</span> · <span style={{ color: "#9cc6ff" }}>{s.elo} ELO</span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="pm-num" style={{ fontSize: 18, color: "#ff7aa6" }}>{s.points}</div>
                  <div className="pm-lab" style={{ fontSize: 8.5, justifyContent: "flex-end" }}>pts</div>
                </div>
                <button onClick={() => setRecapSeasonId(s.seasonId)} className="shrink-0"
                  style={{ fontFamily: "Oswald, sans-serif", fontSize: 10.5, letterSpacing: "0.14em", textTransform: "uppercase", color: "#ffd24a", border: "1px solid rgba(255,210,74,.4)", borderRadius: 999, padding: "7px 10px", minHeight: 32 }}>
                  Recap
                </button>
              </div>
            );
          })}
        </CollapsibleSection>
      )}
      </>)}
      {recapSeasonId != null && (
        <SeasonRecapModal playerId={playerId} seasonId={recapSeasonId} playerName={player.name} onClose={() => setRecapSeasonId(null)} />
      )}

      {tab === "trophies" && (<>
      {/* ══ ACHIEVEMENTS (new) — shows only once live, or for an admin preview ══ */}
      <div id="pm-trophies" style={{ scrollMarginTop: 64 }}><AchievementsShelf playerId={playerId} /></div>

      {/* ══ ACHIEVEMENTS (the old badges). Once the new ones are live they're the frozen Classics: a small shelf of
          what this player earned, no progress or "within reach" (they can't be earned any more). ══ */}
      {v2Live ? (
        <div>
          <div className="flex items-end justify-between mb-2 gap-2">
            <div>
              <h2 className="pm-metal uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 26, letterSpacing: "0.06em" }}>Classics</h2>
              <p className="text-xs mt-0.5" style={{ color: "#a9a4bd" }}>
                <span style={{ color: "#ffd24a" }}>{classicsEarned.length}</span> of the original badges, kept as earned
              </p>
            </div>
            <Link href={`/achievements/classics?player=${playerId}`} className="text-xs font-bold uppercase whitespace-nowrap hover:underline"
              style={{ fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em", color: "#ffd24a" }}>See all →</Link>
          </div>
          <FeaturedStatBadge statKey={(player as any).featuredStatKey} values={spotlightValues} />
          <TrophyCase pins={pins} editable={isOwnProfile} onTogglePin={togglePin} styleCosmetic={equippedTrophyCaseStyle} emptyHintSuffix="it shows on the Hub too." />
          {classicsEarned.length === 0 ? (
            <div className="pdc-card pm-empty px-6 py-6 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No Classic badges earned before they were frozen.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(showAllAch ? classicsEarned : classicsEarned.slice(0, 6)).map((a: any) => (
                <AchievementCard key={a.id} a={a}
                  pinned={isOwnProfile ? isPinned(a._pinSystem, a.key) : undefined}
                  onTogglePin={isOwnProfile ? () => togglePin(a._pinSystem, a.key, { name: a.name, icon: a.icon, rarity: a.rarity ?? null }) : undefined}
                  pinDisabled={pins.length >= 5} />
              ))}
            </div>
          )}
          {classicsEarned.length > 6 && (
            <button onClick={() => setShowAllAch(v => !v)} className="w-full mt-2 py-2.5 rounded-xl text-xs font-bold uppercase hover:bg-white/[0.04]"
              style={{ fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em", color: "rgba(255,255,255,0.4)", background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}>
              {showAllAch ? "Show fewer" : `Show all ${classicsEarned.length}`}
            </button>
          )}
        </div>
      ) : (
      <div>
        <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <div>
              <h2 className="pm-metal uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 26, letterSpacing: "0.06em" }}>{v2Live ? "Classics" : "Achievements"}</h2>
              <p className="text-xs mt-0.5" style={{ color: "#a9a4bd" }}>
                <span style={{ color: "#ffd24a" }}>{unlockedCount}</span> unlocked ·{" "}
                <span style={{ color: "#a855f7" }}>{closeCount}</span> within reach
              </p>
            </div>
            <button
              onClick={() => setOpenAchievements(v => !v)}
              className="p-1.5 rounded-lg transition-colors hover:bg-white/[0.05]">
              <ChevronDown className="w-4 h-4 transition-transform duration-200"
                style={{ color: "rgba(255,255,255,0.3)", transform: openAchievements ? "rotate(180deg)" : "rotate(0deg)" }} />
            </button>
          </div>
          {openAchievements && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {(["all","unlocked","close","locked"] as const).map(f => (
                <button key={f} onClick={() => setAchFilter(f)}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold uppercase transition-all"
                  style={{
                    fontFamily: "Oswald, sans-serif", letterSpacing: "0.07em",
                    background: achFilter === f ? "rgba(255,0,92,0.18)" : "rgba(255,255,255,0.04)",
                    border: `1px solid ${achFilter === f ? "rgba(255,0,92,0.45)" : "rgba(255,255,255,0.07)"}`,
                    color: achFilter === f ? "#ff005c" : "rgba(255,255,255,0.3)",
                  }}>
                  {f === "all" ? "All" : f === "unlocked" ? "✓ Done" : f === "close" ? "⚡ Close" : "🔒 Locked"}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ── Trophy Highlights — the curated show-off strip, up to 5 pins ── */}
        <FeaturedStatBadge statKey={(player as any).featuredStatKey} values={spotlightValues} />
        <TrophyCase
          pins={pins}
          editable={isOwnProfile}
          onTogglePin={togglePin}
          styleCosmetic={equippedTrophyCaseStyle}
          emptyHintSuffix="it shows on the Hub too."
        />

        {/* Source type tabs — same four categories and colors as the main
            Achievements page's TABS (pages/achievements.tsx); a 2026-09-25
            visual-consistency pass found this list had drifted to its own
            independent color set (League/Bot/Tour all differed) even though
            it's the same filter-by-source concept shown there. */}
        <div className="flex gap-1 mb-3 flex-wrap">
          {([
            { key: "league", label: "🏆 League", color: "#ff005c" },
            { key: "m501",   label: "🎯 M-501",  color: "#00c8a0" },
            { key: "bot",    label: "🤖 Bot",    color: "#0066ff" },
            { key: "tour",   label: "🌟 Tour",   color: "#ffd24a" },
          ] as const).map(({ key, label, color }) => {
            const src = achSourceMap[key] ?? [];
            const cnt = src.filter((a: any) => a.isUnlocked).length;
            return (
              <button key={key}
                onClick={() => { setAchTab(key); setShowAllAch(false); }}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold uppercase transition-all"
                style={{
                  fontFamily: "Oswald, sans-serif", letterSpacing: "0.07em",
                  background: achTab === key ? `${color}22` : "rgba(255,255,255,0.04)",
                  border: `1px solid ${achTab === key ? `${color}55` : "rgba(255,255,255,0.07)"}`,
                  color: achTab === key ? color : "rgba(255,255,255,0.3)",
                }}>
                {label}
                <span className="text-xs opacity-70">{cnt}/{src.length}</span>
              </button>
            );
          })}
        </div>

        {openAchievements && <>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {displayedAch.map((a: any) => (
            <AchievementCard key={a.id} a={a}
              pinned={isOwnProfile ? isPinned(a._pinSystem, a.key) : undefined}
              onTogglePin={isOwnProfile ? () => togglePin(a._pinSystem, a.key, { name: a.name, icon: a.icon, rarity: a.rarity ?? null }) : undefined}
              pinDisabled={pins.length >= 5}
            />
          ))}
        </div>

        {filteredAch.length === 0 && (
          <div className="pdc-card pm-empty px-6 py-10 text-center text-sm" style={{ color: "rgba(255,255,255,0.25)" }}>
            No achievements in this category yet.
          </div>
        )}

        {filteredAch.length > 18 && (
          <button onClick={() => setShowAllAch(v => !v)}
            className="w-full mt-3 py-3 rounded-xl flex items-center justify-center gap-2 text-sm font-bold uppercase transition-all hover:bg-white/[0.04]"
            style={{ fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em", color: "rgba(255,255,255,0.35)", background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}>
            <ChevronDown className="w-4 h-4" style={{ transform: showAllAch ? "rotate(180deg)" : undefined, transition: "transform 0.2s" }} />
            {showAllAch ? "Show Less" : `Show ${filteredAch.length - 18} More`}
          </button>
        )}
        </>}
      </div>
      )}

      {/* ── Trophy Cabinet ── */}
      {(() => {
        const DIFF_COLORS: Record<string, string> = { amateur: "#94a3b8", club: "#4ade80", county: "#38bdf8", pro: "#ffd24a", elite: "#ff005c" };
        const DIFF_ORDER = ["amateur", "club", "county", "pro", "elite"];
        const byTour: Record<string, any[]> = {};
        tourTrophies.forEach((t: any) => {
          if (!byTour[t.slug]) byTour[t.slug] = [];
          byTour[t.slug].push(t);
        });
        const tourEntries = Object.entries(byTour).sort((a, b) => {
          const ta = a[1][0]; const tb = b[1][0];
          return (ta.tier - tb.tier) || (ta.sort_order - tb.sort_order);
        });
        const totalG = tourTrophies.reduce((s: number, t: any) => s + (t.gamerscore ?? 0), 0);

        return (
          <div className="pm-card" style={{ ["--pm-acc" as string]: "#ffd24a" } as CSSProperties}>
            <button className="w-full px-4 py-3 flex items-center gap-2" style={{ borderBottom: openTrophy ? "1px solid rgba(255,255,255,0.05)" : undefined }} onClick={() => setOpenTrophy(v => !v)}>
              <div style={{ background: "rgba(255,210,74,0.12)", borderRadius: "8px", padding: "6px" }}>
                <Trophy className="w-4 h-4" style={{ color: "#ffd24a" }} />
              </div>
              <h2 className="pm-metal uppercase flex-1 text-left" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 18, letterSpacing: "0.06em" }}>
                Tour trophies
              </h2>
              {tourTrophies.length > 0 && (
                <span className="text-xs font-black px-2 py-0.5 rounded"
                  style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.6rem", background: "rgba(255,210,74,0.12)", color: "#ffd24a" }}>
                  {tourTrophies.length} {tourTrophies.length === 1 ? "trophy" : "trophies"} · {totalG}G
                </span>
              )}
              <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200" style={{ color: "rgba(255,255,255,0.3)", transform: openTrophy ? "rotate(180deg)" : "rotate(0deg)" }} />
            </button>
            {tourRuns.length > 0 && (
              <div className="px-4 py-1.5 text-xs" style={{ color: "rgba(255,255,255,0.22)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.04em" }}>
                {tourRuns.length} tour run{tourRuns.length !== 1 ? "s" : ""} played
              </div>
            )}
            <div className={openTrophy ? "border-t" : "hidden"} style={{ borderColor: "rgba(255,255,255,0.05)" }}>
              {tourTrophies.length === 0 ? (
                <div className="px-4 py-8 flex flex-col items-center gap-3 text-center">
                  <div className="w-12 h-12 rounded-full flex items-center justify-center"
                    style={{ background: "rgba(255,210,74,0.07)", border: "1px solid rgba(255,210,74,0.12)" }}>
                    <Trophy className="w-5 h-5" style={{ color: "rgba(255,210,74,0.35)" }} />
                  </div>
                  <div>
                    <div className="text-sm font-bold uppercase tracking-wider"
                      style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.35)" }}>
                      No trophies yet
                    </div>
                    <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.2)" }}>
                      Enter Tour Mode and win an event to fill your cabinet
                    </div>
                  </div>
                  <a href="/tour"
                    className="mt-1 px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all hover:opacity-80"
                    style={{ fontFamily: "Oswald, sans-serif", background: "rgba(255,0,92,0.12)", border: "1px solid rgba(255,0,92,0.25)", color: "#ff005c" }}>
                    Enter Tour Mode →
                  </a>
                </div>
              ) : (
                <div className="px-4 pb-4 space-y-3">
                  <div className="pt-3 space-y-2">
                    {tourEntries.map(([slug, trophyList]) => {
                      const first = trophyList[0];
                      const sortedDiffs = DIFF_ORDER.filter(d => trophyList.some(t => t.difficulty === d));
                      return (
                        <div key={slug} className="flex items-center gap-3 py-2 border-b"
                          style={{ borderColor: "rgba(255,255,255,0.04)" }}>
                          <span className="text-lg shrink-0">{first.emoji}</span>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold truncate" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.75)" }}>
                              {first.tour_name}
                            </div>
                            <div className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontSize: "0.6rem" }}>
                              Tier {first.tier}
                            </div>
                          </div>
                          <div className="flex gap-1">
                            {sortedDiffs.map(d => (
                              <div key={d} className="w-5 h-5 rounded flex items-center justify-center"
                                title={d.charAt(0).toUpperCase() + d.slice(1)}
                                style={{ background: (DIFF_COLORS[d] ?? "#fff") + "20", border: `1px solid ${DIFF_COLORS[d] ?? "#fff"}40` }}>
                                <Trophy className="w-2.5 h-2.5" style={{ color: DIFF_COLORS[d] ?? "#fff" }} />
                              </div>
                            ))}
                          </div>
                          <span className="text-xs font-black ml-1" style={{ fontFamily: "Oswald, sans-serif", color: "#ffd24a", fontSize: "0.62rem" }}>
                            {trophyList.reduce((s: number, t: any) => s + (t.gamerscore ?? 0), 0)}G
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex justify-end">
                    <a href="/tour" className="text-xs font-bold uppercase tracking-widest transition-all hover:opacity-70"
                      style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.6rem", color: "#ff005c" }}>
                      Enter Tour Mode →
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}
      </>)}
    </div>

    {/* ── Session Detail Modal ── */}
    {selectedSession && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
        style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)" }}
        onClick={() => setSelectedSession(null)}>
        <div className="w-full max-w-2xl rounded-xl border overflow-hidden"
          style={{ background: "#0d0a1a", borderColor: "rgba(255,255,255,0.08)" }}
          onClick={e => e.stopPropagation()}>

          <div className="px-5 py-4 border-b flex items-center justify-between"
            style={{ borderColor: "rgba(255,255,255,0.06)" }}>
            <div>
              {/* Source badge */}
              {(() => {
                const mode = (selectedSession as any)?.session_data?.mode ?? null;
                const cfg: Record<string, { label: string; color: string }> = {
                  tour:       { label: "Tour Mode",    color: "#ffd24a" },
                  master501:  { label: "Master-501",   color: "#ff005c" },
                  bot:        { label: "vs Shadow Bot", color: "#00d4ff" },
                  "2p":       { label: "Head to Head", color: "#a78bfa" },
                  solo:       { label: "Solo Practice", color: "#22c55e" },
                };
                const c = cfg[mode] ?? { label: "Practice Session", color: "rgba(255,255,255,0.3)" };
                return (
                  <div className="text-xs font-bold uppercase tracking-widest mb-0.5"
                    style={{ fontFamily: "Oswald, sans-serif", color: c.color, fontSize: "0.5rem", letterSpacing: "0.14em" }}>
                    {c.label}
                  </div>
                );
              })()}
              <div className="text-base font-black uppercase mt-0.5"
                style={{ fontFamily: "Oswald, sans-serif", color: "#fff", letterSpacing: "0.05em" }}>
                {sessionDetailLoading ? "Loading…" : (selectedSession.game_type_name ?? "—")}
              </div>
              {!sessionDetailLoading && selectedSession.created_at && (
                <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>
                  {format(new Date(selectedSession.created_at), "d MMM yyyy · HH:mm")}
                  {selectedSession.detail && (
                    <span className="ml-2" style={{ color: "#a78bfa" }}>{selectedSession.detail}</span>
                  )}
                </div>
              )}
            </div>
            <button onClick={() => setSelectedSession(null)}
              className="p-1.5 rounded-lg transition-all hover:opacity-70"
              style={{ background: "rgba(255,255,255,0.05)" }}>
              <X className="w-4 h-4" style={{ color: "rgba(255,255,255,0.4)" }} />
            </button>
          </div>

          {sessionDetailLoading ? (
            <div className="py-10 flex justify-center">
              <div className="w-5 h-5 rounded-full border border-transparent animate-spin"
                style={{ borderTopColor: "#a78bfa" }} />
            </div>
          ) : (() => {
            const s = selectedSession;
            const isTwoPlayer = s.player2_id != null && s.p2_darts != null;
            const p1Won = s.winner_idx === 0;
            const p2Won = s.winner_idx === 1;
            const noResult = s.winner_idx === null;

            const p1Avg = s.p1_avg != null ? Number(s.p1_avg).toFixed(2) : null;
            const p2Avg = s.p2_avg != null ? Number(s.p2_avg).toFixed(2) : null;
            const p1Co  = Number(s.p1_checkout_attempts ?? 0) > 0
              ? Math.round((Number(s.p1_checkout_hits) / Number(s.p1_checkout_attempts)) * 100) : null;
            const p2Co  = Number(s.p2_checkout_attempts ?? 0) > 0
              ? Math.round((Number(s.p2_checkout_hits) / Number(s.p2_checkout_attempts)) * 100) : null;

            const StatRow = ({ label, p1Val, p2Val, highlight }: { label: string; p1Val: string | null; p2Val?: string | null; highlight?: "p1" | "p2" | "none" }) => (
              <div className="flex items-center py-2 border-b" style={{ borderColor: "rgba(255,255,255,0.04)" }}>
                <div className="w-20 text-right pr-3">
                  <span className="text-sm font-bold" style={{
                    fontFamily: "Oswald, sans-serif",
                    color: p1Val ? (highlight === "p1" ? "#22c55e" : "#fff") : "rgba(255,255,255,0.2)",
                    fontSize: "0.85rem"
                  }}>{p1Val ?? "—"}</span>
                </div>
                <div className="flex-1 text-center">
                  <span className="text-xs uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)", fontSize: "0.5rem" }}>{label}</span>
                </div>
                {isTwoPlayer && (
                  <div className="w-20 text-left pl-3">
                    <span className="text-sm font-bold" style={{
                      fontFamily: "Oswald, sans-serif",
                      color: p2Val ? (highlight === "p2" ? "#22c55e" : "#fff") : "rgba(255,255,255,0.2)",
                      fontSize: "0.85rem"
                    }}>{p2Val ?? "—"}</span>
                  </div>
                )}
              </div>
            );

            const betterAvg = p1Avg != null && p2Avg != null
              ? (Number(p1Avg) >= Number(p2Avg) ? "p1" : "p2") : "none";
            const betterCo  = p1Co != null && p2Co != null
              ? (p1Co >= p2Co ? "p1" : "p2") : "none";

            return (
              <div className="px-5 py-4 space-y-1">
                {isTwoPlayer && (
                  <div className="flex items-center pb-3 border-b" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
                    <div className="w-20 text-right pr-3">
                      <div className="text-sm font-black uppercase" style={{ fontFamily: "Oswald, sans-serif", color: p1Won ? "#22c55e" : noResult ? "rgba(255,255,255,0.4)" : "#ff005c", fontSize: "0.8rem" }}>
                        {s.p1_name ?? "P1"}
                      </div>
                      <div className="text-xs font-bold uppercase" style={{ fontFamily: "Oswald, sans-serif", color: p1Won ? "#22c55e" : noResult ? "rgba(255,255,255,0.25)" : "#ff005c", fontSize: "0.55rem" }}>
                        {noResult ? "DNF" : p1Won ? "WIN" : "LOSS"}
                      </div>
                    </div>
                    <div className="flex-1 text-center">
                      <span className="text-xs uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.15)", fontSize: "0.5rem" }}>vs</span>
                    </div>
                    <div className="w-20 text-left pl-3">
                      <div className="text-sm font-black uppercase" style={{ fontFamily: "Oswald, sans-serif", color: p2Won ? "#22c55e" : noResult ? "rgba(255,255,255,0.4)" : "#ff005c", fontSize: "0.8rem" }}>
                        {s.p2_name ?? "P2"}
                      </div>
                      <div className="text-xs font-bold uppercase" style={{ fontFamily: "Oswald, sans-serif", color: p2Won ? "#22c55e" : noResult ? "rgba(255,255,255,0.25)" : "#ff005c", fontSize: "0.55rem" }}>
                        {noResult ? "DNF" : p2Won ? "WIN" : "LOSS"}
                      </div>
                    </div>
                  </div>
                )}

                {!isTwoPlayer && (
                  <div className="pb-3 border-b" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
                    <div className="text-sm font-black uppercase" style={{ fontFamily: "Oswald, sans-serif", color: noResult ? "rgba(255,255,255,0.4)" : p1Won ? "#22c55e" : "#ff005c", fontSize: "0.8rem" }}>
                      {noResult ? "DNF" : p1Won ? "Win" : "Loss"}
                    </div>
                  </div>
                )}

                <StatRow label="3-dart avg" p1Val={p1Avg} p2Val={p2Avg} highlight={betterAvg} />
                <StatRow label="Darts thrown" p1Val={s.p1_darts != null ? String(s.p1_darts) : null} p2Val={s.p2_darts != null ? String(s.p2_darts) : null} />
                <StatRow label="180s" p1Val={Number(s.p1_180s) > 0 ? String(s.p1_180s) : null} p2Val={s.p2_180s != null ? (Number(s.p2_180s) > 0 ? String(s.p2_180s) : null) : undefined} />
                <StatRow label="Checkout %" p1Val={p1Co != null ? `${p1Co}%` : null} p2Val={p2Co != null ? `${p2Co}%` : undefined} highlight={betterCo} />
                <StatRow label="Checkout hits" p1Val={Number(s.p1_checkout_hits ?? 0) > 0 ? `${s.p1_checkout_hits}/${s.p1_checkout_attempts}` : null}
                  p2Val={Number(s.p2_checkout_hits ?? 0) > 0 ? `${s.p2_checkout_hits}/${s.p2_checkout_attempts}` : null} />
                {s.duration_seconds != null && (
                  <div className="pt-2 text-center">
                    <span className="text-xs" style={{ color: "rgba(255,255,255,0.18)", fontFamily: "Oswald, sans-serif", fontSize: "0.58rem" }}>
                      Duration: {Math.floor(s.duration_seconds / 60)}m {s.duration_seconds % 60}s
                    </span>
                  </div>
                )}
                <ScorecardView
                  session_data={(s as any).session_data}
                  game_type_key={s.game_type_key ?? null}
                  p1_name={(s as any).p1_name ?? null}
                  p2_name={(s as any).p2_name ?? null}
                />
              </div>
            );
          })()}
        </div>
      </div>
    )}
    </>
  );
}

/** "LATE JOINER" tag on the profile while they're a late joiner this month. */
function LateJoinerTag({ playerId }: { playerId: number }) {
  return <LateTag on={useIsLateJoiner(playerId)} />;
}
