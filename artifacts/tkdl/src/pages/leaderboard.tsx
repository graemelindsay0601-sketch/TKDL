import { useGetLeaderboard } from "@workspace/api-client-react";
import { Glow, DartboardBackdrop } from "@/components/premium/Premium";
import { useQuery } from "@tanstack/react-query";
import { TierBadge, TIER_COLORS as TIER_BORDER } from "@/components/tier-badge";
import { RankChange } from "@/components/rank-change";
import { Link, useSearch } from "wouter";
import { Skull, Flame, Trophy, Target, CircuitBoard, Star, Medal, Zap, Users, Building2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useSettings } from "@/hooks/use-settings";
import { apiFetchJson } from "@/lib/api-fetch";
import { useCosmeticsCatalog, glowRowStyle, leaderboardTagStyle, tagIcon, isExclusiveUnlock, PROFILE_ICON_MAP, type CosmeticDefinition } from "@/lib/cosmetics";
import { GafferArmband } from "@/components/gaffer/Armband";
import { WantedChip } from "@/components/community/WantedChip";
import { useCurrentPlayer } from "@/context/auth";
import { StandingsWhatIf } from "@/components/standings-what-if";

type Mode = "season" | "doubles" | "shiftwars" | "career" | "achievements" | "bot" | "tour" | "master501" | "records";

const CAREER_SORTS = [
  { key: "wins",    label: "Career Wins" },
  { key: "winRate", label: "Win Rate"    },
  { key: "elo",     label: "ELO Rating"  },
  { key: "peakElo", label: "Peak ELO"    },
  { key: "points",  label: "Career Pts"  },
] as const;

function TierDot({ tier }: { tier: string }) {
  const color = TIER_BORDER[tier] ?? "rgba(255,255,255,0.2)";
  return (
    <div
      className="sm:hidden w-2.5 h-2.5 rounded-full shrink-0"
      title={tier}
      style={{ background: color, boxShadow: `0 0 5px ${color}80`, flexShrink: 0 }}
    />
  );
}
const POS_COLORS = ["#ffd24a", "#c0c8d8", "#cd7f32"];
const POS_MEDALS = ["🥇", "🥈", "🥉"];

const TIER_LABELS: Record<number, { label: string; color: string; emoji: string }> = {
  1: { label: "Pub",        color: "#60a5fa", emoji: "🍺" },
  2: { label: "Circuit",    color: "#34d399", emoji: "🎯" },
  3: { label: "County",     color: "#fbbf24", emoji: "🏅" },
  4: { label: "Pro",        color: "#f97316", emoji: "💎" },
  5: { label: "Elite",      color: "#a78bfa", emoji: "⭐" },
  6: { label: "Grand Prix", color: "#ff005c", emoji: "👑" },
};

const M501_TIERS: Record<number, { label: string; color: string; emoji: string }> = {
  1: { label: "Challenger",    color: "#94a3b8", emoji: "🎯" },
  2: { label: "Pro Circuit",   color: "#4ade80", emoji: "🏅" },
  3: { label: "Premier",       color: "#38bdf8", emoji: "💎" },
  4: { label: "Grand Prix",    color: "#ffd24a", emoji: "🏁" },
  5: { label: "World Champ",   color: "#ff005c", emoji: "👑" },
};

function Tab({ active, onClick, color = "#ff005c", icon, children }: {
  active: boolean; onClick: () => void; color?: string; icon?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <button onClick={onClick}
      className="flex items-center gap-1.5 px-4 rounded-full text-xs uppercase transition-all"
      style={{
        fontFamily: "Oswald, sans-serif", letterSpacing: "0.12em", minHeight: 36,
        background: active ? "linear-gradient(180deg, #ffe58a, #e0a800)" : "linear-gradient(180deg, rgba(255,255,255,.07), rgba(255,255,255,.02))",
        border: `1px solid ${active ? "#ffd24a" : "rgba(255,255,255,0.14)"}`,
        color: active ? "#1a1200" : "#e4e0f0",
        boxShadow: active ? "0 0 16px rgba(255,210,74,.45)" : "inset 0 1px 0 rgba(255,255,255,.06)",
      }}>
      {icon && <span style={{ color: active ? "#1a1200" : color }}>{icon}</span>}
      {children}
    </button>
  );
}

function SortBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick}
      className="px-3 rounded-full text-xs uppercase transition-all"
      style={{
        fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em", minHeight: 32,
        background: active ? "rgba(255,210,74,0.16)" : "rgba(255,255,255,0.05)",
        border: `1px solid ${active ? "rgba(255,210,74,0.55)" : "rgba(255,255,255,0.12)"}`,
        color: active ? "#ffe9a3" : "#cfcade",
        boxShadow: active ? "0 0 12px rgba(255,210,74,.25)" : undefined,
      }}>
      {children}
    </button>
  );
}

function EloBar({ elo, maxElo }: { elo: number; maxElo: number }) {
  const pct = Math.max(5, Math.min(100, ((elo - 800) / (maxElo - 800 + 50)) * 100));
  const color = elo >= 1200 ? "#ffd24a" : elo >= 1100 ? "#22c55e" : elo >= 1000 ? "#0066ff" : "#ff005c";
  return (
    <div className="flex items-center gap-1.5">
      <span className="font-mono font-bold text-sm tabular-nums hidden sm:block"
        style={{ color, minWidth: "2.8rem", textAlign: "right" }}>{elo}</span>
      <div className="w-12 h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

function Pos({ idx }: { idx: number }) {
  const medal = ["linear-gradient(180deg,#ffe58a,#d99a00)", "linear-gradient(180deg,#ffffff,#9aa6bd)", "linear-gradient(180deg,#f0b27a,#9c5a2a)"][idx] ?? "linear-gradient(180deg,#3a3550,#1d1a2b)";
  return (
    <div className="shrink-0 flex items-center justify-center" style={{ width: idx === 0 ? 44 : 38, height: idx === 0 ? 44 : 38, borderRadius: "50%", background: medal,
      color: idx < 3 ? "#141018" : "#e4e0f0", fontFamily: "Oswald, sans-serif", fontSize: idx === 0 ? 17 : 15, boxShadow: idx < 3 ? `0 0 14px ${POS_COLORS[idx]}66` : "inset 0 1px 0 rgba(255,255,255,.1)" }}>
      {idx + 1}
    </div>
  );
}

// PROFILE_ICON + LEADERBOARD_TAG rendered next to a name on the leaderboard —
// the same two cosmetics that only used to show on the owner's own account
// page (PROFILE_ICON) or nowhere at all (LEADERBOARD_TAG is new), now
// visible to everyone scanning the standings. Renders nothing for either
// when unequipped/unrecognised, same as glowRowStyle().
function NameFlair({ icon, tag }: { icon?: CosmeticDefinition; tag?: CosmeticDefinition }) {
  const Icon = icon?.iconKey ? PROFILE_ICON_MAP[icon.iconKey] : null;
  return (
    <>
      {Icon && <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: icon!.color ?? "#fff" }} />}
      {tag && (
        <span className={`text-[0.55rem] font-black uppercase px-1.5 py-0.5 rounded-md shrink-0${isExclusiveUnlock(tag) ? " cosmetic-tag-exclusive" : ""}`}
          style={{ fontFamily: "Oswald, sans-serif", letterSpacing: "0.05em", ...leaderboardTagStyle(tag) }}>
          {tagIcon(tag) && <span className="mr-1">{tagIcon(tag)}</span>}{tag.name}
        </span>
      )}
    </>
  );
}

