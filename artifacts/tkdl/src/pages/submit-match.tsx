import { PlayOnlineCard } from "@/components/play-online-card";
import { Glow, DartboardBackdrop } from "@/components/premium/Premium";
import { WhoPlayed } from "@/components/WhoPlayed";
import {
  useListPlayers,
  useSubmitMatch,
  useGetPlayerStats,
  getGetLeaderboardQueryKey,
  getGetStatsSummaryQueryKey,
  getGetRecentActivityQueryKey,
  getListMatchesQueryKey,
  getGetPlayerStatsQueryKey,
  getGetPlayerQueryKey,
  getListPlayersQueryKey,
} from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { Swords, AlertCircle, Crown, Skull, X, Trophy, Users, Target } from "lucide-react";
import { Link } from "wouter";
import { useFeature } from "@/lib/useFeature";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { Form, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { TierBadge } from "@/components/tier-badge";
import { useSettings } from "@/hooks/use-settings";
import { useFetch } from "@/hooks/use-fetch";
import { useCurrentPlayer } from "@/context/auth";
import { apiFetchJson } from "@/lib/api-fetch";
import { FinalWhistle, type FinalWhistleReceipt } from "@/components/final-whistle";
import "./submit-v2.css";
import "@/styles/showdown.css";
import { useShowdownTeams } from "@/pages/showdown";

const TIER_COLOR: Record<string, string> = {
  Diamond:  "#38bdf8",
  Platinum: "#e2e8f0",
  Gold:     "#ffd24a",
  Silver:   "#94a3b8",
  Bronze:   "#b45309",
};

const formSchema = z.object({
  winnerId: z.coerce.number().min(1, "Select a winner"),
  loserId:  z.coerce.number().min(1, "Select a loser"),
  stake:    z.coerce.number().min(1, "Stake must be at least 1"),
  gameType: z.string().optional(),
  notes:    z.string().optional(),
}).refine(d => d.winnerId !== d.loserId, {
  message: "A player cannot play against themselves",
  path: ["loserId"],
});

type FormValues = z.infer<typeof formSchema>;

function useDoublesTeamsForSubmit() {
  const [teams, setTeams]     = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const reload = () => {
    setLoading(true);
    setError(false);
    apiFetchJson<any>("/api/seasons/current?leagueType=doubles")
      .then(season => {
        if (!season?.id) { setTeams([]); return null; }
        return apiFetchJson<any[]>(`/api/seasons/${season.id}/doubles/teams`);
      })
      .then(data => { if (Array.isArray(data)) setTeams(data); })
      .catch(() => { setTeams([]); setError(true); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { reload(); }, []);
  return { teams, loading, error, reload };
}

function useShiftWarsTeamsForSubmit() {
  const [teams, setTeams]     = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const reload = () => {
    setLoading(true);
    setError(false);
    apiFetchJson<any[]>("/api/shift-wars/teams")
      .then(data => { if (Array.isArray(data)) setTeams(data); })
      .catch(() => { setTeams([]); setError(true); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { reload(); }, []);
  return { teams, loading, error, reload };
}

// ═══════════════════════════════════════════════════════════════════════
// Shared presentational pieces — used by all four submit modes (Singles,
// Doubles, Shift Wars, ad-hoc Team) so the "pop" pass lands consistently
// everywhere instead of only on the mode that got redesigned first. Pure
// display + light interaction only; each section still owns its own
// state, validation and submit logic exactly as before.
// ═══════════════════════════════════════════════════════════════════════

/** Cursor-following tilt + light sheen on a card, mutating the DOM
 *  directly via refs (not React state) so hovering doesn't trigger a
 *  re-render of the whole grid on every pointer move. Pairs with the
 *  `.sm-tilt` class in index.css, which owns the sheen pseudo-element and
 *  reads the --mx/--my custom properties this sets. */
function useTilt<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    function onMove(e: MouseEvent) {
      const r = el!.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el!.style.setProperty("--mx", `${x * 100}%`);
      el!.style.setProperty("--my", `${y * 100}%`);
      const rx = (0.5 - y) * 8, ry = (x - 0.5) * 8;
      el!.style.transform = `perspective(700px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-2px)`;
    }
    function onLeave() { el!.style.transform = ""; }
    el.addEventListener("mousemove", onMove);
    el.addEventListener("mouseleave", onLeave);
    return () => {
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
    };
  }, []);
  return ref;
}

function gtIcon(label: string): ReactNode {
  const l = label.toLowerCase();
  if (l.includes("cricket")) {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M4 4h16v16H4z" /><path d="M4 10h16M4 16h16M10 4v16M16 4v16" /></svg>;
  }
  if (l.includes("killer")) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
        <circle cx="9" cy="10" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="10" r="1.1" fill="currentColor" stroke="none" />
        <path d="M8 16c1-1.3 2.4-2 4-2s3 .7 4 2" />
        <path d="M4 8s2-4 8-4 8 4 8 4v5c0 5-3.6 8-8 9-4.4-1-8-4-8-9V8Z" />
      </svg>
    );
  }
  if (/\dv\d/.test(l)) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" />
        <path d="M2 20c0-3 2.5-5 6-5s6 2 6 5M10 20c0-3 2.5-5 6-5s6 2 6 5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

type Side = { name: string; sub?: string } | null;

/** The winner/loser matchup strip every mode shows at the top — same
 *  beveled treatment (backed by the app's existing .pdc-card system, not a
 *  parallel one) whichever mode is active. */
function MatchupStrip({ winner, loser, winnerLabel = "Winner", loserLabel = "Loser" }: { winner: Side; loser: Side; winnerLabel?: string; loserLabel?: string }) {
  return (
    <div className="pdc-card overflow-hidden">
      <div className="grid grid-cols-[1fr_auto_1fr]">
        <div className="px-4 py-3 flex flex-col gap-1 min-w-0" style={{ borderRight: "1px solid rgba(255,255,255,0.06)", background: winner ? "radial-gradient(ellipse at top left, rgba(34,197,94,0.13), transparent 70%)" : undefined }}>
          <div className="flex items-center gap-1.5">
            <Crown className="w-3 h-3 shrink-0" style={{ color: "#22c55e" }} />
            <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "#22c55e", fontSize: "0.55rem" }}>{winnerLabel}</span>
          </div>
          {winner ? (
            <div>
              <div className="font-black uppercase leading-tight truncate" style={{ fontFamily: "Oswald, sans-serif", color: "#22c55e", fontSize: "1.1rem", textShadow: "0 0 16px rgba(34,197,94,0.4)" }}>{winner.name}</div>
              {winner.sub && <div className="text-xs font-mono" style={{ color: "rgba(34,197,94,0.65)" }}>{winner.sub}</div>}
            </div>
          ) : <div className="text-sm" style={{ color: "rgba(255,255,255,0.2)", fontStyle: "italic" }}>tap to pick ↓</div>}
        </div>
        <div className="flex items-center justify-center px-4" style={{ background: "radial-gradient(circle, rgba(255,255,255,0.04), transparent 75%)" }}>
          <div className="text-center">
            <Swords className="w-4 h-4 mx-auto mb-0.5" style={{ color: "rgba(255,255,255,0.25)" }} />
            <span className="font-black text-xs italic" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.25)" }}>VS</span>
          </div>
        </div>
        <div className="px-4 py-3 flex flex-col gap-1 min-w-0" style={{ borderLeft: "1px solid rgba(255,255,255,0.06)", background: loser ? "radial-gradient(ellipse at top right, rgba(255,0,92,0.13), transparent 70%)" : undefined }}>
          <div className="flex items-center gap-1.5 justify-end">
            <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "#ff005c", fontSize: "0.55rem" }}>{loserLabel}</span>
            <Skull className="w-3 h-3 shrink-0" style={{ color: "#ff005c" }} />
          </div>
          {loser ? (
            <div className="text-right">
              <div className="font-black uppercase leading-tight truncate" style={{ fontFamily: "Oswald, sans-serif", color: "#ff005c", fontSize: "1.1rem", textShadow: "0 0 16px rgba(255,0,92,0.4)" }}>{loser.name}</div>
              {loser.sub && <div className="text-xs font-mono" style={{ color: "rgba(255,0,92,0.65)" }}>{loser.sub}</div>}
            </div>
          ) : <div className="text-sm text-right" style={{ color: "rgba(255,255,255,0.2)", fontStyle: "italic" }}>tap to pick ↓</div>}
        </div>
      </div>
    </div>
  );
}

/** Stake presets (poker-chip style) + a custom amount field — every mode
 *  had a free-type stake input alongside its quick-picks before; this
 *  keeps that, just restyled. */
function StakeCard({ value, onChange, max, bothSelected, presets = [1, 2, 5, 10, 20] }: { value: number; onChange: (n: number) => void; max: number; bothSelected: boolean; presets?: number[] }) {
  return (
    <div className="pdc-card p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "var(--color-gold)" }}>Stake</span>
        {bothSelected && <span className="text-xs font-mono" style={{ color: "rgba(255,210,74,0.5)" }}>max {max} pts</span>}
      </div>
      <div className="flex gap-2.5 justify-between mb-3">
        {presets.map(v => (
          <button key={v} type="button" onClick={() => onChange(v)} disabled={bothSelected && v > max}
            className={`sm-chip ${value === v ? "sm-chip-active" : ""}`}>
            {v}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2.5">
        <span className="text-[0.62rem] uppercase tracking-wider" style={{ fontFamily: "var(--app-font-mono)", color: "rgba(255,255,255,0.45)" }}>Custom</span>
        <Input
          type="number" min={1} max={bothSelected ? max : 50}
          value={value || ""}
          onChange={e => onChange(parseInt(e.target.value, 10) || 0)}
          placeholder="Enter amount"
          className="sm-custom-input"
        />
      </div>
    </div>
  );
}

/** Game-type quick picks (now with icons) + free-text fallback — same
 *  dual binding as before, both write to the same value. */
function GameTypeCard({ value, onChange, options, theme = "pink" }: { value: string; onChange: (v: string) => void; options: string[]; theme?: "pink" | "green" | "blue" }) {
  return (
    <div className="pdc-card p-4">
      <span className="text-xs font-black uppercase tracking-widest block mb-2.5" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.4)" }}>Game Type</span>
      <div className="flex flex-wrap gap-2 mb-3">
        {options.map(g => (
          <button key={g} type="button" onClick={() => onChange(value === g ? "" : g)}
            className={`sm-gtchip ${value === g ? `sm-gtchip-active-${theme}` : ""}`}>
            {gtIcon(g)}{g}
          </button>
        ))}
      </div>
      <Input placeholder="Or type a custom game…" value={value} onChange={e => onChange(e.target.value)}
        style={{ background: "rgba(255,255,255,0.04)", borderColor: "rgba(255,255,255,0.1)" }} />
    </div>
  );
}

const CTA_THEME: Record<"pink" | "green" | "blue", { grad: string; glow: string; pulseClass: string }> = {
  pink:  { grad: "linear-gradient(135deg, #ff005c, #cc0049)", glow: "0 0 24px rgba(255,0,92,0.25)",  pulseClass: "sm-cta-ready-pink" },
  green: { grad: "linear-gradient(135deg, #22c55e, #15803d)", glow: "0 0 24px rgba(34,197,94,0.25)", pulseClass: "sm-cta-ready-green" },
  blue:  { grad: "linear-gradient(135deg, #0066ff, #0047b3)", glow: "0 0 24px rgba(0,102,255,0.25)", pulseClass: "sm-cta-ready-blue" },
};

const LAST_GAME_KEY = "tkdl:last-game-type";
/** The game type you last submitted on this phone, so the usual one is already picked. */
function lastGameType(): string { try { return localStorage.getItem(LAST_GAME_KEY) ?? ""; } catch { return ""; } }

function SubmitCTA({ ready, submitting, disabled, readyLabel, idleLabel = "Select winner & loser above", type = "button", onClick, theme = "pink" }: {
  ready: boolean; submitting: boolean; disabled: boolean; readyLabel: string; idleLabel?: string;
  type?: "button" | "submit"; onClick?: () => void; theme?: "pink" | "green" | "blue";
}) {
  const t = CTA_THEME[theme];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`w-full h-14 rounded-xl text-lg font-black uppercase tracking-widest transition-all hover:opacity-90 disabled:opacity-40 ${ready ? t.pulseClass : ""}`}
      style={{
        fontFamily: "Oswald, sans-serif",
        background: ready ? t.grad : "rgba(255,255,255,0.06)",
        color: ready ? "#fff" : "rgba(255,255,255,0.3)",
        border: "none", letterSpacing: "0.12em",
        boxShadow: ready ? t.glow : undefined,
      }}>
      {submitting ? (
        <span className="flex items-center justify-center gap-2">
          <div className="w-4 h-4 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#fff" }} />
          Submitting…
        </span>
      ) : ready ? (
        <span className="flex items-center justify-center gap-2"><Trophy className="w-5 h-5" />{readyLabel}</span>
      ) : idleLabel}
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// Singles-only real-data additions — Quick Rematch and the head-to-head
// panel. Both are grounded in endpoints that already exist for other
// pages (player-stats' headToHead list, /api/stats/h2h), not new
// aggregate queries, and both stay silent (render nothing) rather than
// show placeholder content when there's no real history to show.
// ═══════════════════════════════════════════════════════════════════════

