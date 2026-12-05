import { MatchLink } from "@/components/MatchLink";
import { Glow, DartboardBackdrop, PmCard, Chapter } from "@/components/premium/Premium";
import { useState, useEffect, type CSSProperties } from "react";
import { Link, useSearch } from "wouter";
import { ArrowLeft, Swords, TrendingUp, Target, Flame, Trophy, History, Crown, Coins, Gauge, Sparkles } from "lucide-react";
import { TierBadge } from "@/components/tier-badge";
import { format } from "date-fns";
import { useFetch } from "@/hooks/use-fetch";
import { RivalryStory } from "@/components/rivalries/RivalryStory";
import "./head-to-head.css";
import { RivalryDepth } from "@/components/h2h/RivalryDepth";

type Player = { id: number; name: string; elo: number; tier: string; wins: number; currentStreak: number; total180s: number; avgDartsToWin: number | null };
type H2HMatch = {
  id: number; playedAt: string; winnerId: number; winnerName: string;
  loserId: number; loserName: string; eloChange: number; stake: number;
  gameType: string; seasonName: string;
  wasUpsetWin: boolean;
  winnerDarts: number | null; winner180s: number | null;
  loserDarts: number | null; loser180s: number | null;
};
type H2HData = { player1: Player; player2: Player; totalMatches: number; recentMatches: H2HMatch[]; timelineMatches?: H2HMatch[] };
type PlayerOption = { id: number; name: string };

type TimelineMatch = H2HMatch & {
  p1Score: number;
  p2Score: number;
  streak: number;
  badges: Array<"first" | "lead" | "level" | "upset" | "wager" | "swing" | "streak" | "latest">;
};

function buildTimeline(data: H2HData): TimelineMatch[] {
  const matches = [...(data.timelineMatches ?? data.recentMatches)].sort((a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime());
  const biggestWager = Math.max(0, ...matches.map(match => match.stake));
  const biggestSwing = Math.max(0, ...matches.map(match => match.eloChange));
  const biggestWagerMatchId = matches.find(match => biggestWager > 0 && match.stake === biggestWager)?.id;
  const hasMeaningfulSwing = new Set(matches.map(match => match.eloChange)).size > 1;
  const biggestSwingMatchId = matches.find(match => hasMeaningfulSwing && match.eloChange === biggestSwing)?.id;
  let p1Score = 0;
  let p2Score = 0;
  let lastWinner = 0;
  let streak = 0;
  let establishedLeader = 0;

  return matches.map((match, index) => {
    const previousLeader = establishedLeader;
    if (match.winnerId === data.player1.id) p1Score += 1;
    else p2Score += 1;
    const currentLeader = p1Score === p2Score ? 0 : p1Score > p2Score ? 1 : 2;
    const winnerSide = match.winnerId === data.player1.id ? 1 : 2;
    streak = lastWinner === winnerSide ? streak + 1 : 1;
    lastWinner = winnerSide;

    const badges: TimelineMatch["badges"] = [];
    if (index === 0) badges.push("first");
    if (match.wasUpsetWin) badges.push("upset");
    if (match.id === biggestWagerMatchId) badges.push("wager");
    if (match.id === biggestSwingMatchId) badges.push("swing");
    if (previousLeader !== 0 && currentLeader !== 0 && currentLeader !== previousLeader) badges.push("lead");
    if (index > 0 && currentLeader === 0) badges.push("level");
    if (streak >= 3) badges.push("streak");
    if (index === matches.length - 1) badges.push("latest");
    if (currentLeader !== 0) establishedLeader = currentLeader;

    return { ...match, p1Score, p2Score, streak, badges };
  });
}

const BADGE_LABEL: Record<TimelineMatch["badges"][number], string> = {
  first: "First meeting", lead: "Lead changed", level: "Level again", upset: "Upset win",
  wager: "Biggest wager", swing: "Biggest Elo swing", streak: "Win streak", latest: "Latest meeting",
};

function WinBar({ p1Wins, p2Wins, p1Name, p2Name }: { p1Wins: number; p2Wins: number; p1Name: string; p2Name: string }) {
  const total = p1Wins + p2Wins;
  if (total === 0) return null;
  const p1Pct = Math.round((p1Wins / total) * 100);
  const p2Pct = 100 - p1Pct;
  return (
    <div className="space-y-2">
      <div className="flex h-3 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)", boxShadow: "0 0 14px rgba(255,255,255,.08)" }}>
        {p1Wins > 0 && (
          <div className="transition-all duration-500" style={{ width: `${p1Pct}%`, background: "linear-gradient(90deg,#a3003b,#ff2f72)", boxShadow: "0 0 10px #ff005c" }} />
        )}
        {p2Wins > 0 && (
          <div className="transition-all duration-500" style={{ width: `${p2Pct}%`, background: "linear-gradient(90deg,#3d8bff,#0047c2)", boxShadow: "0 0 10px #0066ff" }} />
        )}
      </div>
      <div className="flex justify-between text-xs font-bold" style={{ fontFamily: "Share Tech Mono, monospace" }}>
        <span style={{ color: "#ff005c" }}>{p1Pct}% {p1Name}</span>
        <span style={{ color: "#0066ff" }}>{p2Name} {p2Pct}%</span>
      </div>
    </div>
  );
}