function DoublesRow({ team, idx }: { team: any; idx: number }) {
  const isTop3 = idx < 3;
  const pColor = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  const tierColor = TIER_BORDER[team.tier] ?? "rgba(255,255,255,0.12)";
  return (
    <div className="group flex items-center gap-3 rounded-2xl transition-all duration-150 fade-in-up pm-lbrow"
      style={{ padding: "0.8rem 1.1rem", background: isTop3 && !team.isEliminated ? `linear-gradient(90deg, ${pColor}07, transparent 60%)` : "rgba(255,255,255,0.018)", borderLeft: `3px solid ${isTop3 && !team.isEliminated ? pColor + "55" : tierColor + "55"}`, animationDelay: `${idx * 35}ms`, opacity: team.isEliminated ? 0.5 : 1 }}>
      <Pos idx={idx} />
      <div className="flex-1 min-w-0 pr-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-black uppercase leading-tight" style={{ fontFamily: "Oswald, sans-serif", fontSize: idx === 0 ? "1.2rem" : "1rem", letterSpacing: "0.04em", color: idx === 0 ? "#fff" : "rgba(255,255,255,0.85)" }}>
            {team.players.map((p: any, i: number) => (
              <span key={p.id}>
                {i > 0 && <span style={{ color: "rgba(255,255,255,0.25)" }}> & </span>}
                <Link href={`/players/${p.id}`} className="hover:underline">{p.name}</Link>
              </span>
            ))}
          </span>
          {isTop3 && !team.isEliminated && <span className="text-base leading-none">{POS_MEDALS[idx]}</span>}
          {team.isEliminated && <Skull className="w-3.5 h-3.5" style={{ color: "rgba(255,255,255,0.3)" }} />}
        </div>
      </div>
      <div className="hidden sm:flex shrink-0"><TierBadge tier={team.tier} /></div>
      <div className="hidden sm:block font-mono text-sm text-center shrink-0" style={{ minWidth: "4rem" }}>
        <span style={{ color: "#22c55e" }}>{team.wins}</span><span style={{ color: "rgba(255,255,255,0.18)" }}>-</span><span style={{ color: "#ff005c" }}>{team.losses}</span>
      </div>
      <div className="hidden sm:block font-mono text-sm text-right shrink-0" style={{ minWidth: "4rem", color: "#0066ff" }}>{team.elo}</div>
      <div className="text-right shrink-0" style={{ minWidth: "3.5rem" }}>
        <span className="font-black tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontSize: idx === 0 ? "2rem" : isTop3 ? "1.7rem" : "1.5rem", color: idx === 0 ? "#ffd24a" : "#0066ff", textShadow: idx === 0 ? "0 0 16px rgba(255,210,74,0.4)" : undefined }}>{team.points}</span>
        <span className="text-xs ml-0.5" style={{ color: "rgba(255,255,255,0.18)" }}>pts</span>
      </div>
    </div>
  );
}

