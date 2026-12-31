import { useSceneGone } from "@/components/win-scene/WinSceneHost";
import { PlayOnlineCard } from "@/components/play-online-card";
import { groupCapable } from "@/lib/group-game-rules";
import { CARD_CLASH_BENCHED } from "@/lib/card-clash-bench";
import { WhoPlayed } from "@/components/WhoPlayed";
import { useState, useEffect, useRef, Fragment, useMemo } from "react";
import { createPortal } from "react-dom";
import { useListPlayers, useSubmitMatch, getGetLeaderboardQueryKey, getGetStatsSummaryQueryKey, getGetRecentActivityQueryKey, getListMatchesQueryKey } from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/hooks/use-settings";
import { Swords, Trophy, RotateCcw, ChevronRight, BookOpen, Info, Zap, AlertCircle, User, Building2, Radio } from "lucide-react";
import { FEATURED_GAMES, condenseGames } from "@/lib/game-list";
import { GameScorer, type GameTypeOption, type GameResult, type PracticeStats } from "@/components/game-scorer";
import { newRef, saveGame, type LogSeat, type LogSource } from "@/lib/game-log";
import { saveSafely } from "@/lib/save-outbox";
import { sendTeamShadowDarts } from "@/lib/shadow-feed";
import { CustomHandicapCard, CUSTOM_HANDICAP_KEY } from "@/components/custom-handicap-picker";
import { teamVersion, onTeamScorer } from "@/lib/team-games";
import { GamePicker, type H2H } from "@/components/game-picker";
import { buildFamilies, familyOfKey } from "@/lib/game-families";
import { UnevenX01Card, UnevenCricketCard, UNEVEN_X01_KEY, UNEVEN_CRICKET_KEY, buildUnevenX01GameType } from "@/components/uneven-teams-picker";
import { RulesModal } from "@/components/rules-modal";
import { MatchStatsCard } from "@/components/match-stats-card";
import { NearlyThere } from "@/components/achievements-v2/NearlyThere";
import { CardEquipmentSelector } from "@/components/CardEquipmentSelector";
import { useCurrentPlayer } from "@/context/auth";
import { useCosmeticsCatalog, resultThemeColor, checkoutEffect, rankUpEffect } from "@/lib/cosmetics";
import { CheckoutBurst } from "@/components/CheckoutBurst";
import { PostMatchAnalysisModal } from "@/components/stats/post-match-analysis";
import { MatchNightPresentation, type MatchNightSide } from "@/components/MatchNightPresentation";
import { ShareCardButton } from "@/components/ShareCardButton";
import { useWakeLock, useZoomLock, useExitGuard, readMatchSnapshot, writeMatchSnapshot, clearMatchSnapshot } from "@/lib/nativeParity";
import { SnapStateProvider, type SnapValues } from "@/lib/snap-state";
import { ResumeMatchCard } from "@/components/ResumeMatchCard";

import { teamRoster, wagerShares, totalWagerError, validCombinedSelection, type WagerAccount } from "@/lib/live-scorer-setup";
import type { LiveScoreState } from "@/lib/scorers";
import { isScorerRecoveryState, recoveryMatchesEngine, type ScorerRecoveryState } from "@/lib/scorer-recovery";
import { clearMatchdayDraft, readMatchdayDraft } from "@/lib/matchday";
import { PlayerPickButton, PlayerPickSheet } from "@/components/PlayerPicker";
import "./play-setup.css";
import "./play-wizard.css";

const PLAY_SNAPSHOT_KEY = "tkdl_play_snapshot";

// ── Types ──────────────────────────────────────────────────────────────────────
type Player = {
  id: number;
  name: string;
  points: number;
  elo: number;
  status: string;
  balanceName?: string;
  avatarUpdatedAt?: string | null;
  tagline?: string | null;
};
type Format = "1v1" | "2v2" | "3v3" | "uneven-teams" | "killer-ffa" | "doubles-event" | "shift-wars" | "doubles-multi" | "shift-wars-multi";

type SetupData = {
  format: Format;
  team1: Player[];   // 1v1: [p1]; 2v2: [a,b]; 3v3: [a,b,c]; killer-ffa: all players; doubles-event: fixed draw team A's members, or — with unevenTurnOrder — however many of them actually showed up; shift-wars: a single synthetic entry standing in for the department, or — with unevenTurnOrder — the real players fielded from it
  team2: Player[];   // killer-ffa: empty; doubles-event: fixed draw team B's members (same unevenTurnOrder note as team1); shift-wars: same as team1 but for the other department
  gameType: GameTypeOption;
  /** X01 match length; values follow the live scorer's best-of convention. */
  legs?: number;
  setsToWin?: number;
  legsToWinSet?: number;
  stake: number;
  stakeMode?: "per-player" | "total";
  wagerSides?: [WagerAccount[], WagerAccount[]];
  bullUp?: boolean;
  doublesTeamIds?: [number, number]; // doubles-event only: [team1Id, team2Id] for the season's fixed random-draw teams
  shiftWarsTeamIds?: [number, number]; // shift-wars only: [team1Id, team2Id] for the 3 fixed department teams
  // Set whenever the match was set up through the Uneven Teams toggle with a
  // format that stays literal at submission (doubles-event and shift-wars —
  // the 1v1/2v2/3v3 path instead relabels format itself to "uneven-teams",
  // which is why this is a separate flag rather than the only signal).
  // Drives the live scorer's full-pass turn order the same way format
  // === "uneven-teams" does. For doubles-event/shift-wars this always means
  // "short-handed within the same official team/department" — the two
  // official ids in doublesTeamIds/shiftWarsTeamIds never change, only how
  // many of each side's own players actually threw.
  unevenTurnOrder?: boolean;
  // Set only for a "combined side" match (doubles-event/shift-wars): one
  // official team plays solo against a temporary group of 2+ OTHER official
  // teams combined onto the other side — e.g. Graeme's pairing vs a made-up
  // group pulled from two other pairings. team1/team2 above are still built
  // (team1 = soloPlayers, team2 = every combined team's players flattened
  // together) so the live scorer plays exactly like any other team-vs-team
  // match; this field carries the per-official-team breakdown the backend
  // needs to split the result back across each contributing team's own
  // standings (see doubles.ts/shift-wars.ts's /combined-matches routes).
  // Solo is always "Side A" (team1/doublesTeamIds[0]-equivalent) — the
  // combined group is always "Side B".
  combinedMatch?: {
    soloTeamId: number;
    soloPlayers: Player[];
    combinedTeams: { teamId: number; players: Player[] }[];
  };
  // Set only for a "multi-team" match (doubles-multi/shift-wars-multi): 3+
  // official teams (pairings, or for Shift Wars always all 3 departments)
  // play ONE live elimination game together (MultiKillerScorer — the same
  // engine Killer FFA already uses for individual players), with a single
  // overall survivor who takes the whole wager. team1 holds one synthetic
  // Player entry per participating team (team2 is unused, same shape as
  // killer-ffa's team1/team2 split); multiTeamIds carries each entry's own
  // official team id in the same order, since the live scorer only ever
  // sees names/points, never ids — see doubles.ts/shift-wars.ts's
  // /multi-matches routes for the settlement this submits to.
  multiTeamIds?: number[];
  // Doubles / Shift Wars: official team id → ids of the members who
  // actually threw. Team stats ignore this; it feeds each player's own
  // "games for the team" record (team_match_players).
  whoPlayed?: Record<string, number[]>;
};

type PlayRecoverySnapshot = {
  version: 2;
  setupData: SetupData;
  scorerState: ScorerRecoveryState | null;
  player1Equipment: EquippedCards | null;
  player2Equipment: EquippedCards | null;
  equipmentPhase: "player1" | "player2" | "done";
  savedAt: number;
  /** Every game's own scorer values (see lib/snap-state), for engines without scorerState. */
  scorerValues?: SnapValues | null;
};

type CompletedMatchSnapshot = {
  version: 3;
  phase: "completed";
  setupData: SetupData;
  result: GameResult;
  stats: PracticeStats | null;
  player1Equipment: EquippedCards | null;
  player2Equipment: EquippedCards | null;
  idempotencyKey: string;
  savedAt: number;
};

type InterruptedMatch = {
  setupData: SetupData;
  scorerState: ScorerRecoveryState | null;
  scorerValues: SnapValues | null;
  player1Equipment: EquippedCards | null;
  player2Equipment: EquippedCards | null;
  equipmentPhase: "player1" | "player2" | "done";
};

function decodeInterruptedMatch(value: unknown): InterruptedMatch | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<PlayRecoverySnapshot> & Partial<SetupData>;
  if (candidate.version === 2 && candidate.setupData && typeof candidate.setupData === "object") {
    const scorer = candidate.scorerState;
    return {
      setupData: candidate.setupData,
      scorerState: isScorerRecoveryState(scorer) && recoveryMatchesEngine(scorer, candidate.setupData.gameType?.engine ?? "") ? scorer : null,
      scorerValues: candidate.scorerValues && typeof candidate.scorerValues === "object" && Object.keys(candidate.scorerValues).length > 0 ? candidate.scorerValues : null,
      player1Equipment: candidate.player1Equipment ?? null,
      player2Equipment: candidate.player2Equipment ?? null,
      equipmentPhase: candidate.equipmentPhase === "player2" || candidate.equipmentPhase === "done" ? candidate.equipmentPhase : "player1",
    };
  }
  // Backward compatibility with the original setup-only snapshot.
  if (typeof candidate.format === "string" && Array.isArray(candidate.team1) && Array.isArray(candidate.team2) && candidate.gameType) {
    return { setupData: candidate as SetupData, scorerState: null, scorerValues: null, player1Equipment: null, player2Equipment: null, equipmentPhase: "player1" };
  }
  return null;
}

function decodeCompletedMatch(value: unknown): CompletedMatchSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<CompletedMatchSnapshot>;
  if (candidate.version !== 3 || candidate.phase !== "completed" || !candidate.setupData || !candidate.result) return null;
  if (typeof candidate.idempotencyKey !== "string" || candidate.idempotencyKey.length === 0) return null;
  if (!Number.isInteger(candidate.result.winnerIdx) || candidate.result.winnerIdx < 0) return null;
  return candidate as CompletedMatchSnapshot;
}

type EquippedCards = {
  goodCards: Array<{ id: string; name: string }>;
  badCards: Array<{ id: string; name: string }>;
};

function matchNightSides(data: SetupData): MatchNightSide[] {
  if (data.format === "killer-ffa" || data.format === "doubles-multi" || data.format === "shift-wars-multi") {
    return data.team1.map(player => ({
      title: player.name,
      members: [player.name],
      players: [{ id: player.id, name: player.name, avatarUpdatedAt: player.avatarUpdatedAt, tagline: player.tagline }],
      points: player.points,
      elo: player.elo,
    }));
  }
  return [data.team1, data.team2].map((team, index) => {
    const accountNames = data.wagerSides?.[index]?.map(account => account.name).filter(Boolean) ?? [];
    const title = accountNames.length > 0 ? accountNames.join(" + ") : team.map(player => player.name).join(" & ");
    const accountPoints = data.wagerSides?.[index]?.reduce((total, account) => total + account.points, 0);
    const averageElo = team.length > 0 ? Math.round(team.reduce((total, player) => total + player.elo, 0) / team.length) : undefined;
    return {
      title,
      members: team.map(player => player.name),
      players: team.map(player => ({
        id: player.id,
        name: player.name,
        avatarUpdatedAt: player.avatarUpdatedAt,
        tagline: player.tagline,
      })),
      points: accountPoints ?? (team.length === 1 ? team[0]?.points : undefined),
      elo: averageElo,
    };
  });
}

// The stake entered on the Setup screen is always a PER-PLAYER amount (same
// meaning as a plain 1v1/2v2/3v3 stake) — when the two sides field different
// headcounts, the actual pot that changes hands scales up to whichever side
// is bigger (same "bigger side risks/gains more" rule the backend applies in
// wager.ts/wager-pot.ts), then splits across each side's accounts by weight
// (fielded headcount). This mirrors that scaling for display, so the
// pre-submit preview and the post-match breakdown both show the number that
// will actually move, not the raw per-player figure typed into the input.
function wagerPotScale(sides: [WagerAccount[], WagerAccount[]] | undefined): number {
  if (!sides) return 1;
  const sideWeight = (side: WagerAccount[]) => side.reduce((sum, a) => sum + a.weight, 0);
  return Math.max(sideWeight(sides[0]), sideWeight(sides[1])) || 1;
}

// ── Format config ───────────────────────────────────────────────────────────────
// Note: "2v2 Team Game" and "Doubles Event" are deliberately labeled and
// described differently — they're easy to conflate otherwise. 2v2 is any
// casual pairing of two players for a one-off game; Doubles Event is the
// season's official fixed random-draw teams competition (see the admin
// toggle in Feature Flags to turn the whole event on/off for a season).
// Colors match each format's real established accent elsewhere in the app
// where one already exists (Doubles/Shift Wars come straight from the
// Standings tabs — see leaderboard.tsx) rather than a flat grey per tile;
// 2v2/3v3 had no established color anywhere, so those are new assignments.
const FORMAT_OPTIONS: { key: Format; label: string; icon: string; desc: string; color: string }[] = [
  { key: "1v1",        label: "1v1",             icon: "👤",  desc: "Head to head",                                          color: "#ff005c" },
  { key: "2v2",        label: "2v2 Team Game",   icon: "👥",  desc: "Any 2 players vs any 2 — casual, one-off",              color: "#38bdf8" },
  { key: "3v3",        label: "3v3 Triples",     icon: "👥",  desc: "Teams of 3 — casual, one-off",                          color: "#a78bfa" },
  { key: "killer-ffa", label: "Free-for-all",    icon: "🎯",  desc: "3–6 players, one game: the winner takes the stake from everyone", color: "#ffd24a" },
  { key: "doubles-event", label: "Doubles Event", icon: "🎯", desc: "Official season event — fixed random-draw teams",       color: "#0066ff" },
  { key: "shift-wars", label: "Shift Wars", icon: "🏬",       desc: "Three fixed department teams", color: "#22c55e" },
  { key: "doubles-multi", label: "Doubles Multi-Team", icon: "🎯", desc: "3–6 official pairings, one match, last team standing", color: "#0066ff" },
  { key: "shift-wars-multi", label: "Shift Wars 3-Way", icon: "🏬", desc: "All 3 departments, one match, last team standing", color: "#22c55e" },
];

/** Stored game type for a Free-for-all result: Killer as multi_killer, anything else as team_ffa_<key>. */
const ffaGameType = (g: GameTypeOption) => (g.engine === "MultiKiller" ? "multi_killer" : `team_ffa_${g.key}`);

const TEAM_CATEGORIES: Record<Format, string[]> = {
  "1v1":            ["competitive", "practice", "party", "mini-games"],
  "2v2":            ["team"],
  "3v3":            ["team"],
  "uneven-teams":   ["uneven"],
  "killer-ffa":     ["team"],
  "doubles-event":  ["team"],
  "shift-wars":     ["team"],
  "doubles-multi":  ["team"],
  "shift-wars-multi": ["team"],
};

const TABS_BY_FORMAT: Record<Format, { key: string; label: string }[]> = {
  "1v1":        [
    { key: "competitive", label: "Competitive" },
    { key: "practice",    label: "Practice"    },
    { key: "party",       label: "Party"       },
    { key: "mini-games",  label: "Mini-Games"  },
  ],
  "2v2":            [{ key: "team", label: "Team Games" }],
  "3v3":            [{ key: "team", label: "Team Games" }],
  "uneven-teams":   [{ key: "uneven", label: "Uneven Teams" }],
  "killer-ffa":     [{ key: "team", label: "Free-for-all" }],
  "doubles-event":  [{ key: "team", label: "Team Games" }],
  "shift-wars":     [{ key: "team", label: "Team Games" }],
  "doubles-multi":  [{ key: "team", label: "Killer" }],
  "shift-wars-multi": [{ key: "team", label: "Killer" }],
};

// ── Doubles Event: log a result for the season's fixed random-draw teams ───────
type DoublesTeam = {
  id: number; teamName: string; points: number; elo: number; isEliminated: boolean;
  players: { id: number; name: string }[];
};

function useDoublesTeamsForPlay() {
  const [teams, setTeams]   = useState<DoublesTeam[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const seasonRes = await fetch("/api/seasons/current?leagueType=doubles");
        const season = await seasonRes.json();
        if (!season?.id) { setTeams([]); setLoaded(true); return; }
        const teamsRes = await fetch(`/api/seasons/${season.id}/doubles/teams`);
        const data = await teamsRes.json();
        setTeams(Array.isArray(data) ? data : []);
      } catch {
        setTeams([]);
      }
      setLoaded(true);
    })();
  }, []);

  return { teams, loaded };
}

// ── Doubles team slot selector (Team 1 / Team 2 pick from the fixed draw) ──────
function DoublesTeamSlot({ label, color, value, onChange, exclude, teams }: {
  label: string; color: string; value: string;
  onChange: (v: string) => void; exclude: string[]; teams: DoublesTeam[];
}) {
  // Tap-to-pick sheet (same as the player pickers) instead of a "Select team…" dropdown.
  const items = teams.map(t => ({ id: t.id, name: t.teamName, points: t.points, elo: (t as any).elo ?? null }));
  return (
    <PlayerPickButton label={label} accent={color} players={items} value={value || null} exclude={exclude} placeholder="Tap to pick a team"
      onChange={t => onChange(t ? String(t.id) : "")}
      sub={t => `${t.points}pts${t.elo != null ? ` · ELO ${t.elo}` : ""}`} />
  );
}


// ── Shift Wars: log a result for one of the 3 fixed department teams ───────────
// `players` mirrors what GET /shift-wars/teams already returns (routes/shift-wars.ts
// joins the department roster in) — wasn't captured here until Uneven Teams
// needed to know who's actually on each department, to field a real per-player
// roster instead of always treating the whole department as a single player.
type ShiftWarsTeam = { id: number; name: string; points: number; wins: number; losses: number; players: { id: number; name: string }[] };

function useShiftWarsTeamsForPlay() {
  const [teams, setTeams]   = useState<ShiftWarsTeam[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch("/api/shift-wars/teams")
      .then(r => r.ok ? r.json() : [])
      .then(data => setTeams(Array.isArray(data) ? data : []))
      .catch(() => setTeams([]))
      .finally(() => setLoaded(true));
  }, []);

  return { teams, loaded };
}

// ── Shift Wars team slot selector (Team 1 / Team 2 pick from the fixed 3) ──────
function ShiftWarsTeamSlot({ label, color, value, onChange, exclude, teams }: {
  label: string; color: string; value: string;
  onChange: (v: string) => void; exclude: string[]; teams: ShiftWarsTeam[];
}) {
  // Tap-to-pick sheet (same as the player pickers) instead of a "Select team…" dropdown.
  const items = teams.map(t => ({ id: t.id, name: t.name, points: t.points, elo: (t as any).elo ?? null }));
  return (
    <PlayerPickButton label={label} accent={color} players={items} value={value || null} exclude={exclude} placeholder="Tap to pick a team"
      onChange={t => onChange(t ? String(t.id) : "")}
      sub={t => `${t.points}pts${t.elo != null ? ` · ELO ${t.elo}` : ""}`} />
  );
}

// ── Game type card ─────────────────────────────────────────────────────────────
function GameCard({ gt, selected, onSelect, onRules, isNew }: { gt: GameTypeOption; selected: boolean; onSelect: () => void; onRules: () => void; isNew?: boolean }) {
  return (
    <div onClick={onSelect} className="pdc-card p-3 cursor-pointer transition-all relative overflow-hidden"
      style={{ borderColor: selected ? "#ff005c" : "rgba(255,255,255,0.07)", background: selected ? "rgba(255,0,92,0.06)" : "rgba(255,255,255,0.02)", boxShadow: selected ? "0 0 18px rgba(255,0,92,0.15)" : undefined }}>
      {selected && <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background: "#ff005c" }} />}
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="font-bold text-sm truncate" style={{ fontFamily: "Oswald, sans-serif", color: selected ? "#fff" : "rgba(255,255,255,0.75)", letterSpacing: "0.05em" }}>{gt.name}{isNew && <span className="ms-live-new-badge">New</span>}</div>
          <div className="text-xs mt-0.5 leading-tight line-clamp-2" style={{ color: "rgba(255,255,255,0.3)" }}>{gt.description}</div>
        </div>
        <button onClick={e => { e.stopPropagation(); onRules(); }} className="shrink-0 p-1 rounded" style={{ color: "rgba(255,255,255,0.25)" }} title="View rules">
          <BookOpen className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

// ── Player slot selector ────────────────────────────────────────────────────────
function PlayerSlot({ label, color, value, onChange, exclude, players }: {
  label: string; color: string; value: string;
  onChange: (v: string) => void; exclude: string[]; players: Player[];
}) {
  // Same tap-to-pick sheet as Head to Head and Practice, in place of the old "Pick…" dropdown.
  const me = useCurrentPlayer();
  return (
    <PlayerPickButton label={label} accent={color} players={players} value={value || null} exclude={exclude} meId={me?.playerId ?? null}
      onChange={p => onChange(p ? String(p.id) : "")}
      sub={p => (p as any).balanceName ? `${(p as any).balanceName} · ${p.points} shared team pts` : `${p.points}pts · ELO ${p.elo}`} />
  );
}

/**
 * 1v1 picker: tap-chips like Submit Match instead of two dropdowns. You're filled in as Player 1, so it's
 * usually one tap for the opponent. Tap a picked player to clear them; with both picked, a tap swaps Player 2.
 */