function QuickRematch({ currentPlayerId, onPick }: { currentPlayerId: number; onPick: (winnerId: number, loserId: number) => void }) {
  const { data: stats } = useGetPlayerStats(currentPlayerId, {
    query: { staleTime: 60 * 1000, queryKey: getGetPlayerStatsQueryKey(currentPlayerId) },
  });
  const headToHead = ((stats as any)?.headToHead ?? []) as { opponentId: number; opponentName: string; wins: number; losses: number }[];
  const top = headToHead.slice(0, 3);
  if (top.length === 0) return null;

  return (
    <div>
      <div className="rd-lbl">Rematch<em>your usual opponents</em></div>
      <div className="rd-rm">
        {top.map(r => (
          <button key={r.opponentId} type="button" onClick={() => onPick(currentPlayerId, r.opponentId)}>
            <i>{r.opponentName.slice(0, 1).toUpperCase()}</i>
            <span><b>v {r.opponentName}</b><small>you {r.wins}–{r.losses}</small></span>
          </button>
        ))}
      </div>
    </div>
  );
}

type H2HStat = { id: number; name: string; wins: number; currentStreak: number; favoriteGameType: string | null };
type H2HData = { player1: H2HStat; player2: H2HStat; totalMatches: number };

// Overall (not h2h-scoped) recent form — same endpoint and shape the Hub's
// own sparkline reads (see hub.ts's GET /hub/form/:playerId): last 8
// results, oldest first, true = win.
function useOverallForm(playerId: number) {
  const { data } = useFetch<{ results: boolean[] }>(playerId ? `/api/hub/form/${playerId}` : null);
  return data?.results ?? [];
}

function ScoutingFormDots({ results }: { results: boolean[] }) {
  if (results.length === 0) return null;
  return (
    <div className="flex gap-[3px] items-center">
      {results.slice(-5).map((isWin, i) => (
        <span key={i} className="block rounded-full" style={{ width: 6, height: 6, background: isWin ? "#22c55e" : "#ff005c", boxShadow: isWin ? "0 0 5px rgba(34,197,94,0.7)" : undefined }} />
      ))}
    </div>
  );
}