function DoublesChemistry({ partnerships }: { partnerships: any[] }) {
  if (partnerships.length === 0) return null;
  const strongestMatchCount = Math.max(...partnerships.map(pair => pair.matches), 1);

  return (
    <section className="pdc-card p-4 mt-5" style={{ borderColor: "rgba(0,102,255,0.2)", background: "linear-gradient(145deg,rgba(0,102,255,0.07),rgba(255,255,255,0.015))" }}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest font-black" style={{ fontFamily: "Oswald, sans-serif", color: "#38bdf8" }}>
            <Users className="w-4 h-4" /> Partnership Chemistry
          </div>
          <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Every pairing across every Doubles Event season, including partnerships formed inside a triple.</p>
        </div>
        <span className="text-xs font-bold px-2 py-1 rounded-full shrink-0 whitespace-nowrap" style={{ color: "#0066ff", background: "rgba(0,102,255,0.12)", border: "1px solid rgba(0,102,255,0.22)" }}>{partnerships.length} pairings</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {partnerships.map((pair, index) => {
          const activityWidth = pair.matches > 0 ? Math.max(8, Math.round((pair.matches / strongestMatchCount) * 100)) : 4;
          return (
            <article key={`${pair.player1Id}-${pair.player2Id}`} className="rounded-xl p-3" style={{ background: "rgba(5,3,11,0.55)", border: `1px solid ${pair.currentPairing ? "rgba(255,210,74,0.3)" : "rgba(255,255,255,0.07)"}` }}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 font-black uppercase truncate" style={{ fontFamily: "Oswald, sans-serif", color: "#fff" }}>
                  <Link href={`/players/${pair.player1Id}`} className="hover:underline">{pair.player1Name}</Link>
                  <span style={{ color: "#0066ff" }}> + </span>
                  <Link href={`/players/${pair.player2Id}`} className="hover:underline">{pair.player2Name}</Link>
                </div>
                {pair.currentPairing
                  ? <span className="shrink-0 text-[0.58rem] font-black uppercase px-1.5 py-0.5 rounded" style={{ color: "#ffd24a", background: "rgba(255,210,74,0.1)" }}>Current</span>
                  : index === 0 && pair.matches > 0 ? <span className="shrink-0 text-[0.58rem] font-black uppercase px-1.5 py-0.5 rounded" style={{ color: "#38bdf8", background: "rgba(56,189,248,0.1)" }}>Most played</span> : null}
              </div>
              <div className="flex items-center gap-3 mt-2 text-xs" style={{ color: "rgba(255,255,255,0.42)" }}>
                <span><b style={{ color: "#22c55e" }}>{pair.wins}W</b> · <b style={{ color: "#ff005c" }}>{pair.losses}L</b></span>
                <span>{pair.winRate === null ? "No matches yet" : `${pair.winRate}% win rate`}</span>
                <span>{pair.seasonsTogether} season{pair.seasonsTogether === 1 ? "" : "s"}</span>
              </div>
              <div className="h-1 rounded-full mt-2.5 overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                <div className="h-full rounded-full" style={{ width: `${activityWidth}%`, background: pair.currentPairing ? "linear-gradient(90deg,#ffd24a,#0066ff)" : "linear-gradient(90deg,#0066ff,#38bdf8)" }} />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function ShiftWarsRow({ team, idx }: { team: any; idx: number }) {
  const isTop3 = idx < 3;
  const pColor = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  return (
    <div className="group flex items-center gap-3 rounded-2xl transition-all duration-150 fade-in-up pm-lbrow"
      style={{ padding: "0.8rem 1.1rem", background: isTop3 ? `linear-gradient(90deg, ${pColor}07, transparent 60%)` : "rgba(255,255,255,0.018)", borderLeft: `3px solid ${isTop3 ? pColor + "55" : "rgba(255,255,255,0.12)"}`, animationDelay: `${idx * 35}ms` }}>
      <Pos idx={idx} />
      <div className="flex-1 min-w-0 pr-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-black uppercase leading-tight" style={{ fontFamily: "Oswald, sans-serif", fontSize: idx === 0 ? "1.2rem" : "1rem", letterSpacing: "0.04em", color: idx === 0 ? "#fff" : "rgba(255,255,255,0.85)" }}>
            {team.name}
          </span>
          {isTop3 && <span className="text-base leading-none">{POS_MEDALS[idx]}</span>}
        </div>
        {team.players?.length > 0 && (
          <div className="text-xs mt-0.5 truncate" style={{ color: "rgba(255,255,255,0.25)" }}>
            {team.players.map((p: any) => p.name).join(", ")}
          </div>
        )}
      </div>
      <div className="hidden sm:block font-mono text-sm text-center shrink-0" style={{ minWidth: "4rem" }}>
        <span style={{ color: "#22c55e" }}>{team.wins}</span><span style={{ color: "rgba(255,255,255,0.18)" }}>-</span><span style={{ color: "#ff005c" }}>{team.losses}</span>
      </div>
      <div className="text-right shrink-0" style={{ minWidth: "3.5rem" }}>
        <span className="font-black tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontSize: idx === 0 ? "2rem" : isTop3 ? "1.7rem" : "1.5rem", color: idx === 0 ? "#ffd24a" : "#22c55e", textShadow: idx === 0 ? "0 0 16px rgba(255,210,74,0.4)" : undefined }}>{team.points}</span>
        <span className="text-xs ml-0.5" style={{ color: "rgba(255,255,255,0.18)" }}>pts</span>
      </div>
    </div>
  );
}

/** Last five league results this season, newest on the left. */
function FormDots({ form }: { form?: ("W" | "L")[] }) {
  if (!form?.length) return null;
  return (
    <div className="pm-form" aria-label={`Form: ${form.join(" ")}`}>
      {form.map((r, i) => <span key={i} className={r === "W" ? "w" : "l"}>{r}</span>)}
      {Array.from({ length: 5 - form.length }, (_, i) => <span key={`e${i}`} className="e" />)}
    </div>
  );
}

function SeasonRow({ entry, idx, maxElo, glow, icon, tag, isMe = false, gap }: { entry: any; idx: number; maxElo: number; glow?: ReturnType<typeof glowRowStyle>; icon?: CosmeticDefinition; tag?: CosmeticDefinition; isMe?: boolean; gap?: string | null }) {
  const isTop3 = idx < 3;
  const pColor = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  const tierColor = TIER_BORDER[entry.tier] ?? "rgba(255,255,255,0.12)";
  const streak = entry.currentStreak ?? 0;
  // A purchased row-glow cosmetic overrides the default rank/tier-based
  // accent — glow is {} when nothing's equipped, which keeps this exactly
  // as it was.
  void tierColor;
  const meStyle = isMe ? { background: "linear-gradient(90deg, rgba(255,0,92,.22), rgba(23,20,31,.95) 55%, rgba(12,10,18,.97))", border: "1px solid rgba(255,0,92,.7)", boxShadow: "0 8px 20px rgba(0,0,0,.35), 0 0 22px rgba(255,0,92,.3), inset 0 1px 0 rgba(255,255,255,.08)" } : {};
  const defaultStyle = { background: isTop3 ? `linear-gradient(90deg, ${pColor}26, rgba(23,20,31,.95) 50%, rgba(12,10,18,.97))` : "linear-gradient(90deg, rgba(255,255,255,.04), rgba(23,20,31,.95) 40%, rgba(12,10,18,.97))", border: `1px solid ${isTop3 ? pColor + "66" : "rgba(255,255,255,0.09)"}`, boxShadow: `0 8px 20px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.06)${isTop3 ? `, 0 0 18px ${pColor}22` : ""}` };
  return (
    <Link href={`/players/${entry.playerId}`} asChild>
      <div className="group flex items-center gap-3 rounded-2xl cursor-pointer transition-all duration-150 hover:-translate-y-0.5 fade-in-up pm-lbrow"
        style={{ padding: "0.75rem 0.9rem", ...defaultStyle, ...glow, ...meStyle, animationDelay: `${idx * 35}ms` }}>
        <Pos idx={idx} />
        <RankChange change={entry.positionChange} />
        <div className="flex-1 min-w-0 pr-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-black uppercase leading-tight" style={{ fontFamily: "Oswald, sans-serif", fontSize: idx === 0 ? "1.2rem" : "1rem", letterSpacing: "0.04em", color: idx === 0 ? "#fff" : "rgba(255,255,255,0.85)" }}>{entry.playerName}</span>
            <GafferArmband playerId={entry.playerId} />
            <WantedChip playerId={entry.playerId} />
            <NameFlair icon={icon} tag={tag} />
            {isTop3 && <span className="text-base leading-none">{POS_MEDALS[idx]}</span>}
            {streak >= 3 && <span className="flex items-center gap-0.5 text-xs font-bold shrink-0" style={{ color: "#ff005c" }}><Flame className="w-3 h-3 streak-fire" />{streak}W</span>}
          </div>
          {entry.title && <div className="text-xs truncate" style={{ color: "rgba(255,210,74,0.5)", fontStyle: "italic", lineHeight: 1.3 }}>{entry.title}</div>}
          {/* On phones the numbers sit under the name (they were hidden on small screens before). */}
          <div className="sm:hidden flex items-center gap-2 mt-1 text-[11px]" style={{ fontFamily: "Oswald, sans-serif", letterSpacing: ".04em" }}>
            <span style={{ color: TIER_BORDER[entry.tier] ?? "#a9a4bd", textTransform: "uppercase" }}>{entry.tier}</span>
            <span style={{ color: "rgba(255,255,255,.2)" }}>·</span>
            <span><span style={{ color: "#4ade80" }}>{entry.wins}</span><span style={{ color: "rgba(255,255,255,.3)" }}>–</span><span style={{ color: "#ff7aa6" }}>{entry.losses}</span></span>
            <span style={{ color: "rgba(255,255,255,.2)" }}>·</span>
            <span style={{ color: "#9cc6ff" }}>{entry.elo} ELO</span>
          </div>
          <FormDots form={entry.form} />
          {isMe && gap && <div className="text-[11px] mt-1" style={{ color: "#ffb3cb", fontFamily: "Oswald, sans-serif", letterSpacing: ".04em" }}>{gap}</div>}
        </div>
        <div className="hidden sm:flex shrink-0"><TierBadge tier={entry.tier} /></div>
        <div className="hidden sm:block font-mono text-sm text-center shrink-0" style={{ minWidth: "4rem" }}>
          <span style={{ color: "#22c55e" }}>{entry.wins}</span><span style={{ color: "rgba(255,255,255,0.18)" }}>-</span><span style={{ color: "#ff005c" }}>{entry.losses}</span>
        </div>
        <div className="hidden sm:block shrink-0"><EloBar elo={entry.elo} maxElo={maxElo} /></div>
        <div className="text-right shrink-0" style={{ minWidth: "3.5rem" }}>
          <span className="tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: idx === 0 ? "1.9rem" : "1.5rem", color: idx === 0 ? "#ffd24a" : "#ff7aa6", textShadow: idx === 0 ? "0 0 16px rgba(255,210,74,0.55)" : "0 0 12px rgba(255,92,147,.4)" }}>{entry.points}</span>
          <span className="text-xs ml-0.5" style={{ color: "rgba(255,255,255,0.18)" }}>pts</span>
        </div>
      </div>
    </Link>
  );
}

function CareerRow({ entry, idx, maxElo, sortKey, glow, icon, tag }: { entry: any; idx: number; maxElo: number; sortKey: string; glow?: ReturnType<typeof glowRowStyle>; icon?: CosmeticDefinition; tag?: CosmeticDefinition }) {
  const isTop3 = idx < 3;
  const pColor = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  const defaultStyle = { background: isTop3 ? `linear-gradient(90deg, ${pColor}26, rgba(23,20,31,.95) 50%, rgba(12,10,18,.97))` : "linear-gradient(90deg, rgba(255,255,255,.04), rgba(23,20,31,.95) 40%, rgba(12,10,18,.97))", border: `1px solid ${isTop3 ? pColor + "66" : "rgba(255,255,255,0.09)"}`, boxShadow: `0 8px 20px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.06)${isTop3 ? `, 0 0 18px ${pColor}22` : ""}` };
  return (
    <Link href={`/players/${entry.playerId}`} asChild>
      <div className="group flex items-center gap-3 rounded-2xl cursor-pointer transition-all duration-150 hover:-translate-y-0.5 fade-in-up pm-lbrow"
        style={{ padding: "0.8rem 1.1rem", ...defaultStyle, ...glow, animationDelay: `${idx * 35}ms` }}>
        <Pos idx={idx} />
        <div className="flex-1 min-w-0 pr-2">
          <div className="flex items-center gap-2">
            <span className="font-black uppercase text-base truncate" style={{ fontFamily: "Oswald, sans-serif", color: isTop3 ? "#fff" : "rgba(255,255,255,0.82)" }}>{entry.playerName}</span>
            <NameFlair icon={icon} tag={tag} />
            {entry.titles > 0 && <span className="text-sm shrink-0" title={`${entry.titles} title(s)`}>{"🏆".repeat(Math.min(entry.titles, 3))}</span>}
          </div>
          {entry.title && <div className="text-xs truncate" style={{ color: "rgba(255,255,255,0.22)", fontStyle: "italic" }}>{entry.title}</div>}
        </div>
        <div className="hidden sm:block font-mono text-sm text-center shrink-0" style={{ minWidth: "4.5rem" }}>
          <span style={{ color: "#22c55e" }}>{entry.careerWins}</span><span style={{ color: "rgba(255,255,255,0.18)" }}>-</span><span style={{ color: "#ff005c" }}>{entry.careerLosses}</span>
        </div>
        <div className="hidden sm:block text-sm font-bold tabular-nums text-right shrink-0" style={{ minWidth: "3.5rem", color: entry.winRate >= 60 ? "#22c55e" : entry.winRate >= 45 ? "rgba(255,255,255,0.55)" : "#ff005c" }}>{entry.winRate}%</div>
        <div className="hidden sm:block shrink-0"><EloBar elo={entry.elo} maxElo={maxElo} /></div>
        <div className="hidden lg:block font-mono text-sm tabular-nums text-right shrink-0" style={{ minWidth: "3.5rem", color: "rgba(0,102,255,0.5)" }}>{entry.peakElo}</div>
        <div className="text-right shrink-0" style={{ minWidth: "4rem" }}>
          {sortKey === "points" ? (
            <span className="font-black text-lg tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: entry.careerPoints >= 0 ? "#22c55e" : "#ff005c" }}>{entry.careerPoints > 0 ? "+" : ""}{entry.careerPoints}</span>
          ) : entry.titles > 0 ? (
            <span style={{ color: "#ffd24a", fontSize: "1.1rem" }}>🏆×{entry.titles}</span>
          ) : (
            <span style={{ color: "rgba(255,255,255,0.2)" }}>—</span>
          )}
        </div>
      </div>
    </Link>
  );
}

function AchievementsRow({ entry, idx }: { entry: any; idx: number }) {
  const isTop3 = idx < 3;
  const pColor = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  const gs = entry.totalGs as number;
  const gsColor = gs >= 500 ? "#a78bfa" : gs >= 200 ? "#ffd24a" : gs >= 100 ? "#0066ff" : "rgba(255,255,255,0.5)";
  return (
    <Link href={`/players/${entry.playerId}`} asChild>
      <div className="group flex items-center gap-3 rounded-2xl cursor-pointer transition-all duration-150 hover:-translate-y-0.5 fade-in-up pm-lbrow"
        style={{ padding: "0.8rem 1.1rem", background: isTop3 ? `linear-gradient(90deg, ${pColor}07, transparent 60%)` : "rgba(255,255,255,0.018)", borderLeft: `3px solid ${isTop3 ? pColor + "55" : "rgba(168,85,247,0.15)"}`, animationDelay: `${idx * 35}ms` }}>
        <Pos idx={idx} />
        <div className="flex-1 min-w-0 pr-2">
          <span className="font-black uppercase text-base" style={{ fontFamily: "Oswald, sans-serif", color: isTop3 ? "#fff" : "rgba(255,255,255,0.82)" }}>{entry.playerName}</span>
          <div className="flex items-center gap-3 mt-0.5 text-xs" style={{ color: "rgba(255,255,255,0.28)" }}>
            <span>🏆 League: <span style={{ color: "#ffd24a" }}>{entry.leagueCount}</span></span>
            <span>⭐ Tour: <span style={{ color: "#a78bfa" }}>{entry.tourCount}</span></span>
          </div>
        </div>
        <div className="hidden sm:block text-right shrink-0" style={{ minWidth: "5rem" }}>
          <div className="text-xs font-bold uppercase mb-0.5" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em" }}>Achievements</div>
          <div className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.4rem", color: "rgba(255,255,255,0.7)", lineHeight: 1 }}>{entry.totalCount}</div>
        </div>
        <div className="text-right shrink-0" style={{ minWidth: "5rem" }}>
          <div className="text-xs font-bold uppercase mb-0.5" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em" }}>Gamerscore</div>
          <div className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.5rem", color: gsColor, lineHeight: 1, textShadow: isTop3 ? `0 0 12px ${gsColor}60` : undefined }}>{gs.toLocaleString()}</div>
        </div>
      </div>
    </Link>
  );
}

function BotRow({ entry, idx, maxDarts }: { entry: any; idx: number; maxDarts: number }) {
  const isTop3 = idx < 3;
  const pColor = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  const pct = maxDarts > 0 ? Math.max(4, Math.round((entry.totalDarts / maxDarts) * 100)) : 4;
  const ckPct = entry.checkoutAttempts > 0 ? Math.round((entry.checkoutHits / entry.checkoutAttempts) * 100) : 0;
  return (
    <Link href={`/players/${entry.playerId}`} asChild>
      <div className="group flex items-center gap-3 rounded-2xl cursor-pointer transition-all duration-150 hover:-translate-y-0.5 fade-in-up pm-lbrow"
        style={{ padding: "0.8rem 1.1rem", background: isTop3 ? `linear-gradient(90deg, ${pColor}07, transparent 60%)` : "rgba(255,255,255,0.018)", borderLeft: `3px solid ${isTop3 ? pColor + "55" : "rgba(0,229,160,0.15)"}`, animationDelay: `${idx * 35}ms` }}>
        <Pos idx={idx} />
        <div className="flex-1 min-w-0 pr-2">
          <span className="font-black uppercase text-base" style={{ fontFamily: "Oswald, sans-serif", color: isTop3 ? "#fff" : "rgba(255,255,255,0.82)" }}>{entry.playerName}</span>
          <div className="flex items-center gap-2 mt-1">
            <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)", maxWidth: "8rem" }}>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "linear-gradient(90deg, #00e5a0, #0066ff)" }} />
            </div>
            <span className="text-xs tabular-nums" style={{ color: "rgba(255,255,255,0.3)" }}>{entry.totalDarts.toLocaleString()} darts</span>
          </div>
        </div>
        <div className="hidden sm:flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "3.5rem" }}>
          <span className="font-black text-xl tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: "#00e5a0", lineHeight: 1 }}>{entry.totalSessions}</span>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>Sessions</span>
        </div>
        <div className="hidden sm:flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "3rem" }}>
          <span className="font-black text-xl tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: "#ffd24a", lineHeight: 1 }}>{entry.total180s}</span>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>180s</span>
        </div>
        <div className="hidden md:flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "3.5rem" }}>
          <span className="font-black text-xl tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: "#ff005c", lineHeight: 1 }}>{ckPct}%</span>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>Checkout</span>
        </div>
        <div className="flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "3rem" }}>
          <span className="font-black text-xl tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: "#0066ff", lineHeight: 1 }}>{entry.uniqueGames}</span>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>Formats</span>
        </div>
      </div>
    </Link>
  );
}

function TourRow({ entry, idx }: { entry: any; idx: number }) {
  const isTop3 = idx < 3;
  const pColor = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  const hasTrophies = entry.totalTrophies > 0;
  return (
    <Link href={`/players/${entry.playerId}`} asChild>
      <div className="group flex items-center gap-3 rounded-2xl cursor-pointer transition-all duration-150 hover:-translate-y-0.5 fade-in-up pm-lbrow"
        style={{ padding: "0.8rem 1.1rem", background: isTop3 && hasTrophies ? `linear-gradient(90deg, ${pColor}07, transparent 60%)` : "rgba(255,255,255,0.018)", borderLeft: `3px solid ${isTop3 && hasTrophies ? pColor + "55" : "rgba(255,210,74,0.1)"}`, animationDelay: `${idx * 35}ms` }}>
        <Pos idx={idx} />
        <div className="flex-1 min-w-0 pr-2">
          <span className="font-black uppercase text-base" style={{ fontFamily: "Oswald, sans-serif", color: isTop3 && hasTrophies ? "#fff" : "rgba(255,255,255,0.82)" }}>{entry.playerName}</span>
          {hasTrophies ? (
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              {[1,2,3,4,5,6].map(t => entry[`t${t}`] > 0 ? (
                <span key={t} className="text-xs px-1.5 py-0.5 rounded-md font-bold" style={{ background: `${TIER_LABELS[t].color}18`, color: TIER_LABELS[t].color, fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>
                  {TIER_LABELS[t].emoji} T{t}×{entry[`t${t}`]}
                </span>
              ) : null)}
              {entry.eliteWins > 0 && <span className="text-xs px-1.5 py-0.5 rounded-md font-bold" style={{ background: "rgba(255,0,92,0.15)", color: "#ff005c", fontFamily: "Oswald, sans-serif" }}>ELITE×{entry.eliteWins}</span>}
            </div>
          ) : (
            <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.18)", fontStyle: "italic" }}>No trophies yet</div>
          )}
        </div>
        <div className="hidden sm:flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "4rem" }}>
          <span className="text-xs font-bold uppercase mb-0.5" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>Tours</span>
          <span className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.1rem", color: "rgba(255,255,255,0.4)", lineHeight: 1 }}>{entry.uniqueTours}</span>
        </div>
        <div className="text-right shrink-0" style={{ minWidth: "4rem" }}>
          <div className="text-xs font-bold uppercase mb-0.5" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>Trophies</div>
          <span className="font-black tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: isTop3 && hasTrophies ? "2rem" : "1.6rem", color: hasTrophies ? (idx === 0 ? "#ffd24a" : "rgba(255,210,74,0.7)") : "rgba(255,255,255,0.12)", lineHeight: 1, textShadow: idx === 0 && hasTrophies ? "0 0 16px rgba(255,210,74,0.4)" : undefined }}>
            {entry.totalTrophies}
          </span>
        </div>
      </div>
    </Link>
  );
}

function M501Row({ entry, idx }: { entry: any; idx: number }) {
  const isTop3    = idx < 3;
  const pColor    = POS_COLORS[idx] ?? "rgba(255,255,255,0.4)";
  const tier      = Number(entry.tier ?? 1);
  const round     = Number(entry.round ?? 1);
  const meta      = M501_TIERS[tier] ?? M501_TIERS[1];
  const wins      = Number(entry.total_wins ?? 0);
  const losses    = Number(entry.total_losses ?? 0);
  const bestAvg   = Number(entry.best_avg ?? 0);
  const total180s = Number(entry.total_180s ?? 0);
  const coHits    = Number(entry.co_hits ?? 0);
  const coAttempts= Number(entry.co_attempts ?? 0);
  const coPct     = coAttempts > 0 ? Math.round((coHits / coAttempts) * 100) : 0;
  const hasPlayed = wins + losses > 0;
  return (
    <Link href={`/players/${entry.id}`} asChild>
      <div className="group flex items-center gap-3 rounded-2xl cursor-pointer transition-all duration-150 hover:-translate-y-0.5 fade-in-up pm-lbrow"
        style={{ padding: "0.8rem 1.1rem", background: isTop3 && hasPlayed ? `linear-gradient(90deg, ${pColor}07, transparent 60%)` : "rgba(255,255,255,0.018)", borderLeft: `3px solid ${isTop3 && hasPlayed ? pColor + "55" : meta.color + "20"}`, animationDelay: `${idx * 35}ms` }}>
        <Pos idx={idx} />
        <div className="flex-1 min-w-0 pr-2">
          <span className="font-black uppercase text-base" style={{ fontFamily: "Oswald, sans-serif", color: isTop3 && hasPlayed ? "#fff" : "rgba(255,255,255,0.82)" }}>{entry.name}</span>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="text-xs px-1.5 py-0.5 rounded-md font-black uppercase"
              style={{ background: `${meta.color}18`, color: meta.color, border: `1px solid ${meta.color}33`, fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em", fontSize: "0.6rem" }}>
              {meta.emoji} {meta.label}
            </span>
            <span className="text-xs" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>Rd {round}</span>
          </div>
        </div>
        <div className="hidden sm:block font-mono text-sm text-center shrink-0" style={{ minWidth: "4rem" }}>
          <span style={{ color: "#22c55e" }}>{wins}</span><span style={{ color: "rgba(255,255,255,0.18)" }}>-</span><span style={{ color: "#ff005c" }}>{losses}</span>
        </div>
        <div className="hidden sm:flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "3.5rem" }}>
          <span className="font-black text-base tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: bestAvg >= 90 ? "#ffd24a" : bestAvg >= 80 ? "#22c55e" : "rgba(255,255,255,0.45)", lineHeight: 1 }}>
            {bestAvg > 0 ? bestAvg.toFixed(1) : "—"}
          </span>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>Avg</span>
        </div>
        <div className="hidden sm:flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "2.5rem" }}>
          <span className="font-black text-base tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: "#ffd24a", lineHeight: 1 }}>{total180s}</span>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>180s</span>
        </div>
        <div className="hidden md:flex flex-col items-center shrink-0 gap-0.5" style={{ minWidth: "3rem" }}>
          <span className="font-black text-base tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: coPct >= 50 ? "#00c8a0" : "rgba(255,255,255,0.4)", lineHeight: 1 }}>
            {coAttempts > 0 ? `${coPct}%` : "—"}
          </span>
          <span className="text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>CO%</span>
        </div>
      </div>
    </Link>
  );
}

function Spinner() {
  return (
    <div className="flex items-center justify-center py-24">
      <div className="w-10 h-10 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#ff005c" }} />
    </div>
  );
}

const VALID_MODES: Mode[] = ["season", "doubles", "shiftwars", "career", "achievements", "bot", "tour", "master501", "records"];

export default function Standings() {
  const me = useCurrentPlayer();
  const search = useSearch();
  // Deep-link support (e.g. a player's profile linking straight to their Shift Wars
  // or Doubles standing via /leaderboard?mode=shiftwars) — falls back to "season".
  const [mode, setMode]       = useState<Mode>(() => {
    const requested = new URLSearchParams(search).get("mode");
    return VALID_MODES.includes(requested as Mode) ? (requested as Mode) : "season";
  });
  const [careerSort, setSort] = useState<string>("wins");
  const { data: appSettings } = useSettings();
  const shiftWarsEnabled = appSettings?.shift_wars_enabled ?? false;

  const { data: leaderboard,   isLoading: seasonLoading, isError: seasonError }  = useGetLeaderboard();
  const { data: careerData,    isLoading: careerLoading, isError: careerError }   = useQuery({
    queryKey: ["leaderboard-career", careerSort],
    queryFn:  () => apiFetchJson(`/api/leaderboard/career?sortBy=${careerSort}`),
    enabled:  mode === "career",
  });
  const { data: achData,       isLoading: achLoading, isError: achError }      = useQuery({
    queryKey: ["leaderboard-achievements"],
    queryFn:  () => apiFetchJson("/api/leaderboard/achievements"),
    enabled:  mode === "achievements",
  });
  const { data: botData,       isLoading: botLoading, isError: botError }      = useQuery({
    queryKey: ["leaderboard-bot"],
    queryFn:  () => apiFetchJson("/api/leaderboard/bot"),
    enabled:  mode === "bot",
  });
  const { data: tourData,      isLoading: tourLoading, isError: tourError }     = useQuery({
    queryKey: ["leaderboard-tour"],
    queryFn:  () => apiFetchJson("/api/leaderboard/tour"),
    enabled:  mode === "tour",
  });
  const { data: m501Data,      isLoading: m501Loading, isError: m501Error }     = useQuery({
    queryKey: ["leaderboard-master501"],
    queryFn:  () => apiFetchJson("/api/master501/leaderboard"),
    enabled:  mode === "master501",
  });
  const { data: recordsData,   isLoading: recordsLoading, isError: recordsError }  = useQuery({
    queryKey: ["leaderboard-records"],
    queryFn:  () => apiFetchJson("/api/stats/checkout-records"),
    enabled:  mode === "records",
  });
  const { data: doublesData,   isLoading: doublesLoading, isError: doublesError }  = useQuery({
    queryKey: ["leaderboard-doubles"],
    queryFn:  async () => {
      const season = await apiFetchJson<any>("/api/seasons/current?leagueType=doubles");
      if (!season?.id) return [];
      return apiFetchJson(`/api/seasons/${season.id}/doubles/teams`);
    },
    enabled:  mode === "doubles",
  });
  const { data: doublesChemistryData } = useQuery({
    queryKey: ["doubles-chemistry"],
    queryFn: () => apiFetchJson("/api/doubles/chemistry"),
    enabled: mode === "doubles",
  });
  const { data: shiftWarsData, isLoading: shiftWarsLoading, isError: shiftWarsError } = useQuery({
    queryKey: ["leaderboard-shiftwars"],
    queryFn:  () => apiFetchJson("/api/shift-wars/teams"),
    enabled:  mode === "shiftwars",
  });
  const { data: shiftWarsHistoryData } = useQuery({
    queryKey: ["leaderboard-shiftwars-history"],
    queryFn:  () => apiFetchJson("/api/shift-wars/history"),
    enabled:  mode === "shiftwars",
  });

  const isLoading = { season: seasonLoading, career: careerLoading, achievements: achLoading, bot: botLoading, tour: tourLoading, master501: m501Loading, records: recordsLoading, doubles: doublesLoading, shiftwars: shiftWarsLoading }[mode];
  const isError = { season: seasonError, career: careerError, achievements: achError, bot: botError, tour: tourError, master501: m501Error, records: recordsError, doubles: doublesError, shiftwars: shiftWarsError }[mode];

  // Row-glow cosmetic lookup — leaderboard entries carry equippedGlowId,
  // resolved against the shared cosmetics catalog (same module-level cache
  // account.tsx and CosmeticsShop.tsx already use).
  const cosmeticsCatalog = useCosmeticsCatalog();
  const glowFor = (id: string | null | undefined) => glowRowStyle(cosmeticsCatalog.find(c => c.id === id));
  const cosmeticFor = (id: string | null | undefined) => cosmeticsCatalog.find(c => c.id === id);

  const active     = useMemo(() => leaderboard?.filter(e => e.status !== "ELIMINATED") ?? [], [leaderboard]);
  const eliminated = useMemo(() => leaderboard?.filter(e => e.status === "ELIMINATED") ?? [], [leaderboard]);
  const maxElo     = useMemo(() => Math.max(...(leaderboard ?? []).map(e => e.elo), 1100), [leaderboard]);
  const careerRows = (careerData ?? []) as any[];
  const maxCarElo  = useMemo(() => Math.max(...careerRows.map(e => e.elo), 1100), [careerRows]);
  const achRows    = (achData  ?? []) as any[];
  const botRows    = (botData  ?? []) as any[];
  const tourRows   = (tourData ?? []) as any[];
  const m501Rows      = (m501Data    ?? []) as any[];
  const recordsRows   = (recordsData ?? []) as any[];
  const doublesRows   = (doublesData ?? []) as any[];
  const doublesChemistryRows = Array.isArray(doublesChemistryData) ? doublesChemistryData as any[] : [];
  const shiftWarsRows = (shiftWarsData ?? []) as any[];
  const whatIfRows = useMemo(() => {
    if (mode === "season") return active.map((row:any)=>({ id:Number(row.playerId), name:row.playerName, points:Number(row.points), elo:Number(row.elo) }));
    if (mode === "doubles") return doublesRows.filter((row:any)=>!row.isEliminated).map((row:any)=>({ id:Number(row.id), name:row.teamName, points:Number(row.points), elo:Number(row.elo) }));
    if (mode === "shiftwars") return shiftWarsRows.filter((row:any)=>!row.isEliminated).map((row:any)=>({ id:Number(row.id), name:row.name, points:Number(row.points) }));
    return [];
  }, [mode, active, doublesRows, shiftWarsRows]);
  const shiftWarsHistoryRows = (shiftWarsHistoryData ?? []) as any[];
  const maxDarts   = Math.max(...botRows.map(r => r.totalDarts), 1);

  const headings: Record<Mode, string> = {
    season: "Season Standings", career: "All-Time Records",
    achievements: "Achievement Standings", bot: "Shadow Bot Rankings",
    tour: "Tour Rankings", master501: "Master-501 Rankings",
    records: "Checkout Hall of Fame", doubles: "Doubles Event Standings",
    shiftwars: "Shift Wars Standings",
  };
  const subheads: Record<Mode, React.ReactNode> = {
    season:      <><span className="live-dot" /> Ranked by points · ELO tiebreak</>,
    career:      <>Career statistics across all seasons</>,
    achievements: <>Total gamerscore from league + tour achievements</>,
    bot:         <>Practice session stats — darts thrown, 180s, checkout %</>,
    tour:        <>Tour trophy cabinet rankings across all 61 tours</>,
    master501:   <>Tier progression · win/loss · best avg · 180s · checkout %</>,
    records:     <>Highest single-leg checkouts ever recorded in practice</>,
    doubles:     <>Randomly drawn 2–3 player teams · partnership history across every season</>,
    shiftwars:   <>Fixed department teams · points only, no reroll</>,
  };

  return (
    <div className="space-y-5">

      {/* Header */}
      <div className="relative overflow-hidden" style={{ borderRadius: 24, border: "1px solid rgba(255,210,74,.3)", background: "linear-gradient(160deg, rgba(255,210,74,.16) 0%, #14102a 45%, #06060b 100%)", boxShadow: "0 20px 50px rgba(0,0,0,.55), 0 0 50px rgba(255,210,74,.08)" }}>
        <Glow x="85%" y="10%" color="#ffd24a" size={420} opacity={0.26} />
        <Glow x="8%" y="80%" color="#a855f7" size={420} opacity={0.26} />
        <DartboardBackdrop size={480} opacity={0.07} style={{ right: -170, top: -90, transform: "rotate(8deg)" }} />
        <div className="relative p-5" style={{ zIndex: 1 }}>
          <div className="flex items-center gap-2"><span className="pm-lab" style={{ color: "#ffd24a" }}>Standings</span>{mode === "season" && <span className="pm-lab">· live</span>}</div>
          <h1 className="pm-title uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "clamp(2.2rem, 10vw, 3.4rem)", letterSpacing: "0.03em", lineHeight: 0.98, marginTop: 6 }}>
            {headings[mode]}
          </h1>
          <p className="text-sm mt-2 flex items-center gap-2" style={{ color: "#a9a4bd" }}>{subheads[mode]}</p>
          {mode === "season" && active.length > 0 && (
            <div className="flex gap-2 mt-3 flex-wrap">
              <span className="pm-chip">{active.length} active</span>
              {eliminated.length > 0 && <span className="pm-chip" style={{ color: "#ff9ab8", borderColor: "rgba(255,0,92,.45)" }}>☠ {eliminated.length} eliminated</span>}
            </div>
          )}
          {mode === "season" && active.length >= 3 && (
            <div className="grid grid-cols-3 gap-2 mt-5 items-end">
              {[1, 0, 2].map(i => {
                const e = active[i]; const c = POS_COLORS[i];
                const h = i === 0 ? 132 : i === 1 ? 112 : 100;
                return (
                  <Link key={e.playerId} href={`/players/${e.playerId}`}>
                    <div className="flex flex-col items-center text-center cursor-pointer">
                      <div className="flex items-center justify-center" style={{ width: i === 0 ? 54 : 44, height: i === 0 ? 54 : 44, borderRadius: "50%", background: ["linear-gradient(180deg,#ffe58a,#d99a00)", "linear-gradient(180deg,#ffffff,#9aa6bd)", "linear-gradient(180deg,#f0b27a,#9c5a2a)"][i], color: "#141018", fontFamily: "Oswald, sans-serif", fontSize: i === 0 ? 22 : 18, boxShadow: `0 0 18px ${c}88`, marginBottom: 6 }}>{i + 1}</div>
                      <div className="w-full truncate uppercase" style={{ fontFamily: "Oswald, sans-serif", fontSize: i === 0 ? 17 : 14, letterSpacing: "0.04em", color: "#fff" }}>{e.playerName}</div>
                      <div className="w-full mt-1.5 flex flex-col items-center justify-start pt-2" style={{ height: h - 60, borderRadius: "12px 12px 4px 4px", background: `linear-gradient(180deg, ${c}55, ${c}12)`, border: `1px solid ${c}77`, boxShadow: `0 0 20px ${c}33, inset 0 1px 0 rgba(255,255,255,.25)` }}>
                        <span style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: i === 0 ? 26 : 21, color: "#fff", textShadow: `0 0 10px ${c}` }}>{e.points}</span>
                        <span className="pm-lab" style={{ fontSize: 8.5, color: "#e4e0f0" }}>pts</span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Tabs — main league standings (Season/Doubles/Shift Wars) grouped first
          and visually separated from the more niche/nuanced modes below, rather
          than one long undifferentiated row of nine tabs. */}
      {/* All boards in one sideways strip: the league tables first, then the rest (was two rows with a "More" label). */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1 [&>*]:shrink-0 [&>*]:whitespace-nowrap" style={{ scrollbarWidth: "none" }}>
        <Tab active={mode === "season"}   onClick={() => setMode("season")}   color="#ff005c"  icon={<Trophy className="w-3.5 h-3.5" />}>Season</Tab>
        <Tab active={mode === "doubles"}  onClick={() => setMode("doubles")}  color="#0066ff"  icon={<Users className="w-3.5 h-3.5" />}>Doubles</Tab>
        {shiftWarsEnabled && (
          <Tab active={mode === "shiftwars"} onClick={() => setMode("shiftwars")} color="#22c55e"  icon={<Building2 className="w-3.5 h-3.5" />}>Shift Wars</Tab>
        )}
        <span className="shrink-0 w-px h-6" style={{ background: "rgba(255,255,255,.12)" }} />
        <Tab active={mode === "career"}       onClick={() => setMode("career")}       color="#0066ff"  icon={<Target className="w-3.5 h-3.5" />}>All Time</Tab>
        <Tab active={mode === "records"}      onClick={() => setMode("records")}      color="#ff005c"  icon={<Flame className="w-3.5 h-3.5" />}>Records</Tab>
        <Tab active={mode === "achievements"} onClick={() => setMode("achievements")} color="#a855f7"  icon={<Medal className="w-3.5 h-3.5" />}>Achievements</Tab>
        <Tab active={mode === "master501"}    onClick={() => setMode("master501")}    color="#00c8a0"  icon={<Zap className="w-3.5 h-3.5" />}>Master-501</Tab>
        <Tab active={mode === "bot"}          onClick={() => setMode("bot")}          color="#00e5a0"  icon={<CircuitBoard className="w-3.5 h-3.5" />}>Shadow Bot</Tab>
        <Tab active={mode === "tour"}         onClick={() => setMode("tour")}         color="#ffd24a"  icon={<Star className="w-3.5 h-3.5" />}>Tour</Tab>
      </div>

      {/* Career sort pills */}
      {mode === "career" && (
        <div className="flex items-center gap-2 flex-wrap">
          {CAREER_SORTS.map(s => (
            <SortBtn key={s.key} active={careerSort === s.key} onClick={() => setSort(s.key)}>{s.label}</SortBtn>
          ))}
        </div>
      )}


      {/* Column headers */}
      {!isLoading && mode === "season" && (
        <div className="flex items-center gap-3 px-3 py-1.5 text-xs font-bold uppercase tracking-widest"
          style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.18)", letterSpacing: "0.12em" }}>
          <div className="w-8 text-center">#</div>
          <div className="flex-1">Player</div>
          <div className="hidden sm:block" style={{ minWidth: "3.5rem" }}>Tier</div>
          <div className="hidden sm:block text-center" style={{ minWidth: "4rem" }}>W-L</div>
          <div className="hidden sm:block" style={{ minWidth: "7rem" }}>ELO</div>
          <div className="text-right" style={{ minWidth: "3.5rem" }}>Pts</div>
        </div>
      )}
      {!isLoading && mode === "career" && (
        <div className="flex items-center gap-3 px-3 py-1.5 text-xs font-bold uppercase tracking-widest"
          style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.18)", letterSpacing: "0.12em" }}>
          <div className="w-8 text-center">#</div>
          <div className="flex-1">Player</div>
          <div className="hidden sm:block text-center" style={{ minWidth: "4.5rem" }}>W-L</div>
          <div className="hidden sm:block text-right" style={{ minWidth: "3.5rem" }}>Win%</div>
          <div className="hidden sm:block" style={{ minWidth: "7rem" }}>ELO</div>
          <div className="hidden lg:block text-right" style={{ minWidth: "3.5rem" }}>Peak</div>
          <div className="text-right" style={{ minWidth: "4rem" }}>
            {careerSort === "points" ? "Net Pts" : "Titles"}
          </div>
        </div>
      )}
      {!isLoading && mode === "doubles" && (
        <div className="flex items-center gap-3 px-3 py-1.5 text-xs font-bold uppercase tracking-widest"
          style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.18)", letterSpacing: "0.12em" }}>
          <div className="w-8 text-center">#</div>
          <div className="flex-1">Team</div>
          <div className="hidden sm:block" style={{ minWidth: "3.5rem" }}>Tier</div>
          <div className="hidden sm:block text-center" style={{ minWidth: "4rem" }}>W-L</div>
          <div className="hidden sm:block text-right" style={{ minWidth: "4rem" }}>ELO</div>
          <div className="text-right" style={{ minWidth: "3.5rem" }}>Pts</div>
        </div>
      )}
      {!isLoading && mode === "shiftwars" && (
        <div className="flex items-center gap-3 px-3 py-1.5 text-xs font-bold uppercase tracking-widest"
          style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.18)", letterSpacing: "0.12em" }}>
          <div className="w-8 text-center">#</div>
          <div className="flex-1">Team</div>
          <div className="hidden sm:block text-center" style={{ minWidth: "4rem" }}>W-L</div>
          <div className="text-right" style={{ minWidth: "3.5rem" }}>Pts</div>
        </div>
      )}

      {isLoading ? <Spinner /> : isError ? (
        <div className="pdc-card pm-empty px-6 py-12 text-center">
          <div className="font-black uppercase" style={{ fontFamily: "Oswald, sans-serif", color: "#ff005c" }}>Couldn’t load these standings</div>
          <div className="text-sm mt-2" style={{ color: "rgba(255,255,255,0.4)" }}>The server may still be waking. Try this tab again in a moment.</div>
        </div>
      ) : (
        <>
          {/* ── Season ── */}
          {mode === "season" && (
            <div className="space-y-1.5">
              {active.map((entry, idx) => {
                const isMe = !!me && entry.playerId === me.playerId;
                // "5 pts behind Graeme · 2 ahead of Robert" on your own row.
                const above = active[idx - 1], below = active[idx + 1];
                const gap = isMe ? [
                  above ? (above.points === entry.points ? `level with ${above.playerName} on points` : `${above.points - entry.points} pts behind ${above.playerName}`) : "top of the table",
                  below ? (below.points === entry.points ? `level with ${below.playerName}` : `${entry.points - below.points} ahead of ${below.playerName}`) : null,
                ].filter(Boolean).join(" · ") : null;
                return <SeasonRow key={entry.playerId} entry={entry} idx={idx} maxElo={maxElo} glow={glowFor(entry.equippedGlowId)} icon={cosmeticFor(entry.equippedProfileIconId)} tag={cosmeticFor(entry.equippedLeaderboardTagId)} isMe={isMe} gap={gap} />;
              })}
              {active.length === 0 && <div className="pdc-card pm-empty px-6 py-16 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No players yet.</div>}
              {eliminated.length > 0 && (
                <div className="mt-5 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest px-4 py-2.5 rounded-xl"
                    style={{ background: "rgba(255,0,92,0.07)", border: "1px solid rgba(255,0,92,0.14)", color: "rgba(255,0,92,0.75)", fontFamily: "Oswald, sans-serif" }}>
                    <Skull className="w-3.5 h-3.5" style={{ filter: "drop-shadow(0 0 4px rgba(255,0,92,0.7))" }} />
                    Eliminated · Season over
                  </div>
                  {eliminated.map(entry => (
                    <Link key={entry.playerId} href={`/players/${entry.playerId}`} asChild>
                      <div className="flex items-center gap-3 rounded-xl cursor-pointer transition-all hover:bg-white/[0.02]"
                        style={{ padding: "0.7rem 1.1rem", background: "rgba(255,0,92,0.03)", borderLeft: "3px solid rgba(255,0,92,0.18)" }}>
                        <div className="w-8 text-center text-lg" style={{ color: "#ff005c" }}>☠</div>
                        <div className="flex-1">
                          <span className="font-black uppercase text-sm line-through" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,100,100,0.5)" }}>{entry.playerName}</span>
                        </div>
                        <div className="hidden sm:block"><TierBadge tier={entry.tier} /></div>
                        <span className="font-mono text-sm" style={{ color: "rgba(255,255,255,0.18)" }}>{entry.wins}-{entry.losses}</span>
                        <span className="font-mono text-sm" style={{ color: "rgba(0,102,255,0.22)" }}>{entry.elo}</span>
                        <span className="font-black text-lg" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,0,92,0.3)" }}>0 pts</span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── All Time ── */}
          {mode === "career" && (
            <div className="space-y-1.5">
              {careerRows.map((entry, idx) => <CareerRow key={entry.playerId} entry={entry} idx={idx} maxElo={maxCarElo} sortKey={careerSort} glow={glowFor(entry.equippedGlowId)} icon={cosmeticFor(entry.equippedProfileIconId)} tag={cosmeticFor(entry.equippedLeaderboardTagId)} />)}
              {careerRows.length === 0 && <div className="pdc-card pm-empty px-6 py-16 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No data.</div>}
              <div className="pt-2 text-xs" style={{ color: "rgba(255,255,255,0.15)" }}>
                🏆 Season champion · Net Pts = points gained minus points lost across all wager seasons
              </div>
            </div>
          )}

          {/* ── Doubles ── */}
          {mode === "doubles" && (
            <div className="space-y-1.5">
              {doublesRows.map((team, idx) => <DoublesRow key={team.id} team={team} idx={idx} />)}
              {doublesRows.length === 0 && (
                <div className="pdc-card pm-empty px-6 py-16 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
                  Doubles draw pending — teams will appear here automatically when the new season draw completes.
                </div>
              )}
              <DoublesChemistry partnerships={doublesChemistryRows} />
            </div>
          )}

          {/* ── Shift Wars ── */}
          {mode === "shiftwars" && (
            <div className="space-y-1.5">
              {shiftWarsRows.map((team, idx) => <ShiftWarsRow key={team.id} team={team} idx={idx} />)}
              {shiftWarsRows.length === 0 && (
                <div className="pdc-card pm-empty px-6 py-16 text-center text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
                  No Shift Wars teams yet — an admin needs to set them up.
                </div>
              )}
              {shiftWarsHistoryRows.length > 0 && (
                <div className="pdc-card p-4 mt-3">
                  <div className="text-xs uppercase tracking-widest font-bold mb-2.5" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(34,197,94,0.6)" }}>
                    🏆 Monthly Champions
                  </div>
                  <div className="space-y-1.5">
                    {shiftWarsHistoryRows.map(h => (
                      <div key={h.seasonId} className="flex items-center justify-between text-sm">
                        <span style={{ color: "rgba(255,255,255,0.4)" }}>{h.seasonName}</span>
                        <span className="font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.8)" }}>
                          {h.championName} <span className="font-mono font-normal" style={{ color: "#ffd24a" }}>{h.points}pts</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Achievements ── */}
          {mode === "achievements" && (
            <div className="space-y-1.5">
              {achRows.length === 0 ? (
                <div className="pdc-card pm-empty px-6 py-16 text-center space-y-3">
                  <div className="text-4xl">🏅</div>
                  <div className="text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No achievements unlocked yet — start playing!</div>
                </div>
              ) : achRows.map((entry, idx) => <AchievementsRow key={entry.playerId} entry={entry} idx={idx} />)}
              {achRows.length > 0 && (
                <div className="pt-2 text-xs" style={{ color: "rgba(255,255,255,0.15)" }}>
                  Gamerscore: Common 5 · Uncommon 10 · Rare 25 · Epic 50 · Legendary 100 · Mythic 250 · Tour achievements vary
                </div>
              )}
            </div>
          )}

          {/* ── Shadow Bot ── */}
          {mode === "bot" && (
            <div className="space-y-1.5">
              {botRows.length === 0 ? (
                <div className="pdc-card pm-empty px-6 py-16 text-center space-y-3">
                  <div className="text-4xl">🤖</div>
                  <div className="text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No practice sessions yet — hit the Shadow Bot!</div>
                </div>
              ) : botRows.map((entry, idx) => <BotRow key={entry.playerId} entry={entry} idx={idx} maxDarts={maxDarts} />)}
              {botRows.length > 0 && (
                <div className="pt-2 text-xs" style={{ color: "rgba(255,255,255,0.15)" }}>
                  Ranked by total darts thrown · Checkout % requires ≥1 attempt
                </div>
              )}
            </div>
          )}

          {/* ── Tour ── */}
          {mode === "tour" && (
            <div className="space-y-1.5">
              {tourRows.length === 0 ? (
                <div className="pdc-card pm-empty px-6 py-16 text-center space-y-3">
                  <div className="text-4xl">🏆</div>
                  <div className="text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No tour trophies yet — enter a tour!</div>
                </div>
              ) : tourRows.map((entry, idx) => <TourRow key={entry.playerId} entry={entry} idx={idx} />)}
              {tourRows.length > 0 && (
                <div className="flex items-center gap-4 pt-2 flex-wrap">
                  {Object.entries(TIER_LABELS).map(([t, info]) => (
                    <span key={t} className="text-xs flex items-center gap-1" style={{ color: info.color }}>
                      {info.emoji} T{t} {info.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Checkout Records ── */}
          {mode === "records" && (
            <div className="space-y-2">
              {recordsRows.length === 0 ? (
                <div className="pdc-card pm-empty px-6 py-16 text-center space-y-3">
                  <div className="text-4xl">🎯</div>
                  <div className="text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No checkouts recorded yet — hit the practice board!</div>
                </div>
              ) : recordsRows.map((entry, idx) => {
                const checkout = Number(entry.highest_checkout);
                const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : null;
                const isTop3 = idx < 3;
                const checkoutColor = checkout >= 160 ? "#ff005c" : checkout >= 100 ? "#ffd24a" : checkout >= 60 ? "#00e5a0" : "rgba(255,255,255,0.55)";
                const date = entry.created_at ? new Date(entry.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
                return (
                  <Link key={entry.player_id} href={`/players/${entry.player_id}`} asChild>
                    <div className="pdc-card flex items-center gap-4 cursor-pointer transition-all hover:scale-[1.01]"
                      style={{ padding: "0.85rem 1.2rem", borderLeft: isTop3 ? `3px solid ${checkoutColor}` : undefined }}>
                      {/* Rank */}
                      <div className="w-8 text-center shrink-0">
                        {medal
                          ? <span className="text-xl">{medal}</span>
                          : <span className="font-black text-sm tabular-nums" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.25)" }}>{idx + 1}</span>
                        }
                      </div>
                      {/* Player */}
                      <div className="flex-1 min-w-0">
                        <div className="font-black uppercase truncate" style={{ fontFamily: "Oswald, sans-serif", fontSize: "1rem", letterSpacing: "0.05em", color: isTop3 ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.65)" }}>
                          {entry.player_name}
                        </div>
                        {entry.game_type_name && (
                          <div className="text-xs truncate mt-0.5" style={{ color: "rgba(255,255,255,0.3)" }}>
                            {entry.game_type_name}{date ? ` · ${date}` : ""}
                          </div>
                        )}
                      </div>
                      {/* Checkout score */}
                      <div className="text-right shrink-0">
                        <div className="font-black tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontSize: isTop3 ? "2.2rem" : "1.8rem", color: checkoutColor, textShadow: isTop3 ? `0 0 20px ${checkoutColor}60` : undefined }}>
                          {checkout}
                        </div>
                        <div className="text-xs uppercase tracking-widest mt-0.5" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif", fontSize: "0.48rem" }}>
                          CHECKOUT
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
              {recordsRows.length > 0 && (
                <div className="pt-1 text-xs" style={{ color: "rgba(255,255,255,0.15)" }}>
                  Highest single-leg checkout per player from all practice sessions · 170 is the maximum possible checkout
                </div>
              )}
            </div>
          )}

          {/* ── Master-501 ── */}
          {mode === "master501" && (
            <div className="space-y-1.5">
              {m501Rows.length === 0 ? (
                <div className="pdc-card pm-empty px-6 py-16 text-center space-y-3">
                  <div className="text-4xl">🎯</div>
                  <div className="text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>No Master-501 runs yet — start climbing the ladder!</div>
                </div>
              ) : m501Rows.map((entry, idx) => <M501Row key={entry.id} entry={entry} idx={idx} />)}
              {m501Rows.length > 0 && (
                <div className="flex items-center gap-3 pt-2 flex-wrap">
                  {Object.entries(M501_TIERS).map(([t, info]) => (
                    <span key={t} className="text-xs flex items-center gap-1" style={{ color: info.color }}>
                      {info.emoji} T{t} {info.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* What-if lives under the table now, so the table is the first thing after the podium. */}
      {!isLoading && (mode === "season" || mode === "doubles" || mode === "shiftwars") && (
        <StandingsWhatIf key={mode} rows={whatIfRows} competition={mode === "season" ? "Singles" : mode === "doubles" ? "Doubles" : "Shift Wars"} accent={mode === "season" ? "#ff005c" : mode === "doubles" ? "#0066ff" : "#22c55e"} />
      )}
    </div>
  );
}