function FormDots({ matches, forPlayerId, limit = 10 }: { matches: H2HMatch[]; forPlayerId: number; limit?: number }) {
  const recent = matches.slice(0, limit);
  return (
    <div className="flex gap-1">
      {recent.map(m => (
        <div
          key={m.id}
          className="w-3 h-3 rounded-full"
          title={m.winnerId === forPlayerId ? "W" : "L"}
          style={{ background: m.winnerId === forPlayerId ? "#22c55e" : "#ff005c" }}
        />
      ))}
      {recent.length === 0 && <span className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>No matches</span>}
    </div>
  );
}

export default function HeadToHead() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const [p1Id, setP1Id] = useState(params.get("p1") ? Number(params.get("p1")) : 0);
  const [p2Id, setP2Id] = useState(params.get("p2") ? Number(params.get("p2")) : 0);
  const [showFullTimeline, setShowFullTimeline] = useState(false);

  // Previously only `data` was read here — a failed /api/players fetch left
  // the dropdowns with just "Select player…" and no options, indistinguishable
  // from "the league genuinely has no players." `error` was already exposed
  // by useFetch (added for the dashboard wallet widget) but never read here.
  const { data: players, error: playersError } = useFetch<PlayerOption[]>("/api/players");
  const h2hUrl = p1Id && p2Id && p1Id !== p2Id ? `/api/stats/h2h?p1=${p1Id}&p2=${p2Id}` : null;
  const { data: h2h, loading } = useFetch<H2HData>(h2hUrl);

  const activePlayers = players?.filter((p: any) => p.isActive !== false) ?? [];
  const timeline = h2h ? buildTimeline(h2h) : [];
  const visibleTimeline = showFullTimeline || timeline.length <= 8 ? timeline : [timeline[0], ...timeline.slice(-7)];

  useEffect(() => setShowFullTimeline(false), [p1Id, p2Id]);

  return (
    <div className="space-y-6 max-w-3xl mx-auto pm-page">
      <Link href="/leaderboard" className="flex items-center gap-1 text-xs hover:underline" style={{ color: "#a9a4bd" }}>
        <ArrowLeft className="w-3 h-3" /> Back
      </Link>

      <div className="relative overflow-hidden" style={{ borderRadius: 24, border: "1px solid rgba(255,255,255,.14)", background: "linear-gradient(120deg, rgba(255,0,92,.22) 0%, #14102a 48%, rgba(0,102,255,.22) 100%)", boxShadow: "0 20px 50px rgba(0,0,0,.55)" }}>
        <Glow x="0%" y="40%" color="#ff005c" size={360} opacity={0.26} />
        <Glow x="100%" y="60%" color="#0066ff" size={360} opacity={0.3} />
        <DartboardBackdrop size={420} opacity={0.07} style={{ left: "50%", top: -150, transform: "translateX(-50%)" }} />
        <div className="relative p-5" style={{ zIndex: 1 }}>
          <span className="pm-lab inline-flex items-center gap-1.5" style={{ color: "#ffd24a" }}><Swords className="w-3.5 h-3.5" /> Rivalry</span>
          <h1 className="pm-title uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "clamp(2.2rem, 10vw, 3.2rem)", letterSpacing: "0.03em", lineHeight: 0.98, marginTop: 6 }}>
            Head to Head
          </h1>
          <div className="grid grid-cols-[1fr_auto_1fr] gap-3 items-end mt-4">
            <div>
              <label className="pm-lab block mb-1.5" style={{ color: "#ff7aa6" }}>Player 1</label>
              <select value={p1Id} onChange={e => setP1Id(Number(e.target.value))} className="w-full rounded-full px-3 text-sm uppercase"
                style={{ height: 42, background: "linear-gradient(180deg, rgba(255,0,92,.22), rgba(255,0,92,.06))", border: "1px solid rgba(255,0,92,.55)", color: "#fff", fontFamily: "Oswald, sans-serif", letterSpacing: "0.04em", boxShadow: "0 0 16px rgba(255,0,92,.2)" }}>
                <option value={0}>Pick…</option>
                {activePlayers.map((p: PlayerOption) => (<option key={p.id} value={p.id}>{p.name}</option>))}
              </select>
            </div>
            <div className="pm-metal pb-2" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 22 }}>VS</div>
            <div>
              <label className="pm-lab block mb-1.5 text-right" style={{ color: "#9cc6ff" }}>Player 2</label>
              <select value={p2Id} onChange={e => setP2Id(Number(e.target.value))} className="w-full rounded-full px-3 text-sm uppercase"
                style={{ height: 42, background: "linear-gradient(180deg, rgba(0,102,255,.25), rgba(0,102,255,.06))", border: "1px solid rgba(0,102,255,.6)", color: "#fff", fontFamily: "Oswald, sans-serif", letterSpacing: "0.04em", boxShadow: "0 0 16px rgba(0,102,255,.22)" }}>
                <option value={0}>Pick…</option>
                {activePlayers.filter((p: PlayerOption) => p.id !== p1Id).map((p: PlayerOption) => (<option key={p.id} value={p.id}>{p.name}</option>))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {playersError && (
        <div className="pdc-card p-4 flex items-center justify-between gap-3" style={{ border: "1px solid rgba(255,0,92,0.3)" }}>
          <span className="text-xs" style={{ color: "#ff8fb4", fontFamily: "Oswald, sans-serif" }}>
            Couldn't load the player list.
          </span>
          <button onClick={() => window.location.reload()} className="px-3 py-1.5 rounded-lg text-xs font-bold shrink-0"
            style={{ background: "rgba(255,0,92,0.15)", border: "1px solid rgba(255,0,92,0.4)", color: "#ff005c", fontFamily: "Oswald, sans-serif" }}>
            Reload
          </button>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#ff005c" }} />
        </div>
      )}

      {/* Nothing picked yet — the page was otherwise blank below the picker */}
      {!loading && (!p1Id || !p2Id) && (
        <div className="pm-card p-8 text-center">
          <Swords className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(255,255,255,0.15)" }} />
          <div className="text-sm font-bold" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            Pick two players above
          </div>
          <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.25)" }}>
            See their full head-to-head record, form, and match history
          </div>
        </div>
      )}

      {/* Picked, but the lookup came back empty (fetch failed / no such pair) */}
      {!loading && p1Id > 0 && p2Id > 0 && !h2h && (
        <div className="pm-card p-8 text-center">
          <Target className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(255,255,255,0.15)" }} />
          <div className="text-sm font-bold" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            No data available
          </div>
          <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.25)" }}>
            Try picking two different players.
          </div>
        </div>
      )}

      {h2h && (
        <>
          {/* Head-to-head scoreboard */}
          <PmCard accent="#ffd24a" className="relative overflow-hidden">
            <Glow x="0%" y="30%" color="#ff005c" size={260} opacity={0.2} />
            <Glow x="100%" y="30%" color="#0066ff" size={260} opacity={0.24} />
            <div className="relative px-4 py-5" style={{ zIndex: 1 }}>
              {/* Players row */}
              <div className="grid grid-cols-3 gap-4 items-center mb-6">
                {/* P1 */}
                <div className="text-left">
                  <Link href={`/players/${h2h.player1.id}`}>
                    <div className="font-black uppercase text-xl leading-tight hover:opacity-70 transition-opacity"
                      style={{ fontFamily: "Oswald, sans-serif", color: "#ff7aa6", letterSpacing: "0.04em", textShadow: "0 0 14px rgba(255,0,92,.5)" }}>
                      {h2h.player1.name}
                    </div>
                  </Link>
                  <TierBadge tier={h2h.player1.tier} />
                  <div className="text-xs mt-1 font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
                    {h2h.player1.elo} ELO
                  </div>
                </div>

                {/* Score */}
                <div className="text-center">
                  <div className="flex items-center justify-center gap-3">
                    <span className="font-black leading-none"
                      style={{ fontFamily: "Oswald, sans-serif", fontSize: "3.5rem", color: h2h.player1.wins >= h2h.player2.wins ? "#ff5c93" : "rgba(255,0,92,0.4)", textShadow: h2h.player1.wins >= h2h.player2.wins ? "0 0 22px rgba(255,0,92,.7)" : undefined }}>
                      {h2h.player1.wins}
                    </span>
                    <span className="font-black text-xl" style={{ color: "rgba(255,255,255,0.2)" }}>–</span>
                    <span className="font-black leading-none"
                      style={{ fontFamily: "Oswald, sans-serif", fontSize: "3.5rem", color: h2h.player2.wins >= h2h.player1.wins ? "#7fb4ff" : "rgba(0,102,255,0.4)", textShadow: h2h.player2.wins >= h2h.player1.wins ? "0 0 22px rgba(0,102,255,.8)" : undefined }}>
                      {h2h.player2.wins}
                    </span>
                  </div>
                  <div className="text-xs mt-1 font-bold uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif" }}>
                    {h2h.totalMatches} matches
                  </div>
                  <div className="text-[0.55rem] mt-1 leading-relaxed" style={{ color: "rgba(255,255,255,0.22)" }}>
                    Counts individual match records only; older summary-only seasons may be missing from this history.
                  </div>
                </div>

                {/* P2 */}
                <div className="text-right">
                  <Link href={`/players/${h2h.player2.id}`}>
                    <div className="font-black uppercase text-xl leading-tight hover:opacity-70 transition-opacity"
                      style={{ fontFamily: "Oswald, sans-serif", color: "#9cc6ff", letterSpacing: "0.04em", textShadow: "0 0 14px rgba(0,102,255,.6)" }}>
                      {h2h.player2.name}
                    </div>
                  </Link>
                  <div className="flex justify-end">
                    <TierBadge tier={h2h.player2.tier} />
                  </div>
                  <div className="text-xs mt-1 font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
                    {h2h.player2.elo} ELO
                  </div>
                </div>
              </div>

              {/* Win bar */}
              <WinBar p1Wins={h2h.player1.wins} p2Wins={h2h.player2.wins} p1Name={h2h.player1.name} p2Name={h2h.player2.name} />

              {/* Form */}
              {h2h.totalMatches > 0 && (
                <div className="mt-5 grid grid-cols-2 gap-4">
                  <div>
                    <div className="text-xs uppercase font-bold tracking-widest mb-1.5" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif", fontSize: "0.55rem" }}>
                      {h2h.player1.name} — Recent Form
                    </div>
                    <FormDots matches={h2h.recentMatches} forPlayerId={h2h.player1.id} />
                  </div>
                  <div className="text-right">
                    <div className="text-xs uppercase font-bold tracking-widest mb-1.5 text-right" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif", fontSize: "0.55rem" }}>
                      {h2h.player2.name} — Recent Form
                    </div>
                    <div className="flex gap-1 justify-end">
                      {h2h.recentMatches.slice(0, 10).map(m => (
                        <div key={m.id} className="w-3 h-3 rounded-full" title={m.winnerId === h2h.player2.id ? "W" : "L"}
                          style={{ background: m.winnerId === h2h.player2.id ? "#22c55e" : "#ff005c" }} />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Streaks */}
              {(h2h.player1.currentStreak > 0 || h2h.player2.currentStreak > 0) && (
                <div className="mt-4 flex gap-3 flex-wrap">
                  {h2h.player1.currentStreak > 0 && (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg"
                      style={{ background: "rgba(255,0,92,0.08)", border: "1px solid rgba(255,0,92,0.2)" }}>
                      <Flame className="w-3 h-3" style={{ color: "#ff005c" }} />
                      <span className="text-xs font-bold" style={{ color: "#ff005c", fontFamily: "Oswald, sans-serif" }}>
                        {h2h.player1.name} on {h2h.player1.currentStreak}-win run
                      </span>
                    </div>
                  )}
                  {h2h.player2.currentStreak > 0 && (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg"
                      style={{ background: "rgba(0,102,255,0.08)", border: "1px solid rgba(0,102,255,0.2)" }}>
                      <Flame className="w-3 h-3" style={{ color: "#0066ff" }} />
                      <span className="text-xs font-bold" style={{ color: "#0066ff", fontFamily: "Oswald, sans-serif" }}>
                        {h2h.player2.name} on {h2h.player2.currentStreak}-win run
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </PmCard>

          {/* Rivalry story: heat, tale of the tape, biggest wins, series and grudge matches */}
          <RivalryStory a={p1Id} b={p2Id} />

          {/* Stat comparison */}
          <Chapter title="Career comparison" accent="#ffd24a" aside={<TrendingUp className="w-4 h-4" style={{ color: "#ffd24a" }} />} />
          <PmCard accent="#ffd24a">
            <div className="px-4 py-4 space-y-4">
              {[
                { label: "Current Elo", v1: h2h.player1.elo as number | null, v2: h2h.player2.elo as number | null, suffix: "", lowerIsBetter: false },
                {
                  label: "Head-to-Head Win Rate",
                  v1: h2h.totalMatches > 0 ? Math.round((h2h.player1.wins / h2h.totalMatches) * 100) : null,
                  v2: h2h.totalMatches > 0 ? Math.round((h2h.player2.wins / h2h.totalMatches) * 100) : null,
                  suffix: "%", lowerIsBetter: false,
                },
                { label: "180s Hit", v1: h2h.player1.total180s, v2: h2h.player2.total180s, suffix: "", lowerIsBetter: false },
                { label: "Avg Darts to Win", v1: h2h.player1.avgDartsToWin, v2: h2h.player2.avgDartsToWin, suffix: "", lowerIsBetter: true },
              ].map(row => {
                const hasBoth = row.v1 != null && row.v2 != null;
                const winner = !hasBoth ? 0
                  : row.v1 === row.v2 ? 0
                  : row.lowerIsBetter ? (row.v1! < row.v2! ? 1 : 2)
                  : (row.v1! > row.v2! ? 1 : 2);
                const total = hasBoth ? row.v1! + row.v2! : 0;
                // Avg Darts to Win: less is better, but a smaller number
                // shouldn't draw a smaller bar — invert the share so the
                // stronger side still reads as the bigger segment.
                const p1Share = !hasBoth || total === 0 ? 50
                  : row.lowerIsBetter ? ((row.v2! / total) * 100)
                  : ((row.v1! / total) * 100);
                return (
                  <div key={row.label}>
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.1rem", color: winner === 1 ? "#ff005c" : "rgba(255,0,92,0.45)" }}>
                        {row.v1 != null ? `${row.v1}${row.suffix}` : "—"}
                      </span>
                      <span className="text-xs uppercase font-bold tracking-widest" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif", fontSize: "0.6rem" }}>
                        {row.label}
                      </span>
                      <span className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.1rem", color: winner === 2 ? "#0066ff" : "rgba(0,102,255,0.45)" }}>
                        {row.v2 != null ? `${row.v2}${row.suffix}` : "—"}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden flex" style={{ background: "rgba(255,255,255,0.06)" }}>
                      <div style={{ width: `${p1Share}%`, background: "#ff005c", opacity: winner === 1 ? 1 : 0.3 }} />
                      <div style={{ flex: 1, background: "#0066ff", opacity: winner === 2 ? 1 : 0.3 }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </PmCard>

          <RivalryDepth p1={h2h.player1.id} p2={h2h.player2.id} p1Name={h2h.player1.name} p2Name={h2h.player2.name} />

          {/* Rivalry timeline — every stored meeting in chronological order,
              with milestones derived only from that match sequence. */}
          {timeline.length > 0 && (
            <section className="rivalry-timeline">
              <header className="rivalry-timeline__header">
                <div>
                  <div className="rivalry-timeline__eyebrow"><History /> Rivalry story</div>
                  <h2>How it unfolded</h2>
                  <p>From the first meeting to the latest dart.</p>
                </div>
                <div className="rivalry-timeline__score">
                  <span style={{ color: "#ff005c" }}>{h2h.player1.name} <b>{h2h.player1.wins}</b></span>
                  <i>—</i>
                  <span style={{ color: "#0066ff" }}><b>{h2h.player2.wins}</b> {h2h.player2.name}</span>
                </div>
              </header>

              <div className="rivalry-timeline__track">
                {visibleTimeline.map((match, index) => {
                  const isP1Win = match.winnerId === h2h.player1.id;
                  const accent = isP1Win ? "#ff005c" : "#0066ff";
                  const isMilestone = match.badges.some(badge => badge !== "latest");
                  return (
                    <article key={match.id} className={`rivalry-event ${isMilestone ? "rivalry-event--milestone" : ""}`} style={{ "--rivalry-accent": accent } as CSSProperties}>
                      <div className="rivalry-event__rail">
                        <span>{isMilestone ? <Crown /> : <Target />}</span>
                      </div>
                      <div className="rivalry-event__date">
                        <strong>{format(new Date(match.playedAt), "dd MMM")}</strong>
                        <span>{format(new Date(match.playedAt), "yyyy")}</span>
                      </div>
                      <div className="rivalry-event__card">
                        <div className="rivalry-event__topline">
                          <span>Meeting {timeline.findIndex(item => item.id === match.id) + 1}</span>
                          <b>{match.p1Score} — {match.p2Score}</b>
                        </div>
                        <h3><em>{match.winnerName}</em> beat {match.loserName}</h3>
                        <div className="rivalry-event__details">
                          <span>{match.gameType}</span>
                          {match.seasonName && <span>{match.seasonName}</span>}
                          {match.stake > 0 && <span><Coins /> {match.stake} pts</span>}
                          {match.eloChange > 0 && <span><Gauge /> ±{match.eloChange} Elo</span>}
                          <MatchLink id={match.id} label="What happened" />
                        </div>
                        {match.badges.length > 0 && (
                          <div className="rivalry-event__badges">
                            {match.badges.map(badge => (
                              <span key={badge} className={`rivalry-badge rivalry-badge--${badge}`}>
                                {badge === "upset" && <Sparkles />}
                                {badge === "wager" && <Coins />}
                                {badge === "streak" && <Flame />}
                                {BADGE_LABEL[badge]}{badge === "streak" ? ` · ${match.streak}` : ""}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {timeline.length > 8 && (
                <button className="rivalry-timeline__more" onClick={() => setShowFullTimeline(value => !value)}>
                  {showFullTimeline ? "Show recent chapters" : `Show all ${timeline.length} meetings`}
                </button>
              )}
            </section>
          )}

          {h2h.totalMatches === 0 && (
            <div className="pm-card p-8 text-center">
              <Target className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(255,255,255,0.15)" }} />
              <div className="text-sm font-bold" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
                These two have never faced each other
              </div>
              <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.25)" }}>
                Submit a match to start this rivalry!
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