// "Scouting Report" — the original Head-to-Head win/loss + streak panel,
// plus a quick pre-match briefing on each player independent of this
// specific pairing: their overall current form and their most-played game
// type, so you know what you're walking into before you submit. Renamed
// from the plain HeadToHeadPanel it grew out of; still keyed off the same
// /api/stats/h2h call, extended server-side with favoriteGameType, plus
// two small /api/hub/form/:playerId calls (2026-09-25).
function HeadToHeadPanel({ winnerId, loserId }: { winnerId: number; loserId: number }) {
  const { data: h2h } = useFetch<H2HData>(`/api/stats/h2h?p1=${winnerId}&p2=${loserId}`);
  const winnerForm = useOverallForm(winnerId);
  const loserForm  = useOverallForm(loserId);
  if (!h2h || !h2h.player1 || !h2h.player2) return null;

  const leader = h2h.totalMatches > 0 && h2h.player1.wins !== h2h.player2.wins
    ? (h2h.player1.wins > h2h.player2.wins ? h2h.player1 : h2h.player2)
    : null;
  const hasScoutingInfo = winnerForm.length > 0 || loserForm.length > 0 || h2h.player1.favoriteGameType || h2h.player2.favoriteGameType;
  if (h2h.totalMatches === 0 && !hasScoutingInfo) return null;

  return (
    <div className="mb-4">
      <div className="pdc-card p-4" style={{ borderColor: "rgba(255,210,74,0.25)", background: "linear-gradient(160deg, rgba(255,210,74,0.07), rgba(18,18,26,0.95) 70%)" }}>
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5">
            <Swords className="w-3 h-3" style={{ color: "var(--color-gold)" }} />
            <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "var(--color-gold)", fontSize: "0.6rem" }}>Scouting Report</span>
          </div>
          <a href={`/h2h?p1=${winnerId}&p2=${loserId}`} className="text-xs hover:underline" style={{ color: "rgba(255,255,255,0.35)" }}>View full history →</a>
        </div>

        {h2h.totalMatches > 0 && (
          <div className="flex items-center gap-4 mb-3">
            <div className="font-mono font-black rounded-lg px-3 py-1" style={{ fontSize: "1.35rem", background: "#000", boxShadow: "inset 0 2px 6px rgba(0,0,0,0.7)" }}>
              <span style={{ color: "#22c55e", textShadow: "0 0 12px rgba(34,197,94,0.6)" }}>{h2h.player1.wins}</span>
              <span style={{ color: "rgba(255,255,255,0.25)", margin: "0 4px" }}>–</span>
              <span style={{ color: "#ff005c", textShadow: "0 0 12px rgba(255,0,92,0.6)" }}>{h2h.player2.wins}</span>
            </div>
            <div className="text-xs leading-snug" style={{ color: "rgba(255,255,255,0.6)" }}>
              {leader
                ? <><b style={{ color: "#fff" }}>{leader.name}</b> leads this matchup across {h2h.totalMatches} meetings.</>
                : <>Dead even across {h2h.totalMatches} meetings.</>}
            </div>
            {(h2h.player1.currentStreak || h2h.player2.currentStreak) ? (
              <div className="ml-auto text-right flex-shrink-0">
                <div className="font-mono font-black text-sm" style={{ color: "var(--color-gold)", textShadow: "0 0 10px rgba(255,210,74,0.5)" }}>
                  {h2h.player1.currentStreak >= h2h.player2.currentStreak ? `W${h2h.player1.currentStreak}` : `W${h2h.player2.currentStreak}`}
                </div>
                <div className="text-[0.58rem] uppercase tracking-wide" style={{ color: "rgba(255,255,255,0.3)" }}>current run</div>
              </div>
            ) : null}
          </div>
        )}

        {hasScoutingInfo && (
          <div className={`grid grid-cols-2 gap-3 ${h2h.totalMatches > 0 ? "pt-3 border-t" : ""}`} style={{ borderColor: "rgba(255,255,255,0.08)" }}>
            {[{ name: h2h.player1.name, form: winnerForm, favoriteGameType: h2h.player1.favoriteGameType },
              { name: h2h.player2.name, form: loserForm, favoriteGameType: h2h.player2.favoriteGameType }].map((p, i) => (
              <div key={i} className="min-w-0">
                <div className="text-xs font-bold truncate mb-1" style={{ color: "rgba(255,255,255,0.7)" }}>{p.name}</div>
                <div className="flex items-center gap-2 flex-wrap">
                  <ScoutingFormDots results={p.form} />
                  {p.favoriteGameType && (
                    <span className="text-[0.62rem] uppercase tracking-wide" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>
                      usually plays <span style={{ color: "var(--color-gold)" }}>{p.favoriteGameType}</span>
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Ad-hoc Team Match's and the Singles grid's player cards get a small
 *  "YOU" tag (from the same useCurrentPlayer() the Hub uses) and a
 *  recentForm dot-row (the same field the Hub's sparkline reads) — both
 *  real per-player data already returned by /api/players, not added here. */
function FormDots({ form }: { form?: ("W" | "L")[] }) {
  if (!form || form.length === 0) return null;
  return (
    <div className="flex gap-[3px] items-center">
      {form.slice(-8).map((r, i) => (
        <span key={i} className="block rounded-full" style={{ width: 6, height: 6, background: r === "W" ? "#22c55e" : "#ff005c", boxShadow: r === "W" ? "0 0 5px rgba(34,197,94,0.7)" : undefined }} />
      ))}
    </div>
  );
}

/** Ad-hoc Team Match — reached via the "Turn this into a Team Match" toggle
 *  inside Singles. Any grouping of 1-6 players per side (2v2, 3v3, or uneven
 *  like 2v1), using each player's own existing points/Elo — not a shared
 *  team pot like the Doubles Event or Shift Wars. Posts to /api/team-matches,
 *  whose wager math pools what the losing side pays in (stake × loser count)
 *  and splits it evenly across the winning side, so uneven teams stay
 *  zero-sum instead of manufacturing points (see that route for the full
 *  explanation). The preview below mirrors that exact split so what's shown
 *  before submitting always matches what actually happens. */
function TeamModeSubmitSection({ onExit }: { onExit: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: players, isLoading: isLoadingPlayers } = useListPlayers();
  const currentPlayer = useCurrentPlayer();
  const activePlayers = players?.filter(p => p.isActive && p.status !== "ELIMINATED") ?? [];

  const [side, setSide]           = useState<"winner" | "loser">("winner");
  const [winnerIds, setWinnerIds] = useState<number[]>([]);
  const [loserIds, setLoserIds]   = useState<number[]>([]);
  const [stake, setStake]         = useState("5");
  const [gameType, setGameType]   = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<FinalWhistleReceipt | null>(null);

  const involved = [...winnerIds, ...loserIds];
  const involvedPlayers = activePlayers.filter(p => involved.includes(p.id));
  const loserPlayers = activePlayers.filter(p => loserIds.includes(p.id));
  const stakeN = parseInt(stake) || 0;
  const bothSelected = winnerIds.length > 0 && loserIds.length > 0;

  // Mirrors the backend's lib/wager-pot.ts computeWagerShares exactly: the
  // pot is stake * the LARGER of the two team sizes (not always loserCount —
  // this used to silently understate the real stake whenever winners
  // outnumbered losers, e.g. 3 winners vs 1 loser at stake=10 showed a pot
  // of 10 and a flat -10 for the lone loser, when the backend actually pools
  // 30 and charges that whole pot to the one loser), and that pot is split
  // evenly across EACH side independently — winners split it one way,
  // losers split it the other way — not "losers each pay a flat stake."
  // Equal team sizes, including a plain 1v1, reduce to a flat ±stake either
  // way since both splits divide the same pot by the same count.
  const split = (total: number, count: number) =>
    Array.from({ length: count }, (_, i) => Math.floor(total / count) + (i < total % count ? 1 : 0));
  const pot = stakeN * Math.max(winnerIds.length, loserIds.length);
  const winnerShares = split(pot, winnerIds.length);
  const loserShares = split(pot, loserIds.length);
  const unevenTeams = winnerIds.length !== loserIds.length && bothSelected;

  // Only the LOSING side's balance is ever actually at risk (winners only
  // ever gain — see routes/team-matches.ts's pre-check, which validates
  // computeWagerShares' loserShares against each loser's own points and
  // never looks at winner balances at all). The old code took Math.min()
  // across BOTH sides, so a winner with a low balance could cap — or even
  // zero out — the max stake for a match that was really still well within
  // what the losing side could afford. Start from the loser-only, team-size-
  // scaled bound, then walk it down against the exact same split() used
  // above so the ±1 remainder (which always lands on the lowest-index
  // loser) can never let the UI offer a stake the backend would reject.
  const biggerSide = Math.max(winnerIds.length, loserIds.length, 1);
  let maxStake = loserPlayers.length > 0
    ? Math.max(0, Math.min(...loserPlayers.map(p => Math.floor((p.points * loserIds.length) / biggerSide))))
    : 25;
  if (loserPlayers.length > 0) {
    while (maxStake > 0 && loserPlayers.some((p, i) => split(maxStake * biggerSide, loserIds.length)[i] > p.points)) {
      maxStake--;
    }
  }

  function nameOf(id: number) { return activePlayers.find(p => p.id === id)?.name ?? "?"; }

  function togglePlayer(id: number) {
    if (winnerIds.includes(id)) { setWinnerIds(w => w.filter(x => x !== id)); return; }
    if (loserIds.includes(id))  { setLoserIds(l => l.filter(x => x !== id)); return; }
    if (side === "winner") setWinnerIds(w => [...w, id]);
    else setLoserIds(l => [...l, id]);
  }

  async function onSubmit() {
    if (!bothSelected) return;
    if (stakeN < 1) {
      toast({ title: "Invalid Stake", description: "Stake must be at least 1 point", variant: "destructive" });
      return;
    }
    if (stakeN > maxStake) {
      toast({ title: "Stake Too High", description: `Maximum stake is ${maxStake} points — a losing player's balance is the limit`, variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const storedTeamGameType = !gameType ? "team_501" : gameType.toLowerCase() === "killer" ? "multi_killer" : `team_${gameType.toLowerCase().replaceAll(" ", "_")}`;
      const res = await fetch("/api/team-matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ winnerIds, loserIds, stake: stakeN, gameType: storedTeamGameType }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const data = await res.json() as any;
      const payoutDesc = unevenTeams
        ? `${winnerIds.map((id, i) => `${nameOf(id)} +${winnerShares[i]}`).join(", ")} · ${loserIds.map((id, i) => `${nameOf(id)} -${loserShares[i]}`).join(", ")}`
        : `${winnerIds.map(nameOf).join(" & ")} def. ${loserIds.map(nameOf).join(" & ")} — ±${stakeN} pts`;
      toast({ title: "Team Match Recorded ✓", description: payoutDesc });
      const rankFor = (id: number) => data.rankChanges?.[id] ?? {};
      setReceipt({
        matchKey: `league-${data.match.id}`,
        competition: unevenTeams ? `${winnerIds.length}v${loserIds.length} Team Match` : "Team Match",
        gameType: gameType || "501",
        winnerName: winnerIds.map(nameOf).join(" & "), loserName: loserIds.map(nameOf).join(" & "), stake: stakeN,
        participants: [
          ...winnerIds.map((id, index) => {
            const player = activePlayers.find(p => p.id === id)!;
            const share = data.winnerShares?.find((row: any) => row.id === id)?.share ?? winnerShares[index] ?? stakeN;
            const rank = rankFor(id);
            return { id, name: player.name, result: "win" as const, pointsBefore: player.points, pointsAfter: player.points + share, eloBefore: player.elo, eloAfter: player.elo + Number(data.eloChange ?? 0), rank: rank.newRank, rankChange: rank.rankChange, record: `${(player.seasonWins ?? 0) + 1}W–${player.seasonLosses ?? 0}L` };
          }),
          ...loserIds.map((id, index) => {
            const player = activePlayers.find(p => p.id === id)!;
            const owed = data.loserShares?.find((row: any) => row.id === id)?.owed ?? loserShares[index] ?? stakeN;
            const rank = rankFor(id), after = Math.max(0, player.points - owed);
            return { id, name: player.name, result: "loss" as const, pointsBefore: player.points, pointsAfter: after, eloBefore: player.elo, eloAfter: Math.max(800, player.elo - Number(data.eloChange ?? 0)), rank: rank.newRank, rankChange: rank.rankChange, record: `${player.seasonWins ?? 0}W–${(player.seasonLosses ?? 0) + 1}L`, eliminated: data.eliminations?.includes(id) || after === 0 };
          }),
        ],
      });
      const involvedIds = [...winnerIds, ...loserIds];
      setWinnerIds([]); setLoserIds([]); setStake("5"); setGameType(""); setSide("winner");
      queryClient.invalidateQueries({ queryKey: getGetLeaderboardQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetStatsSummaryQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetRecentActivityQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListMatchesQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListPlayersQueryKey() });
      for (const id of involvedIds) {
        queryClient.invalidateQueries({ queryKey: getGetPlayerStatsQueryKey(id) });
        queryClient.invalidateQueries({ queryKey: getGetPlayerQueryKey(id) });
      }
    } catch (e: any) {
      toast({ title: "Error", description: e.message ?? "Unexpected error", variant: "destructive" });
    }
    setSubmitting(false);
  }

  return (
    <div className="space-y-5">
      {receipt && <FinalWhistle receipt={receipt} onClose={() => setReceipt(null)} />}
      {/* Exit back to 1v1 */}
      <button type="button" onClick={onExit}
        className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide hover:opacity-80"
        style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.4)" }}>
        <X className="w-3.5 h-3.5" /> Back to 1v1
      </button>

      {/* Roster strip */}
      <div className="pdc-card overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_1fr]">
          <div className="px-4 py-3 flex flex-col gap-1.5 min-w-0" style={{ borderRight: "1px solid rgba(255,255,255,0.06)", background: winnerIds.length ? "rgba(34,197,94,0.05)" : undefined }}>
            <div className="flex items-center gap-1.5">
              <Crown className="w-3 h-3 shrink-0" style={{ color: "#22c55e" }} />
              <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "#22c55e", fontSize: "0.55rem" }}>Winning Team</span>
            </div>
            {winnerIds.length > 0 ? winnerIds.map(id => (
              <div key={id} className="flex items-center gap-1 text-sm font-bold" style={{ color: "#22c55e" }}>
                {nameOf(id)}
                <button type="button" onClick={() => setWinnerIds(w => w.filter(x => x !== id))} style={{ color: "rgba(34,197,94,0.5)" }}><X className="w-3 h-3" /></button>
              </div>
            )) : <div className="text-sm" style={{ color: "rgba(255,255,255,0.2)", fontStyle: "italic" }}>tap players ↓</div>}
          </div>
          <div className="flex items-center justify-center px-4" style={{ background: "rgba(255,255,255,0.02)" }}>
            <div className="text-center">
              <Swords className="w-4 h-4 mx-auto mb-0.5" style={{ color: "rgba(255,255,255,0.2)" }} />
              <span className="font-black text-xs italic" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.2)" }}>VS</span>
            </div>
          </div>
          <div className="px-4 py-3 flex flex-col gap-1.5 min-w-0" style={{ borderLeft: "1px solid rgba(255,255,255,0.06)", background: loserIds.length ? "rgba(255,0,92,0.05)" : undefined }}>
            <div className="flex items-center gap-1.5 justify-end">
              <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "#ff005c", fontSize: "0.55rem" }}>Losing Team</span>
              <Skull className="w-3 h-3 shrink-0" style={{ color: "#ff005c" }} />
            </div>
            {loserIds.length > 0 ? loserIds.map(id => (
              <div key={id} className="flex items-center justify-end gap-1 text-sm font-bold" style={{ color: "#ff005c" }}>
                <button type="button" onClick={() => setLoserIds(l => l.filter(x => x !== id))} style={{ color: "rgba(255,0,92,0.5)" }}><X className="w-3 h-3" /></button>
                {nameOf(id)}
              </div>
            )) : <div className="text-sm text-right" style={{ color: "rgba(255,255,255,0.2)", fontStyle: "italic" }}>tap players ↓</div>}
          </div>
        </div>
      </div>

      {/* Side selector — which roster tapping a player adds to */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
        <button type="button" onClick={() => setSide("winner")}
          className="flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-black uppercase tracking-wide transition-all"
          style={{ fontFamily: "Oswald, sans-serif", background: side === "winner" ? "rgba(34,197,94,0.15)" : "transparent", color: side === "winner" ? "#22c55e" : "rgba(255,255,255,0.35)" }}>
          <Crown className="w-3.5 h-3.5" /> Adding to Winners
        </button>
        <button type="button" onClick={() => setSide("loser")}
          className="flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-black uppercase tracking-wide transition-all"
          style={{ fontFamily: "Oswald, sans-serif", background: side === "loser" ? "rgba(255,0,92,0.15)" : "transparent", color: side === "loser" ? "#ff005c" : "rgba(255,255,255,0.35)" }}>
          <Skull className="w-3.5 h-3.5" /> Adding to Losers
        </button>
      </div>

      {/* Player grid */}
      {isLoadingPlayers ? (
        <div className="flex justify-center py-10">
          <div className="w-8 h-8 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#0066ff" }} />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {activePlayers.map(p => (
            <TeamModePlayerCard key={p.id} player={p} isYou={!!currentPlayer && p.id === currentPlayer.playerId}
              isWinner={winnerIds.includes(p.id)} isLoser={loserIds.includes(p.id)} disabled={submitting}
              onClick={() => togglePlayer(p.id)} />
          ))}
        </div>
      )}

      {/* Payout preview — mirrors the backend's pot-split exactly, so uneven
          teams (2v1, 3v2…) show the real per-player share before submitting
          instead of assuming a flat ±stake that would now be wrong. */}
      {bothSelected && stakeN > 0 && (
        <div className="pdc-card p-4">
          <span className="text-xs font-black uppercase tracking-widest block mb-2" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.4)" }}>
            Payout Preview
          </span>
          {unevenTeams ? (
            <div className="space-y-1.5">
              <div className="text-xs mb-1" style={{ color: "rgba(255,255,255,0.4)" }}>
                Uneven teams ({winnerIds.length}v{loserIds.length}) — stake × the larger side pools a pot of <strong style={{ color: "#ffd24a" }}>{pot}</strong>, split evenly across each side:
              </div>
              {winnerIds.map((id, i) => (
                <div key={id} className="flex justify-between text-sm font-mono" style={{ color: "#22c55e" }}>
                  <span>{nameOf(id)}</span><span>+{winnerShares[i]}</span>
                </div>
              ))}
              {loserIds.map((id, i) => (
                <div key={id} className="flex justify-between text-sm font-mono" style={{ color: "#ff005c" }}>
                  <span>{nameOf(id)}</span><span>-{loserShares[i]}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
              Even teams — every winner gets <span style={{ color: "#22c55e" }}>+{stakeN}</span>, every loser pays <span style={{ color: "#ff005c" }}>-{stakeN}</span>.
            </div>
          )}
        </div>
      )}

      <StakeCard value={stakeN} onChange={v => setStake(String(v))} max={maxStake} bothSelected={involvedPlayers.length > 0} />
      <GameTypeCard value={gameType} onChange={setGameType} options={["Team 501", "Team Cricket", "2v2", "3v3"]} theme="blue" />

      <SubmitCTA
        type="button" onClick={onSubmit} theme="blue"
        submitting={submitting} disabled={submitting || !bothSelected || maxStake === 0}
        ready={bothSelected} readyLabel={`Confirm: ${winnerIds.map(nameOf).join(" & ")} def. ${loserIds.map(nameOf).join(" & ")}`}
        idleLabel="Add at least one player to each team"
      />
    </div>
  );
}

function TeamModePlayerCard({ player: p, isYou, isWinner, isLoser, disabled, onClick }: {
  player: any; isYou: boolean; isWinner: boolean; isLoser: boolean; disabled: boolean; onClick: () => void;
}) {
  const ref = useTilt<HTMLButtonElement>();
  return (
    <button ref={ref} type="button" onClick={onClick} disabled={disabled}
      className="sm-tilt relative rounded-xl overflow-hidden text-left transition-all duration-150 focus:outline-none px-3 py-2.5"
      style={{
        background: isWinner ? "rgba(34,197,94,0.1)" : isLoser ? "rgba(255,0,92,0.1)" : "rgba(255,255,255,0.03)",
        border: isWinner ? "1px solid rgba(34,197,94,0.5)" : isLoser ? "1px solid rgba(255,0,92,0.5)" : "1px solid rgba(255,255,255,0.07)",
        boxShadow: isWinner ? "0 0 16px rgba(34,197,94,0.15)" : isLoser ? "0 0 16px rgba(255,0,92,0.15)" : undefined,
      }}>
      {isYou && (
        <span className="absolute top-1.5 left-1.5 text-[0.5rem] font-black uppercase tracking-wide rounded px-1.5 py-0.5"
          style={{ fontFamily: "Oswald, sans-serif", color: "#1a1508", background: "linear-gradient(160deg, #ffe08a, #e8ab00)" }}>You</span>
      )}
      <div className="font-black uppercase truncate mt-3.5" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.85rem", color: isWinner ? "#22c55e" : isLoser ? "#ff005c" : "rgba(255,255,255,0.85)" }}>
        {p.name}
      </div>
      <div className="flex items-center justify-between mt-0.5">
        <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>{p.points}pts</span>
        <FormDots form={(p as any).recentForm} />
      </div>
    </button>
  );
}

/** Shift Wars — the 3 fixed department teams. Same
 *  "Team A beat Team B, stake X" submission shape as the Doubles Event, but points
 *  only (no Elo/tier), and teams are a permanent admin-managed roster rather than a
 *  season's random draw — so there's no season lookup or elimination concept here. */
function ShiftWarsSubmitSection() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { teams, loading, error, reload } = useShiftWarsTeamsForSubmit();

  const [winnerTeamId, setWinnerTeamId] = useState<number | null>(null);
  const [loserTeamId, setLoserTeamId]   = useState<number | null>(null);
  const [stake, setStake]         = useState("5");
  const [gameType, setGameType]   = useState("");
  const [whoPlayed, setWhoPlayed] = useState<Record<number, number[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<FinalWhistleReceipt | null>(null);

  const winner = teams.find((t: any) => t.id === winnerTeamId) ?? null;
  const loser  = teams.find((t: any) => t.id === loserTeamId)  ?? null;
  const bothSelected = !!winner && !!loser && winner.id !== loser.id;
  const picks = (id?: number) => (id == null ? [] : whoPlayed[id] ?? []);
  const picksReady = bothSelected && picks(winner?.id).length > 0 && picks(loser?.id).length > 0;
  const maxStake = winner && loser ? Math.min(winner.points, loser.points) : 25;
  const stakeN   = parseInt(stake) || 0;

  function handleCardClick(teamId: number) {
    if (winnerTeamId === teamId) { setWinnerTeamId(null); return; }
    if (loserTeamId === teamId)  { setLoserTeamId(null); return; }
    if (winnerTeamId === null) { setWinnerTeamId(teamId); return; }
    if (loserTeamId === null)  { setLoserTeamId(teamId); return; }
    setWinnerTeamId(teamId);
    setLoserTeamId(null);
  }

  async function onSubmit() {
    if (!bothSelected || !winner || !loser) return;
    if (!picksReady) {
      toast({ title: "Who played?", description: "Pick at least one player for each team", variant: "destructive" });
      return;
    }
    if (stakeN < 1) {
      toast({ title: "Invalid Stake", description: "Stake must be at least 1 point", variant: "destructive" });
      return;
    }
    if (stakeN > maxStake) {
      toast({ title: "Stake Too High", description: `Maximum stake is ${maxStake} points for this matchup`, variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/shift-wars/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ winnerTeamId: winner.id, loserTeamId: loser.id, winnerPlayerIds: picks(winner.id), loserPlayerIds: picks(loser.id), stake: stakeN, gameType: gameType || undefined }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const data = await res.json() as any;
      toast({ title: "Shift Wars Match Recorded ✓", description: `${winner.name} def. ${loser.name} — ±${stakeN} pts` });
      setReceipt({ matchKey:`shift-${data.match.id}`, competition:"Shift Wars", gameType:gameType || "501", winnerName:winner.name, loserName:loser.name, stake:stakeN, participants:[
        { id:winner.id, name:winner.name, result:"win", pointsBefore:winner.points, pointsAfter:winner.points + stakeN, rank:data.newWinnerTeamRank, rankChange:data.winnerTeamRankChange, record:`${winner.wins + 1}W–${winner.losses}L` },
        { id:loser.id, name:loser.name, result:"loss", pointsBefore:loser.points, pointsAfter:Math.max(0,loser.points-stakeN), rank:data.newLoserTeamRank, rankChange:data.loserTeamRankChange, record:`${loser.wins}W–${loser.losses + 1}L` },
      ] });
      setWinnerTeamId(null); setLoserTeamId(null); setStake("5"); setGameType(""); setWhoPlayed({});
      qc.invalidateQueries({ queryKey: ["leaderboard-shiftwars"] });
      reload();
    } catch (e: any) {
      toast({ title: "Error", description: e.message ?? "Unexpected error", variant: "destructive" });
    }
    setSubmitting(false);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <div className="w-8 h-8 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#22c55e" }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="pdc-card pm-empty px-6 py-12 text-center text-sm" style={{ color: "#ff7b9d", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem" }}>
        <span>Couldn’t load Shift Wars teams. The server may still be waking — try again in a moment.</span>
        <button
          onClick={() => void reload()}
          style={{ padding: "0.5rem 1.25rem", borderRadius: "0.75rem", fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", background: "rgba(255,0,92,0.1)", border: "1px solid rgba(255,0,92,0.3)", color: "#ff005c", cursor: "pointer" }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (teams.length === 0) {
    return (
      <div className="pdc-card pm-empty px-6 py-16 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
        No Shift Wars teams yet — ask an admin to set them up first.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {receipt && <FinalWhistle receipt={receipt} onClose={() => setReceipt(null)} />}
      <TeamResultDesk
        teams={teams.map((t: any) => ({ id: t.id, name: t.name, points: t.points, players: (t.players ?? []).filter((p: any) => p?.id != null) }))}
        winnerId={winnerTeamId} loserId={loserTeamId} onTeam={handleCardClick}
        picks={picks} setPicks={(id, ids) => setWhoPlayed(prev => ({ ...prev, [id]: ids }))}
        stake={stakeN} setStake={v => setStake(String(v))} maxStake={maxStake} gameType={gameType} setGameType={setGameType}
        submitting={submitting} ready={picksReady && !!winner && !!loser} onSubmit={onSubmit} accent="#16a34a" kind="department" />
    </div>
  );
}

function ShiftWarsTeamCard({ team: t, isWinner, isLoser, isOther, disabled, onClick }: {
  team: any; isWinner: boolean; isLoser: boolean; isOther: boolean; disabled: boolean; onClick: () => void;
}) {
  const ref = useTilt<HTMLButtonElement>();
  return (
    <button ref={ref} type="button" onClick={onClick} disabled={disabled}
      className="sm-tilt relative rounded-xl overflow-hidden text-left transition-all duration-150 focus:outline-none"
      style={{
        background: isWinner ? "rgba(34,197,94,0.1)" : isLoser ? "rgba(255,0,92,0.1)" : "rgba(255,255,255,0.03)",
        border: isWinner ? "1px solid rgba(34,197,94,0.5)" : isLoser ? "1px solid rgba(255,0,92,0.5)" : "1px solid rgba(255,255,255,0.07)",
        boxShadow: isWinner ? "0 0 16px rgba(34,197,94,0.15)" : isLoser ? "0 0 16px rgba(255,0,92,0.15)" : undefined,
        opacity: isOther ? 0.4 : 1,
        transform: (isWinner || isLoser) ? "scale(1.02)" : undefined,
      }}>
      <div className="h-0.5 w-full" style={{ background: isWinner ? "#22c55e" : isLoser ? "#ff005c" : "rgba(34,197,94,0.4)" }} />
      {isWinner && <div className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "#22c55e" }}><Crown className="w-3 h-3" style={{ color: "#000" }} /></div>}
      {isLoser  && <div className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "#ff005c" }}><Skull className="w-3 h-3" style={{ color: "#fff" }} /></div>}
      <div className="p-3 pt-2">
        <div className="font-black uppercase leading-tight pr-8 mb-2" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.95rem", color: isWinner ? "#22c55e" : isLoser ? "#ff005c" : "rgba(255,255,255,0.85)" }}>
          {t.name}
        </div>
        <div className="flex items-baseline gap-2 mb-2">
          <span className="font-black tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.35rem", color: "#22c55e" }}>{t.points}</span>
          <span className="text-xs font-bold" style={{ color: "rgba(34,197,94,0.5)", fontFamily: "Oswald, sans-serif" }}>pts</span>
        </div>
        <div className="flex items-center justify-between text-xs font-mono">
          <span style={{ color: "#22c55e" }}>{t.wins}W</span>
          <span style={{ color: "#ff005c" }}>{t.losses}L</span>
        </div>
      </div>
    </button>
  );
}


// ── Result Desk for team results (Doubles Event, Shift Wars) ────────────────────
type DeskTeam = { id: number; name: string; points: number; players: { id: number; name: string }[] };
function TeamResultDesk({ teams, winnerId, loserId, onTeam, picks, setPicks, stake, setStake, maxStake, gameType, setGameType,
  submitting, ready, onSubmit, accent, kind }: {
  teams: DeskTeam[]; winnerId: number | null; loserId: number | null; onTeam: (id: number) => void;
  picks: (id?: number) => number[]; setPicks: (id: number, ids: number[]) => void;
  stake: number; setStake: (n: number) => void; maxStake: number; gameType: string; setGameType: (v: string) => void;
  submitting: boolean; ready: boolean; onSubmit: () => void; accent: string; kind: "pairing" | "department";
}) {
  const winner = teams.find(t => t.id === winnerId) ?? null;
  const loser = teams.find(t => t.id === loserId) ?? null;
  const both = !!winner && !!loser && winner.id !== loser.id;
  const [otherOpen, setOtherOpen] = useState(false);
  const games = ["501", "Cricket", "301", "Killer"];
  const gameColors: Record<string, [string, string]> = { "501": ["rgba(255,0,92,.35)", "rgba(255,0,92,.7)"], Cricket: ["rgba(34,197,94,.3)", "rgba(34,197,94,.7)"],
    "301": ["rgba(0,102,255,.35)", "rgba(0,102,255,.7)"], Killer: ["rgba(255,210,74,.28)", "rgba(255,210,74,.7)"] };
  const toggle = (team: DeskTeam, pid: number) => { const cur = picks(team.id); setPicks(team.id, cur.includes(pid) ? cur.filter(x => x !== pid) : [...cur, pid]); };
  const side = (team: DeskTeam | null, w: boolean) => (
    <div className={`rd-side rdt-side ${w ? "wn" : "ls"} ${team ? "" : "empty"}`}>
      <div className={w ? "rd-tagw" : "rd-tagl"}>{w ? "WINNER" : "LOSER"}</div>
      <div className="rdt-faces">{team ? team.players.map(p => <i key={p.id}>{p.name[0]?.toUpperCase()}</i>) : <i className="e">?</i>}</div>
      <b>{team?.name ?? (w || winner ? "Tap below" : "")}</b>
      <small>{team ? `${team.points} pts` : w ? "Who won?" : winner ? "Who did they beat?" : ""}</small>
      {team && <div className="rdt-who">{team.players.map(p => (
        <button type="button" key={p.id} className={picks(team.id).includes(p.id) ? "on" : ""} onClick={() => toggle(team, p.id)}>{p.name}</button>
      ))}</div>}
    </div>
  );
  const missingPicks = both && (picks(winner!.id).length === 0 || picks(loser!.id).length === 0);
  return (
    <div className="space-y-5">
      <div className="rd-plate rdt-plate">{side(winner, true)}<div className="rd-def"><span>DEF.</span></div>{side(loser, false)}</div>
      {both && <p className="rd-nudge" style={{ marginTop: -8 }}>Tick everyone who threw for each {kind}.</p>}

      {!both && (
        <div>
          <div className="rd-lbl">{kind === "pairing" ? "Pairings" : "Departments"}<em>table order</em></div>
          {teams.map((t, i) => {
            const isW = t.id === winnerId, isL = t.id === loserId;
            return (
              <button type="button" key={t.id} className={`rdt-card ${isW ? "w" : isL ? "l" : ""}`} disabled={submitting}
                style={{ ["--c" as string]: isW ? "#ffd24a" : isL ? "#ff5c8a" : "#9cc6ff" }} onClick={() => onTeam(t.id)}>
                {(isW || isL) && <span className="tag">{isW ? "WON" : "LOST"}</span>}
                <span className="pos">{i + 1}</span>
                <span className="m"><b>{t.name}</b><small>{t.players.map(p => p.name).join(" · ")}</small></span>
                <span className="p">{t.points}<small>PTS</small></span>
              </button>
            );
          })}
        </div>
      )}

      {both && (<>
        <div className="rd-plate-acts rdt-acts">
          <button type="button" onClick={() => { onTeam(winner!.id); }}>Change teams</button>
        </div>
        <div className="rd-swing">
          <div><small>{winner!.name}</small><b className="rd-g">{winner!.points + stake}</b> <span>{winner!.points} → <span className="rd-g">+{stake}</span></span></div>
          <div><small>{loser!.name}</small><b className="rd-r">{Math.max(0, loser!.points - stake)}</b> <span>{loser!.points - stake <= 0 ? <span className="rd-r">☠ eliminated</span> : <>{loser!.points} → <span className="rd-r">−{stake}</span></>}</span></div>
        </div>
        {maxStake === 0 && <div className="rd-warn"><AlertCircle className="w-3.5 h-3.5 shrink-0" /> One team is on 0 pts, so this match can't be played for points.</div>}
        <div>
          <div className="rd-lbl">Points on the line<em>max {maxStake}</em></div>
          <div className="rd-stake">
            <button type="button" className="btn" aria-label="Less" onClick={() => setStake(Math.max(1, stake - 1))}>−</button>
            <div className="v">{stake}</div>
            <button type="button" className="btn" aria-label="More" onClick={() => setStake(Math.min(Math.max(1, maxStake), stake + 1))}>+</button>
            <div className="q">{[1, 3, 5, 10].filter(v => v <= maxStake).map(v => <button type="button" key={v} className={stake === v ? "on" : ""} onClick={() => setStake(v)}>{v}</button>)}</div>
          </div>
        </div>
        <div>
          <div className="rd-lbl">What did you play?</div>
          <div className="rd-games">
            {games.map(g => {
              const on = gameType === g;
              return (
                <button type="button" key={g} className={`rd-gm ${on ? "on" : ""}`} style={{ ["--c1" as string]: gameColors[g][0], ["--c2" as string]: gameColors[g][1] }}
                  onClick={() => { setGameType(on ? "" : g); setOtherOpen(false); }}>
                  <span className={`n ${g.length > 4 ? "s" : ""}`}>{g}</span>
                </button>
              );
            })}
            <button type="button" className={`rd-gm ${!!gameType && !games.includes(gameType) ? "on" : ""}`} style={{ ["--c1" as string]: "rgba(168,85,247,.32)", ["--c2" as string]: "rgba(168,85,247,.7)" }}
              onClick={() => { setOtherOpen(true); if (games.includes(gameType)) setGameType(""); }}>
              <span className="n s"><span style={{ display: "block" }}>Other</span><span style={{ display: "block" }}>game</span></span>
              <span className="d">Type it in</span>
            </button>
          </div>
          {(otherOpen || (!!gameType && !games.includes(gameType))) && (
            <input className="rd-input mt-2" autoFocus={otherOpen} placeholder="Type the game, e.g. 701" value={gameType} onChange={e => setGameType(e.target.value)} />
          )}
        </div>
      </>)}

      <div className="rd-cta-space" />
      <button type="button" className={`rd-cta ${ready && maxStake > 0 && stake <= maxStake ? "go" : ""}`}
        style={ready && maxStake > 0 && stake <= maxStake ? { background: `linear-gradient(180deg, ${accent}, ${accent}cc)`, borderColor: accent, color: "#fff", boxShadow: `0 0 30px ${accent}88, 0 12px 26px rgba(0,0,0,.5)` } : undefined}
        disabled={!ready || submitting || maxStake === 0 || stake > maxStake} onClick={onSubmit}>
        {submitting ? "Saving…" : !winner ? `Tap the winning ${kind}` : !loser ? "Pick who they beat" : missingPicks ? "Tick who played" : <>✓ Confirm result</>}
      </button>
    </div>
  );
}

function DoublesSubmitSection() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { teams, loading, error, reload } = useDoublesTeamsForSubmit();

  const [winnerTeamId, setWinnerTeamId] = useState<number | null>(null);
  const [loserTeamId, setLoserTeamId]   = useState<number | null>(null);
  const [stake, setStake]         = useState("5");
  const [gameType, setGameType]   = useState("");
  const [whoPlayed, setWhoPlayed] = useState<Record<number, number[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<FinalWhistleReceipt | null>(null);

  const activeTeams = teams.filter((t: any) => !t.isEliminated);
  const winner = activeTeams.find((t: any) => t.id === winnerTeamId) ?? null;
  const loser  = activeTeams.find((t: any) => t.id === loserTeamId)  ?? null;
  const bothSelected = !!winner && !!loser && winner.id !== loser.id;
  const picks = (id?: number) => (id == null ? [] : whoPlayed[id] ?? []);
  const picksReady = bothSelected && picks(winner?.id).length > 0 && picks(loser?.id).length > 0;
  const maxStake = winner && loser ? Math.min(winner.points, loser.points) : 25;
  const stakeN   = parseInt(stake) || 0;

  function handleCardClick(teamId: number) {
    if (winnerTeamId === teamId) { setWinnerTeamId(null); return; }
    if (loserTeamId === teamId)  { setLoserTeamId(null); return; }
    if (winnerTeamId === null) { setWinnerTeamId(teamId); return; }
    if (loserTeamId === null)  { setLoserTeamId(teamId); return; }
    setWinnerTeamId(teamId);
    setLoserTeamId(null);
  }

  async function onSubmit() {
    if (!bothSelected || !winner || !loser) return;
    if (!picksReady) {
      toast({ title: "Who played?", description: "Pick at least one player for each team", variant: "destructive" });
      return;
    }
    if (stakeN < 1) {
      toast({ title: "Invalid Stake", description: "Stake must be at least 1 point", variant: "destructive" });
      return;
    }
    if (stakeN > maxStake) {
      toast({ title: "Stake Too High", description: `Maximum stake is ${maxStake} points for this matchup`, variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/doubles/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ winnerTeamId: winner.id, loserTeamId: loser.id, winnerPlayerIds: picks(winner.id), loserPlayerIds: picks(loser.id), stake: stakeN, gameType: gameType || undefined }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const data = await res.json() as any;
      toast({ title: "Doubles Match Recorded ✓", description: `${winner.teamName} def. ${loser.teamName} — ±${stakeN} pts` });
      const eloChange=Number(data.eloChange ?? 0);
      setReceipt({ matchKey:`doubles-${data.match.id}`, competition:"Doubles Event", gameType:gameType || "501", winnerName:winner.teamName, loserName:loser.teamName, stake:stakeN, participants:[
        { id:winner.id, name:winner.teamName, result:"win", pointsBefore:winner.points, pointsAfter:winner.points + stakeN, eloBefore:winner.elo, eloAfter:winner.elo + eloChange, rank:data.newWinnerTeamRank, rankChange:data.winnerTeamRankChange, record:`${winner.wins + 1}W–${winner.losses}L` },
        { id:loser.id, name:loser.teamName, result:"loss", pointsBefore:loser.points, pointsAfter:Math.max(0,loser.points-stakeN), eloBefore:loser.elo, eloAfter:Math.max(800,loser.elo-eloChange), rank:data.newLoserTeamRank, rankChange:data.loserTeamRankChange, record:`${loser.wins}W–${loser.losses + 1}L`, eliminated:Boolean(data.loserEliminated) },
      ] });
      setWinnerTeamId(null); setLoserTeamId(null); setStake("5"); setGameType(""); setWhoPlayed({});
      qc.invalidateQueries({ queryKey: ["leaderboard-doubles"] });
      reload();
    } catch (e: any) {
      toast({ title: "Error", description: e.message ?? "Unexpected error", variant: "destructive" });
    }
    setSubmitting(false);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <div className="w-8 h-8 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#0066ff" }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="pdc-card pm-empty px-6 py-12 text-center text-sm" style={{ color: "#ff7b9d", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem" }}>
        <span>Couldn’t load the Doubles draw. The server may still be waking — try again in a moment.</span>
        <button
          onClick={() => void reload()}
          style={{ padding: "0.5rem 1.25rem", borderRadius: "0.75rem", fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", background: "rgba(0,102,255,0.1)", border: "1px solid rgba(0,102,255,0.3)", color: "#0066ff", cursor: "pointer" }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (activeTeams.length === 0) {
    return (
      <div className="pdc-card pm-empty px-6 py-16 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
        Doubles draw pending — submissions will unlock automatically when the new season teams are ready.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {receipt && <FinalWhistle receipt={receipt} onClose={() => setReceipt(null)} />}
      <TeamResultDesk
        teams={activeTeams.map((t: any) => ({ id: t.id, name: t.teamName, points: t.points, players: (t.players ?? []).filter((p: any) => p?.id != null) }))}
        winnerId={winnerTeamId} loserId={loserTeamId} onTeam={handleCardClick}
        picks={picks} setPicks={(id, ids) => setWhoPlayed(prev => ({ ...prev, [id]: ids }))}
        stake={stakeN} setStake={v => setStake(String(v))} maxStake={maxStake} gameType={gameType} setGameType={setGameType}
        submitting={submitting} ready={picksReady && !!winner && !!loser} onSubmit={onSubmit} accent="#0066ff" kind="pairing" />
    </div>
  );
}

function DoublesTeamCard({ team: t, isWinner, isLoser, isOther, disabled, onClick }: {
  team: any; isWinner: boolean; isLoser: boolean; isOther: boolean; disabled: boolean; onClick: () => void;
}) {
  const ref = useTilt<HTMLButtonElement>();
  return (
    <button ref={ref} type="button" onClick={onClick} disabled={disabled}
      className="sm-tilt relative rounded-xl overflow-hidden text-left transition-all duration-150 focus:outline-none"
      style={{
        background: isWinner ? "rgba(34,197,94,0.1)" : isLoser ? "rgba(255,0,92,0.1)" : "rgba(255,255,255,0.03)",
        border: isWinner ? "1px solid rgba(34,197,94,0.5)" : isLoser ? "1px solid rgba(255,0,92,0.5)" : "1px solid rgba(255,255,255,0.07)",
        boxShadow: isWinner ? "0 0 16px rgba(34,197,94,0.15)" : isLoser ? "0 0 16px rgba(255,0,92,0.15)" : undefined,
        opacity: isOther ? 0.4 : 1,
        transform: (isWinner || isLoser) ? "scale(1.02)" : undefined,
      }}>
      <div className="h-0.5 w-full" style={{ background: isWinner ? "#22c55e" : isLoser ? "#ff005c" : "rgba(0,102,255,0.4)" }} />
      {isWinner && <div className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "#22c55e" }}><Crown className="w-3 h-3" style={{ color: "#000" }} /></div>}
      {isLoser  && <div className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "#ff005c" }}><Skull className="w-3 h-3" style={{ color: "#fff" }} /></div>}
      {!isWinner && !isLoser && <div className="absolute top-2 right-2"><TierBadge tier={t.tier} /></div>}
      <div className="p-3 pt-2">
        <div className="font-black uppercase leading-tight pr-8 mb-2" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.95rem", color: isWinner ? "#22c55e" : isLoser ? "#ff005c" : "rgba(255,255,255,0.85)" }}>
          {t.teamName}
        </div>
        <div className="flex items-baseline gap-2 mb-2">
          <span className="font-black tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.35rem", color: "#0066ff" }}>{t.points}</span>
          <span className="text-xs font-bold" style={{ color: "rgba(0,102,255,0.5)", fontFamily: "Oswald, sans-serif" }}>pts</span>
          <span className="text-xs font-mono ml-auto" style={{ color: "rgba(0,102,255,0.6)" }}>{t.elo}</span>
        </div>
        <div className="flex items-center justify-between text-xs font-mono">
          <span style={{ color: "#22c55e" }}>{t.wins}W</span>
          <span style={{ color: "#ff005c" }}>{t.losses}L</span>
        </div>
      </div>
    </button>
  );
}

/** Compact pick chip: avatar, name and Elo. Three to a row so the whole league fits without scrolling. */
// ── Result Desk game cards ─────────────────────────────────────────────────
// The value saved is the same typed name as before ("501", "Cricket"...), so stats and achievements read it as they always have.
const DESK_GAMES: { value: string; big: string; small?: boolean; c1: string; c2: string }[] = [
  { value: "501", big: "501", c1: "rgba(255,0,92,.35)", c2: "rgba(255,0,92,.7)" },
  { value: "Cricket", big: "Cricket", small: true, c1: "rgba(34,197,94,.3)", c2: "rgba(34,197,94,.7)" },
  { value: "301", big: "301", c1: "rgba(0,102,255,.35)", c2: "rgba(0,102,255,.7)" },
  { value: "3 Darts", big: "3 Darts", small: true, c1: "rgba(255,122,26,.32)", c2: "rgba(255,122,26,.75)" },
  { value: "Around the World", big: "Around|the World", small: true, c1: "rgba(34,211,238,.28)", c2: "rgba(34,211,238,.7)" },
  { value: "Gauntlet", big: "Gauntlet", small: true, c1: "rgba(168,85,247,.32)", c2: "rgba(168,85,247,.7)" },
];
const deskKey = (v: string) => {
  const n = v.toLowerCase().replace(/[^a-z0-9]/g, "");
  const map: Record<string, string> = { "501": "501", "501doubleout": "501", "301": "301", "301doubleout": "301", cricket: "Cricket", "3darts": "3 Darts", threedarts: "3 Darts",
    aroundtheworld: "Around the World", gauntlet: "Gauntlet", thegauntlet: "Gauntlet" };
  return map[n] ?? null;
};
const avatarSrc = (p?: { id: number; avatarUpdatedAt?: string | null } | null) =>
  p?.avatarUpdatedAt ? `/api/players/${p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}` : null;

type DeskMode = "singles" | "doubles" | "shiftwars" | "showdown";
/** Singles: "not in the same place? play it online" (pre-picks whoever you chose that isn't you). */
function SubmitOnlineLink({ winnerId, loserId, players }: { winnerId?: number; loserId?: number; players: { id: number; name: string }[] }) {
  const me = useCurrentPlayer();
  const ids = [winnerId, loserId].map(Number).filter(n => n > 0 && n !== me?.playerId);
  const opp = players.find(p => p.id === ids[0]);
  return <PlayOnlineCard opp={opp?.id} oppName={opp?.name} title={opp ? `Not with ${opp.name}? Play it online` : undefined} />;
}

/** Showdown: one player from each team, who won, and the game. Separate from league points. */
function ShowdownSubmitSection({ pair, sd, games }: { pair: string | null; sd: ReturnType<typeof useShowdownTeams>; games: typeof DESK_GAMES }) {
  const { toast } = useToast();
  const [init, setInit] = useState(() => (pair ?? "").split("-").map(Number).filter(n => n > 0));
  const [selA, setSelA] = useState<number | null>(null);
  const [selB, setSelB] = useState<number | null>(null);
  const [winner, setWinner] = useState<number | null>(null);
  const [gameType, setGameType] = useState("");
  const [busy, setBusy] = useState(false);
  const d = sd.data;
  useEffect(() => {
    if (!d?.teams || !init.length) return;
    for (const id of init) { const t = sd.teamOf.get(id); if (t === "a") setSelA(id); if (t === "b") setSelB(id); }
    setInit([]); // only the first time, from the Showdown page's Result button
  }, [d, init, sd.teamOf]);
  if (!d?.teams || !d.captains) return <div className="pdc-card px-6 py-12 text-center text-sm" style={{ color: "rgba(255,255,255,.4)" }}>Loading the Showdown teams…</div>;
  const name = (id: number | null) => [...d.teams!.a, ...d.teams!.b].find(p => p.id === id)?.name ?? "";
  const ready = selA != null && selB != null && winner != null && !!gameType;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const r = await fetch("/api/showdown/games", { method: "POST", credentials: "include", headers: { "content-type": "application/json" },
        body: JSON.stringify({ winnerId: winner, loserId: winner === selA ? selB : selA, gameType }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((body as { error?: string }).error ?? "Couldn't save it");
      const sc = (body as { showdown: { score: { a: number; b: number } } }).showdown.score;
      toast({ title: "Showdown game saved ✓", description: `${name(winner)} wins it for Team ${d.captains![sd.teamOf.get(winner!)!].name.split(" ")[0]}. It's ${sc.a}–${sc.b}.` });
      setSelA(null); setSelB(null); setWinner(null); setGameType("");
      void sd.reload();
    } catch (e) { toast({ title: "Couldn't save", description: (e as Error).message, variant: "destructive" }); }
    setBusy(false);
  };
  const col = (t: "a" | "b") => (
    <div className={`sd-col ${t}`}>
      <div className="sd-kick" style={{ fontSize: 9, padding: "4px 2px", color: t === "a" ? "#ff7aa8" : "#7fd6ff" }}>Team {d.captains![t].name.split(" ")[0]}</div>
      {d.teams![t].map(p => {
        const sel = (t === "a" ? selA : selB) === p.id;
        return (
          <button key={p.id} type="button" className="sd-p"
            style={{ width: "100%", background: sel ? (t === "a" ? "rgba(255,0,92,.18)" : "rgba(0,180,255,.16)") : "none", border: 0, borderRadius: 10, color: "#fff", textAlign: "left" }}
            onClick={() => { (t === "a" ? setSelA : setSelB)(sel ? null : p.id); setWinner(null); }}>
            <div className="av">{p.name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase()}</div>
            <div className="n">{p.name}<small>{`${p.w} W · ${p.l} L`}</small></div>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="space-y-5 sd">
      <div className="sd-ros">{col("a")}{col("b")}</div>
      {selA != null && selB != null && (
        <div>
          <div className="rd-lbl">Who won?</div>
          <div className="sd-sub-pick">
            {[selA, selB].map((id, i) => (
              <button key={id} type="button" className={`sd-pc ${winner === id ? "sel" : ""}`} style={i === 1 && winner === id ? { borderColor: "#00b4ff", background: "rgba(0,180,255,.14)", boxShadow: "0 0 16px rgba(0,180,255,.3)" } : undefined}
                onClick={() => setWinner(id)}><b style={{ fontSize: 16 }}>{name(id)}</b><small>{winner === id ? "WINNER" : "TAP IF THEY WON"}</small></button>
            ))}
          </div>
        </div>
      )}
      <div>
        <div className="rd-lbl">What did you play?<em>you two choose</em></div>
        <div className="rd-games">
          {games.map(g => {
            const on = gameType === g.value;
            return (
              <button type="button" key={g.value} className={`rd-gm ${on ? "on" : ""}`} style={{ ["--c1" as string]: g.c1, ["--c2" as string]: g.c2 }} onClick={() => setGameType(on ? "" : g.value)}>
                <span className={`n ${g.small ? "s" : ""}`}>{g.big.split("|").map((t, k) => <span key={k} style={{ display: "block" }}>{t}</span>)}</span>
              </button>
            );
          })}
        </div>
        <input className="rd-input mt-2" placeholder="Or type the game, e.g. Killer" value={games.some(g => g.value === gameType) ? "" : gameType} onChange={e => setGameType(e.target.value)} />
      </div>
      <SubmitCTA ready={ready} submitting={busy} disabled={!ready || busy} onClick={submit} readyLabel="Save Showdown game" idleLabel="Pick the winner and the game" />
    </div>
  );
}

function DeskHeader({ mode, setMode, doubles, shiftWars, showdown, sub }: { mode: DeskMode; setMode: (m: DeskMode) => void; doubles: boolean; shiftWars: boolean; showdown: boolean; sub: string }) {
  const month = new Date().toLocaleString("en-GB", { month: "long" });
  return (
    <div className="space-y-3">
      <div className="rd-strap"><div className="l"><b />RESULT DESK</div><div className="r">{month}<em>{mode === "singles" ? "Singles" : mode === "doubles" ? "Doubles" : mode === "showdown" ? "Showdown" : "Shift Wars"}</em></div></div>
      {(doubles || shiftWars || showdown) && (
        <div className="rd-modes">
          <button type="button" className={mode === "singles" ? "on pink" : ""} onClick={() => setMode("singles")}>Singles</button>
          {doubles && <button type="button" className={mode === "doubles" ? "on blue" : ""} onClick={() => setMode("doubles")}>Doubles</button>}
          {shiftWars && <button type="button" className={mode === "shiftwars" ? "on green" : ""} onClick={() => setMode("shiftwars")}>Shift Wars</button>}
          {showdown && <button type="button" className={mode === "showdown" ? "on sdm" : ""} onClick={() => setMode("showdown")}>Showdown</button>}
        </div>
      )}
      <h1 className="rd-h1">Who<br /><span>won?</span></h1>
      <p className="rd-sub">{sub}</p>
    </div>
  );
}

/** Results entered here carry no darts, so 180s, checkouts and averages are lost. Point people at the live scorer. */
function ScorerNudge({ compact = false }: { compact?: boolean }) {
  const target = useFeature("league_target"), gaffer = useFeature("gaffer");
  const challenges = target || gaffer;
  if (compact) return <Link href="/play" className="rd-nudge">Scored it live? <b>Use the scorer</b> next time so your 180s, checkouts and averages{challenges ? " (and challenges)" : ""} count too.</Link>;
  return (
    <Link href="/play" className="flex items-center gap-3 rounded-xl px-3.5 py-3"
      style={{ background: "rgba(34,197,94,0.07)", border: "1px solid rgba(34,197,94,0.28)" }}>
      <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0" style={{ background: "rgba(34,197,94,0.14)", color: "#4ade80" }}><Target className="w-4 h-4" /></span>
      <span className="text-xs leading-snug" style={{ color: "rgba(255,255,255,0.75)" }}>
        <b style={{ color: "#4ade80" }}>Play it on the TKDL scorer next time.</b>{" "}
        A result entered here has no darts, so 180s, checkouts and averages{challenges ? ", and this month's League Target and Gaffer challenges," : ""} miss out.
      </span>
    </Link>
  );
}

export default function SubmitMatch() {
  const { data: appSettings } = useSettings();
  const doublesEventEnabled = appSettings?.doubles_event_enabled ?? true;
  const shiftWarsEnabled = appSettings?.shift_wars_enabled ?? false;
  const showdownPair = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("showdown") : null;
  const showdown = useShowdownTeams();
  const showdownLive = !!showdown.data?.live;
  const [mode, setModeState] = useState<DeskMode>(showdownPair ? "showdown" : "singles");
  const setMode = (m: DeskMode) => setModeState(
    m === "doubles" && !doublesEventEnabled ? "singles" :
    m === "shiftwars" && !shiftWarsEnabled ? "singles" : m
  );
  // Ad-hoc team matches (2v2, 3v3, or uneven like 2v1) live inside the Singles
  // tab as a toggle rather than a separate top-level mode — it's the same
  // "any grouping of players, own points/Elo" match as a 1v1, just with more
  // than one player per side.
  const [teamMode, setTeamMode] = useState(false);
  const { data: players, isLoading: isLoadingPlayers } = useListPlayers();
  const submitMutation = useSubmitMatch();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const currentPlayer = useCurrentPlayer();
  const [receipt, setReceipt] = useState<FinalWhistleReceipt | null>(null);

  useEffect(() => {
    if (mode === "doubles" && !doublesEventEnabled) setModeState("singles");
    if (mode === "shiftwars" && !shiftWarsEnabled) setModeState("singles");
    if (mode === "showdown" && showdown.data && !showdownLive) setModeState("singles");
  }, [doublesEventEnabled, shiftWarsEnabled, mode, showdown.data, showdownLive]);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { winnerId: 0, loserId: 0, stake: 5, gameType: lastGameType(), notes: "" },
  });

  const winnerId = form.watch("winnerId");
  const loserId  = form.watch("loserId");
  const stake    = Number(form.watch("stake"));

  const activePlayers = players?.filter(p => p.isActive && p.status !== "ELIMINATED") ?? [];

  // You first, then the table order (points, then name) so the chips read like the standings.
  const pickOrder = [...activePlayers].sort((a, b) =>
    Number(b.id === currentPlayer?.playerId) - Number(a.id === currentPlayer?.playerId) || (b.points ?? 0) - (a.points ?? 0) || String(a.name).localeCompare(String(b.name)));
  const winner = activePlayers.find(p => p.id === Number(winnerId)) ?? null;
  const loser  = activePlayers.find(p => p.id === Number(loserId))  ?? null;

  const winnerPts = winner?.points ?? null;
  const loserPts  = loser?.points  ?? null;

  const maxStake = winnerPts !== null && loserPts !== null
    ? Math.min(winnerPts, loserPts)
    : 25;

  const bothSelected = winnerId > 0 && loserId > 0 && winnerId !== loserId;

  // Result Desk: player grid folds away once both are picked; "Other game" shows a text box.
  const [pickOpen, setPickOpen] = useState(false);
  const [otherOpen, setOtherOpen] = useState(false);
  const gameType = form.watch("gameType") ?? "";
  const gauntletOn = useFeature("gauntlet");
  const { data: gameCounts } = useQuery<Record<string, number>>({
    queryKey: ["game-counts", currentPlayer?.playerId],
    queryFn: () => apiFetchJson<Record<string, number>>(`/api/players/${currentPlayer!.playerId}/game-counts`).catch(() => ({})),
    enabled: !!currentPlayer?.playerId, staleTime: 10 * 60 * 1000,
  });
  const deskPlayed: Record<string, number> = {};
  for (const [raw, n] of Object.entries(gameCounts ?? {}) as [string, number][]) { const k = deskKey(raw); if (k) deskPlayed[k] = (deskPlayed[k] ?? 0) + n; }
  const deskGames = DESK_GAMES.filter(g => g.value !== "Gauntlet" || gauntletOn)
    .sort((a, b) => (deskPlayed[b.value] ?? 0) - (deskPlayed[a.value] ?? 0) || DESK_GAMES.indexOf(a) - DESK_GAMES.indexOf(b));

  function handleCardClick(playerId: number) {
    const currentWinner = Number(form.getValues("winnerId"));
    const currentLoser  = Number(form.getValues("loserId"));

    if (currentWinner === playerId) {
      form.setValue("winnerId", 0);
      return;
    }
    if (currentLoser === playerId) {
      form.setValue("loserId", 0);
      return;
    }
    if (currentWinner === 0) {
      form.setValue("winnerId", playerId);
      return;
    }
    if (currentLoser === 0) {
      form.setValue("loserId", playerId);
      return;
    }
    form.setValue("winnerId", playerId);
    form.setValue("loserId", 0);
  }

  function onSubmit(values: FormValues) {
    // Validate stake against maxStake
    if (values.stake > maxStake) {
      toast({
        title: "Stake Too High",
        description: `Maximum stake is ${maxStake} points for this match`,
        variant: "destructive",
      });
      return;
    }

    submitMutation.mutate(
      { data: { winnerId: values.winnerId, loserId: values.loserId, stake: values.stake, gameType: values.gameType || undefined, notes: values.notes } },
      {
        onSuccess: (data: any) => {
          toast({
            title: "Match Recorded ✓",
            description: `${data.winnerName} def. ${data.loserName} — ±${values.stake} pts`,
          });
          const selectedWinner = activePlayers.find(player => player.id === values.winnerId);
          const selectedLoser = activePlayers.find(player => player.id === values.loserId);
          if (selectedWinner && selectedLoser) setReceipt({
            matchKey:`league-${data.id}`, competition:"Singles League", gameType:values.gameType || "501", winnerName:data.winnerName, loserName:data.loserName, stake:values.stake,
            participants:[
              { id:selectedWinner.id, name:selectedWinner.name, result:"win", pointsBefore:selectedWinner.points, pointsAfter:data.newWinnerPoints ?? selectedWinner.points + values.stake, eloBefore:selectedWinner.elo, eloAfter:selectedWinner.elo + Number(data.eloChange ?? 0), rank:data.newWinnerRank, rankChange:data.winnerRankChange, record:`${(selectedWinner.seasonWins ?? 0)+1}W–${selectedWinner.seasonLosses ?? 0}L` },
              { id:selectedLoser.id, name:selectedLoser.name, result:"loss", pointsBefore:selectedLoser.points, pointsAfter:data.newLoserPoints ?? Math.max(0,selectedLoser.points-values.stake), eloBefore:selectedLoser.elo, eloAfter:Math.max(800,selectedLoser.elo-Number(data.eloChange ?? 0)), rank:data.newLoserRank, rankChange:data.loserRankChange, record:`${selectedLoser.seasonWins ?? 0}W–${(selectedLoser.seasonLosses ?? 0)+1}L`, eliminated:Boolean(data.loserEliminated) },
            ],
          });
          try { if (values.gameType) localStorage.setItem(LAST_GAME_KEY, values.gameType); } catch { /* fine */ }
          form.reset({ winnerId: 0, loserId: 0, stake: 5, gameType: lastGameType(), notes: "" });
          queryClient.invalidateQueries({ queryKey: getGetLeaderboardQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetStatsSummaryQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetRecentActivityQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListMatchesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListPlayersQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetPlayerStatsQueryKey(values.winnerId) });
          queryClient.invalidateQueries({ queryKey: getGetPlayerStatsQueryKey(values.loserId) });
          queryClient.invalidateQueries({ queryKey: getGetPlayerQueryKey(values.winnerId) });
          queryClient.invalidateQueries({ queryKey: getGetPlayerQueryKey(values.loserId) });
        },
        onError: (error: any) => {
          toast({ title: "Error", description: error.message ?? "Unexpected error", variant: "destructive" });
        },
      }
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5 pb-8">
      {receipt && <FinalWhistle receipt={receipt} onClose={() => setReceipt(null)} />}
      <DeskHeader mode={mode} setMode={setMode} doubles={doublesEventEnabled} shiftWars={shiftWarsEnabled} showdown={showdownLive}
        sub={mode === "singles" && teamMode
          ? "Tap players to build each team. Any size, even uneven (2v1, 3v2). Tap again to remove."
          : mode === "singles" ? "Tap the winner first, then who they beat."
          : mode === "showdown" ? "Pick one player from each team, then who won. Doesn't touch league points."
          : "Tap the winning team, then the team they beat."} />

      {mode !== "singles" && <ScorerNudge compact />}
      {mode === "doubles" && <DoublesSubmitSection />}
      {mode === "shiftwars" && <ShiftWarsSubmitSection />}
      {mode === "showdown" && <ShowdownSubmitSection pair={showdownPair} sd={showdown} games={DESK_GAMES} />}

      {mode === "singles" && (teamMode ? (
        <TeamModeSubmitSection onExit={() => setTeamMode(false)} />
      ) : (
      <>
      <SubmitOnlineLink winnerId={form.watch("winnerId")} loserId={form.watch("loserId")} players={activePlayers} />
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">

          {/* The result plate: winner v loser. Tap it to change the players once both are picked. */}
          <div className={`rd-plate ${bothSelected ? "acts" : ""}`}>
            <div className={`rd-side ${winner ? "" : "empty"}`}>
              <div className="rd-tagw">WINNER</div>
              <div className={`rd-ring ${winner ? "w" : "e"}`}>{winner ? (avatarSrc(winner) ? <img src={avatarSrc(winner)!} alt="" /> : winner.name[0]?.toUpperCase()) : "?"}</div>
              <b>{winner?.name ?? "Tap below"}</b><small>{winner ? `${winner.points} pts${winner.id === currentPlayer?.playerId ? " · you" : ""}` : "Who won?"}</small>
            </div>
            <div className="rd-def"><span>DEF.</span></div>
            <div className={`rd-side ${loser ? "" : "empty"}`}>
              <div className="rd-tagl">LOSER</div>
              <div className={`rd-ring ${loser ? "l" : "e"}`}>{loser ? (avatarSrc(loser) ? <img src={avatarSrc(loser)!} alt="" /> : loser.name[0]?.toUpperCase()) : "?"}</div>
              <b>{loser?.name ?? (winner ? "Tap below" : "")}</b><small>{loser ? `${loser.points} pts${loser.id === currentPlayer?.playerId ? " · you" : ""}` : winner ? "Who did they beat?" : ""}</small>
            </div>
            {bothSelected && (
              <div className="rd-plate-acts">
                <button type="button" onClick={() => { form.setValue("winnerId", Number(loserId)); form.setValue("loserId", Number(winnerId)); }}>⇄ Swap</button>
                <button type="button" onClick={() => setPickOpen(o => !o)}>{pickOpen ? "Done" : "Change"}</button>
              </div>
            )}
          </div>

          {(!bothSelected || pickOpen) && (<>
            {currentPlayer && !bothSelected && <QuickRematch currentPlayerId={currentPlayer.playerId} onPick={(w, l) => { form.setValue("winnerId", w); form.setValue("loserId", l); setPickOpen(false); }} />}
            <div>
              <div className="rd-lbl">Players<em>table order</em></div>
              {isLoadingPlayers ? (
                <div className="flex justify-center py-10">
                  <div className="w-8 h-8 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#22c55e" }} />
                </div>
              ) : (
                <div className="rd-grid">
                  {pickOrder.map(p => {
                    const isW = Number(winnerId) === p.id, isL = Number(loserId) === p.id;
                    const src = avatarSrc(p as any);
                    return (
                      <button type="button" key={p.id} className={`rd-pl ${isW ? "w" : isL ? "l" : ""}`} disabled={submitMutation.isPending}
                        onClick={() => { const wasBoth = bothSelected; handleCardClick(p.id); if (!wasBoth && Number(form.getValues("winnerId")) > 0 && Number(form.getValues("loserId")) > 0) setPickOpen(false); }}>
                        {(isW || isL) && <span className="badge">{isW ? "WON" : "LOST"}</span>}
                        <span className="a" style={{ ["--t" as string]: p.elo >= 1250 ? "#e4e9f5" : p.elo >= 1100 ? "#ffd24a" : p.elo >= 950 ? "#c0c8d8" : "#cd7f32" }}>{src ? <img src={src} alt="" /> : p.name[0]?.toUpperCase()}</span>
                        <b>{p.name}</b><small>{p.points} pts{currentPlayer && p.id === currentPlayer.playerId ? " · you" : ""}</small>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {!bothSelected && (
              <button type="button" className="rd-team" onClick={() => setTeamMode(true)}><Users className="w-4 h-4" /> Team match (2v2, 3v3, uneven)</button>
            )}
          </>)}

          {/* Validation errors */}
          {form.formState.errors.winnerId && (
            <p className="text-xs flex items-center gap-1" style={{ color: "#ff005c" }}>
              <AlertCircle className="w-3 h-3" /> {form.formState.errors.winnerId.message}
            </p>
          )}
          {form.formState.errors.loserId && (
            <p className="text-xs flex items-center gap-1" style={{ color: "#ff005c" }}>
              <AlertCircle className="w-3 h-3" /> {form.formState.errors.loserId.message}
            </p>
          )}

          {bothSelected && winnerPts !== null && loserPts !== null && (<>
            {/* What the result does to both players' points */}
            <div>
              <div className="rd-swing">
                <div><small>{winner?.name}</small><b className="rd-g">{winnerPts + stake}</b> <span>{winnerPts} → <span className="rd-g">+{stake}</span></span></div>
                <div><small>{loser?.name}</small><b className="rd-r">{Math.max(0, loserPts - stake)}</b> <span>{loserPts - stake <= 0 ? <span className="rd-r">☠ eliminated</span> : <>{loserPts} → <span className="rd-r">−{stake}</span></>}</span></div>
              </div>
              {maxStake === 0 && <div className="rd-warn"><AlertCircle className="w-3.5 h-3.5 shrink-0" /> One player is on 0 pts, so this match can't be played for points.</div>}
            </div>

            <HeadToHeadPanel winnerId={Number(winnerId)} loserId={Number(loserId)} />

            {/* Stake */}
            <div>
              <div className="rd-lbl">Points on the line<em>max {maxStake}</em></div>
              <div className="rd-stake">
                <button type="button" className="btn" aria-label="Less" onClick={() => form.setValue("stake", Math.max(1, stake - 1))}>−</button>
                <div className="v">{stake}</div>
                <button type="button" className="btn" aria-label="More" onClick={() => form.setValue("stake", Math.min(Math.max(1, maxStake), stake + 1))}>+</button>
                <div className="q">
                  {[1, 3, 5, 10].filter(v => v <= maxStake).map(v => (
                    <button type="button" key={v} className={stake === v ? "on" : ""} onClick={() => form.setValue("stake", v)}>{v}</button>
                  ))}
                </div>
              </div>
              {stake > maxStake && maxStake > 0 && <p className="text-xs mt-1.5" style={{ color: "#ff7a9c" }}>Max stake for this match is {maxStake}.</p>}
            </div>

            {/* Game */}
            <div>
              <div className="rd-lbl">What did you play?<em>{Object.keys(deskPlayed).length ? "your usual first" : "tap one"}</em></div>
              <div className="rd-games">
                {deskGames.map(g => {
                  const on = deskKey(gameType) === g.value;
                  return (
                    <button type="button" key={g.value} className={`rd-gm ${on ? "on" : ""}`} style={{ ["--c1" as string]: g.c1, ["--c2" as string]: g.c2 }}
                      onClick={() => { form.setValue("gameType", on ? "" : g.value); setOtherOpen(false); }}>
                      <span className={`n ${g.small ? "s" : ""}`}>{g.big.split("|").map((t, k) => <span key={k} style={{ display: "block" }}>{t}</span>)}</span>
                      <span className="d">{deskPlayed[g.value] ? `Played ${deskPlayed[g.value]}` : "Not played yet"}</span>
                    </button>
                  );
                })}
              </div>
              {(otherOpen || (!!gameType && !deskKey(gameType))) ? (
                <input className="rd-input mt-2" autoFocus={otherOpen} placeholder="Type the game, e.g. Killer" value={gameType} onChange={e => form.setValue("gameType", e.target.value)} />
              ) : (
                <button type="button" className="rd-team mt-2" style={{ borderColor: "rgba(255,255,255,.18)", color: "#bdb7d2", height: 40 }} onClick={() => { setOtherOpen(true); form.setValue("gameType", ""); }}>+ Other game</button>
              )}
            </div>

            <input className="rd-input" placeholder="Add a note (optional)" value={form.watch("notes") ?? ""} onChange={e => form.setValue("notes", e.target.value)} />
            <ScorerNudge compact />
          </>)}

          <div className="rd-cta-space" />
          <button type="submit" className={`rd-cta ${bothSelected && maxStake > 0 && stake <= maxStake ? "go" : ""}`}
            disabled={!bothSelected || submitMutation.isPending || maxStake === 0 || stake > maxStake}>
            {submitMutation.isPending ? "Saving…" : !winner ? "Tap the winner" : !loser ? "Pick who they beat" : <>✓ Confirm result</>}
          </button>

        </form>
      </Form>
      </>
      ))}
    </div>
  );
}