function OneVsOnePicker({ players, p1, p2, onP1, onP2, meId }: {
  players: Player[]; p1: string; p2: string; onP1: (v: string) => void; onP2: (v: string) => void; meId: number | null;
}) {
  const order = [...players].sort((a, b) =>
    Number(b.id === meId) - Number(a.id === meId) || (b.points ?? 0) - (a.points ?? 0) || String(a.name).localeCompare(String(b.name)));
  const tap = (id: string) => {
    if (id === p1) return onP1("");
    if (id === p2) return onP2("");
    if (!p1) return onP1(id);
    onP2(id);
  };
  const SIDE = { p1: "#22c55e", p2: "#ee0a78" };
  return (
    <div>
      <div className="flex justify-between text-[10px] font-bold uppercase mb-1.5 px-0.5" style={{ fontFamily: "Oswald, sans-serif", letterSpacing: ".12em" }}>
        <span style={{ color: SIDE.p1 }}>Player 1{p1 ? `: ${players.find(p => String(p.id) === p1)?.name ?? ""}` : ""}</span>
        <span style={{ color: SIDE.p2 }}>{p2 ? `${players.find(p => String(p.id) === p2)?.name ?? ""}: ` : ""}Player 2</span>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
        {order.map(p => {
          const id = String(p.id), side = id === p1 ? "p1" : id === p2 ? "p2" : null;
          const acc = side ? SIDE[side] : "#8b86a0";
          return (
            <button key={p.id} type="button" onClick={() => tap(id)} className="relative text-left active:scale-[.97] transition-all"
              style={{
                borderRadius: 14, padding: "8px 8px 7px", border: "1px solid transparent",
                background: `linear-gradient(160deg, ${acc}${side ? "33" : "10"}, rgba(20,17,30,.97) 60%) padding-box, linear-gradient(160deg, ${acc}${side ? "ee" : "55"}, rgba(255,255,255,.06) 50%, ${acc}33) border-box`,
                boxShadow: side ? `0 0 16px ${acc}44` : "0 6px 14px rgba(0,0,0,.35)",
                opacity: p1 && p2 && !side ? 0.45 : 1,
              }}>
              <div className="uppercase truncate leading-tight" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 13, color: side ? acc : "#fff" }}>{p.name}</div>
              <div className="leading-tight" style={{ fontSize: 10, color: side ? acc : "#8b86a0", fontFamily: "Oswald, sans-serif", letterSpacing: ".06em" }}>
                {side === "p1" ? "PLAYER 1" : side === "p2" ? "PLAYER 2" : p.id === meId ? `YOU · ${p.points}PTS` : `${p.points}PTS · ${p.elo}`}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const LAST_PLAY_GAME_KEY = "tkdl:last-play-game";
const LAST_PLAY_MATCH_KEY = "tkdl:last-play-match";

// ── Setup Screen ───────────────────────────────────────────────────────────────
function SetupScreen({ onStart: commitSetup }: { onStart: (d: SetupData) => void }) {
  const [matchdayDraft] = useState(() => readMatchdayDraft());
  const { data: playersData } = useListPlayers();
  const currentPlayer         = useCurrentPlayer();
  const { data: appSettings }  = useSettings();
  const doublesEventEnabled    = appSettings?.doubles_event_enabled ?? true;
  const shiftWarsEnabled       = appSettings?.shift_wars_enabled ?? false;
  // Off by default, same as Shift Wars — Uneven Teams is brand new and still
  // being tested (Admin → Feature Flags → Beta Features). It isn't its own
  // Format tile — it's a toggle that appears within Singles/2v2/3v3 once one
  // of those is picked (see unevenEligible below), so it can't be confused
  // with the formats already published/live for the whole league until this
  // flag is switched on.
  const unevenTeamsEnabled     = appSettings?.uneven_teams_enabled ?? false;
  const formatOptions          = FORMAT_OPTIONS
    .filter(f => f.key !== "doubles-event" || doublesEventEnabled)
    .filter(f => f.key !== "shift-wars" || shiftWarsEnabled)
    .filter(f => f.key !== "doubles-multi" || doublesEventEnabled)
    .filter(f => f.key !== "shift-wars-multi" || shiftWarsEnabled);
  const [gameTypes, setGameTypes] = useState<GameTypeOption[]>([]);
  const [format, setFormat]       = useState<Format>(() => matchdayDraft?.competition === "doubles" ? "doubles-event" : matchdayDraft?.competition === "shift-wars" ? "shift-wars" : "1v1");
  // Widened from 3 to 6 slots so the same backing arrays cover Uneven
  // Teams' up-to-6-per-side roster (team-matches.ts's own existing
  // winnerIds/loserIds cap) as well as 2v2/3v3 — resolveTeam() below
  // always slices to whichever size actually applies, so this is a no-op
  // for every existing format.
  const [team1Ids, setTeam1Ids]   = useState<string[]>(() => [matchdayDraft?.competition === "singles" ? String(matchdayDraft.sideAId) : "", "", "", "", "", ""]);
  const [team2Ids, setTeam2Ids]   = useState<string[]>(() => [matchdayDraft?.competition === "singles" ? String(matchdayDraft.sideBId) : "", "", "", "", "", ""]);
  // Uneven Teams' own per-side roster size, each independently adjustable
  // 1–6 — seeded to the base format's normal team size the moment the
  // toggle is switched on (see the Switch below), then freely adjustable
  // from there.
  const [unevenCount1, setUnevenCount1] = useState(1);
  const [unevenCount2, setUnevenCount2] = useState(2);
  const [unevenToggle, setUnevenToggle] = useState(false);
  const [ffaCount, setFfaCount]   = useState(3);
  const [ffaIds, setFfaIds]       = useState<string[]>(["", "", "", "", "", ""]);
  const [selectedGame, setGame]   = useState<GameTypeOption | null>(null);
  const [gameListOpen, setGameListOpen] = useState(true);
  const [formatMode, setFormatMode] = useState<"legs" | "sets">("legs");
  const [selectedLegs, setSelectedLegs] = useState(1);
  const [selectedSets, setSelectedSets] = useState({ sets: 3, legsPerSet: 3 });
  const [stake, setStake]         = useState("5");
  const [tab, setTab]             = useState("competitive");
  const [showAllGames, setShowAllGames] = useState(false);
  const [rulesGame, setRulesGame] = useState<GameTypeOption | null>(null);
  const [bullUp, setBullUp]       = useState(false);
  const [doublesTeam1Id, setDoublesTeam1Id] = useState(matchdayDraft?.competition === "doubles" ? String(matchdayDraft.sideAId) : "");
  const [doublesTeam2Id, setDoublesTeam2Id] = useState(matchdayDraft?.competition === "doubles" ? String(matchdayDraft.sideBId) : "");
  const [shiftWarsTeam1Id, setShiftWarsTeam1Id] = useState(matchdayDraft?.competition === "shift-wars" ? String(matchdayDraft.sideAId) : "");
  const [shiftWarsTeam2Id, setShiftWarsTeam2Id] = useState(matchdayDraft?.competition === "shift-wars" ? String(matchdayDraft.sideBId) : "");
  // "Combined side" match (doubles-event/shift-wars only): Side A stays a
  // single official team (the "solo" side, unchanged); Side B can optionally
  // absorb one or more EXTRA official teams into a temporary group, each
  // with its own roster picker scoped to that team's own players — see
  // combinedMode below. extraTeamIds holds each added team's id (or "" while
  // unpicked); extraTeamPlayerIds holds that team's own fielded roster,
  // keyed by its id.
  const [combinedMode, setCombinedMode] = useState(false);
  const [extraTeamIds, setExtraTeamIds] = useState<string[]>([]);
  const [extraTeamPlayerIds, setExtraTeamPlayerIds] = useState<Record<string, string[]>>({});
  const [whoPlayed, setWhoPlayed] = useState<Record<string, number[]>>({});
  const picksOf = (teamId: string | number | undefined | null): number[] => (teamId == null || teamId === "" ? [] : whoPlayed[String(teamId)] ?? []);
  const setPicks = (teamId: string | number) => (ids: number[]) => setWhoPlayed(prev => ({ ...prev, [String(teamId)]: ids }));
  // "Multi-team" match (doubles-multi/shift-wars-multi only): 3+ official
  // teams play one live elimination game together — a flat list, not two
  // sides. Doubles needs a real picker (3-6 of however many pairings exist
  // this season, seeded to 3 empty slots); Shift Wars never does — there are
  // only ever 3 departments total, so this is auto-filled with all of them
  // the moment that format is picked (see the effect below).
  const [multiTeamIds, setMultiTeamIds] = useState<string[]>(["", "", ""]);

  const { teams: allDoublesTeams, loaded: doublesTeamsLoaded } = useDoublesTeamsForPlay();
  const activeDoublesTeams = allDoublesTeams.filter(t => !t.isEliminated);
  const doublesTeam1 = activeDoublesTeams.find(t => String(t.id) === doublesTeam1Id) ?? null;
  const doublesTeam2 = activeDoublesTeams.find(t => String(t.id) === doublesTeam2Id) ?? null;

  const { teams: shiftWarsTeams, loaded: shiftWarsTeamsLoaded } = useShiftWarsTeamsForPlay();
  const shiftWarsTeam1 = shiftWarsTeams.find(t => String(t.id) === shiftWarsTeam1Id) ?? null;
  const shiftWarsTeam2 = shiftWarsTeams.find(t => String(t.id) === shiftWarsTeam2Id) ?? null;

  useEffect(() => { if (matchdayDraft) clearMatchdayDraft(); }, []); // consume this one launch only

  useEffect(() => {
    fetch("/api/game-types").then(r => r.json()).then(setGameTypes).catch(() => {});
  }, []);

  // Singles: pick the game you last started on this phone, so the usual one is ready to go.
  useEffect(() => {
    if (format !== "1v1" || selectedGame || gameTypes.length === 0) return;
    let key: string | null = null;
    try { key = localStorage.getItem(LAST_PLAY_GAME_KEY); } catch { /* fine */ }
    const gt = key ? gameTypes.find(g => g.key === key) : undefined;
    if (gt) { setGame(gt); setGameListOpen(false); }
  }, [format, gameTypes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset game selection, tab, and the Uneven Teams toggle when format
  // changes — switching the base format (e.g. Singles → 2v2) always starts
  // Uneven Teams fresh rather than carrying over a roster shape that no
  // longer matches what's on screen.
  useEffect(() => {
    setGame(null);
    setGameListOpen(true);
    setFormatMode("legs");
    setSelectedLegs(1);
    setSelectedSets({ sets: 3, legsPerSet: 3 });
    const tabs = TABS_BY_FORMAT[format];
    setTab(tabs[0]?.key ?? "competitive");
    setShowAllGames(false);
    setUnevenToggle(false);
    setCombinedMode(false);
    setExtraTeamIds([]);
    setExtraTeamPlayerIds({});
    setMultiTeamIds(["", "", ""]);
  }, [format]);

  // Shift Wars Multi-Team always means "all 3 departments" — there's nothing
  // to pick, so fill it in automatically the moment the format and the
  // department list are both ready, rather than making the user select
  // what's already the only possible choice.
  useEffect(() => {
    if (format !== "shift-wars-multi" || shiftWarsTeams.length === 0) return;
    setMultiTeamIds(shiftWarsTeams.map(t => String(t.id)));
  }, [format, shiftWarsTeams]);

  // Shift Wars' Uneven Teams roster is scoped to whichever two departments
  // are picked — changing either one invalidates any roster picks already
  // made (they may not even belong to the new department), so clear them
  // and drop back to a clean 1-a-side starting point rather than leaving
  // stale, possibly-wrong picks selected underneath.
  useEffect(() => {
    if (format !== "shift-wars") return;
    setTeam1Ids(["", "", "", "", "", ""]);
    setTeam2Ids(["", "", "", "", "", ""]);
    setUnevenCount1(1);
    setUnevenCount2(1);
    setCombinedMode(false);
    setExtraTeamIds([]);
    setExtraTeamPlayerIds({});
  }, [format, shiftWarsTeam1Id, shiftWarsTeam2Id]);

  // Same idea for Doubles Event's "short-handed" roster — scoped to
  // whichever two official pairings are picked, since a "half of pairing A"
  // pick makes no sense once pairing A changes to a different pairing.
  useEffect(() => {
    if (format !== "doubles-event") return;
    setTeam1Ids(["", "", "", "", "", ""]);
    setTeam2Ids(["", "", "", "", "", ""]);
    setUnevenCount1(1);
    setUnevenCount2(1);
    setCombinedMode(false);
    setExtraTeamIds([]);
    setExtraTeamPlayerIds({});
  }, [format, doublesTeam1Id, doublesTeam2Id]);

  // Only the ranked 1v1 Competitive ladder should hide ELIMINATED players
  // (0 points this season) — everywhere else (1v1 Practice/Party/Mini-Games,
  // 2v2/3v3 Team Games, Killer FFA) is casual and unaffected by singles-ladder
  // elimination, so eliminated players should still be selectable there.
  // INACTIVE (retired/left-the-league) players are excluded everywhere.
  // Doubles Event and Shift Wars already get this right since they pull their
  // rosters from their own team endpoints instead of this players list.
  const isCompetitiveLadder = format === "1v1" && tab === "competitive";
  const players = (playersData as Player[] | undefined)?.filter(p =>
    isCompetitiveLadder ? p.status === "ACTIVE" : p.status !== "INACTIVE"
  ) ?? [];

  // Auto-default Player 1 slot to logged-in player
  useEffect(() => {
    if (!currentPlayer || players.length === 0 || team1Ids[0] !== "") return;
    const match = players.find(p => p.id === currentPlayer.playerId);
    if (match) setTeam1Ids(prev => { const n = [...prev]; n[0] = String(match.id); return n; });
  }, [players.length, currentPlayer?.playerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Collect all selected IDs to prevent duplicates
  const allTeam1 = team1Ids.filter(Boolean);
  const allTeam2 = team2Ids.filter(Boolean);
  const allFfa   = ffaIds.slice(0, ffaCount).filter(Boolean);
  const allSelected = [...allTeam1, ...allTeam2, ...allFfa];

  const teamSize = format === "2v2" ? 2 : format === "3v3" ? 3 : 1;
  // Uneven Teams changes the throwing roster; the base format determines the points account.
  const unevenEligible = format === "1v1" || format === "2v2" || format === "3v3" || format === "doubles-event" || format === "shift-wars";
  const unevenActive   = unevenEligible && unevenToggle && unevenTeamsEnabled;
  // When active, each side has its own independent size instead of the
  // format's shared teamSize — this is the one case where the two sides
  // aren't required to match.
  const team1Size = unevenActive ? unevenCount1 : teamSize;
  const team2Size = unevenActive ? unevenCount2 : teamSize;
  // Shift Wars' free player pool is each department's own assigned roster,
  // and Doubles Event's is each official pairing's own (2-3) members — never
  // the whole player base, since you can't field someone from Twilight on
  // Fresh's side, or someone from a different pairing on this one. Every
  // other uneven-eligible format keeps the normal free pick from the full
  // active player list.
  const swRoster1 = teamRoster(players, shiftWarsTeam1);
  const swRoster2 = teamRoster(players, shiftWarsTeam2);
  const dRoster1 = teamRoster(players, doublesTeam1 ? { ...doublesTeam1, name: doublesTeam1.teamName } : null);
  const dRoster2 = teamRoster(players, doublesTeam2 ? { ...doublesTeam2, name: doublesTeam2.teamName } : null);
  const unevenPool1 = format === "shift-wars" ? swRoster1 : format === "doubles-event" ? dRoster1 : players;
  const unevenPool2 = format === "shift-wars" ? swRoster2 : format === "doubles-event" ? dRoster2 : players;
  // Capped at 6 either way — team1Ids/team2Ids are fixed 6-slot arrays, the
  // same ceiling /api/team-matches already enforces for winnerIds/loserIds.
  // A Doubles Event pairing only ever has 2-3 members anyway, so its own
  // roster size is the real ceiling there.
  const unevenCap1  = format === "shift-wars" ? Math.max(1, Math.min(6, swRoster1.length)) : format === "doubles-event" ? Math.max(1, Math.min(6, dRoster1.length)) : 6;
  const unevenCap2  = format === "shift-wars" ? Math.max(1, Math.min(6, swRoster2.length)) : format === "doubles-event" ? Math.max(1, Math.min(6, dRoster2.length)) : 6;

  // ── Combined side (doubles-event/shift-wars only) ─────────────────────────
  // Side B can optionally absorb extra official teams into a temporary
  // group. Each candidate list excludes Side A, Side B's own team, and
  // whichever other extra teams are already picked, so the same official
  // team never appears twice across the whole match.
  type CombinableTeam = { id: number; name: string; points: number; elo?: number; players: { id: number; name: string }[] };
  const combinableAll: CombinableTeam[] = format === "shift-wars"
    ? shiftWarsTeams.map(t => ({ id: t.id, name: t.name, points: t.points, players: t.players }))
    : format === "doubles-event"
    ? activeDoublesTeams.map(t => ({ id: t.id, name: t.teamName, points: t.points, elo: t.elo, players: t.players }))
    : [];
  const soloTeamId   = format === "shift-wars" ? shiftWarsTeam1Id : format === "doubles-event" ? doublesTeam1Id : "";
  const firstSideBId = format === "shift-wars" ? shiftWarsTeam2Id : format === "doubles-event" ? doublesTeam2Id : "";
  const usedTeamIds = [soloTeamId, firstSideBId, ...extraTeamIds].filter(Boolean);
  const rosterOfTeam = (teamId: string): Player[] => {
    const team = combinableAll.find(t => String(t.id) === teamId);
    return teamRoster(players, team ?? null);
  };
  const canAddExtraTeam = combinableAll.length > usedTeamIds.length;
  const combinedReady = !combinedMode || validCombinedSelection(soloTeamId, firstSideBId, extraTeamIds, extraTeamPlayerIds, rosterOfTeam);

  // Resolve selected player objects
  const resolveTeam = (ids: string[], size: number, pool: Player[]): (Player | null)[] =>
    ids.slice(0, size).map(id => pool.find(p => p.id === Number(id)) ?? null);

  const team1Players = resolveTeam(team1Ids, team1Size, unevenPool1);
  const team2Players = resolveTeam(team2Ids, team2Size, unevenPool2);
  const ffaPlayers   = ffaIds.slice(0, ffaCount).map(id => players.find(p => p.id === Number(id)) ?? null);

  // Multi-team match (doubles-multi/shift-wars-multi) — resolve each picked
  // id against the right official-team pool and build one synthetic Player
  // entry per team, same convention as the "shim" used for a balanced
  // doubles/shift-wars match elsewhere in this file (team account's own
  // points/elo stand in for a "player").
  const multiActive = format === "doubles-multi" || format === "shift-wars-multi";
  const multiMax = format === "doubles-multi" ? 6 : 3;
  const multiParticipants: Player[] = !multiActive ? [] : multiTeamIds.filter(Boolean).map(id => {
    if (format === "doubles-multi") {
      const t = activeDoublesTeams.find(t => String(t.id) === id);
      return t ? { id: t.id, name: t.teamName, points: t.points, elo: t.elo, status: "ACTIVE" } : null;
    }
    const t = shiftWarsTeams.find(t => String(t.id) === id);
    return t ? { id: t.id, name: t.name, points: t.points, elo: 0, status: "ACTIVE" } : null;
  }).filter((p): p is Player => !!p);
  const multiReady = multiActive && multiParticipants.length >= 3
    && new Set(multiTeamIds.filter(Boolean)).size === multiTeamIds.filter(Boolean).length;

  const officialFormat = format === "doubles-event" || format === "shift-wars";
  const totalWager = unevenActive || officialFormat;
  const account = (id: string, count: number): WagerAccount[] => {
    const team = combinableAll.find(t => String(t.id) === id);
    return team ? [{ name: team.name, points: team.points, weight: count }] : [];
  };
  const individualAccounts = (side: (Player | null)[]): WagerAccount[] =>
    side.filter((p): p is Player => !!p).map(p => ({ name: p.name, points: p.points, weight: 1 }));
  const wagerSides: [WagerAccount[], WagerAccount[]] = officialFormat
    ? [account(soloTeamId, team1Size), [
        ...account(firstSideBId, team2Size),
        ...(unevenActive && combinedMode ? extraTeamIds.flatMap(id => account(id, extraTeamPlayerIds[id]?.length ?? 0)) : []),
      ]]
    : [individualAccounts(team1Players), individualAccounts(team2Players)];
  const sideBThrowers = [
    ...team2Players.filter((p): p is Player => !!p),
    ...(unevenActive && combinedMode ? extraTeamIds.flatMap(id => (extraTeamPlayerIds[id] ?? []).flatMap(pid => rosterOfTeam(id).filter(p => String(p.id) === pid))) : []),
  ];
  // Who actually threw, per official team. Uneven/combined setups already
  // name their throwers; balanced and multi matches use the picker.
  function whoPlayedFor(data: SetupData): Record<string, number[]> | undefined {
    if (data.combinedMatch) {
      const m: Record<string, number[]> = { [data.combinedMatch.soloTeamId]: data.combinedMatch.soloPlayers.map(p => p.id) };
      for (const t of data.combinedMatch.combinedTeams) m[t.teamId] = t.players.map(p => p.id);
      return m;
    }
    const ids = data.doublesTeamIds ?? data.shiftWarsTeamIds;
    if (ids) {
      if (data.unevenTurnOrder) return { [ids[0]]: data.team1.map(p => p.id), [ids[1]]: data.team2.map(p => p.id) };
      return { [ids[0]]: picksOf(ids[0]), [ids[1]]: picksOf(ids[1]) };
    }
    if (data.multiTeamIds) return Object.fromEntries(data.multiTeamIds.map(id => [String(id), picksOf(id)]));
    return undefined;
  }
  function matchLengthProps(): Pick<SetupData, "legs" | "setsToWin" | "legsToWinSet"> {
    // Team 501 (Doubles, Shift Wars, 2v2, 3v3) plays legs and sets too (28 Dec 2026), and so does a team playing an
    // X01 the team scorer doesn't do (double in, treble out), on the 1v1 scorer.
    const teamX01 = selectedGame?.engine === "TeamX01" || (format !== "1v1" && format !== "killer-ffa" && selectedGame?.engine === "X01");
    if (!teamX01 && (format !== "1v1" || unevenActive || selectedGame?.engine !== "X01")) return {};
    if (formatMode === "sets") {
      const bestOfSets = selectedSets.sets * 2 - 1;
      const bestOfLegs = selectedSets.legsPerSet * 2 - 1;
      return { legs: bestOfLegs, setsToWin: bestOfSets, legsToWinSet: bestOfLegs };
    }
    return selectedLegs > 1 ? { legs: selectedLegs } : {};
  }

  function onStart(data: SetupData) {
    // Always "per-player" — the figure typed into Stake is per player, and
    // the backend (wagerPot/combinedPot in wager-pot.ts/wager.ts) is what
    // scales it up to the real pot when the sides field different headcounts.
    // A previous version of this screen sent "total" here whenever Uneven
    // Teams/Doubles/Shift Wars was active, which told the backend to treat
    // the typed number as the WHOLE pot already — so e.g. a 5pt stake in a
    // 1-vs-2 match moved a flat 5pts for everyone instead of scaling to a
    // 10pt pot (5 per head on the bigger side). wagerSides/wagerPotScale
    // below are purely for the on-screen preview of that same scaled split.
    commitSetup({ ...data, ...matchLengthProps(), stakeMode: "per-player", ...(totalWager ? { wagerSides } : {}), whoPlayed: whoPlayedFor(data) });
  }

  // Stake validation
  const activePlayers: Player[] = format === "killer-ffa"
    ? ffaPlayers.filter((p): p is Player => !!p)
    : multiActive
    ? multiParticipants
    : format === "doubles-event"
    ? [doublesTeam1, doublesTeam2].filter((t): t is DoublesTeam => !!t)
        .map(t => ({ id: t.id, name: t.teamName, points: t.points, elo: t.elo, status: "ACTIVE" }))
    : format === "shift-wars"
    ? [shiftWarsTeam1, shiftWarsTeam2].filter((t): t is ShiftWarsTeam => !!t)
        .map(t => ({ id: t.id, name: t.name, points: t.points, elo: 0, status: "ACTIVE" }))
    : [...team1Players, ...team2Players].filter((p): p is Player => !!p);
  // Legacy per-player wagers keep their existing cap. Total wagers validate each exact account share below.
  const isTeamVsTeam = format === "1v1" || format === "2v2" || format === "3v3";
  const biggerSide = Math.max(team1Size, team2Size) || 1;
  let maxStake: number;
  if (format === "shift-wars" && unevenActive) {
    const deptCap = (t: ShiftWarsTeam | null) => t && t.points > 0 ? Math.floor(t.points / biggerSide) : 0;
    const deptCaps = [deptCap(shiftWarsTeam1), deptCap(shiftWarsTeam2)].filter(c => c > 0);
    maxStake = deptCaps.length > 0 ? Math.min(...deptCaps) : 0;
  } else if (format === "doubles-event" && unevenActive) {
    const pairCap = (t: DoublesTeam | null) => t && t.points > 0 ? Math.floor(t.points / biggerSide) : 0;
    const pairCaps = [pairCap(doublesTeam1), pairCap(doublesTeam2)].filter(c => c > 0);
    maxStake = pairCaps.length > 0 ? Math.min(...pairCaps) : 0;
  } else if (isTeamVsTeam) {
    const sideCap = (p: Player | null, sideSize: number) => p && p.points > 0 ? Math.floor(p.points * sideSize / biggerSide) : 0;
    const caps = [
      ...team1Players.map(p => sideCap(p, team1Size)),
      ...team2Players.map(p => sideCap(p, team2Size)),
    ].filter(c => c > 0);
    maxStake = caps.length > 0 ? Math.min(...caps) : 0;
  } else {
    const positiveBalances = activePlayers.map(p => p.points).filter(pts => pts > 0);
    maxStake = positiveBalances.length > 0 ? Math.min(...positiveBalances) : 0;
  }
  const hasZeroBalancePlayer = activePlayers.some(p => p.points === 0);
  const stakeN = Number(stake);
  // The real pot once headcount scaling is applied — see wagerPotScale.
  const effectivePot = stakeN * wagerPotScale(wagerSides);
  const stakeErr = totalWager ? totalWagerError(effectivePot, wagerSides) : activePlayers.length > 0
    ? (!Number.isSafeInteger(stakeN) || stakeN < 1 ? "Enter a whole-number stake of at least 1pt" : (maxStake > 0 && stakeN > maxStake) ? `Max is ${maxStake}pts (lowest balance)` : "")
    : "";

  // Readiness check
  const team1Ready = (format === "1v1" && !unevenActive)
    ? (team1Ids[0] !== "" && team2Ids[0] !== "" && team1Ids[0] !== team2Ids[0])
    : team1Players.every(Boolean);
  const team2Ready = (format === "1v1" && !unevenActive) ? true : team2Players.every(Boolean);
  const ffaReady   = format === "killer-ffa" && ffaPlayers.every(Boolean) && new Set(ffaIds.slice(0, ffaCount).filter(Boolean)).size === ffaCount;
  const doublesReady = format === "doubles-event" && !!doublesTeam1 && !!doublesTeam2 && doublesTeam1.id !== doublesTeam2.id
    && (!unevenActive || (team1Players.every(Boolean) && team2Players.every(Boolean))) && combinedReady
    && (unevenActive || (picksOf(doublesTeam1.id).length > 0 && picksOf(doublesTeam2.id).length > 0));
  const shiftWarsReady = format === "shift-wars" && !!shiftWarsTeam1 && !!shiftWarsTeam2 && shiftWarsTeam1.id !== shiftWarsTeam2.id
    && (!unevenActive || (team1Players.every(Boolean) && team2Players.every(Boolean))) && combinedReady
    && (unevenActive || (picksOf(shiftWarsTeam1.id).length > 0 && picksOf(shiftWarsTeam2.id).length > 0));
  const whoPlayedMissing = format === "doubles-event"
    ? !!doublesTeam1 && !!doublesTeam2 && (picksOf(doublesTeam1.id).length === 0 || picksOf(doublesTeam2.id).length === 0)
    : format === "shift-wars"
    ? !!shiftWarsTeam1 && !!shiftWarsTeam2 && (picksOf(shiftWarsTeam1.id).length === 0 || picksOf(shiftWarsTeam2.id).length === 0)
    : false;
  const multiPicksReady = multiParticipants.every(p => picksOf(p.id).length > 0);

  const playersReady = format === "killer-ffa" ? ffaReady
    : multiActive ? (multiReady && multiPicksReady)
    : format === "doubles-event" ? doublesReady
    : format === "shift-wars" ? shiftWarsReady
    : (team1Ready && team2Ready);
  const canStart = playersReady && !!selectedGame && !stakeErr;
  const startIssues: string[] = [];
  if (unevenActive) {
    if (officialFormat && (!soloTeamId || !firstSideBId)) startIssues.push("Choose an official team for both sides.");
    const missingA = team1Players.filter(p => !p).length;
    const missingB = team2Players.filter(p => !p).length;
    if (missingA) startIssues.push(`Side A: select ${missingA} remaining player${missingA === 1 ? "" : "s"}, or remove unused slots with −.`);
    if (missingB) startIssues.push(`Side B: select ${missingB} remaining player${missingB === 1 ? "" : "s"}, or remove unused slots with −.`);
    if (combinedMode && !combinedReady) startIssues.push("Choose each additional team and at least one player from it, or turn off Combine another team.");
    if (!selectedGame) startIssues.push("Select X01 or Cricket and enter a valid starting score.");
    if (stakeErr) startIssues.push(stakeErr);
  }

  // Game type filtering
  const allowedCats = TEAM_CATEGORIES[format];
  const tabGames = gameTypes.filter(g => {
    if (g.enabled === false) return false;
    // Free-for-all (singles, 3–6 players): Killer for that count, plus every game the group scorers
    // can play (X01, Cricket, the Around the World family), same as Practice group games.
    if (format === "killer-ffa" && g.engine !== "MultiKiller") return groupCapable(g);
    if (format === "killer-ffa" || multiActive) {
      // Only show MultiKiller games, filter by player count — multi-team
      // matches reuse the exact same engine/config shape as Singles' Killer
      // FFA, just with pairing/department names standing in for players.
      if (g.engine !== "MultiKiller") return false;
      const cfg = JSON.parse(g.config ?? "{}") as { playerCount?: number };
      return cfg.playerCount === (multiActive ? multiParticipants.length : ffaCount);
    }
    return allowedCats.includes(g.category) && g.category === tab;
  });

  // Most-played games first; the rest behind "Show all" (head-to-head tabs only: team and Killer lists are short).
  const condensed = format === "1v1" ? condenseGames(tabGames, { expanded: showAllGames, selectedKey: selectedGame?.key }) : { shown: tabGames, hidden: 0 };

  const updateFfaId = (idx: number, val: string) => {
    setFfaIds(prev => { const n = [...prev]; n[idx] = val; return n; });
  };

  const updateTeam = (team: 1|2, idx: number, val: string) => {
    if (team === 1) setTeam1Ids(prev => { const n = [...prev]; n[idx] = val; return n; });
    else setTeam2Ids(prev => { const n = [...prev]; n[idx] = val; return n; });
  };

  // Rematch card: last singles opponent + game started on this phone.
  const rematch = (() => {
    try {
      const raw = localStorage.getItem(LAST_PLAY_MATCH_KEY); if (!raw) return null;
      const v = JSON.parse(raw) as { opponentId: number; gameKey: string };
      const opponent = players.find(p => p.id === v.opponentId); const game = gameTypes.find(g => g.key === v.gameKey);
      return opponent && game && opponent.id !== currentPlayer?.playerId ? { opponent, game } : null;
    } catch { return null; }
  })();
  const loadRematch = () => {
    if (!rematch) return;
    const meId = currentPlayer?.playerId;
    if (meId && players.some(p => p.id === meId)) updateTeam(1, 0, String(meId));
    updateTeam(2, 0, String(rematch.opponent.id));
    setGame(rematch.game); setGameListOpen(false);
    setTimeout(() => document.getElementById("ms-start")?.scrollIntoView({ behavior: "smooth", block: "end" }), 60);
  };

  const handleStart = () => {
    if (!canStart || !selectedGame) return;
    if (format === "1v1" && !unevenActive) {
      try {
        localStorage.setItem(LAST_PLAY_GAME_KEY, selectedGame.key);
        const meId = currentPlayer?.playerId ? String(currentPlayer.playerId) : "";
        const opp = team1Ids[0] === meId ? team2Ids[0] : team2Ids[0] === meId ? team1Ids[0] : team2Ids[0];
        if (opp) localStorage.setItem(LAST_PLAY_MATCH_KEY, JSON.stringify({ opponentId: Number(opp), gameKey: selectedGame.key }));
      } catch { /* fine */ }
    }
    if (format === "killer-ffa") {
      onStart({ format, team1: ffaPlayers.filter((p): p is Player => !!p), team2: [], gameType: selectedGame, stake: stakeN });
    } else if (multiActive) {
      // 3+ official teams (pairings or departments) in one live elimination
      // match — same shape as Killer FFA above, just with team entities
      // standing in for individual players. multiTeamIds carries each
      // participant's real doubles/shift-wars team id through to submit().
      onStart({
        format,
        team1: multiParticipants,
        team2: [],
        gameType: selectedGame,
        stake: stakeN,
        multiTeamIds: multiParticipants.map(p => p.id),
      });
    } else if (format === "doubles-event") {
      if (!doublesTeam1 || !doublesTeam2) return;
      if (unevenActive && combinedMode) {
        // Side A (solo) plays one live match against Side B's group of 2+
        // official pairings. Each combined pairing's own fielded roster is
        // its own array here so the backend can split the result back
        // across each one's own standing — see combinedMatch on SetupData.
        const soloPlayers = team1Players.filter((p): p is Player => !!p);
        const firstSideBPlayers = team2Players.filter((p): p is Player => !!p);
        const extraTeams = extraTeamIds
          .filter(id => id !== "")
          .map(id => ({
            teamId: Number(id),
            players: (extraTeamPlayerIds[id] ?? [])
              .map(pid => rosterOfTeam(id).find(p => String(p.id) === pid))
              .filter((p): p is Player => !!p),
          }));
        onStart({
          format: "doubles-event",
          team1: soloPlayers,
          team2: [...firstSideBPlayers, ...extraTeams.flatMap(t => t.players)],
          gameType: selectedGame,
          stake: stakeN,
          bullUp,
          doublesTeamIds: [doublesTeam1.id, doublesTeam2.id],
          unevenTurnOrder: true,
          combinedMatch: {
            soloTeamId: doublesTeam1.id,
            soloPlayers,
            combinedTeams: [{ teamId: doublesTeam2.id, players: firstSideBPlayers }, ...extraTeams],
          },
        });
        return;
      }
      if (unevenActive) {
        // Real throwers share their official pairing's points account.
        // The total wager stays fixed regardless of roster size.
        onStart({
          format: "doubles-event",
          team1: team1Players.filter((p): p is Player => !!p),
          team2: team2Players.filter((p): p is Player => !!p),
          gameType: selectedGame,
          stake: stakeN,
          bullUp,
          doublesTeamIds: [doublesTeam1.id, doublesTeam2.id],
          unevenTurnOrder: true,
        });
        return;
      }
      const shim = (t: DoublesTeam): Player[] =>
        t.players.map(p => ({ id: p.id, name: p.name, points: t.points, elo: t.elo, status: "ACTIVE" }));
      onStart({
        format,
        team1: shim(doublesTeam1),
        team2: shim(doublesTeam2),
        gameType: selectedGame,
        stake: stakeN,
        bullUp,
        doublesTeamIds: [doublesTeam1.id, doublesTeam2.id],
      });
    } else if (format === "shift-wars") {
      if (!shiftWarsTeam1 || !shiftWarsTeam2) return;
      if (unevenActive && combinedMode) {
        const soloPlayers = team1Players.filter((p): p is Player => !!p);
        const firstSideBPlayers = team2Players.filter((p): p is Player => !!p);
        const extraTeams = extraTeamIds
          .filter(id => id !== "")
          .map(id => ({
            teamId: Number(id),
            players: (extraTeamPlayerIds[id] ?? [])
              .map(pid => rosterOfTeam(id).find(p => String(p.id) === pid))
              .filter((p): p is Player => !!p),
          }));
        onStart({
          format: "shift-wars",
          team1: soloPlayers,
          team2: [...firstSideBPlayers, ...extraTeams.flatMap(t => t.players)],
          gameType: selectedGame,
          stake: stakeN,
          bullUp,
          shiftWarsTeamIds: [shiftWarsTeam1.id, shiftWarsTeam2.id],
          unevenTurnOrder: true,
          combinedMatch: {
            soloTeamId: shiftWarsTeam1.id,
            soloPlayers,
            combinedTeams: [{ teamId: shiftWarsTeam2.id, players: firstSideBPlayers }, ...extraTeams],
          },
        });
        return;
      }
      if (unevenActive) {
        // Real throwers share their department's points account.
        // The total wager stays fixed regardless of roster size.
        onStart({
          format: "shift-wars",
          team1: team1Players.filter((p): p is Player => !!p),
          team2: team2Players.filter((p): p is Player => !!p),
          gameType: selectedGame,
          stake: stakeN,
          bullUp,
          shiftWarsTeamIds: [shiftWarsTeam1.id, shiftWarsTeam2.id],
          unevenTurnOrder: true,
        });
        return;
      }
      const shim = (t: ShiftWarsTeam): Player[] => [{ id: t.id, name: t.name, points: t.points, elo: 0, status: "ACTIVE" }];
      onStart({
        format,
        team1: shim(shiftWarsTeam1),
        team2: shim(shiftWarsTeam2),
        gameType: selectedGame,
        stake: stakeN,
        bullUp,
        shiftWarsTeamIds: [shiftWarsTeam1.id, shiftWarsTeam2.id],
      });
    } else if (unevenActive) {
      // Uneven Teams was reached via the toggle under Singles/2v2/3v3, not
      // its own tile — but the match itself is submitted the same way
      // regardless of which base format it started from, so the rest of
      // the app (isTeam checks, formatLabel, the live scorer's turn order)
      // only ever needs to know it was an Uneven Teams match.
      onStart({
        format: "uneven-teams",
        team1: team1Players.filter((p): p is Player => !!p),
        team2: team2Players.filter((p): p is Player => !!p),
        gameType: selectedGame,
        stake: stakeN,
        bullUp,
      });
    } else if (format === "1v1") {
      const p1 = players.find(p => String(p.id) === team1Ids[0])!;
      const p2 = players.find(p => String(p.id) === team2Ids[0])!;
      onStart({ format, team1: [p1], team2: [p2], gameType: selectedGame, stake: stakeN, bullUp: bullUp || selectedGame.engine === "Gauntlet" });
    } else {
      onStart({
        format,
        team1: team1Players.filter((p): p is Player => !!p),
        team2: team2Players.filter((p): p is Player => !!p),
        gameType: selectedGame,
        stake: stakeN,
        bullUp,
      });
    }
  };

  const tabs = TABS_BY_FORMAT[format];

  // ── Three-step singles setup (Who / What / Stakes) ────────────────────────────
  // The default for singles. It drives the same state and handleStart as the full setup below, so stake checks,
  // match length and starting all go through the same code. Team formats use the full setup ("Other formats").
  const [wizStep, setWizStep] = useState<1 | 2 | 3>(1);
  const [wizAllGames, setWizAllGames] = useState(false);
  const [teamClassic, setTeamClassic] = useState(false);
  const [teamSide, setTeamSide] = useState<1 | 2>(1);
  const wizOn = format === "1v1" && !unevenActive && !matchdayDraft;
  const meIdStr = currentPlayer?.playerId ? String(currentPlayer.playerId) : "";
  const { data: gameCounts } = useQuery<Record<string, number>>({
    queryKey: ["game-counts", currentPlayer?.playerId],
    queryFn: async () => { const r = await fetch(`/api/players/${currentPlayer!.playerId}/game-counts`, { credentials: "include" }); return r.ok ? r.json() : {}; },
    enabled: wizOn && !!currentPlayer?.playerId, staleTime: 10 * 60 * 1000,
  });
  // Same game typed by hand ("501", "3 darts") or scored ("501_double_out") counts as one card.
  const WIZ_DEFAULT = ["501_double_out", "301_double_out", "cricket", "three_darts", "around_the_world", "gauntlet"];
  const wizAlias: Record<string, string> = { "501": "501_double_out", "501doubleout": "501_double_out", "301": "301_double_out", "301doubleout": "301_double_out",
    cricket: "cricket", aroundtheworld: "around_the_world", "3darts": "three_darts", threedarts: "three_darts", gauntlet: "gauntlet", thegauntlet: "gauntlet" };
  const wizKeyOf = (raw: string) => {
    if (gameTypes.some(g => g.key === raw)) return raw;
    const n = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
    return wizAlias[n] ?? gameTypes.find(g => g.name.toLowerCase().replace(/[^a-z0-9]/g, "") === n)?.key ?? null;
  };
  const wizPlayed: Record<string, number> = {};
  for (const [raw, nPlayed] of Object.entries(gameCounts ?? {}) as [string, number][]) { const k = wizKeyOf(raw); if (k) wizPlayed[k] = (wizPlayed[k] ?? 0) + nPlayed; }
  const wizGames = (() => {
    // Only the six core games get a card (Gauntlet only once its switch is on); everything else is under "All games".
    const byPlays = (a: GameTypeOption, b: GameTypeOption) => (wizPlayed[b.key] ?? 0) - (wizPlayed[a.key] ?? 0);
    const core = WIZ_DEFAULT.map(k => gameTypes.find(g => g.key === k)).filter((g): g is GameTypeOption => !!g);
    return core.sort((a, b) => byPlays(a, b) || WIZ_DEFAULT.indexOf(a.key) - WIZ_DEFAULT.indexOf(b.key));
  })();
  // Your most-played game overall, for "YOUR USUAL" on its tile.
  const wizUsual = Object.entries(wizPlayed).sort((a, b) => b[1] - a[1])[0]?.[0] ?? wizGames.find(g => (wizPlayed[g.key] ?? 0) > 0)?.key ?? null;
  const WIZ_COLOR: Record<string, [string, string]> = { X01: ["rgba(255,0,92,.35)", "rgba(255,0,92,.7)"], Cricket: ["rgba(34,197,94,.3)", "rgba(34,197,94,.7)"],
    CountUp: ["rgba(255,122,26,.32)", "rgba(255,122,26,.75)"], Sequence: ["rgba(34,211,238,.28)", "rgba(34,211,238,.7)"], Gauntlet: ["rgba(168,85,247,.32)", "rgba(168,85,247,.7)"] };
  const wizColor = (g: GameTypeOption, i: number) => g.key.startsWith("301") ? ["rgba(0,102,255,.35)", "rgba(0,102,255,.7)"] : WIZ_COLOR[g.engine] ?? [["rgba(255,210,74,.28)", "rgba(255,210,74,.7)"], ["rgba(168,85,247,.32)", "rgba(168,85,247,.7)"]][i % 2];
  const wizTitle = (g: GameTypeOption) => {
    const m = /^(\d{3,4})\b/.exec(g.name);
    if (m) return { big: m[1], sub: g.name.replace(/^\d{3,4}\s*[–-]?\s*/, "") || "Double out", cls: "" };
    if (g.key === "gauntlet") return { big: "Gauntlet", sub: "Best of 3 games", cls: "sm" };
    if (g.key === "three_darts") return { big: "3 Darts", sub: "Highest visit wins", cls: "" };
    const short = g.name.replace(/^The /, "");
    return { big: short, sub: g.description?.split(/[.;]/)[0]?.slice(0, 28) ?? "", cls: short.length > 9 ? "xs" : short.length > 6 ? "sm" : "" };
  };
  const opp = players.find(p => String(p.id) === team2Ids[0]);
  const me = players.find(p => String(p.id) === team1Ids[0]);
  // This pairing's league record per game family, for "You lead 5–3" on the game tiles.
  const { data: wizH2hRaw } = useQuery<{ timelineMatches?: { winnerId: number; loserId: number; gameType: string | null }[] }>({
    queryKey: ["h2h-games", me?.id, opp?.id],
    queryFn: async () => { const r = await fetch(`/api/stats/h2h?p1=${me!.id}&p2=${opp!.id}`, { credentials: "include" }); return r.ok ? r.json() : {}; },
    enabled: wizOn && wizStep === 2 && !!me && !!opp, staleTime: 5 * 60 * 1000,
  });
  const wizH2h = useMemo<H2H>(() => {
    const out: H2H = {};
    if (!me || !wizH2hRaw?.timelineMatches) return out;
    const fams = buildFamilies(gameTypes);
    for (const m of wizH2hRaw.timelineMatches) {
      const k = m.gameType ? wizKeyOf(m.gameType) : null;
      const f = familyOfKey(fams, k);
      if (!f) continue;
      const r = (out[f.id] ??= { w: 0, l: 0 });
      if (Number(m.winnerId) === Number(me.id)) r.w++; else r.l++;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizH2hRaw, me?.id, gameTypes]);
  const avatar = (p?: Player) => p?.avatarUpdatedAt ? <img src={`/api/players/${p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`} alt="" /> : (p?.name?.[0] ?? "?").toUpperCase();
  const isX01 = selectedGame?.engine === "X01";
  const quickStakes = [1, 5, 10].filter(v => !maxStake || v <= maxStake);
  const [wizPickMe, setWizPickMe] = useState(false);
  // The singles game a team picked (the picker shows it as picked); selectedGame holds its team version.
  const [teamBaseGame, setTeamBaseGame] = useState<GameTypeOption | null>(null);

  // Team setup in the same three steps (Doubles, Shift Wars, 2v2, 3v3, Free-for-all). Uneven, combined and 3-way
  // matches, and anything loaded from Matchday Control, keep the full setup ("More options").
  const teamWizOn = !teamClassic && !unevenActive && !matchdayDraft &&
    (format === "doubles-event" || format === "shift-wars" || format === "2v2" || format === "3v3" || format === "killer-ffa");
  const pickFormat = (f: Format) => { setTeamClassic(false); setWizStep(1); setTeamSide(1); setFormat(f); };
  const fmtRow = (
    <div className="msw-fmt">
      <button type="button" className={format === "1v1" ? "on" : ""} onClick={() => pickFormat("1v1")}>1v1</button>
      {doublesEventEnabled && <button type="button" className={format === "doubles-event" ? "on" : ""} onClick={() => pickFormat("doubles-event")}>Doubles</button>}
      {shiftWarsEnabled && <button type="button" className={format === "shift-wars" ? "on" : ""} onClick={() => pickFormat("shift-wars")}>Shift Wars</button>}
      <button type="button" className={format === "2v2" || format === "3v3" || format === "killer-ffa" ? "on" : ""} onClick={() => pickFormat("2v2")}>Teams</button>
    </div>
  );

  // Match length (singles and teams, X01): 1 leg to first to 5 in one tap, or any number up to first to 15 with
  // the − and +; or sets (sets to win, legs per set). Graeme, 28 Dec 2026.
  const ftLegs = (selectedLegs + 1) / 2;
  const lengthPicker = (<>
    <div className="msw-lbl">Match length</div>
    <div className="msw-ls">
      <button type="button" className={formatMode === "legs" ? "on" : ""} onClick={() => setFormatMode("legs")}>Legs</button>
      <button type="button" className={formatMode === "sets" ? "on" : ""} onClick={() => setFormatMode("sets")}>Sets</button>
    </div>
    {formatMode === "legs" ? (<>
      <div className="msw-seg msw-seg5">
        {[1, 3, 5, 7, 9].map(n => (
          <button type="button" key={n} className={selectedLegs === n ? "on" : ""} onClick={() => setSelectedLegs(n)}>
            {n === 1 ? "1" : `FT${(n + 1) / 2}`}<small>{n === 1 ? "leg" : `first to ${(n + 1) / 2}`}</small>
          </button>
        ))}
      </div>
      <div className="msw-setrow msw-custom">
        <div className="sk">OR FIRST TO</div>
        <div className="msw-step">
          <button type="button" aria-label="Fewer legs" disabled={ftLegs <= 1} onClick={() => setSelectedLegs(n => Math.max(1, n - 2))}>−</button>
          <b>{ftLegs}</b>
          <button type="button" aria-label="More legs" disabled={ftLegs >= 15} onClick={() => setSelectedLegs(n => Math.min(29, n + 2))}>+</button>
        </div>
      </div>
      <div className="msw-sum">{ftLegs === 1 ? "One leg" : `First to ${ftLegs} legs (best of ${selectedLegs})`}</div>
    </>) : (<>
      <div className="msw-setrow"><div className="sk">SETS TO WIN</div><div className="msw-nums">{[1, 2, 3, 4, 5].map(n => <button type="button" key={n} className={selectedSets.sets === n ? "on" : ""} onClick={() => setSelectedSets(v => ({ ...v, sets: n }))}>{n}</button>)}</div></div>
      <div className="msw-setrow"><div className="sk">LEGS PER SET</div><div className="msw-nums">{[1, 2, 3, 4, 5].map(n => <button type="button" key={n} className={selectedSets.legsPerSet === n ? "on" : ""} onClick={() => setSelectedSets(v => ({ ...v, legsPerSet: n }))}>{n}</button>)}</div></div>
      <div className="msw-sum">First to {selectedSets.sets} set{selectedSets.sets === 1 ? "" : "s"} · first to {selectedSets.legsPerSet} leg{selectedSets.legsPerSet === 1 ? "" : "s"} in each set</div>
    </>)}
  </>);

  if (wizOn) {
    // Nobody logged in (shared device): tap two players and the matchup is made. First tap is Player 1, second is
    // Player 2; tap a picked player again to take them off. Logged in: you're Player 1 and the grid picks the opponent.
    const shared = !meIdStr;
    const tapTile = (id: string) => {
      if (!shared) { updateTeam(2, 0, id === team2Ids[0] ? "" : id); return; }
      if (id === team1Ids[0]) { updateTeam(1, 0, ""); return; }
      if (id === team2Ids[0]) { updateTeam(2, 0, ""); return; }
      if (!team1Ids[0]) updateTeam(1, 0, id); else updateTeam(2, 0, id);
    };
    const oppList = [...players].filter(p => shared || String(p.id) !== team1Ids[0])
      .sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || a.name.localeCompare(b.name));
    const steps = (
      <div className="msw-steps">{[1, 2, 3].map(n => <i key={n} className={n === wizStep ? "on" : n < wizStep ? "done" : ""} />)}</div>
    );
    const close = () => { if (wizStep > 1) setWizStep(s => (s - 1) as 1 | 2 | 3); else window.history.length > 1 ? window.history.back() : window.location.assign("/"); };
    return (
      <main className="msw">
        <div className="msw-bg" />
        <div className="msw-hdr">
          <button type="button" className="msw-x" onClick={close} aria-label={wizStep > 1 ? "Back" : "Close"}>{wizStep > 1 ? <ChevronRight className="w-4 h-4" style={{ transform: "rotate(180deg)" }} /> : "✕"}</button>
          <div className="t">{wizStep === 1 ? "Match scorer" : `${me?.name ?? "?"} v ${opp?.name ?? "?"}${wizStep === 3 && selectedGame ? ` · ${wizTitle(selectedGame).big}` : ""}`}</div>
          {steps}
        </div>

        {wizStep === 1 && (<>
          {fmtRow}
          <div className="msw-big">Who's on<br /><span>the oche?</span></div>
          <div className="msw-face">
            <button type="button" className="msw-slot" onClick={() => setWizPickMe(true)}>
              <div className={`msw-ring ${me ? "" : "empty"}`}>{me ? avatar(me) : "?"}</div>
              <b>{me?.name ?? "Player 1"}</b><small>{me ? (String(me.id) === meIdStr ? `YOU · ${me.points} PTS` : `${me.points} PTS`) : "TAP BELOW"}</small>
            </button>
            <div className="msw-vs"><span>VS</span></div>
            <div className="msw-slot p2">
              <div className={`msw-ring ${opp ? "p2" : "empty"}`}>{opp ? avatar(opp) : "?"}</div>
              <b style={opp ? undefined : { color: "#8e88a6" }}>{opp?.name ?? (shared ? "Player 2" : "Opponent")}</b><small>{opp ? `${opp.points} PTS · ${opp.elo} ELO` : "TAP BELOW"}</small>
            </div>
          </div>
          {rematch && (
            <button type="button" className="msw-rematch" onClick={() => { loadRematch(); setWizStep(3); }}>
              <span className="i"><RotateCcw className="w-5 h-5" /></span>
              <span className="min-w-0"><small>REMATCH</small><b>vs {rematch.opponent.name} · {wizTitle(rematch.game).big}</b></span>
              <em>GO</em>
            </button>
          )}
          {!shared && <PlayOnlineCard opp={opp ? Number(opp.id) : undefined} oppName={opp?.name} />}
          <div className="msw-lbl">{shared ? "Tap two players" : rematch ? "Or pick your opponent" : "Pick your opponent"}</div>
          <div className="msw-grid">
            {oppList.map(p => (
              <button type="button" key={p.id} className={`msw-pl ${String(p.id) === team2Ids[0] ? "on" : shared && String(p.id) === team1Ids[0] ? "p1" : ""}`}
                onClick={() => tapTile(String(p.id))}>
                {shared && (String(p.id) === team1Ids[0] || String(p.id) === team2Ids[0]) && <span className="tb">{String(p.id) === team1Ids[0] ? "P1" : "P2"}</span>}
                <div className="a" style={{ ["--t" as string]: p.elo >= 1250 ? "#e4e9f5" : p.elo >= 1100 ? "#ffd24a" : p.elo >= 950 ? "#c0c8d8" : "#cd7f32" }}>{avatar(p)}</div>
                <b>{p.name}</b><small>{p.points} pts</small>
              </button>
            ))}
          </div>
          <PlayerPickSheet open={wizPickMe} title="Pick Player 1" players={players} value={team1Ids[0] || null} meId={currentPlayer?.playerId ?? null}
            exclude={[team2Ids[0]].filter(Boolean)} accent="#22c55e" clearable={false} onClose={() => setWizPickMe(false)}
            onPick={p => { if (p) updateTeam(1, 0, String(p.id)); }} />
          <button type="button" className="msw-cta" disabled={!me || !opp} onClick={() => setWizStep(selectedGame ? 3 : 2)}>
            {!me ? (shared ? "Tap two players" : "Pick Player 1") : !opp ? (shared ? "Tap Player 2" : "Pick your opponent") : <>Next: the game <ChevronRight className="w-5 h-5" /></>}
          </button>
        </>)}

        {wizStep === 2 && (<>
          <div className="msw-big">What are<br /><span>we playing?</span></div>
          <div className="msw-lead">{Object.keys(wizPlayed).length ? "Your usual games first" : "The league's favourites"}</div>
          <GamePicker games={gameTypes.filter(g => g.category !== "team")} selected={selectedGame}
            onPick={g => { setGame(g); setGameListOpen(false); }} onNext={() => setWizStep(3)} nextLabel="Next"
            accent="pink" defaultTab="match" played={wizPlayed} usualKey={wizUsual} h2h={wizH2h}
            names={me && opp ? [me.name.split(" ")[0], opp.name.split(" ")[0]] : null} favStore="tkdl_game_favourites" />
          <button type="button" className="msw-cta" disabled={!selectedGame} onClick={() => setWizStep(3)}>
            {selectedGame ? <>Next: stake &amp; length <ChevronRight className="w-5 h-5" /></> : "Pick a game"}
          </button>
        </>)}

        {wizStep === 3 && (<>
          <div className="msw-big">Set the<br /><span>stakes</span></div>
          <div className="msw-dial">
            <div className="k">POINTS ON THE LINE</div>
            <div className="row">
              <button type="button" className="btn" onClick={() => setStake(v => String(Math.max(1, (Number(v) || 1) - 1)))} aria-label="Less">−</button>
              <div className="val">{stake || 0}</div>
              <button type="button" className="btn" onClick={() => setStake(v => String(Math.min(maxStake || 999, (Number(v) || 0) + 1)))} aria-label="More">+</button>
            </div>
            <div className="msw-quick">
              {quickStakes.map(v => <button type="button" key={v} className={stakeN === v ? "on" : ""} onClick={() => setStake(String(v))}>{v}</button>)}
              {maxStake > 0 && <button type="button" className={stakeN === maxStake ? "on" : ""} onClick={() => setStake(String(maxStake))}>Max {maxStake}</button>}
            </div>
            <div className={`hint ${stakeErr ? "err" : ""}`}>{stakeErr || `Winner takes ${stakeN} point${stakeN === 1 ? "" : "s"} from the loser`}</div>
          </div>

          {isX01 && lengthPicker}

          {selectedGame?.engine !== "Gauntlet" && (
            <button type="button" className="msw-tog" onClick={() => setBullUp(v => !v)}>
              <span>Bull up<small>Closest to bull throws first</small></span><span className={`msw-sw ${bullUp ? "on" : ""}`} />
            </button>
          )}
          <button type="button" className="msw-other" onClick={() => setWizStep(2)}>{selectedGame?.name} · change game</button>
          <button type="button" className={`msw-cta ${canStart ? "go" : ""}`} disabled={!canStart} onClick={handleStart}>
            {canStart ? <>🎯 Game on</> : stakeErr ? "Check the stake" : "Pick a game"}
          </button>
        </>)}
      </main>
    );
  }

  if (teamWizOn) {
    const official = format === "doubles-event" || format === "shift-wars";
    const isFfa = format === "killer-ffa";
    type TeamCard = { id: number; name: string; points: number; players: { id: number; name: string }[] };
    const cards: TeamCard[] = format === "doubles-event"
      ? activeDoublesTeams.map(t => ({ id: t.id, name: t.teamName, points: t.points, players: t.players }))
      : format === "shift-wars" ? shiftWarsTeams.map(t => ({ id: t.id, name: t.name, points: t.points, players: t.players })) : [];
    const aId = format === "doubles-event" ? doublesTeam1Id : shiftWarsTeam1Id;
    const bId = format === "doubles-event" ? doublesTeam2Id : shiftWarsTeam2Id;
    const setA = format === "doubles-event" ? setDoublesTeam1Id : setShiftWarsTeam1Id;
    const setB = format === "doubles-event" ? setDoublesTeam2Id : setShiftWarsTeam2Id;
    const cardA = cards.find(c => String(c.id) === aId) ?? null;
    const cardB = cards.find(c => String(c.id) === bId) ?? null;
    const tapCard = (id: string) => {
      if (id === aId) setA(""); else if (id === bId) setB("");
      else if (!aId) setA(id); else setB(id);
    };
    const togglePick = (teamId: number, pid: number) => {
      const cur = picksOf(teamId);
      setPicks(teamId)(cur.includes(pid) ? cur.filter(x => x !== pid) : [...cur, pid]);
    };
    const byId = (id: number) => players.find(p => p.id === id);
    const face = (p?: { id: number; name: string } | null, key?: string | number) => {
      const full = p ? byId(p.id) : undefined;
      return <i key={key}>{full?.avatarUpdatedAt ? <img src={`/api/players/${full.id}/avatar-image?v=${encodeURIComponent(full.avatarUpdatedAt)}`} alt="" /> : (p?.name?.[0] ?? "?").toUpperCase()}</i>;
    };
    // 2v2 / 3v3: tap a player to put them on the side being filled; tap again to take them off.
    const sideIds = (side: 1 | 2) => (side === 1 ? team1Ids : team2Ids).slice(0, teamSize);
    const tapPlayer = (pid: string) => {
      for (const side of [1, 2] as const) {
        const idx = sideIds(side).indexOf(pid);
        if (idx >= 0) { updateTeam(side, idx, ""); setTeamSide(side); return; }
      }
      const order: (1 | 2)[] = teamSide === 1 ? [1, 2] : [2, 1];
      for (const side of order) {
        const idx = sideIds(side).indexOf("");
        if (idx >= 0) {
          updateTeam(side, idx, pid);
          const fullNow = sideIds(side).filter(Boolean).length + 1 >= teamSize;
          if (fullNow && sideIds(side === 1 ? 2 : 1).includes("")) setTeamSide(side === 1 ? 2 : 1);
          return;
        }
      }
    };
    // Free-for-all: 3 to 6 players, kept packed at the front of the list.
    const ffaPicked = ffaIds.filter(Boolean);
    const tapFfa = (pid: string) => {
      const next = ffaPicked.includes(pid) ? ffaPicked.filter(x => x !== pid) : ffaPicked.length < 6 ? [...ffaPicked, pid] : ffaPicked;
      setFfaIds([...next, "", "", "", "", "", ""].slice(0, 6));
      setFfaCount(Math.max(3, next.length));
    };
    const step1Ready = official
      ? !!cardA && !!cardB && picksOf(cardA.id).length > 0 && picksOf(cardB.id).length > 0
      : isFfa ? ffaPicked.length >= 3 && ffaPicked.length === ffaCount
      : team1Players.every(Boolean) && team2Players.every(Boolean);
    const step1Label = official
      ? (!cardA ? "Pick Team A" : !cardB ? "Pick Team B" : "Tick who's throwing")
      : isFfa ? `Pick ${3 - ffaPicked.length} more`
      : (() => { const m1 = team1Players.filter(p => !p).length, m2 = team2Players.filter(p => !p).length;
          return m1 ? `Pick ${m1} more for Team A` : `Pick ${m2} more for Team B`; })();
    const sideName = (ps: (Player | null)[]) => ps.filter((p): p is Player => !!p).map(p => p.name).join(" & ") || "…";
    const title = official ? `${cardA?.name ?? "?"} v ${cardB?.name ?? "?"}` : isFfa ? `${ffaPicked.length} players` : "Team A v Team B";
    // Games: team games for the size picked (Killer and group games for Free-for-all).
    const teamGames = tabGames.filter(g => isFfa || (g.engine !== "MultiKiller"
      && !(teamSize === 2 && /\(3v3\)|triples/i.test(g.name)) && !(teamSize === 3 && /\(2v2\)|doubles/i.test(g.name))));
    const gameTitle = (g: GameTypeOption) => g.name.replace(/\s*\((2v2|3v3)\)/, "").replace(/\s*Doubles\s*[–-]\s*Straight Out/i, " Straight Out");
    const close = () => { if (wizStep > 1) setWizStep(s => (s - 1) as 1 | 2 | 3); else window.history.length > 1 ? window.history.back() : window.location.assign("/"); };
    const quick = [1, 5, 10].filter(v => !maxStake || v <= maxStake);
    const colors = [["rgba(255,0,92,.35)", "rgba(255,0,92,.7)"], ["rgba(34,197,94,.3)", "rgba(34,197,94,.7)"], ["rgba(0,102,255,.35)", "rgba(0,102,255,.7)"],
      ["rgba(255,210,74,.28)", "rgba(255,210,74,.7)"], ["rgba(168,85,247,.32)", "rgba(168,85,247,.7)"], ["rgba(34,211,238,.28)", "rgba(34,211,238,.7)"]];
    return (
      <main className="msw">
        <div className="msw-bg" />
        <div className="msw-hdr">
          <button type="button" className="msw-x" onClick={close} aria-label={wizStep > 1 ? "Back" : "Close"}>{wizStep > 1 ? <ChevronRight className="w-4 h-4" style={{ transform: "rotate(180deg)" }} /> : "✕"}</button>
          <div className="t">{wizStep === 1 ? `Match scorer · ${official ? (format === "doubles-event" ? "Doubles" : "Shift Wars") : isFfa ? "Free-for-all" : "Teams"}` : title}</div>
          <div className="msw-steps">{[1, 2, 3].map(n => <i key={n} className={n === wizStep ? "on" : n < wizStep ? "done" : ""} />)}</div>
        </div>

        {wizStep === 1 && (<>
          {fmtRow}
          {!official && (
            <div className="mtw-size">
              {([["2v2", "2v2", "pairs"], ["3v3", "3v3", "triples"], ["killer-ffa", "Free-for-all", "3–6 players"]] as [Format, string, string][]).map(([f, l, sub]) => (
                <button type="button" key={f} className={format === f ? "on" : ""} onClick={() => pickFormat(f)}>{l}<small>{sub}</small></button>
              ))}
            </div>
          )}
          <div className="msw-big">{official ? <>Which<br /><span>teams?</span></> : isFfa ? <>Who's<br /><span>playing?</span></> : <>Pick the<br /><span>teams</span></>}</div>
          {official && <div className="msw-lead">Tap two teams, then tick who's throwing for each.</div>}

          {official ? (<>
            <div className="mtw-plate">
              {([[cardA, "a", "TEAM A"], [cardB, "b", "TEAM B"]] as [TeamCard | null, string, string][]).map(([c, cls, k], i) => (
                <Fragment key={cls}>
                  {i === 1 && <div className="mtw-vs">VS</div>}
                  <div className={`mtw-side ${cls}`}>
                    <span className="k">{k}</span>
                    <b>{c ? c.name.replace(/^Team\s+/i, "") : "Tap below"}</b>
                    <small>{c ? `${c.points} pts` : ""}</small>
                    <div className="mtw-faces">{c ? c.players.map(p => face(p, p.id)) : <i className="e">?</i>}</div>
                    {c && <div className="mtw-who">{c.players.map(p => (
                      <button type="button" key={p.id} className={picksOf(c.id).includes(p.id) ? "on" : ""} onClick={() => togglePick(c.id, p.id)}>{p.name}</button>
                    ))}</div>}
                  </div>
                </Fragment>
              ))}
            </div>
            {cardA && cardB && <div className="mtw-note">Tick everyone who throws in this match.</div>}
            <div className="msw-lbl">{format === "doubles-event" ? "Pairings" : "Departments"}</div>
            {cards.length === 0 && <div className="mtw-note">{(format === "doubles-event" ? doublesTeamsLoaded : shiftWarsTeamsLoaded) ? "No teams set up yet." : "Loading teams…"}</div>}
            {cards.map((c, i) => {
              const isA = String(c.id) === aId, isB = String(c.id) === bId;
              return (
                <button type="button" key={c.id} className={`mtw-tcard ${isA ? "a" : isB ? "b" : ""}`} style={{ ["--c" as string]: isA ? "#22c55e" : isB ? "#ff5c8a" : "#9cc6ff" }} onClick={() => tapCard(String(c.id))}>
                  {(isA || isB) && <span className="tag">{isA ? "TEAM A" : "TEAM B"}</span>}
                  <span className="pos">{i + 1}</span>
                  <span className="m"><b>{c.name}</b><small>{c.players.map(p => p.name).join(" · ")}</small></span>
                  <span className="p">{c.points}<small>PTS</small></span>
                </button>
              );
            })}
            <button type="button" className="msw-other" onClick={() => setTeamClassic(true)}>More options: uneven sides, combined teams, 3+ teams</button>
          </>) : isFfa ? (<>
            <div className="mtw-ffa">
              {[...ffaPicked, ...Array(Math.max(0, 3 - ffaPicked.length)).fill("")].map((id, i) => {
                const p = id ? byId(Number(id)) : undefined;
                return <div key={i}>{p ? face(p) : <i className="e">?</i>}<span>{p?.name ?? ""}</span></div>;
              })}
            </div>
            <div className="msw-lbl">Players<em>{ffaPicked.length}/6</em></div>
            <div className="msw-grid">
              {players.map(p => {
                const on = ffaPicked.includes(String(p.id));
                return (
                  <button type="button" key={p.id} className={`msw-pl ${on ? "tf" : ""}`} onClick={() => tapFfa(String(p.id))}>
                    {on && <span className="tb">IN</span>}
                    <div className="a">{face(p)}</div><b>{p.name}</b><small>{p.points} pts</small>
                  </button>
                );
              })}
            </div>
          </>) : (<>
            <div className="mtw-plate">
              {([[1, "a", "TEAM A", team1Players], [2, "b", "TEAM B", team2Players]] as [1 | 2, string, string, (Player | null)[]][]).map(([side, cls, k, ps], i) => (
                <Fragment key={cls}>
                  {i === 1 && <div className="mtw-vs">VS</div>}
                  <button type="button" className={`mtw-side pick ${cls} ${teamSide === side ? "active" : ""}`} onClick={() => setTeamSide(side)}>
                    <span className="k">{k}</span>
                    <div className="mtw-faces">{ps.map((p, j) => p ? face(p, j) : <i key={j} className="e">?</i>)}</div>
                    <b style={{ fontSize: 15 }}>{sideName(ps)}</b>
                    <small>{ps.every(Boolean) ? "full" : teamSide === side ? "adding here" : `${ps.filter(p => !p).length} more`}</small>
                  </button>
                </Fragment>
              ))}
            </div>
            <div className="mtw-note">Tap a team to fill it, then tap players. Tap a player again to take them off.</div>
            <div className="msw-grid" style={{ marginTop: 12 }}>
              {players.map(p => {
                const inA = sideIds(1).includes(String(p.id)), inB = sideIds(2).includes(String(p.id));
                return (
                  <button type="button" key={p.id} className={`msw-pl ${inA ? "ta" : inB ? "tbb" : ""}`} onClick={() => tapPlayer(String(p.id))}>
                    {(inA || inB) && <span className="tb">{inA ? "A" : "B"}</span>}
                    <div className="a">{face(p)}</div><b>{p.name}</b><small>{p.points} pts</small>
                  </button>
                );
              })}
            </div>
            <button type="button" className="msw-other" onClick={() => setTeamClassic(true)}>More options: uneven sides (2v1, 3v2)</button>
          </>)}
          <button type="button" className="msw-cta" disabled={!step1Ready} onClick={() => setWizStep(2)}>
            {step1Ready ? <>Next: the game <ChevronRight className="w-5 h-5" /></> : step1Label}
          </button>
        </>)}

        {wizStep === 2 && !isFfa && (<>
          <div className="msw-big">What are<br /><span>we playing?</span></div>
          <div className="msw-lead">Any game singles can play. X01 and Cricket go round each team's throwers in turn.</div>
          <GamePicker games={gameTypes.filter(g => g.category !== "team" && g.engine !== "MultiKiller")} selected={teamBaseGame}
            onPick={g => { setTeamBaseGame(g); setGame(teamVersion(g, teamSize)); setGameListOpen(false); }}
            onNext={g => { setTeamBaseGame(g); setGame(teamVersion(g, teamSize)); setWizStep(3); }} nextLabel="Next"
            accent="pink" defaultTab="match" names={null} favStore="tkdl_team_game_favourites" />
          <button type="button" className="msw-cta" disabled={!selectedGame} onClick={() => setWizStep(3)}>
            {selectedGame ? <>Next: the stakes <ChevronRight className="w-5 h-5" /></> : "Pick a game"}
          </button>
        </>)}

        {wizStep === 2 && isFfa && (<>
          <div className="msw-big">What are<br /><span>we playing?</span></div>
          <div className="msw-lead">{`Games for ${ffaPicked.length} players`}</div>
          <div className="msw-games mtw-games">
            {teamGames.map((g, i) => {
              const t = gameTitle(g); const [c1, c2] = colors[i % colors.length];
              return (
                <button type="button" key={g.key} className={`msw-g ${selectedGame?.key === g.key ? "on" : ""}`} style={{ ["--c1" as string]: c1, ["--c2" as string]: c2 }}
                  onClick={() => { setGame(g); setGameListOpen(false); }}>
                  <div className={`n ${t.length > 9 ? "xs" : t.length > 6 ? "sm" : ""}`}>{t}</div>
                  <div className="s">{(g.description ?? "").split(/[.;]/)[0]}</div>
                </button>
              );
            })}
          </div>
          {teamGames.length === 0 && <div className="mtw-note">No games for this line-up yet.</div>}
          <button type="button" className="msw-cta" disabled={!selectedGame} onClick={() => setWizStep(3)}>
            {selectedGame ? <>Next: the stakes <ChevronRight className="w-5 h-5" /></> : "Pick a game"}
          </button>
        </>)}

        {wizStep === 3 && (<>
          <div className="msw-big">Set the<br /><span>stakes</span></div>
          <div className="msw-dial">
            <div className="k">POINTS PER PLAYER</div>
            <div className="row">
              <button type="button" className="btn" onClick={() => setStake(v => String(Math.max(1, (Number(v) || 1) - 1)))} aria-label="Less">−</button>
              <div className="val">{stake || 0}</div>
              <button type="button" className="btn" onClick={() => setStake(v => String(Math.min(maxStake || 999, (Number(v) || 0) + 1)))} aria-label="More">+</button>
            </div>
            <div className="msw-quick">
              {quick.map(v => <button type="button" key={v} className={stakeN === v ? "on" : ""} onClick={() => setStake(String(v))}>{v}</button>)}
              {maxStake > 0 && <button type="button" className={stakeN === maxStake ? "on" : ""} onClick={() => setStake(String(maxStake))}>Max {maxStake}</button>}
            </div>
            <div className={`hint ${stakeErr ? "err" : ""}`}>{stakeErr || (totalWager ? `${effectivePot} pts change hands between the teams` : isFfa ? `Winner takes ${stakeN} from each player` : `${stakeN} pts per player, each way`)}</div>
          </div>
          {(selectedGame?.engine === "TeamX01" || selectedGame?.engine === "X01") && lengthPicker}
          {!isFfa && (
            <button type="button" className="msw-tog" onClick={() => setBullUp(v => !v)}>
              <span>Bull up<small>Closest to bull throws first</small></span><span className={`msw-sw ${bullUp ? "on" : ""}`} />
            </button>
          )}
          <button type="button" className="msw-other" onClick={() => setWizStep(2)}>{selectedGame?.name} · change game</button>
          <button type="button" className={`msw-cta ${canStart ? "go" : ""}`} disabled={!canStart} onClick={handleStart}>
            {canStart ? <>🎯 Game on</> : stakeErr ? "Check the stake" : "Not ready yet"}
          </button>
        </>)}
      </main>
    );
  }

  return (
    <main className="match-scorer-setup-live">
      {/* Header */}
      <header className="ms-live-header">
        <div className="ms-live-brand">
          <div className="ms-live-mark">
            <Swords className="w-5 h-5" />
          </div>
          <div>
            <p className="ms-live-eyebrow">TKDL <span>·</span> MATCHDAY CONTROL</p>
            <h1>Match <span>Scorer</span></h1>
          </div>
        </div>
        <span className="ms-live-status"><i /> OFFICIAL MATCH</span>
      </header>

      {/* Rematch: your last singles opponent and game, one tap to load them (replaces the big "Set the stage" banner). */}
      {format === "1v1" && !unevenActive && !matchdayDraft && rematch && (
        <button type="button" onClick={loadRematch} className="w-full flex items-center gap-3 rounded-2xl px-4 py-3 text-left active:scale-[.99] transition-all"
          style={{ background: "linear-gradient(120deg, rgba(255,0,92,.22), rgba(20,16,32,.95) 60%) padding-box, linear-gradient(120deg, #ff2d55, rgba(255,255,255,.08) 60%, rgba(255,210,74,.5)) border-box", border: "1px solid transparent", boxShadow: "0 0 22px rgba(255,0,92,.2)" }}>
          <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "radial-gradient(circle at 35% 30%, #ff5c8a, #5a0a24)", color: "#fff" }}><Swords className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold uppercase" style={{ fontFamily: "Oswald, sans-serif", letterSpacing: ".16em", color: "#ff7aa6" }}>Rematch</span>
            <span className="block uppercase truncate" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 17, color: "#fff" }}>vs {rematch.opponent.name} · {rematch.game.name}</span>
          </span>
          <ChevronRight className="w-5 h-5 shrink-0" style={{ color: "#ffd24a" }} />
        </button>
      )}

      {matchdayDraft && <div className="ms-live-matchday-banner"><span className="ms-live-banner-icon"><Radio /></span><div><strong>Loaded from Matchday Control</strong><span>{matchdayDraft.sideAName} vs {matchdayDraft.sideBName} · choose the game and wager to begin.</span></div><span className="ms-live-banner-state">SYNCED</span></div>}

      {/* Format selector */}
      <section className="ms-live-panel ms-live-format-panel">
        <div className="ms-live-section-title"><span>01</span><h2>Match format</h2><small>CHOOSE A FORMAT</small></div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 ms-live-format-grid">
          {formatOptions.map(f => (
            <button key={f.key} onClick={() => setFormat(f.key)}
              className={`ms-live-format-option transition-all ${format === f.key ? "is-active" : ""}`}>
              <div className="ms-live-format-icon">{f.icon}</div>
              <div className="ms-live-format-label">
                {f.label}
              </div>
              <div className="ms-live-format-desc">{f.desc}</div>
              <span className="ms-live-format-check" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      {/* Player selection */}
      <section className="ms-live-panel ms-live-players-panel">
        <div className="ms-live-section-title"><span>02</span><h2>
          {format === "killer-ffa" ? "Players" : "Teams"}
        </h2><small>PLAYERS & TEAMS</small></div>

        {/* Uneven Teams toggle — available under Singles/2v2/3v3/Doubles
           Event/Shift Wars once one of those is picked, rather than being
           its own Format tile. Beta-gated by the same admin flag (Feature
           Flags → Beta Features) that used to gate the standalone tile, so
           it stays invisible to everyone until it's explicitly turned on
           for testing. "Handicap" is deliberately avoided in the copy —
           custom-handicap-picker.tsx's 1v1 Custom/Handicap tile already
           owns that word for a different mechanic (different starting
           scores per player, not different side sizes) — see
           uneven-teams-picker.tsx's own header. Doubles Event and Shift
           Wars additionally need both official pairings/departments picked
           first (below) before they can offer a real per-player roster to
           build from — and even then, that roster is scoped to each side's
           own official members only (see unevenPool1/2 above), so this can
           never cross two different pairings/departments into one side.
           Crossing pairings (e.g. Kyle & Cammy vs Graeme, not on the same
           official team) is 2v2 Team Game's job instead, further down this
           same list. */}
        {unevenEligible && unevenTeamsEnabled
          && (format !== "shift-wars" || (!!shiftWarsTeam1 && !!shiftWarsTeam2 && swRoster1.length > 0 && swRoster2.length > 0))
          && (format !== "doubles-event" || (!!doublesTeam1 && !!doublesTeam2 && dRoster1.length > 0 && dRoster2.length > 0)) && (
          <button
            type="button"
            onClick={() => {
              const next = !unevenToggle;
              setUnevenToggle(next);
              // The visible default 501 must also be the selected game.
              // Clear it on exit so an uneven engine cannot carry into normal play.
              setGame(next ? buildUnevenX01GameType(501, true) : null);
              if (next) {
                // Doubles Event starts from each pairing's own full roster —
                // "short-handed" reads as starting whole and losing someone,
                // not building up from one. Singles/2v2/3v3/Shift Wars keep
                // their existing starting point (the format's normal size,
                // or 1-a-side for Shift Wars) unchanged.
                if (format === "doubles-event") { setUnevenCount1(unevenCap1); setUnevenCount2(unevenCap2); }
                else { setUnevenCount1(teamSize); setUnevenCount2(teamSize); }
              }
            }}
            className="w-full mb-3 px-4 py-3 rounded-xl flex items-center gap-3 transition-all text-left"
            style={{
              background: unevenToggle ? "rgba(249,115,22,0.08)" : "rgba(255,255,255,0.03)",
              border: `1px solid ${unevenToggle ? "rgba(249,115,22,0.35)" : "rgba(255,255,255,0.07)"}`,
              cursor: "pointer",
            }}>
            <span style={{ fontSize: 18 }}>⚖️</span>
            <div className="flex-1">
              <div className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: unevenToggle ? "#f97316" : "rgba(255,255,255,0.45)" }}>
                Uneven Teams (Beta)
              </div>
              <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif", fontSize: "0.65rem" }}>
                {format === "doubles-event"
                  ? "Play short-handed — field fewer than your full pairing against a fully-fielded opponent. Same starting score, bigger side gets more throws per round; still counts for the season standings."
                  : format === "shift-wars"
                  ? "Field fewer players than the other department. Same starting score, bigger side gets more throws per round; still counts for the department standings."
                  : "Let one side have more players than the other — e.g. 1v2. Same starting score, bigger side just gets more throws per round."}
              </div>
            </div>
            <div className="w-10 h-5 rounded-full relative transition-all flex-shrink-0"
              style={{ background: unevenToggle ? "rgba(249,115,22,0.5)" : "rgba(255,255,255,0.1)" }}>
              <div className="absolute top-0.5 w-4 h-4 rounded-full transition-all"
                style={{ background: unevenToggle ? "#f97316" : "rgba(255,255,255,0.3)", left: unevenToggle ? "calc(100% - 18px)" : "2px" }} />
            </div>
          </button>
        )}

        {/* 1v1 */}
        {format === "1v1" && !unevenActive && (
          <OneVsOnePicker players={players} p1={team1Ids[0]} p2={team2Ids[0]} meId={currentPlayer?.playerId ?? null}
            onP1={v => updateTeam(1, 0, v)} onP2={v => updateTeam(2, 0, v)} />
        )}

        {/* 2v2 or 3v3 */}
        {(format === "2v2" || format === "3v3") && !unevenActive && (
          <div className="grid grid-cols-2 gap-4">
            {/* Team 1 */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase text-center py-1 rounded" style={{ background: "rgba(34,197,94,0.08)", color: "#22c55e", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>Team 1</div>
              {Array.from({ length: teamSize }).map((_, i) => (
                <PlayerSlot key={i} label={`Player ${i + 1}`} color="#22c55e"
                  value={team1Ids[i]} onChange={v => updateTeam(1, i, v)}
                  exclude={allSelected.filter(id => id !== team1Ids[i])} players={players} />
              ))}
            </div>
            {/* Team 2 */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase text-center py-1 rounded" style={{ background: "rgba(238,10,120,0.08)", color: "#ee0a78", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>Team 2</div>
              {Array.from({ length: teamSize }).map((_, i) => (
                <PlayerSlot key={i} label={`Player ${i + 1}`} color="#ee0a78"
                  value={team2Ids[i]} onChange={v => updateTeam(2, i, v)}
                  exclude={allSelected.filter(id => id !== team2Ids[i])} players={players} />
              ))}
            </div>
          </div>
        )}

        {/* Doubles Event — pick from the season's fixed random-draw teams */}
        {format === "doubles-event" && (
          !doublesTeamsLoaded ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>Loading teams…</div>
          ) : activeDoublesTeams.length === 0 ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
              Doubles draw pending — this match format will unlock automatically when the new season teams are ready.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <DoublesTeamSlot label="Team 1" color="#22c55e" value={doublesTeam1Id} onChange={setDoublesTeam1Id}
                exclude={[doublesTeam2Id].filter(Boolean)} teams={activeDoublesTeams} />
              <DoublesTeamSlot label="Team 2" color="#ee0a78" value={doublesTeam2Id} onChange={setDoublesTeam2Id}
                exclude={[doublesTeam1Id].filter(Boolean)} teams={activeDoublesTeams} />
              {!unevenActive && doublesTeam1 && (
                <WhoPlayed label="Who played" color="#22c55e" roster={doublesTeam1.players}
                  value={picksOf(doublesTeam1.id)} onChange={setPicks(doublesTeam1.id)} />
              )}
              {!unevenActive && doublesTeam2 && (
                <WhoPlayed label="Who played" color="#ee0a78" roster={doublesTeam2.players}
                  value={picksOf(doublesTeam2.id)} onChange={setPicks(doublesTeam2.id)} />
              )}
            </div>
          )
        )}

        {/* Shift Wars — pick 2 of the 3 fixed department teams. The Uneven
           Teams roster builder (below) needs to know which two before it
           can offer any players to pick from, so this always renders first. */}
        {format === "shift-wars" && (
          !shiftWarsTeamsLoaded ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>Loading teams…</div>
          ) : shiftWarsTeams.length === 0 ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
              No Shift Wars teams yet — ask an admin to set them up first.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <ShiftWarsTeamSlot label="Team 1" color="#22c55e" value={shiftWarsTeam1Id} onChange={setShiftWarsTeam1Id}
                  exclude={[shiftWarsTeam2Id].filter(Boolean)} teams={shiftWarsTeams} />
                <ShiftWarsTeamSlot label="Team 2" color="#ee0a78" value={shiftWarsTeam2Id} onChange={setShiftWarsTeam2Id}
                  exclude={[shiftWarsTeam1Id].filter(Boolean)} teams={shiftWarsTeams} />
              </div>
              {!unevenActive && shiftWarsTeam1 && shiftWarsTeam2 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <WhoPlayed label={shiftWarsTeam1.name} color="#22c55e" roster={swRoster1}
                    value={picksOf(shiftWarsTeam1.id)} onChange={setPicks(shiftWarsTeam1.id)} />
                  <WhoPlayed label={shiftWarsTeam2.name} color="#ee0a78" roster={swRoster2}
                    value={picksOf(shiftWarsTeam2.id)} onChange={setPicks(shiftWarsTeam2.id)} />
                </div>
              )}
              {unevenTeamsEnabled && shiftWarsTeam1 && shiftWarsTeam2 && (swRoster1.length === 0 || swRoster2.length === 0) && (
                <p className="text-xs" style={{ color: "rgba(255,210,74,0.6)", fontFamily: "Oswald, sans-serif" }}>
                  {swRoster1.length === 0 ? shiftWarsTeam1.name : shiftWarsTeam2.name} has no players assigned yet — an admin needs to add some (Admin → Shift Wars) before Uneven Teams can build a roster for this pairing.
                </p>
              )}
            </div>
          )
        )}

        {/* Uneven Teams active — independently sized rosters per side, 1-6
           each for Singles/2v2/3v3, capped at each department's own roster
           size for Shift Wars or each pairing's own roster size for Doubles
           Event (see unevenPool1/2 + unevenCap1/2 above). */}
        {unevenActive && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-4">
              {/* Side A */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-center py-1 rounded" style={{ background: "rgba(34,197,94,0.08)", color: "#22c55e", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
                  {format === "shift-wars" && shiftWarsTeam1 ? shiftWarsTeam1.name : format === "doubles-event" && doublesTeam1 ? doublesTeam1.teamName : "Side A"}
                </div>
                {Array.from({ length: unevenCount1 }).map((_, i) => (
                  <PlayerSlot key={i} label={`Player ${i + 1}`} color="#22c55e"
                    value={team1Ids[i]} onChange={v => updateTeam(1, i, v)}
                    exclude={allSelected.filter(id => id !== team1Ids[i])} players={unevenPool1} />
                ))}
                <div className="flex gap-2">
                  <button type="button" disabled={unevenCount1 >= unevenCap1}
                    onClick={() => setUnevenCount1(n => Math.min(unevenCap1, n + 1))}
                    className="flex-1 py-2 rounded-lg text-xs font-bold uppercase"
                    style={{ fontFamily: "Oswald, sans-serif", background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.25)", color: unevenCount1 >= unevenCap1 ? "rgba(34,197,94,0.3)" : "#22c55e", cursor: unevenCount1 >= unevenCap1 ? "not-allowed" : "pointer" }}>
                    + Add player
                  </button>
                  {unevenCount1 > 1 && (
                    <button type="button"
                      onClick={() => { updateTeam(1, unevenCount1 - 1, ""); setUnevenCount1(n => n - 1); }}
                      className="px-3 py-2 rounded-lg text-xs font-bold uppercase"
                      style={{ fontFamily: "Oswald, sans-serif", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.4)", cursor: "pointer" }}>
                      −
                    </button>
                  )}
                </div>
              </div>
              {/* Side B */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-center py-1 rounded" style={{ background: "rgba(238,10,120,0.08)", color: "#ee0a78", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
                  {combinedMode && extraTeamIds.some(Boolean)
                    ? [firstSideBId, ...extraTeamIds].filter(Boolean).map(id => combinableAll.find(t => String(t.id) === id)?.name).filter(Boolean).join(" & ")
                    : format === "shift-wars" && shiftWarsTeam2 ? shiftWarsTeam2.name : format === "doubles-event" && doublesTeam2 ? doublesTeam2.teamName : "Side B"}
                </div>
                {Array.from({ length: unevenCount2 }).map((_, i) => (
                  <PlayerSlot key={i} label={`Player ${i + 1}`} color="#ee0a78"
                    value={team2Ids[i]} onChange={v => updateTeam(2, i, v)}
                    exclude={allSelected.filter(id => id !== team2Ids[i])} players={unevenPool2} />
                ))}
                <div className="flex gap-2">
                  <button type="button" disabled={unevenCount2 >= unevenCap2}
                    onClick={() => setUnevenCount2(n => Math.min(unevenCap2, n + 1))}
                    className="flex-1 py-2 rounded-lg text-xs font-bold uppercase"
                    style={{ fontFamily: "Oswald, sans-serif", background: "rgba(238,10,120,0.08)", border: "1px solid rgba(238,10,120,0.25)", color: unevenCount2 >= unevenCap2 ? "rgba(238,10,120,0.3)" : "#ee0a78", cursor: unevenCount2 >= unevenCap2 ? "not-allowed" : "pointer" }}>
                    + Add player
                  </button>
                  {unevenCount2 > 1 && (
                    <button type="button"
                      onClick={() => { updateTeam(2, unevenCount2 - 1, ""); setUnevenCount2(n => n - 1); }}
                      className="px-3 py-2 rounded-lg text-xs font-bold uppercase"
                      style={{ fontFamily: "Oswald, sans-serif", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.4)", cursor: "pointer" }}>
                      −
                    </button>
                  )}
                </div>
              </div>
            </div>
            <p className="text-xs" style={{ color: "rgba(255,255,255,0.65)", fontFamily: "Oswald, sans-serif" }}>
              Throw order: {[...team1Players.filter((p): p is Player => !!p), ...sideBThrowers].map(p => p.name).join(" → ")} → repeat. Three darts each; one shared score per side. Bull-up decides which side starts.
            </p>
            <p className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>
              {format === "shift-wars"
                ? "Sides don't need to match — pick real players from each department's own roster. The department result and wager are unaffected by headcount; only who's actually throwing does."
                : "Sides don't need to match — each side shares one running score, and the bigger side simply gets more throws per round from having more people to get through."}
            </p>

            {/* Combined side — Side A (solo) plays one live match against a
               temporary group of 2+ OTHER official teams stacked onto Side B.
               The result still counts for real season standings: Side A
               takes the full swing, and each team on the combined side takes
               its own proportional share (split by how many of its own
               players it fielded) rather than each eating the full amount —
               see doubles.ts/shift-wars.ts's /combined-matches routes. */}
            {(format === "doubles-event" || format === "shift-wars") && !!soloTeamId && !!firstSideBId && (
              <div className="pt-1 space-y-2" style={{ borderTop: "1px dashed rgba(255,255,255,0.08)" }}>
                <button type="button"
                  onClick={() => {
                    const next = !combinedMode;
                    setCombinedMode(next);
                    setExtraTeamIds(next ? [""] : []); setExtraTeamPlayerIds({});
                  }}
                  className="w-full flex items-center justify-between py-2 px-3 rounded-lg"
                  style={{
                    fontFamily: "Oswald, sans-serif",
                    background: combinedMode ? "rgba(167,139,250,0.08)" : "rgba(255,255,255,0.03)",
                    border: `1px solid ${combinedMode ? "rgba(167,139,250,0.3)" : "rgba(255,255,255,0.07)"}`,
                    cursor: "pointer",
                  }}>
                  <span className="text-xs font-black uppercase tracking-widest" style={{ color: combinedMode ? "#a78bfa" : "rgba(255,255,255,0.45)" }}>
                    Combine another {format === "doubles-event" ? "pairing" : "department"} into Side B
                  </span>
                  <div className="relative w-9 h-5 rounded-full transition-colors"
                    style={{ background: combinedMode ? "rgba(167,139,250,0.5)" : "rgba(255,255,255,0.1)" }}>
                    <div className="absolute top-0.5 w-4 h-4 rounded-full transition-all"
                      style={{ background: combinedMode ? "#a78bfa" : "rgba(255,255,255,0.3)", left: combinedMode ? "calc(100% - 18px)" : "2px" }} />
                  </div>
                </button>
                {combinedMode && (
                  <div className="space-y-2 pl-1">
                    <p className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>
                      One live match, one result — Side B's extra {format === "doubles-event" ? "pairing(s)" : "department(s)"} each keep their own win/loss, but only take their own share of the points{format === "doubles-event" ? "/Elo" : ""} swing, not the full amount. {format === "doubles-event" ? doublesTeam1?.teamName : shiftWarsTeam1?.name} stays the solo side and takes the full swing either way.
                    </p>
                    {extraTeamIds.map((id, idx) => {
                      const candidates = combinableAll.filter(t => !usedTeamIds.includes(String(t.id)) || String(t.id) === id);
                      const roster = rosterOfTeam(id);
                      const picks = extraTeamPlayerIds[id] ?? [];
                      return (
                        <div key={idx} className="p-2 rounded-lg space-y-2" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
                          <div className="flex items-center gap-2">
                            <div className="flex-1 min-w-0">
                              <PlayerPickButton compact accent="#f97316" players={candidates.map(t => ({ id: t.id, name: t.name, points: t.points }))} value={id || null}
                                clearable={false} placeholder={`Pick a ${format === "doubles-event" ? "pairing" : "department"}`}
                                onChange={t => {
                                  if (!t) return;
                                  const newId = String(t.id);
                                  setExtraTeamIds(prev => prev.map((v, i) => i === idx ? newId : v));
                                  setExtraTeamPlayerIds(prev => {
                                    const { [id]: _drop, ...rest } = prev;
                                    return { ...rest, [newId]: [] };
                                  });
                                }} />
                            </div>
                            <button type="button"
                              onClick={() => {
                                setExtraTeamIds(prev => prev.filter((_, i) => i !== idx));
                                setExtraTeamPlayerIds(prev => { const { [id]: _drop, ...rest } = prev; return rest; });
                              }}
                              className="px-3 py-2 rounded-lg text-xs font-bold uppercase"
                              style={{ fontFamily: "Oswald, sans-serif", background: "rgba(255,0,92,0.08)", border: "1px solid rgba(255,0,92,0.25)", color: "#ff005c", cursor: "pointer" }}>
                              Remove
                            </button>
                          </div>
                          {id && (
                            <div className="grid grid-cols-2 gap-2">
                              {roster.map(p => {
                                const selected = picks.includes(String(p.id));
                                return (
                                  <button key={p.id} type="button"
                                    onClick={() => {
                                      setExtraTeamPlayerIds(prev => {
                                        const current = prev[id] ?? [];
                                        const nextPicks = selected ? current.filter(pid => pid !== String(p.id)) : current.length < 6 ? [...current, String(p.id)] : current;
                                        return { ...prev, [id]: nextPicks };
                                      });
                                    }}
                                    className="py-1.5 px-2 rounded-lg text-xs text-left"
                                    style={{
                                      fontFamily: "Oswald, sans-serif",
                                      background: selected ? "rgba(167,139,250,0.15)" : "rgba(255,255,255,0.03)",
                                      border: `1px solid ${selected ? "rgba(167,139,250,0.4)" : "rgba(255,255,255,0.08)"}`,
                                      color: selected ? "#a78bfa" : "rgba(255,255,255,0.5)",
                                      cursor: "pointer",
                                    }}>
                                    {p.name}
                                  </button>
                                );
                              })}
                              {roster.length === 0 && (
                                <p className="text-xs col-span-2" style={{ color: "rgba(255,210,74,0.6)", fontFamily: "Oswald, sans-serif" }}>No players assigned to this team yet.</p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <button type="button" disabled={!canAddExtraTeam}
                      onClick={() => setExtraTeamIds(prev => [...prev, ""])}
                      className="w-full py-2 rounded-lg text-xs font-bold uppercase"
                      style={{
                        fontFamily: "Oswald, sans-serif",
                        background: "rgba(167,139,250,0.08)", border: "1px solid rgba(167,139,250,0.25)",
                        color: canAddExtraTeam ? "#a78bfa" : "rgba(167,139,250,0.3)",
                        cursor: canAddExtraTeam ? "pointer" : "not-allowed",
                      }}>
                      + Add another {format === "doubles-event" ? "pairing" : "department"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Killer FFA */}
        {format === "killer-ffa" && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="text-sm" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>Number of players:</span>
              <div className="flex gap-1">
                {[3, 4, 5, 6].map(n => (
                  <button key={n} onClick={() => { setFfaCount(n); setGame(null); }}
                    className="w-9 h-9 rounded-lg font-bold text-sm"
                    style={{
                      fontFamily: "Oswald, sans-serif",
                      background: ffaCount === n ? "rgba(255,210,74,0.15)" : "rgba(255,255,255,0.04)",
                      border: `1px solid ${ffaCount === n ? "rgba(255,210,74,0.4)" : "rgba(255,255,255,0.08)"}`,
                      color: ffaCount === n ? "#ffd24a" : "rgba(255,255,255,0.4)",
                      cursor: "pointer",
                    }}>{n}</button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Array.from({ length: ffaCount }).map((_, i) => (
                <PlayerSlot key={i} label={`Player ${i + 1}`} color={["#22c55e","#ee0a78","#ffd24a","#38bdf8","#f97316","#a78bfa"][i]}
                  value={ffaIds[i]} onChange={v => updateFfaId(i, v)}
                  exclude={allFfa.filter(id => id !== ffaIds[i])} players={players} />
              ))}
            </div>
          </div>
        )}

        {/* Doubles Multi-Team — 3-6 official pairings, one live elimination
           match (MultiKillerScorer), last pairing standing wins. Mirrors
           Killer FFA's player-count UI above, just picking official teams
           instead of individuals. */}
        {format === "doubles-multi" && (
          !doublesTeamsLoaded ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>Loading teams…</div>
          ) : activeDoublesTeams.length < 3 ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
              Need at least 3 active pairings for a multi-team match.
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>
                3–6 official pairings play one live Killer-style match together. Last pairing standing wins the full pot; every other pairing pays the flat stake. Counts for real season Doubles.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {multiTeamIds.map((id, i) => (
                  <DoublesTeamSlot key={i} label={`Pairing ${i + 1}`} color={["#22c55e","#ee0a78","#ffd24a","#38bdf8","#f97316","#a78bfa"][i]}
                    value={id} onChange={v => setMultiTeamIds(prev => { const n = [...prev]; n[i] = v; return n; })}
                    exclude={multiTeamIds.filter(x => x !== id && x !== "")} teams={activeDoublesTeams} />
                ))}
              </div>
              {multiTeamIds.filter(Boolean).length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {multiTeamIds.map((id, i) => {
                    const t = activeDoublesTeams.find(t => String(t.id) === id);
                    return t ? (
                      <WhoPlayed key={id} label={t.teamName} color={["#22c55e","#ee0a78","#ffd24a","#38bdf8","#f97316","#a78bfa"][i]}
                        roster={t.players} value={picksOf(t.id)} onChange={setPicks(t.id)} />
                    ) : null;
                  })}
                </div>
              )}
              <div className="flex gap-2">
                {multiTeamIds.length < multiMax && (
                  <button type="button" onClick={() => setMultiTeamIds(prev => [...prev, ""])}
                    className="px-3 py-2 rounded-lg text-xs font-bold uppercase"
                    style={{ fontFamily: "Oswald, sans-serif", background: "rgba(0,102,255,0.08)", border: "1px solid rgba(0,102,255,0.25)", color: "#0066ff", cursor: "pointer" }}>
                    + Add pairing
                  </button>
                )}
                {multiTeamIds.length > 3 && (
                  <button type="button" onClick={() => setMultiTeamIds(prev => prev.slice(0, -1))}
                    className="px-3 py-2 rounded-lg text-xs font-bold uppercase"
                    style={{ fontFamily: "Oswald, sans-serif", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.4)", cursor: "pointer" }}>
                    − Remove last
                  </button>
                )}
              </div>
            </div>
          )
        )}

        {/* Shift Wars 3-Way — always all 3 departments (there are only ever
           3), auto-filled by the useEffect above, so this is a read-only
           roster display rather than an interactive picker. */}
        {format === "shift-wars-multi" && (
          !shiftWarsTeamsLoaded ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>Loading teams…</div>
          ) : shiftWarsTeams.length < 3 ? (
            <div className="text-sm py-6 text-center" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
              Need all 3 Shift Wars departments set up for a 3-way match.
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>
                All 3 departments play one live Killer-style match together. Last department standing wins the full pot; the other two each pay the flat stake. Counts for the department standings.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {shiftWarsTeams.map((t, i) => (
                  <div key={t.id} className="pdc-card p-3 text-center" style={{ borderColor: "rgba(255,255,255,0.12)" }}>
                    <div className="text-xs font-bold uppercase" style={{ fontFamily: "Oswald, sans-serif", color: ["#22c55e","#ee0a78","#38bdf8"][i % 3] }}>{t.name}</div>
                    <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>{t.points}pts</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {shiftWarsTeams.map((t, i) => (
                  <WhoPlayed key={t.id} label={t.name} color={["#22c55e","#ee0a78","#38bdf8"][i % 3]}
                    roster={teamRoster(players, t)} value={picksOf(t.id)} onChange={setPicks(t.id)} />
                ))}
              </div>
            </div>
          )
        )}
      </section>

      {/* Stake */}
      {(format !== "killer-ffa" && !multiActive) || activePlayers.length > 0 ? (
        <section className="ms-live-panel ms-live-stake-panel pdc-card p-4" style={{ borderColor: stakeErr ? "rgba(255,0,92,0.3)" : "rgba(255,255,255,0.07)" }}>
          <div className="ms-live-section-title">
            <span>03</span>
            <h2>Set the stake{totalWager ? " (per player)" : ""}</h2>
            <small>WAGER</small>
            {activePlayers.length > 0 && (
              <span className="ms-live-stake-limit">
                {maxStake > 0
                  ? `Max: ${maxStake}pts per player${hasZeroBalancePlayer ? " (0pt players can't lose further)" : ""}`
                  : "No balance cap — all selected players are at 0pts"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <input
              type="number" min={1} max={totalWager ? undefined : maxStake || 999} value={stake}
              onChange={e => setStake(e.target.value)}
              className="flex-1 rounded-lg px-4 py-3 text-2xl font-black text-center"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#fff", fontFamily: "Oswald, sans-serif" }} />
            <span className="text-xl font-bold" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>pts</span>
          </div>
          {totalWager && Number.isSafeInteger(stakeN) && stakeN > 0 && (
            <div className="mt-3 space-y-2 text-xs" style={{ color: "rgba(255,255,255,0.7)" }}>
              <p>
                {stakeN}pts per player{effectivePot !== stakeN ? ` — ${effectivePot}pts total pot (sides aren't even, so it scales up to the bigger side)` : " total"} changes hands.{" "}
                {officialFormat ? "Only the selected teams' balances change; singles points are untouched." : "Split between the players on each side."}
              </p>
              {wagerSides.map((side, index) => {
                const shares = wagerShares(effectivePot, side);
                return <p key={index}>Side {index === 0 ? "A" : "B"}: {side.map((a, i) => `${a.name} — ${shares[i]}pts (${a.points} available)`).join(" · ")}. Gain if they win; pay if they lose.</p>;
              })}
              {combinedMode && <p>Combined-team shares follow the number of players each team fields; any odd point goes to the largest remainder, then selection order.</p>}
            </div>
          )}
          {stakeErr && <div className="flex items-center gap-1.5 mt-2 text-xs" style={{ color: "#ff005c" }}><AlertCircle className="w-3.5 h-3.5" />{stakeErr}</div>}
          {!totalWager && !stakeErr && activePlayers.length > 1 && (
            <p className="text-xs mt-2" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>
              {format === "1v1"
                ? `Winner gets +${stakeN}pts from loser`
                : (team1Size !== team2Size)
                ? `Losing side pays ${stakeN * Math.max(team1Size, team2Size)}pts total into a pot, split across the winners — the smaller side risks more per player`
                : `Each loser pays ${stakeN}pts · each winner gains ${stakeN}pts`}
            </p>
          )}
        </section>
      ) : null}

      {/* Game type selection */}
      <section className="ms-live-panel ms-live-games-panel">
        <div className="ms-live-section-title"><span>04</span><h2>Choose the contest</h2><small>GAME TYPE</small>
          {selectedGame && <button type="button" aria-expanded={gameListOpen} aria-controls="ms-live-game-options" onClick={() => setGameListOpen(v => !v)} className="ms-live-game-toggle">{gameListOpen ? "Hide games" : "Change game"} <ChevronRight size={13} style={{ transform: gameListOpen ? "rotate(90deg)" : "none" }} /></button>}
        </div>
        {gameListOpen && !unevenActive && tabs.length > 1 && (
          <div className="flex gap-1 mb-3 p-1 rounded-xl" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}>
            {tabs.map(t => (
              <button key={t.key} onClick={() => { setTab(t.key); setShowAllGames(false); }}
                className="flex-1 py-2 px-1 text-[0.68rem] sm:text-xs uppercase rounded-full whitespace-nowrap transition-all"
                style={{
                  fontFamily: "Oswald, sans-serif", letterSpacing: "0.05em",
                  background: tab === t.key ? "linear-gradient(180deg, #ffe58a, #e0a800)" : "transparent",
                  color: tab === t.key ? "#1a1200" : "rgba(255,255,255,0.6)",
                  border: tab === t.key ? "1px solid #ffd24a" : "1px solid transparent",
                  boxShadow: tab === t.key ? "0 0 12px rgba(255,210,74,.35)" : undefined,
                  cursor: "pointer",
                }}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        {gameListOpen && <div id="ms-live-game-options" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {/* Uneven Teams only ever plays X01 or Cricket (the two engines
             with a team variant), regardless of which base format (Singles/
             2v2/3v3) the toggle was switched on from — so it always shows
             just these two cards instead of that format's normal game list. */}
          {unevenActive && (
            <>
              <UnevenX01Card
                accent="#f97316"
                selected={selectedGame?.key === UNEVEN_X01_KEY}
                onSelect={gt => { setGame(gt); setGameListOpen(false); }}
                onClear={() => setGame(g => (g?.key === UNEVEN_X01_KEY ? null : g))}
              />
              <UnevenCricketCard
                accent="#f97316"
                selected={selectedGame?.key === UNEVEN_CRICKET_KEY}
                onSelect={gt => { setGame(gt); setGameListOpen(false); }}
              />
            </>
          )}
          {!unevenActive && (tabGames.length === 0
            ? (format === "1v1" ? null :
              <div className="col-span-2 text-center py-8 text-sm" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>
                {format === "killer-ffa" ? `No Killer game found for ${ffaCount} players` : multiActive ? `No Killer game found for ${multiParticipants.length} teams` : "No games in this category"}
              </div>)
            : condensed.shown.map(gt => (
                <GameCard key={gt.key} gt={gt} selected={selectedGame?.key === gt.key} isNew={FEATURED_GAMES.has(gt.key)}
                  onSelect={() => { setGame(gt); setGameListOpen(false); }} onRules={() => setRulesGame(gt)} />
              ))
          )}
          {/* Custom / Handicap — head-to-head only, after the normal games; lets Player 1 and Player 2
             start on independently typed scores (e.g. 501 v 301). */}
          {format === "1v1" && !unevenActive && (
            <CustomHandicapCard
              accent="#ff005c"
              selected={selectedGame?.key === CUSTOM_HANDICAP_KEY}
              onSelect={gt => { setGame(gt); setGameListOpen(false); }}
              onClear={() => setGame(g => (g?.key === CUSTOM_HANDICAP_KEY ? null : g))}
            />
          )}
          {!unevenActive && (condensed.hidden > 0 || showAllGames) && format === "1v1" && tabGames.length > 8 && (
            <button type="button" className="ms-live-more-games col-span-full" onClick={() => setShowAllGames(v => !v)}>
              {showAllGames ? "Show most played only" : `Show all ${tabGames.length} games`} <ChevronRight size={13} style={{ transform: showAllGames ? "rotate(-90deg)" : "rotate(90deg)" }} />
            </button>
          )}
        </div>}
        {selectedGame && (
          <div className="mt-3 flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: "rgba(255,0,92,0.06)", border: "1px solid rgba(255,0,92,0.2)" }}>
            <Zap className="w-3.5 h-3.5 shrink-0" style={{ color: "#ff005c" }} />
            <span className="text-xs font-bold" style={{ color: "#ff005c", fontFamily: "Oswald, sans-serif" }}>{selectedGame.name}</span>
            <button onClick={() => setRulesGame(selectedGame)} className="ml-auto" style={{ color: "rgba(255,255,255,0.3)", cursor: "pointer" }}>
              <Info className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {format === "1v1" && selectedGame?.engine === "X01" && (
          <div className="ms-live-match-length mt-3 p-3 rounded-xl">
            <div className="text-xs font-bold uppercase tracking-widest mb-3">X01 match length</div>
            <div className="flex gap-1 p-1 rounded-lg mb-3" style={{ background: "rgba(255,255,255,.04)" }}>
              {([{ key: "legs", label: "Legs" }, { key: "sets", label: "Sets" }] as const).map(option => (
                <button key={option.key} type="button" onClick={() => setFormatMode(option.key)} className={`flex-1 py-2 rounded-lg text-xs font-bold uppercase ${formatMode === option.key ? "is-active" : ""}`}>{option.label}</button>
              ))}
            </div>
            {formatMode === "legs" ? (
              <><p className="text-xs mb-2" style={{ color: "rgba(255,255,255,.45)" }}>Choose the number of legs in the match.</p><div className="flex gap-2 flex-wrap">{[1,3,5,7,9,11].map(n => <button key={n} type="button" onClick={() => setSelectedLegs(n)} className={`ms-live-length-choice ${selectedLegs === n ? "is-active" : ""}`}>{n === 1 ? "Single leg" : <>First to {(n + 1) / 2}<small>Best of {n}</small></>}</button>)}</div></>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div><p className="text-xs mb-2" style={{ color: "rgba(255,255,255,.55)" }}>Sets to win (first to)</p><div className="flex gap-1.5 flex-wrap">{[1,2,3,4,5].map(n => <button key={n} type="button" onClick={() => setSelectedSets(v => ({ ...v, sets: n }))} className={`ms-live-length-number ${selectedSets.sets === n ? "is-active" : ""}`}>{n}</button>)}</div></div>
                <div><p className="text-xs mb-2" style={{ color: "rgba(255,255,255,.55)" }}>Legs to win a set (first to)</p><div className="flex gap-1.5 flex-wrap">{[2,3,4].map(n => <button key={n} type="button" onClick={() => setSelectedSets(v => ({ ...v, legsPerSet: n }))} className={`ms-live-length-number ${selectedSets.legsPerSet === n ? "is-active" : ""}`}>{n}</button>)}</div></div>
                <p className="col-span-2 text-xs" style={{ color: "rgba(255,255,255,.35)" }}>First to {selectedSets.sets} sets · first to {selectedSets.legsPerSet} legs per set.</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Bull Up toggle (all non-FFA formats; multi-team matches are FFA too) */}
      {format !== "killer-ffa" && !multiActive && (() => { const gauntletPicked = selectedGame?.engine === "Gauntlet"; const bullOn = bullUp || gauntletPicked; return (
        <button onClick={() => { if (!gauntletPicked) setBullUp(v => !v); }} disabled={gauntletPicked} aria-pressed={bullOn}
          className="ms-live-panel ms-live-bull-toggle w-full px-4 py-3 rounded-xl flex items-center gap-3 transition-all"
          style={{
            background: bullOn ? "rgba(255,0,92,0.08)" : "rgba(255,255,255,0.03)",
            border: `1px solid ${bullOn ? "rgba(255,0,92,0.35)" : "rgba(255,255,255,0.07)"}`,
            cursor: gauntletPicked ? "default" : "pointer",
          }}>
          <span style={{ fontSize: 18 }}>🎯</span>
          <div className="flex-1 text-left">
            <div className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: bullOn ? "#ff005c" : "rgba(255,255,255,0.45)" }}>
              Bull Up
            </div>
            <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif", fontSize: "0.65rem" }}>
              {gauntletPicked ? "Always on in The Gauntlet: the winner picks the first game and throws first" : "Closest to bull decides who throws first"}
            </div>
          </div>
          <div className="w-10 h-5 rounded-full relative transition-all flex-shrink-0"
            style={{ background: bullOn ? "rgba(255,0,92,0.5)" : "rgba(255,255,255,0.1)" }}>
            <div className="absolute top-0.5 w-4 h-4 rounded-full transition-all"
              style={{ background: bullOn ? "#ff005c" : "rgba(255,255,255,0.3)", left: bullOn ? "calc(100% - 18px)" : "2px" }} />
          </div>
        </button>
      ); })()}

      {/* Start button */}
      {unevenActive && startIssues.length > 0 && (
        <div id="uneven-start-issues" role="status" className="ms-live-start-issues pdc-card p-3 text-sm" style={{ color: "#ff005c" }}>
          <p className="font-bold mb-1">Before you can start:</p>
          <ul className="list-disc pl-5 space-y-1">{startIssues.map(issue => <li key={issue}>{issue}</li>)}</ul>
        </div>
      )}
      {/* Start sticks above the bottom bar so it's always in reach, and says what's still missing. */}
      {/* Spacer so the pinned Start bar never covers the last section. */}
      <div aria-hidden style={{ height: 84 }} />
      <div id="ms-start" className="ms-start-pinned" style={{ position: "fixed", left: 12, right: 12, bottom: "calc(env(safe-area-inset-bottom, 0px) + 74px)", zIndex: 40, maxWidth: 720, margin: "0 auto" }}>
      <button
        onClick={handleStart}
        disabled={!canStart}
        aria-describedby={unevenActive && startIssues.length > 0 ? "uneven-start-issues" : undefined}
        className="ms-live-start-button w-full px-4 py-4 text-sm sm:text-base uppercase rounded-full transition-all"
        style={{ background: canStart ? "linear-gradient(180deg, #ffe58a, #e0a800)" : "linear-gradient(180deg, #2a2338, #15111e)",
          color: canStart ? "#1a1200" : "rgba(255,255,255,0.6)",
          border: canStart ? "1px solid #ffd24a" : "1px solid rgba(255,255,255,0.14)",
          fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em", cursor: canStart ? "pointer" : "not-allowed",
          boxShadow: canStart ? "0 0 26px rgba(255,210,74,0.45), 0 10px 30px rgba(0,0,0,.5)" : "0 10px 30px rgba(0,0,0,.55)" }}>
        {canStart
          ? format === "killer-ffa"
            ? `Start ${selectedGame?.engine === "MultiKiller" ? "Killer" : selectedGame?.name} — ${ffaCount} Players`
            : multiActive
            ? `Start Killer — ${multiParticipants.length} Teams`
            : format === "1v1" && !unevenActive && team2Ids[0]
            ? `Start ${selectedGame?.name} vs ${players.find(p => String(p.id) === (team1Ids[0] === String(currentPlayer?.playerId ?? "") ? team2Ids[0] : team1Ids[0]))?.name ?? ""}`
            : `Start — ${selectedGame?.name}`
          : format === "1v1" && !unevenActive ? (!team1Ids[0] ? "Pick Player 1" : !team2Ids[0] ? "Pick your opponent" : !selectedGame ? "Pick a game" : stakeErr ? "Check the stake" : "Select players, game & stake")
          : format === "killer-ffa" ? "Select players & game" : multiActive ? (multiReady && !multiPicksReady ? "Pick who played for each team" : "Select teams & game") : (format === "doubles-event" || format === "shift-wars") ? (!unevenActive && whoPlayedMissing ? "Pick who played for each team" : "Select teams, game & stake") : "Select players, game & stake"}
        {canStart && <ChevronRight className="inline ml-2 w-5 h-5" />}
      </button>
      </div>

      {rulesGame && <RulesModal game={rulesGame} onClose={() => setRulesGame(null)} />}
    </main>
  );
}

// ── Game Over Screen ───────────────────────────────────────────────────────────
function GameOverScreen({ result, data, stats, player1Equipment, player2Equipment, idempotencyKey, onSaved, onBack }: {
  result: GameResult; data: SetupData; stats: PracticeStats | null; player1Equipment: EquippedCards | null; player2Equipment: EquippedCards | null;
  // Generated once by the parent the instant a winner is decided (before
  // this screen's own auto-submit even fires) and held stable across this
  // screen's whole lifetime — including a manual "Retry" after a failed or
  // timed-out request — so a retried submission is recognized server-side
  // as the same attempt instead of writing a genuine duplicate match. See
  // db/migrations/add_match_result_idempotency.ts.
  idempotencyKey: string | null;
  onSaved: () => void;
  onBack: () => void;
}) {
  const { toast }   = useToast();
  const qc          = useQueryClient();
  const { data: everyone } = useListPlayers();
  const { mutateAsync: submitMatch, isPending: isPending1v1 } = useSubmitMatch();
  const [submitted, setSubmitted] = useState(false);
  const [error, setError]         = useState("");
  const [autoFired, setAutoFired] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedMatchId, setSubmittedMatchId] = useState<number | null>(null);
  const [analysisPlayerId, setAnalysisPlayerId] = useState<number | null>(null);

  // Team X01: each thrower's 180s and checkouts, matched from scorer names to player ids, so team results
  // count toward the 180s and checkout targets. The server only keeps players who are really in the match.
  const throwerStatsBody = (): { playerStats?: ({ playerId: number } & NonNullable<GameResult["throwerStats"]>[string])[] } => {
    if (!result.throwerStats) return {};
    const everyone = [...data.team1, ...data.team2];
    const list = Object.entries(result.throwerStats).flatMap(([name, st]) => {
      const p = everyone.find(x => x.name === name);
      // The dart-by-dart log goes to Shadow separately (sendTeamShadowDarts), not into the league save.
      const { dartLog: _log, ...totals } = st;
      return p && Number(p.id) > 0 ? [{ playerId: Number(p.id), ...totals }] : [];
    });
    return list.length ? { playerStats: list } : {};
  };

  // Resolve winner/loser for display and submission
  const isTeam = data.format === "2v2" || data.format === "3v3" || data.format === "uneven-teams" || data.format === "doubles-event" || data.format === "shift-wars";
  const isMultiTeam = data.format === "doubles-multi" || data.format === "shift-wars-multi";
  const isKillerFfa = data.format === "killer-ffa";
  // Doubles-multi/Shift-wars-multi reuse the exact same single-winner,
  // rest-eliminated shape as Killer FFA — just with team entities in
  // data.team1 instead of individual players.
  const isFreeForAllResult = isKillerFfa || isMultiTeam;

  const winnerTeam: Player[] = isFreeForAllResult
    ? [data.team1[result.winnerIdx]]
    : (result.winnerIdx === 0 ? data.team1 : data.team2);
  const loserTeam: Player[] = isFreeForAllResult
    ? data.team1.filter((_, i) => i !== result.winnerIdx)
    : (result.winnerIdx === 0 ? data.team2 : data.team1);

  const winnerName = winnerTeam.map(p => p.name).join(" & ");
  const loserName  = loserTeam.map(p  => p.name).join(" & ");
  // The real pot once headcount scaling is applied (see wagerPotScale) —
  // data.stake is always the per-player figure typed on the Setup screen.
  const effectivePot = data.stake * wagerPotScale(data.wagerSides);

  // RESULT_THEME / CHECKOUT_EFFECT cosmetics — same wiring as practice.tsx's
  // PracticeOverScreen, ported to the real-match win screen. themeColor and
  // textGlowColor each fall back to this screen's own pre-existing hardcoded
  // colours (gold / pink) when nothing's equipped, so "nothing equipped"
  // still renders exactly as before; when a theme IS equipped both resolve
  // to that one cosmetic colour, unifying the trophy/detail/text-glow/
  // MatchStatsCard accent that used to be two independent hardcoded tones.
  // The burst only plays for the logged-in viewer, and only when their own
  // id is on the winning side — works for 1v1, teams, and killer-ffa alike.
  const currentPlayer = useCurrentPlayer();
  const cosmeticsCatalog = useCosmeticsCatalog();
  const [equippedThemeId, setEquippedThemeId] = useState<string | null>(null);
  const sceneGone = useSceneGone();
  const [equippedEffectId, setEquippedEffectId] = useState<string | null>(null);
  const [equippedRankUpEffectId, setEquippedRankUpEffectId] = useState<string | null>(null);
  useEffect(() => {
    if (!currentPlayer?.playerId) return;
    fetch(`/api/players/${currentPlayer.playerId}/cosmetics`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        setEquippedThemeId(data?.equippedResultThemeId ?? null);
        setEquippedEffectId(data?.equippedCheckoutEffectId ?? null);
        setEquippedRankUpEffectId(data?.equippedRankUpEffectId ?? null);
      })
      .catch(() => {});
  }, [currentPlayer?.playerId]);
  const equippedTheme = cosmeticsCatalog.find(c => c.id === equippedThemeId);
  const themeColor    = resultThemeColor(equippedTheme, "#ffd24a");
  const textGlowColor = resultThemeColor(equippedTheme, "#ff005c");
  const viewerWon = !!currentPlayer?.playerId && winnerTeam.some(p => p.id === currentPlayer.playerId);
  const burstEffect = viewerWon && sceneGone ? checkoutEffect(cosmeticsCatalog.find(c => c.id === equippedEffectId)) : null;

  // RANK_UP_EFFECT — every format now computes a real leaderboard-position
  // diff server-side and sets these after submit() resolves: 1v1 diffs the
  // singles leaderboard (routes/matches.ts), Doubles/Shift Wars diff their
  // own team standings (routes/doubles.ts, routes/shift-wars.ts), and
  // 2v2/3v3/killer-ffa diff the singles leaderboard per player since Team
  // Match settles against players' own points/elo (routes/team-matches.ts).
  // See lib/leaderboardRank.ts for the shared ranking helpers.
  const [viewerRankChange, setViewerRankChange] = useState<number>(0);
  const [viewerNewRank, setViewerNewRank] = useState<number | null>(null);
  const rankUpBurst = viewerWon && viewerRankChange > 0
    ? rankUpEffect(cosmeticsCatalog.find(c => c.id === equippedRankUpEffectId))
    : null;

  /** The whole game, every dart of it, for the players' records and the match page (lib/game-log.ts). */
  const keepGame = () => {
    const people = (l: Player[], side?: number): LogSeat[] => l.map(p => ({ id: Number(p.id) > 0 ? Number(p.id) : null, name: p.name, ...(side === undefined ? {} : { side }) }));
    const gauntlet = data.gameType.engine === "Gauntlet";
    const source: LogSource = gauntlet ? "gauntlet" : data.format === "1v1" ? "league" : data.format === "doubles-event" || data.format === "doubles-multi" ? "doubles" : data.format === "shift-wars" || data.format === "shift-wars-multi" ? "shift_wars" : isKillerFfa ? "free_for_all" : "team";
    // Teams playing a game made for two: the scorer only knew which side threw.
    const multi = isMultiTeam && !!data.multiTeamIds;
    // A Shift Wars side is set up as its department (its id is the department's, not a player's), so its people come from who played.
    const dept = data.format === "shift-wars" && !data.unevenTurnOrder;
    const sides = isTeam && (dept || !onTeamScorer(data.gameType));
    const named = (teams: Player[], ids: (number | string)[]): LogSeat[] => teams.flatMap((t, i): LogSeat[] => { const who = data.whoPlayed?.[ids[i]] ?? []; return who.length ? who.map(id => ({ id, name: everyone?.find(p => p.id === id)?.name ?? t.name, side: i })) : [{ id: null, name: t.name, side: i }]; });
    const seats = multi ? named(data.team1, data.multiTeamIds!) : dept ? named([...data.team1, ...data.team2], data.shiftWarsTeamIds ?? []) : isTeam ? [...people(data.team1, 0), ...people(data.team2, 1)] : isFreeForAllResult ? people(data.team1) : [...people(data.team1), ...people(data.team2)];
    const each = result.throwerStats;
    saveGame({ source, ref: idempotencyKey ? `match:${idempotencyKey}` : newRef("match"), key: data.gameType.key, name: data.gameType.name, seats, winner: result.winnerIdx, detail: result.detail, stats: isTeam || isFreeForAllResult ? null : stats, throws: result.throws,
      ...(each && !dept ? { seatStats: seats.map(s => { const t = each[s.name]; return t ? { darts: t.darts, score: t.points, s180: t.oneEighties, coHits: t.checkoutHits, coAttempts: t.checkoutAttempts } : null; }) } : {}),
      ...(sides ? { throwNames: [data.team1, data.team2].map(t => t.map(p => p.name).join(" & ")) } : multi ? { throwNames: data.team1.map(t => t.name) } : {}),
      length: { legs: data.legs, setsToWin: data.setsToWin, legsToWinSet: data.legsToWinSet }, extra: { stake: data.stake, format: data.format } });
  };

  const submit = async () => {
    try {
      setError("");
      setIsSubmitting(true);
      if (data.format === "1v1") {
        const winner = winnerTeam[0];
        const loser  = loserTeam[0];
        const wIdx = result.winnerIdx;
        // The Gauntlet: its stats are from the 501 game alone, which the match winner may have lost, so
        // no "darts to win" (other pages read that as darts used to win a 501) and no leg story.
        const gauntlet = data.gameType.engine === "Gauntlet";
        const wStats = wIdx === 0
          ? { darts: stats?.p1Darts, s100s: stats?.p1_100s, s140s: stats?.p1_140s, s170s: stats?.p1_170s, s180s: stats?.p1_180s, ca: stats?.p1CheckoutAttempts, ch: stats?.p1CheckoutHits }
          : { darts: stats?.p2Darts, s100s: stats?.p2_100s, s140s: stats?.p2_140s, s170s: stats?.p2_170s, s180s: stats?.p2_180s, ca: stats?.p2CheckoutAttempts, ch: stats?.p2CheckoutHits };
        const lStats = wIdx === 0
          ? { darts: stats?.p2Darts, s100s: stats?.p2_100s, s140s: stats?.p2_140s, s170s: stats?.p2_170s, s180s: stats?.p2_180s, ca: stats?.p2CheckoutAttempts, ch: stats?.p2CheckoutHits }
          : { darts: stats?.p1Darts, s100s: stats?.p1_100s, s140s: stats?.p1_140s, s170s: stats?.p1_170s, s180s: stats?.p1_180s, ca: stats?.p1CheckoutAttempts, ch: stats?.p1CheckoutHits };
        if (gauntlet) { wStats.darts = undefined; lStats.darts = undefined; }
        const createdMatch = await submitMatch({ data: {
          winnerId:               winner.id,
          loserId:                loser.id,
          stake:                  data.stake,
          gameType:               data.gameType.key,
          ...(idempotencyKey ? { idempotencyKey } : {}),
          ...(wStats.darts !== undefined ? { winnerDarts:            wStats.darts  } : {}),
          ...(wStats.s100s !== undefined ? { winner100s:             wStats.s100s  } : {}),
          ...(wStats.s140s !== undefined ? { winner140s:             wStats.s140s  } : {}),
          ...(wStats.s170s !== undefined ? { winner170s:             wStats.s170s  } : {}),
          ...(wStats.s180s !== undefined ? { winner180s:             wStats.s180s  } : {}),
          ...(wStats.ca    !== undefined ? { winnerCheckoutAttempts: wStats.ca     } : {}),
          ...(wStats.ch    !== undefined ? { winnerCheckoutHits:     wStats.ch     } : {}),
          ...(lStats.darts !== undefined ? { loserDarts:             lStats.darts  } : {}),
          ...(lStats.s100s !== undefined ? { loser100s:              lStats.s100s  } : {}),
          ...(lStats.s140s !== undefined ? { loser140s:              lStats.s140s  } : {}),
          ...(lStats.s170s !== undefined ? { loser170s:              lStats.s170s  } : {}),
          ...(lStats.s180s !== undefined ? { loser180s:              lStats.s180s  } : {}),
          ...(lStats.ca    !== undefined ? { loserCheckoutAttempts:  lStats.ca     } : {}),
          ...(lStats.ch    !== undefined ? { loserCheckoutHits:      lStats.ch     } : {}),
          // Include equipped cards if Card Clash match — sent keyed by
          // winner/loser (not player1/player2) since that's what the backend
          // needs to attribute coin rewards and consume cards from the right
          // player's inventory.
          ...(player1Equipment || player2Equipment ? {
            cardsUsedInMatch: {
              winner: (wIdx === 0 ? player1Equipment : player2Equipment) ?? { goodCards: [], badCards: [] },
              loser:  (wIdx === 0 ? player2Equipment : player1Equipment) ?? { goodCards: [], badCards: [] },
            },
          } : {}),
        } });
        setSubmittedMatchId(createdMatch.id);
        // Keep every dart of the match (dart map + match report). Held on this phone until the server has them.
        const p1Log = stats?.dartLog ?? [], p2Log = stats?.p2DartLog ?? [];
        if (p1Log.length || p2Log.length) {
          void saveSafely(`/api/matches/${createdMatch.id}/darts`, { winnerDarts: wIdx === 0 ? p1Log : p2Log, loserDarts: wIdx === 0 ? p2Log : p1Log,
              // The full match: every leg (with its set, who threw first, visits and finish) and the
              // length chosen before the match, so the match page, report and player card are exact.
              legLog: gauntlet ? [] : stats?.legLog ?? [], winnerIdx: wIdx,
              format: data.setsToWin ? { unit: "sets", bestOfSets: data.setsToWin, bestOfLegsPerSet: data.legsToWinSet ?? 3 } : { unit: "legs", bestOf: data.legs ?? 1 } }, "League match darts");
        }
        // Cricket / Around the World: per-player game stats for League Records. Held safely too.
        const gs = (stats?.sessionData as any)?.gameStats;
        if (Array.isArray(gs) && gs.length === 2) {
          void saveSafely(`/api/matches/${createdMatch.id}/game-stats`, { winner: gs[wIdx], loser: gs[wIdx === 0 ? 1 : 0] }, "League match stats");
        }
        setViewerRankChange(createdMatch.winnerRankChange ?? 0);
        setViewerNewRank(createdMatch.newWinnerRank ?? null);
      } else if (data.combinedMatch && (data.format === "doubles-event" || data.format === "shift-wars")) {
        // Combined-side match: Side A (solo) played one live game against
        // Side B's group of 2+ official teams. Checked before the plain
        // doubles-event/shift-wars branches below since this needs its own
        // endpoint (the per-team split doesn't fit winnerTeamId/loserTeamId).
        const { soloTeamId, soloPlayers, combinedTeams } = data.combinedMatch;
        const soloWon = result.winnerIdx === 0;
        const endpoint = data.format === "doubles-event" ? "/api/doubles/combined-matches" : "/api/shift-wars/combined-matches";
        await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            soloTeamId,
            soloFieldedCount: soloPlayers.length,
            soloWon,
            soloPlayerIds: soloPlayers.map(p => p.id),
            combinedTeams: combinedTeams.map(t => ({ teamId: t.teamId, fieldedCount: t.players.length, playerIds: t.players.map(p => p.id) })),
            stake:    data.stake,
            stakeMode: data.stakeMode,
            gameType: data.gameType.key,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          }),
        }).then(async r => {
          if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
          }
          return r.json();
        });
        // Multiple official teams move in the standings; show the account
        // shares below without attributing a single rank change.
        setViewerRankChange(0);
        setViewerNewRank(null);
        await qc.invalidateQueries({ queryKey: [data.format === "doubles-event" ? "leaderboard-doubles" : "leaderboard-shiftwars"] });
      } else if (data.format === "doubles-event" && data.doublesTeamIds) {
        const [team1Id, team2Id] = data.doublesTeamIds;
        const winnerTeamId = result.winnerIdx === 0 ? team1Id : team2Id;
        const loserTeamId  = result.winnerIdx === 0 ? team2Id : team1Id;
        // Only a genuinely short-handed/Uneven Teams match (unevenTurnOrder)
        // fields a real, possibly-mismatched headcount — data.team1/team2
        // list EVERY member of the official pairing for a normal balanced
        // match (so the scorer/roster display has both names), which is not
        // the same thing as how many players the wager should scale by.
        // Sending that pairing size here for an ordinary match used to
        // silently double the stake (pot = stake × max(2,2)); forcing both
        // to 1 for a balanced match keeps it flat, same as it's always been.
        const winnerFieldedCount = data.unevenTurnOrder ? (result.winnerIdx === 0 ? data.team1.length : data.team2.length) : 1;
        const loserFieldedCount  = data.unevenTurnOrder ? (result.winnerIdx === 0 ? data.team2.length : data.team1.length) : 1;
        const doublesResult = await fetch("/api/doubles/matches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            winnerTeamId,
            loserTeamId,
            stake:    data.stake,
            stakeMode: data.stakeMode,
            gameType: data.gameType.key,
            winnerFieldedCount,
            loserFieldedCount,
            ...(data.whoPlayed ? { winnerPlayerIds: data.whoPlayed[winnerTeamId] ?? [], loserPlayerIds: data.whoPlayed[loserTeamId] ?? [] } : {}),
            ...throwerStatsBody(),
            ...(idempotencyKey ? { idempotencyKey } : {}),
          }),
        }).then(async r => {
          if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
          }
          return r.json();
        });
        setViewerRankChange(doublesResult?.winnerTeamRankChange ?? 0);
        setViewerNewRank(doublesResult?.newWinnerTeamRank ?? null);
        await qc.invalidateQueries({ queryKey: ["leaderboard-doubles"] });
      } else if (data.format === "shift-wars" && data.shiftWarsTeamIds) {
        const [team1Id, team2Id] = data.shiftWarsTeamIds;
        const winnerTeamId = result.winnerIdx === 0 ? team1Id : team2Id;
        const loserTeamId  = result.winnerIdx === 0 ? team2Id : team1Id;
        // Only a genuinely short-handed/Uneven Teams match (unevenTurnOrder)
        // fields a real, possibly-mismatched headcount — see the matching
        // comment in the Doubles Event branch above for why a balanced
        // match forces both to 1 instead of the department's real roster size.
        const winnerFieldedCount = data.unevenTurnOrder ? (result.winnerIdx === 0 ? data.team1.length : data.team2.length) : 1;
        const loserFieldedCount  = data.unevenTurnOrder ? (result.winnerIdx === 0 ? data.team2.length : data.team1.length) : 1;
        const shiftWarsResult = await fetch("/api/shift-wars/matches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            winnerTeamId,
            loserTeamId,
            stake:    data.stake,
            stakeMode: data.stakeMode,
            gameType: data.gameType.key,
            winnerFieldedCount,
            loserFieldedCount,
            ...(data.whoPlayed ? { winnerPlayerIds: data.whoPlayed[winnerTeamId] ?? [], loserPlayerIds: data.whoPlayed[loserTeamId] ?? [] } : {}),
            ...throwerStatsBody(),
            ...(idempotencyKey ? { idempotencyKey } : {}),
          }),
        }).then(async r => {
          if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
          }
          return r.json();
        });
        setViewerRankChange(shiftWarsResult?.winnerTeamRankChange ?? 0);
        setViewerNewRank(shiftWarsResult?.newWinnerTeamRank ?? null);
        await qc.invalidateQueries({ queryKey: ["leaderboard-shiftwars"] });
      } else if (isMultiTeam && data.multiTeamIds) {
        // 3+ official teams, one live elimination match — last team
        // standing wins the full pot, every other team pays the flat stake.
        // No single winner/loser rank-change figure to show (multiple teams
        // move at once), same treatment as the combined-match branch above.
        const endpoint = data.format === "doubles-multi" ? "/api/doubles/multi-matches" : "/api/shift-wars/multi-matches";
        await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            participantTeamIds: data.multiTeamIds,
            winnerTeamId: data.multiTeamIds[result.winnerIdx],
            ...(data.whoPlayed ? { teamPlayers: data.multiTeamIds.map(id => ({ teamId: id, playerIds: data.whoPlayed?.[id] ?? [] })) } : {}),
            stake: data.stake,
            gameType: data.gameType.key,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          }),
        }).then(async r => {
          if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
          }
          return r.json();
        });
        setViewerRankChange(0);
        setViewerNewRank(null);
        await qc.invalidateQueries({ queryKey: [data.format === "doubles-multi" ? "leaderboard-doubles" : "leaderboard-shiftwars"] });
      } else {
        const teamResult = await fetch("/api/team-matches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            winnerIds: winnerTeam.map(p => p.id),
            loserIds:  loserTeam.map(p  => p.id),
            stake:     data.stake,
            stakeMode: data.stakeMode,
            // Free-for-all results are stored as multi-player game types so they never count as a
            // singles 1v1 (winner vs the first loser) in rivalries, Player Cards or records.
            gameType:  data.format === "killer-ffa" ? ffaGameType(data.gameType) : data.gameType.key,
            ...throwerStatsBody(),
            ...(idempotencyKey ? { idempotencyKey } : {}),
          }),
        }).then(async r => {
          if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
          }
          return r.json();
        });
        const viewerChange = currentPlayer?.playerId ? teamResult?.rankChanges?.[currentPlayer.playerId] : null;
        setViewerRankChange(viewerChange?.rankChange ?? 0);
        setViewerNewRank(viewerChange?.newRank ?? null);
      }
      if (data.format !== "doubles-event" && data.format !== "shift-wars" && !isMultiTeam) {
        await qc.invalidateQueries({ queryKey: getGetLeaderboardQueryKey() });
        await qc.invalidateQueries({ queryKey: getGetStatsSummaryQueryKey() });
        await qc.invalidateQueries({ queryKey: getGetRecentActivityQueryKey() });
        await qc.invalidateQueries({ queryKey: getListMatchesQueryKey() });
      }
      keepGame();
      setSubmitted(true);
      onSaved();
      toast({ title: "Match recorded!", description: `${winnerName} won — result saved` });
    } catch (e: any) {
      setError(e.message ?? "Failed to submit");
      toast({ title: "Error", description: "Failed to submit match", variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (!autoFired) { setAutoFired(true); void submit(); }
  }, []);
  // The signal came back after a failed save: try again without being asked (the same key, so it can't count twice).
  const retryRef = useRef(() => {}); retryRef.current = () => { if (error && !submitted && !isSubmitting) void submit(); };
  useEffect(() => { const go = () => retryRef.current(); window.addEventListener("online", go); return () => window.removeEventListener("online", go); }, []);

  const formatLabel = data.format === "1v1" ? "1v1" : data.format === "2v2" ? "2v2 Doubles" : data.format === "3v3" ? "3v3 Triples" : data.format === "uneven-teams" ? `Uneven Teams (${data.team1.length}v${data.team2.length})` : data.format === "doubles-event" ? (data.combinedMatch ? `Doubles Event (Combined, ${data.team1.length}v${data.team2.length})` : data.unevenTurnOrder ? `Doubles Event (${data.team1.length}v${data.team2.length})` : "Doubles Event") : data.format === "shift-wars" ? (data.combinedMatch ? `Shift Wars (Combined, ${data.team1.length}v${data.team2.length})` : data.unevenTurnOrder ? `Shift Wars (${data.team1.length}v${data.team2.length})` : "Shift Wars") : data.format === "doubles-multi" ? `Doubles Multi-Team (${data.team1.length} pairings)` : data.format === "shift-wars-multi" ? `Shift Wars 3-Way` : data.gameType.engine === "MultiKiller" ? `Killer ${data.team1.length}-player` : `Free-for-all · ${data.team1.length} players`;

  return (
    <div className="max-w-lg mx-auto space-y-6 text-center">
      <div className="pdc-divider" />
      <div>
        <div className="relative w-16 h-16 mx-auto mb-3 flex items-center justify-center">
          <Trophy className="w-16 h-16" style={{ color: themeColor, filter: `drop-shadow(0 0 20px ${themeColor}80)` }} />
          {burstEffect && <CheckoutBurst emoji={burstEffect.emoji} color={burstEffect.color} />}
        </div>
        <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
          {isTeam ? "Winning Team" : isFreeForAllResult && data.gameType.engine === "MultiKiller" ? "Survivor" : "Winner"}
        </div>
        <div className="pm-metal uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "clamp(2.4rem, 11vw, 3.4rem)", lineHeight: 1, letterSpacing: "0.05em", filter: `drop-shadow(0 0 18px ${textGlowColor}55)` }}>
          {winnerName}
        </div>
        {result.detail && <div className="text-sm mt-1" style={{ color: themeColor, fontFamily: "Oswald, sans-serif" }}>{result.detail}</div>}
        {rankUpBurst && viewerNewRank && (
          <div className="relative inline-flex items-center gap-1.5 mt-2 px-3 py-1 rounded-full" style={{
            background: `${rankUpBurst.color}1a`, border: `1px solid ${rankUpBurst.color}66`,
          }}>
            <CheckoutBurst emoji={rankUpBurst.emoji} color={rankUpBurst.color} />
            <span style={{ fontSize: "1rem", lineHeight: 1 }}>{rankUpBurst.emoji}</span>
            <span className="text-xs font-bold uppercase tracking-wide" style={{ color: rankUpBurst.color, fontFamily: "Oswald, sans-serif" }}>
              Moved up to #{viewerNewRank}!
            </span>
          </div>
        )}
      </div>

      {stats && data.format === "1v1" && (
        <MatchStatsCard
          p1Name={data.team1[0].name}
          p2Name={data.team2[0].name}
          stats={stats}
          winnerIdx={result.winnerIdx as 0|1}
          accentColor={textGlowColor}
          title={data.gameType.engine === "Gauntlet" ? "501 game stats" : undefined}
        />
      )}

      <NearlyThere players={[...winnerTeam, ...loserTeam].filter(p => typeof p.id === "number" && p.id > 0).map(p => ({ id: p.id, name: p.name }))} areas={["LEAGUE", "TEAMS"]} />

      <div className="pdc-card p-4 text-left space-y-2" style={{ borderColor: "rgba(255,255,255,0.07)" }}>
        <div className="text-xs uppercase tracking-widest mb-2 font-bold" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>Match Summary</div>
        {[
          ["Format",        formatLabel],
          ["Game",          data.gameType.name],
          ["Winner" + (isTeam ? "s" : ""), winnerName],
          ["Loser" + (isTeam ? "s" : ""),  loserName],
          ["Stake", data.wagerSides && effectivePot !== data.stake ? `${data.stake} pts per player (${effectivePot} pts total pot)` : `${data.stake} pts`],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between text-sm">
            <span style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>{k}</span>
            <span style={{ color: "#fff", fontFamily: "Oswald, sans-serif" }}>{v}</span>
          </div>
        ))}
      </div>

      {data.wagerSides && (
        <div className="pdc-card p-4 text-left space-y-2">
          <div className="text-xs uppercase tracking-widest">{submitted ? "Points change" : "Points to be recorded"}</div>
          {data.wagerSides.flatMap((side, index) => {
            const shares = wagerShares(effectivePot, side);
            return side.map((a, i) => <div key={`${index}-${i}`} className="flex justify-between text-sm"><span>{a.name}</span><span>{index === result.winnerIdx ? "+" : "−"}{shares[i]}pts</span></div>);
          })}
        </div>
      )}

      {(isPending1v1 || isSubmitting) && (
        <div className="text-sm" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>Submitting to leaderboard…</div>
      )}
      {submitted && (
        <div className="pdc-card p-3 text-center" style={{ borderColor: "rgba(34,197,94,0.3)", background: "rgba(34,197,94,0.05)" }}>
          <div className="text-sm font-bold" style={{ color: "#22c55e", fontFamily: "Oswald, sans-serif" }}>✓ Match submitted to leaderboard</div>
        </div>
      )}
      {submitted && data.format === "1v1" && submittedMatchId !== null && (
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => setAnalysisPlayerId(winnerTeam[0].id)}
            className="py-2.5 rounded-xl font-bold uppercase tracking-widest text-xs"
            style={{ background: "rgba(0,229,160,0.1)", color: "#00e5a0", border: "1px solid rgba(0,229,160,0.25)", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}
          >
            {winnerName}'s Analysis
          </button>
          <button
            onClick={() => setAnalysisPlayerId(loserTeam[0].id)}
            className="py-2.5 rounded-xl font-bold uppercase tracking-widest text-xs"
            style={{ background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.6)", border: "1px solid rgba(255,255,255,0.1)", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}
          >
            {loserName}'s Analysis
          </button>
        </div>
      )}
      {error && <div className="text-sm" style={{ color: "#ff005c" }}>{error}<br /><button onClick={submit} style={{ textDecoration: "underline", cursor: "pointer" }}>Retry</button></div>}
      {analysisPlayerId !== null && submittedMatchId !== null && (
        <PostMatchAnalysisModal
          matchId={submittedMatchId}
          playerId={analysisPlayerId}
          onClose={() => setAnalysisPlayerId(null)}
        />
      )}

      {submitted && (
        <ShareCardButton
          className="w-full py-3"
          filename={`tkdl-result-${winnerName}`}
          label="Share result card"
          spec={{
            eyebrow: "Official Match Result",
            title: winnerName,
            subtitle: `${winnerName} defeated ${loserName}`,
            badge: "Winner",
            accent: textGlowColor,
            secondaryAccent: themeColor,
            stats: [
              { label: "Format", value: formatLabel },
              { label: "Game", value: data.gameType.name },
              { label: "Stake", value: data.wagerSides && effectivePot !== data.stake ? `${data.stake} pts/player (${effectivePot} total)` : `${data.stake} pts` },
            ],
            footer: result.detail || "TKDL Match Night",
          }}
        />
      )}

      <div className="grid grid-cols-2 gap-3">
        <button onClick={onBack} disabled={!submitted} className="py-3 rounded-xl font-bold uppercase tracking-widest text-sm"
          style={{ background: "rgba(255,255,255,0.05)", color: submitted ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.2)", border: "1px solid rgba(255,255,255,0.08)", fontFamily: "Oswald, sans-serif", cursor: submitted ? "pointer" : "not-allowed" }}>
          <RotateCcw className="inline w-4 h-4 mr-2" />{submitted ? "New Match" : "Save result first"}
        </button>
        <a href="/" aria-disabled={!submitted} onClick={event => { if (!submitted) event.preventDefault(); }} className="py-3 rounded-xl font-bold uppercase tracking-widest text-sm text-center block"
          style={{ background: "rgba(255,0,92,0.12)", color: submitted ? "#ff005c" : "rgba(255,255,255,0.2)", border: "1px solid rgba(255,0,92,0.25)", fontFamily: "Oswald, sans-serif", lineHeight: "1.5rem", cursor: submitted ? "pointer" : "not-allowed" }}>
          Dashboard
        </a>
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function Play() {
  const { data: appSettings }       = useSettings();
  const currentUser                 = useCurrentPlayer();
  const cardClashEnabled            = !CARD_CLASH_BENCHED && (appSettings?.card_clash_enabled ?? false);

  const [initialRecovery] = useState(() => {
    const raw = readMatchSnapshot<unknown>(PLAY_SNAPSHOT_KEY);
    return { completed: decodeCompletedMatch(raw), interrupted: decodeInterruptedMatch(raw) };
  });
  const [phase, setPhase]           = useState<"setup" | "equipment" | "intro" | "playing" | "gameover">(initialRecovery.completed ? "gameover" : "setup");
  const [setupData, setSetupData]   = useState<SetupData | null>(initialRecovery.completed?.setupData ?? null);
  const [player1Equipment, setPlayer1Equipment] = useState<EquippedCards | null>(initialRecovery.completed?.player1Equipment ?? null);
  const [player2Equipment, setPlayer2Equipment] = useState<EquippedCards | null>(initialRecovery.completed?.player2Equipment ?? null);
  const [equipmentPhase, setEquipmentPhase] = useState<"player1" | "player2" | "done">("player1");
  const [gameResult, setResult]     = useState<GameResult | null>(initialRecovery.completed?.result ?? null);
  const [matchStats, setMatchStats] = useState<PracticeStats | null>(initialRecovery.completed?.stats ?? null);
  const [liveScore, setLiveScore]    = useState<LiveScoreState | null>(null);
  const [scorerRecoveryState, setScorerRecoveryState] = useState<ScorerRecoveryState | null>(null);
  const [showResultPresentation, setShowResultPresentation] = useState(false);
  const [interruptedMatch, setInterruptedMatch] = useState<InterruptedMatch | null>(initialRecovery.completed ? null : initialRecovery.interrupted);
  // Match resume for every game: the scorer's own values, saved as it's played.
  const [snapInitial, setSnapInitial] = useState<SnapValues | null>(null);
  const [scorerRun, setScorerRun] = useState(0);
  const snapValuesRef = useRef<SnapValues | null>(null);
  const scorerLiveRef = useRef(false);
  const liveScoreRef                 = useRef<LiveScoreState | null>(null);
  const liveSessionIdRef             = useRef<string | null>(null);
  const liveFinishedRef              = useRef(false);
  // Generated fresh the instant a winner is decided (see onWin below) and
  // held stable for the rest of this match attempt, including a manual
  // "Retry" after a failed/timed-out submission — see
  // GameOverScreen's own idempotencyKey prop comment for why.
  const matchIdempotencyKeyRef       = useRef<string | null>(initialRecovery.completed?.idempotencyKey ?? null);
  liveScoreRef.current = liveScore;

  const broadcastFormat = (data: SetupData) => data.format === "1v1" ? "Singles" : data.format === "doubles-event" ? "Doubles Event" : data.format === "shift-wars" ? "Shift Wars" : data.format === "uneven-teams" ? `Uneven Teams ${data.team1.length}v${data.team2.length}` : data.format === "killer-ffa" ? "Free-for-all" : data.format.toUpperCase();

  const finishLiveBroadcast = (result: GameResult) => {
    const sessionId = liveSessionIdRef.current;
    if (!sessionId || !setupData) return;
    liveFinishedRef.current = true;
    const isFreeForAll = setupData.format === "killer-ffa" || setupData.format === "doubles-multi" || setupData.format === "shift-wars-multi";
    const winnerSide: 0 | 1 = isFreeForAll ? 0 : result.winnerIdx as 0 | 1;
    const sides: [string[], string[]] = [setupData.team1.map(player => player.name), setupData.team2.map(player => player.name)];
    const winnerName = isFreeForAll
      ? (setupData.team1[result.winnerIdx]?.name ?? "Winner")
      : sides[winnerSide].join(" & ");
    void fetch("/api/live-match", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, status: "finished", winnerSide, winnerName, format: broadcastFormat(setupData), game: setupData.gameType.name, sides, score: liveScoreRef.current }),
      keepalive: true,
    }).catch(() => {});
  };

  const reset = () => {
    scorerLiveRef.current = false;
    snapValuesRef.current = null;
    clearMatchSnapshot(PLAY_SNAPSHOT_KEY);
    setInterruptedMatch(null);
    matchIdempotencyKeyRef.current = null;
    setPhase("setup");
    setSetupData(null);
    setPlayer1Equipment(null);
    setPlayer2Equipment(null);
    setEquipmentPhase("player1");
    setResult(null);
    setMatchStats(null);
    setLiveScore(null);
    setScorerRecoveryState(null);
    setShowResultPresentation(false);
  };

  // Native-app parity: keep the screen awake, stop pinch-zoom, and trap the
  // back button/swipe behind a confirmation for as long as a match is live —
  // see src/lib/nativeParity.ts for why each of these exists.
  const isLive = phase === "playing";

  // The presentation screens are intentionally timed visual wrappers. The
  // scorer and result submission remain the existing components underneath:
  // an intro advances into the scorer, while the result screen overlays an
  // already-mounted GameOverScreen so its save request is never delayed.
  useEffect(() => {
    if (phase !== "intro") return;
    const timer = window.setTimeout(() => setPhase("playing"), 6_500);
    return () => window.clearTimeout(timer);
  }, [phase]);
  useEffect(() => {
    if (!showResultPresentation) return;
    const timer = window.setTimeout(() => setShowResultPresentation(false), 5_500);
    return () => window.clearTimeout(timer);
  }, [showResultPresentation]);

  // Publish a short-lived heartbeat for the separate /broadcast screen.
  // The server expires it after 15 seconds, so a crashed/closed scorer can
  // never leave an old match permanently covering the league rotation.
  useEffect(() => {
    if (!isLive || !setupData) return;
    const sessionId = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    liveSessionIdRef.current = sessionId;
    liveFinishedRef.current = false;
    let stopped = false;
    const format = broadcastFormat(setupData);
    const publish = () => {
      if (stopped) return;
      void fetch("/api/live-match", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId, status: "live", format, game: setupData.gameType.name,
          sides: [setupData.team1.map(player => player.name), setupData.team2.map(player => player.name)],
          score: liveScoreRef.current,
        }),
      }).catch(() => {});
    };
    publish();
    const timer = window.setInterval(publish, 3_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      if (!liveFinishedRef.current) void fetch(`/api/live-match/${encodeURIComponent(sessionId)}`, { method: "DELETE", keepalive: true }).catch(() => {});
      if (liveSessionIdRef.current === sessionId) liveSessionIdRef.current = null;
    };
  }, [isLive, setupData]);

  useWakeLock(isLive);
  useZoomLock(isLive);
  useExitGuard(isLive || phase === "intro", reset);
  const saveInterrupted = () => {
    if ((phase !== "equipment" && phase !== "intro" && !isLive) || !setupData) return;
    const snapshot: PlayRecoverySnapshot = {
      version: 2, setupData, scorerState: scorerRecoveryState,
      player1Equipment, player2Equipment, equipmentPhase, savedAt: Date.now(),
      scorerValues: snapValuesRef.current,
    };
    writeMatchSnapshot(PLAY_SNAPSHOT_KEY, snapshot);
  };
  const saveInterruptedRef = useRef(saveInterrupted);
  saveInterruptedRef.current = saveInterrupted;
  useEffect(() => {
    saveInterrupted();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, isLive, setupData, scorerRecoveryState, player1Equipment, player2Equipment, equipmentPhase]);

  if (phase === "setup") {
    const interrupted = interruptedMatch;
    return (
      <>
        {interrupted && (
          <ResumeMatchCard
            title={interrupted.setupData.gameType.name}
            players={[interrupted.setupData.team1.map(p => p.name).join(" & "), interrupted.setupData.team2.map(p => p.name).join(" & ") || null]}
            detail={interrupted.scorerState || interrupted.scorerValues ? "The score and whose turn it is are saved." : "The matchup is saved; the game will restart from the beginning."}
            resumeLabel={interrupted.scorerState || interrupted.scorerValues ? "Resume match" : "Restart matchup"}
            onResume={() => {
              const data = interrupted.setupData;
              setSetupData(data);
              setScorerRecoveryState(interrupted.scorerState);
              setSnapInitial(interrupted.scorerValues);
              snapValuesRef.current = interrupted.scorerValues;
              setScorerRun(n => n + 1);
              setPlayer1Equipment(interrupted.player1Equipment);
              setPlayer2Equipment(interrupted.player2Equipment);
              setEquipmentPhase(interrupted.equipmentPhase);
              // Every route from here ends in a live match, so its darts are kept from the first one ("Restart matchup" used not to).
              scorerLiveRef.current = true;
              if (interrupted.scorerState || interrupted.scorerValues) {
                setPhase("playing");
              } else if (cardClashEnabled && data.format !== "shift-wars" && (data.gameType.key === "x01" || data.gameType.key === "cricket")) {
                setPhase("equipment");
              } else {
                setPhase("intro");
              }
            }}
            onDiscard={() => { clearMatchSnapshot(PLAY_SNAPSHOT_KEY); setInterruptedMatch(null); }}
          />
        )}
        <SetupScreen onStart={d => {
          clearMatchSnapshot(PLAY_SNAPSHOT_KEY);
          setInterruptedMatch(null);
          setScorerRecoveryState(null);
          setSnapInitial(null);
          snapValuesRef.current = null;
          setScorerRun(n => n + 1);
          scorerLiveRef.current = true;
          setSetupData(d);
          // Route to equipment selection if Card Clash is enabled and game type is X01 or CRICKET
          if (cardClashEnabled && d.format !== "shift-wars" && (d.gameType.key === "x01" || d.gameType.key === "cricket")) {
            setPhase("equipment");
          } else {
            setPhase("intro");
          }
        }} />
      </>
    );
  }

  // ── Equipment Selection Phase ──
  if (phase === "equipment" && setupData && currentUser) {
    const isPlayer1 = String(currentUser.playerId) === String(setupData.team1[0]?.id);
    const isPlayer2 = String(currentUser.playerId) === String(setupData.team2[0]?.id);
    
    // Player 1 equipment selection
    if (equipmentPhase === "player1") {
      return (
        <CardEquipmentSelector
          playerId={setupData.team1[0]?.id || currentUser.playerId}
          currentPlayerName={setupData.team1[0]?.name}
          gameMode={setupData.gameType.key === "x01" ? "X01" : "CRICKET"}
          onSelect={(equipment) => {
            setPlayer1Equipment(equipment);
            setEquipmentPhase("player2");
          }}
          onCancel={reset}
        />
      );
    }
    
    // Player 2 equipment selection
    if (equipmentPhase === "player2") {
      return (
        <CardEquipmentSelector
          playerId={setupData.team2[0]?.id || currentUser.playerId}
          currentPlayerName={setupData.team2[0]?.name}
          gameMode={setupData.gameType.key === "x01" ? "X01" : "CRICKET"}
          onSelect={(equipment) => {
            setPlayer2Equipment(equipment);
            setEquipmentPhase("done");
            setPhase("intro");
          }}
          onCancel={reset}
        />
      );
    }
  }

  if (phase === "intro" && setupData) {
    return createPortal(
      <MatchNightPresentation
        mode="intro"
        sides={matchNightSides(setupData)}
        format={broadcastFormat(setupData)}
        game={setupData.gameType.name}
        stake={setupData.stake}
        stakeMode={setupData.stakeMode}
        onContinue={() => setPhase("playing")}
        onCancel={reset}
      />,
      document.body,
    );
  }

  if (phase === "playing" && setupData) {
    const isTeam      = setupData.format === "2v2" || setupData.format === "3v3" || setupData.format === "uneven-teams" || setupData.format === "doubles-event" || setupData.format === "shift-wars";
    // Doubles-multi/Shift-wars-multi drive the live scorer exactly like
    // Killer FFA — a flat playerNames list feeding MultiKillerScorer — just
    // with pairing/department names standing in for individual players.
    const isKillerFfa = setupData.format === "killer-ffa" || setupData.format === "doubles-multi" || setupData.format === "shift-wars-multi";

    const teamNames: [string[], string[]] | undefined = isTeam
      ? [setupData.team1.map(p => p.name), setupData.team2.map(p => p.name)]
      : undefined;

    // Uneven Teams sides can be different sizes — see scorers.tsx's
    // TeamX01Scorer/TeamCricketScorer turnOrder doc for what "full-pass"
    // actually changes. The 1v1/2v2/3v3 path signals this by relabeling
    // format itself to "uneven-teams"; Shift Wars keeps format literal
    // (its result still needs to post to /api/shift-wars/matches, not
    // /api/team-matches), so it signals the same thing via unevenTurnOrder
    // instead — see SetupData's own comment for why there are two signals.
    // Every plain team format (2v2/3v3/Doubles Event/ordinary Shift Wars)
    // leaves this undefined, so their turn order is unchanged from before
    // Uneven Teams existed.
    const teamTurnOrder: "alternate" | "full-pass" | undefined =
      (setupData.format === "uneven-teams" || setupData.unevenTurnOrder) ? "full-pass" : undefined;

    const playerNames: string[] | undefined = isKillerFfa
      ? setupData.team1.map(p => p.name)
      : undefined;

    // A team playing a game the team scorers don't do plays it side v side: each team is one "player", by its names.
    const sideBySide = isTeam && !onTeamScorer(setupData.gameType);
    const p1Name = sideBySide ? setupData.team1.map(p => p.name).join(" & ") : setupData.team1[0]?.name ?? "";
    const p2Name = sideBySide ? setupData.team2.map(p => p.name).join(" & ") : setupData.team2[0]?.name ?? "";

    // Rendered as a fixed, full-viewport portal straight into document.body —
    // NOT nested inside the app shell's <main> (which is overflow-y-auto and
    // only gets h-dvh minus its own header/padding). Nesting it there meant
    // ScorerLayout's own `height:100dvh` demanded more space than its shrunk
    // parent actually had, so `main` scrolled to reveal the overflow — the
    // exact "have to scroll mid-match" complaint. Practice mode already uses
    // this identical portal pattern for the same reason; this just brings
    // real league matches in line with it so the app behaves like a native
    // fullscreen scorer (no scrolling) the same way DartCounter/DartsMind do.
    return createPortal(
      <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "#06040e" }}>
        <SnapStateProvider key={scorerRun} initial={snapInitial}
          onChange={values => { if (!scorerLiveRef.current) return; snapValuesRef.current = values; saveInterruptedRef.current(); }}>
        <GameScorer
          p1Name={p1Name}
          p2Name={p2Name}
          gameType={setupData.gameType}
          legs={setupData.legs}
          setsToWin={setupData.setsToWin}
          legsToWinSet={setupData.legsToWinSet}
          teamNames={teamNames}
          playerNames={playerNames}
          bullUp={setupData.bullUp}
          teamTurnOrder={teamTurnOrder}
          onLiveState={setLiveScore}
          initialRecovery={scorerRecoveryState}
          onRecoveryState={(() => {
            const engine = setupData.gameType.engine;
            return engine === "X01" || engine === "Cricket" || engine === "TeamX01" || engine === "TeamCricket"
              ? setScorerRecoveryState : undefined;
          })()}
          onWin={r => {
            scorerLiveRef.current = false;
            setInterruptedMatch(null);
            setScorerRecoveryState(null);
            // Generated once, right here, before GameOverScreen's own
            // auto-submit even fires — see matchIdempotencyKeyRef's own
            // comment above and GameOverScreen's idempotencyKey prop.
            matchIdempotencyKeyRef.current = typeof crypto.randomUUID === "function"
              ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
            const completedSnapshot: CompletedMatchSnapshot = {
              version: 3,
              phase: "completed",
              setupData,
              result: r,
              stats: matchStats,
              player1Equipment,
              player2Equipment,
              idempotencyKey: matchIdempotencyKeyRef.current,
              savedAt: Date.now(),
            };
            writeMatchSnapshot(PLAY_SNAPSHOT_KEY, completedSnapshot);
            // Team games: each thrower's darts to their own Shadow (once per game; the server ignores repeats).
            if (r.throwerStats) sendTeamShadowDarts(`team:${matchIdempotencyKeyRef.current}`, setupData.gameType, r.throwerStats, [...setupData.team1, ...setupData.team2]);
            finishLiveBroadcast(r);
            setResult(r);
            setShowResultPresentation(true);
            setPhase("gameover");
          }}
          onAbandon={reset}
          onPracticeStats={s => setMatchStats(s)}
        />
        </SnapStateProvider>
      </div>,
      document.body
    );
  }

  if (phase === "gameover" && gameResult && setupData) {
    return (
      <>
        <GameOverScreen result={gameResult} data={setupData} stats={matchStats} player1Equipment={player1Equipment} player2Equipment={player2Equipment} idempotencyKey={matchIdempotencyKeyRef.current} onSaved={() => clearMatchSnapshot(PLAY_SNAPSHOT_KEY)} onBack={reset} />
        {showResultPresentation && createPortal(
          <MatchNightPresentation
            mode="result"
            sides={matchNightSides(setupData)}
            format={broadcastFormat(setupData)}
            game={setupData.gameType.name}
            stake={setupData.stake}
            stakeMode={setupData.stakeMode}
            winnerIndex={gameResult.winnerIdx}
            resultDetail={gameResult.detail}
            onContinue={() => setShowResultPresentation(false)}
          />,
          document.body,
        )}
      </>
    );
  }

  return null;
}
