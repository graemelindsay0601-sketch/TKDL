import { PracticeBoardCam } from "@/components/practice-board-cam";
import { PageHero } from "@/components/premium/Premium";
import { DailyDrill } from "@/components/DailyDrill";
import { GhostBanner, type GhostLeg } from "@/components/GhostRace";
import { ShadowCoach } from "@/components/shadow/ShadowCoach";
import { useState, useEffect, useRef } from "react";
import { NearlyThere } from "@/components/achievements-v2/NearlyThere";
import { createPortal } from "react-dom";
import { useSearch } from "wouter";
import { useListPlayers } from "@workspace/api-client-react";
import { useCurrentPlayer } from "@/context/auth";
import { useCosmeticsCatalog, resultThemeColor, checkoutEffect, scorerThemeColor as scorerThemeColorHelper } from "@/lib/cosmetics";
import { CheckoutBurst } from "@/components/CheckoutBurst";
import { useToast } from "@/hooks/use-toast";
import { Dumbbell, Trophy, RotateCcw, ChevronRight, BookOpen, Info, Zap, Bot, Cpu, Users, Ghost, User, Target, Clock, X, Search, Star, ChevronDown, Sparkles, ArrowUp, UsersRound } from "lucide-react";
import { groupCapable, GROUP_MIN, GROUP_MAX } from "@/lib/group-game-rules";
import { EvidenceConfirm } from "@/components/practice/EvidenceConfirm";
import { EvidenceSummary } from "@/components/practice/EvidenceSummary";
import { GameScorer, type GameTypeOption, type GameResult, type PracticeStats } from "@/components/game-scorer";
import { CustomHandicapCard, CUSTOM_HANDICAP_KEY } from "@/components/custom-handicap-picker";
import { RulesModal } from "@/components/rules-modal";
import { MatchStatsCard } from "@/components/match-stats-card";
import {
  BOT_PERSONAS, BOT_LEVELS, getBotConfig, botLevelForAverage, numLevelConfig, numLevelLabel, numLevelColor,
  type BotPersona, type BotConfig, type ShadowProfile,
} from "@/lib/bot-engine";
import {
  LevelBotPicker, PersonaCard, ShadowPlayerPicker, LegendPicker,
  type SoloBotMode, type ShadowProfileData, type ShadowProfileLocked, type ShadowProfileResult,
} from "@/components/BotPickers";
import { useWakeLock, useZoomLock, useExitGuard, readMatchSnapshot, writeMatchSnapshot, clearMatchSnapshot } from "@/lib/nativeParity";
import { SnapStateProvider, type SnapValues } from "@/lib/snap-state";
import { ResumeMatchCard } from "@/components/ResumeMatchCard";
import "@/styles/practice-refresh.css";
import "./play-wizard.css";
import "@/styles/practice-wizard.css";
import { PlayerPickButton } from "@/components/PlayerPicker";
import { useFeature } from "@/lib/useFeature";

type Player = { id: number; name: string; points: number; elo: number; status: string; isActive: boolean };

type SetupData = {
  p1: Player;
  p2: Player | null;
  gameType: GameTypeOption;
  solo: boolean;
  soloPlay?: boolean;
  botName?: string;
  botSubtitle?: string;
  botFlag?: string;
  botColor?: string;
  botConfig?: BotConfig;
  legs?: number;
  setsToWin?: number;
  legsToWinSet?: number;
  bullUp?: boolean;
  shadowPlayerId?: number;
  /** Playing a Legend shadow (a past season's top 3, frozen). */
  shadowLegendId?: number;
  /** Group game: every player in throwing order (3–8, p1 first). */
  group?: Player[];
};

const TABS = [
  { key: "competitive", label: "Match games" },
  { key: "practice",    label: "Practice drills" },
  { key: "party",       label: "Party games" },
  { key: "mini-games",  label: "Mini-Games"  },
];

/** Engines whose scorers support Solo Training (one player, no opponent). */
const GROUP_COLORS = ["#22c55e", "#ee0a78", "#ffd24a", "#38bdf8", "#f97316", "#a78bfa", "#f43f5e", "#2dd4bf"];
const SOLO_ENGINES = new Set(["X01", "Cricket", "Sequence", "CountUp", "HalveIt", "NinetyNine"]);

