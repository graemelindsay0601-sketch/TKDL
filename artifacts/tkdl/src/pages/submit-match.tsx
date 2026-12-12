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
import { useQueryClient } from "@tanstack/react-query";
import { Swords, AlertCircle, Crown, Skull, X, Trophy, Users, Target, Building2, Zap } from "lucide-react";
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
    <div className="mb-5">
      <div className="flex items-center gap-1.5 mb-2.5 ml-0.5">
        <Zap className="w-3 h-3" style={{ color: "var(--color-gold)" }} />
        <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.4)", fontSize: "0.62rem" }}>
          Quick rematch — your most-played opponents
        </span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {top.map(r => (
          <button key={r.opponentId} type="button" onClick={() => onPick(currentPlayerId, r.opponentId)}
            className="pdc-card flex-shrink-0 flex items-center gap-2.5 px-3.5 py-2 hover:opacity-90 transition-opacity"
            style={{ borderRadius: 14 }}>
            <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 font-black text-xs"
              style={{ fontFamily: "Oswald, sans-serif", background: "radial-gradient(circle at 32% 28%, #3a2f10, #1a1508 70%)", border: "1px solid rgba(255,210,74,0.4)", color: "var(--color-gold)" }}>
              {r.opponentName.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase()}
            </div>
            <div className="text-left">
              <div className="text-sm font-semibold whitespace-nowrap" style={{ color: "rgba(255,255,255,0.9)" }}>vs {r.opponentName}</div>
              <div className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
                you <span style={{ color: "#22c55e" }}>{r.wins}W</span> <span style={{ color: "#ff005c" }}>{r.losses}L</span>
              </div>
            </div>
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
      <MatchupStrip
        winner={winner ? { name: winner.name, sub: `${winner.points}pts` } : null}
        loser={loser ? { name: loser.name, sub: `${loser.points}pts` } : null}
      />

      {/* Team grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {teams.map((t: any) => (
          <ShiftWarsTeamCard key={t.id} team={t} isWinner={winnerTeamId === t.id} isLoser={loserTeamId === t.id}
            isOther={winnerTeamId !== t.id && loserTeamId !== t.id && bothSelected} disabled={submitting}
            onClick={() => handleCardClick(t.id)} />
        ))}
      </div>

      {bothSelected && winner && loser && (
        <div className="pdc-card px-4 py-3 flex items-center justify-between" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>
            {winner.name} <span style={{ color: "#22c55e" }}>{winner.points} → {stakeN > 0 ? winner.points + stakeN : winner.points}</span>
          </span>
          <span className="text-xs text-right" style={{ color: "rgba(255,255,255,0.35)" }}>
            {loser.name} <span style={{ color: "#ff005c" }}>{loser.points} → {stakeN > 0 ? Math.max(0, loser.points - stakeN) : loser.points}</span>
          </span>
        </div>
      )}

      {bothSelected && winner && loser && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <WhoPlayed label={`${winner.name} · won`} color="#22c55e" roster={(winner.players ?? []).filter((p: any) => p?.id != null)}
            value={picks(winner.id)} onChange={ids => setWhoPlayed(prev => ({ ...prev, [winner.id]: ids }))} />
          <WhoPlayed label={`${loser.name} · lost`} color="#ff005c" roster={(loser.players ?? []).filter((p: any) => p?.id != null)}
            value={picks(loser.id)} onChange={ids => setWhoPlayed(prev => ({ ...prev, [loser.id]: ids }))} />
        </div>
      )}

      <StakeCard value={stakeN} onChange={v => setStake(String(v))} max={maxStake} bothSelected={bothSelected} />
      <GameTypeCard value={gameType} onChange={setGameType} options={["501", "301", "Cricket", "Killer"]} theme="green" />

      <SubmitCTA
        type="button" onClick={onSubmit} theme="green"
        submitting={submitting} disabled={submitting || !picksReady || maxStake === 0}
        ready={picksReady && !!winner && !!loser} readyLabel={`Confirm: ${winner?.name} def. ${loser?.name}`}
        idleLabel={bothSelected ? "Pick who played for each team" : "Select winning & losing team above"}
      />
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
      <MatchupStrip
        winner={winner ? { name: winner.teamName, sub: `${winner.points}pts · ${winner.elo} ELO` } : null}
        loser={loser ? { name: loser.teamName, sub: `${loser.points}pts · ${loser.elo} ELO` } : null}
      />

      {/* Team grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {activeTeams.map((t: any) => (
          <DoublesTeamCard key={t.id} team={t} isWinner={winnerTeamId === t.id} isLoser={loserTeamId === t.id}
            isOther={winnerTeamId !== t.id && loserTeamId !== t.id && bothSelected} disabled={submitting}
            onClick={() => handleCardClick(t.id)} />
        ))}
      </div>

      {bothSelected && winner && loser && (
        <div className="pdc-card px-4 py-3 flex items-center justify-between" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>
            {winner.teamName} <span style={{ color: "#22c55e" }}>{winner.points} → {stakeN > 0 ? winner.points + stakeN : winner.points}</span>
          </span>
          <span className="text-xs text-right" style={{ color: "rgba(255,255,255,0.35)" }}>
            {loser.teamName} <span style={{ color: "#ff005c" }}>{loser.points} → {stakeN > 0 ? Math.max(0, loser.points - stakeN) : loser.points}</span>
            {stakeN > 0 && loser.points - stakeN <= 0 && <span style={{ color: "#ff005c" }}> ☠</span>}
          </span>
        </div>
      )}

      {bothSelected && winner && loser && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <WhoPlayed label={`${winner.teamName} · won`} color="#22c55e" roster={(winner.players ?? []).filter((p: any) => p?.id != null)}
            value={picks(winner.id)} onChange={ids => setWhoPlayed(prev => ({ ...prev, [winner.id]: ids }))} />
          <WhoPlayed label={`${loser.teamName} · lost`} color="#ff005c" roster={(loser.players ?? []).filter((p: any) => p?.id != null)}
            value={picks(loser.id)} onChange={ids => setWhoPlayed(prev => ({ ...prev, [loser.id]: ids }))} />
        </div>
      )}

      <StakeCard value={stakeN} onChange={v => setStake(String(v))} max={maxStake} bothSelected={bothSelected} />
      <GameTypeCard value={gameType} onChange={setGameType} options={["501", "301", "Cricket", "Killer"]} theme="blue" />

      <SubmitCTA
        type="button" onClick={onSubmit} theme="blue"
        submitting={submitting} disabled={submitting || !picksReady || maxStake === 0}
        ready={picksReady && !!winner && !!loser} readyLabel={`Confirm: ${winner?.teamName} def. ${loser?.teamName}`}
        idleLabel={bothSelected ? "Pick who played for each team" : "Select winning & losing team above"}
      />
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
function SinglesPlayerChip({ player: p, isYou, isWinner, isLoser, isOther, disabled, onClick }: {
  player: any; isYou: boolean; isWinner: boolean; isLoser: boolean; isOther: boolean; disabled: boolean; onClick: () => void;
}) {
  const derivedTier = p.elo >= 1400 ? "Diamond" : p.elo >= 1250 ? "Platinum" : p.elo >= 1100 ? "Gold" : p.elo >= 950 ? "Silver" : "Bronze";
  const tierColor = TIER_COLOR[(p as any).tier || derivedTier] ?? "#94a3b8";
  const acc = isWinner ? "#22c55e" : isLoser ? "#ff005c" : tierColor;
  const on = isWinner || isLoser;
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="relative text-left transition-all duration-150 focus:outline-none active:scale-[.97]"
      style={{
        borderRadius: 14, border: "1px solid transparent", padding: "8px 8px 7px",
        background: `linear-gradient(160deg, ${acc}${on ? "33" : "12"}, rgba(20,17,30,.97) 60%) padding-box, linear-gradient(160deg, ${acc}${on ? "ee" : "66"}, rgba(255,255,255,.06) 50%, ${acc}33) border-box`,
        boxShadow: on ? `0 0 18px ${acc}44` : "0 6px 14px rgba(0,0,0,.35)",
        opacity: isOther ? 0.4 : 1,
      }}>
      <div className="flex items-center gap-2">
        <div className="shrink-0 w-8 h-8 rounded-full overflow-hidden flex items-center justify-center" style={{ border: `1.5px solid ${acc}`, background: "radial-gradient(circle at 35% 30%, #2a2540, #0d0b14)" }}>
          {p.avatarUpdatedAt
            ? <img src={`/api/players/${p.playerId ?? p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`} alt="" className="w-full h-full object-cover" loading="lazy" />
            : <span style={{ fontFamily: "Oswald, sans-serif", fontSize: 14, color: "#fff" }}>{String(p.name).charAt(0).toUpperCase()}</span>}
        </div>
        <div className="min-w-0">
          <div className="uppercase leading-tight truncate" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 13, letterSpacing: ".03em", color: isWinner ? "#4ade80" : isLoser ? "#ff7a9c" : "#fff" }}>{p.name}</div>
          <div className="leading-tight" style={{ fontSize: 10, color: isWinner ? "#4ade80" : isLoser ? "#ff7a9c" : "#8b86a0", fontFamily: "Oswald, sans-serif", letterSpacing: ".06em" }}>
            {isWinner ? "WINNER" : isLoser ? "LOSER" : isYou ? `YOU · ${p.elo}` : `${p.elo} ELO`}
          </div>
        </div>
      </div>
    </button>
  );
}

function SinglesPlayerCard({ player: p, isYou, isWinner, isLoser, isOther, disabled, onClick }: {
  player: any; isYou: boolean; isWinner: boolean; isLoser: boolean; isOther: boolean; disabled: boolean; onClick: () => void;
}) {
  const ref = useTilt<HTMLButtonElement>();
  const derivedTier = p.elo >= 1400 ? "Diamond" : p.elo >= 1250 ? "Platinum" : p.elo >= 1100 ? "Gold" : p.elo >= 950 ? "Silver" : "Bronze";
  const tier = (p as any).tier || derivedTier;
  const tierColor = TIER_COLOR[tier] ?? "#94a3b8";
  const winRate = (p.seasonGamesPlayed ?? 0) > 0
    ? Math.round(((p.seasonWins ?? 0) / (p.seasonGamesPlayed ?? 1)) * 100) : 0;

  const acc = isWinner ? "#22c55e" : isLoser ? "#ff005c" : tierColor;
  const form: string[] = Array.isArray(p.recentForm) ? p.recentForm.slice(0, 5) : [];

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="sm-tilt relative overflow-hidden text-left transition-all duration-150 focus:outline-none"
      style={{
        borderRadius: 16,
        border: "1px solid transparent",
        background: `linear-gradient(160deg, ${acc}${isWinner || isLoser ? "30" : "14"}, rgba(20,17,30,.97) 55%, rgba(10,9,15,.98)) padding-box, linear-gradient(160deg, ${acc}${isWinner || isLoser ? "ee" : "77"}, rgba(255,255,255,.08) 45%, ${acc}44) border-box`,
        boxShadow: `0 10px 22px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.07)${isWinner || isLoser ? `, 0 0 22px ${acc}44` : ""}`,
        opacity: isOther ? 0.4 : 1,
        transform: (isWinner || isLoser) ? "scale(1.02)" : undefined,
      }}
    >
      <div className="absolute pointer-events-none" style={{ right: -40, top: -40, width: 120, height: 120, borderRadius: "50%", background: `radial-gradient(circle, ${acc}33, transparent 70%)` }} />

      <div className="relative p-3">
        <div className="flex items-center gap-2 mb-2.5">
          <div className="shrink-0 rounded-full p-[2px] relative" style={{ background: `conic-gradient(from 200deg, ${acc}, #fff8, ${acc}, #0000 70%, ${acc})` }}>
            {isYou && <span className="absolute z-10 text-[0.5rem] uppercase rounded px-1 whitespace-nowrap leading-tight" style={{ bottom: -5, left: "50%", transform: "translateX(-50%)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em", color: "#1a1508", background: "linear-gradient(160deg, #ffe08a, #e8ab00)" }}>You</span>}
            <div className="w-9 h-9 rounded-full overflow-hidden flex items-center justify-center" style={{ background: "radial-gradient(circle at 35% 30%, #2a2540, #0d0b14)" }}>
              {p.avatarUpdatedAt
                ? <img src={`/api/players/${p.playerId ?? p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`} alt="" className="w-full h-full object-cover" loading="lazy" />
                : <span style={{ fontFamily: "Oswald, sans-serif", fontSize: 16, color: "#fff" }}>{String(p.name).charAt(0).toUpperCase()}</span>}
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className={`uppercase leading-tight truncate ${isWinner || isLoser ? "" : "pm-chrome"}`}
              style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "1rem", letterSpacing: "0.03em", color: isWinner ? "#4ade80" : isLoser ? "#ff7a9c" : undefined }}>
              {p.name}
            </div>
            <div className="flex items-center gap-1 mt-0.5">
              {!isWinner && !isLoser && <span style={{ transform: "scale(.85)", transformOrigin: "left" }}><TierBadge tier={tier} /></span>}
              {isWinner && <span className="pm-lab inline-flex items-center gap-1" style={{ color: "#4ade80", fontSize: 9 }}><Crown className="w-3 h-3" />Winner</span>}
              {isLoser && <span className="pm-lab inline-flex items-center gap-1" style={{ color: "#ff7a9c", fontSize: 9 }}><Skull className="w-3 h-3" />Loser</span>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 mb-2">
          <div className="rounded-lg px-2 py-1.5" style={{ background: "rgba(255,255,255,.045)", border: "1px solid rgba(255,255,255,.08)" }}>
            <div className="tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 19, color: "#ff7aa6", textShadow: "0 0 10px rgba(255,92,147,.45)" }}>{p.points}</div>
            <div className="pm-lab" style={{ fontSize: 8 }}>pts</div>
          </div>
          <div className="rounded-lg px-2 py-1.5" style={{ background: "rgba(255,255,255,.045)", border: "1px solid rgba(255,255,255,.08)" }}>
            <div className="tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 19, color: "#9cc6ff", textShadow: "0 0 10px rgba(127,180,255,.45)" }}>{p.elo}</div>
            <div className="pm-lab" style={{ fontSize: 8 }}>ELO</div>
          </div>
        </div>

        <div className="flex items-center justify-between mb-1">
          <span className="tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: 12 }}>
            <span style={{ color: "#4ade80" }}>{p.seasonWins ?? 0}W</span><span style={{ color: "#6b6680" }}> · </span><span style={{ color: "#ff7a9c" }}>{p.seasonLosses ?? 0}L</span>
          </span>
          <div className="flex gap-[3px]">
            {form.map((r, i) => (
              <span key={i} style={{ width: 7, height: 7, borderRadius: 2, background: r === "W" ? "#34d27b" : "#ff2f72", boxShadow: r === "W" ? "0 0 5px #34d27b" : "0 0 5px #ff2f72" }} />
            ))}
          </div>
        </div>
        <div className="h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.07)" }}>
          <div className="h-full rounded-full"
            style={{
              width: `${winRate}%`,
              background: isWinner ? "#22c55e" : isLoser ? "#ff005c" : (winRate >= 60 ? "#22c55e" : winRate >= 40 ? "#7fb4ff" : "#ff005c"),
              boxShadow: "0 0 8px currentColor",
            }} />
        </div>
      </div>
    </button>
  );
}

/** Results entered here carry no darts, so 180s, checkouts and averages are lost. Point people at the live scorer. */
function ScorerNudge() {
  const target = useFeature("league_target"), gaffer = useFeature("gaffer");
  const challenges = target || gaffer;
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
  const [mode, setModeState] = useState<"singles" | "doubles" | "shiftwars">("singles");
  const setMode = (m: "singles" | "doubles" | "shiftwars") => setModeState(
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
  }, [doublesEventEnabled, shiftWarsEnabled, mode]);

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
      <div className="relative overflow-hidden" style={{ borderRadius: 24, border: "1px solid rgba(255,210,74,.3)", background: "linear-gradient(160deg, rgba(255,210,74,.14) 0%, #14102a 45%, #06060b 100%)", boxShadow: "0 20px 50px rgba(0,0,0,.55)" }}>
        <Glow x="88%" y="10%" color="#ffd24a" size={380} opacity={0.24} />
        <Glow x="5%" y="95%" color="#ff005c" size={380} opacity={0.22} />
        <DartboardBackdrop size={440} opacity={0.07} style={{ right: -170, top: -110, transform: "rotate(8deg)" }} />
        <div className="relative p-5" style={{ zIndex: 1 }}>
          <span className="pm-lab" style={{ color: "#ffd24a" }}>Result desk</span>
          <h1 className="pm-title uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "clamp(2.2rem, 10vw, 3.2rem)", letterSpacing: "0.03em", lineHeight: 0.98, marginTop: 6 }}>
            Submit Match
          </h1>
          <p className="text-sm mt-2" style={{ color: "#a9a4bd" }}>
            {mode === "singles" && teamMode
              ? "Tap players to build each team — any size, even uneven (2v1, 3v2…). Tap again to remove."
              : mode === "singles"
              ? "Tap a player to pick winner, tap another to pick loser. Tap again to deselect."
              : "Tap a team to pick winner, tap another to pick loser. Tap again to deselect."}
          </p>
        </div>
      </div>

      <ScorerNudge />

      {/* ── MODE TOGGLE ── */}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${1 + (doublesEventEnabled ? 1 : 0) + (shiftWarsEnabled ? 1 : 0)}, minmax(0, 1fr))` }}>
        <button
          type="button"
          onClick={() => setMode("singles")}
          className={`sm-tab sm-tab-pink ${mode === "singles" ? "sm-tab-active" : ""}`}>
          <span className="sm-tab-ic"><Swords className="w-3 h-3" /></span> Singles
        </button>
        {doublesEventEnabled && (
          <button
            type="button"
            onClick={() => setMode("doubles")}
            className={`sm-tab sm-tab-blue ${mode === "doubles" ? "sm-tab-active" : ""}`}>
            <span className="sm-tab-ic"><Users className="w-3 h-3" /></span> Doubles Event
          </button>
        )}
        {shiftWarsEnabled && (
          <button
            type="button"
            onClick={() => setMode("shiftwars")}
            className={`sm-tab sm-tab-green ${mode === "shiftwars" ? "sm-tab-active" : ""}`}>
            <span className="sm-tab-ic"><Building2 className="w-3 h-3" /></span> Shift Wars
          </button>
        )}
      </div>

      {mode === "doubles" && <DoublesSubmitSection />}
      {mode === "shiftwars" && <ShiftWarsSubmitSection />}

      {mode === "singles" && (teamMode ? (
        <TeamModeSubmitSection onExit={() => setTeamMode(false)} />
      ) : (
      <>
      {currentPlayer && <QuickRematch currentPlayerId={currentPlayer.playerId} onPick={(w, l) => { form.setValue("winnerId", w); form.setValue("loserId", l); }} />}

      {/* ── TEAM MODE TOGGLE ── */}
      <button
        type="button"
        onClick={() => setTeamMode(true)}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-black uppercase tracking-wide transition-all hover:opacity-90"
        style={{
          fontFamily: "Oswald, sans-serif",
          background: "rgba(34,197,94,0.08)",
          border: "1px dashed rgba(34,197,94,0.3)",
          color: "#22c55e",
        }}>
        <Users className="w-4 h-4" /> Turn this into a Team Match (2v2, 3v3, or uneven…)
      </button>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">

          <MatchupStrip
            winner={winner ? { name: winner.name, sub: `${winner.points}pts · ${winner.elo} ELO` } : null}
            loser={loser ? { name: loser.name, sub: `${loser.points}pts · ${loser.elo} ELO` } : null}
          />

          {bothSelected && <HeadToHeadPanel winnerId={Number(winnerId)} loserId={Number(loserId)} />}

          {/* ── PLAYER GRID ── */}
          <div>
            {isLoadingPlayers ? (
              <div className="flex justify-center py-10">
                <div className="w-8 h-8 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#ff005c" }} />
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                {pickOrder.map(p => (
                  <SinglesPlayerChip key={p.id} player={p} isYou={!!currentPlayer && p.id === currentPlayer.playerId}
                    isWinner={Number(winnerId) === p.id} isLoser={Number(loserId) === p.id}
                    isOther={Number(winnerId) !== p.id && Number(loserId) !== p.id && bothSelected}
                    disabled={submitMutation.isPending}
                    onClick={() => handleCardClick(p.id)} />
                ))}
              </div>
            )}
          </div>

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

          {/* ── POINTS PREVIEW ── */}
          {bothSelected && winnerPts !== null && loserPts !== null && (
            <div className="pdc-card overflow-hidden" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
              <div className="px-4 py-2 border-b" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
                <span className="text-xs font-black uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.3)", fontSize: "0.55rem" }}>
                  Points Preview
                </span>
              </div>
              <div className="grid grid-cols-2 divide-x" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
                <div className="px-4 py-3">
                  <div className="text-xs font-bold uppercase mb-1" style={{ fontFamily: "Oswald, sans-serif", color: "#22c55e", fontSize: "0.55rem" }}>
                    {winner?.name}
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-sm" style={{ color: "rgba(255,255,255,0.35)" }}>{winnerPts}</span>
                    <span style={{ color: "rgba(255,255,255,0.2)" }}>→</span>
                    <span className="font-black text-xl" style={{ fontFamily: "Oswald, sans-serif", color: "#22c55e" }}>
                      {stake > 0 ? winnerPts + stake : winnerPts}
                    </span>
                  </div>
                  {stake > 0 && (
                    <div className="text-xs font-bold mt-0.5" style={{ color: "#22c55e", fontFamily: "Oswald, sans-serif" }}>
                      +{stake} pts
                    </div>
                  )}
                </div>
                <div className="px-4 py-3">
                  <div className="text-xs font-bold uppercase mb-1" style={{ fontFamily: "Oswald, sans-serif", color: "#ff005c", fontSize: "0.55rem" }}>
                    {loser?.name}
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-sm" style={{ color: "rgba(255,255,255,0.35)" }}>{loserPts}</span>
                    <span style={{ color: "rgba(255,255,255,0.2)" }}>→</span>
                    <span className="font-black text-xl" style={{ fontFamily: "Oswald, sans-serif", color: loserPts - stake <= 0 ? "#ff005c" : "rgba(255,0,92,0.7)" }}>
                      {stake > 0 ? Math.max(0, loserPts - stake) : loserPts}
                    </span>
                  </div>
                  {stake > 0 && (
                    <div className="text-xs font-bold mt-0.5" style={{ fontFamily: "Oswald, sans-serif" }}>
                      {loserPts - stake <= 0 ? (
                        <span style={{ color: "#ff005c" }}>☠ ELIMINATED</span>
                      ) : (
                        <span style={{ color: "rgba(255,0,92,0.6)" }}>−{stake} pts</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {maxStake === 0 && (
                <div className="px-4 py-2 flex items-center gap-2 border-t" style={{ borderColor: "rgba(255,0,92,0.2)", background: "rgba(255,0,92,0.06)" }}>
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: "#ff005c" }} />
                  <span className="text-xs" style={{ color: "#ff005c" }}>One player is at 0 pts — cannot play</span>
                </div>
              )}
            </div>
          )}

          {/* ── STAKE ── */}
          <FormField
            control={form.control}
            name="stake"
            render={({ field }) => (
              <FormItem>
                <StakeCard value={Number(field.value) || 0} onChange={v => form.setValue("stake", v)} max={maxStake} bothSelected={bothSelected} presets={[1, 2, 3, 5, 10]} />
                <FormMessage />
              </FormItem>
            )}
          />

          {/* ── GAME TYPE ── */}
          <FormField
            control={form.control}
            name="gameType"
            render={({ field }) => (
              <FormItem>
                <GameTypeCard value={field.value ?? ""} onChange={v => form.setValue("gameType", v)} options={["501", "301", "Cricket", "Killer", "Around the World"]} theme="pink" />
                <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.2)" }}>
                  Used for format achievements and stats tracking
                </p>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* ── SUBMIT: sticks above the bottom bar once both players are picked, so there's no scrolling down to it ── */}
          <div style={bothSelected ? { position: "sticky", bottom: "calc(env(safe-area-inset-bottom, 0px) + 78px)", zIndex: 15 } : undefined}>
          {bothSelected && (
            <div className="text-center text-[11px] mb-1.5 rounded-lg py-1" style={{ color: "#c9c4da", fontFamily: "Oswald, sans-serif", letterSpacing: ".08em", background: "rgba(10,8,20,.85)", backdropFilter: "blur(6px)" }}>
              {(form.watch("gameType") || "No game type")} · stake {stake}
            </div>
          )}
          <SubmitCTA
            type="submit" theme="pink"
            submitting={submitMutation.isPending} disabled={submitMutation.isPending || maxStake === 0}
            ready={bothSelected} readyLabel={`Confirm: ${winner?.name} def. ${loser?.name}`}
            idleLabel="Select winner & loser above"
          />
          </div>

        </form>
      </Form>
      </>
      ))}
    </div>
  );
}