// Expandable, favouritable game card — click the body to select the game
// for setup, click the star to favourite it (device-local, see
// PRACTICE_REDESIGN_BUILD_PLAN.md Phase 1), click the chevron to reveal a
// bit more detail plus a link into the existing RulesModal for the full
// text. All three are separate hit targets (star/chevron stopPropagation
// so they don't also select the game).
function GameCard({ gt, selected, expanded, isFav, onSelect, onToggleExpand, onToggleFav, onRules, accent = "#00e5a0" }: {
  accent?: string; gt: GameTypeOption; selected: boolean; expanded: boolean; isFav: boolean;
  onSelect: () => void; onToggleExpand: () => void; onToggleFav: () => void; onRules: () => void;
}) {
  return (
    <div id={`game-card-${gt.key}`} onClick={onSelect} className={`pw-game ${selected ? "on" : ""}`}
      style={{ ["--gc" as string]: accent, gridColumn: expanded ? "1 / -1" : undefined }}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="font-bold text-sm truncate" style={{ fontFamily: "Oswald, sans-serif", color: "#fff", letterSpacing: "0.04em", fontSize: 17, textTransform: "uppercase" }}>
            {gt.name}
          </div>
          {!expanded && (
            <div className="text-xs mt-0.5 leading-tight line-clamp-2" style={{ color: "rgba(255,255,255,0.3)" }}>
              {gt.description}
            </div>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button onClick={e => { e.stopPropagation(); onToggleFav(); }} className="p-1 rounded"
            style={{ color: isFav ? "#ffd24a" : "rgba(255,255,255,0.2)", cursor: "pointer" }} title={isFav ? "Remove favourite" : "Add favourite"}>
            <Star className="w-3.5 h-3.5" fill={isFav ? "#ffd24a" : "none"} />
          </button>
          <button onClick={e => { e.stopPropagation(); onToggleExpand(); }} className="p-1 rounded"
            style={{ color: "rgba(255,255,255,0.25)", cursor: "pointer" }} title="More info">
            <ChevronDown className="w-3.5 h-3.5 transition-transform" style={{ transform: expanded ? "rotate(180deg)" : "none" }} />
          </button>
        </div>
      </div>
      {expanded && (
        <div className="mt-2" onClick={e => e.stopPropagation()}>
          <p className="text-xs leading-relaxed mb-2.5" style={{ color: "rgba(255,255,255,0.55)" }}>{gt.description}</p>
          <button onClick={onRules} className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5"
            style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}>
            <BookOpen className="w-3.5 h-3.5" />Full rules
          </button>
        </div>
      )}
    </div>
  );
}

// ── Setup Screen ───────────────────────────────────────────────────────────────
function SetupScreen({ onStart }: { onStart: (d: SetupData) => void }) {
  const { data: playersData }   = useListPlayers();
  const currentPlayer           = useCurrentPlayer();
  const [gameTypes, setGameTypes] = useState<GameTypeOption[]>([]);
  const [mode, setMode]           = useState<"2p" | "bot" | "solo" | "group">("2p");
  // Group game: how many are playing and who (slot 0 mirrors Player 1).
  const [groupCount, setGroupCount] = useState(3);
  const [groupIds, setGroupIds]     = useState<string[]>(Array(GROUP_MAX).fill(""));
  const [botMode, setBotMode]     = useState<SoloBotMode>("level");
  const [selectedLevel, setLevel] = useState<number | null>(null);
  const [selectedPersona, setPersona] = useState<BotPersona | null>(null);
  const [selectedShadowId, setShadowId] = useState<number | null>(null);
  const [shadowProfiles, setShadowProfiles] = useState<Record<number, ShadowProfileResult>>({});
  const [shadowEra, setShadowEra] = useState("all");
  // Picking an era (current / peak / a month) reloads that shadow's profile for it.
  useEffect(() => {
    if (selectedShadowId == null) return;
    let live = true;
    fetch(`/api/players/${selectedShadowId}/shadow-profile?era=${encodeURIComponent(shadowEra)}`).then(r => r.json())
      .then((d: ShadowProfileResult) => { if (live && d) setShadowProfiles(prev => ({ ...prev, [selectedShadowId]: d })); }).catch(() => {});
    return () => { live = false; };
  }, [selectedShadowId, shadowEra]);
  const [p1Id, setP1Id]           = useState("");
  const [p2Id, setP2Id]           = useState("");
  const [selectedGame, setGame]   = useState<GameTypeOption | null>(null);
  // Switching to Solo Training drops a picked game that can't be played alone.
  useEffect(() => { if (mode === "solo" && selectedGame && !SOLO_ENGINES.has(selectedGame.engine)) setGame(null); }, [mode, selectedGame]);
  useEffect(() => { if (mode === "group" && selectedGame && !groupCapable(selectedGame)) setGame(null); }, [mode, selectedGame]);
  const [rulesGame, setRulesGame] = useState<GameTypeOption | null>(null);
  const [formatMode, setFormatMode] = useState<"legs" | "sets">("legs");
  const [selectedLegs, setSelectedLegs] = useState(1);
  const [selectedSets, setSelectedSets] = useState({ sets: 3, legsPerSet: 3 });
  const [bullUp, setBullUp]             = useState(false);
  const [gameLb, setGameLb]             = useState<any[]>([]);

  // ── Self-play unlocks: locked "Play a Pro" personas + Preview Pass ────────
  // See SELF_PLAY_UNLOCKS_BUILD_PLAN.md. activeUnlockIds is fetched once
  // per logged-in player and updated optimistically on a successful
  // purchase — the backend is the source of truth (routes/self-play-unlocks.ts),
  // this is just avoiding a full refetch after every unlock click.
  const LOCKED_PERSONA_IDS = ["luke_harbours", "luca_scrawler"];
  const [selfPlayCatalog, setSelfPlayCatalog] = useState<Record<string, { price: number; name: string }>>({});
  const [activeUnlockIds, setActiveUnlockIds] = useState<Set<string>>(new Set());
  const [unlockingId, setUnlockingId]   = useState<string | null>(null);
  const [unlockError, setUnlockError]   = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/self-play-unlocks/catalog").then(r => r.json())
      .then((rows: any[]) => {
        const map: Record<string, { price: number; name: string }> = {};
        for (const row of rows) map[row.id] = { price: row.price, name: row.name };
        setSelfPlayCatalog(map);
      }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentPlayer?.playerId) return;
    fetch(`/api/players/${currentPlayer.playerId}/self-play-unlocks`, { credentials: "include" })
      .then(r => r.ok ? r.json() : { activeIds: [] })
      .then((d: { activeIds: string[] }) => setActiveUnlockIds(new Set(d.activeIds)))
      .catch(() => {});
  }, [currentPlayer?.playerId]);

  const hasPreviewPass = activeUnlockIds.has("persona-preview-pass");
  function isPersonaLocked(personaId: string): boolean {
    if (!LOCKED_PERSONA_IDS.includes(personaId)) return false;
    if (hasPreviewPass) return false;
    return !activeUnlockIds.has(`persona-${personaId}`);
  }
  async function unlockSelfPlay(unlockId: string) {
    if (!currentPlayer?.playerId || unlockingId) return;
    setUnlockingId(unlockId);
    setUnlockError(null);
    try {
      const res = await fetch(`/api/players/${currentPlayer.playerId}/self-play-unlocks/purchase`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unlockId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setUnlockError(data.error || "Purchase failed"); return; }
      setActiveUnlockIds(prev => new Set(prev).add(unlockId));
    } catch {
      setUnlockError("Couldn't reach the server — try again in a moment.");
    } finally {
      setUnlockingId(null);
    }
  }

  // ── Game browser: search / category filter / favourites / expand ──────────
  // Replaces the old fixed 4-tab switcher — see PRACTICE_REDESIGN_BUILD_PLAN.md
  // Phase 1. Favourites are device-local (localStorage), not per-player —
  // Practice is a shared walk-up screen with no login requirement (same
  // reasoning as the no-auth practice-session routes on the backend), so a
  // per-player favourites list isn't the right shape here without knowing
  // who's about to play before they've even picked a game.
  const [gameSearch, setGameSearch]     = useState("");
  const [activeCat, setActiveCat]       = useState<string>("all");
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(new Set());
  const [expandedKey, setExpandedKey]   = useState<string | null>(null);
  const [favorites, setFavorites]       = useState<Set<string>>(new Set());
  const [showBackTop, setShowBackTop]   = useState(false);
  // Three steps (Who, What, Ready), the same flow as the Match Scorer.
  const [pStep, setPStep] = useState<1 | 2 | 3>(1);
  // Real numbers for the setup screens: the player's practice totals and their last tries at the chosen game.
  const [pStats, setPStats] = useState<{ total_sessions?: number; avg_three_dart?: string | number | null; best_session_avg?: string | number | null } | null>(null);
  const [recent, setRecent] = useState<{ id: number; avg: string | number | null; won: boolean | null; created_at: string }[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("tkdl_practice_favorites");
      if (raw) setFavorites(new Set(JSON.parse(raw)));
    } catch { /* ignore — favourites are a convenience, not load-bearing */ }
  }, []);
  function toggleFavorite(key: string) {
    setFavorites(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      try { localStorage.setItem("tkdl_practice_favorites", JSON.stringify([...next])); } catch {}
      return next;
    });
  }
  useEffect(() => {
    const owner = document.querySelector("main");
    const onScroll = () => setShowBackTop((owner?.scrollTop ?? window.scrollY) > 480);
    const target = owner ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, []);

  // Deep-link from the Coach tab's "Start This Drill" button (account.tsx) —
  // previously that link passed the drill's display title as an unused
  // `?drill=` param that this page never read, so clicking it just opened a
  // blank practice setup with no indication of what to actually do. Now the
  // drill's real instructions/target/duration ride along and are surfaced
  // here so the player can see and follow them while they pick their game.
  const search = useSearch();
  const [dismissedDrill, setDismissedDrill] = useState(false);
  const coachDrill = (() => {
    const params = new URLSearchParams(search);
    const title = params.get("drillTitle");
    if (!title) return null;
    return {
      title,
      instructions: params.get("drillInstructions") ?? "",
      target:       params.get("drillTarget") ?? "",
      duration:     params.get("drillDuration") ?? "",
    };
  })();

  useEffect(() => {
    fetch("/api/game-types").then(r => r.json()).then(setGameTypes).catch(() => {});
  }, []);

  // Deep link from the daily drill: ?game=<key>&solo=1 picks the game (and solo mode) once the games have loaded.
  // A ?game= link (e.g. a Shadow Bot "Work on it" drill) picks that game, once per link,
  // including when it's followed from this page itself.
  const [linkedFor, setLinkedFor] = useState<string | null>(null);
  useEffect(() => {
    if (linkedFor === search || !gameTypes.length) return;
    const params = new URLSearchParams(search), key = params.get("game");
    setLinkedFor(search);
    // ?shadow=<playerId> (from a haunt): straight to playing that player's shadow.
    const sh = Number(params.get("shadow"));
    if (sh) { setMode("bot"); setBotMode("shadow"); setShadowEra("all"); setShadowId(sh); }
    if (!key) return;
    const gt = gameTypes.find(g => g.key === key);
    if (gt) { setGame(gt); if (params.get("solo") === "1") setMode("solo"); setPStep(3); }
  }, [gameTypes, search, linkedFor]);

  useEffect(() => {
    const key = selectedGame?.key;
    if (!key) { setGameLb([]); return; }
    fetch(`/api/practice/game-leaderboard?gameTypeKey=${encodeURIComponent(key)}`)
      .then(r => r.json())
      .then(setGameLb)
      .catch(() => setGameLb([]));
  }, [selectedGame]);

  const players = (playersData as Player[] | undefined)?.filter(p => p.isActive !== false) ?? [];
  useEffect(() => {
    setPStats(null);
    if (!p1Id) return;
    fetch(`/api/players/${p1Id}/practice-stats`).then(r => (r.ok ? r.json() : null)).then(setPStats).catch(() => {});
  }, [p1Id]);
  useEffect(() => {
    setRecent([]);
    if (!p1Id || !selectedGame?.key || pStep !== 3) return;
    fetch(`/api/players/${p1Id}/practice-sessions?gameTypeKey=${encodeURIComponent(selectedGame.key)}`)
      .then(r => (r.ok ? r.json() : [])).then(d => setRecent(Array.isArray(d) ? d.slice(0, 5) : [])).catch(() => {});
  }, [p1Id, selectedGame?.key, pStep]);

  useEffect(() => {
    if (players.length === 0 || p1Id) return;
    const defaultId = currentPlayer ? players.find(p => p.id === currentPlayer.playerId)?.id : null;
    // Shared device (nobody logged in): no one is picked until they tap.
    if (defaultId) setP1Id(String(defaultId));
  }, [players.length, currentPlayer?.playerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const p1      = players.find(p => p.id === Number(p1Id));
  const p2      = mode === "2p" ? (players.find(p => p.id === Number(p2Id)) ?? null) : null;
  // Group game: Player 1 plus the extra slots, in throwing order.
  const groupPlayers = mode === "group" ? [p1 ?? null, ...groupIds.slice(1, groupCount).map(id => players.find(p => p.id === Number(id)) ?? null)] : [];
  const groupReady = groupPlayers.length === groupCount && groupPlayers.every(Boolean) && new Set(groupPlayers.map(p => p!.id)).size === groupCount;
  const setGroupSlot = (i: number, id: string) => setGroupIds(prev => prev.map((x, k) => (k === i ? id : x === id && id ? "" : x)));

  // Load shadow profiles when Player Clone tab is selected
  useEffect(() => {
    if (botMode !== "shadow" || mode !== "bot" || players.length === 0) return;
    const needed = players.filter(p => !(p.id in shadowProfiles));
    if (needed.length === 0) return;
    Promise.all(needed.map(p =>
      fetch(`/api/players/${p.id}/shadow-profile`).then(r => r.json())
        .then((d: ShadowProfileResult) => ({ id: p.id, data: d }))
        .catch(() => ({ id: p.id, data: null as unknown as ShadowProfileResult }))
    )).then(results => {
      setShadowProfiles(prev => {
        const next = { ...prev };
        for (const r of results) if (r.data) next[r.id] = r.data;
        return next;
      });
    });
  }, [botMode, mode, players.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const botReady = mode === "bot" ? (
    botMode === "level" ? selectedLevel !== null :
    botMode === "pro"   ? selectedPersona !== null :
    /* shadow */          (selectedShadowId !== null && shadowProfiles[selectedShadowId] && !(shadowProfiles[selectedShadowId] as ShadowProfileLocked).locked)
  ) : true;
  const canStart = !!p1 && !!selectedGame && (
    mode === "2p" ? (!!p2 && p1.id !== Number(p2Id)) :
    mode === "group" ? groupReady :
    mode === "bot" ? botReady :
    true
  );

  const CAT_COLOR: Record<string, string> = {
    competitive: "#38bdf8",
    practice: "#a78bfa",
    party: "#ee0a78",
    "mini-games": "#ffd24a",
  };
  // Solo Training only lists games whose scorer can actually be played alone; the rest
  // would hand turns to a "CPU" player 2 with no CPU behind it.
  // The Gauntlet is a head-to-head match format for the live scorer (no bot or solo version), so not in Practice.
  const enabledGames = gameTypes.filter(g => g.enabled !== false && g.engine !== "Gauntlet" && (mode !== "solo" || SOLO_ENGINES.has(g.engine)) && (mode !== "group" || groupCapable(g)));
  const totalGames = enabledGames.length;
  const catCounts: Record<string, number> = {};
  for (const t of TABS) catCounts[t.key] = enabledGames.filter(g => g.category === t.key).length;
  const searchQ = gameSearch.trim().toLowerCase();
  const passesSearch = (g: GameTypeOption) => !searchQ || g.name.toLowerCase().includes(searchQ) || g.description.toLowerCase().includes(searchQ);
  const activeCats = activeCat === "all" ? TABS.map(t => t.key) : [activeCat];
  const visibleGames = enabledGames.filter(g => activeCats.includes(g.category) && passesSearch(g));
  const shownCount = visibleGames.length;
  const favGames = enabledGames.filter(g => favorites.has(g.key));

  function toggleCatCollapsed(cat: string) {
    setCollapsedCats(prev => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat); else next.add(cat);
      return next;
    });
  }
  function jumpToGame(gt: GameTypeOption) {
    setActiveCat("all"); setGameSearch("");
    setCollapsedCats(prev => { const n = new Set(prev); n.delete(gt.category); return n; });
    setExpandedKey(gt.key);
    requestAnimationFrame(() => {
      document.getElementById(`game-card-${gt.key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
  function surpriseMe() {
    const pool = visibleGames.length ? visibleGames : enabledGames;
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    setGame(pick);
    jumpToGame(pick);
  }

  function formatProps() {
    const isX01 = selectedGame?.key?.startsWith("x01") || selectedGame?.key?.startsWith("501") || selectedGame?.key?.startsWith("301");
    if (!isX01) return {};
    if (formatMode === "sets") {
      // The picker asks "first to": sets to win the match and legs to win a
      // set. The scorer takes best-of counts (it wins at ceil(n / 2)), so
      // first to N is best of 2N - 1.
      const bestOfSets = selectedSets.sets * 2 - 1;
      const bestOfLegs = selectedSets.legsPerSet * 2 - 1;
      return { legs: bestOfLegs, setsToWin: bestOfSets, legsToWinSet: bestOfLegs };
    }
    if (selectedLegs > 1) return { legs: selectedLegs };
    return {};
  }

  function buildSetupData(): SetupData {
    const fmt = formatProps();
    if (mode === "2p") return { p1: p1!, p2: p2!, gameType: selectedGame!, solo: false, bullUp, ...fmt };
    if (mode === "group") return { p1: p1!, p2: null, gameType: selectedGame!, solo: false, group: groupPlayers as Player[], ...fmt };
    if (mode === "solo") return { p1: p1!, p2: null, gameType: selectedGame!, solo: true, soloPlay: true, ...fmt };
    if (botMode === "level" && selectedLevel !== null) {
      const color = numLevelColor(selectedLevel);
      return {
        p1: p1!, p2: null, gameType: selectedGame!, solo: true, bullUp,
        botName: `Level ${selectedLevel} Bot`,
        botSubtitle: `${numLevelLabel(selectedLevel)} · ${numLevelConfig(selectedLevel).avg} avg`,
        botFlag: undefined,
        botColor: color,
        botConfig: numLevelConfig(selectedLevel),
        ...fmt,
      };
    }
    if (botMode === "shadow" && selectedShadowId !== null) {
      const prof = shadowProfiles[selectedShadowId] as ShadowProfileData;
      const shadowPlayer = players.find(p => p.id === selectedShadowId)!;
      const sp: ShadowProfile = {
        playerId: selectedShadowId,
        playerName: shadowPlayer.name,
        totalDarts: prof.totalDarts,
        primarySeg: prof.primarySeg,
        treblePct: prof.treblePct,
        singlePct: prof.singlePct,
        checkoutSegs: prof.checkoutSegs,
        doubleHitPct: prof.doubleHitPct,
        computedAvg: prof.computedAvg,
        scoringDist: prof.scoringDist,
        doubleRates: prof.doubleRates,
        doubleRateAttempts: prof.doubleRateAttempts,
        doubleRateHits: prof.doubleRateHits,
        doubleAttempts: prof.doubleAttempts,
        doubleHits: prof.doubleHits,
        pressureDoubleHitPct: prof.pressureDoubleHitPct,
        thin: prof.thin,
        eraLabel: prof.eraLabel,
        cricket: (prof as { cricket?: ShadowProfile["cricket"] }).cricket,
      };
      return {
        p1: p1!, p2: null, gameType: selectedGame!, solo: true, bullUp,
        botName: `${shadowEra.startsWith("legend:") ? "Legend" : "Shadow"} ${shadowPlayer.name}`,
        botSubtitle: `${prof.era && prof.era !== "all" ? prof.eraLabel : "Player Clone"} · ${Number(prof.computedAvg).toFixed(1)} avg`,
        botFlag: "👻",
        botColor: "#a78bfa",
        botConfig: { ...getBotConfig(botLevelForAverage(Number(prof.computedAvg) || 0)), shadowProfile: sp },
        shadowPlayerId: selectedShadowId,
        shadowLegendId: shadowEra.startsWith("legend:") ? Number(shadowEra.slice(7)) : undefined,
        ...fmt,
      };
    }
    const persona = selectedPersona!;
    const lvl = BOT_LEVELS[persona.level];
    return {
      p1: p1!, p2: null, gameType: selectedGame!, solo: true, bullUp,
      botName: persona.name,
      botSubtitle: `${persona.nickname} · ${lvl.label} · ${persona.avg} avg`,
      botFlag: persona.flag,
      botColor: lvl.color,
      botConfig: getBotConfig(persona.level),
      ...fmt,
    };
  }

  return (
    <>
    <div className="practice-refresh max-w-5xl mx-auto space-y-6">
      {/* Header: steps, like the Match Scorer */}
      <div className="msw-hdr pw-hdr">
        <button type="button" className="msw-x" aria-label={pStep > 1 ? "Back" : "Practice"} onClick={() => { if (pStep > 1) setPStep(st => (st - 1) as 1 | 2 | 3); }}>
          {pStep > 1 ? <ChevronRight className="w-4 h-4" style={{ transform: "rotate(180deg)" }} /> : <Dumbbell className="w-4 h-4" />}
        </button>
        <div className="t">{pStep === 1 ? "Practice" : `${mode === "2p" ? `${p1?.name ?? "?"} v ${p2?.name ?? "?"}` : mode === "group" ? `${groupCount} players` : mode === "bot" ? `${p1?.name ?? "?"} v bot` : `${p1?.name ?? "?"} · solo`}${pStep === 3 && selectedGame ? ` · ${selectedGame.name}` : ""}`}</div>
        <div className="msw-steps">{[1, 2, 3].map(n => <i key={n} className={n === pStep ? "on" : n < pStep ? "done" : ""} />)}</div>
      </div>

      {pStep === 1 && (<>
      <div className="msw-fmt pw-fmt" role="group" aria-label="Choose who is playing">
        {([["solo", "Solo"], ["2p", "2 players"], ["bot", "vs Bot"], ["group", "Group"]] as const).map(([v, l]) => (
          <button key={v} type="button" className={mode === v ? "on" : ""} onClick={() => setMode(v)}>{l}</button>
        ))}
      </div>
      <div className="msw-big">{mode === "2p" || mode === "group" ? <>Who's<br /><span>playing?</span></> : <>Who's<br /><span>practising?</span></>}</div>

      {/* Players: tap to pick. Solo / vs Bot: one player. 2 players: tap two. Group: tap them in throwing order. */}
      {(() => {
        const picked: string[] = mode === "2p" ? [p1Id, p2Id] : mode === "group" ? [p1Id, ...groupIds.slice(1, groupCount)] : [p1Id];
        const need = picked.length;
        const tap = (id: string) => {
          const at = picked.indexOf(id);
          const next = [...picked];
          if (at >= 0) next[at] = "";
          else if (need === 1) next[0] = id;
          else { const free = next.indexOf(""); next[free < 0 ? need - 1 : free] = id; }
          if (mode === "2p") { setP1Id(next[0]); setP2Id(next[1]); }
          else if (mode === "group") { setP1Id(next[0]); setGroupIds(g => g.map((x, k) => (k === 0 ? x : k < groupCount ? next[k] ?? "" : x))); }
          else setP1Id(next[0]);
        };
        const av = (p: Player) => { const u = (p as Player & { avatarUpdatedAt?: string | null }).avatarUpdatedAt; return u ? <img src={`/api/players/${p.id}/avatar-image?v=${encodeURIComponent(u)}`} alt="" /> : p.name[0]?.toUpperCase(); };
        const colors = ["#00e5a0", "#ff005c", ...GROUP_COLORS.slice(2)];
        const ringFor = (id: string, k: number) => {
          const p = players.find(x => String(x.id) === id);
          return (
            <div key={k} className="pw-slot">
              <div className={`msw-ring ${p ? "" : "empty"}`} style={p ? { borderColor: colors[k % colors.length], boxShadow: `0 0 0 6px ${colors[k % colors.length]}26, 0 0 24px ${colors[k % colors.length]}` } : undefined}>
                {p ? av(p) : "?"}
              </div>
              <b>{p?.name ?? (need === 1 ? "Player" : `Player ${k + 1}`)}</b>
              <small style={p ? { color: colors[k % colors.length] } : undefined}>{p ? (p.id === currentPlayer?.playerId ? "YOU" : `${p.points} PTS`) : "TAP BELOW"}</small>
            </div>
          );
        };
        return (<>
          <div className={`pw-face n${Math.min(need, 4)}`}>{picked.slice(0, need > 4 ? 4 : need).map((id, k) => ringFor(id, k))}{need > 4 && <div className="pw-more">+{need - 4}</div>}</div>
          {need === 1 && p1 && pStats && (
            <div className="pw-stats">
              <div><b>{pStats.total_sessions ?? 0}</b><small>Sessions</small></div>
              <div><b>{pStats.avg_three_dart != null ? Number(pStats.avg_three_dart).toFixed(1) : "—"}</b><small>Average</small></div>
              <div><b>{pStats.best_session_avg != null ? Number(pStats.best_session_avg).toFixed(1) : "—"}</b><small>Best avg</small></div>
            </div>
          )}
          <div className="msw-lbl">{need === 1 ? (currentPlayer ? "Or practise as someone else" : "Tap who's practising") : `Tap ${need} players${mode === "group" ? " in throwing order" : ""}`}</div>
          <div className="msw-grid">
            {[...players].sort((a, b) => (b.id === currentPlayer?.playerId ? 1 : 0) - (a.id === currentPlayer?.playerId ? 1 : 0) || (b.points ?? 0) - (a.points ?? 0)).map(p => {
              const at = picked.indexOf(String(p.id));
              return (
                <button type="button" key={p.id} className={`msw-pl ${at >= 0 ? "pw-on" : ""}`} style={at >= 0 ? { ["--pc" as string]: colors[at % colors.length] } : undefined} onClick={() => tap(String(p.id))}>
                  {at >= 0 && need > 1 && <span className="tb">{at + 1}</span>}
                  <div className="a">{av(p)}</div>
                  <b>{p.name}</b><small>{p.id === currentPlayer?.playerId ? "you" : `${p.points} pts`}</small>
                </button>
              );
            })}
          </div>
        </>);
      })()}

      {/* Group game: how many and who (Player 1 is chosen above) */}
      {mode === "group" && (
        <div className="practice-group pdc-card p-3 space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>Number of players:</span>
            <div className="flex gap-1 flex-wrap">
              {Array.from({ length: GROUP_MAX - GROUP_MIN + 1 }, (_, k) => GROUP_MIN + k).map(n => (
                <button key={n} onClick={() => setGroupCount(n)} aria-pressed={groupCount === n}
                  className="w-9 h-9 rounded-lg font-bold text-sm"
                  style={{
                    fontFamily: "Oswald, sans-serif",
                    background: groupCount === n ? "rgba(255,210,74,0.15)" : "rgba(255,255,255,0.04)",
                    border: `1px solid ${groupCount === n ? "rgba(255,210,74,0.4)" : "rgba(255,255,255,0.08)"}`,
                    color: groupCount === n ? "#ffd24a" : "rgba(255,255,255,0.4)",
                    cursor: "pointer",
                  }}>{n}</button>
              ))}
            </div>
          </div>
          <p className="text-xs" style={{ color: "rgba(255,255,255,0.4)" }}>
            Group games so far: the X01 games, Cricket, Killer and the Around the World family. More are on the way; head-to-head games (Tennis, Battleship, Noughts &amp; Crosses…) stay two-player.
          </p>
        </div>
      )}

      {/* Solo Play info */}
      {mode === "solo" && (
        <div className="flex items-start gap-3 px-4 py-3 rounded-xl"
          style={{ background: "rgba(167,139,250,0.06)", border: "1px solid rgba(167,139,250,0.2)" }}>
          <User className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "#a78bfa" }} />
          <div>
            <div className="text-xs font-black uppercase tracking-widest mb-0.5" style={{ fontFamily: "Oswald, sans-serif", color: "#a78bfa" }}>Solo Practice Mode</div>
            <p className="text-xs" style={{ color: "rgba(255,255,255,0.4)" }}>
              No opponent. Just you and the board. Works with X01, Cricket and the solo drills (Around the World, Halve-It, Bob's 27, Count-Up, 99 Darts and more); for the rest, pick Two-player or Play against a bot.
            </p>
          </div>
        </div>
      )}

      {/* CPU Opponent (Bot mode) */}
      {mode === "bot" && (
        <div>
          <h2 className="text-sm font-bold uppercase tracking-widest mb-3" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            Choose Your Opponent
          </h2>
          {/* Level Bot / Play a Pro / Player Clone tabs */}
          <div className="flex gap-1 p-1 rounded-xl mb-4"
            style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}>
            {([
              { key: "level"  as SoloBotMode, label: "Level Bot",     icon: <Cpu   className="w-3.5 h-3.5" /> },
              { key: "pro"    as SoloBotMode, label: "Play a Pro",    icon: <Trophy className="w-3.5 h-3.5" /> },
              { key: "shadow" as SoloBotMode, label: "Player Clone",  icon: <Ghost  className="w-3.5 h-3.5" /> },
            ]).map(({ key, label, icon }) => (
              <button key={key} onClick={() => setBotMode(key)}
                className="flex-1 py-1.5 text-xs font-bold uppercase rounded-lg transition-all flex items-center justify-center gap-1.5"
                style={{
                  fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em", cursor: "pointer",
                  background: botMode === key ? "rgba(167,139,250,0.15)" : "transparent",
                  color: botMode === key ? "#a78bfa" : "rgba(255,255,255,0.3)",
                  border: botMode === key ? "1px solid rgba(167,139,250,0.3)" : "1px solid transparent",
                }}>
                {icon}{label}
              </button>
            ))}
          </div>

          {botMode === "level" ? (
            <div>
              <p className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
                Pick a difficulty from 1 (pub rookie) to 20 (world-class). Stats scale smoothly with each level.
              </p>
              <LevelBotPicker selected={selectedLevel} onSelect={setLevel} />
            </div>
          ) : botMode === "pro" ? (
            <div>
              <div className="flex gap-2 flex-wrap mb-3">
                {(Object.entries(BOT_LEVELS) as [string, typeof BOT_LEVELS[keyof typeof BOT_LEVELS]][])
                  .reverse()
                  .map(([key, lvl]) => (
                    <span key={key} className="text-xs px-2 py-0.5 rounded-full font-bold"
                      style={{ background: `${lvl.color}18`, color: lvl.color, fontFamily: "Oswald, sans-serif", border: `1px solid ${lvl.color}44` }}>
                      {lvl.label} · {lvl.avg}+ avg
                    </span>
                  ))}
              </div>
              {!hasPreviewPass && LOCKED_PERSONA_IDS.some(isPersonaLocked) && (
                <div className="flex items-center justify-between gap-3 mb-3 px-3 py-2.5 rounded-xl"
                  style={{ background: "rgba(167,139,250,0.06)", border: "1px solid rgba(167,139,250,0.2)" }}>
                  <div>
                    <div className="text-xs font-bold" style={{ color: "#a78bfa", fontFamily: "Oswald, sans-serif" }}>
                      Preview Pass
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>
                      {selfPlayCatalog["persona-preview-pass"]?.price ?? 120} coins · every locked persona for 7 days
                    </div>
                  </div>
                  <button
                    onClick={() => unlockSelfPlay("persona-preview-pass")}
                    disabled={unlockingId === "persona-preview-pass"}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg shrink-0"
                    style={{
                      fontFamily: "Oswald, sans-serif", letterSpacing: "0.04em",
                      background: "rgba(167,139,250,0.18)", color: "#a78bfa",
                      border: "1px solid rgba(167,139,250,0.35)",
                      cursor: unlockingId === "persona-preview-pass" ? "wait" : "pointer",
                      opacity: unlockingId === "persona-preview-pass" ? 0.6 : 1,
                    }}>
                    {unlockingId === "persona-preview-pass" ? "…" : "Get Pass"}
                  </button>
                </div>
              )}
              {unlockError && (
                <div className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ color: "#ff6b8a", background: "rgba(255,0,92,0.08)", border: "1px solid rgba(255,0,92,0.2)", fontFamily: "Oswald, sans-serif" }}>
                  {unlockError}
                </div>
              )}
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {BOT_PERSONAS.map(p => {
                  const locked = isPersonaLocked(p.id);
                  const unlockId = `persona-${p.id}`;
                  return (
                    <PersonaCard key={p.id} persona={p}
                      selected={selectedPersona?.id === p.id}
                      onSelect={() => setPersona(p)}
                      locked={locked}
                      price={selfPlayCatalog[unlockId]?.price}
                      unlocking={unlockingId === unlockId}
                      onUnlock={() => unlockSelfPlay(unlockId)} />
                  );
                })}
              </div>
              {selectedPersona && (
                <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-lg"
                  style={{ background: `${BOT_LEVELS[selectedPersona.level].color}0e`, border: `1px solid ${BOT_LEVELS[selectedPersona.level].color}33` }}>
                  <span className="text-lg">{selectedPersona.flag}</span>
                  <div>
                    <span className="text-xs font-bold" style={{ color: BOT_LEVELS[selectedPersona.level].color, fontFamily: "Oswald, sans-serif" }}>
                      {selectedPersona.name}
                    </span>
                    <span className="text-xs ml-2" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
                      {BOT_LEVELS[selectedPersona.level].label} · {selectedPersona.avg} avg
                    </span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div>
              <p className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
                Play a bot that throws like a real player: it replays their actual darts, their real hit rate on each double, and how they finish under pressure in league matches. Pick a version of them, like their peak month. Unlocks at 250 darts (practice and league).
              </p>
              <LegendPicker
                selected={shadowEra.startsWith("legend:") ? Number(shadowEra.slice(7)) : null}
                meId={currentPlayer?.playerId ?? null}
                onSelect={l => { setShadowEra(`legend:${l.id}`); setShadowId(l.playerId); }}
              />
              <ShadowPlayerPicker
                players={players}
                profiles={shadowProfiles}
                selected={shadowEra.startsWith("legend:") ? null : selectedShadowId}
                onSelect={id => { setShadowEra("all"); setShadowId(id); }}
                era={shadowEra}
                onEra={setShadowEra}
              />
            </div>
          )}
        </div>
      )}

      <div className="pw-drill">
      <DailyDrill />
      </div>


      {/* Coach drill deep-link banner */}
      {coachDrill && !dismissedDrill && (
        <div className="pdc-card p-4 relative" style={{ borderColor: "rgba(0,200,160,0.3)", background: "rgba(0,200,160,0.05)" }}>
          <button onClick={() => setDismissedDrill(true)} className="absolute top-3 right-3 opacity-50 hover:opacity-100" style={{ color: "#00c8a0" }}>
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 mb-1.5 pr-6">
            <Dumbbell className="w-4 h-4" style={{ color: "#00c8a0" }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "#00c8a0" }}>
              Coach Drill: {coachDrill.title}
            </span>
          </div>
          {coachDrill.instructions && (
            <p className="text-sm mb-1.5" style={{ color: "rgba(255,255,255,0.7)", lineHeight: 1.5 }}>{coachDrill.instructions}</p>
          )}
          <div className="flex items-center gap-4 text-xs" style={{ color: "rgba(255,255,255,0.4)" }}>
            {coachDrill.target && (
              <span className="flex items-center gap-1.5"><Target className="w-3 h-3" style={{ color: "#00c8a0" }} />{coachDrill.target}</span>
            )}
            {coachDrill.duration && (
              <span className="flex items-center gap-1.5"><Clock className="w-3 h-3" />{coachDrill.duration}</span>
            )}
          </div>
          <p className="text-xs mt-2" style={{ color: "rgba(255,255,255,0.3)" }}>
            Set up a game below to run through it, then use "Log Completion" back on your Coach tab to track your progress.
          </p>
        </div>
      )}

      <EvidenceConfirm />
      <EvidenceSummary />

      <div className="msw-cta-space" />
      <button type="button" className="msw-cta pw-cta" disabled={!((mode === "2p" ? (!!p1 && !!p2 && p1.id !== p2.id) : mode === "group" ? groupReady : !!p1) && botReady)} onClick={() => setPStep(2)}>
        {(mode === "2p" ? (!!p1 && !!p2 && p1.id !== p2.id) : mode === "group" ? groupReady : !!p1) && botReady ? <>Next: pick a game <ChevronRight className="w-5 h-5" /></> : mode === "bot" && !botReady ? "Pick your opponent" : mode === "2p" ? "Tap two players" : mode === "group" ? `Tap ${groupCount} players` : "Tap who's practising"}
      </button>
      </>)}

      {pStep === 2 && (<>
      <div className="msw-big">What are<br /><span>we working on?</span></div>
      {/* Game type — search + category filter + collapsible sections,
         replacing the old fixed 4-tab switcher. See
         PRACTICE_REDESIGN_BUILD_PLAN.md Phase 1 for the reasoning: the old
         layout hid 3 of 4 categories behind tabs and still needed a scroll
         box for whichever tab was open, on top of the *page's* own scroll —
         a "scroll fest" with no way to jump around. This flattens all
         enabled games into one filterable, browsable list. */}
      <div className="practice-game-section">
        {/* Sticky search + surprise-me + category quick-nav */}
        <div className="practice-game-tools sticky top-2 z-20 mb-3 rounded-xl p-2.5" style={{ background: "rgba(10,7,16,0.92)", border: "1px solid rgba(255,255,255,0.12)", backdropFilter: "blur(14px)" }}>
          <div className="flex gap-2 mb-2.5">
            <div className="flex-1 flex items-center gap-2 rounded-lg px-3 py-2" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
              <Search className="w-4 h-4 shrink-0" style={{ color: "rgba(255,255,255,0.3)" }} />
              <input
                value={gameSearch}
                onChange={e => setGameSearch(e.target.value)}
                placeholder={`Search ${totalGames} games…`}
                className="w-full bg-transparent text-sm outline-none"
                style={{ color: "#fff", fontFamily: "Oswald, sans-serif" }}
              />
            </div>
            <button onClick={surpriseMe} className="shrink-0 px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wide flex items-center gap-1.5"
              style={{ background: "linear-gradient(120deg,#ffe19a,#ffd24a)", color: "#2a1600", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}>
              <Sparkles className="w-3.5 h-3.5" />Surprise
            </button>
          </div>
          <div className="practice-category-filters flex gap-1.5 flex-wrap">
            <button onClick={() => setActiveCat("all")}
              className="text-xs font-bold px-3 py-1.5 rounded-full transition-all"
              style={{
                fontFamily: "Oswald, sans-serif", cursor: "pointer",
                background: activeCat === "all" ? "rgba(0,229,160,0.16)" : "rgba(255,255,255,0.04)",
                color: activeCat === "all" ? "#00e5a0" : "rgba(255,255,255,0.4)",
                border: activeCat === "all" ? "1px solid rgba(0,229,160,0.45)" : "1px solid rgba(255,255,255,0.08)",
              }}>
              All <span style={{ opacity: 0.6 }}>{totalGames}</span>
            </button>
            {TABS.map(t => {
              const c = CAT_COLOR[t.key] ?? "#a78bfa";
              const on = activeCat === t.key;
              return (
                <button key={t.key} onClick={() => setActiveCat(t.key)}
                  className="text-xs font-bold px-3 py-1.5 rounded-full transition-all"
                  style={{
                    fontFamily: "Oswald, sans-serif", cursor: "pointer",
                    background: on ? `${c}22` : "rgba(255,255,255,0.04)",
                    color: on ? c : "rgba(255,255,255,0.4)",
                    border: on ? `1px solid ${c}66` : "1px solid rgba(255,255,255,0.08)",
                  }}>
                  {t.label} <span style={{ opacity: 0.6 }}>{catCounts[t.key] ?? 0}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Favourites quick row — device-local, only shown once something's starred */}
        {favGames.length > 0 && (
          <div className="flex gap-1.5 flex-wrap mb-3">
            {favGames.map(g => (
              <button key={g.key} onClick={() => jumpToGame(g)}
                className="text-xs font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5"
                style={{ background: "rgba(255,210,74,0.1)", border: "1px solid rgba(255,210,74,0.3)", color: "#ffd24a", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}>
                <Star className="w-3 h-3" fill="#ffd24a" />{g.name}
              </button>
            ))}
          </div>
        )}

        <div className="text-xs mb-2" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>
          {(activeCat === "all" && !searchQ) ? `${totalGames} games` : `${shownCount} match${shownCount === 1 ? "" : "es"}`}
        </div>

        {shownCount === 0 ? (
          <div className="text-center py-8 text-sm" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>
            No games match — try a different search or category.
          </div>
        ) : (
          activeCats.map(catKey => {
            const catGames = visibleGames.filter(g => g.category === catKey);
            if (!catGames.length) return null;
            const c = CAT_COLOR[catKey] ?? "#a78bfa";
            const label = TABS.find(t => t.key === catKey)?.label ?? catKey;
            const collapsed = collapsedCats.has(catKey);
            return (
              <div key={catKey} className="mb-3">
                <button onClick={() => toggleCatCollapsed(catKey)}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg mb-2"
                  style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)", cursor: "pointer" }}>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: c, boxShadow: `0 0 6px ${c}` }} />
                  <span className="text-xs font-black uppercase tracking-wider flex-1 text-left" style={{ fontFamily: "Oswald, sans-serif", color: "#fff" }}>{label}</span>
                  <span className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>{catGames.length}</span>
                  <ChevronDown className="w-3.5 h-3.5 transition-transform" style={{ color: "rgba(255,255,255,0.3)", transform: collapsed ? "rotate(-90deg)" : "none" }} />
                </button>
                {!collapsed && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {catGames.map(gt => (
                      <GameCard key={gt.key} gt={gt}
                        selected={selectedGame?.key === gt.key}
                        expanded={expandedKey === gt.key}
                        isFav={favorites.has(gt.key)}
                        onSelect={() => setGame(gt)}
                        onToggleExpand={() => setExpandedKey(k => k === gt.key ? null : gt.key)}
                        onToggleFav={() => toggleFavorite(gt.key)}
                        onRules={() => setRulesGame(gt)} accent={c} />
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        {/* Custom / Handicap — lets Player 1 and Player 2 (or Player 1 vs a
           bot) start on independently typed scores (e.g. 501 v 301). Pinned
           above the browser, always visible regardless of search/filters. */}
        <div className="mt-4">
          <CustomHandicapCard
            accent="#00e5a0"
            selected={selectedGame?.key === CUSTOM_HANDICAP_KEY}
            onSelect={gt => { setGame(gt); setExpandedKey(null); }}
            onClear={() => setGame(g => (g?.key === CUSTOM_HANDICAP_KEY ? null : g))}
          />
        </div>

      </div>

      <div className="msw-cta-space" />
      <button type="button" className="msw-cta pw-cta" disabled={!selectedGame} onClick={() => setPStep(3)}>
        {selectedGame ? <>Next: {selectedGame.name.length > 18 ? "set it up" : selectedGame.name} <ChevronRight className="w-5 h-5" /></> : "Pick a game"}
      </button>
      </>)}

      {pStep === 3 && selectedGame && (<>
      <div className="msw-big">Ready<br /><span>to throw?</span></div>
      <div className="pw-target">
        <div className="k">{(TABS.find(t => t.key === selectedGame.category)?.label ?? "Game").toUpperCase()}</div>
        <b>{selectedGame.name}</b>
        <p>{selectedGame.description}</p>
        <button type="button" onClick={() => setRulesGame(selectedGame)}><Info className="w-3.5 h-3.5" /> Full rules</button>
      </div>
      {mode === "solo" && selectedGame.engine === "X01" && (formatMode !== "sets" && selectedLegs <= 1) && (
        <div className="pw-note"><Ghost className="w-4 h-4" /> Ghost race on: you'll race your best leg of this game.</div>
      )}
      {recent.length > 0 && (() => {
        const avgs = recent.map(r => (r.avg == null ? null : Number(r.avg))).filter((v): v is number => v != null && !isNaN(v));
        const wins = recent.filter(r => r.won).length;
        return (
          <div className="pw-recent">
            <div className="msw-lbl">{p1?.name ?? "Your"}'s last {recent.length === 1 ? "go" : `${recent.length} goes`} at this game</div>
            <div className="pw-stats">
              {avgs.length ? (<>
                <div><b>{Math.max(...avgs).toFixed(1)}</b><small>Best avg</small></div>
                <div><b>{avgs[0].toFixed(1)}</b><small>Last</small></div>
                <div><b>{(avgs.reduce((x, y) => x + y, 0) / avgs.length).toFixed(1)}</b><small>Average</small></div>
              </>) : (<>
                <div><b>{recent.length}</b><small>Played</small></div>
                <div><b>{wins}</b><small>Won</small></div>
                <div><b>{new Date(recent[0].created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</b><small>Last</small></div>
              </>)}
            </div>
          </div>
        );
      })()}
        {gameLb.length > 0 && (
          <div className="pw-lb">
            <div className="px-3 py-1.5" style={{ background: "rgba(255,255,255,0.03)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
              <span className="text-xs uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald,sans-serif", fontSize: "0.6rem" }}>
                TOP PLAYERS — {selectedGame.name.toUpperCase()}
              </span>
            </div>
            {gameLb.map((row: any, i: number) => (
              <div key={row.player_id} className="flex items-center gap-2 px-3 py-1.5" style={{ borderBottom: i < gameLb.length - 1 ? "1px solid rgba(255,255,255,0.04)" : "none" }}>
                <span style={{ color: "rgba(255,255,255,0.18)", fontFamily: "Oswald,sans-serif", fontSize: "0.65rem", width: 14, textAlign: "right", flexShrink: 0 }}>{i + 1}</span>
                <span className="flex-1 text-xs font-bold truncate" style={{ fontFamily: "Oswald,sans-serif", color: "rgba(255,255,255,0.7)" }}>{row.player_name}</span>
                <span className="text-xs font-black" style={{ fontFamily: "Oswald,sans-serif", color: "#a78bfa" }}>{row.wins}W</span>
                <span className="text-xs" style={{ fontFamily: "Oswald,sans-serif", color: "rgba(255,255,255,0.3)", minWidth: 32, textAlign: "right" }}>
                  {row.games_played}G
                </span>
                {row.avg != null && (
                  <span className="text-xs" style={{ fontFamily: "Oswald,sans-serif", color: "rgba(255,255,255,0.35)", minWidth: 44, textAlign: "right" }}>
                    {row.avg} avg
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      {/* Format picker — only for X01 games */}
      {selectedGame && (selectedGame.key?.startsWith("x01") || selectedGame.key?.startsWith("501") || selectedGame.key?.startsWith("301")) && (
        <div className="practice-format-card">
          <h2 className="text-sm font-bold uppercase tracking-widest mb-3">X01 match format · choose legs or sets</h2>
          <div className="practice-format-toggle flex gap-1 p-1 rounded-xl mb-4" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}>
            {([
              { key: "legs" as const, label: "Legs" },
              { key: "sets" as const, label: "Sets" },
            ]).map(({ key, label }) => (
              <button key={key} onClick={() => setFormatMode(key)}
                className="flex-1 py-1.5 text-xs font-bold uppercase rounded-lg transition-all"
                style={{
                  fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em", cursor: "pointer",
                  background: formatMode === key ? "rgba(0,229,160,0.15)" : "transparent",
                  color: formatMode === key ? "#00e5a0" : "rgba(255,255,255,0.3)",
                  border: formatMode === key ? "1px solid rgba(0,229,160,0.3)" : "1px solid transparent",
                }}>
                {label}
              </button>
            ))}
          </div>

          {formatMode === "legs" ? (
            <div>
              <div className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
                Pick how many legs it takes to win the match.
              </div>
              <div className="flex gap-2 flex-wrap">
                {[1, 3, 5, 7, 9, 11].map(n => (
                  <button key={n} onClick={() => setSelectedLegs(n)}
                    className="px-4 py-2 rounded-lg text-sm font-black uppercase transition-all"
                    style={{
                      fontFamily: "Oswald, sans-serif", cursor: "pointer",
                      background: selectedLegs === n ? "rgba(0,229,160,0.2)" : "rgba(255,255,255,0.04)",
                      color: selectedLegs === n ? "#00e5a0" : "rgba(255,255,255,0.4)",
                      border: selectedLegs === n ? "1px solid rgba(0,229,160,0.4)" : "1px solid rgba(255,255,255,0.07)",
                    }}>
                    {n === 1 ? "Single leg" : <>First to {(n + 1) / 2}<span className="block text-[10px] font-semibold normal-case opacity-70">best of {n}</span></>}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="practice-set-config grid grid-cols-2 gap-4">
              <div>
                <div className="text-xs mb-2" style={{ color: "rgba(255,255,255,0.55)", fontFamily: "Oswald, sans-serif" }}>Sets to win the match (first to)</div>
                <div className="flex gap-1.5 flex-wrap">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button key={n} onClick={() => setSelectedSets(s => ({ ...s, sets: n }))}
                      className="w-10 h-10 rounded-lg text-sm font-black transition-all"
                      style={{
                        fontFamily: "Oswald, sans-serif", cursor: "pointer",
                        background: selectedSets.sets === n ? "rgba(0,229,160,0.2)" : "rgba(255,255,255,0.04)",
                        color: selectedSets.sets === n ? "#00e5a0" : "rgba(255,255,255,0.4)",
                        border: selectedSets.sets === n ? "1px solid rgba(0,229,160,0.4)" : "1px solid rgba(255,255,255,0.07)",
                      }}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs mb-2" style={{ color: "rgba(255,255,255,0.55)", fontFamily: "Oswald, sans-serif" }}>Legs to win a set (first to)</div>
                <div className="flex gap-1.5 flex-wrap">
                  {[2, 3, 4].map(n => (
                    <button key={n} onClick={() => setSelectedSets(s => ({ ...s, legsPerSet: n }))}
                      className="w-10 h-10 rounded-lg text-sm font-black transition-all"
                      style={{
                        fontFamily: "Oswald, sans-serif", cursor: "pointer",
                        background: selectedSets.legsPerSet === n ? "rgba(0,229,160,0.2)" : "rgba(255,255,255,0.04)",
                        color: selectedSets.legsPerSet === n ? "#00e5a0" : "rgba(255,255,255,0.4)",
                        border: selectedSets.legsPerSet === n ? "1px solid rgba(0,229,160,0.4)" : "1px solid rgba(255,255,255,0.07)",
                      }}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="col-span-2">
                <div className="px-3 py-2 rounded-lg text-xs" style={{ background: "rgba(0,229,160,0.05)", border: "1px solid rgba(0,229,160,0.15)", color: "rgba(255,255,255,0.7)", fontFamily: "Oswald, sans-serif" }}>
                  First to {selectedSets.sets} {selectedSets.sets === 1 ? "set" : "sets"} (best of {selectedSets.sets * 2 - 1}) · first to {selectedSets.legsPerSet} legs wins a set (best of {selectedSets.legsPerSet * 2 - 1})
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bull Up toggle (2p / bot modes only) */}
      {mode !== "solo" && mode !== "group" && (
        <button onClick={() => setBullUp(v => !v)}
          className="w-full px-4 py-3 rounded-xl flex items-center gap-3 transition-all"
          style={{
            background: bullUp ? "rgba(255,210,74,0.08)" : "rgba(255,255,255,0.03)",
            border: `1px solid ${bullUp ? "rgba(255,210,74,0.35)" : "rgba(255,255,255,0.07)"}`,
            cursor: "pointer",
          }}>
          <span style={{ fontSize: 18 }}>🎯</span>
          <div className="flex-1 text-left">
            <div className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: bullUp ? "#ffd24a" : "rgba(255,255,255,0.45)" }}>
              Bull Up
            </div>
            <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif", fontSize: "0.65rem" }}>
              Closest to bull decides who throws first
            </div>
          </div>
          <div className="w-10 h-5 rounded-full relative transition-all flex-shrink-0"
            style={{ background: bullUp ? "rgba(255,210,74,0.5)" : "rgba(255,255,255,0.1)" }}>
            <div className="absolute top-0.5 w-4 h-4 rounded-full transition-all"
              style={{ background: bullUp ? "#ffd24a" : "rgba(255,255,255,0.3)", left: bullUp ? "calc(100% - 18px)" : "2px" }} />
          </div>
        </button>
      )}

      <button
        onClick={() => {
          if (!canStart) return;
          // Defensive: clear any card-clash session flags left over from the
          // Card Clash tab, since Practice never sets these itself.
          clearCardClashSession();
          onStart(buildSetupData());
        }}
        disabled={!canStart}
        className="msw-cta pw-cta pw-go">
        {canStart
          ? mode === "bot"
            ? `Play ${botMode === "level" ? `Level ${selectedLevel} bot` : botMode === "shadow" ? `Shadow ${players.find(p => p.id === selectedShadowId)?.name ?? ""}` : selectedPersona?.name ?? "bot"}`
            : "Start practice"
          : "Finish the setup"}
        {canStart && <ChevronRight className="inline ml-2 w-5 h-5" />}
      </button>

      </>)}
      {rulesGame && <RulesModal game={rulesGame} onClose={() => setRulesGame(null)} />}
    </div>
    {showBackTop && (
      <button onClick={() => (document.querySelector("main") ?? window).scrollTo({ top: 0, behavior: "smooth" })}
        className="fixed bottom-[10.5rem] right-5 z-30 w-11 h-11 rounded-full flex items-center justify-center"
        style={{ background: "rgba(20,14,32,0.92)", border: "1px solid rgba(255,255,255,0.15)", color: "rgba(255,255,255,0.6)", cursor: "pointer", boxShadow: "0 10px 28px -10px rgba(0,0,0,0.6)" }}
        title="Back to top">
        <ArrowUp className="w-4 h-4" />
      </button>
    )}
    </>
  );
}

// ── Practice Over Screen ───────────────────────────────────────────────────────
function PracticeOverScreen({ result, data, stats, onBack }: {
  result: GameResult; data: SetupData; stats: PracticeStats | null; onBack: () => void;
}) {
  const [saved, setSaved]   = useState(false);
  const [error, setError]   = useState("");
  const startRef            = useRef(Date.now());

  // RESULT_THEME cosmetic — an accent colour for the logged-in viewer's own
  // result screen, independent of which slot (p1/p2) they played as. Falls
  // back to the existing hardcoded purple below when nothing's equipped or
  // no one's logged in (e.g. a shared-device solo session).
  const currentPlayer = useCurrentPlayer();
  const cosmeticsCatalog = useCosmeticsCatalog();
  const [equippedThemeId, setEquippedThemeId] = useState<string | null>(null);
  const [equippedEffectId, setEquippedEffectId] = useState<string | null>(null);
  useEffect(() => {
    if (!currentPlayer?.playerId) return;
    fetch(`/api/players/${currentPlayer.playerId}/cosmetics`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        setEquippedThemeId(data?.equippedResultThemeId ?? null);
        setEquippedEffectId(data?.equippedCheckoutEffectId ?? null);
      })
      .catch(() => {});
  }, [currentPlayer?.playerId]);
  const themeColor = resultThemeColor(cosmeticsCatalog.find(c => c.id === equippedThemeId), "#a78bfa");

  // CHECKOUT_EFFECT cosmetic — only plays for the logged-in viewer, and only
  // when they were the one who won (comparing currentPlayer against
  // whichever side result.winnerIdx names), same reasoning as RESULT_THEME
  // being Practice-only: this screen has a neutral decorative surface to
  // add an effect to, Master501/Tour's win/loss-semantic screens don't.
  const groupWinner = data.group ? data.group[result.winnerIdx] ?? null : null;
  const winnerId = groupWinner ? groupWinner.id : result.winnerIdx === 0 ? data.p1.id : data.p2?.id;
  const viewerWon = !!currentPlayer?.playerId && currentPlayer.playerId === winnerId;
  const burstEffect = viewerWon ? checkoutEffect(cosmeticsCatalog.find(c => c.id === equippedEffectId)) : null;

  useEffect(() => {
    const duration = Math.round((Date.now() - startRef.current) / 1000);
    const body: Record<string, unknown> = {
      player1Id:       data.p1.id,
      player2Id:       data.p2?.id ?? null,
      gameTypeKey:     data.gameType.key,
      gameTypeName:    data.gameType.name,
      // Group games: saved against Player 1 (0 = they won, 1 = someone else did); the whole group goes in sessionData.
      winnerIdx:       data.group ? (result.winnerIdx === 0 ? 0 : 1) : result.winnerIdx,
      detail:          result.detail,
      durationSeconds: duration,
    };
    if (stats) {
      body.p1Darts            = stats.p1Darts;
      body.p1Score            = stats.p1Score;
      body.p1_180s            = stats.p1_180s;
      body.p1CheckoutAttempts = stats.p1CheckoutAttempts;
      body.p1CheckoutHits     = stats.p1CheckoutHits;
      // P2 stats — present only in human-vs-human sessions
      if (stats.p2Darts !== undefined) {
        body.p2Darts            = stats.p2Darts;
        body.p2Score            = stats.p2Score;
        body.p2_180s            = stats.p2_180s;
        body.p2CheckoutAttempts = stats.p2CheckoutAttempts;
        body.p2CheckoutHits     = stats.p2CheckoutHits;
      }
      // Store dart logs + game-specific session data in session_data JSONB
      const sd: Record<string, unknown> = { ...stats.sessionData };
      if (stats.dartLog?.length)    sd.dartLog        = stats.dartLog;
      if (stats.p2DartLog?.length)  sd.p2DartLog      = stats.p2DartLog;
      // Kept as an unverified candidate only. Shadow ingestion is a separate
      // server-side step and must replay this stream against canonical X01 rules.
      if (data.gameType.engine === "X01" && stats.x01EvidenceCandidate) {
        sd.x01EvidenceCandidate = stats.x01EvidenceCandidate;
      }
      if (data.gameType.engine === "Cricket" && stats.cricketEvidenceCandidate) {
        sd.cricketEvidenceCandidate = stats.cricketEvidenceCandidate;
      }
      if (data.shadowPlayerId)      sd.shadowPlayerId  = data.shadowPlayerId;
      if (data.shadowLegendId)      sd.shadowLegendId  = data.shadowLegendId;
      if (Object.keys(sd).length)   body.sessionData  = sd;
    }
    if (data.group) body.sessionData = { ...(body.sessionData as object ?? {}), group: data.group.map(g => ({ id: g.id, name: g.name })), winnerId };
    fetch("/api/practice/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .then(r => r.ok ? setSaved(true) : setError("Could not save session"))
      .catch(() => setError("Network error — session not saved"));
  }, []);

  const p2Label = data.botName ?? data.p2?.name ?? null;
  const winner  = groupWinner ? groupWinner.name : result.winnerIdx === 0 ? data.p1.name : (p2Label ?? data.p1.name);
  const botColor = data.botColor ?? "#a78bfa";

  return (
    <div className="max-w-lg mx-auto space-y-6 text-center">
      <div className="pdc-divider" />
      <div>
        <div className="relative w-16 h-16 mx-auto mb-3 rounded-full flex items-center justify-center"
          style={{ background: `${themeColor}26`, border: `2px solid ${themeColor}66` }}>
          <Trophy className="w-8 h-8" style={{ color: themeColor }} />
          {burstEffect && <CheckoutBurst emoji={burstEffect.emoji} color={burstEffect.color} />}
        </div>
        <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>Practice Complete</div>
        <div className="text-4xl font-black uppercase" style={{ fontFamily: "Oswald, sans-serif", color: "#fff", letterSpacing: "0.08em" }}>
          {data.soloPlay ? "Nice Work!" : data.solo ? (result.winnerIdx === 0 ? "You Win!" : `${p2Label ?? "CPU"} Wins!`) : `${winner} Wins!`}
        </div>
        {result.detail && <div className="text-sm mt-1" style={{ color: themeColor, fontFamily: "Oswald, sans-serif" }}>{result.detail}</div>}
      </div>

      {stats && !data.group && (
        <MatchStatsCard
          p1Name={data.p1.name}
          p2Name={data.botName ?? data.p2?.name ?? "CPU"}
          stats={stats}
          winnerIdx={result.winnerIdx as 0|1}
          accentColor={themeColor}
        />
      )}

      {data.shadowPlayerId && stats?.legLog && stats.legLog.length > 0 && (
        <ShadowCoach legs={stats.legLog} shadow={data.botName ?? "the shadow"}
          doubleOut={(() => { try { return JSON.parse(data.gameType.config ?? "{}").doubleOut !== false; } catch { return true; } })()} />
      )}

      <div className="pdc-card p-4 text-left space-y-2" style={{ borderColor: "rgba(255,255,255,0.07)" }}>
        <div className="text-xs uppercase tracking-widest mb-2 font-bold" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>Session Summary</div>
        {([
          ["Game", data.gameType.name],
          ["Mode", data.group ? `Group game · ${data.group.length} players` : !data.solo ? "2 Players" : data.soloPlay ? "Solo Play" : "Solo vs CPU"],
          ...(data.group ? [["Players", data.group.map(g => g.name).join(", ")]] : []),
          ...(data.solo && data.botName ? [["Opponent", data.botName], ["Difficulty", data.botSubtitle ?? ""]] : []),
          ...(!data.solo && !data.group && p2Label ? [["vs", p2Label]] : []),
        ] as [string, string][]).map(([k, v]) => (
          <div key={k} className="flex justify-between text-sm">
            <span style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>{k}</span>
            <span style={{ color: "#fff", fontFamily: "Oswald, sans-serif" }}>{v}</span>
          </div>
        ))}
      </div>

      <div className="pdc-card p-3"
        style={{
          borderColor: saved ? "rgba(34,197,94,0.3)" : error ? "rgba(255,0,92,0.3)" : "rgba(255,255,255,0.07)",
          background: saved ? "rgba(34,197,94,0.04)" : "rgba(255,255,255,0.02)",
        }}>
        <div className="flex items-center gap-2 justify-center text-sm"
          style={{ fontFamily: "Oswald, sans-serif", color: saved ? "#22c55e" : error ? "#ff005c" : "rgba(255,255,255,0.3)" }}>
          {saved ? "✓ Practice session saved for analytics" : error ? `⚠ ${error}` : "Saving…"}
        </div>
      </div>

      {saved && currentPlayer?.playerId && <NearlyThere players={[{ id: currentPlayer.playerId }]} areas={["PRACTICE"]} />}

      <div className="grid grid-cols-2 gap-3">
        <button onClick={onBack} className="py-3 rounded-xl font-bold uppercase tracking-widest text-sm flex items-center justify-center gap-2"
          style={{ background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.5)", border: "1px solid rgba(255,255,255,0.08)", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}>
          <RotateCcw className="w-4 h-4" />Again
        </button>
        <a href="/" className="py-3 rounded-xl font-bold uppercase tracking-widest text-sm text-center block"
          style={{ background: `${themeColor}1f`, color: themeColor, border: `1px solid ${themeColor}40`, fontFamily: "Oswald, sans-serif", lineHeight: "1.5rem" }}>
          Dashboard
        </a>
      </div>
    </div>
  );
}

// ── Main Practice Page ─────────────────────────────────────────────────────────
function clearCardClashSession() {
  sessionStorage.removeItem("card_clash_mode");
  sessionStorage.removeItem("card_clash_chaos_mode");
  sessionStorage.removeItem("card_clash_p1_cards");
  sessionStorage.removeItem("card_clash_p2_cards");
}

const PRACTICE_RESUME_KEY = "tkdl_practice_resume";
type PracticeResume = { setupData: SetupData; scorer: SnapValues };

export default function Practice() {
  const aimRecording = useFeature("aim_recording");
  const [phase, setPhase]             = useState<"setup" | "playing" | "done">("setup");
  const [setupData, setSetupData]     = useState<SetupData | null>(null);
  // Match resume: the running game is saved to the phone as it's played, so
  // if the app is closed in the background it can carry on from here.
  const [resume, setResume] = useState<PracticeResume | null>(() => {
    const saved = readMatchSnapshot<PracticeResume>(PRACTICE_RESUME_KEY);
    return saved?.setupData?.gameType && saved.scorer ? saved : null;
  });
  const [snapInitial, setSnapInitial] = useState<SnapValues | null>(null);
  const [runId, setRunId] = useState(0);
  const liveRef = useRef(false);
  const endRun = () => { liveRef.current = false; clearMatchSnapshot(PRACTICE_RESUME_KEY); };
  const [gameResult, setResult]       = useState<GameResult | null>(null);
  const [practiceStats, setPracticeStats] = useState<PracticeStats | null>(null);
  // Ghost race: in solo X01, race your own best leg of the same game.
  const [ghost, setGhost] = useState<GhostLeg | null>(null);
  const [myDarts, setMyDarts] = useState<{ values: number[]; mults: number[] }>({ values: [], mults: [] });
  const x01Cfg = (() => { try { return setupData?.gameType.config ? JSON.parse(setupData.gameType.config) : {}; } catch { return {}; } })() as { startingScore?: number; doubleOut?: boolean };
  const ghostable = !!setupData?.soloPlay && setupData.gameType.engine === "X01" && (setupData.legs ?? 1) <= 1;
  useEffect(() => {
    setGhost(null); setMyDarts({ values: [], mults: [] });
    if (!ghostable || !setupData) return;
    fetch(`/api/practice/ghost?playerId=${setupData.p1.id}&gameTypeKey=${encodeURIComponent(setupData.gameType.key)}`)
      .then(r => r.ok ? r.json() : null).then(d => setGhost(d?.ghost ?? null)).catch(() => {});
  }, [ghostable, setupData?.p1.id, setupData?.gameType.key, runId]);

  // Native-app parity: keep the screen awake, stop pinch-zoom, and trap the
  // back button/swipe behind a confirmation for as long as a session is live
  // — see src/lib/nativeParity.ts.
  const isLive = phase === "playing";
  useWakeLock(isLive);
  useZoomLock(isLive);
  useExitGuard(isLive, () => { endRun(); clearCardClashSession(); setPhase("setup"); });

  // SCORER_THEME cosmetic — accents the logged-in viewer's own live scoring
  // surface (X01 & Cricket only, see GameScorer). Same "own account, solo
  // practice" reasoning as PracticeOverScreen's RESULT_THEME/CHECKOUT_EFFECT
  // above: falls back to each scorer's existing hardcoded default when
  // nothing's equipped or no one's logged in.
  const currentPlayer = useCurrentPlayer();
  const cosmeticsCatalog = useCosmeticsCatalog();
  const [equippedScorerThemeId, setEquippedScorerThemeId] = useState<string | null>(null);
  useEffect(() => {
    if (!currentPlayer?.playerId) return;
    fetch(`/api/players/${currentPlayer.playerId}/cosmetics`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => setEquippedScorerThemeId(data?.equippedScorerThemeId ?? null))
      .catch(() => {});
  }, [currentPlayer?.playerId]);
  const scorerAccentColor = equippedScorerThemeId
    ? scorerThemeColorHelper(cosmeticsCatalog.find(c => c.id === equippedScorerThemeId), "")
    : null;

  if (phase === "setup") {
    return <>
      {resume && (
        <ResumeMatchCard
          title={resume.setupData.gameType.name}
          players={resume.setupData.group ? resume.setupData.group.map(g => g.name) : [resume.setupData.p1.name, resume.setupData.botName ?? resume.setupData.p2?.name ?? (resume.setupData.soloPlay ? null : "CPU")]}
          onResume={() => {
            setSetupData(resume.setupData); setSnapInitial(resume.scorer); setRunId(n => n + 1);
            liveRef.current = true; setResume(null); setPhase("playing");
          }}
          onDiscard={() => { clearMatchSnapshot(PRACTICE_RESUME_KEY); setResume(null); }}
        />
      )}
      <SetupScreen onStart={d => {
      clearMatchSnapshot(PRACTICE_RESUME_KEY); setResume(null); setSnapInitial(null); setRunId(n => n + 1); liveRef.current = true;
      // Fire-and-forget: log that a session actually started, not just
      // when (if) it finishes. practice_sessions only ever gets a row on
      // successful completion, so a session that freezes/crashes/gets
      // abandoned before then leaves no trace anywhere today. This alone
      // doesn't let a crashed session resume — it's just so it's visible
      // instead of silently vanishing. See the add_practice_session_attempts
      // migration for the full reasoning.
      fetch("/api/practice/session-attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player1Id: d.p1.id,
          player2Id: d.p2?.id ?? null,
          gameTypeKey: d.gameType.key,
          mode: d.group ? "group" : d.solo ? (d.soloPlay ? "solo" : "bot") : "2p",
        }),
      }).catch(() => {});
      setSetupData(d); setPhase("playing");
    }} />
    </>;
  }

  if (phase === "playing" && setupData) {
    const p2Name = setupData.botName ?? setupData.p2?.name ?? "CPU";
    return createPortal(
      <div style={{
        position: "fixed", inset: 0, zIndex: 9999,
        background: "#06040e",
      }}>
        <div className="ambient-blob-red" />
        <div className="ambient-blob-blue" />
        <SnapStateProvider key={runId} initial={snapInitial}
          onChange={values => { if (liveRef.current) writeMatchSnapshot(PRACTICE_RESUME_KEY, { setupData, scorer: values } satisfies PracticeResume); }}>
        <GameScorer
          aimRecording={aimRecording}
          p1Name={setupData.p1.name}
          p2Name={p2Name}
          playerNames={setupData.group?.map(g => g.name)}
          gameType={setupData.gameType}
          botConfig={setupData.botConfig}
          legs={setupData.legs}
          setsToWin={setupData.setsToWin}
          legsToWinSet={setupData.legsToWinSet}
          soloMode={setupData.soloPlay}
          bullUp={setupData.bullUp}
          scorerThemeColor={scorerAccentColor}
          onWin={r => { endRun(); clearCardClashSession(); setResult(r); setPhase("done"); }}
          onAbandon={() => { endRun(); clearCardClashSession(); setPhase("setup"); }}
          onPracticeStats={s => setPracticeStats(s)}
          onDartLog={ghost ? (d => setMyDarts({ values: d.map(x => x.value), mults: d.map(x => x.multiplier) })) : undefined}
          topBanner={ghost ? <GhostBanner ghost={ghost} start={x01Cfg.startingScore ?? 501} doubleOut={x01Cfg.doubleOut !== false} myValues={myDarts.values} myMults={myDarts.mults} /> : undefined}
        />
        </SnapStateProvider>
        <PracticeBoardCam />
      </div>,
      document.body
    );
  }

  if (phase === "done" && gameResult && setupData) {
    return (
      <PracticeOverScreen
        result={gameResult}
        data={setupData}
        stats={practiceStats}
        onBack={() => { clearCardClashSession(); setPhase("setup"); setResult(null); setSetupData(null); setPracticeStats(null); }}
      />
    );
  }

  return null;
}
