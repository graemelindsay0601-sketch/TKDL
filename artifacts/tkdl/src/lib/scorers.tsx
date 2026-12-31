import { useOnUndo, useSnapRef, useSnapState } from "./snap-state";
import { DartRecorderContext } from "./dart-recorder";
import { addDart } from "./dart-log";
/**
 * Game engine scorer components — each handles its own state + dart input.
 * All scorers receive: p1Name, p2Name, config (parsed from game_type), onWin(0|1, detail?), onAbandon
 */
import { type GameDart, cricketGameStats, atwGameStats } from "@/lib/game-stats";
import { TargetBoard } from "@/components/scoring/TargetBoard";
import { playWin, playWinUnlessShown, sceneLeft } from "@/lib/win-scene";
import React, { useContext,  useState, useCallback, useRef, useEffect, useMemo } from "react";
import { DartInputBoard, VisitDarts, CHECKOUTS, type Dart } from "./dartboard";
import { autoAim, cricketAutoAim, type CricketAimEntry } from "./aim";
import { AimBar } from "@/components/aim/AimBar";
import { CricketAimBar } from "@/components/aim/CricketAimBar";
import { AlertTriangle, Trophy, Zap, RotateCcw, Target, Crosshair, Maximize, Minimize, Shuffle, Grid3X3, Dices, Rabbit, Lock, Swords, Ship, EyeOff, Footprints, Award, PawPrint, ArrowDownToLine, LayoutGrid, Flame, Sun, Moon } from "lucide-react";
import { type BotConfig, botX01Visit, botCricketVisit, botSequenceVisit, botHareHoundsVisit, botHalveItVisit, botCountUpVisit, botFootballVisit, botGolfVisit, botKillerVisit, botGotchaVisit, botBaseballVisit, botScramVisit, botJDCVisit, botExponentialVisit, botShootingGalleryDart, botHighLowVisit, getOppositeSeg, botPickADoubleVisit, botNoughtsCrossesDart, botOcheRouletteVisit, botOneEightyVisit, botFivesVisit, botTennisVisit, botBattleshipShot, botBlindKillerVisit, botDonkeyDerbyVisit, botLimboVisit, botSnakesLaddersDart, botQuackshotVisit, botFightGameVisit, BOARD_ORDER } from "./bot-engine";
import { type PracticeStats, type DartThrow, type LegLog } from "./stats-types";
import { starterFor, opensLeg, resolveBullUp, corkDart, botBullThrow, type BullThrow } from "./darts-rules";
import type { X01StatsAccumulator, X01RecoveryState, CricketMarks, CricketUndoSnapshot, CricketRecoveryState, TeamX01RecoveryState, TeamCricketRecoveryState } from "./scorer-recovery";
import { CardActivationOverlay } from "@/components/CardActivationOverlay";
import { ChaosCardReveal } from "@/components/ChaosCardReveal";
import { TKDLCard } from "@/components/TKDLCard";
import { EquipCardDisplay } from "@/components/EquipCardDisplay";
import { drawChaosOptions, drawChaosLabOptions, ALL_CARDS, type CardData } from "./cards-data";
import {
  type BoardMark,
  resolveBoardMarksForDart,
  expireBoardMarksForVisitEnd,
  expireBoardMarksForLegEnd,
  placeBoardMark,
  createBoardMarkFromPrototypeCard,
  BOARD_MARK_CARD_ID_MAP,
  BOARD_MARK_PROTOTYPE_CARDS,
  BOARD_MARK_SABOTAGE_CARD_IDS,
  BOARD_MARK_MATCH_SWING_CARD_IDS,
  applyBoardMarkSabotage,
  computeMatchSwingOutcome,
  toBoardMarkDartResult,
  getBoardMarkMagnitude,
  clampX01RemainingAfterReduction,
} from "./card-clash/boardMarks";
import { cardDebugLog } from "./card-debug";
import { createMatchLogger, downloadMatchLog } from "./card-clash/matchLogger";
import type { MatchLogger } from "./card-clash/matchLogger";
import { RaceTrack, TrackStats, LivesPods, TerritoryGrid, MatchStrip, ScoreTower, LimboBar, SnakesLaddersBoard, CricketBoard, type LifePod } from "@/components/party-ui";
import "./x01-scorer.css";
import { readScorerTheme, useScorerTheme } from "@/lib/scorer-theme";
import "@/lib/scorer-classic-light.css";
import { ModernX01, type ModernMode } from "./modern-x01";
import { useScorerStyle } from "./useScorerStyle";
import { ModernCricket } from "./modern-cricket";
import { ModernParty, TargetChips } from "./modern-party";
import "./modern-x01.css";
import "./modern-cricket.css";

/**
 * Sends a match's accumulated log to the backend for later download from
 * the admin panel. Fire-and-forget — a logging failure should never
 * disrupt the match flow, so this never throws and the caller doesn't
 * need to await it.
 */
/** A single Board Mark event that happened during a visit, attached to that visit's history entry so "recent visits" clearly shows it was a bonus/penalty from a named card, not just an unexplained number. */
interface BoardMarkVisitNote {
  icon: string;
  color: string;
  /** e.g. "Hot Bull: +90 bonus", "Score Swap!", "Weakened: your next visit ×0.5" */
  text: string;
}

/** A single entry in the match-wide Chaos Lab Activity Log — persists for the whole match (capped), shown on both X01 and Cricket regardless of whether the engine has a per-visit history panel. */
interface ChaosLabActivityEntry extends BoardMarkVisitNote {
  player: 0 | 1;
  id: string;
}

const CHAOS_LAB_ACTIVITY_LOG_CAP = 20;

/** Pushes an event into both the per-visit notes (used by X01's Recent Visits) and the match-wide activity log (used by both engines) in one call, so every Chaos Lab trigger point only needs one line instead of two. */
function logChaosLabActivity(
  notesRef: React.MutableRefObject<[BoardMarkVisitNote[], BoardMarkVisitNote[]]>,
  activityLogRef: React.MutableRefObject<ChaosLabActivityEntry[]>,
  setActivityTick: (fn: (n: number) => number) => void,
  player: 0 | 1,
  note: BoardMarkVisitNote
) {
  notesRef.current[player].push(note);
  activityLogRef.current = [...activityLogRef.current, { ...note, player, id: `${Date.now()}-${Math.random()}` }].slice(-CHAOS_LAB_ACTIVITY_LOG_CAP);
  setActivityTick(n => n + 1); // activityLogRef is a ref (doesn't trigger re-render on its own) — this forces the Activity Log component to re-render
}

/**
 * Computes what a Hot or Trap trigger actually does, given the mark's
 * payload and (for score_shift) its escalation stage. Shared between X01
 * and Cricket so the magnitude/escalation math lives in exactly one place.
 */
function computeBoardMarkTriggerMagnitude(mark: BoardMark, engine: "X01" | "CRICKET", kind: "hot" | "trap"): number {
  let magnitude = getBoardMarkMagnitude(mark.target.type, engine, kind);
  const stage = Number(mark.metadata?.escalationStage ?? 0);
  if (stage > 0) {
    // Escalation: grows the longer it survives unhit, capped at +150% (stage 5).
    magnitude = Math.round(magnitude * (1 + Math.min(stage, 5) * 0.3));
  }
  return magnitude;
}

function uploadMatchLog(logger: MatchLogger, meta: { gameMode: "X01" | "CRICKET"; isChaosMode: boolean; isChaosLabMode: boolean }) {
  try {
    fetch("/api/card-clash/debug-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gameMode: meta.gameMode,
        isChaosMode: meta.isChaosMode,
        isChaosLabMode: meta.isChaosLabMode,
        logText: logger.toText(),
      }),
    }).catch(() => {}); // non-critical, ignore failures
  } catch {
    // ignore — logging must never disrupt the match
  }
}

import { useSafeTimeout } from "./use-safe-timeout";
import { useSettings } from "@/hooks/use-settings";
import { useFeature } from "@/lib/useFeature";
import * as Caller from "./caller-pack";
import { announceScore, announceBust, announceGameShot, isVoiceMuted, setVoiceMuted, getAvailableVoices, getSelectedVoiceURI, setSelectedVoiceURI, onVoicesChanged, speak } from "./voice-announcer";
import {
  type CCEffect,
  ccActivateCard, ccPreprocessDart, ccApplyVisitCap, ccInterceptBust,
  ccShouldBlockFinish, ccApplyVisitEnd, ccExpireOnTurnEnd,
  ccActivateDeferredNextTurnEffects, ccActivateDeferredNextLegEffects,
  ccEvaluateConditionalWildcards, ccEvaluateOpponentWildcards, ccApplyPenaltyBlockingIfNeeded,
  ccValidateCheckoutOnlyCards, ccValidateExactFinishCards,
  ccApplyCricketMarkEffects, ccApplyCricketScoreEffects, ccBlockClosing,
  ccPenaltyPerMark, ccBonusPerMark,
  ccPreprocessCricketDart, CARD_CLASH_CRICKET_NUMS,
} from "./card-effect-engine";
import { reportVisit } from "@/features/clips/moments";

// Cricket helpers
const firstOpenCricketSegment = (marks?: number[]): number => {
  if (!marks) return 20;
  const NUMS = [20, 19, 18, 17, 16, 15, 25];
  for (let i = 0; i < NUMS.length; i += 1) {
    if ((marks[i] ?? 0) < 3) return NUMS[i];
  }
  return 20;
};

function useFullscreen() {
  const [fs, setFs] = useState(false);
  // iOS Safari (including "Add to Home Screen" PWAs) never implements the
  // Fullscreen API for arbitrary elements — requestFullscreen/webkitRequestFullscreen
  // are both simply undefined on document.documentElement there (it's only ever
  // supported on <video> via webkitEnterFullscreen). Calling toggle() in that case
  // silently does nothing, which reads to players as "the button doesn't work" —
  // so callers should use `supported` to hide the control entirely rather than
  // show a button that can never do anything on iPhone/iPad.
  const supported = typeof document !== "undefined" && !!(
    document.documentElement.requestFullscreen ||
    (document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen
  );
  useEffect(() => {
    const onChange = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => { document.removeEventListener("fullscreenchange", onChange); document.removeEventListener("webkitfullscreenchange", onChange); };
  }, []);
  const enter = () => {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
    (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.())?.catch(() => {});
  };
  const exit = () => {
    const doc = document as Document & { webkitExitFullscreen?: () => void };
    (document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.() as unknown as Promise<void>)?.catch?.(() => {});
  };
  const toggle = () => (fs ? exit() : enter());
  return { fs, toggle, enter, supported };
}

function useOrientation() {
  const [landscape, setLandscape] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(orientation: landscape)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(orientation: landscape)");
    const handler = (e: MediaQueryListEvent) => setLandscape(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return landscape;
}

// ── Shared chrome ─────────────────────────────────────────────────────────────
const P_COLOR = (i: number) => i === 0 ? "#22c55e" : "#ee0a78";

function PlayerCard({ name, score, scoreSuffix = "", turn, active, sub }: {
  name: string; score: string | number; scoreSuffix?: string;
  turn: boolean; active: boolean; sub?: string;
}) {
  return (
    <div className={`pdc-card pm-score-card p-4 text-center relative overflow-hidden transition-all duration-200${active ? " is-on" : ""}`}
      style={{
        ["--pc" as any]: P_COLOR(turn ? 1 : 0),
        borderColor: active ? P_COLOR(turn ? 1 : 0) : "rgba(255,255,255,0.06)",
        boxShadow: active ? `0 0 20px ${P_COLOR(turn ? 1 : 0)}22` : undefined,
      }}>
      {active && <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background: P_COLOR(turn ? 1 : 0) }} />}
      <div className="sc-pname text-xs font-bold uppercase tracking-widest mb-1"
        style={{ fontFamily: "Oswald, sans-serif", color: P_COLOR(turn ? 1 : 0), opacity: active ? 1 : 0.4 }}>
        {name}
      </div>
      <div className="sc-pscore font-black leading-none"
        style={{ fontFamily: "Oswald, sans-serif", fontSize: "3rem", color: active ? "#fff" : "rgba(255,255,255,0.3)" }}>
        {score}{scoreSuffix}
      </div>
      {sub && <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>{sub}</div>}
    </div>
  );
}

function dartChipStyle(dart: string): React.CSSProperties {
  if (dart === "DB")                       return { background: "rgba(255,0,92,0.18)",  color: "#ff005c", border: "1px solid rgba(255,0,92,0.4)" };
  if (dart === "Bull")                     return { background: "rgba(255,0,92,0.12)",  color: "#ff6b9d", border: "1px solid rgba(255,0,92,0.3)" };
  if (dart.startsWith("T"))               return { background: "rgba(0,210,150,0.14)", color: "#00d296", border: "1px solid rgba(0,210,150,0.35)" };
  if (dart.startsWith("D"))               return { background: "rgba(255,210,74,0.14)",color: "#ffd24a", border: "1px solid rgba(255,210,74,0.35)" };
  return                                       { background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.55)", border: "1px solid rgba(255,255,255,0.12)" };
}

function CheckoutBar({ checkout, playerName, playerIdx, active }: { checkout: string; playerName: string; playerIdx: 0|1; active?: boolean }) {
  const darts = checkout.split(" ");
  const accent = P_COLOR(playerIdx);
  return (
    <div className={`x01-checkout rounded-xl px-4 py-3 flex items-center gap-3${active ? " x01-checkout--active" : ""}`}
      style={{ background: "rgba(255,255,255,0.03)", border: `1px solid ${accent}33` }}>
      <div className="shrink-0">
        <div className="text-xs font-black uppercase tracking-widest" style={{ color: accent, fontFamily: "Oswald, sans-serif", fontSize: "0.55rem" }}>
          {playerName} CHECKOUT
        </div>
      </div>
      <div className="flex items-center gap-2 flex-1 justify-center flex-wrap">
        {darts.map((d, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span className="px-3 py-1 rounded-lg text-sm font-black"
              style={{ fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em", ...dartChipStyle(d) }}>
              {d}
            </span>
            {i < darts.length - 1 && (
              <span style={{ color: "rgba(255,255,255,0.15)", fontSize: "0.7rem" }}>→</span>
            )}
          </div>
        ))}
      </div>
      <div className="shrink-0 text-xs font-black" style={{ color: "rgba(255,255,255,0.15)", fontFamily: "Oswald, sans-serif" }}>
        {darts.length}🎯
      </div>
    </div>
  );
}

function TurnBanner({ name, turn, msg, className = "" }: { name: string; turn: 0 | 1; msg?: string; className?: string }) {
  return (
    <div className={`sc-turn flex items-center justify-center gap-2 text-sm ${className}`}
      style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif", ["--pc" as any]: P_COLOR(turn) }}>
      <Zap className="w-3.5 h-3.5" style={{ color: P_COLOR(turn) }} />
      <span style={{ color: P_COLOR(turn), fontWeight: 700 }}>{name}</span>
      <span className="uppercase tracking-wider text-xs">{msg ?? "— enter your score"}</span>
    </div>
  );
}

function BustBanner({ msg }: { msg: string }) {
  return (
    <div className="x01-bust-banner flex items-center justify-center gap-2 text-sm font-bold uppercase"
      style={{ color: "#ff005c", fontFamily: "Oswald, sans-serif" }}>
      <AlertTriangle className="w-4 h-4" /> {msg}
    </div>
  );
}

function AbandonBtn({ onAbandon }: { onAbandon: () => void }) {
  return (
    <button onClick={onAbandon} className="w-full text-xs py-2 rounded-lg uppercase tracking-widest"
      style={{ color: "rgba(255,255,255,0.2)", background: "transparent", border: "1px solid rgba(255,255,255,0.06)", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}>
      Abandon Match
    </button>
  );
}

/** Card Clash: lets a tester grab the match's structured log immediately, without needing admin panel access — works for Solo vs CPU too, which has no server-side match record at all. */
function DownloadMatchLogBtn({ logger }: { logger: MatchLogger }) {
  return (
    <button onClick={() => downloadMatchLog(logger)} className="w-full text-xs py-2 rounded-lg uppercase tracking-widest"
      style={{ color: "rgba(255,255,255,0.25)", background: "transparent", border: "1px solid rgba(255,255,255,0.06)", fontFamily: "Oswald, sans-serif", cursor: "pointer" }}>
      Download Match Log
    </button>
  );
}

// accentColor is an optional SCORER_THEME cosmetic override — undefined/null
// renders exactly as before (default border), so every existing call site
// that doesn't pass it is pixel-identical to pre-cosmetic behaviour.
function SectionCard({ children, accentColor }: { children: React.ReactNode; accentColor?: string | null }) {
  return (
    <div className={`pdc-card p-3${accentColor ? "" : " sc-section"}`} style={{
      borderColor: accentColor ? `${accentColor}66` : "rgba(255,255,255,0.07)",
      boxShadow: accentColor ? `0 0 14px ${accentColor}22` : undefined,
    }}>{children}</div>
  );
}

/** Card Clash: shows a brief toast when a card effect activates + a persistent bar of currently-live effects.
 *  Each live effect pill is clickable — reopens a popover with the full card art/effect text so players
 *  can re-check what an active effect actually does mid-match. */
function CCEffectsHUD({ effects, names, lastActivation }: {
  effects: CCEffect[];
  names: [string, string];
  lastActivation?: { cardName: string; player: 0 | 1; key: string } | null;
}) {
  const [toast, setToast] = useState<{ key: string; text: string; buff: boolean } | null>(null);
  const [viewing, setViewing] = useState<CCEffect | null>(null);
  const lastKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!lastActivation || lastActivation.key === lastKeyRef.current) return;
    lastKeyRef.current = lastActivation.key;
    // Try to determine buff/debuff from the card's own data (GOOD vs BAD category)
    const cardDef = ALL_CARDS.find(c => c.name === lastActivation.cardName);
    const buff = cardDef ? cardDef.category.endsWith("GOOD") : true;
    setToast({
      key: lastActivation.key,
      text: `${lastActivation.cardName} → ${names[lastActivation.player]}`,
      buff,
    });
  }, [lastActivation]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const live = effects.filter(e => !e.hudHidden).filter(e => e.status === "active" || e.status === "pending" || e.status === "deferred_next_turn" || e.status === "deferred_next_leg");
  const viewingCard = viewing ? ALL_CARDS.find(c => c.name === viewing.cardName) : null;

  return (
    <>
      {toast && (
        <div style={{
          position: "fixed", top: 10, left: "50%", transform: "translateX(-50%)", zIndex: 2500,
          padding: "8px 18px", borderRadius: "999px",
          background: toast.buff ? "linear-gradient(135deg,#00cc66,#008844)" : "linear-gradient(135deg,#ff3b3b,#a30000)",
          color: "#fff", fontWeight: 900, fontSize: "0.75rem", letterSpacing: "0.04em",
          boxShadow: "0 6px 24px rgba(0,0,0,0.5)", fontFamily: "Oswald, sans-serif",
          display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap",
        }}>
          <Zap size={13} /> {toast.text}
        </div>
      )}
      {live.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {live.map((e, i) => {
            const buff = e.status === "active";
            return (
              <button
                key={`${e.cardName}-${e.affectsPlayer}-${i}`}
                onClick={() => setViewing(e)}
                style={{
                  fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.03em",
                  padding: "2px 8px", borderRadius: "999px", fontFamily: "Oswald, sans-serif",
                  color: buff ? "#4dffa0" : "#ff6b6b",
                  background: buff ? "rgba(0,200,100,0.12)" : "rgba(255,60,60,0.12)",
                  border: `1px solid ${buff ? "rgba(0,200,100,0.35)" : "rgba(255,60,60,0.35)"}`,
                  cursor: "pointer",
                }}
              >
                ⚡ {e.cardName} · {names[e.affectsPlayer].split(" ")[0]}
              </button>
            );
          })}
        </div>
      )}
      {viewing && (
        <div
          onClick={() => setViewing(null)}
          style={{
            position: "fixed", inset: 0, zIndex: 2600, background: "rgba(0,0,0,0.6)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: "20px",
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="pdc-card"
            style={{ padding: "20px", maxWidth: "320px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px" }}
          >
            {viewingCard ? (
              <TKDLCard card={viewingCard} size="sm" locked={false} />
            ) : (
              <div style={{ fontSize: "26px" }}>⚡</div>
            )}
            <div style={{ textAlign: "center" }}>
              <div style={{ fontWeight: 900, fontSize: "15px", color: "#fff", fontFamily: "Oswald, sans-serif", letterSpacing: "0.04em" }}>
                {viewing.cardName}
              </div>
              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)", marginTop: "2px", fontFamily: "Oswald, sans-serif" }}>
                Affecting {names[viewing.affectsPlayer]}
              </div>
              {viewingCard && (
                <div style={{ fontSize: "13px", color: "rgba(255,255,255,0.75)", marginTop: "10px", lineHeight: 1.4 }}>
                  {viewingCard.effect}
                </div>
              )}
            </div>
            <button
              onClick={() => setViewing(null)}
              style={{
                marginTop: "4px", padding: "8px 20px", borderRadius: "10px", border: "none",
                background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.7)",
                fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "12px",
                letterSpacing: "0.05em", textTransform: "uppercase", cursor: "pointer",
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// Chaos Lab: shared Board Mark visual identity — used by both the HUD panel
// and the dartboard's marked-segment highlighting, so they always match.
const BOARD_MARK_ICON: Record<BoardMark["type"], string> = { hot: "\u{1F525}", cold: "\u2744\uFE0F", trap: "\u26A0\uFE0F", shield: "\u{1F6E1}\uFE0F" };
const BOARD_MARK_COLOR: Record<BoardMark["type"], string> = { hot: "#ff8a3d", cold: "#5ec8ff", trap: "#ff4d4d", shield: "#7cf29c" };
/** Unstable marks (metadata.isUnstable) show this instead of their real type/color, everywhere they're displayed — until they actually trigger, nobody (including the drawer) is told whether it's Hot or Trap. */
const UNSTABLE_ICON = "\u{1F3B2}"; // dice
const UNSTABLE_COLOR = "#c084fc"; // purple, distinct from all 4 real type colors

/** Converts active Board Marks into the DartInputBoard's markedSegments prop shape. Bull → segment 25; numbers/trebles/doubles use their own value. */
/** Compact magnitude/effect label for a mark — shared between the dartboard button badge and BoardMarksHUD so they can never say different things about the same mark. verbose=true (HUD, more room) adds context like "next visit"/"to them"; the compact dartboard badge omits it. */
function boardMarkShortLabel(mark: BoardMark, engine: "X01" | "CRICKET", verbose = false): string {
  if (mark.metadata?.isUnstable) return "???";
  const payload = (mark.metadata?.payload as string) ?? "score_shift";
  if (payload === "swap_scores") return "SWAP";
  if (payload === "double_next_visit") return verbose ? "×2 next visit" : "×2";
  if (payload === "weaken_next_visit") return verbose ? "×0.5 next visit" : "×0.5";
  if (payload === "leech_score") {
    const pct = mark.createdByCardId === "prototype_parasite" ? "35%" : "50%";
    return verbose ? `${pct} to them` : pct;
  }
  if (mark.type === "hot") {
    const mag = computeBoardMarkTriggerMagnitude(mark, engine, "hot");
    return engine === "X01" ? `−${mag}` : `+${mag}`;
  }
  if (mark.type === "trap") {
    const mag = computeBoardMarkTriggerMagnitude(mark, engine, "trap");
    return engine === "X01" ? `+${mag}` : `−${mag}`;
  }
  return ""; // Cold/Shield never carry a score effect — no label needed
}

function boardMarksToSegments(marks: BoardMark[], engine: "X01" | "CRICKET"): { segment: number; color: string; icon: string; requiredMult?: 2 | 3; magnitudeLabel: string }[] {
  const out: { segment: number; color: string; icon: string; requiredMult?: 2 | 3; magnitudeLabel: string }[] = [];
  for (const m of marks) {
    const color = m.metadata?.isUnstable ? UNSTABLE_COLOR : BOARD_MARK_COLOR[m.type];
    const icon = m.metadata?.isUnstable ? UNSTABLE_ICON : BOARD_MARK_ICON[m.type];
    const magnitudeLabel = boardMarkShortLabel(m, engine);
    const requiredMult: 2 | 3 | undefined = m.target.type === "treble" ? 3 : m.target.type === "double" ? 2 : undefined;
    if (m.target.type === "bull") {
      out.push({ segment: 25, color, icon, magnitudeLabel });
    } else if (m.target.value === "any") {
      // Leg-wide category marks (every treble/double 15-20) — highlight all matching numbers, since there's no single button to point at.
      for (let n = 15; n <= 20; n++) out.push({ segment: n, color, icon, requiredMult, magnitudeLabel });
    } else if (typeof m.target.value === "number") {
      out.push({ segment: m.target.value, color, icon, requiredMult, magnitudeLabel });
    }
  }
  return out;
}

/** Chaos Lab: shows currently active Board Marks as small badges — target, type, and who placed it. Tap any one for the full card detail. */
/**
 * Chaos Lab: a persistent, match-wide record of what happened — works on
 * both X01 and Cricket, regardless of whether the engine has a per-visit
 * "Recent Visits" history panel (Cricket doesn't). Shows the most recent
 * events first, capped at CHAOS_LAB_ACTIVITY_LOG_CAP. This is the primary
 * "what happened so far" surface for Cricket; on X01 it complements
 * Recent Visits rather than replacing it.
 */
function ChaosLabActivityLog({ entries, names }: { entries: ChaosLabActivityEntry[]; names: [string, string] }) {
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" style={{ maxWidth: "340px", margin: "0 auto" }}>
      <div style={{ fontSize: "0.6rem", fontWeight: 800, letterSpacing: "0.12em", color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif", textAlign: "center" }}>
        CHAOS LAB ACTIVITY
      </div>
      <div style={{ maxHeight: "160px", overflowY: "auto", display: "flex", flexDirection: "column-reverse", gap: "2px" }}>
        {[...entries].reverse().map((e) => (
          <div key={e.id} style={{ display: "flex", alignItems: "baseline", gap: "6px", fontSize: "0.65rem", fontFamily: "Oswald, sans-serif", padding: "1px 4px" }}>
            <span>{e.icon}</span>
            <span style={{ color: P_COLOR(e.player), fontWeight: 700, flexShrink: 0 }}>{names[e.player]}</span>
            <span style={{ color: e.color }}>{e.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}


/** Chaos Lab: shows currently active Board Marks as small badges — target, type, and who placed it. Tap any one for the full card detail. */
function BoardMarksHUD({ marks, names, engine, viewerIdx }: { marks: BoardMark[]; names: [string, string]; engine: "X01" | "CRICKET"; viewerIdx: 0 | 1 }) {
  const [viewing, setViewing] = useState<BoardMark | null>(null);
  if (marks.length === 0) return null;
  const ICON = BOARD_MARK_ICON;
  const COLOR = BOARD_MARK_COLOR;
  const TYPE_LABEL: Record<BoardMark["type"], string> = { hot: "HOT", cold: "COLD", trap: "TRAP", shield: "SHIELD" };

  const cardNameFor = (m: BoardMark) => BOARD_MARK_PROTOTYPE_CARDS.find(c => c.id === m.createdByCardId)?.name;
  const viewingCardName = viewing ? cardNameFor(viewing) : undefined;
  const viewingCardDef = viewingCardName ? ALL_CARDS.find(c => c.name === viewingCardName) : undefined;

  return (
    <>
    <div className="flex flex-col gap-1.5" style={{ maxWidth: "340px", margin: "0 auto" }}>
      <div style={{ fontSize: "0.6rem", fontWeight: 800, letterSpacing: "0.12em", color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif", textAlign: "center" }}>
        ACTIVE BOARD MARKS — TAP FOR DETAILS
      </div>
      {marks.map((m) => {
        const isUnstable = !!m.metadata?.isUnstable;
        const displayType: BoardMark["type"] | "unstable" = isUnstable ? "unstable" : m.type;
        const displayColor = isUnstable ? UNSTABLE_COLOR : COLOR[m.type];
        const displayIcon = isUnstable ? UNSTABLE_ICON : ICON[m.type];
        const displayLabel = isUnstable ? "???" : TYPE_LABEL[m.type];

        const label = m.target.type === "bull" ? "Bull"
          : m.target.value === "any" ? (m.target.type === "treble" ? "Every Treble" : m.target.type === "double" ? "Every Double" : "Every Number")
          : m.target.type === "number" ? `${m.target.value} bed`
          : m.target.type === "treble" ? `T${m.target.value}`
          : `D${m.target.value}`;
        const ownerIdx = (Number(m.ownerPlayerId) === 0 ? 0 : 1) as 0 | 1;
        const isSteal = !!m.metadata?.steal;
        const payload = (m.metadata?.payload as string) ?? "score_shift";
        const escalationStage = Number(m.metadata?.escalationStage ?? 0);

        // Plain-language "who does this affect" line, from the current viewer's perspective
        let affects: string;
        if (m.type === "shield") {
          affects = ownerIdx === viewerIdx ? "Protects you" : `Protects ${names[ownerIdx]}`;
        } else if (m.appliesTo === "neutral" || m.appliesTo === "both") {
          affects = isSteal ? "Race — hit it before they do (steals from them)" : "Race — either player can trigger it";
        } else {
          const affectedIdx = (Number(m.affectedPlayerId ?? "0") === 0 ? 0 : 1) as 0 | 1;
          const isYou = affectedIdx === viewerIdx;
          if (isUnstable) affects = "Nobody knows if this helps or hurts yet";
          else if (m.type === "cold") affects = isYou ? "Blocks YOUR trigger there" : `Blocks ${names[affectedIdx]}'s trigger there`;
          else affects = isYou ? "Punishes YOU if you hit it" : `Punishes ${names[affectedIdx]} if hit`;
        }

        // Magnitude/effect label — every payload gets an unambiguous label,
        // never just a bare "bonus". Uses the same shared computation as
        // the dartboard button badge (boardMarkShortLabel) so the two can
        // never say different things about the same mark. Escalation adds
        // a "(stage N)" note here since the HUD has room for it, unlike
        // the compact dartboard badge.
        let magnitudeLabel = boardMarkShortLabel(m, engine, true);
        if ((m.type === "hot" || m.type === "trap") && !isUnstable && payload === "score_shift" && escalationStage > 0) {
          magnitudeLabel += ` (stage ${escalationStage})`;
        }

        return (
          <button
            key={m.id}
            onClick={() => setViewing(m)}
            style={{
              display: "flex", alignItems: "center", gap: "8px",
              padding: "5px 10px", borderRadius: "8px", fontFamily: "Oswald, sans-serif",
              background: `${displayColor}14`,
              border: `1px solid ${displayColor}44`,
              cursor: "pointer", textAlign: "left", width: "100%",
            }}
          >
            <span style={{ fontSize: "1rem", flexShrink: 0 }}>{displayIcon}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: "6px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.72rem", fontWeight: 900, letterSpacing: "0.04em", color: displayColor }}>{displayLabel}</span>
                <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#fff" }}>{label}</span>
                {isSteal && <span style={{ fontSize: "0.55rem", fontWeight: 800, color: "#ffd24a", background: "rgba(255,210,74,0.15)", padding: "1px 5px", borderRadius: "999px" }}>STEAL</span>}
                {magnitudeLabel && <span style={{ fontSize: "0.68rem", fontWeight: 800, color: displayColor, marginLeft: "auto" }}>{magnitudeLabel}</span>}
              </div>
              <div style={{ fontSize: "0.62rem", color: "rgba(255,255,255,0.5)", lineHeight: 1.3 }}>{affects}</div>
            </div>
          </button>
        );
      })}
    </div>
    {viewing && (
      <div
        onClick={() => setViewing(null)}
        style={{
          position: "fixed", inset: 0, zIndex: 2600, background: "rgba(0,0,0,0.6)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: "20px",
        }}
      >
        <div
          onClick={e => e.stopPropagation()}
          className="pdc-card"
          style={{ padding: "20px", maxWidth: "320px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px" }}
        >
          {viewingCardDef && !viewing.metadata?.isUnstable ? (
            <TKDLCard card={viewingCardDef} size="sm" locked={false} />
          ) : (
            <div style={{ fontSize: "26px" }}>{viewing.metadata?.isUnstable ? UNSTABLE_ICON : ICON[viewing.type]}</div>
          )}
          <div style={{ textAlign: "center" }}>
            <div style={{ fontWeight: 900, fontSize: "15px", color: "#fff", fontFamily: "Oswald, sans-serif", letterSpacing: "0.04em" }}>
              {viewing.metadata?.isUnstable ? "Unstable (type hidden)" : (viewingCardName ?? TYPE_LABEL[viewing.type])}
            </div>
            {viewingCardDef && (
              <div style={{ fontSize: "13px", color: "rgba(255,255,255,0.75)", marginTop: "10px", lineHeight: 1.4 }}>
                {viewing.metadata?.isUnstable
                  ? "This mark is either Hot (reward) or Trap (penalty) — nobody, including whoever drew it, knows which until someone actually hits it."
                  : viewingCardDef.effect}
              </div>
            )}
          </div>
          <button
            onClick={() => setViewing(null)}
            style={{
              marginTop: "4px", padding: "8px 20px", borderRadius: "10px", border: "none",
              background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.7)",
              fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "12px",
              letterSpacing: "0.05em", textTransform: "uppercase", cursor: "pointer",
            }}
          >
            Close
          </button>
        </div>
      </div>
    )}
    </>
  );
}

/** Full-height layout: portrait = top/bottom stack; landscape = left/right split */
function ScorerLayout({ top, bot }: { top: React.ReactNode; bot: React.ReactNode }) {
  const landscape = useOrientation();
  // Same light/dark setting as the new scorers (one switch for every scorer on this device).
  const theme = useScorerTheme();
  const themeCls = theme.light ? " sc-light" : "";
  const themeBtn = (
    <button className="sc-theme" aria-label={theme.label} title={theme.label} onClick={theme.toggle}>
      {theme.light ? <Moon size={16} /> : <Sun size={16} />}
    </button>
  );

  // Same ground as the new X01/Cricket scorers, so every game looks like one set.
  const siteBg: React.CSSProperties = {
    background: "radial-gradient(120% 55% at 50% 0%, #2a0a1c 0%, #0b0a12 62%)",
  };

  if (landscape) {
    return (
      <div className={`sc-root${themeCls}`} style={{ height: "100dvh", display: "flex", flexDirection: "row", overflow: "hidden", position: "relative", ...siteBg }}>
        {themeBtn}
        <div style={{
          flex: "0 0 44%", overflowY: "auto", padding: "0.5rem 0.75rem",
          borderRight: "1px solid rgba(255,255,255,0.06)",
        }}>
          {top}
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "0.5rem 0.75rem" }}>
          {bot}
        </div>
      </div>
    );
  }

  return (
    <div className={`sc-root${themeCls}`} style={{
      height: "100dvh", width: "100%", display: "flex", flexDirection: "column",
      overflow: "hidden", padding: "0 0.5rem", position: "relative", ...siteBg,
    }}>
      {themeBtn}
      <div style={{ flex: 1, overflowY: "auto", minHeight: 0, paddingTop: "0.5rem" }}>{top}</div>
      <div style={{ flexShrink: 0, paddingBottom: "0.5rem" }}>{bot}</div>
    </div>
  );
}

// ── X01 Scorer ─────────────────────────────────────────────────────────────────
/** Boss Battle progress from the party-style scorers (Around the World, Halve-It, Killer). */
export type BossProgress = { mine: number; theirs: number; of: number; round?: number; rounds?: number };

/** "Call it here" (tournaments): the score as it stands, and a way to send the match's darts and stats so far. */
export type CallItState = { mode: "x01" | "cricket"; setPlay: boolean; sets: [number, number]; legs: [number, number]; leg: [number, number] };
/** "Resume match" (tournaments): start from a score already played elsewhere, at the start of the next leg. */
export type ResumeFrom = { sets: [number, number]; legs: [number, number]; starter: 0 | 1 };
export type CallItHandle = { current: { peek: () => CallItState; finish: () => void } | null };

export type LiveScoreState = { mode: "x01" | "cricket"; scores: [number, number]; turn: 0 | 1; detail?: [string, string]; currentPlayer?: string; lastVisit?: string; checkout?: string };

/** Segments that score 0 for this player under the live effects (Boss Battle / Board Curse): shown struck through on the new pad. */
function deadKeysFor(effects: CCEffect[], player: number): number[] {
  const live = effects.filter(e => !e.hudHidden).filter(e => e.status === "active" && e.affectsPlayer === player);
  const out = new Set<number>();
  for (const e of live) {
    for (const n of e.segmentBlock ?? []) out.add(n);
    if (e.lockdownSegment !== undefined) for (const n of [...Array.from({ length: 20 }, (_, k) => k + 1), 25]) if (n !== e.lockdownSegment) out.add(n);
  }
  return [...out];
}

export function X01Scorer({ resumeFrom, callItRef, p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, onLiveState, legs: legsProp, setsToWin = 0, legsToWinSet = 3, soloMode = false, cardEffects = [], onCardsUsedChange, onLegStart, onVisitStart, topBanner, newScoringUI, scorerThemeColor, initialRecovery, onRecoveryState, firstThrower = 0, botVisitPlanner, botCorkPlanner, onDartLog, partnerVisitPlanner, aimRecording = false }: {
  resumeFrom?: ResumeFrom;
  callItRef?: CallItHandle;
  p1Name: string; p2Name: string;
  config: {
    startingScore: number;
    // Custom / Handicap: lets each player start on their own independent
    // score (e.g. Player 1 on 501, Player 2 on 301) instead of the one
    // shared `startingScore` every other X01 game type uses. Optional and
    // additive — a config without these behaves exactly as before.
    p1StartingScore?: number;
    p2StartingScore?: number;
    doubleIn?: boolean; doubleOut?: boolean; trebleOut?: boolean; masterOut?: boolean; bullFinish?: boolean; noTrebles?: boolean; legs?: number; bustResetTo?: number;
    /** Soft-tip: both bulls score 50 (and finish), and a per-leg round limit is decided by a cork at the bull. */
    fatBull?: boolean; roundLimit?: number
  };
  botConfig?: BotConfig;
  onWin: (w: 0 | 1, detail?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  onLiveState?: (state: LiveScoreState) => void;
  legs?: number;
  setsToWin?: number;
  legsToWinSet?: number; soloMode?: boolean;
  cardEffects?: any[];
  /** Card Clash: fires with every card activation (equip mode AND chaos mode, both players) for reward reporting. */
  onCardsUsedChange?: (log: { cardId: string; usedBy: 0 | 1 }[]) => void;
  /** Boss Battle: fires once when leg N begins (1-indexed, including leg 1 on mount) so a
   *  wrapper outside the scorer can rotate in a different fixed set of cardEffects per leg
   *  without the scorer needing to know anything about bosses itself. */
  onLegStart?: (legNumber: number) => void;
  /** Board Curse: fires every time a fresh visit begins, for whoever's turn it now is,
   *  so a wrapper outside the scorer can roll a new random curse before darts land —
   *  independent of Chaos Mode, which has its own separate visit-start effect below. */
  onVisitStart?: (turn: 0 | 1) => void;
  /** Board Curse (and anything else that needs it): extra content rendered as the very
   *  first item inside the scorer's own scrollable top region — NOT as a sibling above
   *  the scorer. ScorerLayout below claims the full 100dvh for itself, so any content
   *  placed outside/above it in the page adds real document height on top of that and
   *  pushes the whole scorer (including the pinned keypad) off the bottom of the screen
   *  on mobile, forcing a scroll just to see it. Rendering it in here instead keeps it
   *  inside the same already-scrollable, already-correctly-sized region so it's visible
   *  immediately without adding any extra page height. */
  topBanner?: React.ReactNode;
  newScoringUI?: boolean;
  /** SCORER_THEME cosmetic: accent colour for the live scoring surface's SectionCard.
   *  Only ever supplied by practice.tsx (own-account solo practice) — undefined/null
   *  everywhere else renders exactly as before. */
  scorerThemeColor?: string | null;
  initialRecovery?: X01RecoveryState;
  onRecoveryState?: (state: X01RecoveryState) => void;
  /** Who throws first in leg 1 (bull-up winner). Player indices never swap: the bot is always index 1. */
  firstThrower?: 0 | 1;
  /** Career: deterministic bot visits (seeded) so the server can verify them. Default: shared planner with Math.random. */
  botVisitPlanner?: (ctx: { remaining: number; opened: boolean }) => Dart[];
  /** Every dart thrown in the match, in order (after undo). The canonical log the shared rules replay. */
  onDartLog?: (darts: Dart[]) => void;
  /** Soft-tip cork: the bot's seeded cork dart (Career); defaults to a bull throw from the bot's accuracy. */
  botCorkPlanner?: (ctx: { legNo: number; throwIndex: number }) => Dart;
  /**
   * Career pairs: player 0 is a team whose visits alternate between you and a seeded partner. Called at the
   * start of each of player 0's visits; returns the partner's darts when it is their visit, or null for yours.
   * While set, undo stays inside your own current visit (visits alternate between four throwers).
   */
  partnerVisitPlanner?: (ctx: { remaining: number; opened: boolean }) => Dart[] | null;
  /** Aim recording (Practice, per-dart entry): each dart's log entry gets what it was thrown at. See lib/aim.ts. */
  aimRecording?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  // Aim recording: the aim for the next dart, kept in a ref so handleDart reads this render's value.
  // `aimPick` is the player's own choice for this visit (cleared when the visit ends).
  const aimNowRef = useRef<{ aim: string; set: boolean } | null>(null);
  const { startingScore = 501, p1StartingScore, p2StartingScore, doubleIn = false, doubleOut = true, trebleOut = false, masterOut = false, bullFinish = false, noTrebles = false, legs: configLegs, bustResetTo, fatBull = false, roundLimit } = config;
  const legs = legsProp ?? configLegs;
  const setsNeeded  = setsToWin > 0 ? Math.ceil(setsToWin / 2) : 0;
  const legsNeeded  = setsToWin > 0 ? Math.ceil(legsToWinSet / 2) : (legs ? Math.ceil(legs / 2) : 0);

  // Per-player starting scores — defaults both to the shared `startingScore`
  // so every existing (non-handicap) game type behaves exactly as before;
  // only a Custom/Handicap game type sets p1StartingScore/p2StartingScore to
  // different values. Memoized so it's referentially stable for the
  // dependency arrays below (a fresh array every render would otherwise
  // recreate handleWin's callback on every render).
  const startingScores = useMemo<[number, number]>(
    () => [p1StartingScore ?? startingScore, p2StartingScore ?? startingScore],
    [startingScore, p1StartingScore, p2StartingScore],
  );

  const [scores, setScores]         = useSnapState<[number, number]>("X01Scorer.scores", () => initialRecovery?.scores ?? startingScores);
  const [legWins, setLegWins]       = useSnapState<[number, number]>("X01Scorer.legWins", () => initialRecovery?.legWins ?? resumeFrom?.legs ?? [0, 0]);
  const [setWins, setSetWins]       = useSnapState<[number, number]>("X01Scorer.setWins", () => initialRecovery?.setWins ?? resumeFrom?.sets ?? [0, 0]);
  const [legHistory, setLegHistory] = useSnapState<(0|1)[]>("X01Scorer.legHistory", () => initialRecovery?.legHistory ?? []); // Track who won each leg (for conditional cards)
  const [started, setStarted]       = useSnapState<[boolean, boolean]>("X01Scorer.started", () => initialRecovery?.started ?? [!doubleIn, !doubleIn]);
  const [turn, setTurn]             = useSnapState<0 | 1>("X01Scorer.turn", () => initialRecovery?.turn ?? (soloMode ? 0 : resumeFrom?.starter ?? firstThrower));
  const [legStarter, setLegStarter] = useSnapState<0 | 1>("X01Scorer.legStarter", () => initialRecovery?.legStarter ?? (soloMode ? 0 : resumeFrom?.starter ?? firstThrower));
  // Leg counters (A6.5): legNo keys the bot turn so a bot that wins a leg AND
  // starts the next one still throws; legInSet drives the set-aware starter rule.
  const [legNo, setLegNo]           = useSnapState<number>("X01Scorer.legNo", () => initialRecovery?.legNo ?? (resumeFrom ? resumeFrom.legs[0] + resumeFrom.legs[1] + 1 : 1));
  const [legInSet, setLegInSet]     = useSnapState<number>("X01Scorer.legInSet", () => initialRecovery?.legInSet ?? (resumeFrom ? resumeFrom.legs[0] + resumeFrom.legs[1] + 1 : 1));
  const dartLogRef                  = useRef<Dart[]>(initialRecovery?.dartLog ?? []);
  const pushDartLog = (darts: Dart[]) => { dartLogRef.current = darts; onDartLog?.(darts); };
  const visitStartOpenedRef         = useRef<boolean>(true);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("X01Scorer.visitDarts", () => initialRecovery?.visitDarts ?? []);
  /** Soft-tip round-limit cork in progress (leg starter throws first; same ring re-throws in reverse order). */
  // `decided` holds the cork (so the bot stays idle) until the next leg actually begins.
  const [cork, setCork]             = useSnapState<{ starter: 0 | 1; throws: BullThrow[]; decided?: boolean } | null>("X01Scorer.cork", () => initialRecovery?.cork ?? null);
  const [bust, setBust]             = useSnapState("X01Scorer.bust", false);
  const [bustMsg, setBustMsg]       = useState("");
  const [freeRetriesUsed, setFreeRetriesUsed] = useSnapState<[number, number]>("X01Scorer.freeRetriesUsed", [0, 0]); // Track free retries per player this turn
  const [history, setHistory]       = useSnapState<{ turn: 0|1; score: number; left: number; darts: Dart[]; boardMarkNotes?: BoardMarkVisitNote[]; leg?: number; openedBefore?: boolean }[]>("X01Scorer.history", () => initialRecovery?.history ?? []);
  // Every leg's visits for both players, kept for the end-of-game breakdown (shadow coach).
  const historyRef = useRef(history); historyRef.current = history;
  const legLogRef = useSnapRef<LegLog[]>("X01Scorer.legLog", () => initialRecovery?.legLog ? [...initialRecovery.legLog] : []);
  // Darts made up from a typed visit total, so the breakdown doesn't read made-up darts as real ones.
  const typedDartsRef = useRef(new WeakSet<Dart>());
  useEffect(() => {
    const visitTotal = visitDarts.reduce((sum, dart) => sum + dart.value, 0);
    const liveScores: [number, number] = [...scores] as [number, number];
    if (!bust) liveScores[turn] = Math.max(0, liveScores[turn] - visitTotal);
    const latest = history[history.length - 1];
    const remaining = liveScores[turn];
    onLiveState?.({ mode: "x01", scores: liveScores, turn, detail: [`${legWins[0]} legs`, `${legWins[1]} legs`], lastVisit: latest ? `${latest.score} scored · ${latest.left} left` : undefined, checkout: remaining >= 2 && remaining <= 170 ? CHECKOUTS[remaining] : undefined });
  }, [scores, turn, legWins, visitDarts, bust, history, onLiveState]);

  // ── Voice call-outs (beta, admin-gated) ──────────────────────────────────
  // Announces each visit's score, busts, and game shots via the browser's
  // built-in text-to-speech. Purely observational — reacts to state that's
  // already changing for other reasons, so it never touches the dart-by-dart
  // scoring logic above (including all the Card Clash chaos-mode branches).
  const { data: appSettings } = useSettings();
  const voiceEnabled = appSettings?.voice_callouts_enabled === true;
  const [voiceMuted, setVoiceMutedState] = useSnapState("X01Scorer.voiceMuted", () => isVoiceMuted());
  const toggleVoiceMuted = () => setVoiceMutedState(prev => { setVoiceMuted(!prev); return !prev; });
  const [callerVoices, setCallerVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [callerVoiceURI, setCallerVoiceURI] = useSnapState<string | null>("X01Scorer.callerVoiceURI", () => getSelectedVoiceURI());
  useEffect(() => {
    if (!voiceEnabled) return;
    return onVoicesChanged(() => setCallerVoices(getAvailableVoices()));
  }, [voiceEnabled]);
  const changeCallerVoice = (uri: string) => {
    const next = uri || null;
    setSelectedVoiceURI(next);
    setCallerVoiceURI(next);
    speak("G'day, this is your caller", { muted: false });
  };
  // Recorded caller (admin preview flag "caller_voice"): real recorded calls instead of the
  // browser's robot voice. Each player turns it on for their device; off until they do.
  const callerPack = useFeature("caller_voice");
  const [callerOn, setCallerOnState] = useState(() => Caller.isCallerOn());
  useEffect(() => {
    const sync = () => setCallerOnState(Caller.isCallerOn());
    window.addEventListener("tkdl:caller-change", sync);
    return () => window.removeEventListener("tkdl:caller-change", sync);
  }, []);
  const packOn = callerPack && callerOn;
  const packOnRef = useRef(packOn); packOnRef.current = packOn;
  const toggleCaller = () => { const on = !Caller.isCallerOn(); Caller.setCallerOn(on); if (!on) Caller.stopCalls(); };
  const startCalled = useRef((initialRecovery?.history.length ?? 0) > 0);
  useEffect(() => {
    if (!packOn || startCalled.current) return;
    startCalled.current = true;
    Caller.warmUp([p1Name, p2Name]);
    const first = turn === 0 ? p1Name : p2Name;
    const nm = soloMode ? null : Caller.nameClip(first);
    Caller.call(nm ? [nm, "to_throw_first"] : ["game_on"]);
  }, [packOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const prevHistoryLen = useRef(initialRecovery?.history.length ?? 0);
  const prevLegWins = useRef<[number, number]>(initialRecovery?.legWins ?? [0, 0]);
  useEffect(() => {
    if (history.length > prevHistoryLen.current) {
      const last = history[history.length - 1];
      // Clips: a board camera (if on) saves 180s and 100+ finishes (features/clips).
      reportVisit({ player: soloMode ? p1Name : last.turn === 0 ? p1Name : p2Name, score: last.score, checkout: last.left === 0 });
      if (packOn) {
        // The score, then the next player's finish if they're on one: "Sixty. … Graeme, you require forty."
        const nextIdx: 0 | 1 = soloMode ? 0 : (last.turn === 0 ? 1 : 0);
        const nextLeft = soloMode ? last.left : scores[nextIdx];
        if (last.left !== 0) Caller.call([...Caller.visitKeys(last.score, last.left), ...Caller.requireKeys(nextIdx === 0 ? p1Name : p2Name, nextLeft)]);
      } else if (voiceEnabled) announceScore(last.score, last.left, { muted: voiceMuted });
    }
    prevHistoryLen.current = history.length;
  }, [voiceEnabled, voiceMuted, history, packOn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!voiceEnabled || !bust || packOn) return; // the recorded caller says "No score" from the visit itself
    announceBust({ muted: voiceMuted });
  }, [voiceEnabled, voiceMuted, bust, packOn]);
  useEffect(() => {
    if (!voiceEnabled || packOn) return;
    const winnerIdx = legWins[0] > prevLegWins.current[0] ? 0 : legWins[1] > prevLegWins.current[1] ? 1 : null;
    if (winnerIdx !== null) announceGameShot(winnerIdx === 0 ? p1Name : p2Name, { muted: voiceMuted });
    prevLegWins.current = legWins;
  }, [voiceEnabled, voiceMuted, legWins, p1Name, p2Name, packOn]);

  // Card Clash state (populated from sessionStorage by CardClashMatchScorer)
  const [p1Cards, setP1Cards]         = useSnapState<any[]>("X01Scorer.p1Cards", []);
  const [p2Cards, setP2Cards]         = useSnapState<any[]>("X01Scorer.p2Cards", []);
  const [cardsUsed, setCardsUsed]     = useSnapState<any[]>("X01Scorer.cardsUsed", []);
  // Purpose-built log for reward reporting (separate from cardsUsed, which drives UI "already used" checks). Tracks every activation, equip-mode AND chaos.
  const [cardActivationLog, setCardActivationLog] = useSnapState<{ cardId: string; usedBy: 0 | 1 }[]>("X01Scorer.cardActivationLog", []);
  const [isCardClash, setIsCardClash] = useSnapState("X01Scorer.isCardClash", false);
  const [activeEffects, setActiveEffects] = useSnapState<CCEffect[]>("X01Scorer.activeEffects", []);
  const [lastActivation, setLastActivation] = useState<{ cardName: string; player: 0 | 1; key: string } | null>(null);
  const [showCards, setShowCards] = useState(false);
  const [selectedCard, setSelectedCard] = useState<any>(null);

  useEffect(() => {
    onCardsUsedChange?.(cardActivationLog);
  }, [cardActivationLog]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chaos Mode state (no equip — random mystery card dealt each visit)
  const [isChaosMode, setIsChaosMode] = useSnapState("X01Scorer.isChaosMode", false);
  const [chaosOptions, setChaosOptions] = useState<CardData[] | null>(null);
  const chaosResolvedKeyRef = useRef<string>("");

  // Chaos Lab state (Board Marks v1) — a separate mode from regular Chaos Mode,
  // never required by Standard Card Clash or existing Chaos Mode.
  const [isChaosLabMode, setIsChaosLabMode] = useSnapState("X01Scorer.isChaosLabMode", false);
  const [activeBoardMarks, setActiveBoardMarks] = useSnapState<BoardMark[]>("X01Scorer.activeBoardMarks", []);
  const boardMarkVisitEndKeyRef = useRef<string>("");
  // BUGFIX: a Hot/Trap reward applied via setScores on a dart that ALSO wins
  // the leg was getting silently wiped by resetForLeg's setScores([starting,
  // starting]) a moment later, before the player ever saw it. D16 in
  // particular is one of the most common checkout doubles, so this was very
  // reachable. This ref tracks any reward/penalty that hasn't yet "settled"
  // (survived to a fresh visit without the leg ending) -- resetForLeg
  // consumes it into the new leg's starting scores instead of losing it.
  const pendingBoardMarkAdjustmentRef = useRef<[number, number]>([0, 0]);
  // Collects Board Mark events (Hot/Trap/Swap/etc.) that happen during the
  // current visit, per player, so the "Recent Visits" history entry can
  // clearly label them as a named bonus/penalty instead of an unexplained
  // number. Cleared at the start of each fresh visit for that player.
  const boardMarkVisitNotesRef = useRef<[BoardMarkVisitNote[], BoardMarkVisitNote[]]>([[], []]);
  // Match-wide Chaos Lab Activity Log -- a persistent, engine-agnostic record
  // of every Chaos Lab event (Hot/Trap/Cold/Swap/Surge/Weaken/Leech/
  // Sabotage/Match Swing), shown on both X01 and Cricket regardless of
  // whether the engine has a per-visit "Recent Visits" panel. Capped at
  // CHAOS_LAB_ACTIVITY_LOG_CAP most recent entries.
  const chaosLabActivityLogRef = useRef<ChaosLabActivityEntry[]>([]);
  const [, setChaosLabActivityTick] = useState(0); // forces a re-render when the ref-based activity log changes
  // Structured match log — accumulates every dart, card, and Board Mark
  // event so a match can be downloaded and inspected afterward instead of
  // relying on a secondhand description of what happened. One instance per
  // match (created fresh on mount).
  const matchLoggerRef = useRef(createMatchLogger({ engine: "X01", p1Name, p2Name }));

  const names = [p1Name, p2Name];

  // Sync with cardEffects from parent (CardClashMatchScorer)
  useEffect(() => {
    if (cardEffects && cardEffects.length > 0) {
      setActiveEffects(cardEffects);
    }
  }, [cardEffects]);

  // Bot dart timers for the current visit — see the bot-turn effect below.
  // handleWin clears these the instant a leg is won so a dart the bot had
  // pre-scheduled can't fire into the next leg's already-transitioning state.
  const botTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Practice stat accumulators (refs = no re-render, always fresh in callbacks)
  const p1StatsRef = useSnapRef<X01StatsAccumulator>("X01Scorer.p1Stats", () => (initialRecovery?.p1Stats ?? { darts: 0, score: 0, s100s: 0, s140s: 0, s170s: 0, s180s: 0, coAttempts: 0, coHits: 0, dartLog: [] }));
  // P2 stats — only meaningful in human-vs-human (no bot) sessions
  const p2StatsRef = useSnapRef<X01StatsAccumulator>("X01Scorer.p2Stats", () => (initialRecovery?.p2Stats ?? { darts: 0, score: 0, s100s: 0, s140s: 0, s170s: 0, s180s: 0, coAttempts: 0, coHits: 0, dartLog: [] }));
  const isHumanVsHuman = !botConfig;
  // Undo has to take a dart back out of both players' numbers too (it used to leave it in the averages and the
  // saved darts). One entry per dart of this leg: the counts, and how long each dart log was, before it was thrown.
  type StatMark = { a: Omit<X01StatsAccumulator, "dartLog">; b: Omit<X01StatsAccumulator, "dartLog">; la: number; lb: number };
  const statMarksRef = useSnapRef<StatMark[]>("X01Scorer.statMarks", () => []);
  const markStats = () => {
    const { dartLog: da, ...a } = p1StatsRef.current, { dartLog: db, ...b } = p2StatsRef.current;
    statMarksRef.current = [...statMarksRef.current, { a, b, la: da.length, lb: db.length }];
  };
  const unmarkStats = (darts: number) => {
    const marks = statMarksRef.current, m = marks[marks.length - darts];
    if (!m) return;
    p1StatsRef.current = { ...m.a, dartLog: p1StatsRef.current.dartLog.slice(0, m.la) };
    p2StatsRef.current = { ...m.b, dartLog: p2StatsRef.current.dartLog.slice(0, m.lb) };
    statMarksRef.current = marks.slice(0, marks.length - darts);
  };

  const recoveryCallbackRef = useRef(onRecoveryState);
  recoveryCallbackRef.current = onRecoveryState;
  useEffect(() => {
    if (bust) return; // a bust has a pending turn-advance timer; retain the last settled checkpoint
    const visitTotal = visitDarts.reduce((sum, dart) => sum + dart.value, 0);
    if (visitDarts.length > 0 && scores[turn] - visitTotal === 0) return; // winning dart is awaiting its leg/match transition
    recoveryCallbackRef.current?.({
      scores, legWins, setWins, legHistory, started, turn, legStarter, visitDarts, history, legNo, legInSet, dartLog: [...dartLogRef.current], cork,
      legLog: [...legLogRef.current],
      p1Stats: { ...p1StatsRef.current, dartLog: [...p1StatsRef.current.dartLog] },
      p2Stats: { ...p2StatsRef.current, dartLog: [...p2StatsRef.current.dartLog] },
    });
  }, [scores, legWins, setWins, legHistory, started, turn, legStarter, visitDarts, history, bust, legNo, legInSet, cork]);

  // Visit-score milestone buckets are cumulative, not exclusive — a 180 visit
  // is also a 170+, 140+, and 100+ visit, same convention real darts stats use.
  const bumpVisitMilestones = (stats: { s100s: number; s140s: number; s170s: number; s180s: number }, cum: number) => {
    if (cum >= 100) stats.s100s++;
    if (cum >= 140) stats.s140s++;
    if (cum >= 170) stats.s170s++;
    if (cum === 180) stats.s180s++;
  };

  const isValidOut = (dart: Dart): boolean => {
    if (bullFinish) return dart.segment === 25 && dart.value === 50;
    if (doubleOut)  return dart.multiplier === 2 || (dart.segment === 25 && dart.value === 50);
    if (trebleOut)  return dart.multiplier === 3;
    if (masterOut)  return dart.multiplier >= 2 || (dart.segment === 25 && dart.value === 50);
    return true;
  };

  const triggerBust = useCallback((darts: Dart[], msg: string) => {
    matchLoggerRef.current.log("bust", { player: turn, msg, darts: darts.map(d => d.label) });
    setBust(true); setBustMsg(msg); setVisitDarts(darts);
    // A6.5: a bust is a real visit (score 0). Recording it keeps undo and the
    // visit history aligned with the shared rules; opening state reverts with it.
    setHistory(h => [...h, { turn, score: 0, left: scores[turn], darts, leg: legNo, openedBefore: visitStartOpenedRef.current }]);
    if (doubleIn && !visitStartOpenedRef.current) setStarted(prev => { const n = [...prev] as [boolean, boolean]; n[turn] = false; return n; });
    if (bustResetTo !== undefined) {
      setScores(prev => { const n = [...prev] as [number, number]; n[turn] = bustResetTo; return n; });
    }
    safeTimeout(() => { setBust(false); setBustMsg(""); setVisitDarts([]); setTurn(t => soloMode ? 0 : (t === 0 ? 1 : 0)); }, 1500);
  }, [turn, bustResetTo, scores, legNo, doubleIn]);

  // The match stats so far (also used by "Call it here", so it sits outside handleWin).
  const getStats = () => ({
    p1Darts: p1StatsRef.current.darts, p1Score: p1StatsRef.current.score,
    p1_100s: p1StatsRef.current.s100s, p1_140s: p1StatsRef.current.s140s, p1_170s: p1StatsRef.current.s170s,
    p1_180s: p1StatsRef.current.s180s, p1CheckoutAttempts: p1StatsRef.current.coAttempts,
    p1CheckoutHits: p1StatsRef.current.coHits, dartLog: [...p1StatsRef.current.dartLog],
    legLog: [...legLogRef.current],
    // Preserve the chronological, post-undo stream separately from per-player
    // stat logs. This is only an unverified candidate; the server must replay it.
    ...(!soloMode && isHumanVsHuman && !isCardClash && !isChaosMode && !isChaosLabMode &&
      dartLogRef.current.every(d => !typedDartsRef.current.has(d)) &&
      bustResetTo === undefined && p1StartingScore === undefined && p2StartingScore === undefined &&
      !cardEffects.length ? {
        x01EvidenceCandidate: {
          schemaVersion: 1 as const,
          capture: "ORDERED_SCORER_LOG" as const,
          verification: "UNVERIFIED" as const,
          firstThrower,
          darts: dartLogRef.current.map(d => ({ segment: d.segment, multiplier: d.multiplier, value: d.value })),
          format: {
            startingScore,
            inRule: doubleIn ? "DOUBLE" as const : "STRAIGHT" as const,
            outRule: bullFinish ? "BULL" as const : doubleOut ? "DOUBLE" as const : trebleOut ? "TREBLE" as const : masterOut ? "MASTER" as const : "STRAIGHT" as const,
            unit: setsToWin > 0 ? "SETS" as const : "LEGS" as const,
            ...(setsToWin > 0 ? { bestOfSets: setsToWin, bestOfLegsPerSet: legsToWinSet } : { bestOfLegs: legs ?? 1 }),
            ...(fatBull ? { bull: "FAT" as const } : {}),
            ...(roundLimit ? { roundLimit } : {}),
          },
        },
      } : {}),
    ...(isHumanVsHuman ? {
      p2Darts: p2StatsRef.current.darts, p2Score: p2StatsRef.current.score,
      p2_100s: p2StatsRef.current.s100s, p2_140s: p2StatsRef.current.s140s, p2_170s: p2StatsRef.current.s170s,
      p2_180s: p2StatsRef.current.s180s, p2CheckoutAttempts: p2StatsRef.current.coAttempts,
      p2CheckoutHits: p2StatsRef.current.coHits, p2DartLog: [...p2StatsRef.current.dartLog],
    } : {}),
  });
  if (callItRef) callItRef.current = {
    peek: () => ({ mode: "x01", setPlay: setsToWin > 0, sets: [setWins[0], setWins[1]], legs: [legWins[0], legWins[1]], leg: [scores[0], scores[1]] }),
    // The darts so far still count (stats, Shadow). The scorer's evidence record is left out: it's only for whole matches.
    finish: () => { const { x01EvidenceCandidate: _e, ...rest } = getStats() as ReturnType<typeof getStats> & { x01EvidenceCandidate?: unknown }; void _e; onPracticeStats?.(rest as never); },
  };
  // Between the winning dart and the next leg, a stray tap (or Undo) used to be counted as another dart of the leg just won.
  const legOverRef = useRef(false);
  const handleWin = useCallback((winnerIdx: 0|1, darts: Dart[]) => {
    if (legOverRef.current) return;
    legOverRef.current = true;
    // Clips: the finishing visit never goes into the visit history, so report it here (a 100+ finish clips).
    if (darts.length) reportVisit({ player: soloMode ? p1Name : winnerIdx === 0 ? p1Name : p2Name, score: darts.reduce((n, d) => n + d.value, 0), checkout: true });
    // Cancel any bot darts still scheduled for this visit — see
    // botTimersRef's comment at the bot-turn effect. Without this, a bot
    // dart planned before the winning dart (but scheduled to fire after it)
    // could land a moment later into the already-transitioning next leg.
    botTimersRef.current.forEach(clearTimeout);
    botTimersRef.current = [];
    statMarksRef.current = []; // a finished leg can't be undone
    matchLoggerRef.current.log("leg_won", { winner: winnerIdx, finishingDarts: darts.map(d => d.label) });
    if (packOnRef.current) {
      // Recorded caller: "Game shot, and the leg / set / match", worked out before the counts move on.
      const legsNow = legWins[winnerIdx] + 1;
      const match = setsToWin > 0 ? (legsNow >= legsNeeded && setWins[winnerIdx] + 1 >= setsNeeded) : (legsNeeded <= 1 || legsNow >= legsNeeded);
      Caller.call([match ? "game_shot_match" : setsToWin > 0 && legsNow >= legsNeeded ? "game_shot_set" : "game_shot_leg"]);
    }
    setVisitDarts(darts);
    {
      // The TV-style scene: game shot, and the leg / set / match (lib/win-scene.ts).
      const legsNow: [number, number] = [legWins[0], legWins[1]]; legsNow[winnerIdx]++;
      const setWon = setsToWin > 0 && legsNow[winnerIdx] >= legsNeeded, setsNow: [number, number] = [setWins[0], setWins[1]]; if (setWon) setsNow[winnerIdx]++;
      const long = setsToWin > 0 || (!!legs && legs > 1), over = setsToWin > 0 ? setsNow[winnerIdx] >= setsNeeded : legsNeeded <= 1 || legsNow[winnerIdx] >= legsNeeded;
      const swung = isCardClash && activeEffects.some(e => e.cardName === "Leg Reset" || e.cardName === "Streak Crusher"); // cards that change the leg score
      const mine = winnerIdx === 0 ? p1StatsRef.current : p2StatsRef.current, known = darts.length > 0 && !darts.some(d => typedDartsRef.current.has(d));
      const used = historyRef.current.filter(h => (h.leg ?? legNo) === legNo && h.turn === winnerIdx).reduce((n, h) => n + h.darts.length, 0) + darts.length;
      playWin({ kind: over ? "match" : setWon ? "set" : "leg", name: winnerIdx === 0 ? p1Name : p2Name, seat: winnerIdx,
        ...(long && !soloMode && !swung ? { score: { names: [p1Name, p2Name] as [string, string], ...(setsToWin > 0 ? { sets: setsNow, ...(setWon ? {} : { legs: legsNow }) } : { legs: legsNow }) } } : {}),
        ...(darts.length ? { out: darts.reduce((n, d) => n + d.value, 0), used, ...(known ? { darts: darts.map(d => d.label) } : {}) } : { note: "Won it on the cork" }), ...(over && mine.darts >= 3 ? { average: (mine.score / mine.darts) * 3 } : {}) });
    }
    {
      const visits = historyRef.current.filter(h => (h.leg ?? legNo) === legNo)
        .map(h => ({ p: h.turn, score: h.score, left: h.left, darts: h.darts.map(d => d.value), typed: h.darts.some(d => typedDartsRef.current.has(d)) }));
      if (darts.length) visits.push({ p: winnerIdx, score: scores[winnerIdx], left: 0, darts: darts.map(d => d.value), typed: darts.some(d => typedDartsRef.current.has(d)) });
      const firstLeft = (p: 0 | 1) => { const v = visits.find(x => x.p === p); return v ? v.left + v.score : scores[p]; };
      legLogRef.current.push({ winner: winnerIdx, start: [firstLeft(0), firstLeft(1)], visits,
        // Where this leg sits in the match (sets, if set play), who threw first and the finishing dart.
        ...(setsToWin > 0 ? { set: setWins[0] + setWins[1] + 1, legInSet } : { legInSet: legNo }),
        starter: legStarter, ...(darts.length ? { finish: darts[darts.length - 1].label } : {}) });
    }
    const resetForLeg = (delay: number, newLegState: [number,number], newSet = false, setsPlayed = 0) => {
      safeTimeout(() => {
        legOverRef.current = false;
        // A6.5: professional throw order — legs alternate; in set play the first
        // leg of each set alternates BY SET (shared starterFor). Previously the
        // starter simply toggled every leg, which is wrong whenever a set ends
        // after an even number of legs.
        const nextLegInSet = newSet ? 1 : legInSet + 1;
        const nextSetNo = setsToWin > 0 ? (newSet ? setsPlayed + 1 : setWins[0] + setWins[1] + 1) : 1;
        const ns: 0|1 = soloMode ? 0 : starterFor({ unit: setsToWin > 0 ? "SETS" : "LEGS" } as never, firstThrower, nextSetNo, nextLegInSet).legStarter;
        setLegStarter(ns);
        setLegInSet(nextLegInSet);
        setLegNo(n => n + 1);
        // Fold in any Board Mark reward/penalty that hasn't settled yet (see
        // pendingBoardMarkAdjustmentRef's BUGFIX note) so it isn't silently
        // lost if this leg ended on the exact same dart that triggered it.
        const pending = pendingBoardMarkAdjustmentRef.current;
        if (pending[0] !== 0 || pending[1] !== 0) {
          cardDebugLog("X01Scorer", "[CHAOS_LAB] Applying pending adjustment to new leg start", { pending, startingScores });
          matchLoggerRef.current.log("chaos_lab_pending_applied_to_new_leg", { pending, startingScores });
        }
        setScores([
          clampX01RemainingAfterReduction(Math.max(0, startingScores[0] - pending[0])),
          clampX01RemainingAfterReduction(Math.max(0, startingScores[1] - pending[1])),
        ]);
        pendingBoardMarkAdjustmentRef.current = [0, 0];
        if (isChaosLabMode) setActiveBoardMarks(prev => expireBoardMarksForLegEnd(prev)); // clears leg-wide rule-benders (Treble Curse, Double Trouble) at the actual leg boundary
        setStarted([!doubleIn, !doubleIn]); setVisitDarts([]);
        onLegStart?.(newLegState[0] + newLegState[1] + 1);
        setTurn(soloMode ? 0 : ns); setLegWins(newLegState);
        
        // Track which player won this leg (for conditional Wildcard cards)
        // Determine winner by comparing new legState to current legWins
        const legWinner = newLegState[0] > legWins[0] ? 0 : newLegState[1] > legWins[1] ? 1 : null;
        if (legWinner !== null) {
          setLegHistory(prev => [...prev, legWinner]);
          
          // Check for shutout (opponent scored 0 - Perfect Game bonus)
          // BUGFIX: this previously fired for EVERY shutout regardless of
          // whether the winner actually had "Perfect Game" equipped, making
          // the purchasable card itself meaningless to own. Now gated the
          // same way "Finishing Bonus" right below it already correctly is.
          // Also checks activeEffects (not just the equipped-cards list) so
          // a Chaos-mode draw of this card is detected too — Chaos Mode has
          // no persistent "equipped" state, only activeEffects.
          const opp: 0|1 = legWinner === 0 ? 1 : 0;
          if (isCardClash && scores[opp] === startingScores[opp]) {
            const winnerCardsForShutout = legWinner === 0 ? p1Cards : p2Cards;
            const hasPerfectGame = winnerCardsForShutout.some((c: any) => c.name?.trim() === "Perfect Game")
              || activeEffects.some(e => e.status === "active" && e.affectsPlayer === legWinner && e.cardName === "Perfect Game");
            if (hasPerfectGame) {
              setActiveEffects(prev => [...prev, {
                cardName: "Perfect Game",
                appliedBy: legWinner,
                affectsPlayer: legWinner,
                status: "active",
                visitBonus: 30,
                legDuration: true,
              }]);
            }
          }
          
          // THEME 2 (removed) — this used to grant a DUPLICATE, much larger
          // "Finishing Bonus" of +50 EVERY visit for the winner's entire next
          // leg, on top of the correct, card-text-matching +50-once-on-checkout
          // implementation a bit further down (search "CARD CLASH FIX 118").
          // "Finishing Bonus" text is "if you finish this visit, gain +50" —
          // a single visit's bonus, not a recurring one for a whole leg. This
          // block fired on every single leg win for anyone with the card
          // equipped, making it far more powerful than the card was ever
          // meant to be, and had no effect at all in Chaos Mode besides
          // (since it read the equipped-cards list, which Chaos never
          // populates). The correct implementation already handles both
          // modes via activeEffects.
        }
      }, delay);
    };

    if (setsToWin > 0) {
      setLegWins(prev => {
        const n: [number,number] = [...prev] as [number,number];
        const opp: 0|1 = winnerIdx === 0 ? 1 : 0;
        n[winnerIdx]++;

        // Card Clash: Leg Reset — if target won 2+ legs in a row (including this
        // one) and has Leg Reset against them, their leg wins reset to 0.
        // BUGFIX: previously only wired into the Best-of-Legs branch below —
        // never fired at all when a match used Sets format instead.
        if (isCardClash && legHistory.length >= 1) {
          const prevLeg = legHistory[legHistory.length - 1];
          if (prevLeg === winnerIdx) {
            const hasLegReset = activeEffects.some(e =>
              e.cardName === "Leg Reset" && e.status === "active" && e.affectsPlayer === winnerIdx
            );
            if (hasLegReset) {
              n[winnerIdx] = 0;
            }
          }
        }

        // Card Clash: Streak Crusher — if target is now 2+ legs ahead (within this
        // set) and has Streak Crusher against them, remove 2 of their leg wins.
        // BUGFIX: same Sets-format gap as Leg Reset above.
        if (isCardClash) {
          const leadsBy = n[winnerIdx] - n[opp];
          if (leadsBy >= 2) {
            const hasStreakCrusher = activeEffects.some(e =>
              e.cardName === "Streak Crusher" && e.status === "active" && e.affectsPlayer === winnerIdx
            );
            if (hasStreakCrusher) {
              n[winnerIdx] = Math.max(0, n[winnerIdx] - 2);
            }
          }
        }

        if (n[winnerIdx] >= legsNeeded) {
          const ns: [number,number] = [setWins[0], setWins[1]];
          ns[winnerIdx]++;
          if (ns[winnerIdx] >= setsNeeded) {
            safeTimeout(() => {
              setSetWins(ns);
              if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "X01", isChaosMode, isChaosLabMode });
              onWin(winnerIdx, `${ns[winnerIdx]}–${ns[winnerIdx===0?1:0]} sets`);
              onPracticeStats?.(getStats());
            }, 800);
          } else {
            safeTimeout(() => {
              setSetWins(ns);
              resetForLeg(0, [0, 0], true, ns[0] + ns[1]);
            }, 1500);
          }
          return [0, 0];
        } else {
          resetForLeg(1200, n);
          return prev;
        }
      });
    } else if (legs && legs > 1) {
      setLegWins(prev => {
        const n: [number,number] = [...prev] as [number,number];
        const opp: 0|1 = winnerIdx === 0 ? 1 : 0;
        n[winnerIdx]++;
        
        // Card Clash: Leg Reset — if target won 2+ legs in a row (including this
        // one) and has Leg Reset against them, their leg wins reset to 0.
        // BUGFIX: was checking legHistory.slice(-2) for two PRIOR wins, which
        // combined with this win required 3 straight wins to trigger instead of
        // the "2+ in a row" the card text promises.
        if (isCardClash && legHistory.length >= 1) {
          const prevLeg = legHistory[legHistory.length - 1];
          if (prevLeg === winnerIdx) {
            const hasLegReset = activeEffects.some(e => 
              e.cardName === "Leg Reset" && e.status === "active" && e.affectsPlayer === winnerIdx
            );
            if (hasLegReset) {
              // BUGFIX 213: card text is "reset target's leg wins to 0", not "reduce by 1".
              n[winnerIdx] = 0;
            }
          }
        }
        
        // Card Clash: Streak Crusher — if opponent is now 2+ ahead and has Streak Crusher against them, remove 2 of their wins
        if (isCardClash) {
          const leadsBy = n[winnerIdx] - n[opp];
          if (leadsBy >= 2) {
            const hasStreakCrusher = activeEffects.some(e => 
              e.cardName === "Streak Crusher" && e.status === "active" && e.affectsPlayer === winnerIdx
            );
            if (hasStreakCrusher) {
              n[winnerIdx] = Math.max(0, n[winnerIdx] - 2);
            }
          }
        }
        
        if (n[winnerIdx] >= legsNeeded) {
          safeTimeout(() => {
            if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "X01", isChaosMode, isChaosLabMode });
            onWin(winnerIdx, `${n[winnerIdx]}–${n[winnerIdx===0?1:0]} legs`);
            onPracticeStats?.(getStats());
          }, 200);
        } else {
          resetForLeg(1500, n);
        }
        return n;
      });
    } else {
      safeTimeout(() => {
        if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "X01", isChaosMode, isChaosLabMode });
        onWin(winnerIdx);
        onPracticeStats?.(getStats());
      }, 200);
    }
  // isCardClash/scores/p1Cards/p2Cards/activeEffects were missing here, so
  // this callback only got recreated on the deps already listed (mainly
  // legStarter, once per leg boundary) — its Perfect Game shutout check
  // (`scores[opp] === startingScore`) was reading a `scores` snapshot frozen
  // from the START of the current leg, not its actual end, making the check
  // close to tautologically true for any win and blind to a Chaos-mode
  // Perfect Game drawn mid-leg. Matches the deps CricketScorer's equivalent
  // resetForLeg already correctly includes for the same check.
  }, [legs, legsNeeded, setsNeeded, setsToWin, legStarter, startingScores, doubleIn, onWin, onPracticeStats, setWins, isCardClash, scores, p1Cards, p2Cards, activeEffects, legInSet, firstThrower, soloMode, legNo, legWins]);

  const handleDart = useCallback((dart: Dart) => {
    // Checkout Confidence grants one bonus 4th dart for the visit after a
    // missed double-finish (see freeRetryOnDoubleMiss below) — this cap has
    // to widen to match, or that bonus dart can never actually be thrown:
    // the retry logic sets visitDarts to length 3 intending a 4th dart next,
    // but this guard used to see length >= 3 and swallow every further tap,
    // permanently stalling the turn.
    if (legOverRef.current || bust || cork || visitDarts.length >= 3 + freeRetriesUsed[turn]) return;

    matchLoggerRef.current.log("dart_thrown", { player: turn, segment: dart.segment, multiplier: dart.multiplier, value: dart.value, label: dart.label, remainingBefore: scores[turn] });
    if (visitDarts.length === 0) visitStartOpenedRef.current = started[turn];

    if (isChaosLabMode && visitDarts.length === 0) {
      boardMarkVisitNotesRef.current[turn] = [];
      if (pendingBoardMarkAdjustmentRef.current[turn] !== 0) {
        cardDebugLog("X01Scorer", "[CHAOS_LAB] Clearing settled pending adjustment at fresh visit", { player: turn, cleared: pendingBoardMarkAdjustmentRef.current[turn] });
        matchLoggerRef.current.log("chaos_lab_pending_adjustment_settled", { player: turn, cleared: pendingBoardMarkAdjustmentRef.current[turn] });
        pendingBoardMarkAdjustmentRef.current[turn] = 0;
      }
    }

    // No-trebles variant: treble ring counts as a single
    if (noTrebles && dart.multiplier === 3) {
      dart = { ...dart, multiplier: 1 as const, value: dart.segment, label: String(dart.segment) };
    }
    // Soft-tip fat bull: the outer bull is the 50 too (recorded as the 50 so the shared rules agree).
    if (fatBull && dart.segment === 25 && dart.multiplier === 1) {
      dart = { segment: 25, multiplier: 2 as const, value: 50, label: "Bull" };
    }
    // Visit total: darts made up from a typed score are flagged `typed`. They
    // score and count toward visit stats (180s, first 9) as normal, but the
    // stats log keeps the flag so per-segment stats (treble/double rates,
    // favourite doubles) can leave them out: nobody actually threw them.
    const typedDart = !!(dart as Dart & { typed?: boolean }).typed;
    if (typedDart) { const { typed: _t, ...plain } = dart as Dart & { typed?: boolean }; dart = plain; typedDartsRef.current.add(plain); }
    markStats();
    pushDartLog([...dartLogRef.current, dart]);

    // Double-in: before started, only doubles open the scoring. A dart that
    // doesn't open you is worth 0 and ends there — but the double that DOES
    // open you is real darts rules' first scored dart of the leg, not just
    // an "unlock" event, so it must keep its actual value and fall through
    // to the normal scoring below (previously this always zeroed the dart
    // and returned early, silently discarding the 32-50 points a player's
    // opening double is worth, every leg, forever).
    if (doubleIn && !started[turn]) {
      const isDouble = opensLeg(dart, "DOUBLE");
      if (!isDouble) {
        const nv: Dart[] = [...visitDarts, { ...dart, value: 0 }];
        setVisitDarts(nv);
        if (nv.length === 3) {
          // A6.5: an unopened visit is still a visit (score 0) — recorded so undo stays in step.
          setHistory(h => [...h, { turn, score: 0, left: scores[turn], darts: nv, leg: legNo, openedBefore: false }]);
          setVisitDarts([]); setTurn(t => soloMode ? 0 : (t===0?1:0));
        }
        return;
      }
      setStarted(prev => { const n=[...prev] as [boolean,boolean]; n[turn]=true; return n; });
      // Fall through — this dart scores normally below.
    }

    // Track checkout opportunities (≤170 remaining at start of visit)
    if (visitDarts.length === 0) {
      if (turn === 0 && scores[0] <= 170) p1StatsRef.current.coAttempts++;
      if (turn === 1 && isHumanVsHuman && scores[1] <= 170) p2StatsRef.current.coAttempts++;
    }

    // Record every dart for player profile building
    if (turn === 0) {
      const phase: "scoring" | "checkout" = scores[0] > 170 ? "scoring" : "checkout";
      p1StatsRef.current.dartLog.push({ seg: dart.segment, mult: dart.multiplier, val: dart.value, phase, ...(typedDart ? { typed: true } : aimNowRef.current ? { aim: aimNowRef.current.aim, ...(aimNowRef.current.set ? { aimSet: true as const } : {}) } : {}) });
    }
    if (turn === 1 && isHumanVsHuman) {
      const phase: "scoring" | "checkout" = scores[1] > 170 ? "scoring" : "checkout";
      p2StatsRef.current.dartLog.push({ seg: dart.segment, mult: dart.multiplier, val: dart.value, phase, ...(typedDart ? { typed: true } : aimNowRef.current ? { aim: aimNowRef.current.aim, ...(aimNowRef.current.set ? { aimSet: true as const } : {}) } : {}) });
    }

    // Card Clash: preprocess dart (segment redirects, multiplier changes, value floors/caps)
    if (isCardClash) {
      // Filter out finalLegOnly effects unless in final leg
      const inFinalLeg = legsNeeded - legWins[turn] === 1;
      const effectsForDart = inFinalLeg ? activeEffects : activeEffects.filter(e => !e.finalLegOnly);
      dart = ccPreprocessDart(dart, visitDarts.length, effectsForDart, turn, scores[turn]);
    }

    // Chaos Lab: resolve Board Marks against this dart. Runs on the real,
    // already-preprocessed dart, and never influences cum/nv/rem for THIS
    // dart's own scoring below — Hot/Trap rewards apply via a separate
    // setScores call, so they never interfere with this dart's own bust/
    // checkout math. Also stashed into pendingBoardMarkAdjustmentRef in case
    // this exact dart also wins the leg — see BUGFIX note on the ref itself.
    if (isCardClash && isChaosLabMode && activeBoardMarks.length > 0) {
      const dartResult = toBoardMarkDartResult(dart, String(turn));
      const resolved = resolveBoardMarksForDart(activeBoardMarks, { dartResult });
      if (resolved.events.length > 0) {
        setActiveBoardMarks(resolved.marks);
        const hot = resolved.events.find(e => e.type === "board_mark_hot_triggered");
        const cold = resolved.events.find(e => e.type === "card_clash_trigger_blocked_by_cold_mark");
        const trap = resolved.events.find(e => e.type === "card_clash_trigger_cancelled_by_trap_mark");
        if (hot) {
          const triggeredMark = activeBoardMarks.find(m => m.id === hot.markId);
          const payload = (triggeredMark?.metadata?.payload as string) ?? "score_shift";
          const rewardPlayer = turn as 0 | 1;
          const otherPlayer: 0 | 1 = rewardPlayer === 0 ? 1 : 0;

          if (payload === "swap_scores") {
            setScores(prev => {
              const n: [number, number] = [prev[1], prev[0]];
              cardDebugLog("X01Scorer", "[CHAOS_LAB] Score Swap triggered", { triggeredBy: rewardPlayer, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_score_swap", { triggeredBy: rewardPlayer, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: "🔄 SCORES SWAPPED!", player: rewardPlayer, key: `boardmark-swap-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🔄", color: "#c084fc", text: "Score Swap!" });
          } else if (payload === "double_next_visit") {
            setActiveEffects(prev => [...prev, { cardName: "Surge (Board Mark)", appliedBy: rewardPlayer, affectsPlayer: rewardPlayer, status: "pending", allDartsMultiplier: 2 }]); // pending: reliably applies to their NEXT full visit, not "whatever's left of this one" (which could be zero darts)
            cardDebugLog("X01Scorer", "[CHAOS_LAB] Surge triggered", { player: rewardPlayer });
            matchLoggerRef.current.log("chaos_lab_surge", { player: rewardPlayer });
            setLastActivation({ cardName: "⚡ SURGE! Your next visit scores ×2", player: rewardPlayer, key: `boardmark-surge-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "⚡", color: "#ff8a3d", text: "Surge: next visit ×2" });
          } else if (payload === "leech_score") {
            // Trigger player's own dart scores completely normally for them
            // (untouched) — 50%/35% of that same dart's value ALSO hurts
            // their opponent. One dart, two consequences.
            const leechPct = triggeredMark?.createdByCardId === "prototype_parasite" ? 0.35 : 0.5;
            const leechAmount = Math.floor(dart.value * leechPct);
            setScores(prev => {
              const n = [...prev] as [number, number];
              n[otherPlayer] = n[otherPlayer] + leechAmount;
              cardDebugLog("X01Scorer", "[CHAOS_LAB] Leech triggered", { player: rewardPlayer, dartValue: dart.value, leechAmount, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_leech", { player: rewardPlayer, dartValue: dart.value, leechAmount, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: `🩸 SIPHONED! +${leechAmount} to them`, player: rewardPlayer, key: `boardmark-leech-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🩸", color: "#ff8a3d", text: `Siphon: +${leechAmount} to opponent` });
          } else {
            const magnitude = computeBoardMarkTriggerMagnitude(triggeredMark!, "X01", "hot");
            const isSteal = !!triggeredMark?.metadata?.steal;
            pendingBoardMarkAdjustmentRef.current[rewardPlayer] += magnitude; // reduces their starting score if this ends the leg
            if (isSteal) pendingBoardMarkAdjustmentRef.current[otherPlayer] -= magnitude; // increases theirs
            setScores(prev => {
              const n = [...prev] as [number, number];
              n[rewardPlayer] = clampX01RemainingAfterReduction(Math.max(0, n[rewardPlayer] - magnitude));
              if (isSteal) n[otherPlayer] = n[otherPlayer] + magnitude; // zero-sum: what you win, they lose
              cardDebugLog("X01Scorer", "[CHAOS_LAB] Hot triggered", { target: triggeredMark?.target, player: rewardPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_hot_triggered", { target: triggeredMark?.target, player: rewardPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: isSteal ? `🔥💰 Stolen! -${magnitude}` : `🔥 Hot! -${magnitude}`, player: rewardPlayer, key: `boardmark-hot-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🔥", color: "#ff8a3d", text: isSteal ? `Hot (steal): -${magnitude} bonus, opponent +${magnitude}` : `Hot bonus: -${magnitude}` });
          }
        } else if (trap) {
          const triggeredMark = activeBoardMarks.find(m => m.id === trap.markId);
          const payload = (triggeredMark?.metadata?.payload as string) ?? "score_shift";
          const penalizedPlayer = turn as 0 | 1;
          const trapOwner: 0 | 1 | undefined = triggeredMark ? (Number(triggeredMark.ownerPlayerId) as 0 | 1) : undefined;

          if (payload === "weaken_next_visit") {
            setActiveEffects(prev => [...prev, { cardName: "Weakened (Board Mark)", appliedBy: trapOwner ?? (penalizedPlayer === 0 ? 1 : 0), affectsPlayer: penalizedPlayer, status: "pending", allDartsMultiplier: 0.5 }]); // pending: applies to their NEXT full visit
            cardDebugLog("X01Scorer", "[CHAOS_LAB] Weakened triggered", { player: penalizedPlayer });
            matchLoggerRef.current.log("chaos_lab_weakened", { player: penalizedPlayer });
            setLastActivation({ cardName: "🥶 WEAKENED! Their next visit scores ×0.5", player: penalizedPlayer, key: `boardmark-weaken-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, penalizedPlayer, { icon: "🥶", color: "#ff4d4d", text: "Weakened: next visit ×0.5" });
          } else {
            const magnitude = computeBoardMarkTriggerMagnitude(triggeredMark!, "X01", "trap");
            const isSteal = !!triggeredMark?.metadata?.steal;
            pendingBoardMarkAdjustmentRef.current[penalizedPlayer] -= magnitude; // increases their starting score if this ends the leg
            if (isSteal && trapOwner !== undefined) pendingBoardMarkAdjustmentRef.current[trapOwner] += magnitude;
            setScores(prev => {
              const n = [...prev] as [number, number];
              n[penalizedPlayer] = n[penalizedPlayer] + magnitude;
              if (isSteal && trapOwner !== undefined) n[trapOwner] = clampX01RemainingAfterReduction(Math.max(0, n[trapOwner] - magnitude)); // trapper gets what the trapped player lost
              cardDebugLog("X01Scorer", "[CHAOS_LAB] Trap sprung", { target: triggeredMark?.target, player: penalizedPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_trap_sprung", { target: triggeredMark?.target, player: penalizedPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: isSteal ? `⚠️💰 Robbed! +${magnitude}` : `⚠️ Trap! +${magnitude}`, player: penalizedPlayer, key: `boardmark-trap-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, penalizedPlayer, { icon: "⚠️", color: "#ff4d4d", text: isSteal ? `Trap (steal): +${magnitude} penalty, opponent -${magnitude}` : `Trap penalty: +${magnitude}` });
          }
        } else if (cold) {
          matchLoggerRef.current.log("chaos_lab_cold_blocked", { target: cold.target, player: turn });
          setLastActivation({ cardName: "❄️ Blocked by Cold", player: turn as 0 | 1, key: `boardmark-cold-${Date.now()}` });
          logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "❄️", color: "#5ec8ff", text: "Blocked by Cold — no trigger" });
        }
        cardDebugLog("X01Scorer", "[CHAOS_LAB] Board Mark events", resolved.events);
        matchLoggerRef.current.log("chaos_lab_resolver_events", { events: resolved.events, activeMarksAfter: resolved.marks.map(m => ({ id: m.id, type: m.type, target: m.target })) });
      }
    }

    const nv = [...visitDarts, dart];
    let cum = nv.reduce((s, d) => s + d.value, 0);
    // Card Clash: apply visit-total cap (Mercy Killer=60, Shutdown=50)
    if (isCardClash) cum = ccApplyVisitCap(cum, activeEffects, turn);
    const rem = scores[turn] - cum;

    if (rem < 0) {
      // Card Clash: Safety Net (bust→half) / Close Control (final 50, dart→1pt)
      if (isCardClash) {
        const intercept = ccInterceptBust(cum, cum, scores[turn], activeEffects, turn);
        if (intercept.prevent) {
          const reduction = intercept.halvedVisit ?? 0;
          if (turn === 0) { p1StatsRef.current.darts += nv.length; p1StatsRef.current.score += reduction; }
          if (turn === 1 && isHumanVsHuman) { p2StatsRef.current.darts += nv.length; p2StatsRef.current.score += reduction; }
          setScores(prev => { const n=[...prev] as [number,number]; n[turn] = Math.max(1, n[turn] - reduction); return n; });
          setHistory(h => [...h, { turn, score: reduction, left: scores[turn] - reduction, darts: nv, boardMarkNotes: isChaosLabMode ? [...boardMarkVisitNotesRef.current[turn]] : undefined }]);
          setVisitDarts([]);
          setActiveEffects(prev => ccExpireOnTurnEnd(prev, turn));
          setTurn(t => soloMode ? 0 : (t===0?1:0));
          return;
        }
      }
      if (turn === 0) p1StatsRef.current.darts += nv.length;
      if (turn === 1 && isHumanVsHuman) p2StatsRef.current.darts += nv.length;
      triggerBust(nv, bustResetTo !== undefined ? `BUST — score reset to ${bustResetTo}` : "BUST — overshot!");
      return;
    }
    // Score of 1 is unreachable in double-out (minimum finish is D1 = 2) — bust immediately
    if (rem === 1 && (doubleOut || masterOut)) {
      if (turn === 0) p1StatsRef.current.darts += nv.length;
      if (turn === 1 && isHumanVsHuman) p2StatsRef.current.darts += nv.length;
      triggerBust(nv, "BUST — can't leave 1!");
      return;
    }
    if (rem === 0) {
      // Card Clash: Turn Enforcer — must throw all 3 darts before finishing
      if (isCardClash) {
        const isDbl = dart.multiplier === 2 || (dart.segment === 25 && dart.value === 50);
        if (ccShouldBlockFinish(nv.length - 1, isDbl, activeEffects, turn)) {
          // Score the dart but don't end the game; next dart will naturally bust (rem=0)
          setVisitDarts(nv);
          return;
        }
        // Trapped: force turn end after 1 dart if not a valid finish
        if (nv.length === 1 && !isValidOut(dart) &&
            activeEffects.some(e => e.status === "active" && e.affectsPlayer === turn && e.mustFinishAfterOneDart)) {
          setVisitDarts([]);
          setActiveEffects(prev => ccExpireOnTurnEnd(prev, turn));
          setTurn(t => soloMode ? 0 : (t===0?1:0));
          return;
        }
      }
      // Check if finish is blocked by Scoring Arsenal (forceFullTurn)
      if (isValidOut(dart) && nv.length < 3 &&
          activeEffects.some(e => e.status === "active" && e.affectsPlayer === turn && e.forceFullTurn)) {
        setVisitDarts(nv);
        return;
      }
      if (isValidOut(dart)) {
        if (turn === 0) {
          p1StatsRef.current.darts += nv.length;
          p1StatsRef.current.score += cum;
          bumpVisitMilestones(p1StatsRef.current, cum);
          p1StatsRef.current.coHits++;
        }
        if (turn === 1 && isHumanVsHuman) {
          p2StatsRef.current.darts += nv.length;
          p2StatsRef.current.score += cum;
          bumpVisitMilestones(p2StatsRef.current, cum);
          p2StatsRef.current.coHits++;
        }
        
        // CARD CLASH FIX 118: Finishing Bonus - add +50 immediately before win
        if (isCardClash) {
          const hasFinishingBonus = activeEffects.some(e => 
            e.status === "active" && e.affectsPlayer === turn && e.cardName === "Finishing Bonus"
          );
          if (hasFinishingBonus) {
            setScores(prev => {
              const ns: [number, number] = [...prev];
              ns[turn] = Math.max(0, ns[turn] - 50);  // X01: reduce remaining by 50 (good for player)
              return ns;
            });
          }
        }
        
        handleWin(turn, nv);
      } else {
        // Card Clash: Checkout Confidence — allow 1 free retry if missing double finish
        const hasCheckoutConfidence = isCardClash && 
          activeEffects.some(e => e.status === "active" && e.affectsPlayer === turn && e.freeRetryOnDoubleMiss);
        const canUseRetry = freeRetriesUsed[turn] === 0;
        const inCheckout = doubleOut && nv.length < 4; // Allow up to 4 darts with retry
        
        if (hasCheckoutConfidence && canUseRetry && inCheckout) {
          setFreeRetriesUsed(prev => {
            const n = [...prev] as [number, number];
            n[turn]++;
            return n;
          });
          setVisitDarts(nv); // Keep this dart, allow next one
          return;
        }
        
        if (turn === 0) p1StatsRef.current.darts += nv.length;
        if (turn === 1 && isHumanVsHuman) p2StatsRef.current.darts += nv.length;
        triggerBust(nv, bullFinish ? "BUST — must finish on Bull's-eye (50)!" : doubleOut ? "BUST — must finish on a double!" : trebleOut ? "BUST — treble required!" : "BUST!");
      }
      return;
    }

    // Card Clash: Trapped — if dart 1 is not a win, end turn immediately
    if (isCardClash && nv.length === 1 &&
        activeEffects.some(e => e.status === "active" && e.affectsPlayer === turn && e.mustFinishAfterOneDart)) {
      setVisitDarts([]);
      setActiveEffects(prev => ccExpireOnTurnEnd(prev, turn));
      setTurn(t => soloMode ? 0 : (t===0?1:0));
      return;
    }

    setVisitDarts(nv);
    if (nv.length === 3) {
      if (turn === 0) {
        p1StatsRef.current.darts += 3;
        p1StatsRef.current.score += cum;
        bumpVisitMilestones(p1StatsRef.current, cum);
      }
      if (turn === 1 && isHumanVsHuman) {
        p2StatsRef.current.darts += 3;
        p2StatsRef.current.score += cum;
        bumpVisitMilestones(p2StatsRef.current, cum);
      }
      // Card Clash: visit-end bonuses (Power Surge, Rust Hands, Mental Block, High Roller, etc.)
      let effectiveCum = cum;
      if (isCardClash) {
        // Filter out finalLegOnly effects unless in final leg
        const inFinalLeg = legsNeeded - legWins[turn] === 1;
        const effectsForVisitEnd = inFinalLeg ? activeEffects : activeEffects.filter(e => !e.finalLegOnly);
        const { bonusReduction, extraPenalty, newDeferredEffects } = ccApplyVisitEnd(cum, nv.length, effectsForVisitEnd, turn, legWins);
        effectiveCum = Math.max(0, cum + bonusReduction - extraPenalty);
        // THEME 2: Add any newly deferred effects to activeEffects
        if (newDeferredEffects.length > 0) {
          setActiveEffects(prev => [...prev, ...newDeferredEffects]);
        }
      }
      setScores(prev => { const n=[...prev] as [number,number]; n[turn] = Math.max(1, n[turn] - effectiveCum); return n; });
      setHistory(h => [...h, { turn, score: effectiveCum, left: scores[turn] - effectiveCum, darts: nv, boardMarkNotes: isChaosLabMode ? [...boardMarkVisitNotesRef.current[turn]] : undefined, leg: legNo, openedBefore: visitStartOpenedRef.current }]);
      setVisitDarts([]);
      // Card Clash: expire this-turn effects; promote opponent's pending → active
      if (isCardClash) setActiveEffects(prev => ccExpireOnTurnEnd(prev, turn));
      setTurn(t => soloMode ? 0 : (t===0?1:0));
    }
  }, [bust, visitDarts, turn, started, doubleIn, scores, legWins, triggerBust, handleWin, bustResetTo, bullFinish, doubleOut, trebleOut, isValidOut, noTrebles, isCardClash, activeEffects, isChaosLabMode, activeBoardMarks, freeRetriesUsed, legNo, cork, fatBull, masterOut]);

  // ---------------------------------------------------------------- soft-tip round limit & cork
  // When both players have used the leg's round limit without a finish, a cork at the bull decides
  // the leg (DARTSLIVE rule). Cork darts join the dart log as bull darts so the server replays them.
  useEffect(() => {
    if (!roundLimit || cork || bust || visitDarts.length > 0) return;
    const inLeg = history.filter(h => h.leg === legNo);
    if ([0, 1].every(p => inLeg.filter(h => h.turn === p).length >= roundLimit)) {
      botTimersRef.current.forEach(clearTimeout); botTimersRef.current = [];
      setCork({ starter: legStarter, throws: [] });
      setTurn(legStarter);
    }
  }, [roundLimit, cork, bust, visitDarts, history, legNo, legStarter]);
  // A decided cork clears only when the next leg starts, so no bot visit is planned in the hand-over.
  useEffect(() => { setCork(c => (c?.decided ? null : c)); }, [legNo]);
  const corkThrower = cork && !cork.decided ? resolveBullUp(cork.starter, cork.throws).nextThrower : null;
  const throwCork = useCallback((t: BullThrow) => {
    if (!cork || cork.decided) return;
    { const c = corkDart(t); pushDartLog([...dartLogRef.current, { ...c, label: c.label ?? "Miss" }]); }
    const throws = [...cork.throws, t];
    const result = resolveBullUp(cork.starter, throws);
    if (result.winner === null) { setCork({ starter: cork.starter, throws }); setTurn(result.nextThrower!); return; }
    setCork({ starter: cork.starter, throws, decided: true });
    handleWin(result.winner, []);
  }, [cork, handleWin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cork || corkThrower !== 1 || !botConfig) return;
    const dart = botCorkPlanner ? botCorkPlanner({ legNo, throwIndex: cork.throws.length }) : corkDart(botBullThrow(botConfig.hitAcc ?? 0.5, Math.random));
    const t = safeTimeout(() => throwCork(dart.segment === 25 ? (dart.multiplier === 2 ? "INNER" : "OUTER") : "MISS"), 900);
    return () => clearTimeout(t);
  }, [cork, corkThrower, botConfig, legNo]); // eslint-disable-line react-hooks/exhaustive-deps
  const roundNo = roundLimit ? Math.min(roundLimit, history.filter(h => h.leg === legNo && h.turn === legStarter).length + (turn === legStarter || visitDarts.length > 0 ? 1 : 0)) : 0;

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => {
    if (legOverRef.current || bust || cork || partnerTurn) return;
    if (visitDarts.length > 0) {
      // Remove the last dart within the current visit
      const remaining = visitDarts.slice(0, -1);
      setVisitDarts(remaining);
      pushDartLog(dartLogRef.current.slice(0, -1));
      unmarkStats(1);
      // A6.5: undoing the opening double un-opens the player again.
      if (doubleIn && !visitStartOpenedRef.current) {
        const stillOpen = remaining.some(d => opensLeg(d, "DOUBLE"));
        setStarted(prev => { const n = [...prev] as [boolean, boolean]; n[turn] = stillOpen; return n; });
      }
      // NOTE: activeEffects persist within a turn (that's correct)
    } else if (history.length > 0 && !partnerVisitPlanner) {
      // Build new state from history stack. A6.5: undo never crosses a leg
      // boundary (the finished leg is settled), and restores opening state.
      const h = [...history];
      const sameLeg = (e: typeof h[number] | undefined) => !!e && (e.leg ?? legNo) === legNo;
      if (!sameLeg(h[h.length - 1])) return;
      if (botConfig && h[h.length - 1].turn === 1 && !sameLeg(h[h.length - 2])) return; // bot opened this leg; nothing of the human's to undo
      const last = h.pop()!;
      const newScores: [number, number] = [...scores];
      const newStarted: [boolean, boolean] = [...started];
      newScores[last.turn] = last.left + last.score;
      if (last.openedBefore !== undefined) newStarted[last.turn] = last.openedBefore;
      let finalTurn = last.turn as 0 | 1;
      let removedDarts = last.darts.length;

      // Vs-bot: if the most recent history entry was the bot's turn (turn=1),
      // also roll back the human's preceding visit so we land on the human's turn
      if (botConfig && last.turn === 1 && h.length > 0) {
        const prev = h.pop()!;
        newScores[prev.turn] = prev.left + prev.score;
        if (prev.openedBefore !== undefined) newStarted[prev.turn] = prev.openedBefore;
        finalTurn = prev.turn as 0 | 1;
        removedDarts += prev.darts.length;
      }

      setHistory(h);
      setScores(newScores);
      setStarted(newStarted);
      setTurn(finalTurn);
      setVisitDarts([]);
      pushDartLog(dartLogRef.current.slice(0, dartLogRef.current.length - removedDarts));
      unmarkStats(removedDarts);
      
      // CRITICAL FIX: When undoing to a different turn, clear activeEffects for the previous player
      // This prevents effects from leaking across turns
      if (isCardClash) {
        setActiveEffects(prev => 
          prev.filter(e => e.affectsPlayer !== last.turn || e.status === "expired")
        );
      }
    }
  };

  // ── Card Clash: Handle card activation ──
  const handleCardActivation = useCallback((cardId: string) => {
    const currentCards = turn === 0 ? p1Cards : p2Cards;
    const card = currentCards.find((c: any) => c.id?.toString() === cardId);
    if (!card) { 
      cardDebugLog("X01Scorer", "Card not found", { cardId }); 
      return; 
    }
    cardDebugLog("X01Scorer", "Card activated", { card: card.name, cardId });
    matchLoggerRef.current.log("card_activated_equip", { player: turn, card: card.name });

    const effects = ccActivateCard(card, turn, { scores, legWins }, undefined, { legHistory, legsNeeded });

    effects.forEach(e => {
      if (e.instant) {
        setScores(prev => {
          const n = [...prev] as [number, number];
          // THEME 3: Mode-specific instant effects (X01)
          if (e.instantRemainingPenalty) {
            n[e.affectsPlayer] = Math.max(1, n[e.affectsPlayer] + e.instantRemainingPenalty);
          }
          // Legacy fields (deprecated, kept for compatibility)
          if (e.instantP0Delta) n[0] = Math.max(1, n[0] + e.instantP0Delta);
          if (e.instantP1Delta) n[1] = Math.max(1, n[1] + e.instantP1Delta);
          return n;
        });
      }
    });
    const nonInstant = effects.filter(e => !e.instant);
    if (nonInstant.length > 0) {
      setActiveEffects(prev => [...prev, ...nonInstant]);
    }
    setLastActivation({ cardName: card.name, player: turn as 0 | 1, key: `${card.name}-${turn}-${Date.now()}` });
    setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
    
    // Mark card as permanently used (consumed for this match)
    if (!cardsUsed.some((c: any) => c.id === card.id)) {
      setCardsUsed(prev => [...prev, card]);
    }
    
    cardDebugLog("X01Scorer", "Effects queued", { effects: effects.map(e => `${e.cardName}→P${e.affectsPlayer}[${e.status}]`) });
  }, [p1Cards, p2Cards, cardsUsed, turn, scores, legWins]);

  // Activate deferred-next-turn effects when it becomes the player's turn
  // Also apply penalty blocking if player has blockOpponentPenalties active
  // Also evaluate opponent penalty Wildcards (Underdog Curse, etc.)
  useEffect(() => {
    if (isCardClash && started[turn]) {
      setActiveEffects(prev => {
        let updated = ccActivateDeferredNextTurnEffects(prev, turn);
        // FIX 104: Validate Unstoppable Checkout (checkoutOnly)
        updated = ccValidateCheckoutOnlyCards(updated, scores, turn);
        // FIX 107: Validate Exact Finish (requiresExactFinish)
        updated = ccValidateExactFinishCards(updated, scores, turn);
        // FIX 609: Win Bonus Removed - remove opponent momentum effects (Lucky Streak, Hot Hand, Momentum Surge)
        const hasBonusRemoval = updated.some(e => e.cardName === "Win Bonus Removed" && e.status === "active" && e.affectsPlayer === turn);
        if (hasBonusRemoval) {
          updated = updated.filter(e => {
            if (["Lucky Streak", "Momentum Surge", "Hot Hand"].includes(e.cardName) && e.affectsPlayer === turn) {
              return false;
            }
            return true;
          });
        }
        updated = ccApplyPenaltyBlockingIfNeeded(updated, turn);
        return updated;
      });
    }
  }, [turn, isCardClash, started, legWins, scores]);

  // Reset free retries at start of each turn (for Checkout Confidence)
  useEffect(() => {
    setFreeRetriesUsed([0, 0]);
  }, [turn]);

  // Activate deferred-next-leg effects when a new leg starts
  const prevLegWinsRef = useRef(legWins);
  useEffect(() => {
    if (isCardClash && legWins !== prevLegWinsRef.current) {
      // A leg has ended and a new one started
      // Activate deferred-next-leg effects for both players
      // Also evaluate conditional Wildcard cards at leg start
      setActiveEffects(prev => {
        let updated = prev;
        // Activate deferred-next-leg effects
        updated = ccActivateDeferredNextLegEffects(updated, 0);
        updated = ccActivateDeferredNextLegEffects(updated, 1);
        // NOTE: ccEvaluateConditionalWildcards disabled - conditional wildcard bonuses should only apply when card is manually played
        // The conditional checks (won previous leg, ahead in match, etc.) should happen in ccActivateCard instead
        // updated = updated.concat(ccEvaluateConditionalWildcards(0, legHistory, legWins, legsNeeded));
        // updated = updated.concat(ccEvaluateConditionalWildcards(1, legHistory, legWins, legsNeeded));
        return updated;
      });
      prevLegWinsRef.current = legWins;
    }
  }, [legWins, legHistory, isCardClash, legsNeeded]);

  // Card Clash Practice: bot (player 2) plays its own cards intelligently on its turn
  useEffect(() => {
    if (!isCardClash || !botConfig || turn !== 1 || bust) return;
    const unused = p2Cards.filter((c: any) => !cardsUsed.some((u: any) => u.id === c.id));
    if (unused.length === 0) return;
    const timer = safeTimeout(() => {
      const good = unused.filter((c: any) => c.category?.includes("GOOD"));
      const bad = unused.filter((c: any) => c.category?.includes("BAD"));
      const oppRemaining = scores[0];
      const myRemaining = scores[1];
      const oppInCheckoutRange = oppRemaining <= 170 && oppRemaining >= 2 && started[0];
      const behindInLegs = legWins[0] > legWins[1];
      const iAmInCheckoutRange = myRemaining <= 170 && myRemaining >= 2;

      let choice: any = null;
      if (oppInCheckoutRange && bad.length > 0 && Math.random() < 0.65) {
        choice = bad[Math.floor(Math.random() * bad.length)];
      } else if (good.length > 0 && (iAmInCheckoutRange || behindInLegs || Math.random() < 0.35)) {
        choice = good[Math.floor(Math.random() * good.length)];
      } else if (bad.length > 0 && Math.random() < 0.2) {
        choice = bad[Math.floor(Math.random() * bad.length)];
      }
      if (choice) handleCardActivation(choice.id?.toString());
    }, 400);
    return () => clearTimeout(timer);
  }, [turn, isCardClash, botConfig, p2Cards, cardsUsed, scores, legWins, started, bust, handleCardActivation]);

  const handleDartRef = useRef(handleDart);
  useEffect(() => { handleDartRef.current = handleDart; });
  
  // Mark active cards as used at turn end
  const markActiveCardsAsUsed = useCallback(() => {
    if (!isCardClash || activeEffects.length === 0) return;
    setCardsUsed(prev => {
      const newUsed = [...prev];
      // Mark all cards that have active effects for current player as used
      activeEffects.forEach(effect => {
        if (effect.affectsPlayer === turn && effect.appliedBy === turn) {
          const card = (turn === 0 ? p1Cards : p2Cards).find((c: any) => c.name === effect.cardName);
          if (card && !newUsed.some(c => c.id === card.id)) {
            newUsed.push(card);
          }
        }
      });
      return newUsed;
    });
  }, [isCardClash, activeEffects, turn, p1Cards, p2Cards]);
  // Career pairs: your partner's visits are thrown by their seeded bot, like the opponent's.
  // The planner is read through a ref (like the bot's): a refreshed callback after a checkpoint must never
  // re-plan a visit that is already being thrown.
  const [partnerTurn, setPartnerTurn] = useSnapState("X01Scorer.partnerTurn", false);
  const partnerPlannerRef = useRef(partnerVisitPlanner);
  partnerPlannerRef.current = partnerVisitPlanner;
  useEffect(() => {
    if (!partnerPlannerRef.current || turn !== 0 || bust || cork) { setPartnerTurn(false); return; }
    const plan = partnerPlannerRef.current({ remaining: scores[0], opened: started[0] });
    if (!plan) { setPartnerTurn(false); return; }
    setPartnerTurn(true);
    const hold = sceneLeft(), timers = plan.map((d, i) => safeTimeout(() => handleDartRef.current(d), hold + 700 * (i + 1)));
    botTimersRef.current = timers;
    return () => timers.forEach(clearTimeout);
  }, [turn, legNo, bust, cork]); // eslint-disable-line react-hooks/exhaustive-deps
  const isBotTurnX01 = (!!botConfig && turn === 1) || partnerTurn;
  useEffect(() => {
    if (!botConfig || turn !== 1 || bust || cork) return;
    const [d1, d2, d3] = botVisitPlanner
      ? botVisitPlanner({ remaining: scores[1], opened: started[1] }) as [Dart, Dart, Dart]
      : botX01Visit(scores[1], !!doubleOut, botConfig, { opened: started[1], pressure: !soloMode && scores[0] <= 170 });
    const hold = sceneLeft(); // not while the leg won scene is still up
    const t1 = safeTimeout(() => handleDartRef.current(d1), hold + 700);
    const t2 = safeTimeout(() => handleDartRef.current(d2), hold + 1400);
    const t3 = safeTimeout(() => handleDartRef.current(d3), hold + 2100);
    // Bot darts are pre-planned for the whole visit up front on fixed
    // timers, but a Card Clash effect can make an intended "planned miss"
    // actually score (e.g. Steady Hand), letting the bot finish the leg
    // early. This effect's own cleanup only runs once `turn` changes, which
    // doesn't happen until resetForLeg's own delayed callback well after the
    // win — so the still-scheduled dart(s) used to fire into the leg while
    // it was mid-transition. Stashing the ids here lets handleWin cancel
    // them the instant it actually wins, not up to ~1.5s later.
    botTimersRef.current = [t1, t2, t3];
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // A6.5: keyed on legNo too — a bot that wins a leg AND starts the next one
    // keeps turn === 1, which previously never re-fired this effect (match hang).
  }, [turn, botConfig, legNo, bust, cork]); // eslint-disable-line react-hooks/exhaustive-deps

  // Boss Battle: leg 1 never goes through resetForLeg (that only runs between
  // legs), so it needs its own one-time call on mount to keep leg numbering
  // 1-indexed and consistent with every later leg.
  useEffect(() => { onLegStart?.(1); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cum = visitDarts.reduce((s,d) => s+d.value, 0);
  const projected = scores[turn] - cum;
  // Display-only: what a visit-total cap (Mercy Killer, Shutdown) actually
  // leaves this visit worth, so the on-screen total/"leaves" line never
  // shows a number the game itself isn't using. Kept separate from `cum`/
  // `projected` above — those still drive the live checkout suggestion,
  // which reacts per-dart and isn't part of this fix.
  const cappedCum = isCardClash ? ccApplyVisitCap(cum, activeEffects, turn) : cum;
  const { fs, toggle: toggleFs, supported: fsSupported } = useFullscreen();
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

  // ── Card Clash: Load per-player cards written by CardClashMatchScorer ──
  useEffect(() => {
    if (sessionStorage.getItem("card_clash_mode") !== "true") return;
    setIsCardClash(true);
    setIsChaosMode(sessionStorage.getItem("card_clash_chaos_mode") === "true");
    setIsChaosLabMode(sessionStorage.getItem("card_clash_chaos_lab_mode") === "true");
    try {
      const p1Raw = sessionStorage.getItem("card_clash_p1_cards") || "[]";
      const p2Raw = sessionStorage.getItem("card_clash_p2_cards") || "[]";
      
      const p1 = JSON.parse(p1Raw);
      const p2 = JSON.parse(p2Raw);
      
      setP1Cards(p1);
      setP2Cards(p2);
      cardDebugLog("X01Scorer", "Card Clash mode active", { p1Cards: p1.length, p2Cards: p2.length });
    } catch (e) {
      cardDebugLog("X01Scorer", "Failed to load Card Clash cards from sessionStorage", e);
    }
  }, []);

  // ── Chaos Mode / Chaos Lab: deal 3 face-down mystery cards at the start of each fresh visit ──
  useEffect(() => {
    if (!isCardClash || !(isChaosMode || isChaosLabMode)) return;
    if (!started[turn]) return;
    if (visitDarts.length !== 0) return;
    const key = `${turn}:${history.length}`;

    // Chaos Lab: expire visit-end Board Marks for whoever's visit just ended
    // (the other player, relative to this fresh visit starting now). Also
    // grows Escalation cards' stage by one for every visit they survive
    // unhit (capped at 5, see computeBoardMarkTriggerMagnitude). Safe no-op
    // when activeBoardMarks is empty (e.g. every non-Chaos-Lab match).
    if (isChaosLabMode && boardMarkVisitEndKeyRef.current !== key) {
      boardMarkVisitEndKeyRef.current = key;
      const justEndedPlayer = String(turn === 0 ? 1 : 0);
      setActiveBoardMarks(prev => {
        const afterExpiry = expireBoardMarksForVisitEnd(prev, { visitId: key, visitPlayerId: justEndedPlayer });
        return afterExpiry.map(m => {
          if (m.createdByCardId !== "prototype_slow_burn" && m.createdByCardId !== "prototype_simmering_trap") return m;
          const stage = Math.min(5, Number(m.metadata?.escalationStage ?? 0) + 1);
          return { ...m, metadata: { ...m.metadata, escalationStage: stage } };
        });
      });
    }

    if (chaosResolvedKeyRef.current === key) return;
    const drawOptions = () => isChaosLabMode ? drawChaosLabOptions("X01", 3, setsToWin > 0) : drawChaosOptions("X01", 3);
    if (turn === 1 && botConfig) {
      // Bot picks instantly, no UI
      const opts = drawOptions();
      chaosResolvedKeyRef.current = key;
      const pick = opts[Math.floor(Math.random() * opts.length)];
      handleChaosCardActivationRef.current?.(pick);
      return;
    }
    setChaosOptions(drawOptions());
  }, [turn, visitDarts.length, started, isCardClash, isChaosMode, isChaosLabMode, history.length, botConfig]);

  // ── Board Curse: notify an outside wrapper every time a fresh visit begins ──
  const visitStartKeyRef = useRef<string>("");
  useEffect(() => {
    if (!onVisitStart) return;
    if (!started[turn]) return;
    if (visitDarts.length !== 0) return;
    const key = `${turn}:${history.length}`;
    if (visitStartKeyRef.current === key) return;
    visitStartKeyRef.current = key;
    onVisitStart(turn);
  }, [turn, visitDarts.length, started, history.length, onVisitStart]);

  // ── Chaos Mode: apply a revealed mystery card directly (no equip lookup) ──
  const handleChaosCardActivation = useCallback((card: CardData) => {
    cardDebugLog("X01Scorer", "Chaos card activated", { card: card.name });
    matchLoggerRef.current.log("card_drawn_chaos", { player: turn, card: card.name, category: card.category });

    // Chaos Lab: Sabotage cards (Erase/Purge) remove the opponent's active
    // mark(s) instead of placing a new one — resolved immediately on draw,
    // no dart needed. Falls back to placing the card's normal mark if the
    // opponent has nothing to remove, so it's never a dead draw.
    const sabotageKind = BOARD_MARK_SABOTAGE_CARD_IDS[card.id];
    if (sabotageKind) {
      const opponentPlayerId = String(turn === 0 ? 1 : 0);
      const sabotageResult = applyBoardMarkSabotage(activeBoardMarks, sabotageKind, opponentPlayerId);
      let usedFallback = sabotageResult.removedCount === 0;
      if (!usedFallback) {
        setActiveBoardMarks(sabotageResult.marks);
        matchLoggerRef.current.log("chaos_lab_sabotage", { card: card.name, kind: sabotageKind, removedCount: sabotageResult.removedCount });
        logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "💥", color: "#ff4d4d", text: `${card.name}: removed ${sabotageResult.removedCount} opponent mark${sabotageResult.removedCount > 1 ? "s" : ""}` });
      } else {
        const fallbackConfig = BOARD_MARK_CARD_ID_MAP[card.id];
        if (fallbackConfig) {
          const fallbackMark = createBoardMarkFromPrototypeCard(fallbackConfig, { ownerPlayerId: String(turn), opponentPlayerId, createdAtVisitId: `${turn}:${history.length}` })[0];
          const placement = placeBoardMark(activeBoardMarks, fallbackMark);
          if (placement.ok) setActiveBoardMarks(placement.marks);
          matchLoggerRef.current.log("chaos_lab_sabotage_fallback", { card: card.name, kind: sabotageKind, placed: placement.ok });
          logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "💥", color: "#ff4d4d", text: `${card.name}: nothing to ${sabotageKind}, placed a mark instead` });
        }
      }
      setLastActivation({ cardName: usedFallback ? `${card.name} (nothing to ${sabotageKind})` : `💥 ${card.name}!`, player: turn as 0 | 1, key: `boardmark-sabotage-${Date.now()}` });
      setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
      setChaosOptions(null);
      chaosResolvedKeyRef.current = `${turn}:${history.length}`;
      return;
    }

    // Chaos Lab: Match Swing cards read live match state and resolve
    // immediately on draw — no dart needed, never actually placed as a
    // mark. Falls back to a solid bonus if the condition isn't met, so
    // it's never a dead draw.
    const matchSwingKind = BOARD_MARK_MATCH_SWING_CARD_IDS[card.id];
    if (matchSwingKind) {
      const standing: [number, number] = matchSwingKind === "set_point" ? legWins : (setsToWin > 0 ? setWins : legWins);
      const outcome = computeMatchSwingOutcome(matchSwingKind, turn as 0 | 1, standing);
      matchLoggerRef.current.log("chaos_lab_match_swing", { card: card.name, kind: matchSwingKind, standing, conditionMet: outcome.conditionMet, delta: outcome.delta });
      if (outcome.conditionMet) {
        if (matchSwingKind === "set_point") {
          setLegWins(prev => [prev[0] + outcome.delta[0], prev[1] + outcome.delta[1]]);
        } else if (setsToWin > 0) {
          setSetWins(prev => [prev[0] + outcome.delta[0], prev[1] + outcome.delta[1]]);
        } else {
          setLegWins(prev => [prev[0] + outcome.delta[0], prev[1] + outcome.delta[1]]);
        }
        setLastActivation({ cardName: `🌪️ ${card.name}! Leg swing!`, player: turn as 0 | 1, key: `boardmark-swing-${Date.now()}` });
        logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "🌪️", color: "#c084fc", text: `${card.name}: leg swing triggered!` });
      } else {
        const fallbackMagnitude = getBoardMarkMagnitude("bull", "X01", "hot");
        const rewardPlayer = turn as 0 | 1;
        pendingBoardMarkAdjustmentRef.current[rewardPlayer] += fallbackMagnitude;
        setScores(prev => {
          const n = [...prev] as [number, number];
          n[rewardPlayer] = clampX01RemainingAfterReduction(Math.max(0, n[rewardPlayer] - fallbackMagnitude));
          return n;
        });
        setLastActivation({ cardName: `${card.name} — condition not met, +${fallbackMagnitude} instead`, player: rewardPlayer, key: `boardmark-swing-fallback-${Date.now()}` });
        logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🌪️", color: "#ff8a3d", text: `${card.name}: condition not met, +${fallbackMagnitude} bonus instead` });
      }
      setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
      setChaosOptions(null);
      chaosResolvedKeyRef.current = `${turn}:${history.length}`;
      return;
    }

    // Chaos Lab: Board Mark cards don't run through the normal effect engine
    // at all — they place a mark, which only ever affects future Card Clash
    // triggers via the Board Marks resolver, never scoring.
    const boardMarkConfig = BOARD_MARK_CARD_ID_MAP[card.id];
    if (boardMarkConfig) {
      const opponentPlayerId = String(turn === 0 ? 1 : 0);
      const newMarks = createBoardMarkFromPrototypeCard(boardMarkConfig, {
        ownerPlayerId: String(turn),
        opponentPlayerId,
        createdAtVisitId: `${turn}:${history.length}`,
      });
      setActiveBoardMarks(prev => {
        // Compound (risk/reward) cards produce 2 marks — place each independently;
        // if one is blocked by conflict/shield, the other can still go through.
        let current = prev;
        for (const mark of newMarks) {
          const result = placeBoardMark(current, mark);
          if (result.ok) {
            current = result.marks;
            matchLoggerRef.current.log("chaos_lab_mark_placed", { card: card.name, type: mark.type, target: mark.target, appliesTo: mark.appliesTo, owner: mark.ownerPlayerId });
          } else {
            matchLoggerRef.current.log("chaos_lab_mark_placement_blocked", { card: card.name, type: mark.type, target: mark.target, reason: result.reason });
          }
        }
        return current;
      });
      setLastActivation({ cardName: card.name, player: turn as 0 | 1, key: `${card.name}-${turn}-${Date.now()}` });
      setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
      setChaosOptions(null);
      chaosResolvedKeyRef.current = `${turn}:${history.length}`;
      return;
    }

    const effects = ccActivateCard(card, turn, { scores, legWins }, undefined, { legHistory, legsNeeded });
    effects.forEach(e => {
      if (e.instant) {
        setScores(prev => {
          const n = [...prev] as [number, number];
          if (e.instantRemainingPenalty) n[e.affectsPlayer] = Math.max(1, n[e.affectsPlayer] + e.instantRemainingPenalty);
          if (e.instantP0Delta) n[0] = Math.max(1, n[0] + e.instantP0Delta);
          if (e.instantP1Delta) n[1] = Math.max(1, n[1] + e.instantP1Delta);
          return n;
        });
      }
    });
    const nonInstant = effects.filter(e => !e.instant);
    if (nonInstant.length > 0) setActiveEffects(prev => [...prev, ...nonInstant]);
    setLastActivation({ cardName: card.name, player: turn as 0 | 1, key: `${card.name}-${turn}-${Date.now()}` });
    setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
    setChaosOptions(null);
    chaosResolvedKeyRef.current = `${turn}:${history.length}`;
  }, [turn, scores, legWins, legHistory, legsNeeded, history.length]);

  const handleChaosCardActivationRef = useRef(handleChaosCardActivation);
  handleChaosCardActivationRef.current = handleChaosCardActivation;

  // ── New scorer layouts (Visit total / Per dart) ─────────────────────────
  // Presentation only: input still goes through handleDart, so rules, undo,
  // the dart log and stats are the classic scorer's. Card Clash, Board Curse
  // effects and soft-tip round limits keep the classic layout (their extra UI
  // lives there). Visit total also needs plain double-out / straight-out
  // rules, because it turns a typed score into darts.
  const [preferredStyle] = useScorerStyle();
  const [matchStyle, setMatchStyle] = useSnapState<ModernMode | "classic" | null>("X01Scorer.matchStyle", null);
  const [aimPick, setAimPick] = useState<string | null>(null);
  // A new visit (turn passes or a leg starts) goes back to the automatic aim.
  useEffect(() => { if (visitDarts.length === 0) setAimPick(null); }, [turn, legNo, visitDarts.length === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  // Boss Battle and Board Curse run the effects engine with no cards in hand:
  // those get the new layout too (per dart only, so every dart meets the
  // effects), with the effects HUD in the banner. Real Card Clash / Chaos keep
  // the classic layout, where the card hand and chaos tools live.
  const effectsOnly = isCardClash && !isChaosMode && !isChaosLabMode && p1Cards.length === 0 && p2Cards.length === 0;
  const modernAllowed = (!isCardClash || effectsOnly) && !roundLimit;
  const totalAllowed = modernAllowed && !isCardClash && cardEffects.length === 0 && !doubleIn && !noTrebles && !trebleOut && !masterOut && !bullFinish && !partnerVisitPlanner;
  const wantedStyle: ModernMode | "classic" = matchStyle ?? preferredStyle;
  const modernMode: ModernMode | null = !modernAllowed || wantedStyle === "classic" ? null : (wantedStyle === "total" && totalAllowed ? "total" : "perdart");
  // Visit total queues its darts here; one dart per render so the engine sees each in order.
  const synthQueueRef = useRef<Dart[]>([]);
  const [synthTick, setSynthTick] = useState(0);
  useEffect(() => {
    if (synthQueueRef.current.length === 0) return;
    if (bust) { synthQueueRef.current = []; return; }
    const next = synthQueueRef.current.shift()!;
    handleDartRef.current(next);
  }, [synthTick, visitDarts, history.length, turn, bust, legNo]);
  const queueVisit = (ds: Dart[]) => {
    if (bust || isBotTurnX01 || visitDarts.length > 0 || synthQueueRef.current.length > 0) return;
    synthQueueRef.current = ds.map(d => ({ ...d, typed: true }) as Dart);
    setSynthTick(t => t + 1);
  };

  // Aim recording: per-dart entry only (a typed visit total has no darts to aim), human throws only.
  const aimActive = aimRecording && modernMode === "perdart" && !isBotTurnX01 && !partnerTurn && !bust && (turn === 0 || isHumanVsHuman);
  const aimRemaining = scores[turn] - visitDarts.reduce((n, d) => n + d.value, 0);
  const aimAuto = autoAim(aimRemaining, !!doubleOut && (!doubleIn || started[turn]), CHECKOUTS);
  aimNowRef.current = aimActive ? { aim: aimPick ?? aimAuto, set: aimPick !== null && aimPick !== aimAuto } : null;
  const aimBar = aimActive ? <AimBar auto={aimAuto} pick={aimPick} onPick={setAimPick} /> : undefined;

  if (modernMode) {
    const playerStats = ([0, 1] as const).map(i => {
      const mine = history.filter(h => h.turn === i);
      const darts = mine.reduce((n, h) => n + h.darts.length, 0);
      const pts = mine.reduce((n, h) => n + h.score, 0);
      const legDarts = mine.filter(h => (h.leg ?? legNo) === legNo).reduce((n, h) => n + h.darts.length, 0) + (turn === i ? visitDarts.length : 0);
      return { avg: darts ? ((pts / darts) * 3).toFixed(1) : "–", darts: legDarts };
    }) as [{ avg: string; darts: number }, { avg: string; darts: number }];
    const lastVisit = ([0, 1] as const).map(i => {
      const mine = history.filter(h => h.turn === i && (h.leg ?? legNo) === legNo);
      return mine.length ? mine[mine.length - 1].score : null;
    }) as [number | null, number | null];
    const routes = ([0, 1] as const).map(i => {
      const rem = i === turn && !bust ? projected : scores[i];
      return rem <= 170 && rem >= 2 && (!doubleIn || started[i]) ? CHECKOUTS[rem] : undefined;
    }) as [string | undefined, string | undefined];
    const menu: { label: string; onClick: () => void; danger?: boolean }[] = [];
    if (fsSupported) menu.push({ label: fs ? "Exit fullscreen" : "Fullscreen", onClick: toggleFs });
    if (callerPack) menu.push({ label: callerOn ? "Caller off" : "Caller on", onClick: toggleCaller });
    else if (voiceEnabled) menu.push({ label: voiceMuted ? "Voice call-outs on" : "Voice call-outs off", onClick: toggleVoiceMuted });
    menu.push({ label: "Use classic scorer for this match", onClick: () => setMatchStyle("classic") });
    menu.push({ label: "Abandon match", danger: true, onClick: () => { if (window.confirm("Abandon this match?")) onAbandon(); } });
    const heading = setsToWin > 0
      ? `${startingScore} · Set ${setWins[0] + setWins[1] + 1} · Leg ${legWins[0] + legWins[1] + 1}`
      : `${startingScore} · Leg ${legNo}`;
    const legsLine = setsToWin > 0 ? `First to ${setsNeeded} sets, first to ${legsNeeded} legs per set` : legsNeeded > 1 ? `First to ${legsNeeded} legs` : undefined;
    return (
      <ModernX01
        mode={modernMode}
        canTotal={totalAllowed}
        onMode={m => setMatchStyle(m)}
        names={[p1Name, p2Name]}
        solo={soloMode}
        scores={scores}
        turn={turn}
        heading={heading}
        legsLine={legsLine}
        legWins={legWins}
        legsNeeded={legsNeeded}
        setWins={setsToWin > 0 ? setWins : undefined}
        stats={playerStats}
        routes={routes}
        visitDarts={visitDarts}
        bust={bust}
        bustMsg={bustMsg}
        waitingMsg={partnerTurn ? "Partner throwing" : isBotTurnX01 ? `${p2Name} throwing` : doubleIn && !started[turn] ? "Hit a double to start" : undefined}
        disabled={bust || isBotTurnX01 || synthQueueRef.current.length > 0}
        doubleOut={!!doubleOut}
        onDart={handleDart}
        onMiss={handleMiss}
        onUndo={handleUndo}
        onDarts={queueVisit}
        topBanner={isCardClash ? <>{topBanner}<CCEffectsHUD effects={activeEffects} names={[p1Name, p2Name]} lastActivation={lastActivation} /></> : topBanner}
        deadKeys={isCardClash ? deadKeysFor(activeEffects, turn) : undefined}
        menu={menu}
        lastVisit={lastVisit}
        aimBar={aimBar}
      />
    );
  }

  return (
    <>
    {cork && !cork.decided && (
      <div role="dialog" aria-label="Cork for the leg" style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "rgba(4,4,10,0.88)" }}>
        <div style={{ width: "100%", maxWidth: 380, borderRadius: 16, padding: 20, background: "#120d22", border: "1px solid rgba(83,214,196,0.45)", color: "#fff" }}>
          <div style={{ fontSize: 12, letterSpacing: "0.12em", textTransform: "uppercase", color: "#53d6c4" }}>Round limit reached</div>
          <div style={{ fontSize: 20, fontWeight: 800, margin: "4px 0 8px" }}>Cork for the leg</div>
          <p style={{ fontSize: 13, color: "rgba(255,255,255,0.75)", marginBottom: 12 }}>
            Nobody checked out in {roundLimit} rounds, so one dart each at the bull decides the leg. Nearest the centre wins; the same ring throws again in reverse order.
          </p>
          <ul style={{ fontSize: 13, marginBottom: 12 }}>
            {cork.throws.map((t, i) => {
              const who = resolveBullUp(cork.starter, cork.throws.slice(0, i)).nextThrower;
              return <li key={i}>{who === 0 ? p1Name : p2Name}: {t === "INNER" ? "Inner bull" : t === "OUTER" ? "Outer bull" : "Missed the bull"}</li>;
            })}
          </ul>
          {corkThrower === 0 || (corkThrower === 1 && !botConfig) ? (
            <div style={{ display: "grid", gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{corkThrower === 0 ? p1Name : p2Name} to throw</div>
              {(["INNER", "OUTER", "MISS"] as BullThrow[]).map(t => (
                <button key={t} className="career-btn career-btn-primary" style={{ justifyContent: "center" }} onClick={() => throwCork(t)}>
                  {t === "INNER" ? "Inner bull" : t === "OUTER" ? "Outer bull" : "Missed the bull"}
                </button>
              ))}
            </div>
          ) : <p role="status" style={{ fontSize: 13 }}>{p2Name} is throwing…</p>}
        </div>
      </div>
    )}
    <ScorerLayout
      top={<div className="space-y-3 x01-match-content">
        {topBanner}
        {roundLimit ? (
          <div aria-label="Soft-tip match rules" style={{ display: "flex", justifyContent: "center", gap: 8, fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase", color: "#53d6c4" }}>
            <span>Round {roundNo} / {roundLimit}</span>{fatBull && <span>· Fat bull</span>}{masterOut && <span>· Master out</span>}
          </div>
        ) : null}
        {/* Fullscreen toggle — always shown on mobile, hover-visible on desktop.
            Hidden entirely when the browser has no Fullscreen API for arbitrary
            elements (iOS Safari, standalone PWAs on iOS) — there's nothing the
            button could do there, so a dead control is worse than no control. */}
        {fsSupported && (
        <div className="flex justify-end">
        <button
          onClick={toggleFs}
          title={fs ? "Exit fullscreen" : "Go fullscreen"}
          className={isMobile ? "" : "opacity-30 hover:opacity-100 transition-opacity"}
          style={{
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: "0.5rem",
            padding: "0.4rem 0.75rem",
            color: "rgba(255,255,255,0.7)",
            display: "flex",
            alignItems: "center",
            gap: "0.4rem",
            fontSize: "0.7rem",
            fontFamily: "Oswald, sans-serif",
            fontWeight: 700,
            letterSpacing: "0.08em",
            cursor: "pointer",
          }}>
          {fs ? <Minimize size={13} /> : <Maximize size={13} />}
          {fs ? "EXIT FULL" : "FULLSCREEN"}
        </button>
      </div>
      )}
      <div className="x01-event-header">
        <div className="x01-event-brand">
          <span className="x01-event-target"><Target size={16} /></span>
          <div><b>TKDL</b><span>{startingScore} · X01</span></div>
        </div>
        <div className="x01-event-active">
          <span className="x01-live-indicator" />
          <div><small>{bust ? "VISIT BUST" : partnerTurn ? "PARTNER AT THE OCHE" : isBotTurnX01 ? "OPPONENT AT THE OCHE" : "AT THE OCHE"}</small><strong>{bust ? bustMsg : names[turn]}</strong></div>
        </div>
        <div className="x01-event-leg">
          <span>LEG</span><strong>{legNo}</strong>
          {legsNeeded > 1 ? <small>FIRST TO {legsNeeded}</small> : <small>IN PLAY</small>}
        </div>
      </div>
      <div className="pdc-divider x01-divider" />
      {/* Leg / Set score indicators */}
      {(setsToWin > 0 || (legs && legs > 1)) && (
        <div className="flex items-center justify-center gap-6 text-sm" style={{ fontFamily: "Oswald, sans-serif" }}>
          {setsToWin > 0 ? (
            <div className="flex items-center gap-8">
              <div className="text-center">
                <div style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.5rem", letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 4 }}>SETS</div>
                <div className="flex items-center gap-6">
                  {[0,1].map(i => (
                    <div key={i} className="text-center">
                      <div style={{ color: P_COLOR(i), fontSize: "0.65rem" }}>{names[i].split(" ")[0]}</div>
                      <div style={{ color: "#ffd24a", fontSize: "1.4rem", fontWeight: 900 }}>{setWins[i]}</div>
                      <div style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.6rem" }}>/{setsNeeded}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="text-center">
                <div style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.5rem", letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 4 }}>LEGS</div>
                <div className="flex items-center gap-6">
                  {[0,1].map(i => (
                    <div key={i} className="text-center">
                      <div style={{ color: P_COLOR(i), fontSize: "0.65rem" }}>{names[i].split(" ")[0]}</div>
                      <div style={{ color: "rgba(255,255,255,0.55)", fontSize: "1.1rem", fontWeight: 900 }}>
                        {legWins[i]}<span style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.65rem" }}>/{legsNeeded}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            [0,1].map(i => (
              <div key={i} className="flex items-center gap-1.5">
                <span style={{ color: P_COLOR(i) }}>{names[i]}</span>
                <span style={{ color: "#ffd24a", fontSize: "1.2rem", fontWeight: 900 }}>{legWins[i]}</span>
                <span style={{ color: "rgba(255,255,255,0.3)", fontSize: "0.7rem" }}>/{legsNeeded}</span>
              </div>
            ))
          )}
        </div>
      )}
      {callerPack ? (
        <div className="flex justify-end items-center gap-2">
          <button onClick={toggleCaller} title={callerOn ? "Turn the caller off" : "Turn the caller on"}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs"
            style={{ background: callerOn ? "rgba(0,229,160,0.1)" : "rgba(255,255,255,0.03)", border: `1px solid ${callerOn ? "rgba(0,229,160,0.4)" : "rgba(255,255,255,0.08)"}`, color: callerOn ? "#00e5a0" : "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            {callerOn ? "🔊 Caller on" : "🔇 Caller off"}
          </button>
        </div>
      ) : voiceEnabled && (
        <div className="flex justify-end items-center gap-2">
          {callerVoices.length > 0 && (
            <select value={callerVoiceURI ?? ""} onChange={e => changeCallerVoice(e.target.value)}
              title="Caller voice"
              className="px-2 py-1 rounded-lg text-xs max-w-[9rem]"
              style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.5)", fontFamily: "Oswald, sans-serif" }}>
              <option value="">Default voice</option>
              {callerVoices.map(v => (
                <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>
              ))}
            </select>
          )}
          <button onClick={toggleVoiceMuted} title={voiceMuted ? "Unmute voice call-outs" : "Mute voice call-outs"}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs"
            style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            {voiceMuted ? "🔇" : "🔊"} {voiceMuted ? "Voice off" : "Voice on"}
          </button>
        </div>
      )}
      {/* Scoreboard */}
      <div className={`x01-player-grid ${soloMode ? "grid grid-cols-1 gap-3 max-w-xs mx-auto w-full" : "grid grid-cols-2 gap-3"}`}>
        {([0, ...(soloMode ? [] : [1])] as (0|1)[]).map(i => (
          newScoringUI ? (
            <ScoreTower key={i} label={names[i]} value={scores[i]} max={startingScores[i]}
              playerIdx={i} active={turn===i && !bust} countsDown
              sub={doubleIn && !started[i] ? "double in required" : undefined} />
          ) : (
            <PlayerCard key={i} name={names[i]} score={scores[i]}
              turn={i===0} active={turn===i && !bust}
              sub={doubleIn && !started[i] ? "double in required" : undefined} />
          )
        ))}
      </div>
      {isCardClash && <CCEffectsHUD effects={activeEffects} names={[p1Name, p2Name]} lastActivation={lastActivation} />}
      {isCardClash && isChaosLabMode && <BoardMarksHUD marks={activeBoardMarks} names={[p1Name, p2Name]} engine="X01" viewerIdx={turn as 0 | 1} />}
      {isCardClash && isChaosLabMode && <ChaosLabActivityLog entries={chaosLabActivityLogRef.current} names={[p1Name, p2Name]} />}
      {/* Checkout bar — updates live after every dart in the visit */}
      {([0, ...(soloMode ? [] : [1])] as (0|1)[]).map(i => {
        // For the active player, use the live remaining (score minus darts thrown so far this visit)
        // so the suggestion updates dart-by-dart. For inactive player use committed score.
        const liveRem = (i === turn && !bust) ? projected : scores[i];
        const co = (liveRem <= 170 && liveRem >= 2 && (!doubleIn || started[i])) ? CHECKOUTS[liveRem] : undefined;
        if (!co) return null;
        return <CheckoutBar key={i} checkout={co} playerName={names[i]} playerIdx={i as 0|1} active={i === turn} />;
      })}
      {bust ? <BustBanner msg={bustMsg} /> : partnerTurn ? <TurnBanner name={names[0]} turn={0} msg="— PARTNER THROWING…" className="x01-turn-banner--plain" /> : isBotTurnX01 ? <TurnBanner name={names[1]} turn={1} msg={botConfig?.shadowProfile ? "— SHADOW THROWING…" : "— CPU THROWING…"} className="x01-turn-banner--plain" /> : <TurnBanner name={names[turn]} turn={turn} msg={doubleIn && !started[turn] ? "— hit a double to start" : undefined} className={doubleIn && !started[turn] ? "" : "x01-turn-banner--plain"} />}
      <div className="x01-visit-card">
        <SectionCard accentColor={scorerThemeColor}>
          <div className="x01-visit-heading"><span>THIS VISIT</span><b>{names[turn]}</b><i>{visitDarts.length}/3 DARTS{visitDarts.length > 0 && <em className="x01-visit-heading__leaves"> · LEAVES {(scores[turn] - cappedCum) >= 0 ? scores[turn] - cappedCum : "BUST"}</em>}</i></div>
          <VisitDarts darts={visitDarts} cappedTotal={isCardClash ? cappedCum : undefined} />
          {visitDarts.length > 0 && (
            <div className="x01-visit-leaves text-center text-xs mt-2" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
              {cappedCum} scored{cappedCum !== cum ? ` (${cum} capped)` : ""} → leaves {(scores[turn] - cappedCum) >= 0 ? scores[turn] - cappedCum : "BUST"}
            </div>
          )}
        </SectionCard>
      </div>
      {/* Card Modal - shows as overlay on top when showCards is true */}
      {showCards && isCardClash && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "rgba(0,0,0,0.8)",
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "center",
          zIndex: 1000,
          padding: "40px 16px 16px 16px",
          overflowY: "auto"
        }}
        onClick={() => setShowCards(false)}
        >
          <div style={{
            background: "linear-gradient(135deg, #0a0015 0%, #1a0033 100%)",
            border: "1.5px solid rgba(0,180,255,0.3)",
            borderRadius: "12px",
            padding: "16px",
            width: "100%",
            maxWidth: "480px",
            maxHeight: "50vh"
          }}
          onClick={(e) => e.stopPropagation()}
          >
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "12px"
            }}>
              <div style={{
                fontSize: "14px",
                fontWeight: 900,
                color: "#00d4ff",
                letterSpacing: "0.05em",
                fontFamily: "'Arial Black',sans-serif"
              }}>⚡ YOUR CARDS</div>
              <button
                onClick={() => setShowCards(false)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#00d4ff",
                  fontSize: "24px",
                  cursor: "pointer",
                  padding: 0
                }}
              >
                ✕
              </button>
            </div>

            {/* GOOD Cards */}
            <div style={{ marginBottom: "20px" }}>
              <div style={{
                fontSize: "11px",
                fontWeight: 900,
                color: "#00cc66",
                letterSpacing: "0.1em",
                marginBottom: "10px",
                textTransform: "uppercase"
              }}>GOOD CARDS</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                {(turn === 0 ? p1Cards : p2Cards)
                  .filter((c: any) => c.category?.includes("GOOD"))
                  .map((card: any) => {
                    const isPermanentlyUsed = cardsUsed.some((used: any) => used.id === card.id);
                    return (
                      <div
                        key={card.id}
                        onClick={() => {
                          if (!isPermanentlyUsed) setSelectedCard(card);
                        }}
                        style={{
                          cursor: isPermanentlyUsed ? "not-allowed" : "pointer",
                          opacity: isPermanentlyUsed ? 0.4 : 1,
                          transform: !isPermanentlyUsed ? "scale(1)" : "scale(0.9)",
                          transition: "all 0.2s",
                          position: "relative"
                        }}
                      >
                        <TKDLCard card={card} size="md" locked={isPermanentlyUsed} />
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* BAD Cards */}
            <div>
              <div style={{
                fontSize: "11px",
                fontWeight: 900,
                color: "#ff6b6b",
                letterSpacing: "0.1em",
                marginBottom: "10px",
                textTransform: "uppercase"
              }}>BAD CARDS</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                {(turn === 0 ? p1Cards : p2Cards)
                  .filter((c: any) => c.category?.includes("BAD"))
                  .map((card: any) => {
                    const isPermanentlyUsed = cardsUsed.some((used: any) => used.id === card.id);
                    return (
                      <div
                        key={card.id}
                        onClick={() => {
                          if (!isPermanentlyUsed) setSelectedCard(card);
                        }}
                        style={{
                          cursor: isPermanentlyUsed ? "not-allowed" : "pointer",
                          opacity: isPermanentlyUsed ? 0.4 : 1,
                          transform: !isPermanentlyUsed ? "scale(1)" : "scale(0.9)",
                          transition: "all 0.2s",
                          position: "relative"
                        }}
                      >
                        <TKDLCard card={card} size="md" locked={isPermanentlyUsed} />
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Recent Visits OR Card Toggle Button */}
      {(history.length > 0 || isCardClash) && (
        <SectionCard>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <div className="text-xs uppercase tracking-widest font-bold" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>
              {showCards ? "⚡ Your Cards" : "Recent Visits"}
            </div>
            {isCardClash && (
              <button
                onClick={() => setShowCards(!showCards)}
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  color: showCards ? "#00d4ff" : "rgba(255,255,255,0.4)",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "2px 6px",
                  transition: "color 0.2s",
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLButtonElement).style.color = "#00d4ff";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLButtonElement).style.color = showCards ? "#00d4ff" : "rgba(255,255,255,0.4)";
                }}
              >
                {showCards ? "Hide" : "Cards"}
              </button>
            )}
          </div>
          
          {!showCards && (
            [...(showCards ? [] : history)].reverse().slice(0, 5).map((h, i) => (
              <div key={i} style={{ padding: "1px 0" }}>
                <div className="flex justify-between text-xs py-0.5">
                  <span style={{ color: P_COLOR(h.turn), fontFamily: "Oswald, sans-serif" }}>{names[h.turn]}</span>
                  <span style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>+{h.score}</span>
                  <span style={{ color: "rgba(255,255,255,0.3)", fontFamily: "mono" }}>{h.left} left</span>
                </div>
                {h.boardMarkNotes && h.boardMarkNotes.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "1px", marginTop: "1px", marginBottom: "2px" }}>
                    {h.boardMarkNotes.map((note, ni) => (
                      <div key={ni} style={{ fontSize: "0.62rem", color: note.color, fontFamily: "Oswald, sans-serif", paddingLeft: "8px" }}>
                        {note.icon} {note.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </SectionCard>
      )}
      </div>
      }
      bot={<div className="flex flex-col gap-2 x01-keypad-dock">
        <DartInputBoard visitDartCount={visitDarts.length} onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo} disabled={bust || isBotTurnX01 || !!(cork && !cork.decided)} fatBull={fatBull} markedSegments={isCardClash && isChaosLabMode ? boardMarksToSegments(activeBoardMarks, "X01") : undefined} />
        <AbandonBtn onAbandon={() => { if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "X01", isChaosMode, isChaosLabMode }); onAbandon(); }} />
        {isCardClash && <DownloadMatchLogBtn logger={matchLoggerRef.current} />}
      </div>}
    />
    <CardActivationOverlay 
      equippedCards={(turn === 0 ? p1Cards : p2Cards).map(c => ({
        ...c,
        id: c.id || 0,
        isActive: cardsUsed.some((used: any) => used.id === c.id),
      }))}
      isVisible={isCardClash && (turn === 0 ? p1Cards : p2Cards).length > 0}
      selectedCard={selectedCard}
      onCardActivate={handleCardActivation}
      onClose={() => setSelectedCard(null)}
    />
    {isCardClash && (isChaosMode || isChaosLabMode) && chaosOptions && !(turn === 1 && botConfig) && (
      <ChaosCardReveal
        options={chaosOptions}
        playerLabel={names[turn]}
        onResolve={handleChaosCardActivation}
      />
    )}
    </>
  );
}

// ── Cricket Scorer ─────────────────────────────────────────────────────────────
const CRICKET_NUMS = [20, 19, 18, 17, 16, 15, 25];
const CRICKET_LABELS = ["20", "19", "18", "17", "16", "15", "Bull"];
const markSymbol = (m: number) => m === 0 ? "" : m === 1 ? "/" : m === 2 ? "✕" : "●";

export function CricketScorer({ resumeFrom, callItRef, p1Name, p2Name, cutThroat = false, includesBull = true, botConfig, onWin, onAbandon, onPracticeStats, onLiveState, cardEffects = [], legs: legsProp, setsToWin = 0, legsToWinSet = 3, soloMode = false, onCardsUsedChange, onLegStart, onVisitStart, topBanner, newScoringUI, scorerThemeColor, initialRecovery, onRecoveryState, firstThrower = 0, nums: numsProp, aimRecording = false, headStart }: {
  resumeFrom?: ResumeFrom;
  callItRef?: CallItHandle;
  p1Name: string; p2Name: string; cutThroat?: boolean; includesBull?: boolean; botConfig?: BotConfig;
  /** Practice: record which number each dart was aimed at (see lib/aim.ts cricketAutoAim), for the Cricket Shadow. */
  /** Handicap: how many numbers each player starts with already closed (the lowest numbers first). */
  headStart?: [number, number];
  aimRecording?: boolean;
  /** Numbers in play, bull last (Tactics uses 20 down to 10). Defaults to 20–15 and the bull. */
  nums?: number[];
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  onLiveState?: (state: LiveScoreState) => void;
  cardEffects?: any[];
  legs?: number;
  setsToWin?: number;
  legsToWinSet?: number;
  /** Board Curse: solo play against no opponent — turn stays pinned on player 0, and closing every
   *  number wins outright (player 1's score never moves off 0, so the normal win check passes as
   *  soon as everything's closed). Mirrors X01Scorer's soloMode. */
  soloMode?: boolean;
  /** Card Clash: fires with every card activation (equip mode AND chaos mode, both players) for reward reporting. */
  onCardsUsedChange?: (log: { cardId: string; usedBy: 0 | 1 }[]) => void;
  /** Boss Battle: fires once when leg N begins (1-indexed, including leg 1 on mount) — see X01Scorer's onLegStart for the full explanation. */
  onLegStart?: (legNumber: number) => void;
  /** Board Curse: fires every time a fresh visit begins — see X01Scorer's onVisitStart for the full explanation. */
  onVisitStart?: (turn: 0 | 1) => void;
  /** Board Curse: extra content rendered inside the scorer's own scrollable top
   *  region instead of as a page-level sibling — see X01Scorer's topBanner for why. */
  topBanner?: React.ReactNode;
  newScoringUI?: boolean;
  /** SCORER_THEME cosmetic: accent colour for the live scoring surface's SectionCard
   *  and the mode title — see X01Scorer's scorerThemeColor for the full explanation. */
  scorerThemeColor?: string | null;
  initialRecovery?: CricketRecoveryState;
  onRecoveryState?: (state: CricketRecoveryState) => void;
  /** Who throws first in leg 1 (bull-up winner); players are never swapped. */
  firstThrower?: 0 | 1;
}) {
  const safeTimeout = useSafeTimeout();
  const NUMS = numsProp ?? CRICKET_NUMS;
  // Every dart each player throws, for the league Cricket records. They are
  // kept with the match, so a resumed game still has them. Card Clash and Chaos Lab games send none.
  const cricketGameLogRef = useSnapRef<[GameDart[], GameDart[]]>("CricketScorer.gameLog", () => [[], []]);
  const cricketResumedRef = useRef(!!initialRecovery);
  // Every dart in order, whoever threw it, for the look-back (lib/dart-recorder.ts).
  const cricketRecorder = useContext(DartRecorderContext);
  // Shadow evidence (experimental): the ordered, post-undo dart stream for a standard one-leg
  // Cricket game between two people. Unverified; the server replays it before anything trusts it.
  const cricketEvidenceLogRef = useRef<{ segment: number; multiplier: number; value: number }[]>([]);
  const cricketEvidencePayload = () => {
    const eligible = !soloMode && !botConfig && !cricketResumedRef.current && !isCardClash && !isChaosMode && !isChaosLabMode &&
      !cutThroat && includesBull && !numsProp && setsToWin <= 0 && (!legsProp || legsProp <= 1) && cricketEvidenceLogRef.current.length > 0;
    return eligible ? { cricketEvidenceCandidate: { schemaVersion: 1 as const, capture: "ORDERED_SCORER_LOG" as const, verification: "UNVERIFIED" as const,
      game: "CRICKET" as const, variant: "STANDARD" as const, firstThrower, darts: cricketEvidenceLogRef.current.slice() } } : {};
  };
  // A resumed game whose darts weren't kept (a match started before 30 Dec 2026) sends none, rather than half of them.
  const [cricketKept] = useState(() => {
    const thrown = initialRecovery ? initialRecovery.snapHistory.length : 0, size = (l: [unknown[], unknown[]]) => l[0].length + l[1].length;
    const darts = size(cricketGameLogRef.current) >= thrown && (size(cricketGameLogRef.current) > 0 || !initialRecovery?.legHistory.length);
    return { darts, size: size(cricketGameLogRef.current) };
  });
  // Aim recording: each human dart's [aimed number, segment, multiplier, picked]. Kept with the match, so a resumed game still has them.
  const cricketAimLogRef = useSnapRef<[CricketAimEntry[], CricketAimEntry[]]>("CricketScorer.aimLog", () => [[], []]);
  const [cricketAimsKept] = useState(() => cricketAimLogRef.current[0].length + cricketAimLogRef.current[1].length === cricketKept.size);
  const cricketDartsLost = (aims = false) => !cricketKept.darts || (aims && !cricketAimsKept);
  const cricketAimNowRef = useRef<{ aim: number; set: boolean } | null>(null);
  const cricketAimPayload = () => {
    if (!aimRecording || cricketDartsLost(true) || isCardClash || isChaosMode || isChaosLabMode) return {};
    const real = (log: CricketAimEntry[]) => log.filter(e => e[1] >= 0); // drop the bot's placeholders
    const [a, b] = [real(cricketAimLogRef.current[0]), real(cricketAimLogRef.current[1])];
    return { ...(a.length ? { cricketAims: a.slice() } : {}), ...(b.length ? { p2CricketAims: b.slice() } : {}) };
  };
  const cricketGameStatsPayload = () => {
    if (cricketDartsLost() || isCardClash || isChaosMode || isChaosLabMode) return {};
    const nums = includesBull ? NUMS : NUMS.filter(n => n !== 25);
    return { gameStats: [cricketGameStats(cricketGameLogRef.current[0], nums), cricketGameStats(cricketGameLogRef.current[1], nums)] };
  };
  const ZERO = () => Array(NUMS.length).fill(0) as number[];
  const numCount = includesBull ? NUMS.length : NUMS.length - 1;
  const legs = legsProp;
  useEffect(() => { onLegStart?.(1); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setsNeeded = setsToWin > 0 ? Math.ceil(setsToWin / 2) : 0;
  const legsNeeded = setsToWin > 0 ? Math.ceil(legsToWinSet / 2) : (legs ? Math.ceil(legs / 2) : 0);
  // Handicap: pre-close each player's lowest numbers (never the bull).
  const startMarks = (): CricketMarks => {
    const order = NUMS.map((n, i) => ({ n, i })).filter(x => x.n !== 25 && (includesBull || x.n !== 25)).sort((a, b) => a.n - b.n);
    return [0, 1].map(p => { const m = ZERO(); for (const { i } of order.slice(0, Math.max(0, headStart?.[p] ?? 0))) m[i] = 3; return m; }) as CricketMarks;
  };
  const [marks, setMarks]       = useSnapState<CricketMarks>("CricketScorer.marks", () => initialRecovery?.marks ?? startMarks());
  const [scores, setScores]     = useSnapState<[number,number]>("CricketScorer.scores", () => initialRecovery?.scores ?? [0,0]);
  const [turn, setTurn]         = useSnapState<0|1>("CricketScorer.turn", () => initialRecovery?.turn ?? (soloMode ? 0 : resumeFrom?.starter ?? firstThrower));
  const [legWins, setLegWins]       = useSnapState<[number, number]>("CricketScorer.legWins", () => initialRecovery?.legWins ?? resumeFrom?.legs ?? [0, 0]);
  const [setWins, setSetWins]       = useSnapState<[number, number]>("CricketScorer.setWins", () => initialRecovery?.setWins ?? resumeFrom?.sets ?? [0, 0]);
  if (callItRef) callItRef.current = {
    peek: () => ({ mode: "cricket", setPlay: setsToWin > 0, sets: [setWins[0], setWins[1]], legs: [legWins[0], legWins[1]], leg: [scores[0], scores[1]] }),
    finish: () => { onPracticeStats?.({ sessionData: { mode: "cricket", ...cricketGameStatsPayload(), ...cricketAimPayload() } }); },
  };
  const [legHistory, setLegHistory] = useSnapState<(0|1)[]>("CricketScorer.legHistory", () => initialRecovery?.legHistory ?? []);
  const [legStarter, setLegStarter] = useSnapState<0 | 1>("CricketScorer.legStarter", () => initialRecovery?.legStarter ?? (soloMode ? 0 : resumeFrom?.starter ?? firstThrower));
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("CricketScorer.visitDarts", () => initialRecovery?.visitDarts ?? []);
  const [lastHit, setLastHit]   = useSnapState<string>("CricketScorer.lastHit", () => initialRecovery?.lastHit ?? "");
  useEffect(() => {
    onLiveState?.({ mode: "cricket", scores, turn, detail: [`${marks[0].reduce((sum, value) => sum + Math.min(3, value), 0)} marks`, `${marks[1].reduce((sum, value) => sum + Math.min(3, value), 0)} marks`], lastVisit: lastHit || undefined });
  }, [marks, scores, turn, lastHit, onLiveState]);
  const [snapHistory, setSnapHistory] = useSnapState<CricketUndoSnapshot[]>("CricketScorer.snapHistory", () => initialRecovery?.snapHistory ?? []);
  const [lockedNumbers, setLockedNumbers] = useSnapState<[Set<number>, Set<number>]>("CricketScorer.lockedNumbers", [new Set(), new Set()]); // Track locked numbers per player (Number Prison, Re-Opening Block)
  const [protectedNumbers, setProtectedNumbers] = useSnapState<[Set<number>, Set<number>]>("CricketScorer.protectedNumbers", [new Set(), new Set()]); // FIX 306: Numbers that can't be closed by opponent
  const [turnCounter, setTurnCounter] = useSnapState<number>("CricketScorer.turnCounter", 1); // FIX 309: Track turn number in leg (1-based) for Early Closer
  const [prevTurnMarks, setPrevTurnMarks] = useSnapState<[number[],number[]]>("CricketScorer.prevTurnMarks", [ZERO(), ZERO()] as CricketMarks); // Track marks from previous turn for Momentum Killer
  const [lastVisitMarkGains, setLastVisitMarkGains] = useSnapState<[number[],number[]]>("CricketScorer.lastVisitMarkGains", [ZERO(), ZERO()] as CricketMarks); // Track marks gained last visit for Momentum Killer/Streak Breaker
  const [visitMarkGains, setVisitMarkGains] = useSnapState<number[]>("CricketScorer.visitMarkGains", ZERO()); // Track marks gained this visit
  const [cricketVisitScore, setCricketVisitScore] = useSnapState("CricketScorer.cricketVisitScore", 0); // Track score gained this visit
  const [cricketVisitMarks, setCricketVisitMarks] = useSnapState("CricketScorer.cricketVisitMarks", 0); // Track total marks gained this visit
  const [cricketClosedThisVisit, setCricketClosedThisVisit] = useSnapState("CricketScorer.cricketClosedThisVisit", false); // Track if number was closed this visit

  // Card Clash state (populated from sessionStorage by CardClashMatchScorer)
  const [p1Cards, setP1Cards]         = useSnapState<any[]>("CricketScorer.p1Cards", []);
  const [p2Cards, setP2Cards]         = useSnapState<any[]>("CricketScorer.p2Cards", []);
  const [cardsUsed, setCardsUsed]     = useSnapState<any[]>("CricketScorer.cardsUsed", []);
  // Purpose-built log for reward reporting (separate from cardsUsed, which drives UI "already used" checks). Tracks every activation, equip-mode AND chaos.
  const [cardActivationLog, setCardActivationLog] = useSnapState<{ cardId: string; usedBy: 0 | 1 }[]>("CricketScorer.cardActivationLog", []);
  const [isCardClash, setIsCardClash] = useSnapState("CricketScorer.isCardClash", false);
  const [activeEffects, setActiveEffects] = useSnapState<CCEffect[]>("CricketScorer.activeEffects", []);
  const [lastActivation, setLastActivation] = useState<{ cardName: string; player: 0 | 1; key: string } | null>(null);
  const [showCards, setShowCards] = useState(false);
  const [selectedCard, setSelectedCard] = useState<any>(null);

  useEffect(() => {
    onCardsUsedChange?.(cardActivationLog);
  }, [cardActivationLog]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chaos Mode state (no equip — random mystery card dealt each visit)
  const [isChaosMode, setIsChaosMode] = useSnapState("CricketScorer.isChaosMode", false);
  const [chaosOptions, setChaosOptions] = useState<CardData[] | null>(null);
  const chaosResolvedKeyRef = useRef<string>("");

  // Chaos Lab state (Board Marks v1) — a separate mode from regular Chaos Mode,
  // never required by Standard Card Clash or existing Chaos Mode.
  const [isChaosLabMode, setIsChaosLabMode] = useSnapState("CricketScorer.isChaosLabMode", false);
  const [activeBoardMarks, setActiveBoardMarks] = useSnapState<BoardMark[]>("CricketScorer.activeBoardMarks", []);
  const boardMarkVisitEndKeyRef = useRef<string>("");
  // BUGFIX: a Hot/Trap reward applied via setScores on a dart that ALSO wins
  // the leg was getting silently wiped by resetForLeg's setScores([starting,
  // starting]) a moment later, before the player ever saw it. D16 in
  // particular is one of the most common checkout doubles, so this was very
  // reachable. This ref tracks any reward/penalty that hasn't yet "settled"
  // (survived to a fresh visit without the leg ending) -- resetForLeg
  // consumes it into the new leg's starting scores instead of losing it.
  const pendingBoardMarkAdjustmentRef = useRef<[number, number]>([0, 0]);
  // Collects Board Mark events for the current visit, per player — see X01Scorer's ref for the full comment.
  const boardMarkVisitNotesRef = useRef<[BoardMarkVisitNote[], BoardMarkVisitNote[]]>([[], []]);
  // Match-wide Chaos Lab Activity Log -- a persistent, engine-agnostic record
  // of every Chaos Lab event (Hot/Trap/Cold/Swap/Surge/Weaken/Leech/
  // Sabotage/Match Swing), shown on both X01 and Cricket regardless of
  // whether the engine has a per-visit "Recent Visits" panel. Capped at
  // CHAOS_LAB_ACTIVITY_LOG_CAP most recent entries.
  const chaosLabActivityLogRef = useRef<ChaosLabActivityEntry[]>([]);
  const [, setChaosLabActivityTick] = useState(0); // forces a re-render when the ref-based activity log changes
  // Structured match log — see X01Scorer's matchLoggerRef for the full comment.
  const matchLoggerRef = useRef(createMatchLogger({ engine: "CRICKET", p1Name, p2Name }));

  const names = [p1Name, p2Name];

  // ── Card Clash: Apply mark gain removal (Momentum Killer & Streak Breaker) ──
  const applyMarkGainRemoval = useCallback((target: 0|1, mode: "all" | "half") => {
    const gains = lastVisitMarkGains[target] || [];
    const totalGained = gains.reduce((sum, value) => sum + value, 0);
    const threshold = mode === "all" ? 2 : 3;
    if (totalGained < threshold) return;

    setMarks(prev => {
      const nm: typeof marks = [[...prev[0]] as any, [...prev[1]] as any];
      gains.forEach((gain, idx) => {
        if (gain <= 0) return;
        const reduction = mode === "all" ? gain : Math.ceil(gain / 2);
        nm[target][idx] = Math.max(0, nm[target][idx] - reduction);
      });
      cardDebugLog("CricketScorer", `[CARD_CLASH:${mode === "all" ? "MOMENTUM_KILLER" : "STREAK_BREAKER"}]`, { player: target, marksReduced: gains.length });
      return nm;
    });
  }, [lastVisitMarkGains]);

  // ── Card Clash: End cricket visit and apply visit-end effects ──
  const endCricketVisit = useCallback((completedPlayer: 0|1) => {
    // Pressure penalty: -30 if no number was closed this visit
    const pressurePenalty = activeEffects
      .filter(e => e.status === "active" && e.affectsPlayer === completedPlayer && e.pressureLoseIfNoClose)
      .reduce((sum, e) => sum + (e.pressureLoseIfNoClose ?? 0), 0);

    if (pressurePenalty > 0 && !cricketClosedThisVisit) {
      setScores(prev => {
        const ns: [number,number] = [...prev] as [number,number];
        ns[completedPlayer] = Math.max(0, ns[completedPlayer] - pressurePenalty);
        cardDebugLog("CricketScorer", "[CARD_CLASH:PRESSURE]", { player: completedPlayer, penalty: pressurePenalty });
        return ns;
      });
    }

    // Store this visit's mark gains for next player's Momentum Killer activation
    setLastVisitMarkGains(prev => {
      const next = [prev[0].slice(), prev[1].slice()] as [number[], number[]];
      next[completedPlayer] = visitMarkGains.slice();
      return next;
    });

    // Update prevTurnMarks for next comparison
    setPrevTurnMarks(prev => {
      const next = [prev[0].slice(), prev[1].slice()] as [number[], number[]];
      next[completedPlayer] = marks[completedPlayer].slice();
      return next;
    });

    // Reset visit state
    setVisitMarkGains(ZERO());
    setCricketVisitScore(0);
    setCricketVisitMarks(0);
    setCricketClosedThisVisit(false);
    setVisitDarts([]);

    // Expire turn-based effects and switch turn
    if (isCardClash) setActiveEffects(prev => ccExpireOnTurnEnd(prev, completedPlayer));
    setTurn(t => soloMode ? 0 : (t===0?1:0));
    setLastHit("");
  }, [activeEffects, cricketClosedThisVisit, isCardClash, marks, visitMarkGains, soloMode]);

  // Sync with cardEffects from parent (CardClashMatchScorer)
  useEffect(() => {
    if (cardEffects && cardEffects.length > 0) {
      setActiveEffects(cardEffects);
    }
  }, [cardEffects]);

  // ── Card Clash: Load per-player cards written by CardClashMatchScorer ──
  useEffect(() => {
    if (sessionStorage.getItem("card_clash_mode") !== "true") return;
    setIsCardClash(true);
    setIsChaosMode(sessionStorage.getItem("card_clash_chaos_mode") === "true");
    setIsChaosLabMode(sessionStorage.getItem("card_clash_chaos_lab_mode") === "true");
    try {
      const p1Raw = sessionStorage.getItem("card_clash_p1_cards") || "[]";
      const p2Raw = sessionStorage.getItem("card_clash_p2_cards") || "[]";
      
      const p1 = JSON.parse(p1Raw);
      const p2 = JSON.parse(p2Raw);
      
      setP1Cards(p1);
      setP2Cards(p2);
      cardDebugLog("CricketScorer", "Card Clash mode active", { p1Cards: p1.length, p2Cards: p2.length });
    } catch (e) {
      cardDebugLog("CricketScorer", "Failed to load Card Clash cards from sessionStorage", e);
    }
  }, []);

  // ── Chaos Mode / Chaos Lab: deal 3 face-down mystery cards at the start of each fresh visit ──
  useEffect(() => {
    if (!isCardClash || !(isChaosMode || isChaosLabMode)) return;
    if (visitDarts.length !== 0) return;
    const key = `${turn}:${legHistory.length}:${turnCounter}`;

    // Chaos Lab: expire visit-end Board Marks for whoever's visit just ended,
    // and grow Escalation cards' stage by one for every visit they survive unhit.
    if (isChaosLabMode && boardMarkVisitEndKeyRef.current !== key) {
      boardMarkVisitEndKeyRef.current = key;
      const justEndedPlayer = String(turn === 0 ? 1 : 0);
      setActiveBoardMarks(prev => {
        const afterExpiry = expireBoardMarksForVisitEnd(prev, { visitId: key, visitPlayerId: justEndedPlayer });
        return afterExpiry.map(m => {
          if (m.createdByCardId !== "prototype_slow_burn" && m.createdByCardId !== "prototype_simmering_trap") return m;
          const stage = Math.min(5, Number(m.metadata?.escalationStage ?? 0) + 1);
          return { ...m, metadata: { ...m.metadata, escalationStage: stage } };
        });
      });
    }

    if (chaosResolvedKeyRef.current === key) return;
    const drawOptions = () => isChaosLabMode ? drawChaosLabOptions("CRICKET", 3, setsToWin > 0) : drawChaosOptions("CRICKET", 3);
    if (turn === 1 && botConfig) {
      const opts = drawOptions();
      chaosResolvedKeyRef.current = key;
      const pick = opts[Math.floor(Math.random() * opts.length)];
      handleChaosCardActivationRef.current?.(pick);
      return;
    }
    setChaosOptions(drawOptions());
  }, [turn, visitDarts.length, isCardClash, isChaosMode, isChaosLabMode, turnCounter, legHistory, botConfig]);

  // ── Board Curse: notify an outside wrapper every time a fresh visit begins ──
  const visitStartKeyRefCri = useRef<string>("");
  useEffect(() => {
    if (!onVisitStart) return;
    if (visitDarts.length !== 0) return;
    const key = `${turn}:${legHistory.length}:${turnCounter}`;
    if (visitStartKeyRefCri.current === key) return;
    visitStartKeyRefCri.current = key;
    onVisitStart(turn);
  }, [turn, visitDarts.length, turnCounter, legHistory, onVisitStart]);

  // ── Chaos Mode: apply a revealed mystery card directly (no equip lookup) ──
  const handleChaosCardActivation = useCallback((card: CardData) => {
    cardDebugLog("CricketScorer", "Chaos card activated", { card: card.name });
    matchLoggerRef.current.log("card_drawn_chaos", { player: turn, card: card.name, category: card.category });

    // Chaos Lab: Sabotage cards (Erase/Purge) remove the opponent's active
    // mark(s) instead of placing a new one — resolved immediately on draw,
    // no dart needed. Falls back to placing the card's normal mark if the
    // opponent has nothing to remove, so it's never a dead draw.
    const sabotageKind = BOARD_MARK_SABOTAGE_CARD_IDS[card.id];
    if (sabotageKind) {
      const opponentPlayerId = String(turn === 0 ? 1 : 0);
      const sabotageResult = applyBoardMarkSabotage(activeBoardMarks, sabotageKind, opponentPlayerId);
      let usedFallback = sabotageResult.removedCount === 0;
      if (!usedFallback) {
        setActiveBoardMarks(sabotageResult.marks);
        matchLoggerRef.current.log("chaos_lab_sabotage", { card: card.name, kind: sabotageKind, removedCount: sabotageResult.removedCount });
        logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "💥", color: "#ff4d4d", text: `${card.name}: removed ${sabotageResult.removedCount} opponent mark${sabotageResult.removedCount > 1 ? "s" : ""}` });
      } else {
        const fallbackConfig = BOARD_MARK_CARD_ID_MAP[card.id];
        if (fallbackConfig) {
          const fallbackMark = createBoardMarkFromPrototypeCard(fallbackConfig, { ownerPlayerId: String(turn), opponentPlayerId, createdAtVisitId: `${turn}:${legHistory.length}:${turnCounter}` })[0];
          const placement = placeBoardMark(activeBoardMarks, fallbackMark);
          if (placement.ok) setActiveBoardMarks(placement.marks);
          matchLoggerRef.current.log("chaos_lab_sabotage_fallback", { card: card.name, kind: sabotageKind, placed: placement.ok });
          logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "💥", color: "#ff4d4d", text: `${card.name}: nothing to ${sabotageKind}, placed a mark instead` });
        }
      }
      setLastActivation({ cardName: usedFallback ? `${card.name} (nothing to ${sabotageKind})` : `💥 ${card.name}!`, player: turn as 0 | 1, key: `boardmark-sabotage-${Date.now()}` });
      setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
      setChaosOptions(null);
      chaosResolvedKeyRef.current = `${turn}:${legHistory.length}:${turnCounter}`;
      return;
    }

    // Chaos Lab: Match Swing cards read live match state and resolve
    // immediately on draw — no dart needed, never actually placed as a
    // mark. Falls back to a solid bonus if the condition isn't met, so
    // it's never a dead draw.
    const matchSwingKind = BOARD_MARK_MATCH_SWING_CARD_IDS[card.id];
    if (matchSwingKind) {
      const standing: [number, number] = matchSwingKind === "set_point" ? legWins : (setsToWin > 0 ? setWins : legWins);
      const outcome = computeMatchSwingOutcome(matchSwingKind, turn as 0 | 1, standing);
      matchLoggerRef.current.log("chaos_lab_match_swing", { card: card.name, kind: matchSwingKind, standing, conditionMet: outcome.conditionMet, delta: outcome.delta });
      if (outcome.conditionMet) {
        if (matchSwingKind === "set_point") {
          setLegWins(prev => [prev[0] + outcome.delta[0], prev[1] + outcome.delta[1]]);
        } else if (setsToWin > 0) {
          setSetWins(prev => [prev[0] + outcome.delta[0], prev[1] + outcome.delta[1]]);
        } else {
          setLegWins(prev => [prev[0] + outcome.delta[0], prev[1] + outcome.delta[1]]);
        }
        setLastActivation({ cardName: `🌪️ ${card.name}! Leg swing!`, player: turn as 0 | 1, key: `boardmark-swing-${Date.now()}` });
        logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "🌪️", color: "#c084fc", text: `${card.name}: leg swing triggered!` });
      } else {
        const fallbackMagnitude = getBoardMarkMagnitude("bull", "CRICKET", "hot");
        const rewardPlayer = turn as 0 | 1;
        pendingBoardMarkAdjustmentRef.current[rewardPlayer] += fallbackMagnitude;
        setScores(prev => {
          const n = [...prev] as [number, number];
          n[rewardPlayer] = n[rewardPlayer] + fallbackMagnitude;
          return n;
        });
        setLastActivation({ cardName: `${card.name} — condition not met, +${fallbackMagnitude} instead`, player: rewardPlayer, key: `boardmark-swing-fallback-${Date.now()}` });
        logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🌪️", color: "#ff8a3d", text: `${card.name}: condition not met, +${fallbackMagnitude} bonus instead` });
      }
      setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
      setChaosOptions(null);
      chaosResolvedKeyRef.current = `${turn}:${legHistory.length}:${turnCounter}`;
      return;
    }

    // Chaos Lab: Board Mark cards don't run through the normal effect engine
    // at all — they place a mark, which only ever affects future Card Clash
    // triggers via the Board Marks resolver, never scoring.
    const boardMarkConfig = BOARD_MARK_CARD_ID_MAP[card.id];
    if (boardMarkConfig) {
      const opponentPlayerId = String(turn === 0 ? 1 : 0);
      const newMarks = createBoardMarkFromPrototypeCard(boardMarkConfig, {
        ownerPlayerId: String(turn),
        opponentPlayerId,
        createdAtVisitId: `${turn}:${legHistory.length}:${turnCounter}`,
      });
      setActiveBoardMarks(prev => {
        let current = prev;
        for (const mark of newMarks) {
          const result = placeBoardMark(current, mark);
          if (result.ok) {
            current = result.marks;
            matchLoggerRef.current.log("chaos_lab_mark_placed", { card: card.name, type: mark.type, target: mark.target, appliesTo: mark.appliesTo, owner: mark.ownerPlayerId });
          } else {
            matchLoggerRef.current.log("chaos_lab_mark_placement_blocked", { card: card.name, type: mark.type, target: mark.target, reason: result.reason });
          }
        }
        return current;
      });
      setLastActivation({ cardName: card.name, player: turn as 0 | 1, key: `${card.name}-${turn}-${Date.now()}` });
      setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
      setChaosOptions(null);
      chaosResolvedKeyRef.current = `${turn}:${legHistory.length}:${turnCounter}`;
      return;
    }

    // Same "called number" calculation as the equip-mode handler
    let calledNumber: number | undefined;
    for (let i = 0; i < numCount; i++) {
      if (marks[turn][i] < 3) {
        calledNumber = NUMS[i];
        break;
      }
    }

    const effects = ccActivateCard(card, turn, { marks, scores } as any, undefined, { legHistory, legsNeeded, calledNumber });

    // Card Clash: Number Prison — randomly lock one of opponent's closed numbers
    if (card.name === "Number Prison") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      const oppMarks = marks[opp];
      const closedNumbers: number[] = [];
      NUMS.forEach((num, idx) => {
        if (oppMarks[idx] >= 3) closedNumbers.push(num);
      });
      if (closedNumbers.length > 0) {
        const randomIdx = Math.floor(Math.random() * closedNumbers.length);
        const lockedNum = closedNumbers[randomIdx];
        setLockedNumbers(prev => {
          const newLocked = [new Set(prev[0]), new Set(prev[1])] as [Set<number>, Set<number>];
          newLocked[opp].add(lockedNum);
          return newLocked;
        });
      }
    }

    // CARD CLASH: Momentum Killer (409) - remove marks gained by opponent last visit
    if (card.name === "Momentum Killer") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      applyMarkGainRemoval(opp, "all");
      cardDebugLog("CricketScorer", "[CARD_CLASH:MOMENTUM_KILLER]", { targetPlayer: opp });
    }

    // CARD CLASH: Streak Breaker (418) - halve marks if opponent gained 3+ last visit
    if (card.name === "Streak Breaker") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      applyMarkGainRemoval(opp, "half");
      cardDebugLog("CricketScorer", "[CARD_CLASH:STREAK_BREAKER]", { targetPlayer: opp });
    }

    // CARD CLASH: Win Bonus Removed (609) - strip opponent's momentum bonuses
    if (card.name === "Win Bonus Removed") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      setActiveEffects(prev =>
        prev.filter(e =>
          e.affectsPlayer !== opp ||
          !["Lucky Streak", "Momentum Surge", "Hot Hand"].includes(e.cardName)
        )
      );
      cardDebugLog("CricketScorer", "[CARD_CLASH:WIN_BONUS_REMOVED]", { targetPlayer: opp });
    }

    effects.forEach(e => {
      if (e.instant) {
        if (e.instantCricketMarks) {
          setMarks(prev => {
            const newMarks = prev.map(row => [...row]) as typeof marks;
            for (const markMutation of e.instantCricketMarks!) {
              const currentMarks = newMarks[markMutation.playerIdx][markMutation.numberIdx];
              if (markMutation.markDelta === -999) {
                newMarks[markMutation.playerIdx][markMutation.numberIdx] = 0;
              } else {
                newMarks[markMutation.playerIdx][markMutation.numberIdx] = Math.min(3, currentMarks + markMutation.markDelta);
              }
            }
            return newMarks;
          });
        }
        setScores(prev => {
          const n = [...prev] as [number, number];
          if (e.instantScoreDelta) {
            n[e.affectsPlayer] = Math.max(0, n[e.affectsPlayer] + e.instantScoreDelta);
          }
          if (e.instantP0Delta) n[0] = Math.max(0, n[0] + e.instantP0Delta);
          if (e.instantP1Delta) n[1] = Math.max(0, n[1] + e.instantP1Delta);
          return n;
        });
      }
    });

    const nonInstant = effects.filter(e => !e.instant);
    if (nonInstant.length > 0) setActiveEffects(prev => [...prev, ...nonInstant]);
    setLastActivation({ cardName: card.name, player: turn as 0 | 1, key: `${card.name}-${turn}-${Date.now()}` });
    setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
    setChaosOptions(null);
    chaosResolvedKeyRef.current = `${turn}:${legHistory.length}:${turnCounter}`;
  }, [turn, marks, scores, legHistory, legsNeeded, turnCounter, numCount, applyMarkGainRemoval]);

  const handleChaosCardActivationRef = useRef(handleChaosCardActivation);
  handleChaosCardActivationRef.current = handleChaosCardActivation;

  // ── Card Clash: Handle card activation ──
  const handleCardActivation = useCallback((cardId: string) => {
    const currentCards = turn === 0 ? p1Cards : p2Cards;
    const card = currentCards.find((c: any) => c.id?.toString() === cardId);
    if (!card) { 
      cardDebugLog("CricketScorer", "Card not found", { cardId }); 
      return; 
    }
    cardDebugLog("CricketScorer", "Card activated", { card: card.name });
    matchLoggerRef.current.log("card_activated_equip", { player: turn, card: card.name });

    // THEME 4: Calculate called number (first unclosed number for this player)
    let calledNumber: number | undefined;
    for (let i = 0; i < numCount; i++) {
      if (marks[turn][i] < 3) {
        calledNumber = NUMS[i];
        break;
      }
    }

    // NOTE: Cricket now supports multi-leg matches (Best of Legs / Sets), same as X01,
    // so leg-conditioned Wildcard cards (Lucky Streak, Momentum Surge, etc.) use the
    // real legHistory/legsNeeded here instead of the single-leg-only stub this used to be.
    const effects = ccActivateCard(card, turn, { marks, scores } as any, undefined, { legHistory, legsNeeded, calledNumber });
    
    // Card Clash: Number Prison — randomly lock one of opponent's closed numbers
    if (card.name === "Number Prison") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      const oppMarks = marks[opp];
      const closedNumbers: number[] = [];
      NUMS.forEach((num, idx) => {
        if (oppMarks[idx] >= 3) closedNumbers.push(num);
      });
      
      if (closedNumbers.length > 0) {
        const randomIdx = Math.floor(Math.random() * closedNumbers.length);
        const lockedNum = closedNumbers[randomIdx];
        setLockedNumbers(prev => {
          const newLocked = [new Set(prev[0]), new Set(prev[1])] as [Set<number>, Set<number>];
          newLocked[opp].add(lockedNum);
          return newLocked;
        });
      }
    }

    // CARD CLASH: Momentum Killer (409) - remove marks gained by opponent last visit
    if (card.name === "Momentum Killer") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      applyMarkGainRemoval(opp, "all");
      cardDebugLog("CricketScorer", "[CARD_CLASH:MOMENTUM_KILLER]", { targetPlayer: opp });
    }

    // CARD CLASH: Streak Breaker (418) - halve marks if opponent gained 3+ last visit
    if (card.name === "Streak Breaker") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      applyMarkGainRemoval(opp, "half");
      cardDebugLog("CricketScorer", "[CARD_CLASH:STREAK_BREAKER]", { targetPlayer: opp });
    }

    // CARD CLASH: Win Bonus Removed (609) - strip opponent's momentum bonuses
    if (card.name === "Win Bonus Removed") {
      const opp: 0|1 = turn === 0 ? 1 : 0;
      setActiveEffects(prev =>
        prev.filter(e =>
          e.affectsPlayer !== opp ||
          !["Lucky Streak", "Momentum Surge", "Hot Hand"].includes(e.cardName)
        )
      );
      cardDebugLog("CricketScorer", "[CARD_CLASH:WIN_BONUS_REMOVED]", { targetPlayer: opp });
    }

    effects.forEach(e => {
      if (e.instant) {
        // THEME 4: Handle instant Cricket mark mutations
        if (e.instantCricketMarks) {
          setMarks(prev => {
            const newMarks = prev.map(row => [...row]) as typeof marks;
            for (const markMutation of e.instantCricketMarks!) {
              const currentMarks = newMarks[markMutation.playerIdx][markMutation.numberIdx];
              if (markMutation.markDelta === -999) {
                // Reset to 0 (Number Resurrection)
                newMarks[markMutation.playerIdx][markMutation.numberIdx] = 0;
              } else {
                // Add marks (Instant Mark)
                newMarks[markMutation.playerIdx][markMutation.numberIdx] = Math.min(3, currentMarks + markMutation.markDelta);
              }
            }
            return newMarks;
          });
        }
        
        // Handle score deltas
        setScores(prev => {
          const n = [...prev] as [number, number];
          // THEME 3: Mode-specific instant effects (Cricket)
          if (e.instantScoreDelta) {
            n[e.affectsPlayer] = Math.max(0, n[e.affectsPlayer] + e.instantScoreDelta);
          }
          // Legacy fields (deprecated, kept for compatibility)
          if (e.instantP0Delta) n[0] = Math.max(0, n[0] + e.instantP0Delta);
          if (e.instantP1Delta) n[1] = Math.max(0, n[1] + e.instantP1Delta);
          return n;
        });
      }
    });
    const nonInstant = effects.filter(e => !e.instant);
    if (nonInstant.length > 0) {
      setActiveEffects(prev => [...prev, ...nonInstant]);
    }
    setLastActivation({ cardName: card.name, player: turn as 0 | 1, key: `${card.name}-${turn}-${Date.now()}` });
    setCardActivationLog(prev => [...prev, { cardId: String(card.id ?? card.name), usedBy: turn as 0 | 1 }]);
    cardDebugLog("CricketScorer", "Effects queued", { effects: effects.map(e => `${e.cardName}→P${e.affectsPlayer}[${e.status}]`) });
    if (!cardsUsed.some((c: any) => c.id === card.id)) {
      setCardsUsed(prev => [...prev, card]);
    }
  }, [p1Cards, p2Cards, cardsUsed, turn, marks, scores, legHistory, legsNeeded]);

  // Card Clash Practice: bot (player 2) plays its own cards intelligently on its turn
  useEffect(() => {
    if (!isCardClash || !botConfig || turn !== 1) return;
    const unused = p2Cards.filter((c: any) => !cardsUsed.some((u: any) => u.id === c.id));
    if (unused.length === 0) return;
    const timer = safeTimeout(() => {
      const good = unused.filter((c: any) => c.category?.includes("GOOD"));
      const bad = unused.filter((c: any) => c.category?.includes("BAD"));
      const myClosed = marks[1].slice(0, numCount).filter(m => m >= 3).length;
      const oppClosed = marks[0].slice(0, numCount).filter(m => m >= 3).length;
      const behindOnScore = scores[0] > scores[1];
      const oppAheadOnClosures = oppClosed > myClosed;

      let choice: any = null;
      if (oppAheadOnClosures && bad.length > 0 && Math.random() < 0.6) {
        choice = bad[Math.floor(Math.random() * bad.length)];
      } else if (good.length > 0 && (behindOnScore || oppAheadOnClosures || Math.random() < 0.35)) {
        choice = good[Math.floor(Math.random() * good.length)];
      } else if (bad.length > 0 && Math.random() < 0.2) {
        choice = bad[Math.floor(Math.random() * bad.length)];
      }
      if (choice) handleCardActivation(choice.id?.toString());
    }, 400);
    return () => clearTimeout(timer);
  }, [turn, isCardClash, botConfig, p2Cards, cardsUsed, marks, scores, numCount, handleCardActivation]);

  const checkWin = (m: typeof marks, sc: [number,number]): 0|1|null => {
    for (const p of [0,1] as const) {
      const closed = m[p].slice(0, numCount).every(x => x >= 3);
      if (!closed) continue;
      const opp: 0|1 = p === 0 ? 1 : 0;
      if (!cutThroat && sc[p] >= sc[opp]) return p;
      if (cutThroat && sc[p] <= sc[opp]) return p;
    }
    return null;
  };
  const recoveryCallbackRef = useRef(onRecoveryState);
  recoveryCallbackRef.current = onRecoveryState;
  useEffect(() => {
    if (checkWin(marks, scores) !== null) return; // retain the last settled checkpoint while a leg transition is pending
    recoveryCallbackRef.current?.({ marks, scores, turn, legWins, setWins, legHistory, legStarter, visitDarts, lastHit, snapHistory });
    // checkWin is intentionally derived from the state/config listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, scores, turn, legWins, setWins, legHistory, legStarter, visitDarts, lastHit, snapHistory, cutThroat, numCount]);
  // BUGFIX: the win-check below runs 50ms after EVERY dart, not just the one
  // that closes the leg. Once a player's numbers are all closed, checkWin
  // keeps returning that same winner for every dart thrown afterward (e.g.
  // the remaining darts left in that same 3-dart visit) until resetForLeg
  // actually clears the marks — so without a guard, handleLegWin (and the
  // onWin it eventually calls) fires once per dart still in flight, not
  // once per leg. This ref makes the leg-over transition edge-triggered:
  // set the instant a win is first detected, cleared when the next leg's
  // board actually resets.
  const legWinPendingRef = useRef(false);
  const scoresNowRef = useRef(scores); scoresNowRef.current = scores;
  // Goes up when a new leg's board is ready. The bot's turn is keyed on it: you win a leg with your third dart, the bot starts
  // the next one, the turn was already the bot's, so nothing told it to throw again and the match hung.
  const [legSeq, setLegSeq] = useState(0);

  // ── Recorded caller (flag "caller_voice", each player's CALLER switch) ──
  // At the end of each visit: "Five marks!" (or "White horse!" for three different trebles), then
  // "Twenties closed!" when a number shuts. Game on at the start; Game shot from handleLegWin.
  const cricketCallerPack = useFeature("caller_voice");
  const [cricketCallerOn, setCricketCallerOn] = useState(() => Caller.isCallerOn());
  useEffect(() => {
    const sync = () => setCricketCallerOn(Caller.isCallerOn());
    window.addEventListener("tkdl:caller-change", sync);
    return () => window.removeEventListener("tkdl:caller-change", sync);
  }, []);
  const cricketPackOn = cricketCallerPack && cricketCallerOn;
  const cricketPackOnRef = useRef(cricketPackOn); cricketPackOnRef.current = cricketPackOn;
  const cricketStartCalled = useRef(!!initialRecovery);
  useEffect(() => {
    if (!cricketPackOn || cricketStartCalled.current) return;
    cricketStartCalled.current = true;
    const nm = soloMode ? null : Caller.nameClip(turn === 0 ? p1Name : p2Name);
    Caller.call(nm ? [nm, "to_throw_first"] : ["game_on"]);
  }, [cricketPackOn]); // eslint-disable-line react-hooks/exhaustive-deps
  // The visit in progress (who, darts, marks before it), so it can be called once the turn moves on.
  const cricketVisitRef = useRef<{ player: 0 | 1; darts: Dart[]; before: number[] } | null>(null);
  useEffect(() => { // an undo inside the visit takes its dart back out
    const v = cricketVisitRef.current;
    if (v && visitDarts.length > 0 && visitDarts.length < v.darts.length) v.darts = v.darts.slice(0, visitDarts.length);
  }, [visitDarts]);
  const cricketPrevTurn = useRef(turn);
  useEffect(() => {
    if (cricketPrevTurn.current === turn) return;
    cricketPrevTurn.current = turn;
    const v = cricketVisitRef.current; cricketVisitRef.current = null;
    if (!v || !cricketPackOnRef.current || legWinPendingRef.current) return;
    const after = marks[v.player];
    Caller.call(Caller.cricketVisitKeys(v.darts, NUMS, v.before, after));
  }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps

  const resetForLeg = useCallback((delay: number, newLegState: [number,number]) => {
    safeTimeout(() => {
      legWinPendingRef.current = false;
      setLegSeq(n => n + 1);
      setSnapHistory([]); // a finished leg can't be undone, the same as 501
      const ns: 0|1 = legStarter === 0 ? 1 : 0;
      setLegStarter(ns);
      setMarks(startMarks());
      // Fold in any Board Mark reward/penalty that hasn't settled yet (see
      // pendingBoardMarkAdjustmentRef's BUGFIX note) so it isn't silently
      // lost if this leg ended on the exact same dart that triggered it.
      const pendingCri = pendingBoardMarkAdjustmentRef.current;
      if (pendingCri[0] !== 0 || pendingCri[1] !== 0) {
        cardDebugLog("CricketScorer", "[CHAOS_LAB] Applying pending adjustment to new leg start", { pending: pendingCri });
        matchLoggerRef.current.log("chaos_lab_pending_applied_to_new_leg", { pending: pendingCri });
      }
      setScores([Math.max(0, pendingCri[0]), Math.max(0, pendingCri[1])]);
      pendingBoardMarkAdjustmentRef.current = [0, 0];
      if (isChaosLabMode) setActiveBoardMarks(prev => expireBoardMarksForLegEnd(prev));
      setTurn(soloMode ? 0 : ns);
      setVisitDarts([]);
      setLastHit("");
      setLockedNumbers([new Set(), new Set()]);
      setProtectedNumbers([new Set(), new Set()]);
      setTurnCounter(1);
      setPrevTurnMarks([ZERO(), ZERO()] as CricketMarks);
      setLastVisitMarkGains([ZERO(), ZERO()] as CricketMarks);
      setVisitMarkGains(ZERO());
      setCricketVisitScore(0);
      setCricketVisitMarks(0);
      setCricketClosedThisVisit(false);
      onLegStart?.(newLegState[0] + newLegState[1] + 1);
      setLegWins(newLegState);

      const legWinner = newLegState[0] > legWins[0] ? 0 : newLegState[1] > legWins[1] ? 1 : null;
      if (legWinner !== null) {
        matchLoggerRef.current.log("leg_won", { winner: legWinner });
        setLegHistory(prev => [...prev, legWinner]);

        // Card Clash: Perfect Game — shutout bonus (opponent scored 0 this leg).
        // BUGFIX: Perfect Game is a WILDCARD GOOD card (meant to work in both
        // X01 and Cricket) but this whole leg-transition bonus check only
        // existed in X01Scorer — it never fired in Cricket matches at all.
        // Also checks activeEffects so a Chaos-mode draw is detected too —
        // Chaos Mode has no persistent "equipped" state, only activeEffects.
        const opp: 0|1 = legWinner === 0 ? 1 : 0;
        if (isCardClash && scores[opp] === 0) {
          const winnerCardsForShutout = legWinner === 0 ? p1Cards : p2Cards;
          const hasPerfectGame = winnerCardsForShutout.some((c: any) => c.name?.trim() === "Perfect Game")
            || activeEffects.some(e => e.status === "active" && e.affectsPlayer === legWinner && e.cardName === "Perfect Game");
          if (hasPerfectGame) {
            setActiveEffects(prev => [...prev, {
              cardName: "Perfect Game",
              appliedBy: legWinner,
              affectsPlayer: legWinner,
              status: "active",
              visitBonus: 30,
              legDuration: true,
            }]);
          }
        }
      }
    }, delay);
  }, [legStarter, legWins, isCardClash, scores, p1Cards, p2Cards, onLegStart, soloMode]);

  const handleLegWin = useCallback((winnerIdx: 0|1) => {
    {
      const legsNow: [number, number] = [legWins[0], legWins[1]]; legsNow[winnerIdx]++;
      const setWon = setsToWin > 0 && legsNow[winnerIdx] >= legsNeeded, setsNow: [number, number] = [setWins[0], setWins[1]]; if (setWon) setsNow[winnerIdx]++;
      const long = setsToWin > 0 || (!!legs && legs > 1), over = setsToWin > 0 ? setsNow[winnerIdx] >= setsNeeded : !long || legsNow[winnerIdx] >= legsNeeded;
      const sc = scoresNowRef.current;
      playWin({ kind: over ? "match" : setWon ? "set" : "leg", name: winnerIdx === 0 ? p1Name : p2Name, seat: winnerIdx, ...(soloMode ? {} : { note: `${sc[winnerIdx]}–${sc[winnerIdx === 0 ? 1 : 0]} on points` }),
        ...(long && !soloMode ? { score: { names: [p1Name, p2Name] as [string, string], ...(setsToWin > 0 ? { sets: setsNow, ...(setWon ? {} : { legs: legsNow }) } : { legs: legsNow }) } } : {}) });
    }
    if (cricketPackOnRef.current) {
      const legsNow = legWins[winnerIdx] + 1;
      const single = setsToWin <= 0 && (!legs || legs <= 1);
      const match = single || (setsToWin > 0 ? (legsNow >= legsNeeded && setWins[winnerIdx] + 1 >= setsNeeded) : legsNow >= legsNeeded);
      Caller.call([match ? "game_shot_match" : setsToWin > 0 && legsNow >= legsNeeded ? "game_shot_set" : "game_shot_leg"]);
    }
    // Single-leg match (default / Bo1) — no format selected, behave exactly as before
    if (setsToWin <= 0 && (!legs || legs <= 1)) {
      if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "CRICKET", isChaosMode, isChaosLabMode });
      onWin(winnerIdx, cutThroat ? `Cut-Throat — lowest score wins` : undefined);
      return;
    }

    if (setsToWin > 0) {
      setLegWins(prev => {
        const n: [number,number] = [...prev] as [number,number];
        n[winnerIdx]++;
        if (n[winnerIdx] >= legsNeeded) {
          const ns: [number,number] = [setWins[0], setWins[1]];
          ns[winnerIdx]++;
          if (ns[winnerIdx] >= setsNeeded) {
            safeTimeout(() => {
              setSetWins(ns);
              if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "CRICKET", isChaosMode, isChaosLabMode });
              onWin(winnerIdx, `${ns[winnerIdx]}–${ns[winnerIdx===0?1:0]} sets`);
            }, 800);
          } else {
            safeTimeout(() => {
              setSetWins(ns);
              resetForLeg(0, [0, 0]);
            }, 1500);
          }
          return [0, 0];
        } else {
          resetForLeg(1200, n);
          return prev;
        }
      });
    } else {
      setLegWins(prev => {
        const n: [number,number] = [...prev] as [number,number];
        n[winnerIdx]++;
        if (n[winnerIdx] >= legsNeeded) {
          safeTimeout(() => {
            if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "CRICKET", isChaosMode, isChaosLabMode });
            onWin(winnerIdx, `${n[winnerIdx]}–${n[winnerIdx===0?1:0]} legs`);
          }, 200);
        } else {
          resetForLeg(1500, n);
        }
        return n;
      });
    }
  }, [legs, legsNeeded, setsNeeded, setsToWin, setWins, onWin, cutThroat, resetForLeg]);

  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3 || legWinPendingRef.current) return; // a tap after the winning dart isn't a dart
    // Recorded caller: keep this visit's darts as they're thrown (the visit's state clears on the 3rd dart).
    if (visitDarts.length === 0) cricketVisitRef.current = { player: turn, darts: [], before: marks[turn].slice() };
    cricketVisitRef.current?.darts.push(dart);

    matchLoggerRef.current.log("dart_thrown", { player: turn, segment: dart.segment, multiplier: dart.multiplier, value: dart.value, label: dart.label });

    if (isChaosLabMode && visitDarts.length === 0) {
      boardMarkVisitNotesRef.current[turn] = [];
      if (pendingBoardMarkAdjustmentRef.current[turn] !== 0) {
        cardDebugLog("CricketScorer", "[CHAOS_LAB] Clearing settled pending adjustment at fresh visit", { player: turn, cleared: pendingBoardMarkAdjustmentRef.current[turn] });
        matchLoggerRef.current.log("chaos_lab_pending_adjustment_settled", { player: turn, cleared: pendingBoardMarkAdjustmentRef.current[turn] });
        pendingBoardMarkAdjustmentRef.current[turn] = 0;
      }
    }

    // Snapshot full state before this dart — enables per-dart AND cross-visit undo
    setSnapHistory(prev => [...prev, {
      marks: [marks[0].slice() as [number,number,number,number,number,number,number], marks[1].slice() as [number,number,number,number,number,number,number]],
      scores: [...scores] as [number,number],
      turn,
      visitDarts: [...visitDarts],
    }]);
    cricketGameLogRef.current[turn].push({ seg: dart.segment, mult: dart.multiplier, newVisit: visitDarts.length === 0 });
    if (cricketRecorder) addDart(cricketRecorder.current, turn, visitDarts.length, dart);
    cricketEvidenceLogRef.current.push({ segment: dart.segment, multiplier: dart.multiplier, value: dart.value });
    { const a = cricketAimNowRef.current; if (a) cricketAimLogRef.current[turn].push([a.aim, dart.segment, dart.multiplier, a.set ? 1 : 0]); else cricketAimLogRef.current[turn].push([0, -1, 0, 0]); }
    
    // CARD CLASH: Preprocess dart for Mark Flood and Aim Shift effects
    const effectiveDart = isCardClash
      ? ccPreprocessCricketDart(dart, activeEffects, turn, marks[turn])
      : dart;

    // Chaos Lab: resolve Board Marks against this dart. Runs on the real,
    // already-preprocessed dart. Hot/Trap rewards apply via a separate
    // setScores call, so they never interfere with this dart's own
    // scoring/marks math. Also stashed into pendingBoardMarkAdjustmentRef in
    // case this exact dart also wins the leg — see BUGFIX note on the ref.
    if (isCardClash && isChaosLabMode && activeBoardMarks.length > 0) {
      const dartResult = toBoardMarkDartResult(effectiveDart, String(turn));
      const resolved = resolveBoardMarksForDart(activeBoardMarks, { dartResult });
      if (resolved.events.length > 0) {
        setActiveBoardMarks(resolved.marks);
        const hot = resolved.events.find(e => e.type === "board_mark_hot_triggered");
        const cold = resolved.events.find(e => e.type === "card_clash_trigger_blocked_by_cold_mark");
        const trap = resolved.events.find(e => e.type === "card_clash_trigger_cancelled_by_trap_mark");
        if (hot) {
          const triggeredMark = activeBoardMarks.find(m => m.id === hot.markId);
          const payload = (triggeredMark?.metadata?.payload as string) ?? "score_shift";
          const rewardPlayer = turn as 0 | 1;
          const otherPlayer: 0 | 1 = rewardPlayer === 0 ? 1 : 0;

          if (payload === "swap_scores") {
            setScores(prev => {
              const n: [number, number] = [prev[1], prev[0]];
              cardDebugLog("CricketScorer", "[CHAOS_LAB] Score Swap triggered", { triggeredBy: rewardPlayer, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_score_swap", { triggeredBy: rewardPlayer, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: "🔄 SCORES SWAPPED!", player: rewardPlayer, key: `boardmark-swap-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🔄", color: "#c084fc", text: "Score Swap!" });
          } else if (payload === "double_next_visit") {
            setActiveEffects(prev => [...prev, { cardName: "Surge (Board Mark)", appliedBy: rewardPlayer, affectsPlayer: rewardPlayer, status: "pending", extraScoreMultiplier: 2 }]);
            cardDebugLog("CricketScorer", "[CHAOS_LAB] Surge triggered", { player: rewardPlayer });
            matchLoggerRef.current.log("chaos_lab_surge", { player: rewardPlayer });
            setLastActivation({ cardName: "⚡ SURGE! Your next visit scores ×2", player: rewardPlayer, key: `boardmark-surge-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "⚡", color: "#ff8a3d", text: "Surge: next visit ×2" });
          } else if (payload === "leech_score") {
            const leechPct = triggeredMark?.createdByCardId === "prototype_parasite" ? 0.35 : 0.5;
            const leechAmount = Math.floor(effectiveDart.value * leechPct);
            setScores(prev => {
              const n = [...prev] as [number, number];
              n[otherPlayer] = Math.max(0, n[otherPlayer] - leechAmount);
              cardDebugLog("CricketScorer", "[CHAOS_LAB] Leech triggered", { player: rewardPlayer, dartValue: effectiveDart.value, leechAmount, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_leech", { player: rewardPlayer, dartValue: effectiveDart.value, leechAmount, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: `🩸 SIPHONED! -${leechAmount} from them`, player: rewardPlayer, key: `boardmark-leech-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🩸", color: "#ff8a3d", text: `Siphon: -${leechAmount} to opponent` });
          } else {
            const magnitude = computeBoardMarkTriggerMagnitude(triggeredMark!, "CRICKET", "hot");
            const isSteal = !!triggeredMark?.metadata?.steal;
            pendingBoardMarkAdjustmentRef.current[rewardPlayer] += magnitude; // adds to their next-leg starting points if this ends the leg
            if (isSteal) pendingBoardMarkAdjustmentRef.current[otherPlayer] -= magnitude;
            setScores(prev => {
              const n = [...prev] as [number, number];
              n[rewardPlayer] = n[rewardPlayer] + magnitude;
              if (isSteal) n[otherPlayer] = Math.max(0, n[otherPlayer] - magnitude);
              cardDebugLog("CricketScorer", "[CHAOS_LAB] Hot triggered", { target: triggeredMark?.target, player: rewardPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_hot_triggered", { target: triggeredMark?.target, player: rewardPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: isSteal ? `🔥💰 Stolen! +${magnitude}` : `🔥 Hot! +${magnitude}`, player: rewardPlayer, key: `boardmark-hot-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, rewardPlayer, { icon: "🔥", color: "#ff8a3d", text: isSteal ? `Hot (steal): +${magnitude} bonus, opponent -${magnitude}` : `Hot bonus: +${magnitude}` });
          }
        } else if (trap) {
          const triggeredMark = activeBoardMarks.find(m => m.id === trap.markId);
          const payload = (triggeredMark?.metadata?.payload as string) ?? "score_shift";
          const penalizedPlayer = turn as 0 | 1;
          const trapOwner: 0 | 1 | undefined = triggeredMark ? (Number(triggeredMark.ownerPlayerId) as 0 | 1) : undefined;

          if (payload === "weaken_next_visit") {
            setActiveEffects(prev => [...prev, { cardName: "Weakened (Board Mark)", appliedBy: trapOwner ?? (penalizedPlayer === 0 ? 1 : 0), affectsPlayer: penalizedPlayer, status: "pending", extraScoreMultiplier: 0.5 }]);
            cardDebugLog("CricketScorer", "[CHAOS_LAB] Weakened triggered", { player: penalizedPlayer });
            matchLoggerRef.current.log("chaos_lab_weakened", { player: penalizedPlayer });
            setLastActivation({ cardName: "🥶 WEAKENED! Their next visit scores ×0.5", player: penalizedPlayer, key: `boardmark-weaken-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, penalizedPlayer, { icon: "🥶", color: "#ff4d4d", text: "Weakened: next visit ×0.5" });
          } else {
            const magnitude = computeBoardMarkTriggerMagnitude(triggeredMark!, "CRICKET", "trap");
            const isSteal = !!triggeredMark?.metadata?.steal;
            pendingBoardMarkAdjustmentRef.current[penalizedPlayer] -= magnitude;
            if (isSteal && trapOwner !== undefined) pendingBoardMarkAdjustmentRef.current[trapOwner] += magnitude;
            setScores(prev => {
              const n = [...prev] as [number, number];
              n[penalizedPlayer] = Math.max(0, n[penalizedPlayer] - magnitude);
              if (isSteal && trapOwner !== undefined) n[trapOwner] = n[trapOwner] + magnitude;
              cardDebugLog("CricketScorer", "[CHAOS_LAB] Trap sprung", { target: triggeredMark?.target, player: penalizedPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              matchLoggerRef.current.log("chaos_lab_trap_sprung", { target: triggeredMark?.target, player: penalizedPlayer, magnitude, isSteal, scoresBefore: prev, scoresAfter: n });
              return n;
            });
            setLastActivation({ cardName: isSteal ? `⚠️💰 Robbed! -${magnitude}` : `⚠️ Trap! -${magnitude}`, player: penalizedPlayer, key: `boardmark-trap-${Date.now()}` });
            logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, penalizedPlayer, { icon: "⚠️", color: "#ff4d4d", text: isSteal ? `Trap (steal): -${magnitude} penalty, opponent +${magnitude}` : `Trap penalty: -${magnitude}` });
          }
        } else if (cold) {
          matchLoggerRef.current.log("chaos_lab_cold_blocked", { target: cold.target, player: turn });
          setLastActivation({ cardName: "❄️ Blocked by Cold", player: turn as 0 | 1, key: `boardmark-cold-${Date.now()}` });
          logChaosLabActivity(boardMarkVisitNotesRef, chaosLabActivityLogRef, setChaosLabActivityTick, turn as 0 | 1, { icon: "❄️", color: "#5ec8ff", text: "Blocked by Cold — no trigger" });
        }
        cardDebugLog("CricketScorer", "[CHAOS_LAB] Board Mark events", resolved.events);
        matchLoggerRef.current.log("chaos_lab_resolver_events", { events: resolved.events, activeMarksAfter: resolved.marks.map(m => ({ id: m.id, type: m.type, target: m.target })) });
      }
    }
    
    // Cricket No Bull: bull hits are treated as misses
    if (!includesBull && effectiveDart.segment === 25) {
      const nv = [...visitDarts, dart];
      setVisitDarts(nv);
      setLastHit("Miss (no bull)");
      if (nv.length === 3) { setVisitDarts([]); setTurn(t => soloMode ? 0 : (t===0?1:0)); setLastHit(""); }
      return;
    }
    const numIdx = NUMS.indexOf(effectiveDart.segment);
    const nv = [...visitDarts, dart];

    if (numIdx >= 0) {
      // Card Clash: apply mark modifiers (Double Strike, Bad Aim, Hesitation, Sluggish, etc.)
      const rawHits = effectiveDart.multiplier;
      let effectiveHits = isCardClash ? (() => {
        const inFinalLeg = legsNeeded - legWins[turn] === 1;
        const effectsForMarks = inFinalLeg ? activeEffects : activeEffects.filter(e => !e.finalLegOnly);
        return ccApplyCricketMarkEffects(rawHits, effectiveDart.segment, visitDarts.length, effectsForMarks, turn);
      })() : rawHits;
      
      // Card Clash: Apply conditional Cricket card multipliers (Comeback Marks, Dominance)
      if (isCardClash) {
        const opp: 0|1 = turn === 0 ? 1 : 0;
        
        // Comeback Marks (313): If behind in points, marks * 1.5x
        const hasCombackMarks = activeEffects.some(e => e.cardName === "Comeback Marks" && e.status === "active" && e.affectsPlayer === turn);
        if (hasCombackMarks && scores[turn] < scores[opp]) {
          effectiveHits = Math.floor(effectiveHits * 1.5);
        }
        
        // Dominance (320): If lead in closed numbers, marks * 1.3x
        const hasDominance = activeEffects.some(e => e.cardName === "Dominance" && e.status === "active" && e.affectsPlayer === turn);
        if (hasDominance) {
          const closedByPlayer = marks[turn].filter(m => m >= 3).length;
          const closedByOpp = marks[opp].filter(m => m >= 3).length;
          if (closedByPlayer > closedByOpp) {
            effectiveHits = Math.floor(effectiveHits * 1.3);
          }
        }
      }
      
      // CARD CLASH FIX 303: Sniper Lock - next 3 darts must hit the locked segment
      if (isCardClash) {
        const sniperEffect = activeEffects.find(e => 
          e.cardName === "Sniper Lock" && e.status === "active" && e.affectsPlayer === turn
        );
        if (sniperEffect && sniperEffect.sniperLockSegment !== undefined) {
          if (dart.segment !== sniperEffect.sniperLockSegment) {
            effectiveHits = 0;  // Miss the sniper lock - no marks
          }
          // Decrement dart counter for sniper lock
          if (sniperEffect.dartsRemainingForSniper !== undefined) {
            setActiveEffects(prev => prev.map(e => 
              e === sniperEffect ? { ...e, dartsRemainingForSniper: (e.dartsRemainingForSniper ?? 0) - 1 } : e
            ));
            if (sniperEffect.dartsRemainingForSniper <= 1) {
            }
          }
        }
      }
      
      const canClose = !isCardClash || !ccBlockClosing(activeEffects, turn);
      
      // FIX 306: Check if number is protected by opponent's Closing Protection
      const isProtected = isCardClash && protectedNumbers[turn === 0 ? 1 : 0].has(NUMS[numIdx]);
      const effectiveCanClose = canClose && !isProtected;
      
      // Card Clash: Check if number is locked (Number Prison)
      const isLocked = isCardClash && lockedNumbers[turn].has(NUMS[numIdx]);
      const effectiveHitsAfterLock = isLocked ? 0 : effectiveHits;

      // BUGFIX AUDIT (610 Shutdown): maxMarksPerTurn field was defined but never enforced —
      // cap total marks this player can gain across all numbers this turn.
      const marksCapEffect = isCardClash
        ? activeEffects.find(e => e.status === "active" && e.affectsPlayer === turn && e.maxMarksPerTurn !== undefined)
        : undefined;
      const marksGainedThisTurnSoFar = visitMarkGains.reduce((sum, v) => sum + v, 0);
      const marksAllowance = marksCapEffect
        ? Math.max(0, (marksCapEffect.maxMarksPerTurn as number) - marksGainedThisTurnSoFar)
        : Infinity;
      const effectiveHitsAfterCap = Math.min(effectiveHitsAfterLock, marksAllowance);
      if (marksCapEffect && effectiveHitsAfterCap < effectiveHitsAfterLock) {
      }

      { // Marks first, then points once. (Adding points inside the marks update ran it twice and doubled every scoring mark.)
        const prev = marks;
        const nm: typeof marks = [[ ...prev[0] ] as any, [ ...prev[1] ] as any];
        const toClose = Math.max(0, (effectiveCanClose ? 3 : 2) - nm[turn][numIdx]);
        const absorbed = Math.min(effectiveHitsAfterCap, Math.max(0, toClose));
        const extra = effectiveHitsAfterCap - absorbed;
        const wasClosedBefore = prev[turn][numIdx] >= 3;
        nm[turn][numIdx] = Math.min(effectiveCanClose ? 3 : 2, nm[turn][numIdx] + absorbed);
        const closedByThisDart = !wasClosedBefore && nm[turn][numIdx] >= 3;
        
        // CARD CLASH: Track mark gains this visit (for Momentum Killer, Streak Breaker, Mark Multiplier)
        if (isCardClash && absorbed > 0) {
          setVisitMarkGains(prev => {
            const next = prev.slice();
            next[numIdx] += absorbed;
            return next;
          });
          
          // Track if a number was closed this visit (for Pressure penalty)
          if (closedByThisDart) {
            setCricketClosedThisVisit(true);
          }
        }
        
        // FIX 306: Closing Protection - mark number as protected if opened with effect active
        if (isCardClash && absorbed > 0 && prev[turn][numIdx] === 0 && nm[turn][numIdx] > 0) {
          // This player just opened this number
          const hasClosingProtection = activeEffects.some(e => 
            e.cardName === "Closing Protection" && e.status === "active" && e.affectsPlayer === turn
          );
          if (hasClosingProtection) {
            setProtectedNumbers(prev => {
              const newProtected = [new Set(prev[0]), new Set(prev[1])] as [Set<number>, Set<number>];
              newProtected[turn].add(NUMS[numIdx]);
              return newProtected;
            });
          }
        }
        
        // Card Clash: Re-Opening Block — lock number if closing opponent's number with this card
        if (isCardClash && absorbed > 0 && nm[turn][numIdx] >= 3 && prev[turn][numIdx] < 3) {
          // This player just closed this number
          // Check if OPPONENT has Re-Opening Block active (they applied it to affect us)
          const hasReOpeningBlock = activeEffects.some(e => 
            e.cardName === "Re-Opening Block" && e.status === "active" && e.appliedBy !== turn && e.affectsPlayer === turn
          );
          if (hasReOpeningBlock) {
            setLockedNumbers(prev => {
              const newLocked = [new Set(prev[0]), new Set(prev[1])] as [Set<number>, Set<number>];
              newLocked[turn].add(NUMS[numIdx]);
              return newLocked;
            });
          }
        }
        // Card Clash: Early Closer (309) - bonus if close number in turns 1-4 (before turn 5)
        if (isCardClash && turnCounter < 5) {
          const hasEarlyCloser = activeEffects.some(e => 
            e.cardName === "Early Closer" && e.status === "active" && e.affectsPlayer === turn && e.freeMarkIfEarlyClose
          );
          if (hasEarlyCloser && absorbed > 0 && nm[turn][numIdx] >= 3 && prev[turn][numIdx] < 3) {
            // Number just closed in early turns - award +30 bonus
            setScores(ps => {
              const ns: [number,number] = [...ps];
              ns[turn] += 30;  // +30 bonus for early close
              return ns;
            });
          }
        }
        
        // Card Clash: Quick Close (316) - free mark if closing with ≤2 darts (by dart 2)
        if (isCardClash && visitDarts.length <= 2 && absorbed > 0) {
          const hasQuickClose = activeEffects.some(e => 
            e.cardName === "Quick Close" && e.status === "active" && e.affectsPlayer === turn && e.freeMarkIfQuickClose
          );
          if (hasQuickClose && nm[turn][numIdx] >= 3 && prev[turn][numIdx] < 3) {
            // Just closed with 2 or fewer darts - add free mark to another number
            const nextOpenIdx = nm[turn].findIndex(m => m < 3);
            if (nextOpenIdx >= 0) {
              nm[turn][nextOpenIdx] = Math.min(3, nm[turn][nextOpenIdx] + 1);
            }
          }
        }
        
        if (isLocked && effectiveHits > 0) {
        }
        // Score extra hits (scoring marks beyond closing)
        if (extra > 0) {
          const opp: 0|1 = turn === 0 ? 1 : 0;
          if (nm[opp][numIdx] < 3) {
            const effectiveExtra = isCardClash
              ? ccApplyCricketScoreEffects(extra, activeEffects, turn)
              : extra;
            setScores(ps => {
              const ns: [number,number] = [...ps] as [number,number];
              const val = NUMS[numIdx];
              if (cutThroat) ns[opp] += effectiveExtra * val;
              else ns[turn] += effectiveExtra * val;
              // Card Clash: per-mark penalty/bonus (Mark Erasure, Momentum Arsenal)
              if (isCardClash) {
                ns[turn] = Math.max(0, ns[turn]
                  - ccPenaltyPerMark(activeEffects, turn) * absorbed
                  + ccBonusPerMark(activeEffects, turn) * absorbed);
              }
              return ns;
            });
          }
        } else if (absorbed > 0 && isCardClash) {
          setScores(ps => {
            const ns: [number,number] = [...ps] as [number,number];
            ns[turn] = Math.max(0, ns[turn]
              - ccPenaltyPerMark(activeEffects, turn) * absorbed
              + ccBonusPerMark(activeEffects, turn) * absorbed);
            return ns;
          });
        }
        setMarks(nm);
      }
      const lbl = effectiveDart.multiplier === 1 ? `${effectiveDart.segment}` : effectiveDart.multiplier === 2 ? `D${effectiveDart.segment}` : `T${effectiveDart.segment}`;
      setLastHit(lbl);
      
      // FIX 311/312: Bull Multiplier / Bullseye Rush - mark chosen segments when Bull is hit
      if (isCardClash && dart.segment === 25 && includesBull) {
        const bullEffect = activeEffects.find(e => 
          (e.cardName === "Bull Multiplier" || e.cardName === "Bullseye Rush") && 
          e.status === "active" && e.affectsPlayer === turn &&
          e.bullMarksSegments && e.bullMarksSegments.length > 0
        );
        if (bullEffect) {
          setMarks(prev => {
            const nm: typeof marks = [[ ...prev[0] ] as any, [ ...prev[1] ] as any];
            for (const segment of bullEffect.bullMarksSegments ?? []) {
              const segIdx = NUMS.indexOf(segment);
              if (segIdx >= 0) nm[turn][segIdx] = Math.min(3, nm[turn][segIdx] + 1);
            }
            return nm;
          });
        }
      }
    } else {
      setLastHit("Miss");
    }

    setVisitDarts(nv);
    if (nv.length === 3) {
      setVisitDarts([]);
      
      // CARD CLASH: Evaluate all turn-end card effects
      if (isCardClash) {
        setActiveEffects(prev => {
          let updated = [...prev];
          const playerEffects = updated.filter(e => e.affectsPlayer === turn && e.status === "active");
          
          // 310: Perfect Round - bonus if all marks this turn
          const perfectRound = playerEffects.find(e => e.cardName === "Perfect Round");
          if (perfectRound && perfectRound.bonusIfAllMarksThisTurn) {
            // Count marks this turn on all numbers in visitDarts
            const marksThisTurn = visitDarts.reduce((sum, dart) => {
              const idx = NUMS.indexOf(dart.segment);
              return idx >= 0 ? sum + 1 : sum;
            }, 0);
            
            if (marksThisTurn >= 3 && visitDarts.length === 3) {
              setScores(prev => {
                const newScores: [number, number] = [...prev];
                newScores[turn] += perfectRound.bonusIfAllMarksThisTurn ?? 0;
                return newScores;
              });
            }
          }
          
          // 318: High Scorer - bonus if score >= 100
          const highScorer = playerEffects.find(e => e.cardName === "High Scorer");
          if (highScorer && highScorer.highScorerBonus) {
            if (scores[turn] >= (highScorer.highScorerThreshold || 100)) {
              setScores(prev => {
                const newScores: [number, number] = [...prev];
                newScores[turn] += highScorer.highScorerBonus ?? 0;
                cardDebugLog("CricketScorer", "[CARD_CLASH:HIGH_SCORER]", { player: turn, currentScore: scores[turn], bonus: highScorer.highScorerBonus });
                return newScores;
              });
            }
          }
          
          // 313: Comeback Marks - apply 1.5x multiplier bonus if behind in score
          const comebackMarks = playerEffects.find(e => e.cardName === "Comeback Marks");
          if (comebackMarks && comebackMarks.marksMultiplier === 1.5) {
            const opp: 0|1 = turn === 0 ? 1 : 0;
            if (scores[turn] < scores[opp]) {
              // Player is behind - apply 1.5x bonus to marks scored this turn
              // Each mark = +10 points, so 1.5x means +15 per mark (bonus of +5 per mark)
              let marksThisTurn = 0;
              const lastMarks = snapHistory.length > 0 ? snapHistory[snapHistory.length - 1].marks : [ZERO(), ZERO()] as CricketMarks;
              for (let i = 0; i < numCount; i++) {
                marksThisTurn += (marks[turn][i] - lastMarks[turn][i]);
              }
              if (marksThisTurn > 0) {
                const bonusPoints = Math.floor(marksThisTurn * 10 * 0.5); // 1.5x = base + 0.5x bonus
                setScores(prev => {
                  const newScores: [number, number] = [...prev];
                  newScores[turn] += bonusPoints;
                  return newScores;
                });
              }
            }
          }
          
          // 315: Mark Multiplier - bonus if 3+ marks gained this visit
          const markMult = playerEffects.find(e => e.cardName === "Mark Multiplier");
          if (markMult && markMult.markThresholdBonus) {
            const totalMarksThisVisit = visitMarkGains.reduce((sum, val) => sum + val, 0);
            if (totalMarksThisVisit >= (markMult.markThresholdBonusAt || 3)) {
              setScores(prev => {
                const newScores: [number, number] = [...prev];
                newScores[turn] += markMult.markThresholdBonus ?? 0;
                cardDebugLog("CricketScorer", "[CARD_CLASH:MARK_MULTIPLIER]", { player: turn, marksGained: totalMarksThisVisit, bonus: markMult.markThresholdBonus });
                return newScores;
              });
            }
          }
          
          // 320: Dominance - apply 1.3x mark multiplier (ceil) if closing more numbers
          const dominance = playerEffects.find(e => e.cardName === "Dominance");
          if (dominance && dominance.marksMultiplier === 1.3) {
            const opp: 0|1 = turn === 0 ? 1 : 0;
            const closedByPlayer = marks[turn].filter(m => m >= 3).length;
            const closedByOpp = marks[opp].filter(m => m >= 3).length;
            if (closedByPlayer > closedByOpp) {
              // Apply 1.3x bonus to marks scored this turn using ceil
              let marksThisTurn = 0;
              const lastMarks = snapHistory.length > 0 ? snapHistory[snapHistory.length - 1].marks : [ZERO(), ZERO()] as CricketMarks;
              for (let i = 0; i < numCount; i++) {
                marksThisTurn += (marks[turn][i] - lastMarks[turn][i]);
              }
              if (marksThisTurn > 0) {
                const bonusPoints = Math.ceil(marksThisTurn * 10 * 1.3) - (marksThisTurn * 10);  // ceil(marks × 1.3) - base
                setScores(prev => {
                  const newScores: [number, number] = [...prev];
                  newScores[turn] += bonusPoints;
                  return newScores;
                });
              }
            }
          }
          
          // 408: Pressure - penalty if number not closed
          const pressure = playerEffects.find(e => e.cardName === "Pressure");
          if (pressure && pressure.penaltyIfNotClosed) {
            // Check if any marked number wasn't closed this turn
            let hasUnclosedNumber = false;
            for (let i = 0; i < numCount; i++) {
              if (marks[turn][i] > 0 && marks[turn][i] < 3) {
                hasUnclosedNumber = true;
                break;
              }
            }
            if (hasUnclosedNumber) {
              setScores(prev => {
                const newScores: [number, number] = [...prev];
                newScores[turn] = Math.max(0, newScores[turn] - (pressure.penaltyIfNotClosed ?? 0));
                return newScores;
              });
            }
          }
          
          // 417: Mark Drain - remove 1 mark if opponent ahead
          const markDrain = playerEffects.find(e => e.cardName === "Mark Drain" && e.markDrainIfAhead);
          if (markDrain) {
            const opp: 0|1 = turn === 0 ? 1 : 0;
            if (scores[opp] > scores[turn]) {
              // Remove 1 mark from highest marked unopened number
              let maxIdx = -1, maxMarks = 0;
              for (let i = 0; i < numCount; i++) {
                if (marks[turn][i] > 0 && marks[turn][i] < 3 && marks[turn][i] > maxMarks) {
                  maxIdx = i;
                  maxMarks = marks[turn][i];
                }
              }
              if (maxIdx >= 0) {
                setMarks(prev => {
                  const nm: typeof marks = [[ ...prev[0] ] as any, [ ...prev[1] ] as any];
                  nm[turn][maxIdx] = Math.max(0, nm[turn][maxIdx] - 1);
                  return nm;
                });
              }
            }
          }
          
          // 418: Streak Breaker - halve marks on 2+ streak
          const streakBreaker = playerEffects.find(e => e.cardName === "Streak Breaker" && e.streakBreakerHalves);
          if (streakBreaker) {
            setMarks(prev => {
              const nm: typeof marks = [[ ...prev[0] ] as any, [ ...prev[1] ] as any];
              let broke = false;
              for (let i = 0; i < numCount; i++) {
                if (nm[turn][i] >= 2) {
                  nm[turn][i] = 1;
                  broke = true;
                }
              }
              return nm;
            });
          }
          
          return updated;
        });
      } else {
        // Non-Card-Clash: just expire effects normally
        if (isCardClash) setActiveEffects(prev => ccExpireOnTurnEnd(prev, turn));
      }
      
      // CARD CLASH: Store this visit's mark gains for opponent's Momentum Killer check next turn
      if (isCardClash) {
        setLastVisitMarkGains(prev => {
          const next = [prev[0].slice(), prev[1].slice()] as [number[], number[]];
          next[turn] = visitMarkGains.slice();
          cardDebugLog("CricketScorer", "[CARD_CLASH:VISIT_END]", { player: turn, marksGained: visitMarkGains.slice() });
          return next;
        });
        
        // Reset visit tracking state for next player
        setVisitMarkGains(ZERO());
        setCricketVisitScore(0);
        setCricketVisitMarks(0);
        setCricketClosedThisVisit(false);
      }
      
      // Increment turn counter for Early Closer tracking
      setTurnCounter(tc => tc + 1);
      setTurn(t => soloMode ? 0 : (t===0?1:0));
      setLastHit("");
    }

    // Check win after state settles
    safeTimeout(() => {
      if (legWinPendingRef.current) return; // leg's already been decided — ignore trailing darts from this visit
      setMarks(m => {
        setScores(sc => {
          const w = checkWin(m, sc);
          if (w !== null && !legWinPendingRef.current) {
            legWinPendingRef.current = true;
            safeTimeout(() => {
              onPracticeStats?.({ sessionData: { mode: "cricket", ...cricketGameStatsPayload(), ...cricketAimPayload() }, ...cricketEvidencePayload() });
              handleLegWin(w);
            }, 300);
          }
          return sc;
        });
        return m;
      });
    }, 50);
  }, [visitDarts, turn, marks, scores, cutThroat, includesBull, numCount, onWin, isCardClash, activeEffects, handleLegWin, isChaosLabMode, activeBoardMarks, soloMode]);

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => {
    if (snapHistory.length === 0 || legWinPendingRef.current) return;
    const snap = snapHistory[snapHistory.length - 1];
    cricketGameLogRef.current[snap.turn].pop();
    cricketRecorder?.current.pop();
    cricketEvidenceLogRef.current.pop();
    cricketAimLogRef.current[snap.turn].pop();
    const prevTurn = turn;
    setMarks(snap.marks);
    setScores(snap.scores);
    setTurn(snap.turn);
    setVisitDarts(snap.visitDarts);
    setLastHit("");
    setSnapHistory(prev => prev.slice(0, -1));
    
    // CRITICAL FIX: When undoing to a different turn, clear activeEffects for the previous player
    if (isCardClash && snap.turn !== prevTurn) {
      setActiveEffects(prev => 
        prev.filter(e => e.affectsPlayer !== prevTurn || e.status === "expired")
      );
    }
  };

  const handleDartRefCri = useRef(handleDart);
  useEffect(() => { handleDartRefCri.current = handleDart; });
  const isBotTurnCri = !!botConfig && turn === 1;
  // Aim recording: the aim for the next human dart; a pick lasts for the visit.
  const [cricketAimPick, setCricketAimPick] = useState<number | null>(null);
  useEffect(() => { if (visitDarts.length === 0) setCricketAimPick(null); }, [turn, visitDarts.length === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const cricketNumsInPlay = NUMS.slice(0, numCount);
  const cricketAimActive = aimRecording && !isBotTurnCri && !isCardClash && !isChaosMode && !isChaosLabMode && visitDarts.length < 3;
  const cricketAimAuto = cricketAutoAim(marks[turn].slice(0, numCount), marks[turn === 0 ? 1 : 0].slice(0, numCount), cricketNumsInPlay, soloMode);
  const cricketAimCurrent = cricketAimPick !== null && !(marks[turn][NUMS.indexOf(cricketAimPick)] >= 3 && (soloMode || marks[turn === 0 ? 1 : 0][NUMS.indexOf(cricketAimPick)] >= 3)) ? cricketAimPick : null;
  cricketAimNowRef.current = cricketAimActive ? { aim: cricketAimCurrent ?? cricketAimAuto, set: cricketAimCurrent !== null && cricketAimCurrent !== cricketAimAuto } : null;
  const cricketAimBar = cricketAimActive ? <CricketAimBar nums={cricketNumsInPlay} auto={cricketAimAuto} pick={cricketAimCurrent}
    dead={n => { const k = NUMS.indexOf(n); return marks[turn][k] >= 3 && (soloMode || marks[turn === 0 ? 1 : 0][k] >= 3); }} onPick={setCricketAimPick} /> : undefined;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botCricketVisit([...marks[1]], botConfig, NUMS, [...marks[0]]);
    const hold = sceneLeft(); // not while the leg won scene is still up
    const t1 = safeTimeout(() => handleDartRefCri.current(d1), hold + 700);
    const t2 = safeTimeout(() => handleDartRefCri.current(d2), hold + 1400);
    const t3 = safeTimeout(() => handleDartRefCri.current(d3), hold + 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig, legWins, setWins, legSeq]); // eslint-disable-line react-hooks/exhaustive-deps -- A6.5: legWins/setWins key the leg so a bot that wins a leg and starts the next still throws

  // Activate deferred-next-turn effects when it becomes the player's turn
  // Also apply penalty blocking if player has blockOpponentPenalties active
  useEffect(() => {
    if (isCardClash) {
      setActiveEffects(prev => {
        let updated = ccActivateDeferredNextTurnEffects(prev, turn);
        updated = ccApplyPenaltyBlockingIfNeeded(updated, turn);
        return updated;
      });
    }
  }, [turn, isCardClash]);

  // Activate deferred-next-leg effects when a new leg starts
  const prevLegWinsRef = useRef(legWins);
  useEffect(() => {
    if (isCardClash && legWins !== prevLegWinsRef.current) {
      // A leg has ended and a new one started
      setActiveEffects(prev => {
        let updated = prev;
        updated = ccActivateDeferredNextLegEffects(updated, 0);
        updated = ccActivateDeferredNextLegEffects(updated, 1);
        return updated;
      });
      prevLegWinsRef.current = legWins;
    }
  }, [legWins, isCardClash]);

  // ── New Cricket layout (mirrors the X01 one; presentation only) ─────────
  // Card Clash keeps the classic layout (its extra UI lives there).
  const [preferredStyleCri] = useScorerStyle();
  const [matchStyleCri, setMatchStyleCri] = useSnapState<"modern" | "classic" | null>("CricketScorer.matchStyleCri", null);
  const [missQueue, setMissQueue] = useSnapState("CricketScorer.missQueue", 0);
  useEffect(() => {
    if (missQueue <= 0) return;
    setMissQueue(q => q - 1);
    handleDartRefCri.current({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  }, [missQueue]); // eslint-disable-line react-hooks/exhaustive-deps
  const effectsOnlyCri = isCardClash && !isChaosMode && !isChaosLabMode && p1Cards.length === 0 && p2Cards.length === 0;
  const modernCricket = (!isCardClash || effectsOnlyCri)
    && (matchStyleCri ?? (preferredStyleCri === "classic" ? "classic" : "modern")) === "modern";

  if (modernCricket) {
    const menuCri: { label: string; onClick: () => void; danger?: boolean }[] = [
      { label: "Use classic scorer for this match", onClick: () => setMatchStyleCri("classic") },
      { label: "Abandon match", danger: true, onClick: () => { if (window.confirm("Abandon this match?")) onAbandon(); } },
    ];
    const legNoCri = legWins[0] + legWins[1] + 1;
    const headingCri = `${cutThroat ? "Cut-Throat" : NUMS.length > 7 ? "Tactics" : "Cricket"} · ${setsToWin > 0 ? `Set ${setWins[0] + setWins[1] + 1} · ` : ""}Leg ${legNoCri}`;
    const legsLineCri = setsToWin > 0 ? `First to ${setsNeeded} sets, first to ${legsNeeded} legs per set` : legsNeeded > 1 ? `First to ${legsNeeded} legs` : undefined;
    return (
      <ModernCricket
        heading={headingCri}
        legsLine={legsLineCri}
        names={[p1Name, p2Name]}
        solo={soloMode}
        cutThroat={cutThroat}
        scores={scores}
        marks={[marks[0].slice(0, numCount), marks[1].slice(0, numCount)]}
        nums={NUMS.slice(0, numCount)}
        labels={NUMS.slice(0, numCount).map(n => n === 25 ? "Bull" : String(n))}
        turn={turn}
        legWins={legWins}
        legsNeeded={legsNeeded}
        setWins={setsToWin > 0 ? setWins : undefined}
        visitDarts={visitDarts}
        disabled={isBotTurnCri || missQueue > 0}
        waitingMsg={isBotTurnCri ? `${p2Name} throwing` : undefined}
        onDart={handleDart}
        onMiss={handleMiss}
        onUndo={handleUndo}
        onEndVisit={() => { if (!isBotTurnCri && missQueue === 0) setMissQueue(Math.max(1, 3 - visitDarts.length)); }}
        menu={menuCri}
        aimBar={cricketAimBar}
        topBanner={isCardClash ? <>{topBanner}<CCEffectsHUD effects={activeEffects} names={[p1Name, p2Name]} lastActivation={lastActivation} /></> : topBanner}
      />
    );
  }

  return (
    <>
    <ScorerLayout
      top={<div className="space-y-3">
        {topBanner}
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif", color: scorerThemeColor ?? undefined }}>
            {cutThroat ? "Cut-Throat Cricket" : "Cricket"}
          </h2>
          {cutThroat && <p className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>Lowest score wins · Hitting closed numbers gives OPPONENT points</p>}
        </div>
      {(setsToWin > 0 || (legs && legs > 1)) && (
        <div className="flex items-center justify-center gap-6 text-sm" style={{ fontFamily: "Oswald, sans-serif" }}>
          {setsToWin > 0 ? (
            <div className="flex items-center gap-8">
              <div className="text-center">
                <div style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.5rem", letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 4 }}>SETS</div>
                <div className="flex items-center gap-6">
                  {[0,1].map(i => (
                    <div key={i} className="text-center">
                      <div style={{ color: P_COLOR(i), fontSize: "0.65rem" }}>{names[i].split(" ")[0]}</div>
                      <div style={{ color: "#ffd24a", fontSize: "1.4rem", fontWeight: 900 }}>{setWins[i]}</div>
                      <div style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.6rem" }}>/{setsNeeded}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="text-center">
                <div style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.5rem", letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 4 }}>LEGS</div>
                <div className="flex items-center gap-6">
                  {[0,1].map(i => (
                    <div key={i} className="text-center">
                      <div style={{ color: P_COLOR(i), fontSize: "0.65rem" }}>{names[i].split(" ")[0]}</div>
                      <div style={{ color: "rgba(255,255,255,0.55)", fontSize: "1.1rem", fontWeight: 900 }}>
                        {legWins[i]}<span style={{ color: "rgba(255,255,255,0.2)", fontSize: "0.65rem" }}>/{legsNeeded}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            [0,1].map(i => (
              <div key={i} className="flex items-center gap-1.5">
                <span style={{ color: P_COLOR(i) }}>{names[i]}</span>
                <span style={{ color: "#ffd24a", fontSize: "1.2rem", fontWeight: 900 }}>{legWins[i]}</span>
                <span style={{ color: "rgba(255,255,255,0.3)", fontSize: "0.7rem" }}>/{legsNeeded}</span>
              </div>
            ))
          )}
        </div>
      )}
      {/* Scores */}
      {newScoringUI ? (
        <TrackStats items={[0,1].map(i => ({ label: names[i], value: `${scores[i]}`, playerIdx: i as 0 | 1, active: turn === i }))} />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => (
            <PlayerCard key={i} name={names[i]} score={scores[i]} turn={i===0} active={turn===i} />
          ))}
        </div>
      )}
      {isCardClash && <CCEffectsHUD effects={activeEffects} names={[p1Name, p2Name]} lastActivation={lastActivation} />}
      {isCardClash && isChaosLabMode && <BoardMarksHUD marks={activeBoardMarks} names={[p1Name, p2Name]} engine="CRICKET" viewerIdx={turn as 0 | 1} />}
      {isCardClash && isChaosLabMode && <ChaosLabActivityLog entries={chaosLabActivityLogRef.current} names={[p1Name, p2Name]} />}
      {/* Cricket scorecard */}
      <SectionCard accentColor={scorerThemeColor}>
        {newScoringUI ? (
          <CricketBoard
            numbers={NUMS.slice(0, numCount)}
            labels={NUMS.slice(0, numCount).map(n => n === 25 ? "Bull" : String(n))}
            marks={[marks[0].slice(0, numCount), marks[1].slice(0, numCount)]}
            playerNames={[p1Name, p2Name]}
          />
        ) : (
          <div className="grid" style={{ gridTemplateColumns: "1fr auto 1fr", gap: "0.15rem" }}>
            {/* Header */}
            <div className="text-center text-xs font-bold pb-1" style={{ color: P_COLOR(0), fontFamily: "Oswald, sans-serif" }}>{p1Name.toUpperCase()}</div>
            <div className="text-center text-xs font-bold pb-1" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>NUM</div>
            <div className="text-center text-xs font-bold pb-1" style={{ color: P_COLOR(1), fontFamily: "Oswald, sans-serif" }}>{p2Name.toUpperCase()}</div>

            {NUMS.slice(0, numCount).map((num, idx) => (
              <div key={num} style={{ display: "contents" }}>
                <div className="text-center py-2 text-lg font-bold" style={{
                  fontFamily: "Oswald, sans-serif",
                  color: marks[0][idx] >= 3 ? P_COLOR(0) : "rgba(255,255,255,0.7)",
                }}>
                  {markSymbol(marks[0][idx])}
                </div>
                <div className="text-center py-2 text-sm font-bold" style={{
                  fontFamily: "Oswald, sans-serif",
                  color: "rgba(255,255,255,0.4)",
                  borderLeft: "1px solid rgba(255,255,255,0.06)",
                  borderRight: "1px solid rgba(255,255,255,0.06)",
                  textDecoration: marks[0][idx] >= 3 && marks[1][idx] >= 3 ? "line-through" : undefined,
                }}>
                  {CRICKET_LABELS[idx]}
                </div>
                <div className="text-center py-2 text-lg font-bold" style={{
                  fontFamily: "Oswald, sans-serif",
                  color: marks[1][idx] >= 3 ? P_COLOR(1) : "rgba(255,255,255,0.7)",
                }}>
                  {markSymbol(marks[1][idx])}
                </div>
              </div>
            ))}
          </div>
        )}
        {lastHit && (
          <div className="text-center text-xs mt-2 font-bold" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>
            Hit: {lastHit}
          </div>
        )}
      </SectionCard>
      {isBotTurnCri ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" /> : <TurnBanner name={names[turn]} turn={turn} msg={`— hit ${Math.min(...NUMS.filter(n => n !== 25))}–20${includesBull ? " or Bull" : " (no bull)"}`} />}
      <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard visitDartCount={visitDarts.length}
          onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
          activeSegments={NUMS.slice(0, numCount)} highlightSegments={NUMS.slice(0, numCount)}
          markedSegments={isCardClash && isChaosLabMode ? boardMarksToSegments(activeBoardMarks, "CRICKET") : undefined}
          disabled={isBotTurnCri}
        />
        <AbandonBtn onAbandon={() => { if (isCardClash) uploadMatchLog(matchLoggerRef.current, { gameMode: "CRICKET", isChaosMode, isChaosLabMode }); onAbandon(); }} />
        {isCardClash && <DownloadMatchLogBtn logger={matchLoggerRef.current} />}
      </div>}
    />
    <CardActivationOverlay 
      equippedCards={(turn === 0 ? p1Cards : p2Cards).map(c => ({
        ...c,
        id: c.id || 0,
        isActive: cardsUsed.some((used: any) => used.id === c.id),
      }))}
      isVisible={isCardClash && (turn === 0 ? p1Cards : p2Cards).length > 0}
      selectedCard={selectedCard}
      onCardActivate={handleCardActivation}
      onClose={() => setSelectedCard(null)}
    />
    {isCardClash && (isChaosMode || isChaosLabMode) && chaosOptions && !(turn === 1 && botConfig) && (
      <ChaosCardReveal
        options={chaosOptions}
        playerLabel={names[turn]}
        onResolve={handleChaosCardActivation}
      />
    )}
    </>
  );
}

// ── Killer Scorer ──────────────────────────────────────────────────────────────
export function KillerScorer({ p1Name, p2Name, lives: livesBase = 3, livesEach, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI, topBanner, onBossProgress }: {
  p1Name: string; p2Name: string; lives?: number; /** Handicap: each player's own lives. */ livesEach?: [number, number]; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
  /** Boss Battle: the boss banner shown above the pad. */
  topBanner?: React.ReactNode;
  /** Boss Battle: progress for the boss health bar. */
  onBossProgress?: (p: BossProgress) => void;
}) {
  const safeTimeout = useSafeTimeout();
  const [phase, setPhase]           = useSnapState<"assign"|"play">("KillerScorer.phase", "assign");
  const [assigning, setAssigning]   = useSnapState<0|1>("KillerScorer.assigning", 0);
  const [killerNums, setKillerNums] = useSnapState<[number|null, number|null]>("KillerScorer.killerNums", [null, null]);
  const [isKiller, setIsKiller]     = useSnapState<[boolean, boolean]>("KillerScorer.isKiller", [false, false]);
  const startLives: [number, number] = livesEach ?? [livesBase, livesBase];
  const lives = Math.max(...startLives); // the most anyone starts with, for "x/y" and the heart rows
  const [playerLives, setLives]     = useSnapState<[number, number]>("KillerScorer.playerLives", startLives);
  const [turn, setTurn]             = useSnapState<0|1>("KillerScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("KillerScorer.visitDarts", []);
  const [msg, setMsg]               = useState("");
  useOnUndo(() => setMsg(""));
  const [snapHistory, setSnapHistory] = useSnapState<{killerNums: [number|null,number|null], isKiller: [boolean,boolean], playerLives: [number,number], turn: 0|1, visitDarts: Dart[]}[]>("KillerScorer.snapHistory", []);
  const names = [p1Name, p2Name];

  // Bot auto-picks a number during assign phase
  useEffect(() => {
    if (!botConfig || assigning !== 1 || killerNums[1] !== null) return;
    const available = Array.from({length:20},(_,i)=>i+1).filter(n => n !== killerNums[0]);
    const pick = available[Math.floor(Math.random() * available.length)];
    const t = safeTimeout(() => {
      setKillerNums(prev => [prev[0], pick]);
      safeTimeout(() => setPhase("play"), 400);
    }, 800);
    return () => clearTimeout(t);
  }, [assigning, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const assignNumber = (n: number) => {
    if (killerNums[0] === n || killerNums[1] === n) return;
    setKillerNums(prev => { const k: [number|null,number|null] = [...prev] as any; k[assigning] = n; return k; });
    if (assigning === 0) setAssigning(1);
    else setPhase("play");
  };

  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3) return;
    // Snapshot state before this dart — enables per-dart + cross-visit undo
    setSnapHistory(prev => [...prev, {
      killerNums: [...killerNums] as [number|null,number|null],
      isKiller: [...isKiller] as [boolean,boolean],
      playerLives: [...playerLives] as [number,number],
      turn,
      visitDarts: [...visitDarts],
    }]);
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);

    const myNum = killerNums[turn];
    const oppNum = killerNums[turn === 0 ? 1 : 0];
    const opp: 0|1 = turn === 0 ? 1 : 0;
    const isDouble = dart.multiplier === 2 && dart.segment === myNum;
    const hitsOppDouble = dart.multiplier === 2 && dart.segment === oppNum;

    if (!isKiller[turn] && isDouble) {
      setIsKiller(prev => { const n=[...prev] as [boolean,boolean]; n[turn]=true; return n; });
      setMsg(`${names[turn]} is now a KILLER!`);
      safeTimeout(() => setMsg(""), 2000);
    } else if (isKiller[turn] && hitsOppDouble) {
      setLives(prev => {
        const n = [...prev] as [number,number];
        n[opp]--;
        if (n[opp] <= 0) {
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode:"killer" } }); onWin(turn, `${names[opp]} eliminated!`); }, 300);
        }
        return n;
      });
      setMsg(`${names[opp]} loses a life!`);
      safeTimeout(() => setMsg(""), 2000);
    }

    if (nv.length === 3) { setVisitDarts([]); setTurn(t => t===0?1:0); }
  }, [visitDarts, turn, killerNums, isKiller, playerLives, names, onWin]);

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => {
    if (snapHistory.length === 0) return;
    const snap = snapHistory[snapHistory.length - 1];
    setKillerNums(snap.killerNums);
    setIsKiller(snap.isKiller);
    setLives(snap.playerLives);
    setTurn(snap.turn);
    setVisitDarts(snap.visitDarts);
    setMsg("");
    setSnapHistory(prev => prev.slice(0, -1));
  };

  const handleDartRefKill = useRef(handleDart);
  useEffect(() => { handleDartRefKill.current = handleDart; });
  const isBotTurnKill = !!botConfig && turn === 1 && phase === "play";
  useEffect(() => {
    if (!botConfig || turn !== 1 || phase !== "play") return;
    const myNum = killerNums[1] ?? 0;
    const oppNum = killerNums[0] ?? 0;
    const [d1, d2, d3] = botKillerVisit(myNum, oppNum, isKiller[1], botConfig);
    const t1 = safeTimeout(() => handleDartRefKill.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefKill.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefKill.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const [classicKill, setClassicKill] = useState(false);
  useEffect(() => { onBossProgress?.({ mine: playerLives[0], theirs: playerLives[1], of: lives }); }, [playerLives[0], playerLives[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase === "assign" && newScoringUI && !classicKill) {
    const choosing = assigning === 1 && !!botConfig;
    return (
      <ModernParty
        topBanner={topBanner}
        heading="Killer" sub="Pick your doubles"
        names={[p1Name, p2Name]} turn={assigning}
        cards={[0, 1].map(i => ({ score: killerNums[i] !== null ? `D${killerNums[i]}` : "—", line: { label: "Status", value: killerNums[i] !== null ? "Locked in" : assigning === i ? "Picking" : "Waiting" }, stats: [{ label: "Lives", value: startLives[i] }, { label: "Killer", value: "Not yet" }] })) as [any, any]}
        visitDarts={[]} onDart={() => {}} onMiss={() => {}} onUndo={() => {}}
        onAbandon={onAbandon} onClassic={() => setClassicKill(true)}
        customPad={<>
          <div className="mx-note">{choosing ? `${p2Name} is choosing…` : `${names[assigning]} — tap your double`}</div>
          <div className="kp-grid">
            {Array.from({ length: 20 }, (_, i) => i + 1).map(n => {
              const owner = killerNums[0] === n ? 0 : killerNums[1] === n ? 1 : null;
              const dis = owner !== null || choosing;
              return (
                <button key={n} disabled={dis} onClick={() => !dis && assignNumber(n)} className={owner !== null ? "taken" : ""} style={owner !== null ? { ["--pc" as any]: P_COLOR(owner) } : undefined}>
                  <span>D{n}</span>{owner !== null && <small>{names[owner]}</small>}
                </button>
              );
            })}
          </div>
        </>}
      />
    );
  }

  if (phase === "assign") {
    // One-screen number pick, in the same look as the new scorers.
    const choosing = assigning === 1 && !!botConfig;
    return (
      <div className={`mx-root kp-root${readScorerTheme() === "light" ? " mx-light" : ""}`} role="application" aria-label="Killer: pick numbers">
        <div className="mx-col">
          <header className="kp-head">
            <span className="kp-kick">Killer · Pick your numbers</span>
            <div className="kp-turn" style={{ ["--pc" as any]: P_COLOR(assigning) }}>
              <b>{names[assigning]}</b> {choosing ? "is choosing…" : "— tap your double"}
            </div>
          </header>
          <div className="kp-grid">
            {Array.from({length:20},(_,i)=>i+1).map(n => {
              const owner = killerNums[0]===n ? 0 : killerNums[1]===n ? 1 : null;
              const disabled = owner !== null || choosing;
              return (
                <button key={n} disabled={disabled} onClick={() => !disabled && assignNumber(n)}
                  className={owner !== null ? "taken" : ""} style={owner !== null ? { ["--pc" as any]: P_COLOR(owner) } : undefined}>
                  <span>D{n}</span>
                  {owner !== null && <small>{names[owner]}</small>}
                </button>
              );
            })}
          </div>
          <div className="kp-cards">
            {[0,1].map(i=>(
              <div key={i} className={`mc-card${assigning === i ? " is-on" : ""}`}>
                <div className="mc-card-top"><span className="mc-name">{names[i]}</span></div>
                <div className="mc-score">{killerNums[i]!==null?`D${killerNums[i]}`:"—"}</div>
                <div className="mc-stats"><span>{killerNums[i]!==null ? "Locked in" : assigning === i ? "Picking" : "Waiting"}</span><span>Lives <b>{startLives[i]}</b></span></div>
              </div>
            ))}
          </div>
          <button className="kp-abandon" onClick={() => { if (window.confirm("Abandon this match?")) onAbandon(); }}>Abandon match</button>
        </div>
      </div>
    );
  }


  if (newScoringUI && !classicKill) {
    const opp = turn === 0 ? 1 : 0;
    const aim = isKiller[turn] ? killerNums[opp] : killerNums[turn];
    return (
      <ModernParty
        topBanner={topBanner}
        heading="Killer"
        sub={startLives[0] === startLives[1] ? `${lives} ${lives === 1 ? "life" : "lives"} each` : `${startLives[0]} v ${startLives[1]} lives`}
        rules="Hit your own double to become a Killer. Once you are, hit your opponent's double to take a life. Hit your own double as a Killer and you lose one. Last player with lives wins."
        names={[p1Name, p2Name]}
        turn={turn}
        cards={[0, 1].map(i => ({
          score: playerLives[i], unit: playerLives[i] === 1 ? "life" : "lives", out: playerLives[i] <= 0,
          badge: isKiller[i] ? "☠ Killer" : undefined,
          line: { label: "Double", value: `D${killerNums[i]}` },
          stats: [{ label: "Status", value: isKiller[i] ? "Killer" : "Not yet" }, { label: "Lives", value: `${Math.max(0, playerLives[i])}/${lives}` }],
        })) as [any, any]}
        targets={(isKiller[turn] ? [killerNums[turn === 0 ? 1 : 0], killerNums[turn]] : [killerNums[turn]]).filter((n): n is number => n !== null)}
        targetLabels={(isKiller[turn] ? [`D${killerNums[turn === 0 ? 1 : 0]}`, `D${killerNums[turn]} (own)`] : [`D${killerNums[turn]}`])}
        note={msg || (isKiller[turn] ? `Hit D${killerNums[opp]} to take a life` : `Hit D${killerNums[turn]} to become Killer`)}
        visitDarts={visitDarts}
        disabled={isBotTurnKill}
        waitingMsg={isBotTurnKill ? `${p2Name} throwing` : undefined}
        onDart={handleDart}
        onMiss={handleMiss}
        onUndo={handleUndo}
        highlight={aim ? [aim] : undefined}
        onAbandon={onAbandon}
        onClassic={() => setClassicKill(true)}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide text-center" style={{ fontFamily:"Oswald,sans-serif" }}>Killer</h2>
        {newScoringUI ? (
          <LivesPods pods={[0,1].map(i => ({
            id: String(i), name: names[i], initial: names[i].charAt(0).toUpperCase(),
            lives: playerLives[i], maxLives: lives, out: playerLives[i] <= 0, active: turn === i,
            colorIdx: i as 0 | 1, tag: isKiller[i] ? `☠ KILLER · D${killerNums[i]}` : `D${killerNums[i]} · not yet`,
          }))} />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {[0,1].map(i=>(
              <div key={i} className={`mc-card text-center${turn===i ? " is-on" : ""}`}>
                <div className="mc-name" style={{ display:"block" }}>{names[i]}</div>
                <div className="mc-score" style={{ fontSize:"2rem" }}>D{killerNums[i]}</div>
                <div className="text-lg font-bold" style={{ fontFamily:"Oswald,sans-serif", color:isKiller[i]?"#ffd24a":"rgba(255,255,255,0.3)" }}>
                  {isKiller[i]?"☠ KILLER":"○ Not yet"}
                </div>
                <div className="flex justify-center gap-1 mt-2">
                  {Array.from({length:lives}).map((_,li)=>(
                    <span key={li} style={{ fontSize:"1.1rem", opacity:li<playerLives[i]?1:0.15 }}>❤</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {msg&&<div className="text-center font-bold text-sm" style={{ color:"#ffd24a", fontFamily:"Oswald,sans-serif" }}>{msg}</div>}
        {isBotTurnKill
          ?<TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
          :<TurnBanner name={names[turn]} turn={turn}
            msg={!isKiller[turn]?`— hit D${killerNums[turn]} to become Killer`:`— hit D${killerNums[turn===0?1:0]} to take a life`} />}
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
          highlightSegments={killerNums.filter((n):n is number=>n!==null)}
          disabled={isBotTurnKill} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Sequence Scorer (Around the World, Round the Clock, Shanghai, etc.) ────────
export function SequenceScorer({ p1Name, p2Name, config, gameKey, title, rules, botConfig, onWin, onAbandon, onPracticeStats, onTurnChanged, newScoringUI, topBanner, onBossProgress, soloMode, dartFilter }: {
  p1Name: string; p2Name: string; config: any; gameKey: string; title?: string; rules?: string; botConfig?: BotConfig;
  /** Solo Training: one player, no opponent; the race is against the dart count. */
  soloMode?: boolean;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  onTurnChanged?: (t: 0|1) => void;
  newScoringUI?: boolean;
  /** Boss Battle: the boss banner shown above the pad. */
  topBanner?: React.ReactNode;
  /** Boss Battle: progress for the boss health bar. */
  onBossProgress?: (p: BossProgress) => void;
  /** Board Curse: rewrites each dart as it's thrown (index 0-2 in the visit), bot darts included. */
  dartFilter?: (dart: Dart, index: number, turn: 0 | 1) => Dart;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];

  // Build the target sequence
  const buildSequence = () => {
    if (gameKey === "doubles_challenge") {
      return Array.from({length:20},(_,i)=>({seg:i+1,mult:2,label:`D${i+1}`})).concat([{seg:25,mult:2,label:"DB"}]);
    }
    if (gameKey === "around_world_trebles" || gameKey === "around_the_world_trebles") {
      return Array.from({length:20},(_,i)=>({seg:i+1,mult:3,label:`T${i+1}`}));
    }
    if (gameKey === "round_the_board") {
      const fwd = Array.from({length:20},(_,i)=>({seg:i+1,mult:1,label:`${i+1}`}));
      const bck = Array.from({length:19},(_,i)=>({seg:19-i,mult:1,label:`${19-i}`}));
      return [...fwd, ...bck];
    }
    if (gameKey === "around_the_world" || gameKey === "atw") {
      // 1–20, then the outer bull (25), then the bullseye (50). Doubles and
      // trebles skip ahead on the numbers, but never past the 25 (see handleDart).
      return [...Array.from({length:20},(_,i)=>({seg:i+1,mult:1,label:`${i+1}`})), {seg:25,mult:1,label:"25"}, {seg:25,mult:2,label:"Bullseye"}];
    }
    if (gameKey === "round_the_clock" || gameKey === "round_the_clock_darts") {
      return Array.from({length:20},(_,i)=>({seg:i+1,mult:1,label:`${i+1}`}));
    }
    if (gameKey === "chase_the_dragon") {
      const trebles = Array.from({length:11},(_,i)=>({seg:i+10,mult:3 as const,label:`T${i+10}`}));
      const doubles = Array.from({length:11},(_,i)=>({seg:20-i,mult:2 as const,label:`D${20-i}`}));
      return [...trebles, ...doubles, {seg:25,mult:2 as const,label:"DB"}];
    }
    if (gameKey === "around_clock_quick") {
      return Array.from({length:20},(_,i)=>({seg:i+1,mult:1 as const,label:`${i+1}`}));
    }
    if (gameKey === "round_clock_doubles") {
      return Array.from({length:20},(_,i)=>({seg:i+1,mult:2 as const,label:`D${i+1}`}));
    }
    if (gameKey === "straight_line" && pickedStart !== null) {
      const N = pickedStart, O = getOppositeSeg(N);
      return [
        { seg: N, mult: 2 as const, label: `D${N}` },
        { seg: N, mult: 1 as const, label: `${N}`,  ring: "outer" as const },
        { seg: N, mult: 3 as const, label: `T${N}` },
        { seg: N, mult: 1 as const, label: `${N}i`, ring: "inner" as const },
        { seg: 25, mult: 1 as const, label: "Bull (25)" },
        { seg: 25, mult: 2 as const, label: "Bullseye (50)" },
        { seg: O, mult: 1 as const, label: `${O}i`, ring: "inner" as const },
        { seg: O, mult: 3 as const, label: `T${O}` },
        { seg: O, mult: 1 as const, label: `${O}`,  ring: "outer" as const },
        { seg: O, mult: 2 as const, label: `D${O}` },
      ];
    }
    if (gameKey === "grand_national") {
      const lap = Array.from({length:20},(_,i)=>({seg:i+1,mult:1 as const,label:`${i+1}`}));
      return [...lap, ...lap, {seg:20,mult:2 as const,label:"D20 — WINNING POST"}];
    }
    // Shanghai (7 rounds scoring)
    return [];
  };

  // shanghai_sudden_death is the exact same 7-round Shanghai game, just
  // wired through Sequence instead of sitting orphaned on the Custom engine
  // (where it had no scorer at all) — same instant-win-on-a-Shanghai rule.
  const isShanghai = gameKey === "shanghai" || gameKey === "shanghai_sudden_death" || config?.type === "shanghai";
  const isStraightLine = gameKey === "straight_line";

  // Straight Line: the player picks their starting number before the
  // sequence exists at all, so this has to live above buildSequence()'s
  // call and gate a picker screen the same way the Shanghai branch below
  // gates its own early return.
  const [pickedStart, setPickedStart] = useSnapState<number | null>("SequenceScorer.pickedStart", 
    (config?.startNumber as number | undefined) ?? null
  );

  const sequence = buildSequence();

  // Shanghai state
  const [shanghaiRound, setShanghaiRound]   = useSnapState("SequenceScorer.shanghaiRound", 1);
  const [shanghaiTurn, setShanghaiTurn]     = useSnapState<0|1>("SequenceScorer.shanghaiTurn", 0);
  const [shanghaiScores, setShanghaiScores] = useSnapState<[number,number]>("SequenceScorer.shanghaiScores", [0,0]);
  const [shanghaiDarts, setShanghaiDarts]   = useSnapState<Dart[]>("SequenceScorer.shanghaiDarts", []);
  const [shanghaiHits, setShanghaiHits]     = useSnapState<{s:boolean;d:boolean;t:boolean}>("SequenceScorer.shanghaiHits", {s:false,d:false,t:false});

  // Sequence state
  const [positions, setPositions]   = useSnapState<[number,number]>("SequenceScorer.positions", [0,0]);
  const [turn, setTurn]             = useSnapState<0|1>("SequenceScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("SequenceScorer.visitDarts", []);
  const [soloDarts, setSoloDarts]   = useSnapState<number>("SequenceScorer.soloDarts", 0);
  // Each player's darts, for the league Around the World records.
  const seqGameLogRef = useSnapRef<[GameDart[], GameDart[]]>("SequenceScorer.gameLog", () => [[], []]);
  const logSeqDart = (d: Dart, advance: number, newVisit: boolean, onBull: boolean) =>
    seqGameLogRef.current[turn].push({ seg: d.segment, mult: d.multiplier, newVisit, advance, onBull });
  const seqGameStatsPayload = () => (gameKey === "around_the_world" || gameKey === "atw") && !soloMode
    ? { gameStats: [atwGameStats(seqGameLogRef.current[0]), atwGameStats(seqGameLogRef.current[1])] } : {};
  // Positions before each dart of this visit, so Undo also takes back a move.
  const [visitPosHist, setVisitPosHist] = useSnapState<[number,number][]>("SequenceScorer.visitPosHist", []);
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const seats = soloMode ? [0] : [0, 1];

  const maxRounds = config?.rounds ?? 7;

  // Standard sequence (race) — handleDart/refs/effects are declared here,
  // BEFORE the isShanghai/straight-line-picker early returns below, and
  // unconditionally on every render. Straight Line's picker screen means
  // pickedStart (and therefore which branch renders) can change mid-lifetime
  // of this component — if these hooks lived after the early returns (as
  // they used to), the first render (picker showing) would call fewer hooks
  // than the next render (sequence showing) once a number was picked, which
  // is a React "Rendered more hooks than during the previous render" crash.
  // Keeping them here, guarded internally, keeps the hook count constant
  // across every branch (isShanghai never toggles mid-lifetime, so it's
  // unaffected; on the picker screen `sequence` is [] and this all no-ops).
  const handleDart = (thrown0: Dart) => {
    if (visitDarts.length >= 3) return;
    const dart = dartFilter ? dartFilter(thrown0, visitDarts.length, turn) : thrown0;
    const nv = [...visitDarts, dart];
    setVisitPosHist(h => [...h.slice(0, visitDarts.length), positions]);
    const seqStart = positions[turn];
    const thrown = soloDarts + 1;
    if (soloMode) setSoloDarts(thrown);
    const target = sequence[positions[turn]] as (typeof sequence[number] & { ring?: "inner" | "outer" }) | undefined;
    // Straight Line needs an EXACT bed match (right ring included) — hitting
    // a treble when "big single" was called for shouldn't skip ahead the
    // way the other sequence games' `>=` check intentionally allows.
    const hits = !!target && dart.segment === target.seg && (
      isStraightLine
        ? dart.multiplier === target.mult && (target.mult !== 1 || dart.ring === (target as any).ring)
        // Around the World's 25 and bullseye are separate steps: only the exact ring counts.
        : (gameKey === "around_the_world" || gameKey === "atw") && target.seg === 25
          ? dart.multiplier === target.mult
          : dart.multiplier >= target.mult
    );
    if (hits) {
      let pos = positions[turn] + 1;
      // A double or treble on a number target skips ahead (moves 2 or 3), but
      // a skip never jumps over a bull step: the 25 and the bullseye have to
      // be hit in their own right.
      if (!isStraightLine && target!.mult === 1 && target!.seg !== 25) {
        const nextBull = sequence.findIndex((t, i) => i > positions[turn] && t.seg === 25);
        pos += (dart.multiplier - 1);
        if (nextBull !== -1) pos = Math.min(pos, nextBull);
      }
      const newPos = Math.min(pos, sequence.length);
      setPositions(prev => { const n:[number,number]=[...prev] as [number,number]; n[turn]=newPos; return n; });
      logSeqDart(dart, newPos - seqStart, visitDarts.length === 0, target!.seg === 25);
      if (newPos >= sequence.length) { safeTimeout(() => { onPracticeStats?.({ sessionData:{mode:"sequence", ...seqGameStatsPayload()} }); onWin(turn, soloMode ? `Finished in ${thrown} darts` : `Finished the sequence!`); }, 200); return; }
    } else if (target) logSeqDart(dart, 0, visitDarts.length === 0, target.seg === 25);
    setVisitDarts(nv);
    if (nv.length === 3) { setVisitDarts([]); setVisitPosHist([]); const nt: 0|1 = soloMode ? 0 : turn===0?1:0; setTurn(nt); onTurnChanged?.(nt); }
  };
  const undoSeqDart = () => {
    if (visitDarts.length === 0) return;
    seqGameLogRef.current[turn].pop();
    const before = visitPosHist[visitDarts.length - 1];
    if (before) setPositions(before);
    setVisitPosHist(h => h.slice(0, visitDarts.length - 1));
    setVisitDarts(p => p.slice(0, -1));
    if (soloMode) setSoloDarts(n => Math.max(0, n - 1));
  };

  const curTarget = sequence[positions[turn]];
  const [classicSeq, setClassicSeq] = useState(false);
  const modernSeq = !!newScoringUI && !classicSeq;
  const botSeqTarget = sequence[positions[1]];

  const handleDartRefSeq = useRef(handleDart);
  useEffect(() => { handleDartRefSeq.current = handleDart; });
  const isBotTurnSeq = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1 || !botSeqTarget || sequence.length === 0) return;
    // Each dart aims at whatever the bot needs at that moment, so a hit on
    // dart one moves dart two on to the next target.
    const throwOne = () => {
      const t = sequence[positionsRef.current[1]];
      if (!t) return;
      const [d] = botSequenceVisit(t.seg, (t.mult ?? 1) as 1|2|3, botConfig, (t as any).ring);
      handleDartRefSeq.current(d);
    };
    const t1 = safeTimeout(throwOne, 700);
    const t2 = safeTimeout(throwOne, 1400);
    const t3 = safeTimeout(throwOne, 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onBossProgress?.({ mine: positions[0], theirs: positions[1], of: sequence.length }); }, [positions[0], positions[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isShanghai) {
    const handleShDart = (dart: Dart) => {
      if (shanghaiDarts.length >= 3) return;
      const nd = [...shanghaiDarts, dart];
      setShanghaiDarts(nd);
      const n = shanghaiRound;
      let scored = 0;
      if (dart.segment === n) {
        const pts = dart.value; // n×mult
        scored = pts;
        setShanghaiScores(prev => { const s: [number,number] = [...prev] as [number,number]; s[shanghaiTurn] += pts; return s; });
        setShanghaiHits(prev => ({
          s: prev.s || dart.multiplier === 1,
          d: prev.d || dart.multiplier === 2,
          t: prev.t || dart.multiplier === 3,
        }));
        // Check shanghai (all 3 in one visit)
        const nh = { s: shanghaiHits.s || dart.multiplier===1, d: shanghaiHits.d || dart.multiplier===2, t: shanghaiHits.t || dart.multiplier===3 };
        if (nh.s && nh.d && nh.t) {
          safeTimeout(() => onWin(shanghaiTurn, `SHANGHAI on ${n}!`), 300);
          return;
        }
      }
      if (nd.length === 3) {
        setShanghaiDarts([]);
        setShanghaiHits({s:false,d:false,t:false});
        if (soloMode) {
          const total = shanghaiScores[0] + scored;
          if (shanghaiRound >= maxRounds) safeTimeout(() => onWin(0, `${total} points in ${maxRounds} rounds`), 300);
          else setShanghaiRound(r => r+1);
        } else if (shanghaiTurn === 1) {
          if (shanghaiRound >= maxRounds) {
            // shanghaiScores is this render's copy, from before this dart, so add the final dart's points here
            // (otherwise a last-dart score that changes the lead is lost and the wrong player wins).
            const fin: [number, number] = [...shanghaiScores] as [number, number];
            fin[shanghaiTurn] += scored;
            safeTimeout(() => {
              const [s0,s1] = fin;
              onWin(s0 >= s1 ? 0 : 1, `${s0} vs ${s1} after ${maxRounds} rounds`);
            }, 300);
          } else {
            setShanghaiRound(r => r+1);
            setShanghaiTurn(0);
          }
        } else {
          setShanghaiTurn(1);
        }
      }
    };
    if (modernSeq) {
      const isBotSh = !!botConfig && shanghaiTurn === 1;
      const ticks = `${shanghaiHits.s ? "S✓" : "S·"} ${shanghaiHits.d ? "D✓" : "D·"} ${shanghaiHits.t ? "T✓" : "T·"}`;
      return (
        <ModernParty
        topBanner={topBanner}
          heading="Shanghai"
          sub={`Round ${shanghaiRound} of ${maxRounds}`}
          rules={rules ?? "Each round has a target number, starting at 1. Score what you hit on it. Hit its single, double and treble in one visit (a Shanghai) and you win on the spot. Highest score after the last round wins."}
          names={[p1Name, p2Name]}
          solo={soloMode}
          turn={shanghaiTurn}
          cards={[0, 1].map(i => ({ score: shanghaiScores[i], line: { label: "Shanghai", value: i === shanghaiTurn ? ticks : "–" }, stats: [{ label: "Round", value: `${shanghaiRound}/${maxRounds}` }, { label: "Target", value: shanghaiRound }] })) as [any, any]}
          targets={[shanghaiRound]}
          panel={<TargetChips items={Array.from({ length: maxRounds }, (_, k) => String(k + 1))} current={shanghaiRound - 1} />}
          note={shanghaiHits.s && shanghaiHits.d && shanghaiHits.t ? "Shanghai!" : `Aim at ${shanghaiRound} · S, D and T for a Shanghai`}
          visitDarts={shanghaiDarts}
          disabled={isBotSh}
          waitingMsg={isBotSh ? `${p2Name} throwing` : undefined}
          onDart={handleShDart}
          onMiss={() => handleShDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" })}
          onUndo={() => shanghaiDarts.length > 0 && setShanghaiDarts(p => p.slice(0, -1))}
          highlight={[shanghaiRound]}
          onAbandon={onAbandon}
          onClassic={() => setClassicSeq(true)}
        />
      );
    }
    return (
      <div className="max-w-lg mx-auto space-y-4">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Shanghai</h2>
          <p className="text-sm" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>Round {shanghaiRound} of {maxRounds} — Target: {shanghaiRound}</p>
        </div>
        <div className={`grid ${soloMode ? "grid-cols-1" : "grid-cols-2"} gap-3`}>
          {seats.map(i => <PlayerCard key={i} name={names[i]} score={shanghaiScores[i]} turn={i===0} active={shanghaiTurn===i} />)}
        </div>
        <div className="pdc-card p-3 text-center" style={{ borderColor: "rgba(255,210,74,0.2)" }}>
          <p className="text-xs mb-2" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>This visit</p>
          <div className="flex justify-center gap-4 text-sm" style={{ fontFamily: "Oswald, sans-serif" }}>
            {[["S",shanghaiHits.s],["D",shanghaiHits.d],["T",shanghaiHits.t]].map(([l,h]) => (
              <span key={l as string} style={{ color: h ? "#22c55e" : "rgba(255,255,255,0.2)" }}>{l} {h ? "✓" : "○"}</span>
            ))}
            <span style={{ color: shanghaiHits.s&&shanghaiHits.d&&shanghaiHits.t ? "#ffd24a" : "rgba(255,255,255,0.2)" }}>SHANGHAI</span>
          </div>
        </div>
        <TurnBanner name={names[shanghaiTurn]} turn={shanghaiTurn} msg={`— aim at ${shanghaiRound}`} />
        <VisitDarts darts={shanghaiDarts} />
        <DartInputBoard seat={turn} visitDartCount={shanghaiDarts.length} onDart={handleShDart} onMiss={() => handleShDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={() => shanghaiDarts.length > 0 && setShanghaiDarts(p=>p.slice(0,-1))}
          highlightSegments={[shanghaiRound]} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>
    );
  }

  if (isStraightLine && pickedStart === null && modernSeq) {
    return (
      <ModernParty
        topBanner={topBanner}
        heading="Straight Line"
        sub="Pick your starting number"
        rules={rules}
        names={[p1Name, p2Name]}
        solo={soloMode}
        turn={0}
        cards={[{ score: 0, unit: `/${sequence.length || 10}` }, { score: 0, unit: `/${sequence.length || 10}` }]}
        note="Pick a number"
        visitDarts={[]}
        onDart={() => {}} onMiss={() => {}} onUndo={() => {}}
        onAbandon={onAbandon}
        onClassic={() => setClassicSeq(true)}
        customPad={<>
          <div className="mx-note">Work Double → Big → Treble → Small → Bull → Bullseye, then back out through its opposite number.</div>
          <div className="mx-grid mp-pick">{Array.from({ length: 20 }, (_, i) => i + 1).map(n => <button key={n} onClick={() => setPickedStart(n)}><span>{n}</span></button>)}</div>
        </>}
      />
    );
  }

  if (isStraightLine && pickedStart === null) {
    return (
      <div className="max-w-lg mx-auto space-y-4">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Straight Line</h2>
          <p className="text-sm mt-1" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            Pick a starting number — you'll work Double → Big → Treble → Small → Bull → Bullseye, then back out through its opposite number.
          </p>
        </div>
        <SectionCard>
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 20 }, (_, i) => i + 1).map(n => (
              <button key={n} onClick={() => setPickedStart(n)}
                style={{
                  padding: "0.8rem 0",
                  borderRadius: "0.5rem",
                  border: "1.5px solid rgba(255,255,255,0.12)",
                  background: "rgba(255,255,255,0.04)",
                  color: "#fff",
                  fontFamily: "Oswald, sans-serif",
                  fontWeight: 800,
                  fontSize: "1.1rem",
                  cursor: "pointer",
                }}>
                {n}
              </button>
            ))}
          </div>
        </SectionCard>
        <AbandonBtn onAbandon={onAbandon} />
      </div>
    );
  }

  // New-scoring-UI track visual is scoped to Grand National specifically —
  // every other game on this shared Sequence engine (Around-the-World,
  // Round-the-Clock, Doubles Challenge, Chase-the-Dragon, Straight Line,
  // Shanghai's early return above, etc.) keeps its existing progress-bar
  // rendering unchanged regardless of the flag's state.
  const showGrandNationalTrack = !!newScoringUI && gameKey === "grand_national";
  const isAtw = gameKey === "around_the_world" || gameKey === "atw";
  const atwNote = !curTarget ? undefined
    : curTarget.seg === 25 && curTarget.mult === 2 ? "Bullseye to finish"
    : curTarget.seg === 25 ? "Outer bull (25) next · no skipping the bulls"
    : (() => {
        const bullAt = sequence.findIndex(t => t.seg === 25);
        const n = curTarget.seg, land = (m: number) => sequence[Math.min(positions[turn] + m, bullAt === -1 ? sequence.length - 1 : bullAt)]?.label;
        return [`${n} → ${land(1)}`, `D${n} → ${land(2)}`, `T${n} → ${land(3)}`].join("\u2003|\u2003");
      })();

  if (modernSeq) {
    const lab = curTarget?.label ?? "";
    return (
      <ModernParty
        topBanner={topBanner}
        heading={title ?? "Round the Clock"}
        rules={rules}
        names={[p1Name, p2Name]}
        solo={soloMode}
        sub={soloMode ? `${soloDarts} darts thrown` : undefined}
        turn={turn}
        cards={[0, 1].map(i => ({ score: positions[i], unit: `/${sequence.length}`, line: { label: "Next", value: sequence[positions[i]]?.label ?? "Done" }, stats: [{ label: "Done", value: positions[i] }, { label: "To go", value: sequence.length - positions[i] }] })) as [any, any]}
        targets={isAtw && curTarget?.seg === 25 ? [25, 25] : curTarget ? [curTarget.seg] : undefined}
        targetLabels={isAtw && curTarget?.seg === 25 ? ["25", "Bullseye"] : curTarget ? [curTarget.seg === 25 ? "Bull" : String(curTarget.seg)] : undefined}
        targetMults={isAtw && curTarget?.seg === 25 ? [1, 2] : undefined}
        hiTargets={isAtw && curTarget?.seg === 25 ? [curTarget.mult === 2 ? 1 : 0] : undefined}
        panel={isAtw
          ? <div style={{ display: "flex", alignItems: "center", gap: 14, width: "100%" }}>
              <div style={{ flex: "none" }}><TargetBoard target={curTarget as any} size={172} /></div>
              <div style={{ minWidth: 0, fontFamily: "Oswald, sans-serif" }}>
                <div style={{ fontSize: 11, letterSpacing: ".14em", color: "rgba(255,255,255,.45)", textTransform: "uppercase" }}>{names[turn]} needs</div>
                <div style={{ fontSize: curTarget?.seg === 25 ? 34 : 54, fontWeight: 700, lineHeight: 1, color: "#ffd24a", textShadow: "0 0 18px rgba(255,210,74,.35)" }}>{curTarget?.label ?? "Done"}</div>
                <div style={{ fontSize: 12, color: "rgba(255,255,255,.55)", marginTop: 8 }}>
                  {curTarget?.seg === 25 ? (curTarget.mult === 2 ? "Only the bullseye counts" : "Only the outer bull counts · bullseye next")
                    : sequence.slice(positions[turn] + 1, positions[turn] + 5).map(t => t.label).join(" · ") || "Last one"}
                </div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,.35)", marginTop: 4 }}>{positions[turn]} of {sequence.length} done</div>
              </div>
            </div>
          : showGrandNationalTrack
          ? <RaceTrack max={sequence.length} tickLabels={["START", "LAP 2", "POST"]} lanes={[
              { label: names[0], pos: positions[0], emoji: "🐎", playerIdx: 0 as const, leadFill: true },
              { label: names[1], pos: positions[1], emoji: "🐎", playerIdx: 1 as const },
            ].slice(0, seats.length)} />
          : <TargetChips items={sequence.map(t => t.label)} current={positions[turn]} />}
        note={isAtw ? atwNote : lab ? `Aim at ${lab}` : undefined}
        visitDarts={visitDarts}
        {...(isAtw ? { visitLabel: "Moved", visitValue: `+${positions[turn] - (visitPosHist[0]?.[turn] ?? positions[turn])}` } : {})}
        disabled={isBotTurnSeq}
        waitingMsg={isBotTurnSeq ? `${p2Name} throwing` : undefined}
        onDart={handleDart}
        onMiss={() => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" })}
        onUndo={undoSeqDart}
        highlight={curTarget ? [curTarget.seg] : []}
        ringMode={isStraightLine}
        onAbandon={onAbandon}
        onClassic={() => setClassicSeq(true)}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        {title && (
          <div className="text-center">
            <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>{title}</h2>
          </div>
        )}
        <div className={`seq-cards grid ${soloMode ? "grid-cols-1" : "grid-cols-2"} gap-3`}>
          {seats.map(i => (
            <PlayerCard key={i} name={names[i]} score={`${positions[i]}/${sequence.length}`} turn={i===1} active={turn===i}
              sub={soloMode ? `Next: ${sequence[positions[i]]?.label ?? "Done"} · ${soloDarts} darts` : `Next: ${sequence[positions[i]]?.label ?? "Done"}`} />
          ))}
        </div>
        {showGrandNationalTrack && (
          <RaceTrack
            max={sequence.length}
            tickLabels={["START", "LAP 2", "POST"]}
            lanes={[
              { label: names[0], pos: positions[0], emoji: "🐎", playerIdx: 0 as const, leadFill: true },
              { label: names[1], pos: positions[1], emoji: "🐎", playerIdx: 1 as const },
            ].slice(0, seats.length)}
          />
        )}
        {!showGrandNationalTrack && (
          <SectionCard>
            <div className="seq-path">
              {sequence.map((t, k) => {
                const here0 = positions[0] === k, here1 = !soloMode && positions[1] === k;
                const done = k < (soloMode ? positions[0] : Math.min(positions[0], positions[1]));
                return (
                  <span key={k} className={`seq-step${done ? " done" : ""}${here0 ? " p0" : ""}${here1 ? " p1" : ""}`}>{t.label}</span>
                );
              })}
            </div>
          </SectionCard>
        )}
      {isBotTurnSeq ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" /> : <TurnBanner name={names[turn]} turn={turn} msg={curTarget ? `— aim at ${curTarget.label}` : ""} />}
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
          onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={undoSeqDart}
          highlightSegments={curTarget ? [curTarget.seg] : []}
          disabled={isBotTurnSeq}
          distinguishSingleRing={isStraightLine}
        />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── High-Low Scorer ─────────────────────────────────────────────────────────
// Pub game: the low target starts at 21, the high target is set by whatever
// the very first visit of the game scores. Every visit after that must
// score strictly below the current low or strictly above the current high
// — succeed and that target ratchets in to your own score; fail and you
// lose a life (config.lives, default 1 = sudden death; config.lives:3 gives
// a bit more room before elimination). Treble 1 scores 0 for this game
// only, so the visit total is computed locally rather than summing
// dart.value directly.
export function HighLowScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: any; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const startLives = Math.max(1, (config?.lives as number | undefined) ?? 1);

  const [low, setLow]               = useSnapState("HighLowScorer.low", 21);
  const [high, setHigh]             = useSnapState<number | null>("HighLowScorer.high", null);
  const [turn, setTurn]             = useSnapState<0|1>("HighLowScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("HighLowScorer.visitDarts", []);
  const [lives, setLives]           = useSnapState<[number, number]>("HighLowScorer.lives", [startLives, startLives]);
  const [flash, setFlash]           = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const visitValue = (darts: Dart[]) =>
    darts.reduce((s, d) => s + (d.segment === 1 && d.multiplier === 3 ? 0 : d.value), 0);

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    if (nv.length < 3) { setVisitDarts(nv); return; }
    setVisitDarts([]);
    const total = visitValue(nv);
    const thisTurn = turn;

    if (high === null) {
      // Opening visit of the game — it still has to clear the low (21) to
      // set the high target. Scoring 21 or under here isn't "the new low"
      // (there's no high yet to weigh it against) — it's just a failure to
      // open the game, so it busts exactly like any other failed visit.
      if (total > low) {
        setHigh(total);
        setFlash(`${names[thisTurn]} sets the high target: ${total}`);
        safeTimeout(() => setFlash(null), 1600);
        setTurn(thisTurn === 0 ? 1 : 0);
        return;
      }
      const remaining = Math.max(0, lives[thisTurn] - 1);
      setFlash(`${names[thisTurn]} scores ${total} — BUST! (needed over ${low} to set the high) — ${remaining} ${remaining === 1 ? "life" : "lives"} left`);
      safeTimeout(() => setFlash(null), 1800);
      setLives(prev => { const n: [number, number] = [...prev] as [number, number]; n[thisTurn] = remaining; return n; });
      if (remaining <= 0) {
        safeTimeout(() => onPracticeStats?.({ sessionData: { mode: "high_low" } }), 0);
        safeTimeout(() => onWin(thisTurn === 0 ? 1 : 0, `${names[thisTurn]} busted out on ${total} (needed over ${low})`), 1000);
        return;
      }
      setTurn(thisTurn === 0 ? 1 : 0);
      return;
    }

    const beatLow = total < low;
    const beatHigh = total > high;
    if (beatLow || beatHigh) {
      if (beatLow) setLow(total); else setHigh(total);
      setFlash(`${names[thisTurn]} scores ${total} — new ${beatLow ? "LOW" : "HIGH"} target!`);
      safeTimeout(() => setFlash(null), 1600);
      setTurn(thisTurn === 0 ? 1 : 0);
      return;
    }

    // Bust — didn't clear the low or the high this visit.
    const remaining = Math.max(0, lives[thisTurn] - 1);
    setFlash(`${names[thisTurn]} scores ${total} — BUST! (needed under ${low} or over ${high}) — ${remaining} ${remaining === 1 ? "life" : "lives"} left`);
    safeTimeout(() => setFlash(null), 1800);
    setLives(prev => { const n: [number, number] = [...prev] as [number, number]; n[thisTurn] = remaining; return n; });
    if (remaining <= 0) {
      safeTimeout(() => onPracticeStats?.({ sessionData: { mode: "high_low" } }), 0);
      safeTimeout(() => onWin(thisTurn === 0 ? 1 : 0, `${names[thisTurn]} busted out on ${total} (needed <${low} or >${high})`), 1000);
      return;
    }
    setTurn(thisTurn === 0 ? 1 : 0);
  };

  const handleDartRefHL = useRef(handleDart);
  useEffect(() => { handleDartRefHL.current = handleDart; });
  const isBotTurnHL = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botHighLowVisit(low, high, botConfig);
    const t1 = safeTimeout(() => handleDartRefHL.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefHL.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefHL.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const [classicHL, setClassicHL] = useState(false);
  if (newScoringUI && !classicHL) {
    const v = visitValue(visitDarts);
    return (
      <ModernParty
        heading="High-Low"
        sub={startLives > 1 ? `${startLives} lives each` : "Sudden death"}
        rules="Every visit must score below the low target or above the high one. Do it and that target moves to your score. Fail and you lose a life. The first visit of the game sets the high target. T1 scores nothing."
        names={[p1Name, p2Name]}
        turn={turn}
        cards={[0, 1].map(i => ({ score: Math.max(0, lives[i]), unit: lives[i] === 1 ? "life" : "lives", out: lives[i] <= 0, line: { label: "Needs", value: high === null ? "set the high" : `<${low} or >${high}` }, stats: [{ label: "Low", value: low }, { label: "High", value: high ?? "–" }] })) as [any, any]}
        panel={<div className="mp-hl"><div><small>Score below</small><b className="lo">{low}</b></div><div><small>Score above</small><b className="hi">{high ?? "—"}</b></div></div>}
        note={flash ?? (high === null ? "First visit sets the high target" : `Under ${low} or over ${high}`)}
        noteTone={flash ? "bust" : "gold"}
        visitDarts={visitDarts}
        visitValue={v}
        disabled={isBotTurnHL}
        waitingMsg={isBotTurnHL ? `${p2Name} throwing` : undefined}
        onDart={handleDart}
        onMiss={() => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" })}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
        onClassic={() => setClassicHL(true)}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>High-Low</h2>
      </div>

      {/* Live target readout — the whole point of this HUD is that both
          players can see exactly what they need to beat at a glance. */}
      <SectionCard>
        <div className="grid grid-cols-2 gap-3 text-center">
          <div>
            <div className="text-xs uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>Score below</div>
            <div className="font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "2.4rem", lineHeight: 1, color: "#38bdf8" }}>{low}</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>Score above</div>
            <div className="font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "2.4rem", lineHeight: 1, color: "#ff6b9d" }}>{high ?? "—"}</div>
          </div>
        </div>
        {high === null && (
          <div className="text-xs text-center mt-2" style={{ color: "rgba(255,210,74,0.7)", fontFamily: "Oswald, sans-serif" }}>
            First visit of the game sets the high target
          </div>
        )}
      </SectionCard>

      {newScoringUI ? (
        <LivesPods pods={[0,1].map(i => ({
          id: String(i), name: names[i], initial: names[i].charAt(0).toUpperCase(),
          lives: Math.max(0, lives[i]), maxLives: startLives, out: lives[i] <= 0, active: turn === i && lives[i] > 0,
          colorIdx: i as 0 | 1, tag: lives[i] <= 0 ? "OUT" : `${lives[i]}/${startLives} lives`,
        }))} />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => (
            <PlayerCard key={i}
              name={names[i]}
              score={startLives > 1 ? ("❤️".repeat(Math.max(0, lives[i])) || "💀") : (lives[i] > 0 ? "IN" : "OUT")}
              turn={i === 0}
              active={turn === i && lives[i] > 0}
            />
          ))}
        </div>
      )}

      {flash && <BustBanner msg={flash} />}
      {isBotTurnHL
        ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={high === null ? "— throw to set the high target" : "— beat the low or the high"} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        disabled={isBotTurnHL}
      />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Halve-It Scorer (+ Bob's 27, Bermuda Triangle) ─────────────────────────────
const HALVEIT_TARGETS = [20,16,"D",17,"Bull",18,19,"T"];
const HALVEIT_LABELS  = ["20","16","Any Double","17","Bull","18","19","Any Treble"];
// Bermuda Triangle: 13 rounds, Halve-It scoring. Round 12 is the bull with
// both rings worth 25; round 13 is the bullseye only, worth 50.
const BERMUDA_TARGETS = [12,13,14,"D",15,16,17,"T",18,19,20,"Bull25","Bull50"];
const BERMUDA_LABELS  = ["12","13","14","Any Double","15","16","17","Any Treble","18","19","20","25 (either bull)","Bullseye"];

export function HalveItScorer({ p1Name, p2Name, gameKey, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI, topBanner, onBossProgress, soloMode, dartFilter }: {
  p1Name: string; p2Name: string; gameKey: string; botConfig?: BotConfig;
  /** Solo Training: one player; the game ends after the last round (or at 0 or below in Bob's 27). */
  soloMode?: boolean;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
  /** Boss Battle: the boss banner shown above the pad. */
  topBanner?: React.ReactNode;
  /** Boss Battle: progress for the boss health bar. */
  onBossProgress?: (p: BossProgress) => void;
  /** Board Curse: rewrites each dart as it's thrown (index 0-2 in the visit), bot darts included. */
  dartFilter?: (dart: Dart, index: number, turn: 0 | 1) => Dart;
}) {
  const safeTimeout = useSafeTimeout();
  const isBobs = gameKey === "bobs_27";
  const isBermuda = gameKey === "bermuda_triangle";
  const targets: (number | string)[] = isBobs
    ? Array.from({length:20},(_,i)=>i+1)  // doubles 1-20
    : isBermuda ? BERMUDA_TARGETS : HALVEIT_TARGETS;
  const targetLabels = isBobs
    ? targets.map(n=>`D${n}`)
    : isBermuda ? BERMUDA_LABELS : HALVEIT_LABELS;

  const [round, setRound]           = useSnapState("HalveItScorer.round", 0);
  const [turnInRound, setTIR]       = useSnapState<0|1>("HalveItScorer.turnInRound", 0);
  const [scores, setScores]         = useSnapState<[number,number]>("HalveItScorer.scores", isBobs ? [27,27] : [0,0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("HalveItScorer.visitDarts", []);
  const [roundScore, setRoundScore] = useSnapState("HalveItScorer.roundScore", 0);
  const [hit, setHit]               = useSnapState("HalveItScorer.hit", false);
  const [turn, setTurn]             = useSnapState<0|1>("HalveItScorer.turn", 0);

  const names = [p1Name, p2Name];
  const seats = soloMode ? [0] : [0, 1];
  const curTarget = targets[round];

  const dartHitsTarget = (dart: Dart): boolean => {
    if (isBobs) {
      // Must hit exact double
      const n = targets[round] as number;
      return dart.segment === n && dart.multiplier === 2;
    }
    if (curTarget === "D") return dart.multiplier === 2;
    if (curTarget === "T") return dart.multiplier === 3;
    if (curTarget === "Bull" || curTarget === "Bull25") return dart.segment === 25;
    if (curTarget === "Bull50") return dart.segment === 25 && dart.multiplier === 2;
    return dart.segment === curTarget;
  };
  // What a dart on target adds: face value, except Bermuda's round 12 where either bull is 25.
  const hitValue = (dart: Dart) => (curTarget === "Bull25" ? 25 : dart.value);

  const handleDart = (thrown0: Dart) => {
    if (visitDarts.length >= 3) return;
    const dart = dartFilter ? dartFilter(thrown0, visitDarts.length, turn) : thrown0;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dartHitsTarget(dart)) {
      setHit(true);
      setRoundScore(prev => prev + hitValue(dart));
    }
    if (nv.length === 3) {
      // End of this player's visit for this round
      const hitTarget = hit || dartHitsTarget(dart);
      const rs = roundScore + (dartHitsTarget(dart) ? hitValue(dart) : 0);
      setScores(prev => {
        const ns: [number,number] = [...prev] as [number,number];
        if (hitTarget || rs > 0) ns[turn] += rs;
        else {
          if (isBobs) {
            // Miss: subtract double value
            ns[turn] -= (targets[round] as number) * 2;
          } else {
            // Miss: halve score
            ns[turn] = Math.floor(ns[turn] / 2);
          }
        }
        return ns;
      });
      setVisitDarts([]); setRoundScore(0); setHit(false);
      if (soloMode) {
        // Same scoring as above, worked out here so the finish line uses the up-to-date total.
        const before = scores[0];
        const after = hitTarget || rs > 0 ? before + rs : isBobs ? before - (targets[round] as number) * 2 : Math.floor(before / 2);
        const finish = (msg: string) => safeTimeout(() => {
          onPracticeStats?.({ sessionData: { mode: "halveit", p1Score: after, p2Score: 0 } });
          onWin(0, msg);
        }, 300);
        if (isBobs && after <= 0) finish(`Out on D${targets[round]} (round ${round + 1} of ${targets.length})`);
        else if (round + 1 >= targets.length) finish(`${after} points`);
        else setRound(r => r + 1);
        return;
      }
      if (turnInRound === 1) {
        // Both players done this round
        if (round + 1 >= targets.length) {
          safeTimeout(() => {
            setScores(sc => {
              const w: 0|1 = sc[0] >= sc[1] ? 0 : 1;
              onPracticeStats?.({ sessionData: { mode:"halveit", p1Score:sc[0], p2Score:sc[1] } });
              onWin(w, `${sc[0]} vs ${sc[1]}`);
              return sc;
            });
          }, 300);
        } else {
          setRound(r => r+1); setTIR(0); setTurn(0);
        }
      } else {
        setTIR(1); setTurn(1);
      }
    }
  };

  // Undo also takes the dart's points (and the "hit") back out of the round.
  const undoHalveDart = () => {
    if (visitDarts.length === 0) return;
    const left = visitDarts.slice(0, -1);
    setVisitDarts(left);
    setRoundScore(left.reduce((n, d) => n + (dartHitsTarget(d) ? hitValue(d) : 0), 0));
    setHit(left.some(dartHitsTarget));
  };

  const handleDartRefHalve = useRef(handleDart);
  useEffect(() => { handleDartRefHalve.current = handleDart; });
  const isBotTurnHalve = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const ct = targets[round];
    let tSeg = 20, tMult: 1|2|3 = 1;
    if (isBobs) { tSeg = ct as number; tMult = 2; }
    else if (ct === "D") { tSeg = 20; tMult = 2; }
    else if (ct === "T") { tSeg = 20; tMult = 3; }
    else if (ct === "Bull" || ct === "Bull25") { tSeg = 25; tMult = 1; }
    else if (ct === "Bull50") { tSeg = 25; tMult = 2; }
    else { tSeg = ct as number; tMult = 1; }
    const [d1, d2, d3] = botHalveItVisit(tSeg, tMult, botConfig);
    const t1 = safeTimeout(() => handleDartRefHalve.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefHalve.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefHalve.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const [classicHalve, setClassicHalve] = useState(false);
  useEffect(() => { onBossProgress?.({ mine: scores[0], theirs: scores[1], of: 0, round, rounds: targets.length }); }, [scores[0], scores[1], round]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI && !classicHalve) {
    const label = String(targetLabels[round]);
    return (
      <ModernParty
        topBanner={topBanner}
        heading={isBobs ? "Bob's 27" : isBermuda ? "Bermuda Triangle" : "Halve-It"}
        sub={`Round ${round + 1} of ${targets.length}`}
        rules={isBermuda ? "Thirteen rounds: 12, 13, 14, any double, 15, 16, 17, any treble, 18, 19, 20, the bull (either ring scores 25), then the bullseye (50). Every dart on the round's target adds what it scores. Miss it with all three and your total is halved. Highest score after round 13 wins." : isBobs ? "Twenty rounds, D1 to D20. Every double you hit adds its value; miss all three and you lose the double's value. Highest score wins." : "Hit the round's target with your three darts to add what you score. Miss it with all three and your total is halved. Highest score after the last round wins."}
        names={[p1Name, p2Name]}
        solo={soloMode}
        turn={turn}
        cards={[0, 1].map(i => ({
          score: scores[i],
          line: { label: "Target", value: label },
          stats: [{ label: "Round", value: `${round + 1}/${targets.length}` }, { label: "This round", value: i === turn ? roundScore : "–" }],
        })) as [any, any]}
        targets={typeof curTarget === "number" ? [curTarget] : curTarget === "Bull" ? [25] : curTarget === "Bull25" || curTarget === "Bull50" ? [25, 25] : undefined}
        targetLabels={curTarget === "Bull25" || curTarget === "Bull50" ? ["25", "Bullseye"] : undefined}
        targetMults={curTarget === "Bull25" || curTarget === "Bull50" ? [1, 2] : undefined}
        hiTargets={curTarget === "Bull25" ? [0, 1] : curTarget === "Bull50" ? [1] : undefined}
        panel={<TargetChips items={targetLabels.map(t => String(t).replace("Any Double", "D").replace("Any Treble", "T").replace("25 (either bull)", "25").replace("Bullseye", "50"))} current={round} />}
        note={hit ? `${label} hit · +${roundScore}` : visitDarts.length ? `Still need ${label}` : `Aim at ${label}`}
        visitDarts={visitDarts}
        visitLabel="Round"
        visitValue={roundScore}
        disabled={isBotTurnHalve}
        waitingMsg={isBotTurnHalve ? `${p2Name} throwing` : undefined}
        onDart={handleDart}
        onMiss={() => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" })}
        onUndo={undoHalveDart}
        highlight={typeof curTarget === "number" ? [curTarget] : curTarget === "Bull" ? [25] : undefined}
        onAbandon={onAbandon}
        onClassic={() => setClassicHalve(true)}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>{isBobs ? "Bob's 27" : isBermuda ? "Bermuda Triangle" : "Halve-It"}</h2>
        <p className="text-sm" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>
          Round {round+1}/{targets.length} — Target: {targetLabels[round]}
        </p>
        {!isBobs && <p className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>Miss a target = score halved</p>}
        {isBobs && <p className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>Hit double = +score · Miss = -value</p>}
      </div>
      {newScoringUI ? (
        <TrackStats items={[
          { label: names[0], value: `${scores[0]}`, playerIdx: 0 as const, active: turn === 0 },
          { label: names[1], value: `${scores[1]}`, playerIdx: 1 as const, active: turn === 1 },
        ].slice(0, seats.length)} />
      ) : (
        <div className={`grid ${soloMode ? "grid-cols-1" : "grid-cols-2"} gap-3`}>
          {seats.map(i => <PlayerCard key={i} name={names[i]} score={scores[i]} turn={i===0} active={turn===i} />)}
        </div>
      )}
      {/* Round targets progress */}
      <div className="flex gap-1 flex-wrap justify-center">
        {targets.map((t,i) => (
          <div key={i} style={{
            width:"2rem", height:"2rem", borderRadius:"50%", display:"flex",
            alignItems:"center", justifyContent:"center", fontSize:"0.6rem",
            fontFamily:"Oswald, sans-serif",
            background: i < round ? "rgba(34,197,94,0.2)" : i===round ? "rgba(255,210,74,0.2)" : "rgba(255,255,255,0.05)",
            border: i===round ? "1.5px solid #ffd24a" : i < round ? "1px solid rgba(34,197,94,0.4)" : "1px solid rgba(255,255,255,0.08)",
            color: i < round ? "#22c55e" : i===round ? "#ffd24a" : "rgba(255,255,255,0.3)",
          }}>
            {typeof t === "number" ? (isBobs ? `D${t}` : `${t}`) : String(targetLabels[i]).replace("Any Double", "D").replace("Any Treble", "T").replace("25 (either bull)", "25").replace("Bullseye", "50")}
          </div>
        ))}
      </div>
      {isBotTurnHalve ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" /> : <TurnBanner name={names[turn]} turn={turn} msg={`— hit ${targetLabels[round]}`} />}
      <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
          onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={undoHalveDart}
          highlightSegments={typeof curTarget === "number" ? [curTarget] : curTarget==="Bull" || curTarget==="Bull25" || curTarget==="Bull50" ? [25] : undefined}
          disabled={isBotTurnHalve}
        />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Count Up Scorer ────────────────────────────────────────────────────────────
export function CountUpScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI, soloMode }: {
  p1Name: string; p2Name: string; config: { target?: number; rounds?: number; bullsOnly?: boolean; accumulate?: boolean; noOuterBull?: boolean; rethrowOnTie?: boolean; /** Handicap head start, points. */ p1Start?: number; p2Start?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
  /** Solo Training: one player; race to the target (counting visits) or score as much as you can in the rounds. */
  soloMode?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const target = config.target ?? 501;
  // rethrowOnTie (3 Darts): level after the set visits means both throw again until someone's ahead.
  const [extraRounds, setExtraRounds] = useSnapState<number>("CountUpScorer.extraRounds", 0);
  const maxRounds = (config.rounds ?? 0) > 0 ? (config.rounds ?? 0) + extraRounds : 0; // 0 = race to target
  const bullsOnly = config.bullsOnly ?? false;   // Bull Rush: count bull hits only
  const accumulate = config.accumulate ?? false; // Accumulator: each visit must beat previous or score halves
  const noOuterBull = config.noOuterBull ?? false; // No Black: outer bull (25) scores 0
  const [scores, setScores]         = useSnapState<[number,number]>("CountUpScorer.scores", [Math.max(0, config.p1Start ?? 0), Math.max(0, config.p2Start ?? 0)]);
  const [rounds, setRounds]         = useSnapState<[number,number]>("CountUpScorer.rounds", [0,0]);
  const [lastVisit, setLastVisit]   = useSnapState<[number,number]>("CountUpScorer.lastVisit", [0,0]);
  const [turn, setTurn]             = useSnapState<0|1>("CountUpScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("CountUpScorer.visitDarts", []);
  const [halvMsg, setHalvMsg]       = useState("");
  useOnUndo(() => setHalvMsg(""));
  const names = [p1Name, p2Name];
  const seats = soloMode ? [0] : [0, 1];
  // Recorded caller: each visit's score ("One hundred and forty!"); GameScorer adds Game on / Game shot.
  const countUpCaller = useFeature("caller_voice");

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      // Bull Rush: count how many darts hit the bull (segment 25)
      const bullHits = nv.filter(d => d.segment === 25).length;
      // No Black: outer bull (single 25) scores nothing this visit — the
      // bullseye (50) is unaffected, only the wider outer ring is "black."
      const cum = bullsOnly ? bullHits
        : nv.reduce((s,d) => s + (noOuterBull && d.segment === 25 && d.multiplier === 1 ? 0 : d.value), 0);
      if (countUpCaller && !bullsOnly && Caller.isCallerOn()) Caller.call([`score_${Math.max(0, Math.min(180, cum))}`]);

      setScores(prev => {
        const ns: [number,number] = [...prev] as [number,number];
        if (accumulate) {
          if (cum > lastVisit[turn]) {
            ns[turn] += cum;
          } else {
            ns[turn] = Math.floor(ns[turn] / 2);
            setHalvMsg(`${names[turn]}: only ${cum} pts — HALVED to ${ns[turn]}!`);
            safeTimeout(() => setHalvMsg(""), 2200);
          }
        } else {
          ns[turn] += cum;
        }
        if (maxRounds === 0 && ns[turn] >= target) {
          const label = soloMode ? `Reached ${target}${bullsOnly ? " bulls" : ""} in ${rounds[0] + 1} visits` : bullsOnly ? `${ns[turn]} bulls!` : `Reached ${target} pts!`;
          safeTimeout(() => { onPracticeStats?.({ sessionData:{mode:"countup", ...(soloMode ? { visits: rounds[0] + 1 } : {})} }); onWin(turn, label); }, 300);
        }
        return ns;
      });
      setLastVisit(prev => { const n=[...prev] as [number,number]; n[turn]=cum; return n; });
      setRounds(prev => {
        const nr: [number,number] = [...prev] as [number,number];
        nr[turn]++;
        if (maxRounds > 0 && nr[0] >= maxRounds && (soloMode || nr[1] >= maxRounds)) {
          safeTimeout(() => {
            setScores(sc => {
              if (!soloMode && config.rethrowOnTie && sc[0] === sc[1]) {
                // Level: one more visit each, sudden death.
                setExtraRounds(e => e + 1);
                return sc;
              }
              onPracticeStats?.({ sessionData:{mode:"countup", p1Score:sc[0], p2Score:sc[1]} });
            onWin(soloMode ? 0 : sc[0] >= sc[1] ? 0 : 1, soloMode ? `${sc[0]} points in ${maxRounds} rounds` : `${sc[0]} vs ${sc[1]}`);
              return sc;
            });
          }, 300);
        }
        return nr;
      });
      setVisitDarts([]);
      setTurn(t => soloMode ? 0 : t===0?1:0);
    }
  };

  const sub = (i: number) => {
    if (bullsOnly) return `${target - scores[i]} more bulls to go`;
    // Accumulator's whole point is knowing what you have to beat BEFORE you
    // throw — showing this only after a failed visit (the old flash-message
    // behaviour) is exactly the "no live target" gap this game had.
    if (accumulate) return rounds[i] === 0 ? "First visit — no target yet" : `Beat ${lastVisit[i]} or it's halved`;
    if (maxRounds > 0) return `Round ${rounds[i]}/${maxRounds}`;
    return `${Math.max(0, target - scores[i])} to go`;
  };

  const handleDartRefCU = useRef(handleDart);
  useEffect(() => { handleDartRefCU.current = handleDart; });
  const isBotTurnCU = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botCountUpVisit(botConfig);
    const t1 = safeTimeout(() => handleDartRefCU.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefCU.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefCU.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading={config.rethrowOnTie ? "3 Darts" : bullsOnly ? "Bull Rush" : accumulate ? "Accumulator" : noOuterBull ? "No Black" : maxRounds > 0 ? "High Score" : "Count Up"}
        sub={config.rethrowOnTie ? (extraRounds > 0 ? "Level! Sudden death, throw again" : "Highest visit wins") : bullsOnly ? `First to ${target} bulls` : maxRounds > 0 ? `${maxRounds} rounds` : accumulate ? "Beat your last visit" : `Race to ${target}`}
        rules={bullsOnly ? "Only bull hits count, inner or outer. First to the target wins." : accumulate ? "Each visit must score more than your previous one, or your total is halved." : noOuterBull ? "Count up to the target, but an outer bull (25) makes the whole visit score zero. The bullseye is fine." : "Score as many points as you can."}
        names={[p1Name, p2Name]} solo={soloMode} turn={turn}
        cards={[0, 1].map(i => ({ score: scores[i], unit: maxRounds === 0 && !accumulate ? `/${target}` : undefined, line: { label: "Last", value: lastVisit[i] }, stats: [{ label: maxRounds > 0 ? "Round" : "To go", value: maxRounds > 0 ? `${Math.min(rounds[i] + 1, maxRounds)}/${maxRounds}` : Math.max(0, target - scores[i]) }, { label: "Visits", value: rounds[i] }] })) as [any, any]}
        targets={bullsOnly ? [25] : undefined}
        note={halvMsg || (bullsOnly ? "Aim at the bull" : accumulate ? sub(turn) : "Score as many as you can")}
        noteTone={halvMsg ? "bust" : "gold"}
        visitDarts={visitDarts} disabled={isBotTurnCU} waitingMsg={isBotTurnCU ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={bullsOnly ? [25] : undefined}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily:"Oswald,sans-serif" }}>
            {bullsOnly ? `Bull Rush — First to ${target} Bulls`
              : accumulate ? "Accumulator"
              : noOuterBull ? `No Black — Race to ${target}`
              : config.rethrowOnTie ? (extraRounds > 0 ? "3 Darts — level, throw again" : "3 Darts — highest visit wins")
              : maxRounds > 0 ? `High Score — ${maxRounds} Rounds`
              : `Count Up — Race to ${target}`}
          </h2>
          <p className="text-xs mt-1" style={{ color:"rgba(255,255,255,0.3)" }}>
            {bullsOnly ? "Only bull hits count · Inner (50) or outer (25) · First to 5 wins"
              : accumulate ? "Each visit must score MORE than previous or your total is HALVED"
              : noOuterBull ? "Outer bull (25) scores ZERO for the whole visit — bullseye (50) is unaffected"
              : "Score as many points as possible"}
          </p>
        </div>
        {newScoringUI && !accumulate && maxRounds === 0 ? (
          <div className={`grid ${soloMode ? "grid-cols-1" : "grid-cols-2"} gap-3`}>
            {seats.map(i => (
              <ScoreTower key={i} label={names[i]} value={scores[i]} max={target} playerIdx={i as 0 | 1}
                active={turn === i} countsDown={false} sub={sub(i)} />
            ))}
          </div>
        ) : (
          <div className={`grid ${soloMode ? "grid-cols-1" : "grid-cols-2"} gap-3`}>
            {seats.map(i => <PlayerCard key={i} name={names[i]} score={scores[i]} turn={i===0} active={turn===i} sub={sub(i)} />)}
          </div>
        )}
        {halvMsg && <div className="text-center font-bold text-sm" style={{ color:"#ff005c", fontFamily:"Oswald,sans-serif" }}>{halvMsg}</div>}
        {isBotTurnCU ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
          : <TurnBanner name={names[turn]} turn={turn} msg={bullsOnly ? "— aim at Bull!" : accumulate ? sub(turn) : "— score as many as you can"} />}
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
          onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
          highlightSegments={bullsOnly ? [25] : undefined}
          markedSegments={noOuterBull ? [{ segment: 25, color: "#ff005c", icon: "⚠", magnitudeLabel: "=0" }] : undefined}
          disabled={isBotTurnCU} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Gotcha Scorer ──────────────────────────────────────────────────────────────
export function GotchaScorer({ p1Name, p2Name, target = 301, botConfig, onWin, onAbandon, onTurnChanged, newScoringUI }: {
  p1Name: string; p2Name: string; target?: number; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onTurnChanged?: (t: 0|1) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const [scores, setScores]         = useSnapState<[number,number]>("GotchaScorer.scores", [0,0]);
  const [turn, setTurn]             = useSnapState<0|1>("GotchaScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("GotchaScorer.visitDarts", []);
  const [msg, setMsg]               = useState("");
  useOnUndo(() => setMsg(""));
  const names = [p1Name, p2Name];
  const handleDartRefGotcha = useRef<(d: Dart) => void>(() => {});
  const isBotTurnGotcha = !!botConfig && turn === 1;

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const cum = nv.reduce((s,d) => s+d.value, 0);
      setScores(prev => {
        const ns: [number,number] = [...prev] as [number,number];
        const opp: 0|1 = turn===0?1:0;
        const projected = ns[turn] + cum;
        if (projected > target) {
          // Bust — revert
          setMsg("BUST! Back to " + ns[turn]);
          safeTimeout(() => setMsg(""), 1500);
        } else if (projected === target) {
          safeTimeout(() => onWin(turn, `Reached exactly ${target}!`), 200);
          ns[turn] = projected;
        } else {
          ns[turn] = projected;
          if (ns[turn] === ns[opp]) {
            // GOTCHA — reset opponent!
            ns[opp] = 0;
            setMsg(`GOTCHA! ${names[opp]} reset to 0!`);
            safeTimeout(() => setMsg(""), 2000);
          }
        }
        return ns;
      });
      setVisitDarts([]);
      const nt: 0|1 = turn===0?1:0; setTurn(nt); onTurnChanged?.(nt);
    }
  };

  useEffect(() => { handleDartRefGotcha.current = handleDart; });
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botGotchaVisit(scores[1], target, scores[0], botConfig);
    const t1 = safeTimeout(() => handleDartRefGotcha.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefGotcha.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefGotcha.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const [classicGotcha, setClassicGotcha] = useState(false);
  if (newScoringUI && !classicGotcha) {
    const visit = visitDarts.reduce((t, d) => t + d.value, 0);
    const opp = turn === 0 ? 1 : 0;
    const proj = scores[turn] + visit;
    return (
      <ModernParty
        heading="Gotcha!"
        sub={`Race to exactly ${target}`}
        rules={`Race to exactly ${target}. Go over and the visit doesn't count. Land on your opponent's exact score and they're sent back to 0 — Gotcha!`}
        names={[p1Name, p2Name]}
        turn={turn}
        cards={[0, 1].map(i => ({ score: i === turn ? proj : scores[i], unit: `/${target}`, line: { label: "To go", value: target - (i === turn ? proj : scores[i]) }, stats: [{ label: "Race to", value: target }, { label: "Visit", value: i === turn ? visit : "–" }] })) as [any, any]}
        note={msg || (proj > target ? "Over — this visit won't count" : proj === scores[opp] && proj > 0 ? `On ${scores[opp]} — Gotcha if it stays!` : `${target - proj} to go · ${names[opp]} on ${scores[opp]}`)}
        noteTone={proj > target ? "bust" : "gold"}
        visitDarts={visitDarts}
        disabled={isBotTurnGotcha}
        waitingMsg={isBotTurnGotcha ? `${p2Name} throwing` : undefined}
        onDart={handleDart}
        onMiss={() => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" })}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
        onClassic={() => setClassicGotcha(true)}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Gotcha!</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>Race to exactly {target}. Match opponent's score = GOTCHA — they reset to 0!</p>
      </div>
      {newScoringUI ? (
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => (
            <ScoreTower key={i} label={names[i]} value={scores[i]} max={target} playerIdx={i as 0 | 1}
              active={turn === i} countsDown={false} sub={scores[i] >= target ? "home" : `${target - scores[i]} to go`} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={scores[i]} scoreSuffix={`/${target}`} turn={i===0} active={turn===i} />)}
        </div>
      )}
      {msg && <div className="text-center font-bold" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>{msg}</div>}
      <TurnBanner name={names[turn]} turn={turn} msg={isBotTurnGotcha ? "— CPU THROWING…" : undefined} />
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        disabled={isBotTurnGotcha} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Baseball Scorer ────────────────────────────────────────────────────────────
export function BaseballScorer({ p1Name, p2Name, innings = 9, botConfig, onWin, onAbandon, onTurnChanged, newScoringUI }: {
  p1Name: string; p2Name: string; innings?: number; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onTurnChanged?: (t: 0|1) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const [inning, setInning]         = useSnapState("BaseballScorer.inning", 1);
  const [half, setHalf]             = useSnapState<0|1>("BaseballScorer.half", 0); // 0=bottom(P1), 1=top(P2)
  const [runs, setRuns]             = useSnapState<[number,number]>("BaseballScorer.runs", [0,0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("BaseballScorer.visitDarts", []);
  const names = [p1Name, p2Name];
  const handleDartRefBaseball = useRef<(d: Dart) => void>(() => {});
  const isBotTurnBaseball = !!botConfig && half === 1;

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const r = nv.reduce((s,d) => s + (d.segment===inning ? d.multiplier : 0), 0);
      setRuns(prev => { const n:[number,number]=[...prev] as [number,number]; n[half]+=r; return n; });
      setVisitDarts([]);
      if (half === 1) {
        if (inning >= innings) {
          safeTimeout(() => {
            setRuns(sc => { onWin(sc[0]>=sc[1]?0:1, `${sc[0]}–${sc[1]} runs`); return sc; });
          }, 300);
        } else { setInning(i=>i+1); setHalf(0); onTurnChanged?.(0); }
      } else { setHalf(1); onTurnChanged?.(1); }
    }
  };

  useEffect(() => { handleDartRefBaseball.current = handleDart; });
  useEffect(() => {
    if (!botConfig || half !== 1) return;
    const [d1, d2, d3] = botBaseballVisit(inning, botConfig);
    const t1 = safeTimeout(() => handleDartRefBaseball.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefBaseball.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefBaseball.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [half, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Baseball" sub={`Inning ${inning} of ${innings}`}
        rules="Nine innings. Each inning's number is the target: single = 1 run, double = 2, treble = 3. Most runs wins."
        names={[p1Name, p2Name]} turn={half}
        cards={[0, 1].map(i => ({ score: runs[i], unit: runs[i] === 1 ? "run" : "runs", line: { label: "Inning", value: `${inning}/${innings}` }, stats: [{ label: "Target", value: inning }, { label: "Lead", value: runs[i] - runs[i === 0 ? 1 : 0] }] })) as [any, any]}
        targets={[inning]}
        panel={<TargetChips items={Array.from({ length: innings }, (_, k) => String(k + 1))} current={inning - 1} />}
        note={`Aim at ${inning} · S 1 · D 2 · T 3`}
        visitDarts={visitDarts} visitLabel="Runs" visitValue={visitDarts.reduce((t, d) => t + (d.segment === inning ? d.multiplier : 0), 0)}
        disabled={isBotTurnBaseball} waitingMsg={isBotTurnBaseball ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={[inning]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Baseball</h2>
        <p style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>Inning {inning}/{innings} — Target: {inning}</p>
        <p className="text-xs" style={{ color: "rgba(255,255,255,0.3)" }}>Single=1 run · Double=2 · Treble=3</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={runs[i]} scoreSuffix=" runs" turn={i===0} active={half===i} />)}
      </div>
      <TurnBanner name={names[half]} turn={half} msg={isBotTurnBaseball ? "— CPU THROWING…" : `— aim at ${inning}`} />
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={half} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={[inning]} disabled={isBotTurnBaseball} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Scram Scorer ───────────────────────────────────────────────────────────────
const SCRAM_NUMS = [20,19,18,17,16,15,25];

export function ScramScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const [phase, setPhase]             = useSnapState<1|2>("ScramScorer.phase", 1);
  const [stopper, setStopper]         = useSnapState<0|1>("ScramScorer.stopper", 0);   // who is stopper this phase
  const [closed, setClosed]           = useSnapState<boolean[]>("ScramScorer.closed", [false,false,false,false,false,false,false]);
  const [phaseScores, setPhaseScores] = useSnapState<[number,number]>("ScramScorer.phaseScores", [0,0]); // scorer's total each phase
  const [turn, setTurn]               = useSnapState<0|1>("ScramScorer.turn", 0);
  const [visitDarts, setVisitDarts]   = useSnapState<Dart[]>("ScramScorer.visitDarts", []);
  const names = [p1Name, p2Name];
  const scorer: 0|1 = stopper === 0 ? 1 : 0;
  const handleDartRefScram = useRef<(d: Dart) => void>(() => {});
  const isBotTurnScram = !!botConfig && turn === 1;

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    const numIdx = SCRAM_NUMS.indexOf(dart.segment);
    if (numIdx >= 0) {
      if (turn === stopper && !closed[numIdx]) {
        setClosed(prev => { const n=[...prev]; n[numIdx]=true; return n; });
      } else if (turn === scorer && !closed[numIdx]) {
        setPhaseScores(prev => {
          const n:[number,number]=[...prev] as [number,number];
          n[scorer] += dart.value;
          return n;
        });
      }
    }
    if (nv.length === 3) {
      setVisitDarts([]);
      // Check if all closed (stopper wins phase)
      setClosed(cl => {
        if (cl.every(Boolean)) {
          if (phase === 1) {
            // Start phase 2
            safeTimeout(() => {
              setPhase(2);
              setStopper(scorer); // swap roles
              setClosed([false,false,false,false,false,false,false]);
              setTurn(0);
            }, 800);
          } else {
            // Both phases done — compare scorer scores
            safeTimeout(() => {
              setPhaseScores(ps => {
                onWin(ps[0] >= ps[1] ? 0 : 1, `Phase scores: ${ps[0]} vs ${ps[1]}`);
                return ps;
              });
            }, 300);
          }
        }
        return cl;
      });
      setTurn(t => t===0?1:0);
    }
  };

  useEffect(() => { handleDartRefScram.current = handleDart; });
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botScramVisit(stopper === 1, closed, botConfig);
    const t1 = safeTimeout(() => handleDartRefScram.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefScram.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefScram.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Scram" sub={`Phase ${phase} of 2`}
        rules="Two phases. The stopper closes numbers (20–15 and the bull) by hitting them; the scorer scores on numbers that are still open. Swap roles for phase two. Highest scoring total wins."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: phaseScores[i], unit: "pts", badge: i === stopper ? "Stopper" : "Scorer", line: { label: "Role", value: i === stopper ? "Close numbers" : "Score on open" }, stats: [{ label: "Phase", value: `${phase}/2` }, { label: "Closed", value: `${closed.filter(Boolean).length}/7` }] })) as [any, any]}
        targets={SCRAM_NUMS}
        panel={<TargetChips items={SCRAM_NUMS.map(n => n === 25 ? "Bull" : String(n))} current={-1} done={i => !closed[i]} />}
        note={turn === stopper ? `Close numbers · ${closed.filter(Boolean).length}/7 closed` : "Score on the open numbers"}
        visitDarts={visitDarts} disabled={isBotTurnScram} waitingMsg={isBotTurnScram ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        allowed={SCRAM_NUMS} highlight={SCRAM_NUMS.filter((_, i) => !closed[i])} onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Scram — Phase {phase}/2</h2>
        <div className="grid grid-cols-2 gap-3 mt-2 text-xs" style={{ fontFamily: "Oswald, sans-serif" }}>
          <div style={{ color: P_COLOR(stopper) }}>{names[stopper]}: 🔒 Stopper</div>
          <div style={{ color: P_COLOR(scorer) }}>{names[scorer]}: 💰 Scorer — {phaseScores[scorer]}pts</div>
        </div>
      </div>
      {/* Number grid */}
      <SectionCard>
        <div className="grid grid-cols-7 gap-1">
          {SCRAM_NUMS.map((n,i) => (
            <div key={n} className="text-center py-2" style={{
              fontFamily: "Oswald, sans-serif", fontSize: "0.85rem", fontWeight: 700,
              borderRadius: "0.4rem",
              background: closed[i] ? "rgba(255,0,92,0.15)" : "rgba(34,197,94,0.08)",
              border: closed[i] ? "1px solid rgba(255,0,92,0.4)" : "1px solid rgba(34,197,94,0.3)",
              color: closed[i] ? "#ff005c" : "#22c55e",
              textDecoration: closed[i] ? "line-through" : undefined,
            }}>
              {n===25?"Bull":n}
            </div>
          ))}
        </div>
        <div className="text-xs text-center mt-2" style={{ color: "rgba(255,255,255,0.3)" }}>
          {closed.filter(Boolean).length}/7 closed
        </div>
      </SectionCard>
      <TurnBanner name={names[turn]} turn={turn}
        msg={isBotTurnScram ? "— CPU THROWING…" : turn===stopper ? "— close numbers!" : "— score on open numbers!"} />
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        activeSegments={SCRAM_NUMS} highlightSegments={SCRAM_NUMS.filter((_,i)=>!closed[i])} disabled={isBotTurnScram} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Football Darts Scorer ──────────────────────────────────────────────────────
export function FootballScorer({ p1Name, p2Name, goalsToWin = 5, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; goalsToWin?: number;
  botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  // null = kickoff (uncontested — both need to hit bull to win possession)
  const [goals, setGoals]           = useSnapState<[number,number]>("FootballScorer.goals", [0,0]);
  const [possession, setPossession] = useSnapState<0|1|null>("FootballScorer.possession", null);
  const [turn, setTurn]             = useSnapState<0|1>("FootballScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("FootballScorer.visitDarts", []);
  const [msg, setMsg]               = useState("KICKOFF — hit the bull to win possession!");
  useOnUndo(() => setMsg(""));
  const names = [p1Name, p2Name];

  // Per-dart processing: possession can change mid-visit so we handle each dart immediately
  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nd = [...visitDarts, dart];
    setVisitDarts(nd);

    if (possession === turn) {
      // Has possession: any double (1-20) = goal
      if (dart.multiplier === 2 && dart.segment !== 25) {
        setGoals(prev => {
          const ng: [number,number] = [...prev] as [number,number];
          ng[turn]++;
          if (ng[turn] >= goalsToWin) {
            safeTimeout(() => {
              onPracticeStats?.({ sessionData: { mode:"football", goals: ng } });
              onWin(turn, `${ng[turn]} goals!`);
            }, 200);
          }
          return ng;
        });
        setMsg(`GOAL! ${names[turn]} scores! ⚽ ${goals[turn]+1}/${goalsToWin}`);
        safeTimeout(() => setMsg(""), 2000);
      }
    } else {
      // No possession (kickoff) or opponent has possession: need bull to steal/win it
      if (dart.segment === 25) {
        setPossession(turn);
        setMsg(`${names[turn]} wins possession! 🏈 Now aim for doubles to score!`);
        safeTimeout(() => setMsg(""), 2200);
      }
    }

    if (nd.length === 3) {
      setVisitDarts([]);
      setTurn(t => t === 0 ? 1 : 0);
    }
  }, [visitDarts, turn, possession, goals, goalsToWin, names, onWin, onPracticeStats]);

  const handleMiss = () => handleDart({ segment:0, multiplier:1, value:0, label:"Miss" });
  const handleUndo = () => visitDarts.length > 0 && setVisitDarts(p => p.slice(0,-1));

  const handleDartRefFB = useRef(handleDart);
  useEffect(() => { handleDartRefFB.current = handleDart; });
  const isBotTurnFB = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const hasBall = possession === 1;
    const [d1, d2, d3] = botFootballVisit(hasBall, botConfig);
    const t1 = safeTimeout(() => handleDartRefFB.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefFB.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefFB.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const possessionLabel = (i: number) => {
    if (possession === i) return "⚽ IN POSSESSION";
    if (possession === null) return "🏈 Kickoff";
    return "Aim for Bull 🎯";
  };

  const turnMsg = () => {
    if (possession === turn) return "— hit any DOUBLE to score!";
    if (possession === null) return "— hit 25 or Bull to win possession";
    return "— hit Bull to steal possession from opponent";
  };

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Football Darts" sub={`First to ${goalsToWin} goals`}
        rules="Hit the bull to win possession. With possession, any double scores a goal. You keep the ball until your opponent hits the bull."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: goals[i], unit: goals[i] === 1 ? "goal" : "goals", badge: possession === i ? "⚽ Ball" : undefined, line: { label: "Ball", value: possessionLabel(i) }, stats: [{ label: "First to", value: goalsToWin }, { label: "Lead", value: goals[i] - goals[i === 0 ? 1 : 0] }] })) as [any, any]}
        note={msg || turnMsg().replace(/^— /, "")}
        visitDarts={visitDarts} disabled={isBotTurnFB} waitingMsg={isBotTurnFB ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
        highlight={possession === turn ? undefined : [25]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily:"Oswald,sans-serif" }}>Football Darts</h2>
          <p className="text-xs" style={{ color:"rgba(255,255,255,0.3)" }}>
            Hit Bull to win/steal possession · Any double = goal when in possession · Possession is kept until opponent hits Bull · First to {goalsToWin} wins
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => (
            <PlayerCard key={i} name={names[i]} score={goals[i]} scoreSuffix=" ⚽" turn={i===0} active={turn===i}
              sub={possessionLabel(i)} />
          ))}
        </div>
        {msg && <div className="text-center font-bold text-sm" style={{ color:"#ffd24a", fontFamily:"Oswald,sans-serif" }}>{msg}</div>}
        {isBotTurnFB
          ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
          : <TurnBanner name={names[turn]} turn={turn} msg={turnMsg()} />}
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo} disabled={isBotTurnFB}
          highlightSegments={possession === turn ? undefined : [25]} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Golf Darts Scorer ──────────────────────────────────────────────────────────
export function GolfScorer({ p1Name, p2Name, holes = 9, botConfig, onWin, onAbandon, onPracticeStats, onTurnChanged, newScoringUI }: {
  p1Name: string; p2Name: string; holes?: number;
  botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  onTurnChanged?: (t: 0|1) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const [hole, setHole]             = useSnapState("GolfScorer.hole", 1);
  const [half, setHalf]             = useSnapState<0|1>("GolfScorer.half", 0);
  const [totalScores, setTotal]     = useSnapState<[number,number]>("GolfScorer.totalScores", [0,0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("GolfScorer.visitDarts", []);
  const names = [p1Name, p2Name];

  const nextHalf = useCallback((addedScore: number) => {
    setTotal(prev => {
      const n: [number,number] = [...prev] as [number,number];
      n[half] += addedScore;
      if (half === 1) {
        setHole(h => {
          if (h >= holes) {
            safeTimeout(() => {
              onPracticeStats?.({ sessionData: { mode:"golf", strokes:[...n] } });
              onWin(n[0] <= n[1] ? 0 : 1, `${n[0]} vs ${n[1]} strokes`);
            }, 300);
            return h;
          }
          return h + 1;
        });
        setHalf(0); onTurnChanged?.(0);
      } else {
        setHalf(1); onTurnChanged?.(1);
      }
      return n;
    });
  }, [half, holes, onWin, onPracticeStats, onTurnChanged]);

  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    if (dart.segment === hole) {
      setVisitDarts([]);
      nextHalf(nv.length);
      return;
    }
    setVisitDarts(nv);
    if (nv.length === 3) {
      setVisitDarts([]);
      nextHalf(4);
    }
  }, [visitDarts, hole, nextHalf]);

  const handleDartRefGolf = useRef(handleDart);
  useEffect(() => { handleDartRefGolf.current = handleDart; });
  const isBotTurnGolf = !!botConfig && half === 1;
  useEffect(() => {
    if (!botConfig || half !== 1) return;
    const [d1, d2, d3] = botGolfVisit(hole, botConfig);
    const t1 = safeTimeout(() => handleDartRefGolf.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefGolf.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefGolf.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [half, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Golf Darts" sub={`Hole ${hole} of ${holes}`}
        rules="Each hole's number is the target. Your score for the hole is the dart you hit it with (1, 2 or 3); miss all three and it's 4. Lowest total after the last hole wins."
        names={[p1Name, p2Name]} turn={half}
        cards={[0, 1].map(i => ({ score: totalScores[i], unit: "strokes", line: { label: "Hole", value: `${hole}/${holes}` }, stats: [{ label: "Par", value: hole }, { label: "Lowest wins", value: "" }] })) as [any, any]}
        targets={[hole]}
        panel={<TargetChips items={Array.from({ length: holes }, (_, k) => String(k + 1))} current={hole - 1} />}
        note={`Hit ${hole} · fewer darts is better`}
        visitDarts={visitDarts} disabled={isBotTurnGolf} waitingMsg={isBotTurnGolf ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={[hole]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily:"Oswald,sans-serif" }}>Golf Darts</h2>
          <p style={{ color:"#ffd24a", fontFamily:"Oswald,sans-serif" }}>Hole {hole}/{holes} — Target: {hole}</p>
          <p className="text-xs" style={{ color:"rgba(255,255,255,0.3)" }}>Hit target in fewest darts. Miss all 3 = 4 strokes. LOWEST score wins.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={totalScores[i]} scoreSuffix=" ⛳" turn={i===0} active={half===i} />)}
        </div>
        {isBotTurnGolf
          ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
          : <TurnBanner name={names[half]} turn={half} msg={`— hit ${hole} (fewer darts = better)`} />}
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={half} visitDartCount={visitDarts.length} onDart={handleDart}
          onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
          highlightSegments={[hole]}
          disabled={isBotTurnGolf} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Nearest Bull Scorer ────────────────────────────────────────────────────────
export function NearestBullScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig; newScoringUI?: boolean;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
}) {
  const safeTimeout = useSafeTimeout();
  const [phase,   setPhase]   = useSnapState<"throwing"|"declare">("NearestBullScorer.phase", "throwing");
  const [thrown,  setThrown]  = useSnapState<[boolean,boolean]>("NearestBullScorer.thrown", [false,false]);
  const [p1Score, setP1Score] = useSnapState<number|null>("NearestBullScorer.p1Score", null);
  const [botScore,setBotScore]= useSnapState<number|null>("NearestBullScorer.botScore", null);
  const names = [p1Name, p2Name];

  const computeBotScore = (acc: number): number => {
    const r = Math.random();
    if (r > acc * 0.9)  return 0;
    if (r < acc * 0.35) return 50;
    return 25;
  };

  const handleP1Pick = (score: number) => {
    if (p1Score !== null) return;
    setP1Score(score);
    safeTimeout(() => {
      const bs = computeBotScore(botConfig!.hitAcc);
      setBotScore(bs);
      safeTimeout(() => onWin(score >= bs ? 0 : 1, `${score} vs ${bs}`), 1800);
    }, 900);
  };

  if (newScoringUI) {
    const pickScore = (v: number | null) => v === null ? "–" : v === 50 ? "Bull 50" : v === 25 ? "Outer 25" : "Miss";
    const human = !botConfig;
    const nbPad = human ? (phase === "throwing" ? (
      <>
        <div className="mx-note">Each player throws three darts. Tap when you've thrown.</div>
        <div className="mp-winners">{[0, 1].map(i => (
          <button key={i} className={thrown[i] ? "on" : ""} onClick={() => { if (!thrown[i]) setThrown(p => { const n = [...p] as [boolean, boolean]; n[i] = true; return n; }); }}>
            <span>{names[i]}</span><small>{thrown[i] ? "✓ Thrown" : "Tap when thrown"}</small>
          </button>))}</div>
        {thrown[0] && thrown[1] && <button className="mp-next" style={{ marginTop: 10, width: "100%" }} onClick={() => setPhase("declare")}>Declare winner</button>}
      </>
    ) : (
      <>
        <div className="mx-note">Look at the board — who is closest?</div>
        <div className="mp-winners">{[0, 1].map(i => <button key={i} onClick={() => onWin(i as 0 | 1, "Nearest the Bull")}><span>{names[i]}</span><small>Tap — they were closest</small></button>)}</div>
      </>
    )) : (
      <>
        <div className="mx-note">{p1Score === null ? "Your closest dart to the bull" : botScore === null ? `${p2Name} throwing…` : "Result"}</div>
        {p1Score === null && <div className="mc-pad mp-tpad" style={{ gridTemplateColumns: "1fr" }}>
          <button className="bull" onClick={() => handleP1Pick(50)}><span>Bull · 50</span></button>
          <button onClick={() => handleP1Pick(25)}><span>Outer bull · 25</span></button>
          <button className="miss" onClick={() => handleP1Pick(0)}>Miss</button>
        </div>}
      </>
    );
    return (
      <ModernParty
        heading="Nearest the Bull" sub="Closest dart wins"
        names={[p1Name, p2Name]} turn={0}
        cards={[{ score: human ? (thrown[0] ? "✓" : "–") : pickScore(p1Score), line: { label: "Status", value: human ? (thrown[0] ? "Thrown" : "To throw") : p1Score === null ? "To throw" : "Thrown" }, stats: [{ label: "Darts", value: 3 }, { label: "Aim", value: "Bull" }] },
               { score: human ? (thrown[1] ? "✓" : "–") : pickScore(botScore), line: { label: "Status", value: human ? (thrown[1] ? "Thrown" : "To throw") : botScore === null ? "Waiting" : "Thrown" }, stats: [{ label: "Darts", value: 3 }, { label: "Aim", value: "Bull" }] }]}
        visitDarts={[]} onDart={() => {}} onMiss={() => {}} onUndo={() => {}}
        onAbandon={onAbandon}
        customPad={nbPad}
      />
    );
  }

  // ── Human vs Human ───────────────────────────────────────────────────────────
  if (!botConfig) {
    return (
      <div className="max-w-lg mx-auto space-y-5">
        <div className="pdc-divider" />
        <div className="text-center">
          <Target className="w-12 h-12 mx-auto mb-2" style={{ color: "#ffd24a" }} />
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Nearest the Bull</h2>
          <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>Each player throws 3 darts. Closest dart to Bull wins.</p>
        </div>
        {phase === "throwing" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              {[0,1].map(i => (
                <button key={i}
                  onClick={() => { if (!thrown[i]) { setThrown(p=>{const n=[...p] as [boolean,boolean]; n[i]=true; return n;}); } }}
                  className="mc-card active:scale-[.97]"
                  style={{ padding:"1.6rem 1rem", cursor: thrown[i]?"default":"pointer", textAlign:"center", fontFamily:"Oswald,sans-serif",
                    ...(thrown[i] ? { borderColor:P_COLOR(i), boxShadow:`0 0 22px ${P_COLOR(i)}40` } : {}) }}>
                  <Target className="w-7 h-7 mx-auto mb-2" style={{ color: thrown[i] ? P_COLOR(i) : "rgba(255,255,255,.35)" }} />
                  <div className="font-bold text-xl uppercase tracking-wide" style={{ color:"#fff" }}>{names[i]}</div>
                  <div className="text-[11px] mt-1.5 uppercase tracking-[.14em]" style={{ color: thrown[i] ? P_COLOR(i) : "rgba(255,255,255,.45)" }}>{thrown[i]?"✓ Thrown":"Tap when thrown"}</div>
                </button>
              ))}
            </div>
            {thrown[0] && thrown[1] && (
              <button onClick={() => setPhase("declare")}
                className="w-full h-12 font-bold uppercase tracking-widest rounded-xl"
                style={{ background:"#ff005c", color:"#fff", border:"none", fontFamily:"Oswald,sans-serif", cursor:"pointer" }}>
                Declare Winner →
              </button>
            )}
          </>
        ) : (
          <>
            <p className="text-center text-sm" style={{ color:"rgba(255,255,255,0.5)", fontFamily:"Oswald,sans-serif" }}>Look at the board — who is closest?</p>
            <div className="grid grid-cols-2 gap-4">
              {[0,1].map(i => (
                <button key={i} onClick={() => onWin(i as 0|1, "Nearest the Bull")}
                  className="mc-card active:scale-[.97]"
                  style={{ padding:"2rem 1rem", cursor:"pointer", textAlign:"center", borderColor:`${P_COLOR(i)}88`, boxShadow:`0 0 20px ${P_COLOR(i)}30`, color:P_COLOR(i), fontFamily:"Oswald,sans-serif" }}>
                  <Trophy className="w-8 h-8 mx-auto mb-2" />
                  <div className="font-bold text-xl uppercase tracking-wide" style={{ color:"#fff" }}>{names[i]}</div>
                  <div className="text-xs mt-1 opacity-60">Tap — they were closest</div>
                </button>
              ))}
            </div>
          </>
        )}
        <AbandonBtn onAbandon={onAbandon} />
      </div>
    );
  }

  // ── Bot mode ─────────────────────────────────────────────────────────────────
  const ScoreLabel = ({ score }: { score: number|null }) => {
    if (score === null) return <span className="animate-pulse" style={{ color:"rgba(255,255,255,0.25)", fontFamily:"Oswald,sans-serif" }}>throwing…</span>;
    if (score === 50)   return <span style={{ color:"#ff005c", fontFamily:"Oswald,sans-serif", fontWeight:900 }}>BULL · 50</span>;
    if (score === 25)   return <span style={{ color:"#ffd24a", fontFamily:"Oswald,sans-serif", fontWeight:900 }}>OUTER · 25</span>;
    return <span style={{ color:"rgba(255,255,255,0.3)", fontFamily:"Oswald,sans-serif" }}>MISS · 0</span>;
  };

  return (
    <div className="max-w-lg mx-auto space-y-5">
      <div className="pdc-divider" />
      <div className="text-center">
        <Target className="w-12 h-12 mx-auto mb-2" style={{ color: "#ffd24a" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Nearest the Bull</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>Pick your closest dart — bot throws automatically.</p>
      </div>
      {p1Score !== null && (
        <div className="pdc-card overflow-hidden">
          {[{ label: p1Name, score: p1Score }, { label: p2Name, score: botScore }].map((row, i) => {
            const isWinner = p1Score !== null && botScore !== null && (i === 0 ? p1Score >= botScore : botScore > p1Score);
            return (
              <div key={i} className="flex items-center gap-3 px-4 py-3" style={{ background: isWinner?"rgba(34,197,94,0.07)":undefined, borderBottom: i===0?"1px solid rgba(255,255,255,0.06)":undefined }}>
                <span className="text-xs font-black w-16 shrink-0" style={{ fontFamily:"Oswald,sans-serif", color:P_COLOR(i as 0|1) }}>{row.label.toUpperCase()}</span>
                <span className="flex-1 text-right text-sm"><ScoreLabel score={row.score} /></span>
                {isWinner && <span className="text-xs font-black ml-2" style={{ color:"#22c55e", fontFamily:"Oswald,sans-serif", fontSize:"0.55rem" }}>WIN</span>}
              </div>
            );
          })}
        </div>
      )}
      {p1Score === null && (
        <div className="space-y-2">
          <p className="text-xs text-center" style={{ color:"rgba(255,255,255,0.4)", fontFamily:"Oswald,sans-serif" }}>Your closest dart to Bull:</p>
          {([
            { score:50, label:"🎯 Inner Bull", sub:"50", col:"#ff005c",               border:"rgba(255,0,92,0.4)",    bg:"rgba(255,0,92,0.1)"    },
            { score:25, label:"⭕ Outer Bull", sub:"25", col:"#ffd24a",               border:"rgba(255,210,74,0.3)",  bg:"rgba(255,210,74,0.07)" },
            { score:0,  label:"✗ Miss",         sub:"",  col:"rgba(255,255,255,0.3)", border:"rgba(255,255,255,0.1)", bg:"rgba(255,255,255,0.03)"},
          ] as const).map(({ score, label, sub, col, border, bg }) => (
            <button key={score} onClick={() => handleP1Pick(score)}
              style={{ width:"100%", padding:"1rem", borderRadius:"0.875rem", fontFamily:"Oswald,sans-serif", fontWeight:900, fontSize:"0.875rem", textTransform:"uppercase", letterSpacing:"0.14em", background:bg, border:`2px solid ${border}`, color:col, cursor:"pointer" }}>
              {label}{sub && <span style={{ color:"rgba(255,255,255,0.3)", fontWeight:400, marginLeft:"0.5rem" }}>{sub}</span>}
            </button>
          ))}
        </div>
      )}
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Manual Scorer ──────────────────────────────────────────────────────────────
export function ManualScorer({ p1Name, p2Name, gameName, rules, onWin, onAbandon, newScoringUI }: {
  p1Name: string; p2Name: string; gameName: string; rules?: string;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  newScoringUI?: boolean;
}) {
  if (newScoringUI) {
    return (
      <ModernParty
        heading={gameName} sub="Declare the winner"
        names={[p1Name, p2Name]} turn={0}
        cards={[{ score: "–" }, { score: "–" }]}
        visitDarts={[]} onDart={() => {}} onMiss={() => {}} onUndo={() => {}}
        onAbandon={onAbandon}
        customPad={<><div className="mx-note">{rules ?? "Play your game, then tap who won."}</div>
          <div className="mp-winners">{[0, 1].map(i => <button key={i} onClick={() => onWin(i as 0 | 1)}><span>{i === 0 ? p1Name : p2Name}</span><small>Tap — they won</small></button>)}</div></>}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-5">
      <div className="pdc-divider" />
      <div className="text-center">
        <Crosshair className="w-10 h-10 mx-auto mb-2" style={{ color: "#a78bfa" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>{gameName}</h2>
        {rules && <p className="text-xs mt-2 px-4" style={{ color: "rgba(255,255,255,0.35)", lineHeight: 1.6 }}>{rules}</p>}
        <p className="text-sm mt-3" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
          Play your game — declare the winner when done
        </p>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {[0,1].map(i => (
          <button key={i} onClick={() => onWin(i as 0|1)}
            style={{
              padding:"3rem 1rem", borderRadius:"0.75rem", cursor:"pointer",
              background:`${P_COLOR(i)}12`, border:`2px solid ${P_COLOR(i)}40`,
              color: P_COLOR(i), fontFamily: "Oswald, sans-serif",
            }}>
            <Trophy className="w-8 h-8 mx-auto mb-2" />
            <div className="font-bold text-xl">{i===0?p1Name:p2Name}</div>
            <div className="text-xs mt-1 opacity-60">Tap — they won</div>
          </button>
        ))}
      </div>
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Pick a Double Scorer ─────────────────────────────────────────────────────────
// Each player calls ONE double at the start of the leg and must finish exactly
// on it — hitting a different double (even one that would otherwise check you
// out) doesn't count, so the whole leg has to be routed around your own call.
export function PickADoubleScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { startScore?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const startScore = config?.startScore ?? 301;
  const DOUBLE_OPTIONS = [...Array.from({ length: 20 }, (_, i) => ({ seg: i + 1 })), { seg: 25 }];

  const [called, setCalled] = useSnapState<[{ seg: number; mult: 2 } | null, { seg: number; mult: 2 } | null]>("PickADoubleScorer.called", [null, null]);
  const [callPhase, setCallPhase] = useSnapState<0 | 1 | null>("PickADoubleScorer.callPhase", 0);
  const [remaining, setRemaining] = useSnapState<[number, number]>("PickADoubleScorer.remaining", [startScore, startScore]);
  const [turn, setTurn] = useSnapState<0 | 1>("PickADoubleScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("PickADoubleScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const handleCall = (idx: 0 | 1, seg: number) => {
    setCalled(prev => { const n = [...prev] as typeof prev; n[idx] = { seg, mult: 2 }; return n; });
    setCallPhase(idx === 0 ? 1 : null);
  };

  const handleDart = (dart: Dart) => {
    if (callPhase !== null || visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    const myCalled = called[turn]!;
    const cur = remaining[turn];
    const tentative = cur - dart.value;
    if (tentative > 1) {
      setRemaining(prev => { const nr: [number,number] = [...prev] as [number,number]; nr[turn] = tentative; return nr; });
    } else if (tentative === 0) {
      const isCalledDouble = dart.segment === myCalled.seg && dart.multiplier === 2;
      if (isCalledDouble) {
        setRemaining(prev => { const nr: [number,number] = [...prev] as [number,number]; nr[turn] = 0; return nr; });
        safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "pick_a_double" } }); onWin(turn, `Checked out on the called double!`); }, 300);
      } else {
        setFlash(`Not ${names[turn]}'s called double — dart doesn't count!`);
        safeTimeout(() => setFlash(null), 1800);
      }
    } else {
      setFlash(tentative < 0 ? "Overshot — dart wasted!" : "Can't leave 1 — dart wasted!");
      safeTimeout(() => setFlash(null), 1500);
    }
    if (nv.length === 3) { setVisitDarts([]); const nt: 0|1 = turn===0?1:0; setTurn(nt); }
  };

  const handleDartRefPAD = useRef(handleDart);
  useEffect(() => { handleDartRefPAD.current = handleDart; });
  const isBotTurnPAD = !!botConfig && turn === 1 && callPhase === null;
  useEffect(() => {
    if (!botConfig || turn !== 1 || callPhase !== null) return;
    const myCalled = called[1];
    if (!myCalled) return;
    const [d1, d2, d3] = botPickADoubleVisit(remaining[1], myCalled.seg, myCalled.mult, botConfig);
    const t1 = safeTimeout(() => handleDartRefPAD.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefPAD.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefPAD.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig, callPhase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bot auto-calls its double instead of showing it a clickable picker.
  useEffect(() => {
    if (!botConfig || callPhase !== 1) return;
    const BOT_DOUBLES = [20, 16, 8, 10, 12, 14, 4, 6, 18, 2];
    const seg = BOT_DOUBLES[Math.floor(Math.random() * BOT_DOUBLES.length)];
    const t = safeTimeout(() => handleCall(1, seg), 900);
    return () => clearTimeout(t);
  }, [callPhase, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const dblLabel = (seg: number) => seg === 25 ? "DB" : `D${seg}`;
  const showPicker = callPhase !== null && !(botConfig && callPhase === 1);

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Pick a Double" sub={`${startScore} · finish on your called double`}
        names={[p1Name, p2Name]} turn={callPhase !== null ? callPhase : turn}
        cards={[0, 1].map(i => ({ score: remaining[i], line: { label: "Double", value: called[i] ? dblLabel(called[i]!.seg) : "not called" }, stats: [{ label: "From", value: startScore }, { label: "Visit", value: i === turn ? visitDarts.reduce((t, d) => t + d.value, 0) : "–" }] })) as [any, any]}
        note={flash ?? (callPhase !== null ? `${names[callPhase]}, call your double` : `Finish on ${dblLabel(called[turn]!.seg)}`)}
        visitDarts={visitDarts} disabled={isBotTurnPAD} waitingMsg={isBotTurnPAD ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={callPhase === null && remaining[turn] === (called[turn]!.seg === 25 ? 50 : called[turn]!.seg * 2) ? [called[turn]!.seg] : undefined}
        onAbandon={onAbandon}
        customPad={callPhase !== null ? (showPicker
          ? <><div className="mx-note">You must finish this leg on the double you call</div>
              <div className="mx-grid mp-pick">{DOUBLE_OPTIONS.map(opt => <button key={opt.seg} onClick={() => handleCall(callPhase, opt.seg)}><span>{dblLabel(opt.seg)}</span></button>)}</div></>
          : <div className="mx-note">{p2Name} is calling a double…</div>) : undefined}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      {callPhase !== null ? (
        showPicker ? (
          <>
            <div className="text-center">
              <Crosshair className="w-8 h-8 mx-auto mb-2" style={{ color: P_COLOR(callPhase) }} />
              <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>{names[callPhase]}, call your double</h2>
              <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>You must finish THIS leg on this double — no other checkout counts</p>
            </div>
            <SectionCard>
              <div className="grid grid-cols-5 gap-1.5">
                {DOUBLE_OPTIONS.map(opt => (
                  <button key={opt.seg} onClick={() => handleCall(callPhase, opt.seg)}
                    style={{ padding: "0.7rem 0", borderRadius: "0.5rem", border: "1.5px solid rgba(255,255,255,0.12)",
                      background: "rgba(255,255,255,0.04)", color: "#fff", fontFamily: "Oswald, sans-serif", fontWeight: 800, fontSize: "0.9rem", cursor: "pointer" }}>
                    {dblLabel(opt.seg)}
                  </button>
                ))}
              </div>
            </SectionCard>
            <AbandonBtn onAbandon={onAbandon} />
          </>
        ) : (
          <div className="text-center py-10">
            <Crosshair className="w-8 h-8 mx-auto mb-2" style={{ color: P_COLOR(1) }} />
            <p style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.5)" }}>CPU is calling its double…</p>
          </div>
        )
      ) : (
        <>
          <div className="text-center">
            <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Pick a Double</h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[0,1].map(i => (
              <PlayerCard key={i} name={names[i]} score={remaining[i]} turn={i===0} active={turn===i} sub={`Must finish on ${dblLabel(called[i]!.seg)}`} />
            ))}
          </div>
          {flash && <BustBanner msg={flash} />}
          {isBotTurnPAD ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
            : <TurnBanner name={names[turn]} turn={turn} msg={`— needs ${dblLabel(called[turn]!.seg)} to finish`} />}
          <VisitDarts darts={visitDarts} />
          <DartInputBoard seat={callPhase !== null ? callPhase : turn} visitDartCount={visitDarts.length} onDart={handleDart}
            onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
            onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
            highlightSegments={remaining[turn] === (called[turn]!.seg===25?50:called[turn]!.seg*2) ? [called[turn]!.seg] : undefined}
            disabled={isBotTurnPAD} />
          <AbandonBtn onAbandon={onAbandon} />
        </>
      )}
    </div>
  );
}

// ── Legs Scorer ───────────────────────────────────────────────────────────────
// Standard double-out X01, but the winner of each leg picks the NEXT leg's
// starting score (clamped to the configured range) instead of it being fixed.
export function LegsScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { minScore?: number; maxScore?: number; legsToWin?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const minScore = config?.minScore ?? 101;
  const maxScore = config?.maxScore ?? 501;
  const legsToWin = config?.legsToWin ?? 3;
  const defaultPick = Math.min(maxScore, Math.max(minScore, 301));

  const [legWins, setLegWins] = useSnapState<[number, number]>("LegsScorer.legWins", [0, 0]);
  const [picker, setPicker] = useSnapState<0 | 1>("LegsScorer.picker", 0);
  const [phase, setPhase] = useSnapState<"picking" | "playing">("LegsScorer.phase", "picking");
  const [pickedScore, setPickedScore] = useSnapState("LegsScorer.pickedScore", defaultPick);
  const [remaining, setRemaining] = useSnapState<[number, number]>("LegsScorer.remaining", [defaultPick, defaultPick]);
  const [turn, setTurn] = useSnapState<0 | 1>("LegsScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("LegsScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const startLeg = (score: number) => {
    setPickedScore(score);
    setRemaining([score, score]);
    setTurn(0);
    setPhase("playing");
  };

  const handleDart = (dart: Dart) => {
    if (phase !== "playing" || visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    const cur = remaining[turn];
    const tentative = cur - dart.value;
    if (tentative === 0 && dart.multiplier === 2) {
      setRemaining(prev => { const nr: [number,number] = [...prev] as [number,number]; nr[turn] = 0; return nr; });
      setFlash(`${names[turn]} takes the leg!`);
      safeTimeout(() => setFlash(null), 1800);
      setLegWins(prev => {
        const nl: [number,number] = [...prev] as [number,number];
        nl[turn]++;
        if (nl[turn] >= legsToWin) {
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "legs" } }); onWin(turn, `Won ${nl[turn]} legs to ${nl[turn===0?1:0]}`); }, 900);
        } else {
          safeTimeout(() => { setPicker(turn); setPhase("picking"); }, 900);
        }
        return nl;
      });
    } else if (tentative > 1) {
      setRemaining(prev => { const nr: [number,number] = [...prev] as [number,number]; nr[turn] = tentative; return nr; });
    } else {
      setFlash(tentative === 0 ? "Not a double — doesn't count!" : "Bust — dart wasted!");
      safeTimeout(() => setFlash(null), 1500);
    }
    if (nv.length === 3) { setVisitDarts([]); const nt: 0|1 = turn===0?1:0; setTurn(nt); }
  };

  const handleDartRefLegs = useRef(handleDart);
  useEffect(() => { handleDartRefLegs.current = handleDart; });
  const isBotTurnLegs = !!botConfig && turn === 1 && phase === "playing";
  useEffect(() => {
    if (!botConfig || turn !== 1 || phase !== "playing") return;
    const [d1, d2, d3] = botX01Visit(remaining[1], true, botConfig);
    const t1 = safeTimeout(() => handleDartRefLegs.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefLegs.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefLegs.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!botConfig || picker !== 1 || phase !== "picking") return;
    const t = safeTimeout(() => startLeg(defaultPick), 900);
    return () => clearTimeout(t);
  }, [picker, phase, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Legs" sub={`First to ${legsToWin} legs`}
        names={[p1Name, p2Name]} turn={phase === "picking" ? picker : turn}
        cards={[0, 1].map(i => ({ score: phase === "picking" ? legWins[i] : remaining[i], unit: phase === "picking" ? "legs" : undefined, badge: `${legWins[i]} ${legWins[i] === 1 ? "leg" : "legs"}`, line: { label: "Leg from", value: pickedScore }, stats: [{ label: "Legs", value: `${legWins[i]}/${legsToWin}` }, { label: "Visit", value: phase === "playing" && i === turn ? visitDarts.reduce((t, d) => t + d.value, 0) : "–" }] })) as [any, any]}
        note={flash ?? (phase === "picking" ? `${names[picker]} picks the start score` : "Check out on a double")}
        visitDarts={visitDarts} disabled={isBotTurnLegs} waitingMsg={isBotTurnLegs ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
        customPad={phase === "picking" ? (
          <div className="mp-legs">
            <b>{pickedScore}</b>
            <input type="range" min={minScore} max={maxScore} value={pickedScore} onChange={e => setPickedScore(Number(e.target.value))} />
            <div className="mx-quick">{[101, 170, 201, 301, 501].filter(v => v >= minScore && v <= maxScore).map(v => <button key={v} className={pickedScore === v ? "gold" : ""} onClick={() => setPickedScore(v)}><span>{v}</span></button>)}</div>
            <button className="mp-next" onClick={() => startLeg(pickedScore)}>Start leg at {pickedScore}</button>
          </div>) : undefined}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      {phase === "picking" ? (
        <>
          <div className="text-center">
            <Dices className="w-8 h-8 mx-auto mb-2" style={{ color: P_COLOR(picker) }} />
            <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>{names[picker]} picks the next leg</h2>
            <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Choose a starting score between {minScore} and {maxScore}</p>
          </div>
          <SectionCard>
            <div className="text-center font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "3rem", color: P_COLOR(picker) }}>{pickedScore}</div>
            <input type="range" min={minScore} max={maxScore} value={pickedScore}
              onChange={e => setPickedScore(Number(e.target.value))}
              style={{ width: "100%", marginTop: "0.5rem" }} />
            <div className="flex gap-1.5 flex-wrap justify-center mt-3">
              {[101,170,201,301,501].filter(v => v >= minScore && v <= maxScore).map(v => (
                <button key={v} onClick={() => setPickedScore(v)}
                  style={{ padding: "0.4rem 0.8rem", borderRadius: "0.4rem", fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "0.8rem",
                    border: pickedScore===v ? "1.5px solid #ffd24a" : "1px solid rgba(255,255,255,0.12)",
                    background: pickedScore===v ? "rgba(255,210,74,0.12)" : "rgba(255,255,255,0.04)",
                    color: pickedScore===v ? "#ffd24a" : "rgba(255,255,255,0.5)", cursor: "pointer" }}>
                  {v}
                </button>
              ))}
            </div>
            <button onClick={() => startLeg(pickedScore)}
              className="w-full mt-3" style={{ padding: "0.75rem", borderRadius: "0.5rem", fontFamily: "Oswald, sans-serif", fontWeight: 800,
                border: `1.5px solid ${P_COLOR(picker)}66`, background: `${P_COLOR(picker)}18`, color: P_COLOR(picker), cursor: "pointer" }}>
              Start Leg at {pickedScore}
            </button>
          </SectionCard>
          <AbandonBtn onAbandon={onAbandon} />
        </>
      ) : (
        <>
          <div className="text-center">
            <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Legs — First to {legsToWin}</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs text-center" style={{ fontFamily: "Oswald, sans-serif" }}>
            {[0,1].map(i => <div key={i} style={{ color: P_COLOR(i) }}>{names[i]}: {legWins[i]} 🏆</div>)}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={remaining[i]} turn={i===0} active={turn===i} sub={`Leg started at ${pickedScore}`} />)}
          </div>
          {flash && <BustBanner msg={flash} />}
          {isBotTurnLegs ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" /> : <TurnBanner name={names[turn]} turn={turn} />}
          <VisitDarts darts={visitDarts} />
          <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
            onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
            onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
            disabled={isBotTurnLegs} />
          <AbandonBtn onAbandon={onAbandon} />
        </>
      )}
    </div>
  );
}

// ── Noughts & Crosses Scorer ───────────────────────────────────────────────────
const NC_LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
export function NoughtsCrossesScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const [cells, setCells] = useSnapState<(0|1|null)[]>("NoughtsCrossesScorer.cells", Array(9).fill(null));
  const [turn, setTurn] = useSnapState<0 | 1>("NoughtsCrossesScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("NoughtsCrossesScorer.visitDarts", []);

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dart.segment >= 1 && dart.segment <= 9) {
      setCells(prev => {
        if (prev[dart.segment - 1] !== null) return prev;
        const nc = [...prev];
        nc[dart.segment - 1] = turn;
        for (const line of NC_LINES) {
          if (line.every(i => nc[i] === turn)) {
            safeTimeout(() => onWin(turn, "Three in a row!"), 300);
            return nc;
          }
        }
        if (nc.every(c => c !== null)) {
          const count0 = nc.filter(c => c === 0).length;
          safeTimeout(() => onWin(count0 > 4 ? 0 : 1, "Board full — most cells claimed"), 300);
        }
        return nc;
      });
    }
    if (nv.length === 3) { setVisitDarts([]); const nt: 0|1 = turn===0?1:0; setTurn(nt); }
  };

  const handleDartRefNC = useRef(handleDart);
  useEffect(() => { handleDartRefNC.current = handleDart; });
  const isBotTurnNC = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const t1 = safeTimeout(() => handleDartRefNC.current(botNoughtsCrossesDart(cells, 1, botConfig)), 700);
    const t2 = safeTimeout(() => handleDartRefNC.current(botNoughtsCrossesDart(cells, 1, botConfig)), 1400);
    const t3 = safeTimeout(() => handleDartRefNC.current(botNoughtsCrossesDart(cells, 1, botConfig)), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Noughts & Crosses" sub="Three in a row"
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: i === 0 ? "✕" : "○", line: { label: "Squares", value: cells.filter(c => c === i).length }, stats: [{ label: "Open", value: cells.filter(c => c === null).length }, { label: "Plays", value: i === 0 ? "Crosses" : "Noughts" }] })) as [any, any]}
        panel={<div className="mp-ttt">{cells.map((c, i) => <span key={i} className={c === null ? "" : c === 0 ? "x" : "o"}>{c === null ? i + 1 : c === 0 ? "✕" : "○"}</span>)}</div>}
        note="Hit an open number 1–9"
        visitDarts={visitDarts} disabled={isBotTurnNC} waitingMsg={isBotTurnNC ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        targets={cells.map((c, i) => c === null ? i + 1 : null).filter((x): x is number => x !== null)}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Grid3X3 className="w-8 h-8 mx-auto mb-2" style={{ color: "#ffd24a" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Noughts &amp; Crosses</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Hit numbers 1–9 to claim a square — three in a row wins</p>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs text-center" style={{ fontFamily: "Oswald, sans-serif" }}>
        <div style={{ color: P_COLOR(0) }}>{names[0]}: ✕</div>
        <div style={{ color: P_COLOR(1) }}>{names[1]}: ○</div>
      </div>
      <SectionCard>
        <div className="grid grid-cols-3 gap-2" style={{ maxWidth: "260px", margin: "0 auto" }}>
          {cells.map((c, i) => (
            <div key={i} style={{
              aspectRatio: "1", display: "flex", alignItems: "center", justifyContent: "center",
              borderRadius: "0.6rem", fontFamily: "Oswald, sans-serif", fontWeight: 900, fontSize: "1.8rem",
              border: c === null ? "1.5px solid rgba(255,255,255,0.12)" : `1.5px solid ${P_COLOR(c)}66`,
              background: c === null ? "rgba(255,255,255,0.03)" : `${P_COLOR(c)}14`,
              color: c === null ? "rgba(255,255,255,0.25)" : P_COLOR(c),
            }}>
              {c === null ? i + 1 : c === 0 ? "✕" : "○"}
            </div>
          ))}
        </div>
      </SectionCard>
      {isBotTurnNC ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg="— hit an open number 1–9" />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        activeSegments={[1,2,3,4,5,6,7,8,9]}
        highlightSegments={cells.map((c,i) => c===null ? i+1 : null).filter((x): x is number => x!==null)}
        disabled={isBotTurnNC} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Checkout Challenge Scorer ──────────────────────────────────────────────────
// Every visit is a fresh, independent attempt at the same starting score — you
// only win by actually checking it out inside one visit, not by accumulating.
export function CheckoutChallengeScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { startScore?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const startScore = config?.startScore ?? 170;
  const [remaining, setRemaining] = useSnapState<[number, number]>("CheckoutChallengeScorer.remaining", [startScore, startScore]);
  const [attempts, setAttempts] = useSnapState<[number, number]>("CheckoutChallengeScorer.attempts", [0, 0]);
  const [turn, setTurn] = useSnapState<0 | 1>("CheckoutChallengeScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("CheckoutChallengeScorer.visitDarts", []);

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    const cur = remaining[turn];
    const tentative = cur - dart.value;
    let finished = false;
    if (tentative === 0 && dart.multiplier === 2) {
      finished = true;
      setRemaining(prev => { const nr: [number,number] = [...prev] as [number,number]; nr[turn] = 0; return nr; });
    } else if (tentative > 1) {
      setRemaining(prev => { const nr: [number,number] = [...prev] as [number,number]; nr[turn] = tentative; return nr; });
    }
    if (finished) {
      safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "checkout_challenge" } }); onWin(turn, `Checked out ${startScore} in one visit!`); }, 300);
      return;
    }
    if (nv.length === 3) {
      setVisitDarts([]);
      setAttempts(prev => { const na: [number,number] = [...prev] as [number,number]; na[turn]++; return na; });
      setRemaining(prev => { const nr: [number,number] = [...prev] as [number,number]; nr[turn] = startScore; return nr; });
      const nt: 0|1 = turn===0?1:0; setTurn(nt);
    }
  };

  const handleDartRefCC = useRef(handleDart);
  useEffect(() => { handleDartRefCC.current = handleDart; });
  const isBotTurnCC = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botX01Visit(startScore, true, botConfig);
    const t1 = safeTimeout(() => handleDartRefCC.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefCC.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefCC.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const suggested = CHECKOUTS[startScore];

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Checkout Challenge" sub={`${startScore} every visit`}
        rules={`Every visit starts from a fresh ${startScore}. Check it out in one visit, finishing on a double, to win.`}
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: remaining[i], line: { label: "Checkout", value: i === turn && suggested ? suggested : "–" }, stats: [{ label: "Attempt", value: attempts[i] + 1 }, { label: "From", value: startScore }] })) as [any, any]}
        note={suggested ? `Checkout: ${suggested}` : "Check out to win"}
        visitDarts={visitDarts} disabled={isBotTurnCC} waitingMsg={isBotTurnCC ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Target className="w-8 h-8 mx-auto mb-2" style={{ color: "#38bdf8" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Checkout Challenge</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Fresh {startScore} every visit — check out in ONE visit to win. Honour the double!</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={remaining[i]} turn={i===0} active={turn===i} sub={`Attempt #${attempts[i]+1}`} />)}
      </div>
      {suggested && <CheckoutBar checkout={suggested} playerName={names[turn]} playerIdx={turn} />}
      {isBotTurnCC ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" /> : <TurnBanner name={names[turn]} turn={turn} msg="— check out to win!" />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        disabled={isBotTurnCC} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Fives Scorer ────────────────────────────────────────────────────────────────
export function FivesScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { target?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const target = config?.target ?? 51;
  const [scores, setScores] = useSnapState<[number, number]>("FivesScorer.scores", [0, 0]);
  const [turn, setTurn] = useSnapState<0 | 1>("FivesScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("FivesScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const cum = nv.reduce((s,d) => s+d.value, 0);
      const isMultiple = cum > 0 && cum % 5 === 0;
      setScores(prev => {
        const ns: [number,number] = [...prev] as [number,number];
        if (isMultiple) {
          ns[turn] += cum;
          if (ns[turn] >= target) {
            safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "fives" } }); onWin(turn, `Reached ${ns[turn]}!`); }, 300);
          }
        }
        return ns;
      });
      setFlash(isMultiple ? `✓ ${cum} — multiple of 5, it counts!` : `✗ ${cum} — not a multiple of 5, scores ZERO`);
      safeTimeout(() => setFlash(null), 1800);
      setVisitDarts([]);
      setTurn(t => t===0?1:0);
    }
  };

  const handleDartRefFv = useRef(handleDart);
  useEffect(() => { handleDartRefFv.current = handleDart; });
  const isBotTurnFv = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botFivesVisit(botConfig);
    const t1 = safeTimeout(() => handleDartRefFv.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefFv.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefFv.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const liveTotal = visitDarts.reduce((s,d) => s+d.value, 0);
  const liveOK = visitDarts.length > 0 && liveTotal % 5 === 0;

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Fives" sub={`Race to ${target}`}
        rules="Each visit counts only if its total is a multiple of 5; then you score total ÷ 5. First to the target wins."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: scores[i], unit: `/${target}`, line: { label: "To go", value: target - scores[i] }, stats: [{ label: "Visit", value: i === turn ? liveTotal : "–" }, { label: "Fives", value: i === turn && liveTotal % 5 === 0 ? liveTotal / 5 : "–" }] })) as [any, any]}
        note={flash || (visitDarts.length ? (liveOK ? `${liveTotal} · a multiple of 5` : `${liveTotal} · not a multiple of 5 yet`) : "Score a multiple of 5")}
        noteTone={flash && !flash.startsWith("✓") ? "bust" : "gold"}
        visitDarts={visitDarts} disabled={isBotTurnFv} waitingMsg={isBotTurnFv ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Fives — Race to {target}</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Each visit must total a multiple of 5, or it scores nothing</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={scores[i]} scoreSuffix={`/${target}`} turn={i===0} active={turn===i} />)}
      </div>
      {visitDarts.length > 0 && (
        <div className="text-center text-sm font-bold" style={{ fontFamily: "Oswald, sans-serif", color: liveOK ? "#22c55e" : "#ff6b6b" }}>
          This visit: {liveTotal} {liveOK ? "✓ multiple of 5" : "— not a multiple of 5 yet"}
        </div>
      )}
      {flash && <div className="text-center font-bold text-sm" style={{ color: flash.startsWith("✓") ? "#22c55e" : "#ff005c", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnFv ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" /> : <TurnBanner name={names[turn]} turn={turn} msg="— score a multiple of 5!" />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        disabled={isBotTurnFv} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Oche Roulette Scorer ────────────────────────────────────────────────────────
export function OcheRouletteScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { rounds?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const totalRounds = config?.rounds ?? 9;
  const pickTarget = () => { const pool = [...Array.from({length:20},(_,i)=>i+1), 25]; return pool[Math.floor(Math.random()*pool.length)]; };

  const [round, setRound] = useSnapState("OcheRouletteScorer.round", 1);
  const [target, setTarget] = useSnapState<number>("OcheRouletteScorer.target", () => pickTarget());
  const [scores, setScores] = useSnapState<[number, number]>("OcheRouletteScorer.scores", [0, 0]);
  const [turn, setTurn] = useSnapState<0 | 1>("OcheRouletteScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("OcheRouletteScorer.visitDarts", []);

  const advanceRound = (finalScores: [number, number]) => {
    if (round >= totalRounds && finalScores[0] !== finalScores[1]) {
      safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "oche_roulette" } }); onWin(finalScores[0] > finalScores[1] ? 0 : 1, `${finalScores[0]} vs ${finalScores[1]}`); }, 300);
      return;
    }
    setRound(r => r + 1);
    setTarget(pickTarget());
    setTurn(0);
  };

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dart.segment === target) {
      setScores(prev => { const ns: [number,number] = [...prev] as [number,number]; ns[turn] += dart.value; return ns; });
    }
    if (nv.length === 3) {
      setVisitDarts([]);
      if (turn === 0) { setTurn(1); }
      else { setScores(sc => { advanceRound(sc); return sc; }); }
    }
  };

  const handleDartRefOR = useRef(handleDart);
  useEffect(() => { handleDartRefOR.current = handleDart; });
  const isBotTurnOR = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botOcheRouletteVisit(target, botConfig);
    const t1 = safeTimeout(() => handleDartRefOR.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefOR.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefOR.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig, target]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Oche Roulette" sub={round > totalRounds ? "Sudden death" : `Round ${round} of ${totalRounds}`}
        rules="Each round spins a random target. Both players get three darts at it: hits score, misses score nothing. Highest total after the last round wins."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: scores[i], line: { label: "Target", value: target === 25 ? "Bull" : target }, stats: [{ label: "Round", value: round > totalRounds ? "SD" : `${round}/${totalRounds}` }, { label: "Lead", value: scores[i] - scores[i === 0 ? 1 : 0] }] })) as [any, any]}
        targets={[target]}
        panel={<div className="mp-big"><small>Tonight's target</small><b>{target === 25 ? "Bull" : target}</b></div>}
        note={`Aim at ${target === 25 ? "the bull" : target}`}
        visitDarts={visitDarts} disabled={isBotTurnOR} waitingMsg={isBotTurnOR ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={[target]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Shuffle className="w-8 h-8 mx-auto mb-2" style={{ color: "#c084fc" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Oche Roulette</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          {round > totalRounds ? "SUDDEN DEATH — tied, one more spin" : `Round ${round}/${totalRounds}`}
        </p>
      </div>
      <SectionCard>
        <div className="text-center">
          <div className="text-xs uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>Tonight's target</div>
          <div className="font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "3rem", lineHeight: 1, color: "#c084fc", textShadow: "0 0 20px rgba(192,132,252,0.5)" }}>
            {target === 25 ? "BULL" : target}
          </div>
          <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>Both players get 3 darts — hits score, misses score zero</div>
        </div>
      </SectionCard>
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={scores[i]} turn={i===0} active={turn===i} />)}
      </div>
      {isBotTurnOR ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={`— aim at ${target === 25 ? "Bull" : target}`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={[target]}
        disabled={isBotTurnOR} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── 180 Challenge Scorer ────────────────────────────────────────────────────────
export function OneEightyScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { attempts?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const maxAttempts = config?.attempts ?? 10;
  const [attempts, setAttempts] = useSnapState<[number, number]>("OneEightyScorer.attempts", [0, 0]);
  const [bestVisit, setBestVisit] = useSnapState<[number, number]>("OneEightyScorer.bestVisit", [0, 0]);
  const [turn, setTurn] = useSnapState<0 | 1>("OneEightyScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("OneEightyScorer.visitDarts", []);

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const isPerfect = nv.every(d => d.segment === 20 && d.multiplier === 3);
      const total = nv.reduce((s,d) => s+d.value, 0);
      if (isPerfect) {
        safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "one_eighty_challenge" } }); onWin(turn, "PERFECT 180!"); }, 300);
        setVisitDarts([]);
        return;
      }
      setBestVisit(prev => { const nb: [number,number] = [...prev] as [number,number]; nb[turn] = Math.max(nb[turn], total); return nb; });
      setAttempts(prev => {
        const na: [number,number] = [...prev] as [number,number];
        na[turn]++;
        if (na[0] >= maxAttempts && na[1] >= maxAttempts) {
          safeTimeout(() => {
            setBestVisit(bv => {
              onPracticeStats?.({ sessionData: { mode: "one_eighty_challenge" } });
              onWin(bv[0] >= bv[1] ? 0 : 1, `Nobody hit 180 — best visit ${bv[0]} vs ${bv[1]}`);
              return bv;
            });
          }, 300);
        }
        return na;
      });
      setVisitDarts([]);
      setTurn(t => t===0?1:0);
    }
  };

  const handleDartRefOE = useRef(handleDart);
  useEffect(() => { handleDartRefOE.current = handleDart; });
  const isBotTurnOE = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botOneEightyVisit(botConfig);
    const t1 = safeTimeout(() => handleDartRefOE.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefOE.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefOE.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="180 Challenge" sub="T20 · T20 · T20"
        rules="Take turns going for a perfect visit: three treble 20s. The first to hit 180 wins. If nobody does, the best visit wins."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: bestVisit[i], line: { label: "Attempts", value: `${attempts[i]}/${maxAttempts}` }, stats: [{ label: "Best", value: bestVisit[i] }, { label: "Left", value: maxAttempts - attempts[i] }] })) as [any, any]}
        targets={[20]} targetLabels={["20"]}
        note="Go for T20, T20, T20"
        visitDarts={visitDarts} disabled={isBotTurnOE} waitingMsg={isBotTurnOE ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={[20]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Dices className="w-8 h-8 mx-auto mb-2" style={{ color: "#ff6b9d" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>180 Challenge</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>T20 · T20 · T20 — first perfect visit wins</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={attempts[i]} scoreSuffix={`/${maxAttempts}`} turn={i===0} active={turn===i} sub={`Best visit: ${bestVisit[i]}`} />)}
      </div>
      <div className="flex gap-2 justify-center">
        {[0,1,2].map(i => {
          const d = visitDarts[i];
          const isT20 = !!d && d.segment===20 && d.multiplier===3;
          return (
            <div key={i} style={{
              width:"3.5rem", height:"3.5rem", borderRadius:"0.5rem", display:"flex", alignItems:"center", justifyContent:"center",
              fontFamily:"Oswald, sans-serif", fontWeight:900, fontSize:"1rem",
              border: d ? (isT20 ? "2px solid #22c55e" : "1.5px solid rgba(255,0,92,0.4)") : "1.5px dashed rgba(255,255,255,0.1)",
              background: d ? (isT20 ? "rgba(34,197,94,0.15)" : "rgba(255,0,92,0.08)") : "rgba(255,255,255,0.02)",
              color: d ? (isT20 ? "#22c55e" : "#ff005c") : "rgba(255,255,255,0.15)",
            }}>
              {d ? (isT20 ? "T20" : "✕") : "—"}
            </div>
          );
        })}
      </div>
      {isBotTurnOE ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" /> : <TurnBanner name={names[turn]} turn={turn} msg="— go for T20, T20, T20!" />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={[20]}
        disabled={isBotTurnOE} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Phase 2 — Party Batch 2 (venue/app-inspired party games)
// ══════════════════════════════════════════════════════════════════════════════

// ── Hare and Hounds Scorer ──────────────────────────────────────────────────────
// Player 1 is always the Hare, Player 2 always the Hound — the Hare races solo
// around 1–20 to finish the lap; the Hound chases the exact same path and wins
// the instant its own position catches or passes the Hare's.
export function HareHoundsScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const [harePos, setHarePos] = useSnapState("HareHoundsScorer.harePos", 0);
  const [houndPos, setHoundPos] = useSnapState("HareHoundsScorer.houndPos", 0);
  const [turn, setTurn] = useSnapState<0 | 1>("HareHoundsScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("HareHoundsScorer.visitDarts", []);

  const target = turn === 0 ? harePos + 1 : houndPos + 1;

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dart.segment === target) {
      // A hit on the target number always advances — but landing it as a
      // double or treble is a harder shot, so it's worth more ground: 1
      // length for a single, 2 for a double, 3 for a treble. Without this
      // the Hound (who's chasing the exact same 1-20 sequence the Hare is)
      // closes the gap just as fast as the Hare opens it, so there's no way
      // for a sharper thrower to actually pull away — rewarding the harder
      // shot is what makes the chase a real test of accuracy.
      const step = dart.multiplier;
      if (turn === 0) {
        const np = Math.min(20, harePos + step);
        setHarePos(np);
        if (np >= 20) {
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "hare_and_hounds" } }); onWin(0, "The Hare completes the lap!"); }, 300);
        }
      } else {
        const np = Math.min(20, houndPos + step);
        setHoundPos(np);
        if (np >= harePos) {
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "hare_and_hounds" } }); onWin(1, "The Hound catches the Hare!"); }, 300);
        }
      }
    }
    if (nv.length === 3) { setVisitDarts([]); setTurn(t => t===0?1:0); }
  };

  const handleDartRefHH = useRef(handleDart);
  useEffect(() => { handleDartRefHH.current = handleDart; });
  const isBotTurnHH = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    // Weighted toward doubles/trebles by accuracy, same as the human upside
    // above — otherwise a CPU Hound would fall behind a skilled human Hare
    // purely because it never benefits from the multiplier bonus.
    const [d1, d2, d3] = botHareHoundsVisit(houndPos + 1, botConfig);
    const t1 = safeTimeout(() => handleDartRefHH.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefHH.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefHH.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // houndPos is deliberately NOT a dependency: the bot's 3-dart visit is
    // computed once at the start of its turn from houndPos at that moment.
    // Including houndPos here made every scoring dart mid-visit (which
    // updates houndPos) cancel the remaining darts and restart the whole
    // visit from scratch — against an accurate bot this could loop for many
    // seconds, throwing one dart at a time and never cleanly finishing a
    // turn, which read as a freeze even though it wasn't a true hang.
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const gap = harePos - houndPos;

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Hare and Hounds" sub="Race 1 → 20"
        rules="Player one is the Hare, racing round the board 1 to 20. Player two is the Hound, chasing on the same path. Single moves one, double two, treble three. The Hare wins by finishing; the Hound wins by catching up."
        names={[p1Name, p2Name]} turn={turn}
        cards={[{ score: harePos, unit: "/20", badge: "🐇 Hare", line: { label: "Next", value: Math.min(20, harePos + 1) }, stats: [{ label: "Lead", value: gap }, { label: "To go", value: 20 - harePos }] },
                { score: houndPos, unit: "/20", badge: "🐕 Hound", line: { label: "Next", value: Math.min(20, houndPos + 1) }, stats: [{ label: "Behind", value: gap }, { label: "To go", value: 20 - houndPos }] }]}
        panel={<RaceTrack max={20} tickLabels={["START", "10", "FINISH"]} lanes={[
          { label: names[0], pos: harePos, emoji: "🐇", playerIdx: 1, leadFill: true },
          { label: names[1], pos: houndPos, emoji: "🐕", playerIdx: 0 },
        ]} />}
        note={harePos === 0 && houndPos === 0 ? "Under starter's orders" : gap > 0 ? `Hare ${gap} clear · hit ${target}` : `Hit ${target}`}
        visitDarts={visitDarts} disabled={isBotTurnHH} waitingMsg={isBotTurnHH ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        targets={[target]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Rabbit className="w-8 h-8 mx-auto mb-2" style={{ color: "#ffd24a" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Hare and Hounds</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          {names[0]} is the Hare, racing 1→20. {names[1]} is the Hound, chasing the same path — catch the Hare's number to win. Single = 1 length, double = 2, treble = 3.
        </p>
      </div>
      {newScoringUI ? (
        <>
          <div className="text-center text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "Oswald, sans-serif", color: "#ffd24a" }}>
            {harePos === 0 && houndPos === 0 ? "Under starter's orders" : gap > 0 ? `Hare ${gap} length${gap === 1 ? "" : "s"} clear` : "Neck and neck"}
          </div>
          {/* Runner colours follow this game's PlayerCards (first player pink), not P_COLOR's default. */}
          <RaceTrack
            max={20}
            tickLabels={["START", "10", "FINISH"]}
            lanes={[
              { label: names[0], pos: harePos, emoji: "🐇", playerIdx: 1, leadFill: true },
              { label: names[1], pos: houndPos, emoji: "🐕", playerIdx: 0 },
            ]}
          />
        </>
      ) : (
        <SectionCard>
          <div className="flex items-center gap-1" style={{ overflowX: "auto", paddingTop: "0.9rem", paddingBottom: "0.9rem" }}>
            {Array.from({length:20},(_,i)=>i+1).map(n => (
              <div key={n} style={{
                minWidth: "24px", height: "24px", borderRadius: "0.3rem", display: "flex", alignItems: "center", justifyContent: "center",
                fontFamily: "Oswald, sans-serif", fontWeight: 800, fontSize: "0.65rem", position: "relative", flexShrink: 0,
                background: n === harePos ? "rgba(255,210,74,0.2)" : n === houndPos ? "rgba(238,10,120,0.2)" : "rgba(255,255,255,0.03)",
                border: n === harePos ? "1.5px solid #ffd24a" : n === houndPos ? "1.5px solid #ee0a78" : "1px solid rgba(255,255,255,0.08)",
                color: "rgba(255,255,255,0.5)",
              }}>
                {n}
                {n === harePos && <span style={{ position:"absolute", top:"-16px", fontSize:"0.85rem" }}>🐇</span>}
                {n === houndPos && <span style={{ position:"absolute", bottom:"-16px", fontSize:"0.85rem" }}>🐕</span>}
              </div>
            ))}
          </div>
        </SectionCard>
      )}
      <div className="grid grid-cols-2 gap-3">
        <PlayerCard name={`${names[0]} 🐇`} score={harePos} scoreSuffix="/20" turn={true} active={turn===0} sub="Hare" />
        <PlayerCard name={`${names[1]} 🐕`} score={houndPos} scoreSuffix="/20" turn={false} active={turn===1} sub={gap>0?`${gap} behind`:"Level!"} />
      </div>
      {isBotTurnHH ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={`— hit ${target} (D/T moves further)`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={[target]}
        disabled={isBotTurnHH} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Prisoner Scorer ──────────────────────────────────────────────────────────────
// Round the Clock 1–20, distinguishing the two single rings — hit the INNER
// single ring on any number and you're jailed: your very next visit is
// skipped entirely, handled by an auto-advancing effect rather than an early
// return, so the hooks order never changes across renders.
export function PrisonerScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const [positions, setPositions] = useSnapState<[number, number]>("PrisonerScorer.positions", [0, 0]);
  const [skipNext, setSkipNext] = useSnapState<[boolean, boolean]>("PrisonerScorer.skipNext", [false, false]);
  const [turn, setTurn] = useSnapState<0 | 1>("PrisonerScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("PrisonerScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const target = positions[turn] + 1;

  const handleDart = (dart: Dart) => {
    if (skipNext[turn] || visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dart.multiplier === 1 && dart.ring === "inner") {
      setSkipNext(prev => { const n: [boolean,boolean] = [...prev] as [boolean,boolean]; n[turn] = true; return n; });
      setFlash(`${names[turn]} hit the inner ring — JAILED! Skips their next visit.`);
      safeTimeout(() => setFlash(null), 1800);
    } else if (dart.segment === target) {
      const np = positions[turn] + 1;
      setPositions(prev => { const n: [number,number] = [...prev] as [number,number]; n[turn] = np; return n; });
      if (np >= 20) {
        safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "prisoner" } }); onWin(turn, "Reached 20 first!"); }, 300);
      }
    }
    if (nv.length === 3) { setVisitDarts([]); setTurn(t => t===0?1:0); }
  };

  const handleDartRefPR = useRef(handleDart);
  useEffect(() => { handleDartRefPR.current = handleDart; });

  // Auto-skip a jailed player's turn the moment it comes around to them —
  // lives inside a JSX conditional/effect rather than an early return, so
  // no hook declared below it is ever skipped on a re-render.
  useEffect(() => {
    if (!skipNext[turn]) return;
    setFlash(`${names[turn]} is in jail — visit skipped!`);
    const t = safeTimeout(() => {
      setSkipNext(prev => { const n: [boolean,boolean] = [...prev] as [boolean,boolean]; n[turn] = false; return n; });
      setTurn(t2 => t2===0?1:0);
      setFlash(null);
    }, 1400);
    return () => clearTimeout(t);
  }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps

  const isBotTurnPR = !!botConfig && turn === 1 && !skipNext[1];
  useEffect(() => {
    if (!botConfig || turn !== 1 || skipNext[1]) return;
    // The bot never risks hitting its own inner ring — it always aims for
    // the safe outer single (or the target's double/treble bed).
    const [d1, d2, d3] = botSequenceVisit(positions[1] + 1, 1, botConfig, "outer");
    const t1 = safeTimeout(() => handleDartRefPR.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefPR.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefPR.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // positions is deliberately NOT a dependency here — see the identical
    // note in HareHoundsScorer. The bot's visit is computed once from
    // positions[1] at the start of its turn; including positions made each
    // scoring dart mid-visit restart the whole 3-dart sequence.
  }, [turn, botConfig, skipNext]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Prisoner" sub="Round the clock 1 → 20"
        rules="Round the clock from 1 to 20, but only the big (outer) single and the double/treble count. Hit the small inner single and you're jailed: your next visit is skipped."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: positions[i], unit: "/20", badge: skipNext[i] ? "🔒 Jailed" : undefined, out: skipNext[i], line: { label: "Next", value: Math.min(20, positions[i] + 1) }, stats: [{ label: "Done", value: positions[i] }, { label: "To go", value: 20 - positions[i] }] })) as [any, any]}
        panel={<RaceTrack max={20} tickLabels={["START", "10", "FINISH"]} lanes={[
          { label: names[0], pos: positions[0], emoji: skipNext[0] ? "🔒" : "🏃", playerIdx: 1, leadFill: true },
          { label: names[1], pos: positions[1], emoji: skipNext[1] ? "🔒" : "🏃", playerIdx: 0 },
        ]} />}
        note={skipNext[turn] ? "In jail — visit skipped" : `Hit ${target} · big single, not the small one`}
        noteTone={skipNext[turn] ? "bust" : "gold"}
        visitDarts={visitDarts} disabled={isBotTurnPR || skipNext[turn]} waitingMsg={isBotTurnPR ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        targets={[target]} ringMode onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Lock className="w-8 h-8 mx-auto mb-2" style={{ color: "#ff6b6b" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Prisoner</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Round the Clock 1–20 — but hit the INNER ring and you're jailed, skipping your next visit</p>
      </div>
      {newScoringUI && (
        <>
          <RaceTrack
            max={20}
            tickLabels={["START", "10", "FINISH"]}
            lanes={[
              { label: names[0], pos: positions[0], emoji: skipNext[0] ? "🔒" : "🏃", playerIdx: 1, leadFill: true },
              { label: names[1], pos: positions[1], emoji: skipNext[1] ? "🔒" : "🏃", playerIdx: 0 },
            ]}
          />
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => (
          <PlayerCard key={i} name={names[i]} score={positions[i]} scoreSuffix="/20" turn={i===0} active={turn===i}
            sub={skipNext[i] ? "🔒 Jailed — next visit skipped" : undefined} />
        ))}
      </div>
      {flash && <BustBanner msg={flash} />}
      {isBotTurnPR ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : skipNext[turn] ? <TurnBanner name={names[turn]} turn={turn} msg="— in jail, visit skipped…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={`— hit ${target} (outer ring only!)`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={[target]}
        distinguishSingleRing
        disabled={isBotTurnPR || skipNext[turn]} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Knockout Scorer ─────────────────────────────────────────────────────────────
// Every visit has to beat the previous visit's total (the opening visit
// auto-passes since there's nothing to beat yet) or it's a strike. The bar
// always resets to whatever was actually scored, win or lose the strike.
export function KnockoutScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { strikes?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const maxStrikes = config?.strikes ?? 3;
  const [lastScore, setLastScore] = useSnapState<number | null>("KnockoutScorer.lastScore", null);
  const [strikes, setStrikes] = useSnapState<[number, number]>("KnockoutScorer.strikes", [0, 0]);
  const [turn, setTurn] = useSnapState<0 | 1>("KnockoutScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("KnockoutScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const total = nv.reduce((s,d) => s+d.value, 0);
      const beat = lastScore === null || total > lastScore;
      if (!beat) {
        setStrikes(prev => {
          const ns: [number,number] = [...prev] as [number,number];
          ns[turn]++;
          if (ns[turn] >= maxStrikes) {
            safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "knockout" } }); onWin(turn===0?1:0, `${names[turn]} struck out — ${ns[turn]} strikes`); }, 900);
          }
          return ns;
        });
        setFlash(lastScore === null ? `${total} — opening bar set` : `${total} doesn't beat ${lastScore} — strike!`);
      } else {
        setFlash(lastScore === null ? `Opening visit: ${total}` : `${total} beats ${lastScore}!`);
      }
      setLastScore(total);
      safeTimeout(() => setFlash(null), 1600);
      setVisitDarts([]);
      setTurn(t => t===0?1:0);
    }
  };

  const handleDartRefKO = useRef(handleDart);
  useEffect(() => { handleDartRefKO.current = handleDart; });
  const isBotTurnKO = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botCountUpVisit(botConfig);
    const t1 = safeTimeout(() => handleDartRefKO.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefKO.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefKO.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Knockout" sub={`${maxStrikes} strikes and you're out`}
        rules="Each visit must beat the last visit's score. Fail and you take a strike. The opening visit sets the bar."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: strikes[i], unit: `/${maxStrikes} strikes`, out: strikes[i] >= maxStrikes, line: { label: "Needs", value: lastScore === null ? "any score" : `${lastScore + 1}+` }, stats: [{ label: "Bar", value: lastScore ?? "–" }, { label: "Lives left", value: Math.max(0, maxStrikes - strikes[i]) }] })) as [any, any]}
        panel={<div className="mp-big"><small>{lastScore === null ? "Opening visit sets the bar" : "Beat this score"}</small><b>{lastScore ?? "—"}</b></div>}
        note={flash ?? (lastScore === null ? "Set the opening bar" : `Needs ${lastScore + 1}+`)} noteTone={flash ? "bust" : "gold"}
        visitDarts={visitDarts} disabled={isBotTurnKO} waitingMsg={isBotTurnKO ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Swords className="w-8 h-8 mx-auto mb-2" style={{ color: "#ff6b6b" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Knockout</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Beat the bar or take a strike. {maxStrikes} strikes and you're out.</p>
      </div>
      <SectionCard>
        <div className="text-center">
          <div className="text-xs uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>
            {lastScore === null ? "Opening visit — sets the bar" : "Beat this score"}
          </div>
          <div className="font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "3rem", lineHeight: 1, color: "#ff6b6b" }}>
            {lastScore ?? "—"}
          </div>
        </div>
      </SectionCard>
      {newScoringUI ? (
        <LivesPods pods={[0,1].map(i => ({
          id: String(i), name: names[i], initial: names[i].charAt(0).toUpperCase(),
          lives: Math.max(0, maxStrikes - strikes[i]), maxLives: maxStrikes,
          out: strikes[i] >= maxStrikes, active: turn === i,
          colorIdx: i as 0 | 1, tag: strikes[i] >= maxStrikes ? "OUT" : `${strikes[i]}/${maxStrikes} strikes`,
        }))} />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={strikes[i]} scoreSuffix={`/${maxStrikes} strikes`} turn={i===0} active={turn===i} />)}
        </div>
      )}
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnKO ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={lastScore===null?"— sets the opening bar":`— needs ${lastScore+1}+`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        disabled={isBotTurnKO} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Darts Tennis ─────────────────────────────────────────────────────────────────
// The dartboard splits into two 10-segment halves (BOARD_ORDER sliced down
// the middle); each point is played entirely on whichever half is "in play".
// Server throws a visit, returner throws a visit at the same half — higher
// total takes the point (ties favour the server). Love/15/30/40, first to 4
// wins a game (no deuce — a deliberate simplification, called out in the
// house rules text below), first to gamesToWin games wins the match.
const TENNIS_HALF_A = BOARD_ORDER.slice(0, 10);
const TENNIS_HALF_B = BOARD_ORDER.slice(10);
const TENNIS_LABELS = ["Love", "15", "30", "40"];
export function TennisScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { gamesToWin?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const gamesToWin = config?.gamesToWin ?? 3;

  const [server, setServer] = useSnapState<0 | 1>("TennisScorer.server", 0);
  const [halfIsA, setHalfIsA] = useSnapState("TennisScorer.halfIsA", true);
  const [servePhase, setServePhase] = useSnapState<"serve" | "return">("TennisScorer.servePhase", "serve");
  const [serverTotal, setServerTotal] = useSnapState("TennisScorer.serverTotal", 0);
  const [points, setPoints] = useSnapState<[number, number]>("TennisScorer.points", [0, 0]);
  const [games, setGames] = useSnapState<[number, number]>("TennisScorer.games", [0, 0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("TennisScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const half = halfIsA ? TENNIS_HALF_A : TENNIS_HALF_B;
  const returner: 0 | 1 = server === 0 ? 1 : 0;
  const thrower: 0 | 1 = servePhase === "serve" ? server : returner;

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const total = nv.reduce((s,d) => s+d.value, 0);
      if (servePhase === "serve") {
        setServerTotal(total);
        setFlash(`${names[server]} serves ${total} — ${names[returner]} to return`);
        safeTimeout(() => setFlash(null), 1500);
        setVisitDarts([]);
        setServePhase("return");
      } else {
        // Compare directly against THIS visit's own local total and the
        // serverTotal already committed from the serve phase, rather than
        // reading server-side state that might not have settled yet.
        const returnTotal = total;
        const winner: 0 | 1 = returnTotal > serverTotal ? returner : server;
        setFlash(`${names[server]} ${serverTotal} vs ${names[returner]} ${returnTotal} — ${names[winner]} takes the point!`);
        safeTimeout(() => setFlash(null), 2000);
        setPoints(prev => {
          const np: [number,number] = [...prev] as [number,number];
          np[winner]++;
          if (np[winner] >= 4) {
            setGames(g => {
              const ng: [number,number] = [...g] as [number,number];
              ng[winner]++;
              if (ng[winner] >= gamesToWin) {
                safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "tennis" } }); onWin(winner, `Won ${ng[winner]} games to ${ng[winner===0?1:0]}`); }, 900);
              } else {
                safeTimeout(() => setServer(s => s===0?1:0), 900);
              }
              return ng;
            });
            return [0, 0];
          }
          return np;
        });
        setHalfIsA(h => !h);
        setVisitDarts([]);
        setServePhase("serve");
      }
    }
  };

  const handleDartRefTN = useRef(handleDart);
  useEffect(() => { handleDartRefTN.current = handleDart; });
  const isBotTurnTN = !!botConfig && thrower === 1;
  useEffect(() => {
    if (!botConfig || thrower !== 1) return;
    const [d1, d2, d3] = botTennisVisit(half, botConfig);
    const t1 = safeTimeout(() => handleDartRefTN.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefTN.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefTN.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [thrower, botConfig, halfIsA]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Darts Tennis" sub={`First to ${gamesToWin} games`}
        rules="The server throws three darts, then the returner. Only the numbers in play this point count. Highest visit wins the point. Four points takes the game (no deuce)."
        names={[p1Name, p2Name]} turn={thrower}
        cards={[0, 1].map(i => ({ score: TENNIS_LABELS[Math.min(points[i], 3)], badge: server === i ? "🎾 Serve" : undefined, line: { label: "Games", value: games[i] }, stats: [{ label: "Points", value: points[i] }, { label: "To win", value: gamesToWin }] })) as [any, any]}
        panel={<TargetChips items={half.map(String)} current={-1} done={() => true} />}
        note={flash ?? (servePhase === "serve" ? "Serving · numbers in play only" : `Returning · beat ${serverTotal}`)}
        visitDarts={visitDarts} disabled={isBotTurnTN} waitingMsg={isBotTurnTN ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        allowed={half} onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Award className="w-8 h-8 mx-auto mb-2" style={{ color: "#38bdf8" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Darts Tennis</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          Serve 3, return 3, at the half in play — highest visit wins the point. First to 4 points takes the game (no deuce), first to {gamesToWin} games wins the match.
        </p>
      </div>
      {newScoringUI ? (
        <MatchStrip rows={[0,1].map(i => ({
          label: `${names[i]}${server===i ? " 🎾" : ""}`, playerIdx: i as 0 | 1, active: thrower === i,
          games: games[i], pointLabel: TENNIS_LABELS[Math.min(points[i],3)],
        }))} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 text-xs text-center" style={{ fontFamily: "Oswald, sans-serif" }}>
            {[0,1].map(i => <div key={i} style={{ color: P_COLOR(i) }}>{names[i]}: {games[i]} games {server===i ? "🎾 serving" : ""}</div>)}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={TENNIS_LABELS[Math.min(points[i],3)]} turn={i===0} active={thrower===i} />)}
          </div>
        </>
      )}
      <SectionCard>
        <div className="text-center text-xs uppercase tracking-widest mb-2" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>
          In play this point ({halfIsA ? "Half A" : "Half B"})
        </div>
        <div className="flex flex-wrap gap-1.5 justify-center">
          {half.map(n => (
            <div key={n} style={{
              width: "26px", height: "26px", borderRadius: "0.3rem", display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: "Oswald, sans-serif", fontWeight: 800, fontSize: "0.7rem",
              background: "rgba(56,189,248,0.12)", border: "1px solid rgba(56,189,248,0.35)", color: "#38bdf8",
            }}>
              {n}
            </div>
          ))}
        </div>
      </SectionCard>
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnTN ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[thrower]} turn={thrower} msg={servePhase==="serve" ? "— serving" : "— returning"} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={thrower} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        activeSegments={half}
        disabled={isBotTurnTN} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Follow the Leader Scorer ────────────────────────────────────────────────────
// The leader throws ONE call dart (a miss just retries the call — it never
// sets an unhittable target). The other player then gets up to 3 darts to
// match that exact segment+multiplier or loses a life; a match swaps who
// leads. The two bot effects below (leader calling vs chaser matching) are
// mutually exclusive by construction — leader and chaser are always the
// opposite player index, and only one phase is active at a time.
export function FollowTheLeaderScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { lives?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const startLives = config?.lives ?? 3;

  const [leader, setLeader] = useSnapState<0 | 1>("FollowTheLeaderScorer.leader", 0);
  const [lives, setLives] = useSnapState<[number, number]>("FollowTheLeaderScorer.lives", [startLives, startLives]);
  const [calledTarget, setCalledTarget] = useSnapState<{ seg: number; mult: 1|2|3; label: string } | null>("FollowTheLeaderScorer.calledTarget", null);
  const [phase, setPhase] = useSnapState<"calling" | "chasing">("FollowTheLeaderScorer.phase", "calling");
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("FollowTheLeaderScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const chaser: 0 | 1 = leader === 0 ? 1 : 0;

  const handleDart = (dart: Dart) => {
    if (phase === "calling") {
      if (dart.value === 0) {
        setFlash(`${names[leader]} missed the call — call again!`);
        safeTimeout(() => setFlash(null), 1200);
        return;
      }
      setCalledTarget({ seg: dart.segment, mult: dart.multiplier, label: dart.label });
      setFlash(`${names[leader]} calls ${dart.label}! ${names[chaser]} has 3 darts to match it.`);
      safeTimeout(() => setFlash(null), 2000);
      setPhase("chasing");
      return;
    }
    if (visitDarts.length >= 3 || !calledTarget) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    const matched = dart.segment === calledTarget.seg && dart.multiplier === calledTarget.mult;
    if (matched) {
      setFlash(`${names[chaser]} matches it! Leadership swaps.`);
      safeTimeout(() => setFlash(null), 1800);
      setVisitDarts([]);
      setCalledTarget(null);
      setPhase("calling");
      setLeader(chaser);
      return;
    }
    if (nv.length === 3) {
      setFlash(`${names[chaser]} couldn't match ${calledTarget.label} — loses a life!`);
      safeTimeout(() => setFlash(null), 1800);
      setVisitDarts([]);
      setCalledTarget(null);
      setLives(prev => {
        const nl: [number,number] = [...prev] as [number,number];
        nl[chaser]--;
        if (nl[chaser] <= 0) {
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "follow_the_leader" } }); onWin(leader, `${names[chaser]} ran out of lives`); }, 900);
        } else {
          setPhase("calling");
        }
        return nl;
      });
    }
  };

  const handleDartRefFL = useRef(handleDart);
  useEffect(() => { handleDartRefFL.current = handleDart; });

  // Bot-as-leader: self-generates a random call dart (a manual Dart literal,
  // since it never needs to simulate a miss the way a human might).
  useEffect(() => {
    if (!botConfig || leader !== 1 || phase !== "calling") return;
    const seg = Math.ceil(Math.random() * 20);
    const mult: 1|2|3 = ([1,2,3] as const)[Math.floor(Math.random() * 3)];
    const val = seg * mult;
    const label = mult === 3 ? `T${seg}` : mult === 2 ? `D${seg}` : `${seg}`;
    const dart: Dart = { segment: seg, multiplier: mult, value: val, label };
    const t = safeTimeout(() => handleDartRefFL.current(dart), 900);
    return () => clearTimeout(t);
  }, [leader, phase, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bot-as-chaser: aims all 3 darts at the called target.
  const isBotTurnFL = !!botConfig && ((leader===1 && phase==="calling") || (chaser===1 && phase==="chasing"));
  useEffect(() => {
    if (!botConfig || chaser !== 1 || phase !== "chasing" || !calledTarget) return;
    const [d1, d2, d3] = botSequenceVisit(calledTarget.seg, calledTarget.mult, botConfig);
    const t1 = safeTimeout(() => handleDartRefFL.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefFL.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefFL.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [chaser, phase, botConfig, calledTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Follow the Leader" sub={`${startLives} lives each`}
        rules="The leader calls a target by throwing one dart. The chaser must match it exactly within three darts or lose a life. Match it and the lead swaps."
        names={[p1Name, p2Name]} turn={phase === "calling" ? leader : chaser}
        cards={[0, 1].map(i => ({ score: Math.max(0, lives[i]), unit: lives[i] === 1 ? "life" : "lives", out: lives[i] <= 0, badge: leader === i ? "👑 Leader" : undefined, line: { label: "Target", value: calledTarget?.label ?? "–" }, stats: [{ label: "Role", value: leader === i ? "Leader" : "Chaser" }, { label: "Lives", value: `${Math.max(0, lives[i])}/${startLives}` }] })) as [any, any]}
        panel={<div className="mp-big"><small>{phase === "calling" ? `${names[leader]} is calling…` : `${names[chaser]} must hit`}</small><b>{calledTarget?.label ?? "?"}</b></div>}
        note={flash ?? (phase === "calling" ? "Throw one dart to call the target" : `Hit ${calledTarget?.label} exactly`)}
        visitDarts={phase === "chasing" ? visitDarts : []} disabled={isBotTurnFL} waitingMsg={isBotTurnFL ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => phase === "chasing" && visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={phase === "chasing" && calledTarget ? [calledTarget.seg] : undefined}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Footprints className="w-8 h-8 mx-auto mb-2" style={{ color: "#c084fc" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Follow the Leader</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>The leader calls one dart. Match it exactly within 3 darts or lose a life — match it and the lead swaps.</p>
      </div>
      {newScoringUI ? (
        <LivesPods pods={[0,1].map(i => ({
          id: String(i), name: names[i], initial: names[i].charAt(0).toUpperCase(),
          lives: lives[i], maxLives: startLives, out: lives[i] <= 0, active: leader === i,
          colorIdx: i as 0 | 1, tag: leader === i ? "👑 Leader" : "Chaser",
        }))} />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => (
            <PlayerCard key={i} name={names[i]} score={lives[i]} scoreSuffix=" lives" turn={i===0} active={leader===i}
              sub={leader===i ? "👑 Leader" : undefined} />
          ))}
        </div>
      )}
      <SectionCard>
        <div className="text-center">
          <div className="text-xs uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>
            {phase === "calling" ? `${names[leader]} is calling…` : "Called target"}
          </div>
          <div className="font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "3rem", lineHeight: 1, color: "#c084fc" }}>
            {calledTarget ? calledTarget.label : "?"}
          </div>
        </div>
      </SectionCard>
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnFL ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : phase === "calling" ? <TurnBanner name={names[leader]} turn={leader} msg="— call your target!" />
        : <TurnBanner name={names[chaser]} turn={chaser} msg={`— match ${calledTarget?.label ?? ""}!`} />}
      <VisitDarts darts={phase === "chasing" ? visitDarts : []} />
      <DartInputBoard seat={phase === "calling" ? leader : chaser} visitDartCount={phase === "chasing" ? visitDarts.length : 0} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => phase === "chasing" && visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={phase === "chasing" && calledTarget ? [calledTarget.seg] : undefined}
        disabled={isBotTurnFL} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Battleship Darts Scorer ─────────────────────────────────────────────────────
// A true hidden-placement Battleship doesn't work on one shared screen, so
// each player's 6-cell fleet is randomised by the system and never shown to
// anyone — not even its own owner. Dartboard numbers 1–20 map straight onto
// a 4×5 grid; firing = hitting that segment on the OPPONENT's grid.
function makeFleetCells(): boolean[] {
  const idx = Array.from({ length: 20 }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const chosen = new Set(idx.slice(0, 6));
  return Array.from({ length: 20 }, (_, i) => chosen.has(i));
}
export function BattleshipScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const [fleet] = useSnapState<[boolean[], boolean[]]>("BattleshipScorer.fleet", () => [makeFleetCells(), makeFleetCells()]);
  const [revealed, setRevealed] = useSnapState<[boolean[], boolean[]]>("BattleshipScorer.revealed", () => [Array(20).fill(false), Array(20).fill(false)]);
  const [turn, setTurn] = useSnapState<0 | 1>("BattleshipScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("BattleshipScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));
  // Used only by the new-scoring-UI TerritoryGrid, to ring the most recent
  // hit — the original grid conveys this through the flash text instead.
  const [lastHitCell, setLastHitCell] = useSnapState<number | null>("BattleshipScorer.lastHitCell", null);

  const targetPlayer: 0 | 1 = turn === 0 ? 1 : 0;

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dart.segment >= 1 && dart.segment <= 20) {
      const cell = dart.segment - 1;
      setRevealed(prev => {
        if (prev[targetPlayer][cell]) return prev;
        const nr: [boolean[], boolean[]] = [prev[0].slice(), prev[1].slice()];
        nr[targetPlayer][cell] = true;
        const isHit = fleet[targetPlayer][cell];
        if (isHit) setLastHitCell(cell + 1);
        setFlash(isHit ? `💥 HIT on ${names[targetPlayer]}'s grid!` : `🌊 Miss.`);
        safeTimeout(() => setFlash(null), 1200);
        const sunk = fleet[targetPlayer].every((f, i) => !f || nr[targetPlayer][i]);
        if (sunk) {
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "battleship_darts" } }); onWin(turn, `Sank ${names[targetPlayer]}'s entire fleet!`); }, 500);
        }
        return nr;
      });
    }
    if (nv.length === 3) { setVisitDarts([]); setTurn(t => t===0?1:0); }
  };

  const handleDartRefBS = useRef(handleDart);
  useEffect(() => { handleDartRefBS.current = handleDart; });
  const isBotTurnBS = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const t1 = safeTimeout(() => handleDartRefBS.current(botBattleshipShot(revealed[0], botConfig)), 700);
    const t2 = safeTimeout(() => handleDartRefBS.current(botBattleshipShot(revealed[0], botConfig)), 1400);
    const t3 = safeTimeout(() => handleDartRefBS.current(botBattleshipShot(revealed[0], botConfig)), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // revealed is deliberately NOT a dependency here — see the identical note
    // in HareHoundsScorer. handleDart calls setRevealed on every one of the
    // bot's own darts mid-visit, so including it made each scoring dart
    // restart the whole 3-dart sequence from scratch instead of letting the
    // pre-planned d1/d2/d3 play out on their fixed timers.
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const shipsRemaining = (i: number) => 6 - fleet[i as 0|1].filter((f, idx) => f && revealed[i as 0|1][idx]).length;

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Battleship Darts" sub={`Firing at ${names[targetPlayer]}'s grid`}
        rules="Each player has a hidden six-cell fleet on the numbers 1–20, hidden even from themselves. Fire at your opponent's numbers to find and sink their ships. Sink all six first to win."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: shipsRemaining(i), unit: "/6 ships", line: { label: "Hits taken", value: 6 - shipsRemaining(i) }, stats: [{ label: "Fired at", value: revealed[i].filter(Boolean).length }, { label: "Afloat", value: shipsRemaining(i) }] })) as [any, any]}
        panel={<TerritoryGrid order={Array.from({ length: 20 }, (_, i) => i + 1)} lastHit={lastHitCell ?? undefined} claims={Object.fromEntries(Array.from({ length: 20 }, (_, i) => i).filter(i => revealed[targetPlayer][i] && fleet[targetPlayer][i]).map(i => [i + 1, turn as 0 | 1]))} />}
        note={flash ?? `Fire at ${names[targetPlayer]}'s grid`}
        visitDarts={visitDarts} disabled={isBotTurnBS} waitingMsg={isBotTurnBS ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        allowed={Array.from({ length: 20 }, (_, i) => i + 1)} onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Ship className="w-8 h-8 mx-auto mb-2" style={{ color: "#38bdf8" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Battleship Darts</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Each player has a secret 6-cell fleet on the board (1–20) — hidden even from themselves. Fire at your opponent's numbers to sink it.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={shipsRemaining(i)} scoreSuffix="/6 ships" turn={i===0} active={turn===i} />)}
      </div>
      <SectionCard>
        <div className="text-center text-xs uppercase tracking-widest mb-2" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>
          Firing at {names[targetPlayer]}'s grid
        </div>
        {newScoringUI ? (
          <TerritoryGrid
            order={Array.from({length:20},(_,i)=>i+1)}
            lastHit={lastHitCell ?? undefined}
            claims={Object.fromEntries(
              Array.from({length:20},(_,i)=>i)
                .filter(i => revealed[targetPlayer][i] && fleet[targetPlayer][i])
                .map(i => [i+1, turn as 0 | 1])
            )}
          />
        ) : (
          <div className="grid grid-cols-5 gap-1.5" style={{ maxWidth: "280px", margin: "0 auto" }}>
            {Array.from({length:20},(_,i)=>i).map(i => {
              const r = revealed[targetPlayer][i];
              const hit = r && fleet[targetPlayer][i];
              return (
                <div key={i} style={{
                  aspectRatio: "1", display: "flex", alignItems: "center", justifyContent: "center",
                  borderRadius: "0.4rem", fontFamily: "Oswald, sans-serif", fontWeight: 800, fontSize: "0.85rem",
                  border: hit ? "1.5px solid #ff005c" : r ? "1.5px solid rgba(255,255,255,0.15)" : "1px solid rgba(255,255,255,0.08)",
                  background: hit ? "rgba(255,0,92,0.18)" : r ? "rgba(255,255,255,0.03)" : "rgba(255,255,255,0.015)",
                  color: hit ? "#ff005c" : r ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.4)",
                }}>
                  {hit ? "💥" : r ? "🌊" : i+1}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
      {flash && <div className="text-center font-bold text-sm" style={{ color: flash.startsWith("💥") ? "#ff005c" : "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnBS ? <TurnBanner name={names[1]} turn={1} msg="— CPU FIRING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={`— fire at ${names[targetPlayer]}'s grid`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        activeSegments={Array.from({length:20},(_,i)=>i+1)}
        disabled={isBotTurnBS} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Blind Killers Scorer ────────────────────────────────────────────────────────
// Every player is assigned a secret double, generated by the system and
// never shown to anyone — including its own owner. Hitting your own double
// reveals it and makes you a Killer; hitting a live opponent's double (once
// you're a Killer yourself) takes a life and reveals theirs. Anything else —
// any other double, any miss — stays completely invisible, on purpose:
// showing even a distinct "nothing happened" flash would leak information.
export function BlindKillersScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { lives?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const startLives = config?.lives ?? 3;
  const [myNum] = useSnapState<[number, number]>("BlindKillersScorer.myNum", () => {
    const pool = Array.from({ length: 20 }, (_, i) => i + 1);
    const i1 = Math.floor(Math.random() * pool.length);
    const n1 = pool.splice(i1, 1)[0];
    const i2 = Math.floor(Math.random() * pool.length);
    const n2 = pool.splice(i2, 1)[0];
    return [n1, n2];
  });
  const [revealed, setRevealed] = useSnapState<[boolean, boolean]>("BlindKillersScorer.revealed", [false, false]);
  const [isKiller, setIsKiller] = useSnapState<[boolean, boolean]>("BlindKillersScorer.isKiller", [false, false]);
  const [lives, setLives] = useSnapState<[number, number]>("BlindKillersScorer.lives", [startLives, startLives]);
  const [turn, setTurn] = useSnapState<0 | 1>("BlindKillersScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("BlindKillersScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dart.multiplier === 2) {
      const opp: 0 | 1 = turn === 0 ? 1 : 0;
      if (dart.segment === myNum[turn] && !isKiller[turn]) {
        setIsKiller(prev => { const n: [boolean,boolean] = [...prev] as [boolean,boolean]; n[turn] = true; return n; });
        setRevealed(prev => { const n: [boolean,boolean] = [...prev] as [boolean,boolean]; n[turn] = true; return n; });
        setFlash(`${names[turn]} hits their own double — now a KILLER!`);
        safeTimeout(() => setFlash(null), 2000);
      } else if (isKiller[turn] && dart.segment === myNum[opp]) {
        setRevealed(prev => { const n: [boolean,boolean] = [...prev] as [boolean,boolean]; n[opp] = true; return n; });
        setFlash(`${names[turn]} takes a life from ${names[opp]}!`);
        safeTimeout(() => setFlash(null), 2000);
        setLives(prev => {
          const nl: [number,number] = [...prev] as [number,number];
          nl[opp]--;
          if (nl[opp] <= 0) {
            safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "blind_killers" } }); onWin(turn, `${names[opp]} is out of lives`); }, 900);
          }
          return nl;
        });
      }
    }
    if (nv.length === 3) { setVisitDarts([]); setTurn(t => t===0?1:0); }
  };

  const handleDartRefBK = useRef(handleDart);
  useEffect(() => { handleDartRefBK.current = handleDart; });
  const isBotTurnBK = !!botConfig && turn === 1;
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botBlindKillerVisit(botConfig);
    const t1 = safeTimeout(() => handleDartRefBK.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefBK.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefBK.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Blind Killers" sub={`${startLives} lives each`}
        rules="Everyone's double is secret, even from themselves. Throw for doubles: hit your own to go live as a killer, hit a live opponent's to take a life."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: Math.max(0, lives[i]), unit: lives[i] === 1 ? "life" : "lives", out: lives[i] <= 0, badge: isKiller[i] ? "🔓 Killer" : undefined, line: { label: "Double", value: revealed[i] ? `D${myNum[i]}` : "🔒 hidden" }, stats: [{ label: "Status", value: isKiller[i] ? "Killer" : revealed[i] ? "Revealed" : "Hidden" }, { label: "Lives", value: `${Math.max(0, lives[i])}/${startLives}` }] })) as [any, any]}
        note={flash ?? "Throw for a double, any double"}
        visitDarts={visitDarts} disabled={isBotTurnBK} waitingMsg={isBotTurnBK ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <EyeOff className="w-8 h-8 mx-auto mb-2" style={{ color: "#a78bfa" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Blind Killers</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>Everyone's double is secret — even to themselves. Hit your own to go live, hit a live opponent's to take a life.</p>
      </div>
      {newScoringUI ? (
        <LivesPods pods={[0,1].map(i => ({
          id: String(i), name: names[i], initial: names[i].charAt(0).toUpperCase(),
          lives: lives[i], maxLives: startLives, out: lives[i] <= 0, active: turn === i,
          colorIdx: i as 0 | 1,
          tag: revealed[i] ? `D${myNum[i]} ${isKiller[i] ? "🔓 killer" : "revealed"}` : "🔒 hidden",
        }))} />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i => (
            <PlayerCard key={i} name={names[i]} score={lives[i]} scoreSuffix=" lives" turn={i===0} active={turn===i}
              sub={revealed[i] ? `Double ${myNum[i]} — ${isKiller[i] ? "KILLER 🔓" : "revealed"}` : "Double: ??? 🔒"} />
          ))}
        </div>
      )}
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#a78bfa", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnBK ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg="— throw for a double, any double…" />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        disabled={isBotTurnBK} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Donkey Derby Scorer (Flight Club) ───────────────────────────────────────────
// Each donkey is assigned a random racing number (1–20, always distinct) at
// the start — visible to both players, since you need to know what to aim
// at. Hitting your own number advances your donkey one length; hitting your
// opponent's number knocks theirs back a length. First to 20 lengths wins.
function assignDonkeyNums(): [number, number] {
  const a = 1 + Math.floor(Math.random() * 20);
  let b = 1 + Math.floor(Math.random() * 20);
  while (b === a) b = 1 + Math.floor(Math.random() * 20);
  return [a, b];
}
export function DonkeyDerbyScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const [nums] = useSnapState<[number, number]>("DonkeyDerbyScorer.nums", assignDonkeyNums);
  const [pos, setPos] = useSnapState<[number, number]>("DonkeyDerbyScorer.pos", [0, 0]);
  const [turn, setTurn] = useSnapState<0 | 1>("DonkeyDerbyScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("DonkeyDerbyScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));
  const [over, setOver] = useSnapState("DonkeyDerbyScorer.over", false);

  const handleDart = (dart: Dart) => {
    if (over || visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    const other: 0 | 1 = turn === 0 ? 1 : 0;
    if (dart.segment === nums[turn]) {
      setPos(prev => {
        // Guarded with `over` (rather than relying on the clamp alone) so a
        // human still clicking after the line is crossed — or the bot's
        // in-flight staggered darts from the same winning visit — can't
        // re-trigger onWin a second time for the same match.
        if (prev[turn] >= 20) return prev;
        const np: [number, number] = [...prev] as [number, number];
        np[turn] = Math.min(20, np[turn] + 1);
        if (np[turn] >= 20) {
          setOver(true);
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "donkey_derby" } }); onWin(turn, `${names[turn]}'s donkey crosses the line first!`); }, 300);
        }
        return np;
      });
      setFlash(`${names[turn]} hits their number — moves up!`);
    } else if (dart.segment === nums[other]) {
      setPos(prev => {
        const np: [number, number] = [...prev] as [number, number];
        np[other] = Math.max(0, np[other] - 1);
        return np;
      });
      setFlash(`${names[turn]} clips ${names[other]}'s number — knocked back!`);
    } else if (dart.segment !== 0) {
      setFlash(null);
    }
    safeTimeout(() => setFlash(null), 1400);
    if (nv.length === 3) { setVisitDarts([]); setTurn(t => t===0?1:0); }
  };

  const handleDartRefDD = useRef(handleDart);
  useEffect(() => { handleDartRefDD.current = handleDart; });
  const isBotTurnDD = !!botConfig && turn === 1 && !over;
  useEffect(() => {
    if (!botConfig || turn !== 1 || over) return;
    const behind = pos[1] < pos[0];
    const [d1, d2, d3] = botDonkeyDerbyVisit(nums[1], nums[0], behind, botConfig);
    const t1 = safeTimeout(() => handleDartRefDD.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefDD.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefDD.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // pos is deliberately NOT a dependency here — see the identical note in
    // HareHoundsScorer. The bot's visit is computed once from pos at the
    // start of its turn; including pos made every scoring or knock-back dart
    // mid-visit restart the whole 3-dart sequence.
  }, [turn, botConfig, nums, over]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Donkey Derby" sub="First to 20 lengths"
        rules="Each player's donkey runs on its own number. Hit yours to move forward; hit your rival's to knock them back. First to 20 lengths wins."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: pos[i], unit: "/20", line: { label: "Number", value: nums[i] }, stats: [{ label: "Lead", value: pos[i] - pos[i === 0 ? 1 : 0] }, { label: "To go", value: 20 - pos[i] }] })) as [any, any]}
        panel={<RaceTrack max={20} tickLabels={["START", "10", "FINISH"]} lanes={[
          { label: names[0], pos: pos[0], emoji: "🐴", playerIdx: 1, leadFill: true },
          { label: names[1], pos: pos[1], emoji: "🐴", playerIdx: 0 },
        ]} />}
        note={flash ?? `Hit ${nums[turn]} to advance · ${nums[turn === 0 ? 1 : 0]} knocks ${names[turn === 0 ? 1 : 0]} back`}
        visitDarts={visitDarts} disabled={isBotTurnDD || over} waitingMsg={isBotTurnDD ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        targets={[nums[turn], nums[turn === 0 ? 1 : 0]]} targetLabels={[`${nums[turn]} · go`, `${nums[turn === 0 ? 1 : 0]} · knock`]}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <PawPrint className="w-8 h-8 mx-auto mb-2" style={{ color: "#ffd24a" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Donkey Derby</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          {names[0]}'s donkey runs on {nums[0]}, {names[1]}'s on {nums[1]}. Hit your own number to advance — hit your rival's to knock them back. First to 20 lengths wins.
        </p>
      </div>
      {newScoringUI ? (
        <>
          <RaceTrack
            max={20}
            tickLabels={["START", "10", "FINISH"]}
            lanes={[
              { label: names[0], pos: pos[0], emoji: "🐴", playerIdx: 1, leadFill: true },
              { label: names[1], pos: pos[1], emoji: "🐴", playerIdx: 0 },
            ]}
          />
        </>
      ) : (
        <SectionCard>
          <div className="flex items-center gap-1" style={{ overflowX: "auto", paddingTop: "0.9rem", paddingBottom: "0.9rem" }}>
            {Array.from({length:20},(_,i)=>i+1).map(n => (
              <div key={n} style={{
                minWidth: "24px", height: "24px", borderRadius: "0.3rem", display: "flex", alignItems: "center", justifyContent: "center",
                fontFamily: "Oswald, sans-serif", fontWeight: 800, fontSize: "0.65rem", position: "relative", flexShrink: 0,
                background: n === pos[0] ? "rgba(34,197,94,0.2)" : n === pos[1] ? "rgba(238,10,120,0.2)" : "rgba(255,255,255,0.03)",
                border: n === pos[0] ? "1.5px solid #22c55e" : n === pos[1] ? "1.5px solid #ee0a78" : "1px solid rgba(255,255,255,0.08)",
                color: "rgba(255,255,255,0.5)",
              }}>
                {n}
                {n === pos[0] && <span style={{ position:"absolute", top:"-16px", fontSize:"0.85rem" }}>🐴</span>}
                {n === pos[1] && <span style={{ position:"absolute", bottom:"-16px", fontSize:"0.85rem" }}>🐴</span>}
              </div>
            ))}
          </div>
        </SectionCard>
      )}
      <div className="grid grid-cols-2 gap-3">
        <PlayerCard name={names[0]} score={pos[0]} scoreSuffix="/20" turn={true} active={turn===0} sub={`Aim: ${nums[0]}`} />
        <PlayerCard name={names[1]} score={pos[1]} scoreSuffix="/20" turn={false} active={turn===1} sub={`Aim: ${nums[1]}`} />
      </div>
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnDD ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={`— hit ${nums[turn]} to advance`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={[nums[turn]]}
        disabled={isBotTurnDD || over} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Limbo Scorer (Flight Club) ──────────────────────────────────────────────────
// A visit's 3-dart total has to land UNDER the current bar to clear it — the
// opposite of Knockout's "beat the bar" — and clearing it drops the bar to
// whatever you actually scored, so it only ever gets tighter. Fail to clear
// and you lose a life; last player with lives left wins.
export function LimboScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { startBar?: number; lives?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const startBar = config?.startBar ?? 60;
  const maxLives = config?.lives ?? 3;
  const [bar, setBar] = useSnapState("LimboScorer.bar", startBar);
  const [lives, setLives] = useSnapState<[number, number]>("LimboScorer.lives", [maxLives, maxLives]);
  const [turn, setTurn] = useSnapState<0 | 1>("LimboScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("LimboScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));
  const [over, setOver] = useSnapState("LimboScorer.over", false);

  const handleDart = (dart: Dart) => {
    if (over || visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const total = nv.reduce((s, d) => s + d.value, 0);
      const cleared = total < bar;
      if (cleared) {
        setBar(total);
        setFlash(`${names[turn]} scores ${total} — clears it! Bar drops to ${total}.`);
      } else {
        setLives(prev => {
          if (prev[turn] <= 0) return prev; // already eliminated — don't re-fire onWin
          const nl: [number, number] = [...prev] as [number, number];
          nl[turn] = Math.max(0, nl[turn] - 1);
          if (nl[turn] <= 0) {
            const winner: 0 | 1 = turn === 0 ? 1 : 0;
            setOver(true);
            safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "limbo" } }); onWin(winner, `${names[turn]} is out of lives!`); }, 900);
          }
          return nl;
        });
        setFlash(`${names[turn]} scores ${total} — doesn't clear ${bar}, loses a life!`);
      }
      safeTimeout(() => setFlash(null), 1800);
      setVisitDarts([]);
      setTurn(t => t===0?1:0);
    }
  };

  const handleDartRefLM = useRef(handleDart);
  useEffect(() => { handleDartRefLM.current = handleDart; });
  const isBotTurnLM = !!botConfig && turn === 1 && lives[1] > 0 && !over;
  useEffect(() => {
    if (!botConfig || turn !== 1 || lives[1] <= 0 || over) return;
    const [d1, d2, d3] = botLimboVisit(bar, botConfig);
    const t1 = safeTimeout(() => handleDartRefLM.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefLM.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefLM.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig, bar, lives, over]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Limbo" sub={`Bar starts at ${startBar}`}
        rules={`Score under the bar to clear it — the bar then drops to whatever you scored. Fail and you lose a life. ${maxLives} lives each.`}
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: Math.max(0, lives[i as 0 | 1]), unit: lives[i as 0 | 1] === 1 ? "life" : "lives", out: lives[i as 0 | 1] <= 0, line: { label: "Stay under", value: bar }, stats: [{ label: "Bar", value: bar }, { label: "Visit", value: i === turn ? visitDarts.reduce((t, d) => t + d.value, 0) : "–" }] })) as [any, any]}
        panel={<LimboBar value={bar} max={startBar} />}
        note={flash ?? `Stay under ${bar}`} noteTone={flash ? "bust" : "gold"}
        visitDarts={visitDarts} disabled={isBotTurnLM || over} waitingMsg={isBotTurnLM ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <ArrowDownToLine className="w-8 h-8 mx-auto mb-2" style={{ color: "#38bdf8" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Limbo</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          Score under the bar to clear it — the bar starts at {startBar} and only ever drops to whatever you scored. Miss it and lose a life. {maxLives} lives each.
        </p>
      </div>
      {newScoringUI ? (
        <>
          <LimboBar value={bar} max={startBar} />
          <LivesPods pods={[0,1].map(i => ({
            id: String(i), name: names[i], initial: names[i].charAt(0).toUpperCase(),
            lives: lives[i as 0|1], maxLives, out: lives[i as 0|1] <= 0, active: turn === i,
            colorIdx: i as 0 | 1, tag: lives[i as 0|1] <= 0 ? "OUT" : `${lives[i as 0|1]}/${maxLives} lives`,
          }))} />
        </>
      ) : (
        <>
          <SectionCard>
            <div className="text-center">
              <div className="text-xs uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.35)", fontFamily: "Oswald, sans-serif" }}>Current bar — score under this</div>
              <div className="font-black" style={{ fontFamily: "Oswald, sans-serif", fontSize: "3rem", lineHeight: 1, color: "#38bdf8" }}>{bar}</div>
            </div>
          </SectionCard>
          <div className="grid grid-cols-2 gap-3">
            {[0,1].map(i => <PlayerCard key={i} name={names[i]} score={lives[i as 0|1]} scoreSuffix="/lives" turn={i===0} active={turn===i} />)}
          </div>
        </>
      )}
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#38bdf8", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnLM ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={`— stay under ${bar}`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        disabled={isBotTurnLM || over} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Snakes & Ladders Scorer (Flight Club) ───────────────────────────────────────
// A real 30-square board, laid out boustrophedon (row 1 reads right-to-left
// from the top since square 30 is the finish) exactly like the physical
// game. One dart per turn: any live segment (1-20) converts to a 1-6 "roll"
// (Bull = 6), Miss wastes the turn. Land exactly on a ladder foot and you
// climb; land on a snake head and you slide down. First to square 30 wins.
const SL_LADDERS: Record<number, number> = { 3: 16, 8: 22 };
const SL_SNAKES: Record<number, number> = { 19: 4, 27: 12 };
const SL_ROWS: number[][] = [
  [25, 26, 27, 28, 29, 30],
  [24, 23, 22, 21, 20, 19],
  [13, 14, 15, 16, 17, 18],
  [12, 11, 10, 9, 8, 7],
  [1, 2, 3, 4, 5, 6],
];
function rollFromDart(dart: Dart): number {
  if (dart.segment === 0) return 0;
  if (dart.segment === 25) return 6;
  const r = dart.segment % 6;
  return r === 0 ? 6 : r;
}
export function SnakesLaddersScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const [pos, setPos] = useSnapState<[number, number]>("SnakesLaddersScorer.pos", [1, 1]);
  const [turn, setTurn] = useSnapState<0 | 1>("SnakesLaddersScorer.turn", 0);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));
  const [over, setOver] = useSnapState("SnakesLaddersScorer.over", false);

  const handleDart = (dart: Dart) => {
    if (over) return;
    const roll = rollFromDart(dart);
    if (roll === 0) {
      setFlash(`${names[turn]} misses the board — stays put.`);
      safeTimeout(() => setFlash(null), 1400);
      setTurn(t => t===0?1:0);
      return;
    }
    let np = Math.min(30, pos[turn] + roll);
    let msg = `${names[turn]} rolls a ${roll} — moves to ${np}`;
    if (SL_LADDERS[np] != null) { msg += `. Ladder! Climbs to ${SL_LADDERS[np]}`; np = SL_LADDERS[np]; }
    else if (SL_SNAKES[np] != null) { msg += `. Snake! Slides down to ${SL_SNAKES[np]}`; np = SL_SNAKES[np]; }
    setPos(prev => { const n: [number, number] = [...prev] as [number, number]; n[turn] = np; return n; });
    setFlash(msg);
    safeTimeout(() => setFlash(null), 1800);
    if (np >= 30) {
      setOver(true);
      safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "snakes_ladders" } }); onWin(turn, `${names[turn]} reaches square 30 first!`); }, 400);
      return;
    }
    setTurn(t => t===0?1:0);
  };

  const handleDartRefSL = useRef(handleDart);
  useEffect(() => { handleDartRefSL.current = handleDart; });
  const isBotTurnSL = !!botConfig && turn === 1 && !over;
  useEffect(() => {
    if (!botConfig || turn !== 1 || over) return;
    const t1 = safeTimeout(() => handleDartRefSL.current(botSnakesLaddersDart(botConfig)), 900);
    return () => clearTimeout(t1);
  }, [turn, botConfig, over]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Snakes & Ladders" sub="First to square 30"
        rules="One dart a turn. Any number converts to a roll of 1–6 (the bull is 6). Land on a ladder to climb, a snake to slide. First to square 30 wins."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: pos[i], unit: "/30", line: { label: "To go", value: 30 - pos[i] }, stats: [{ label: "Square", value: pos[i] }, { label: "Lead", value: pos[i] - pos[i === 0 ? 1 : 0] }] })) as [any, any]}
        panel={<SnakesLaddersBoard rows={SL_ROWS} ladders={SL_LADDERS} snakes={SL_SNAKES} positions={pos} />}
        note={flash ?? "Throw any number for your roll"}
        visitDarts={[]} visitLabel="Square" visitValue={pos[turn]}
        disabled={isBotTurnSL || over} waitingMsg={isBotTurnSL ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => {}}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <LayoutGrid className="w-8 h-8 mx-auto mb-2" style={{ color: "#4ade80" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Snakes &amp; Ladders</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          One dart, any number — it converts to a 1-6 roll (Bull = 6). Land on a ladder and climb, land on a snake and slide. First to square 30 wins.
        </p>
      </div>
      {newScoringUI ? (
        <SnakesLaddersBoard rows={SL_ROWS} ladders={SL_LADDERS} snakes={SL_SNAKES} positions={pos} />
      ) : (
        <SectionCard>
          <div className="flex flex-col gap-1">
            {SL_ROWS.map((row, ri) => (
              <div key={ri} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${row.length},1fr)` }}>
                {row.map(n => (
                  <div key={n} style={{
                    aspectRatio: "1", borderRadius: "0.4rem", display: "flex", alignItems: "center", justifyContent: "center",
                    fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: "0.6rem", position: "relative",
                    background: SL_LADDERS[n] != null ? "rgba(74,222,128,0.12)" : SL_SNAKES[n] != null ? "rgba(248,113,113,0.12)" : "rgba(255,255,255,0.03)",
                    border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.4)",
                  }}>
                    {SL_LADDERS[n] != null ? "🪜" : SL_SNAKES[n] != null ? "🐍" : n}
                    {pos[0] === n && <span style={{ position:"absolute", top:1, left:1, fontSize:"0.55rem" }}>🟢</span>}
                    {pos[1] === n && <span style={{ position:"absolute", bottom:1, right:1, fontSize:"0.55rem" }}>🟣</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </SectionCard>
      )}
      <div className="grid grid-cols-2 gap-3">
        <PlayerCard name={names[0]} score={pos[0]} scoreSuffix="/30" turn={true} active={turn===0} />
        <PlayerCard name={names[1]} score={pos[1]} scoreSuffix="/30" turn={false} active={turn===1} />
      </div>
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#4ade80", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnSL ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg="— throw any number for your roll" />}
      <DartInputBoard seat={turn} visitDartCount={0} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => {}}
        disabled={isBotTurnSL || over} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Quackshot Scorer (Flight Club) ──────────────────────────────────────────────
// 8 rounds of 3-dart visits, alternating turns. Zones score from the centre
// out: Double Bull +3, Bull +2, Inner Single +1, Treble -2, Outer Single -1,
// Double 0, Miss 0 — the treble is a deliberate trap, worth less than
// missing wide, so the smart play is to hold for the bull rather than
// swinging for a big number. Highest total after 8 rounds wins.
function quackZoneValue(dart: Dart): number {
  if (dart.segment === 25) return dart.multiplier === 2 ? 3 : 2; // double bull / bull
  if (dart.multiplier === 3) return -2; // treble
  if (dart.multiplier === 2) return 0; // double
  if (dart.multiplier === 1) return dart.ring === "outer" ? -1 : 1; // inner single (default) vs outer single
  return 0; // miss
}
export function QuackshotScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { rounds?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const totalRounds = config?.rounds ?? 8;
  const [round, setRound] = useSnapState("QuackshotScorer.round", 1);
  const [scores, setScores] = useSnapState<[number, number]>("QuackshotScorer.scores", [0, 0]);
  const [turn, setTurn] = useSnapState<0 | 1>("QuackshotScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("QuackshotScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));
  const [over, setOver] = useSnapState("QuackshotScorer.over", false);

  const handleDart = (dart: Dart) => {
    if (over || visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const visitTotal = nv.reduce((s, d) => s + quackZoneValue(d), 0);
      // Computed directly (not via a setScores functional updater) so the
      // final-round branch below can safely read the up-to-date total —
      // calling onWin from inside a setState updater trips React's "Cannot
      // update a component while rendering a different component" warning,
      // since onWin ultimately updates the parent match screen.
      const ns: [number, number] = [...scores] as [number, number];
      ns[turn] += visitTotal;
      setScores(ns);
      setFlash(`${names[turn]}'s visit: ${visitTotal >= 0 ? "+" : ""}${visitTotal}`);
      safeTimeout(() => setFlash(null), 1600);
      setVisitDarts([]);
      if (turn === 1) {
        const nextRound = round + 1;
        if (nextRound > totalRounds) {
          setOver(true);
          safeTimeout(() => {
            const winner: 0 | 1 | null = ns[0] === ns[1] ? null : (ns[0] > ns[1] ? 0 : 1);
            onPracticeStats?.({ sessionData: { mode: "quackshot" } });
            if (winner !== null) {
              onWin(winner, `Wins ${Math.max(ns[0], ns[1])} to ${Math.min(ns[0], ns[1])} after ${totalRounds} rounds!`);
            } else {
              onWin(0, `Tied at ${ns[0]} after ${totalRounds} rounds!`);
            }
          }, 500);
          setTurn(0);
          return;
        }
        setRound(nextRound);
      }
      setTurn(t => t===0?1:0);
    }
  };

  const handleDartRefQS = useRef(handleDart);
  useEffect(() => { handleDartRefQS.current = handleDart; });
  const isBotTurnQS = !!botConfig && turn === 1 && round <= totalRounds && !over;
  useEffect(() => {
    if (!botConfig || turn !== 1 || round > totalRounds || over) return;
    const [d1, d2, d3] = botQuackshotVisit(botConfig);
    const t1 = safeTimeout(() => handleDartRefQS.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefQS.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefQS.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig, round, over]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Quackshot" sub={`Round ${Math.min(round, totalRounds)} of ${totalRounds}`}
        rules="Aim for the bull: double bull +3, bull +2, the inner (small) single +1. The treble is a trap at −2 and the outer single −1. Highest score after the last round wins."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: scores[i], line: { label: "Round", value: `${Math.min(round, totalRounds)}/${totalRounds}` }, stats: [{ label: "Lead", value: scores[i] - scores[i === 0 ? 1 : 0] }, { label: "Rounds left", value: Math.max(0, totalRounds - round + 1) }] })) as [any, any]}
        note={flash ?? "Aim for the bull · watch the treble trap"}
        visitDarts={visitDarts} disabled={isBotTurnQS || over} waitingMsg={isBotTurnQS ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        ringMode onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Target className="w-8 h-8 mx-auto mb-2" style={{ color: "#ff9219" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Quackshot</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          {totalRounds} rounds, highest score wins — but the treble is a trap: it's worth less than missing wide. Aim for the bull.
        </p>
      </div>
      <SectionCard>
        <div className="grid grid-cols-3 gap-1.5 text-center" style={{ maxWidth: "320px", margin: "0 auto" }}>
          {[
            { label: "D-Bull", val: "+3", color: "#4ade80" },
            { label: "Bull", val: "+2", color: "#4ade80" },
            { label: "Inner", val: "+1", color: "#4ade80" },
            { label: "Treble", val: "−2", color: "#f87171" },
            { label: "Outer", val: "−1", color: "#f87171" },
            { label: "Dbl/Miss", val: "0", color: "rgba(255,255,255,0.5)" },
          ].map((z, i) => (
            <div key={i} style={{ padding: "4px 2px", borderRadius: 6, background: "rgba(255,255,255,0.03)", border: `1px solid ${z.color}55` }}>
              <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.5rem", fontWeight: 700, color: "rgba(255,255,255,0.4)", textTransform: "uppercase" }}>{z.label}</div>
              <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.72rem", fontWeight: 800, color: z.color }}>{z.val}</div>
            </div>
          ))}
        </div>
      </SectionCard>
      <div className="text-center text-xs uppercase tracking-widest font-bold" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>
        Round {Math.min(round, totalRounds)} of {totalRounds}
      </div>
      {newScoringUI ? (
        <TrackStats items={[
          { label: names[0], value: `${scores[0]}`, playerIdx: 0, active: turn === 0 },
          { label: names[1], value: `${scores[1]}`, playerIdx: 1, active: turn === 1 },
        ]} />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <PlayerCard name={names[0]} score={scores[0]} turn={true} active={turn===0} />
          <PlayerCard name={names[1]} score={scores[1]} turn={false} active={turn===1} />
        </div>
      )}
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#ff9219", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnQS ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg="— aim for the bull, watch the treble trap" />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        distinguishSingleRing
        disabled={isBotTurnQS || over} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Fight Game Scorer (Dartsee) ──────────────────────────────────────────────────
// Each player is assigned a random distinct power number (1-20) at the
// start, visible to both. Hitting your opponent's number damages them;
// hitting your own heals you. Both start at 9 HP — first to reduce their
// opponent to 0 wins.
export function FightGameScorer({ p1Name, p2Name, config, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; config?: { hp?: number }; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const names = [p1Name, p2Name];
  const maxHp = config?.hp ?? 9;
  const [nums] = useSnapState<[number, number]>("FightGameScorer.nums", assignDonkeyNums);
  const [hp, setHp] = useSnapState<[number, number]>("FightGameScorer.hp", [maxHp, maxHp]);
  const [turn, setTurn] = useSnapState<0 | 1>("FightGameScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("FightGameScorer.visitDarts", []);
  const [flash, setFlash] = useState<string | null>(null);
  useOnUndo(() => setFlash(null));
  const [over, setOver] = useSnapState("FightGameScorer.over", false);

  const handleDart = (dart: Dart) => {
    if (over || visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    const other: 0 | 1 = turn === 0 ? 1 : 0;
    if (dart.segment === nums[other]) {
      const dmg = dart.multiplier;
      setHp(prev => {
        if (prev[other] <= 0) return prev; // already finished off — don't re-fire onWin
        const nh: [number, number] = [...prev] as [number, number];
        nh[other] = Math.max(0, nh[other] - dmg);
        if (nh[other] <= 0) {
          setOver(true);
          safeTimeout(() => { onPracticeStats?.({ sessionData: { mode: "fight_game" } }); onWin(turn, `${names[turn]} finishes off ${names[other]}!`); }, 500);
        }
        return nh;
      });
      setFlash(`${names[turn]} hits ${names[other]}'s number — ${dmg} damage!`);
    } else if (dart.segment === nums[turn]) {
      const heal = dart.multiplier;
      setHp(prev => {
        const nh: [number, number] = [...prev] as [number, number];
        nh[turn] = Math.min(maxHp, nh[turn] + heal);
        return nh;
      });
      setFlash(`${names[turn]} hits their own number — heals ${heal}!`);
    }
    safeTimeout(() => setFlash(null), 1400);
    if (nv.length === 3) { setVisitDarts([]); setTurn(t => t===0?1:0); }
  };

  const handleDartRefFG = useRef(handleDart);
  useEffect(() => { handleDartRefFG.current = handleDart; });
  const otherTurnFG: 0 | 1 = turn === 0 ? 1 : 0;
  const isBotTurnFG = !!botConfig && turn === 1 && hp[1] > 0 && !over;
  useEffect(() => {
    if (!botConfig || turn !== 1 || hp[1] <= 0 || over) return;
    const [d1, d2, d3] = botFightGameVisit(nums[1], nums[0], hp[1], botConfig);
    const t1 = safeTimeout(() => handleDartRefFG.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefFG.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefFG.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // hp is deliberately NOT a dependency here — see the identical note in
    // HareHoundsScorer. The bot's visit is computed once from hp[1] at the
    // start of its turn; hp changes on almost every bot dart (it's aiming at
    // exactly the numbers that damage/heal), so including it made nearly
    // every scoring dart restart the whole 3-dart sequence from scratch.
    // nums never changes after mount, so it's harmless either way — left out
    // for consistency with the same fix elsewhere.
  }, [turn, botConfig, over]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Fight Game" sub={`${maxHp} HP each`}
        rules="Each fighter has a number. Hit your rival's number to damage them; hit your own to heal. Knock their HP to zero to win."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: hp[i], unit: "HP", out: hp[i] <= 0, line: { label: "Number", value: nums[i] }, stats: [{ label: "HP", value: `${hp[i]}/${maxHp}` }, { label: "Lead", value: hp[i] - hp[i === 0 ? 1 : 0] }] })) as [any, any]}
        note={flash ?? `Hit ${nums[otherTurnFG]} to attack · ${nums[turn]} to heal`}
        visitDarts={visitDarts} disabled={isBotTurnFG || over} waitingMsg={isBotTurnFG ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        targets={[nums[otherTurnFG], nums[turn]]} targetLabels={[`${nums[otherTurnFG]} · attack`, `${nums[turn]} · heal`]}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider" />
      <div className="text-center">
        <Flame className="w-8 h-8 mx-auto mb-2" style={{ color: "#ff6b6b" }} />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Fight Game</h2>
        <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.35)" }}>
          {names[0]} fights on {nums[0]}, {names[1]} fights on {nums[1]}. Hit your rival's number to damage them, hit your own to heal. {maxHp} HP each.
        </p>
      </div>
      {newScoringUI ? (
        <div className="grid grid-cols-2 gap-3">
          <ScoreTower label={`${names[0]} · #${nums[0]}`} value={hp[0]} max={maxHp} playerIdx={0} active={turn===0} countsDown={false} sub="HP" />
          <ScoreTower label={`${names[1]} · #${nums[1]}`} value={hp[1]} max={maxHp} playerIdx={1} active={turn===1} countsDown={false} sub="HP" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <PlayerCard name={names[0]} score={hp[0]} scoreSuffix=" HP" turn={true} active={turn===0} sub={`Number: ${nums[0]}`} />
          <PlayerCard name={names[1]} score={hp[1]} scoreSuffix=" HP" turn={false} active={turn===1} sub={`Number: ${nums[1]}`} />
        </div>
      )}
      {flash && <div className="text-center font-bold text-sm" style={{ color: "#ff6b6b", fontFamily: "Oswald, sans-serif" }}>{flash}</div>}
      {isBotTurnFG ? <TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…" />
        : <TurnBanner name={names[turn]} turn={turn} msg={`— hit ${nums[otherTurnFG]} to attack, ${nums[turn]} to heal`} />}
      <VisitDarts darts={visitDarts} />
      <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
        onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
        onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
        highlightSegments={[nums[0], nums[1]]}
        disabled={isBotTurnFG || over} />
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Snooker Darts ──────────────────────────────────────────────────────────────
const SNOOKER_BALLS: { label: string; value: number; segs: number[]; color: string; emoji: string }[] = [
  ...Array.from({ length: 15 }, () => ({ label: "Red", value: 1, segs: [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15], color: "#dc2626", emoji: "🔴" })),
  { label: "Yellow", value: 2, segs: [2], color: "#fde047", emoji: "🟡" },
  { label: "Green",  value: 3, segs: [3], color: "#22c55e", emoji: "🟢" },
  { label: "Brown",  value: 4, segs: [4], color: "#a16207", emoji: "🟤" },
  { label: "Blue",   value: 5, segs: [5], color: "#3b82f6", emoji: "🔵" },
  { label: "Pink",   value: 6, segs: [6], color: "#ec4899", emoji: "🩷" },
  { label: "Black",  value: 7, segs: [7], color: "#4b5563", emoji: "⚫" },
];

function botSnookerDart(segs: number[], cfg: BotConfig): Dart {
  if (Math.random() > cfg.hitAcc) return { segment: 0, multiplier: 1, value: 0, label: "Miss" };
  const seg = segs[Math.floor(Math.random() * Math.min(3, segs.length))];
  return { segment: seg, multiplier: 1, value: seg, label: `${seg}` };
}

export function SnookerScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const [ballIdx,    setBallIdx]    = useSnapState("SnookerScorer.ballIdx", 0);
  const [half,       setHalf]       = useSnapState<0|1>("SnookerScorer.half", 0);
  const [scores,     setScores]     = useSnapState<[number,number]>("SnookerScorer.scores", [0,0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("SnookerScorer.visitDarts", []);
  const [potted,     setPotted]     = useSnapState("SnookerScorer.potted", false);
  const names = [p1Name, p2Name];
  const ball  = SNOOKER_BALLS[ballIdx];
  const ballIdxRef = useRef(ballIdx); ballIdxRef.current = ballIdx;
  const halfRef    = useRef(half);    halfRef.current    = half;
  const isBotTurnSnk = !!botConfig && half === 1;

  const doAdvance = (wasHit: boolean, bi: number, h: 0|1) => {
    if (wasHit) setScores(prev => { const ns:[number,number]=[...prev] as [number,number]; ns[h]+=SNOOKER_BALLS[bi].value; return ns; });
    setVisitDarts([]);
    setPotted(false);
    if (h === 0) {
      setHalf(1);
    } else if (bi + 1 < SNOOKER_BALLS.length) {
      setBallIdx(bi + 1);
      setHalf(0);
    } else {
      safeTimeout(() => {
        setScores(sc => { onPracticeStats?.({ sessionData: { mode: "snooker_darts" } }); onWin(sc[0] >= sc[1] ? 0 : 1, `${sc[0]}–${sc[1]} pts`); return sc; });
      }, 400);
    }
  };

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3 || potted) return;
    const hit = ball.segs.includes(dart.segment);
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (hit) { setPotted(true); return; }
    if (nv.length === 3) doAdvance(false, ballIdx, half);
  };

  useEffect(() => {
    if (!potted) return;
    const bi = ballIdxRef.current; const h = halfRef.current;
    const t = safeTimeout(() => doAdvance(true, bi, h), 600);
    return () => clearTimeout(t);
  }, [potted]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDartRefSnk = useRef<(d: Dart) => void>(() => {});
  useEffect(() => { handleDartRefSnk.current = handleDart; });
  useEffect(() => {
    if (!botConfig || half !== 1) return;
    const segs = SNOOKER_BALLS[ballIdx].segs;
    const t1 = safeTimeout(() => handleDartRefSnk.current(botSnookerDart(segs, botConfig)), 700);
    const t2 = safeTimeout(() => handleDartRefSnk.current(botSnookerDart(segs, botConfig)), 1400);
    const t3 = safeTimeout(() => handleDartRefSnk.current(botSnookerDart(segs, botConfig)), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [half, ballIdx, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const isRed = ballIdx < 15;
  const redCount = Math.min(ballIdx + 1, 15);

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Snooker Darts" sub={isRed ? `Red ${redCount} of 15` : `${ball.label} ball`}
        rules="Pot the 15 reds by hitting any of 1–15, then the colours in order on their own numbers. Each pot scores the ball's value. Highest total wins."
        names={[p1Name, p2Name]} turn={half}
        cards={[0, 1].map(i => ({ score: scores[i], unit: "pts", line: { label: "On", value: isRed ? `Red ${redCount}/15` : ball.label }, stats: [{ label: "Ball", value: `+${ball.value}` }, { label: "Lead", value: scores[i] - scores[i === 0 ? 1 : 0] }] })) as [any, any]}
        targets={isRed ? undefined : ball.segs}
        panel={<div className="mp-balls">{SNOOKER_BALLS.map((b, i) => <i key={i} style={{ background: b.color, opacity: i < ballIdx ? 0.2 : i === ballIdx ? 1 : 0.4, boxShadow: i === ballIdx ? `0 0 8px ${b.color}` : "none" }} />)}</div>}
        note={potted ? "Potted!" : `${ball.emoji} ${isRed ? "Any of 1–15" : `Aim at ${ball.segs[0]}`} · +${ball.value}`}
        visitDarts={visitDarts} disabled={isBotTurnSnk || potted} waitingMsg={isBotTurnSnk ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && !potted && setVisitDarts(p => p.slice(0, -1))}
        highlight={ball.segs} allowed={ball.segs} onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider"/>
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{fontFamily:"Oswald,sans-serif"}}>Snooker Darts</h2>
          <div className="flex items-center justify-center gap-2 mt-1">
            <span className="text-lg">{ball.emoji}</span>
            <span className="font-black text-sm" style={{fontFamily:"Oswald,sans-serif", color:ball.color}}>
              {isRed ? `Red ${redCount}/15` : ball.label}
            </span>
            <span className="text-xs font-bold px-1.5 py-0.5 rounded" style={{fontFamily:"Oswald,sans-serif", background:`${ball.color}22`, color:ball.color, fontSize:"0.6rem"}}>+{ball.value}pt</span>
          </div>
          <p className="text-xs mt-1" style={{color:"rgba(255,255,255,0.3)"}}>
            {isRed ? "Hit any segment 1–15 to pot" : `Aim at segment ${ball.segs[0]}`}
          </p>
        </div>
        <div className="flex gap-0.5 justify-center flex-wrap px-2">
          {SNOOKER_BALLS.map((b, i) => (
            <div key={i} className="w-2 h-2 rounded-full" style={{
              background: b.color,
              opacity: i < ballIdx ? 0.2 : i === ballIdx ? 1 : 0.35,
              boxShadow: i === ballIdx ? `0 0 6px ${b.color}` : "none",
            }}/>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i=><PlayerCard key={i} name={names[i]} score={scores[i]} scoreSuffix=" pts" turn={i===0} active={half===i}/>)}
        </div>
        {potted && <div className="text-center font-bold text-sm" style={{color:"#22c55e",fontFamily:"Oswald,sans-serif"}}>Potted! 🎯</div>}
        <TurnBanner name={names[half]} turn={half} msg={isBotTurnSnk?"— CPU THROWING…":`— aim at ${isRed?"1–15":ball.segs[0]}`}/>
        <VisitDarts darts={visitDarts}/>
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={half} visitDartCount={visitDarts.length} onDart={handleDart} onMiss={()=>handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={()=>visitDarts.length>0&&!potted&&setVisitDarts(p=>p.slice(0,-1))}
          highlightSegments={ball.segs} activeSegments={ball.segs} disabled={isBotTurnSnk||potted}/>
        <AbandonBtn onAbandon={onAbandon}/>
      </div>}
    />
  );
}

// ── JDC Challenge 41 ──────────────────────────────────────────────────────────
export function JDCChallenge41Scorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const SH1 = [10,11,12,13,14,15];
  const DBL = [...Array.from({length:20},(_,i)=>i+1), 25];
  const SH2 = [15,16,17,18,19,20];
  const [phase, setPhase]           = useSnapState<"sh1"|"dbl"|"sh2">("JDCChallenge41Scorer.phase", "sh1");
  const [scores, setScores]         = useSnapState<[number,number]>("JDCChallenge41Scorer.scores", [0,0]);
  const [turn, setTurn]             = useSnapState<0|1>("JDCChallenge41Scorer.turn", 0);
  const [idx, setIdx]               = useSnapState("JDCChallenge41Scorer.idx", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("JDCChallenge41Scorer.visitDarts", []);
  const [shHits, setShHits]         = useSnapState("JDCChallenge41Scorer.shHits", {s:false,d:false,t:false});
  const [msg, setMsg]               = useState("");
  useOnUndo(() => setMsg(""));
  const names = [p1Name, p2Name];
  const handleDartRefJDC = useRef<(d: Dart) => void>(() => {});
  const isBotTurnJDC = !!botConfig && turn === 1;
  const phaseArr = phase==="sh1"?SH1:phase==="dbl"?DBL:SH2;
  const target   = phaseArr[idx];

  const advance = useCallback((pts: number) => {
    setScores(prev => {
      const ns:[number,number]=[...prev] as [number,number];
      ns[turn] += pts;
      const nextTurn: 0|1 = turn===0?1:0;
      if (turn===1) {
        const nextIdx = idx+1;
        if (nextIdx >= phaseArr.length) {
          if (phase==="sh1") { setPhase("dbl"); setIdx(0); }
          else if (phase==="dbl") { setPhase("sh2"); setIdx(0); }
          else {
            safeTimeout(()=>{ onPracticeStats?.({sessionData:{mode:"jdc41"}}); onWin(ns[0]>=ns[1]?0:1,`${ns[0]} vs ${ns[1]} pts`); },300);
          }
        } else setIdx(nextIdx);
        setTurn(0);
      } else setTurn(nextTurn);
      setVisitDarts([]); setShHits({s:false,d:false,t:false});
      return ns;
    });
  }, [turn, idx, phase, phaseArr, onWin, onPracticeStats]);

  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length>=3) return;
    const nv=[...visitDarts,dart];
    if (phase==="dbl") {
      if (dart.segment===target&&dart.multiplier===2) { setMsg(`D${target}! ✓`); safeTimeout(()=>setMsg(""),1500); advance(target*2); return; }
      setVisitDarts(nv);
      if (nv.length===3) { setMsg("Missed!"); safeTimeout(()=>setMsg(""),1200); advance(0); }
      return;
    }
    const nh={s:shHits.s||(dart.segment===target&&dart.multiplier===1),d:shHits.d||(dart.segment===target&&dart.multiplier===2),t:shHits.t||(dart.segment===target&&dart.multiplier===3)};
    const pts=dart.segment===target?dart.value:0;
    if(pts>0)setShHits(nh);
    if(nh.s&&nh.d&&nh.t){setMsg(`SHANGHAI ${target}! 🎯`);safeTimeout(()=>setMsg(""),2000);advance(nv.reduce((a,d)=>a+(d.segment===target?d.value:0),0)+50);return;}
    setVisitDarts(nv);
    if(nv.length===3){advance(nv.reduce((a,d)=>a+(d.segment===target?d.value:0),0));}
  },[visitDarts,phase,target,shHits,turn,advance]);

  useEffect(() => { handleDartRefJDC.current = handleDart; });
  useEffect(() => {
    if (!botConfig || turn !== 1) return;
    const [d1, d2, d3] = botJDCVisit(phase, target, botConfig);
    const t1 = safeTimeout(() => handleDartRefJDC.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefJDC.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefJDC.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const label=phase==="sh1"?`Phase 1 — Shanghai ${SH1[0]}–${SH1.at(-1)}`
    :phase==="dbl"?`Phase 2 — Doubles ${DBL[0]}–D${DBL.at(-1)}`
    :`Phase 3 — Shanghai ${SH2[0]}–${SH2.at(-1)}`;

  if (newScoringUI) {
    return (
      <ModernParty
        heading="JDC Challenge 41" sub={label}
        rules="Three phases: Shanghai on 10–15, then doubles, then Shanghai on 15–20. Score what you hit on each target. A Shanghai (single, double and treble of the target in one visit) scores a bonus."
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: scores[i], line: { label: "Target", value: phase === "dbl" ? `D${target}` : target }, stats: [{ label: "Phase", value: phase === "sh1" ? "1/3" : phase === "dbl" ? "2/3" : "3/3" }, { label: "S·D·T", value: i === turn && phase !== "dbl" ? `${shHits.s ? "✓" : "·"}${shHits.d ? "✓" : "·"}${shHits.t ? "✓" : "·"}` : "–" }] })) as [any, any]}
        targets={[target]}
        panel={<TargetChips items={phaseArr.map(t => phase === "dbl" ? `D${t}` : String(t))} current={idx} />}
        note={msg || (phase === "dbl" ? `Hit D${target}` : `Aim at ${target}`)}
        visitDarts={visitDarts} disabled={isBotTurnJDC} waitingMsg={isBotTurnJDC ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={[target]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider"/>
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{fontFamily:"Oswald,sans-serif"}}>JDC Challenge 41</h2>
          <p className="text-sm" style={{color:"#ffd24a",fontFamily:"Oswald,sans-serif"}}>{label}</p>
          <p className="text-sm mt-1" style={{color:"rgba(255,255,255,0.5)",fontFamily:"Oswald,sans-serif"}}>
            Target: <strong style={{color:"#fff"}}>{phase==="dbl"?`D${target}`:target}</strong>
            {phase!=="dbl"&&<span className="ml-3 text-xs" style={{color:"rgba(255,255,255,0.3)"}}>S:{shHits.s?"✓":"○"} D:{shHits.d?"✓":"○"} T:{shHits.t?"✓":"○"}</span>}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">{[0,1].map(i=><PlayerCard key={i} name={names[i]} score={scores[i]} turn={i===0} active={turn===i}/>)}</div>
        {msg&&<div className="text-center font-bold text-sm" style={{color:"#ffd24a",fontFamily:"Oswald,sans-serif"}}>{msg}</div>}
        <TurnBanner name={names[turn]} turn={turn} msg={isBotTurnJDC?"— CPU THROWING…":phase==="dbl"?`— hit D${target}!`:`— aim at ${target}`}/>
        <VisitDarts darts={visitDarts}/>
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart} onMiss={()=>handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={()=>visitDarts.length>0&&setVisitDarts(p=>p.slice(0,-1))} highlightSegments={[target]} disabled={isBotTurnJDC}/>
        <AbandonBtn onAbandon={onAbandon}/>
      </div>}
    />
  );
}

// ── Exponential Bundle ─────────────────────────────────────────────────────────
export function ExponentialBundleScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const TARGETS=[7,8,9,10,11,12];
  const [tIdx,setTIdx]             = useSnapState("ExponentialBundleScorer.tIdx", 0);
  const [half,setHalf]             = useSnapState<0|1>("ExponentialBundleScorer.half", 0);
  const [scores,setScores]         = useSnapState<[number,number]>("ExponentialBundleScorer.scores", [0,0]);
  const [visitDarts,setVisitDarts] = useSnapState<Dart[]>("ExponentialBundleScorer.visitDarts", []);
  const names=[p1Name,p2Name];
  const target=TARGETS[tIdx];
  const handleDartRefExp = useRef<(d: Dart) => void>(() => {});
  const isBotTurnExp = !!botConfig && half === 1;

  const handleDart=useCallback((dart:Dart)=>{
    if(visitDarts.length>=3)return;
    const nv=[...visitDarts,dart];
    setVisitDarts(nv);
    if(nv.length===3){
      const pts=nv.reduce((sum,d)=>d.segment!==target?sum:sum+Math.pow(target,d.multiplier),0);
      setScores(prev=>{
        const ns:[number,number]=[...prev] as [number,number];
        ns[half]+=Math.round(pts);
        if(half===1){
          if(tIdx+1>=TARGETS.length){
            safeTimeout(()=>{onPracticeStats?.({sessionData:{mode:"exponential_bundle"}});onWin(ns[0]>=ns[1]?0:1,`${ns[0].toLocaleString()} vs ${ns[1].toLocaleString()}`);},300);
          } else {setTIdx(t=>t+1);setHalf(0);}
        } else setHalf(1);
        return ns;
      });
      setVisitDarts([]);
    }
  },[visitDarts,target,half,tIdx,onWin,onPracticeStats]);

  useEffect(() => { handleDartRefExp.current = handleDart; });
  useEffect(() => {
    if (!botConfig || half !== 1) return;
    const [d1, d2, d3] = botExponentialVisit(target, botConfig);
    const t1 = safeTimeout(() => handleDartRefExp.current(d1), 700);
    const t2 = safeTimeout(() => handleDartRefExp.current(d2), 1400);
    const t3 = safeTimeout(() => handleDartRefExp.current(d3), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [half, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Exponential Bundle" sub={`Round ${tIdx + 1} of 6`}
        rules="Each round has a target. A single scores the number, a double scores it squared and a treble scores it cubed. Highest total wins."
        names={[p1Name, p2Name]} turn={half}
        cards={[0, 1].map(i => ({ score: scores[i], line: { label: "Target", value: target }, stats: [{ label: "Round", value: `${tIdx + 1}/6` }, { label: "Treble", value: target * target * target }] })) as [any, any]}
        targets={[target]}
        panel={<TargetChips items={TARGETS.map(String)} current={tIdx} />}
        note={`${target} · S ${target} · D ${target * target} · T ${target * target * target}`}
        visitDarts={visitDarts} visitValue={visitDarts.reduce((t, d) => d.segment !== target ? t : t + Math.pow(target, d.multiplier), 0)}
        disabled={isBotTurnExp} waitingMsg={isBotTurnExp ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={[target]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider"/>
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{fontFamily:"Oswald,sans-serif"}}>Exponential Bundle</h2>
          <p className="text-sm" style={{color:"#ffd24a",fontFamily:"Oswald,sans-serif"}}>Round {tIdx+1}/6 — Target: <strong>{target}</strong></p>
          <p className="text-xs" style={{color:"rgba(255,255,255,0.3)"}}>S={target} · D={target}²={target*target} · T={target}³={target*target*target} per dart</p>
        </div>
        <div className="grid grid-cols-2 gap-3">{[0,1].map(i=><PlayerCard key={i} name={names[i]} score={scores[i]} turn={i===0} active={half===i}/>)}</div>
        <TurnBanner name={names[half]} turn={half} msg={isBotTurnExp?"— CPU THROWING…":`— aim at ${target} (doubles & trebles score BIG)`}/>
        <VisitDarts darts={visitDarts}/>
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={half} visitDartCount={visitDarts.length} onDart={handleDart} onMiss={()=>handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={()=>visitDarts.length>0&&setVisitDarts(p=>p.slice(0,-1))} highlightSegments={[target]} disabled={isBotTurnExp}/>
        <AbandonBtn onAbandon={onAbandon}/>
      </div>}
    />
  );
}

// ── Shooting Gallery ───────────────────────────────────────────────────────────
export function ShootingGalleryScorer({ p1Name, p2Name, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const ROUNDS=5;
  const rng=()=>Math.floor(Math.random()*10)+121;
  const [round,setRound]             = useSnapState("ShootingGalleryScorer.round", 0);
  const [half,setHalf]               = useSnapState<0|1>("ShootingGalleryScorer.half", 0);
  const [scores,setScores]           = useSnapState<[number,number]>("ShootingGalleryScorer.scores", [0,0]);
  const [dartCount,setDartCount]     = useSnapState("ShootingGalleryScorer.dartCount", 0);
  const [roundTarget,setRoundTarget] = useSnapState("ShootingGalleryScorer.roundTarget", rng);
  const [remain,setRemain]           = useSnapState("ShootingGalleryScorer.remain", ()=>roundTarget);
  const [msg,setMsg]                 = useState("");
  useOnUndo(() => setMsg(""));
  const [sgHistory,setSgHistory]     = useSnapState<{remain:number,dartCount:number}[]>("ShootingGalleryScorer.sgHistory", []);
  const names=[p1Name,p2Name];
  const handleDartRefSG = useRef<(d: Dart) => void>(() => {});
  const isBotTurnSG = !!botConfig && half === 1;

  const nextPlayer=useCallback((dartsUsed:number)=>{
    setScores(prev=>{
      const ns:[number,number]=[...prev] as [number,number];
      ns[half]+=dartsUsed;
      if(half===1){
        if(round+1>=ROUNDS){
          safeTimeout(()=>{onPracticeStats?.({sessionData:{mode:"shooting_gallery"}});onWin(ns[0]<=ns[1]?0:1,`${ns[0]} vs ${ns[1]} darts`);},300);
        } else {
          const next=rng();
          setRound(r=>r+1);setRoundTarget(next);setRemain(next);setHalf(0);
        }
      } else {setRemain(roundTarget);setHalf(1);}
      setDartCount(0);
      return ns;
    });
  },[half,round,roundTarget,onWin,onPracticeStats]);

  const handleDart=useCallback((dart:Dart)=>{
    const dc=dartCount+1;
    const nr=remain-dart.value;
    if(nr===0&&dart.multiplier===2){setSgHistory([]);setMsg(`Checkout in ${dc}! 🎯`);safeTimeout(()=>setMsg(""),2000);nextPlayer(dc);return;}
    if(nr<0||nr===1){setSgHistory([]);setMsg("Bust! +10");safeTimeout(()=>setMsg(""),1500);nextPlayer(10);return;}
    setSgHistory(prev=>[...prev,{remain,dartCount}]);
    setRemain(nr);setDartCount(dc);
    if(dc>=9){setSgHistory([]);nextPlayer(10);}
  },[dartCount,remain,nextPlayer]);

  const handleSgUndo=()=>{
    if(sgHistory.length===0)return;
    const prev=sgHistory[sgHistory.length-1];
    setRemain(prev.remain);
    setDartCount(prev.dartCount);
    setSgHistory(h=>h.slice(0,-1));
  };

  useEffect(() => { handleDartRefSG.current = handleDart; });
  useEffect(() => {
    if (!botConfig || half !== 1) return;
    const t = safeTimeout(() => handleDartRefSG.current(botShootingGalleryDart(remain, botConfig)), 700);
    return () => clearTimeout(t);
  }, [half, remain, dartCount, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Shooting Gallery" sub={`Round ${round + 1} of ${ROUNDS}`}
        rules="Each round sets a checkout target. Check it out on a double in as few darts as you can; that many darts is your score. Bust or take 9+ darts and it's 10. Lowest total wins."
        names={[p1Name, p2Name]} turn={half}
        cards={[0, 1].map(i => ({ score: scores[i], unit: "darts", line: { label: "Left", value: i === half ? remain : "–" }, stats: [{ label: "Round", value: `${round + 1}/${ROUNDS}` }, { label: "Target", value: roundTarget }] })) as [any, any]}
        panel={<div className="mp-big"><small>Remaining · dart {dartCount + 1}</small><b>{remain}</b></div>}
        note={msg || "Check out on a double"}
        visitDarts={[]} dartNo={dartCount} visitLabel="Target" visitValue={roundTarget}
        disabled={isBotTurnSG} waitingMsg={isBotTurnSG ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={handleSgUndo}
        onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider"/>
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{fontFamily:"Oswald,sans-serif"}}>Shooting Gallery</h2>
          <p className="text-sm" style={{color:"#ffd24a",fontFamily:"Oswald,sans-serif"}}>Round {round+1}/{ROUNDS} — Target: <strong>{roundTarget}</strong></p>
          <p className="text-xs" style={{color:"rgba(255,255,255,0.3)"}}>Checkout in fewest darts. Bust or 9+ darts = +10. LOWEST score wins.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">{[0,1].map(i=><PlayerCard key={i} name={names[i]} score={scores[i]} scoreSuffix=" darts" turn={i===0} active={half===i}/>)}</div>
        <div className="pdc-card p-3 text-center">
          <div className="text-4xl font-black" style={{fontFamily:"Oswald,sans-serif",color:"#ffd24a"}}>{remain}</div>
          <div className="text-xs" style={{color:"rgba(255,255,255,0.3)"}}>remaining · dart {dartCount+1}</div>
        </div>
        {msg&&<div className="text-center font-bold text-sm" style={{color:"#ffd24a",fontFamily:"Oswald,sans-serif"}}>{msg}</div>}
        <TurnBanner name={names[half]} turn={half} msg={isBotTurnSG?"— CPU THROWING…":"— checkout on a double!"}/>
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={half} visitMax={9} visitDartCount={dartCount} onDart={handleDart} onMiss={()=>handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={handleSgUndo} disabled={isBotTurnSG}/>
        <AbandonBtn onAbandon={onAbandon}/>
      </div>}
    />
  );
}

// ── Dead Centre ────────────────────────────────────────────────────────────────
export function DeadCentreScorer({ p1Name, p2Name, target=300, botConfig, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string; p2Name: string; target?: number; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const [scores,setScores]         = useSnapState<[number,number]>("DeadCentreScorer.scores", [0,0]);
  const [turn,setTurn]             = useSnapState<0|1>("DeadCentreScorer.turn", 0);
  const [visitDarts,setVisitDarts] = useSnapState<Dart[]>("DeadCentreScorer.visitDarts", []);
  const [visitPts,setVisitPts]     = useSnapState("DeadCentreScorer.visitPts", 0);
  const [busted,setBusted]         = useSnapState("DeadCentreScorer.busted", false);
  const [msg,setMsg]               = useState("");
  useOnUndo(() => setMsg(""));
  const names=[p1Name,p2Name];

  const handleDart=useCallback((dart:Dart)=>{
    if(visitDarts.length>=3)return;
    const isBull=dart.segment===25;
    const nv=[...visitDarts,dart];
    setVisitDarts(nv);
    const nowBusted=busted||!isBull;
    if(!isBull){setBusted(true);setMsg(`${names[turn]} BUSTED — reset!`);safeTimeout(()=>setMsg(""),2000);}
    else setVisitPts(p=>p+dart.value);
    if(nv.length===3){
      setScores(prev=>{
        const ns:[number,number]=[...prev] as [number,number];
        if(nowBusted){ns[turn]=0;}
        else{
          ns[turn]+=visitPts+(isBull?dart.value:0);
          if(ns[turn]>=target){safeTimeout(()=>{onPracticeStats?.({sessionData:{mode:"dead_centre"}});onWin(turn,`${ns[turn]} pts!`);},200);}
        }
        return ns;
      });
      setVisitDarts([]);setVisitPts(0);setBusted(false);setTurn(t=>t===0?1:0);
    }
  },[visitDarts,visitPts,busted,turn,target,names,onWin,onPracticeStats]);

  const handleDartRefDC=useRef(handleDart);
  useEffect(()=>{handleDartRefDC.current=handleDart;});
  const isBotTurnDC=!!botConfig&&turn===1;
  useEffect(()=>{
    if(!botConfig||turn!==1)return;
    const acc=botConfig.hitAcc*0.65; // bull is harder than average target
    const mk=():Dart=>{
      if(Math.random()>acc)return{segment:0,multiplier:1,value:0,label:"Miss"};
      return Math.random()<0.4?{segment:25,multiplier:2,value:50,label:"DB"}:{segment:25,multiplier:1,value:25,label:"Bull"};
    };
    const t1=safeTimeout(()=>handleDartRefDC.current(mk()),700);
    const t2=safeTimeout(()=>handleDartRefDC.current(mk()),1400);
    const t3=safeTimeout(()=>handleDartRefDC.current(mk()),2100);
    return()=>{clearTimeout(t1);clearTimeout(t2);clearTimeout(t3);};
  },[turn,botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Dead Centre" sub={`Race to ${target}`}
        rules={`Every dart must hit the bull (25 or 50). Miss the bull with any dart and your score resets to 0. First to ${target} wins.`}
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: scores[i], unit: `/${target}`, line: { label: "To go", value: target - scores[i] }, stats: [{ label: "Visit", value: i === turn ? visitPts : "–" }, { label: "Bull only", value: "" }] })) as [any, any]}
        targets={[25]} targetLabels={["Bull"]}
        note={msg || (busted ? "Busted — back to 0" : "Bull only")} noteTone={msg || busted ? "bust" : "gold"}
        visitDarts={visitDarts} visitValue={visitPts}
        disabled={isBotTurnDC} waitingMsg={isBotTurnDC ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        highlight={[25]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider"/>
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{fontFamily:"Oswald,sans-serif"}}>Dead Centre</h2>
          <p className="text-xs" style={{color:"rgba(255,255,255,0.3)"}}>Hit Bull (25 or 50) every dart or score RESETS to 0. Race to {target}.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[0,1].map(i=><PlayerCard key={i} name={names[i]} score={scores[i]} turn={i===0} active={turn===i} sub={`${target-scores[i]} to go`}/>)}
        </div>
        {msg&&<div className="text-center font-bold text-sm" style={{color:"#ff005c",fontFamily:"Oswald,sans-serif"}}>{msg}</div>}
        {isBotTurnDC?<TurnBanner name={names[1]} turn={1} msg="— CPU THROWING…"/>:<TurnBanner name={names[turn]} turn={turn} msg="— aim at Bull only!"/>}
        {visitDarts.length>0&&<div className="text-center text-sm" style={{color:"rgba(255,255,255,0.4)",fontFamily:"Oswald,sans-serif"}}>This visit: +{visitPts}{busted?" 💥 BUSTED":""}</div>}
        <VisitDarts darts={visitDarts}/>
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart} onMiss={()=>handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={()=>visitDarts.length>0&&setVisitDarts(p=>p.slice(0,-1))} highlightSegments={[25]} disabled={isBotTurnDC}/>
        <AbandonBtn onAbandon={onAbandon}/>
      </div>}
    />
  );
}

// ── Three-in-a-Bed Scorer ──────────────────────────────────────────────────────
export function ThreeInABedScorer({ p1Name, p2Name, winsNeeded = 5, botConfig, onWin, onAbandon, newScoringUI }: {
  p1Name: string; p2Name: string; winsNeeded?: number; botConfig?: BotConfig;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const [roundWins, setRoundWins]   = useSnapState<[number,number]>("ThreeInABedScorer.roundWins", [0,0]);
  const [turn, setTurn]             = useSnapState<0|1>("ThreeInABedScorer.turn", 0);
  const [phase, setPhase]           = useSnapState<"call"|"throw">("ThreeInABedScorer.phase", "call");
  const [target, setTarget]         = useSnapState<number|null>("ThreeInABedScorer.target", null);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("ThreeInABedScorer.visitDarts", []);
  const [msg, setMsg]               = useState("");
  useOnUndo(() => setMsg(""));
  const names = [p1Name, p2Name];
  const NUMS = Array.from({length:20},(_,i)=>i+1);
  const isBotTurn3B = !!botConfig && turn === 1;

  const callTarget = (n: number) => { setTarget(n); setPhase("throw"); };

  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3 || target === null) return;
    const nd = [...visitDarts, dart];
    setVisitDarts(nd);
    if (nd.length === 3) {
      const allInBed = nd.every(d => d.segment === target && d.multiplier === 3);
      if (allInBed) {
        setMsg(`🎯 THREE-IN-A-BED! T${target}!`);
        setRoundWins(prev => {
          const n:[number,number]=[...prev] as [number,number];
          n[turn]++;
          if (n[turn] >= winsNeeded) {
            safeTimeout(() => onWin(turn, `${n[turn]} three-in-a-beds!`), 600);
          }
          return n;
        });
      } else {
        const inBedCount = nd.filter(d => d.segment === target && d.multiplier === 3).length;
        setMsg(inBedCount === 0 ? `Miss — none in T${target}` : `${inBedCount}/3 in T${target} — not enough!`);
      }
      safeTimeout(() => {
        setMsg(""); setVisitDarts([]); setTarget(null); setPhase("call");
        setTurn(t => t===0?1:0);
      }, 1800);
    }
  }, [visitDarts, target, turn, winsNeeded, onWin]);

  const handleDartRef3B = useRef(handleDart);
  useEffect(() => { handleDartRef3B.current = handleDart; });

  // Bot: auto-call a target during "call" phase
  useEffect(() => {
    if (!botConfig || turn !== 1 || phase !== "call") return;
    // Smarter bots aim higher — scale 0.25→1.0 hitAcc into num range 5→20
    const maxNum = Math.max(5, Math.round(botConfig.hitAcc * 20));
    const botNum = Math.floor(Math.random() * maxNum) + 1;
    const t = safeTimeout(() => callTarget(Math.min(20, botNum)), 600);
    return () => clearTimeout(t);
  }, [turn, phase, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bot: auto-throw 3 darts during "throw" phase
  useEffect(() => {
    if (!botConfig || turn !== 1 || phase !== "throw" || target === null) return;
    // Trebles are hard: effective accuracy is ~50% of general hitAcc
    const mk = (): Dart => {
      if (Math.random() > botConfig.hitAcc * 0.5)
        return { segment: 0, multiplier: 1, value: 0, label: "Miss" };
      return { segment: target, multiplier: 3, value: target * 3, label: `T${target}` };
    };
    const t1 = safeTimeout(() => handleDartRef3B.current(mk()), 700);
    const t2 = safeTimeout(() => handleDartRef3B.current(mk()), 1400);
    const t3 = safeTimeout(() => handleDartRef3B.current(mk()), 2100);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [turn, phase, target, botConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (newScoringUI) {
    return (
      <ModernParty
        heading="Three-in-a-Bed" sub={`First to ${winsNeeded} rounds`}
        names={[p1Name, p2Name]} turn={turn}
        cards={[0, 1].map(i => ({ score: roundWins[i], unit: `/${winsNeeded}`, line: { label: "Called", value: i === turn && target ? `T${target}` : "–" }, stats: [{ label: "Rounds", value: roundWins[i] }, { label: "To win", value: winsNeeded - roundWins[i] }] })) as [any, any]}
        note={msg || (phase === "call" ? (isBotTurn3B ? `${p2Name} is choosing…` : "Call your treble") : `All three in T${target}`)}
        visitDarts={visitDarts} disabled={isBotTurn3B} waitingMsg={isBotTurn3B ? `${p2Name} throwing` : undefined}
        onDart={handleDart} onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})} onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0, -1))}
        targets={phase === "throw" && target ? [target] : undefined} targetLabels={target ? [`T${target}`] : undefined}
        onAbandon={onAbandon}
        customPad={phase === "call" ? (isBotTurn3B ? <div className="mx-note">{p2Name} is choosing a treble…</div>
          : <><div className="mx-note">Pick your treble</div><div className="mx-grid mp-pick">{NUMS.map(n => <button key={n} onClick={() => callTarget(n)}><span>T{n}</span></button>)}</div></>) : undefined}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <div className="pdc-divider"/>
      <div className="text-center">
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{fontFamily:"Oswald,sans-serif"}}>Three-in-a-Bed</h2>
        <p className="text-xs mt-1" style={{color:"rgba(255,255,255,0.3)"}}>
          Call a treble, throw all 3 darts — all 3 must hit the same treble · First to {winsNeeded} rounds wins
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0,1].map(i => (
          <PlayerCard key={i} name={names[i]} score={roundWins[i]} scoreSuffix={`/${winsNeeded}`} turn={i===0} active={turn===i} />
        ))}
      </div>
      {msg && <div className="text-center font-bold text-sm" style={{color:"#ffd24a",fontFamily:"Oswald,sans-serif"}}>{msg}</div>}
      {phase === "call" ? (
        <>
          <TurnBanner name={names[turn]} turn={turn} msg={isBotTurn3B ? "— CPU choosing…" : "— call your treble!"} />
          {!isBotTurn3B && (
            <SectionCard>
              <p className="text-xs text-center mb-3" style={{color:"rgba(255,255,255,0.4)",fontFamily:"Oswald,sans-serif"}}>Pick your target:</p>
              <div className="grid grid-cols-5 gap-2">
                {NUMS.map(n => (
                  <button key={n} onClick={() => callTarget(n)}
                    className="py-3 rounded-lg font-bold text-sm"
                    style={{
                      fontFamily:"Oswald,sans-serif", background:"rgba(255,255,255,0.05)",
                      border:"1px solid rgba(255,255,255,0.1)", color:"rgba(255,255,255,0.8)",
                      cursor:"pointer",
                    }}>
                    T{n}
                  </button>
                ))}
              </div>
            </SectionCard>
          )}
        </>
      ) : (
        <>
          <TurnBanner name={names[turn]} turn={turn} msg={isBotTurn3B ? "— CPU THROWING…" : `— all 3 in T${target}!`} />
          <div className="text-center py-4" style={{fontFamily:"Oswald,sans-serif"}}>
            <div className="text-5xl font-black" style={{color:"#ffd24a"}}>T{target}</div>
            <div className="text-xs mt-1" style={{color:"rgba(255,255,255,0.3)"}}>
              {isBotTurn3B ? "CPU throwing…" : "Throw all 3 darts at treble " + target}
            </div>
          </div>
          {!isBotTurn3B && (
            <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart}
              onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
              onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
              highlightSegments={target ? [target] : undefined} />
          )}
          <VisitDarts darts={visitDarts} />
        </>
      )}
      <AbandonBtn onAbandon={onAbandon} />
    </div>
  );
}

// ── Team X01 Scorer ────────────────────────────────────────────────────────────
const TEAM_COLORS: [string, string] = ["#22c55e", "#ee0a78"];

/** One thrower's numbers in a team X01 match (so team results count toward 180s and checkout targets). */
/** dartLog: every dart this thrower threw, for their Shadow (22 Dec 2026). Kept out of the league save itself. */
export type TeamThrowerStats = { darts: number; points: number; oneEighties: number; checkoutAttempts: number; checkoutHits: number;
  dartLog?: { seg: number; mult: number; val: number; phase: "scoring" | "checkout"; typed?: true }[] };

export function TeamX01Scorer({ teamNames, config, onWin, onAbandon, onLiveState, turnOrder = "alternate", initialRecovery, onRecoveryState, newScoringUI, legs = 1, setsToWin = 0, legsToWinSet = 3 }: {
  /** Sets (best of this many sets, each best of legsToWinSet legs), as the 1v1 scorer: 0 = legs only. */
  setsToWin?: number; legsToWinSet?: number;
  newScoringUI?: boolean;
  /** Best of this many legs (1, 3, 5, 7): first to (legs + 1) / 2 wins. Doubles and Shift Wars could only play one leg until 28 Dec 2026. */
  legs?: number;
  teamNames: [string[], string[]];
  config: { startingScore: number; doubleOut?: boolean; doubleIn?: boolean };
  onWin: (w: 0|1, detail?: string, throwerStats?: Record<string, TeamThrowerStats>) => void;
  onAbandon: () => void;
  onLiveState?: (state: LiveScoreState) => void;
  /**
   * "alternate" (default — unchanged 2v2/3v3/existing-format behaviour):
   * the turn passes to the OTHER side after every single visit, regardless
   * of team size. Fine when both sides are the same size, since everyone
   * still gets an equal share of turns over time either way.
   *
   * "full-pass" (new — Uneven Teams, play.tsx): the turn only passes to
   * the other side once every one of the CURRENT side's own members has
   * had a visit this cycle — a 1-player side gets one visit per cycle, a
   * 2-player side gets two, and so on, before it hands back. This is what
   * turns an uneven side (say 1 v 2) into a real handicap rather than a
   * wash: the bigger side gets more darts per cycle purely from having
   * more people to get through, with no special scoring maths on top.
   * Real user request, confirmed against a walked-through scenario before
   * building it: Graeme (solo) vs Kyle & Cammy, 501 each — Graeme throws,
   * then Kyle throws, then Cammy throws, THEN it's back to Graeme, not
   * strict turn-for-turn alternation between the two sides.
   */
  turnOrder?: "alternate" | "full-pass";
  initialRecovery?: TeamX01RecoveryState;
  onRecoveryState?: (state: TeamX01RecoveryState) => void;
}) {
  const safeTimeout = useSafeTimeout();
  const { startingScore = 501, doubleOut = true } = config;
  const [scores, setScores]         = useSnapState<[number, number]>("TeamX01Scorer.scores", () => initialRecovery?.scores ?? [startingScore, startingScore]);
  const [teamTurn, setTeamTurn]     = useSnapState<0|1>("TeamX01Scorer.teamTurn", () => initialRecovery?.teamTurn ?? 0);
  const [playerIdx, setPlayerIdx]   = useSnapState<[number, number]>("TeamX01Scorer.playerIdx", () => initialRecovery?.playerIdx ?? [0, 0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("TeamX01Scorer.visitDarts", () => initialRecovery?.visitDarts ?? []);
  const [bust, setBust]             = useSnapState("TeamX01Scorer.bust", false);
  const [bustMsg, setBustMsg]       = useState("");
  const [history, setHistory]       = useSnapState<{ team:0|1; player:number; score:number; left:number }[]>("TeamX01Scorer.history", () => initialRecovery?.history ?? []);
  const [throwerStats, setThrowerStats] = useSnapState<Record<string, TeamThrowerStats>>("TeamX01Scorer.throwerStats", {});
  // Legs: the first side to legsNeeded wins; the side that didn't start a leg throws first in the next one.
  const setsNeeded = setsToWin > 0 ? Math.ceil(setsToWin / 2) : 0;
  const legsNeeded = setsNeeded > 0 ? Math.max(1, Math.ceil(legsToWinSet / 2)) : Math.max(1, Math.ceil(legs / 2));
  const [setWins, setSetWins] = useSnapState<[number, number]>("TeamX01Scorer.setWins", () => initialRecovery?.setWins ?? [0, 0]);
  const [legWins, setLegWins] = useSnapState<[number, number]>("TeamX01Scorer.legWins", () => initialRecovery?.legWins ?? [0, 0]);
  const [legStarter, setLegStarter] = useSnapState<0 | 1>("TeamX01Scorer.legStarter", () => initialRecovery?.legStarter ?? initialRecovery?.teamTurn ?? 0);
  const [legMsg, setLegMsg] = useState("");
  /**
   * Add a finished visit to the thrower's numbers. Done once the visit is over (3 darts, bust or win) so Undo
   * mid-visit never double counts. A checkout attempt is a dart thrown with a double finish on (2-40 even, or 50).
   */
  const teamRecorder = useContext(DartRecorderContext);
  const recordVisit = (team: 0|1, darts: Dart[], startRem: number, outcome: "scored" | "bust" | "won"): Record<string, TeamThrowerStats> => {
    const name = teamNames[team][playerIdx[team]];
    // Each thrower's darts in order, numbered side by side. A total typed in has no real darts to keep.
    if (teamRecorder && !darts.some(d => (d as Dart & { typed?: boolean }).typed)) darts.forEach((d, i) => addDart(teamRecorder.current, (team ? teamNames[0].length : 0) + playerIdx[team], i, d));
    const prev = throwerStats[name] ?? { darts: 0, points: 0, oneEighties: 0, checkoutAttempts: 0, checkoutHits: 0 };
    const total = darts.reduce((n, d) => n + d.value, 0);
    let rem = startRem, attempts = 0;
    const log = [...(prev.dartLog ?? [])];
    for (const d of darts) {
      if (doubleOut && ((rem > 0 && rem <= 40 && rem % 2 === 0) || rem === 50)) attempts++;
      // A visit typed as a total is split into stand-in darts: marked "typed" like the 1v1 scorer does.
      log.push({ seg: d.segment, mult: d.multiplier, val: d.value, phase: rem > 170 ? "scoring" : "checkout", ...((d as Dart & { typed?: boolean }).typed ? { typed: true as const } : {}) });
      rem -= d.value;
    }
    const next = { ...throwerStats, [name]: {
      dartLog: log,
      darts: prev.darts + darts.length,
      points: prev.points + (outcome === "bust" ? 0 : total),
      oneEighties: prev.oneEighties + (outcome !== "bust" && darts.length === 3 && total === 180 ? 1 : 0),
      checkoutAttempts: prev.checkoutAttempts + attempts,
      checkoutHits: prev.checkoutHits + (outcome === "won" && attempts > 0 ? 1 : 0),
    } };
    setThrowerStats(next);
    return next;
  };
  useEffect(() => {
    const visitTotal = visitDarts.reduce((sum, dart) => sum + dart.value, 0);
    const liveScores: [number, number] = [...scores] as [number, number];
    if (!bust) liveScores[teamTurn] = Math.max(0, liveScores[teamTurn] - visitTotal);
    const latest = history[history.length - 1];
    const remaining = liveScores[teamTurn];
    onLiveState?.({ mode: "x01", scores: liveScores, turn: teamTurn, currentPlayer: teamNames[teamTurn][playerIdx[teamTurn]], lastVisit: latest ? `${latest.score} scored · ${latest.left} left` : undefined, checkout: remaining >= 2 && remaining <= 170 ? CHECKOUTS[remaining] : undefined });
  }, [scores, teamTurn, playerIdx, visitDarts, bust, history, onLiveState]); // eslint-disable-line react-hooks/exhaustive-deps

  const recoveryCallbackRef = useRef(onRecoveryState);
  recoveryCallbackRef.current = onRecoveryState;
  useEffect(() => {
    if (bust) return;
    const visitTotal = visitDarts.reduce((sum, dart) => sum + dart.value, 0);
    if (visitDarts.length > 0 && scores[teamTurn] - visitTotal === 0) return;
    recoveryCallbackRef.current?.({ scores, teamTurn, playerIdx, visitDarts, history, legWins, legStarter, setWins });
  }, [scores, teamTurn, playerIdx, visitDarts, history, bust, legWins, legStarter, setWins]);

  const isValidOut = useCallback((dart: Dart) => {
    if (doubleOut) return dart.multiplier === 2 || (dart.segment === 25 && dart.value === 50);
    return true;
  }, [doubleOut]);

  const advanceTurn = useCallback((capturedTeam: 0|1, sideCompletedFullPass: boolean) => {
    setPlayerIdx(prev => {
      const n: [number,number] = [...prev] as [number,number];
      n[capturedTeam] = (n[capturedTeam] + 1) % teamNames[capturedTeam].length;
      return n;
    });
    // See this component's own turnOrder doc above — "alternate" always
    // hands over; "full-pass" only hands over once this side has looped
    // back round to its own first player (sideCompletedFullPass, computed
    // by the caller from the SAME playerIdx this update is about to move
    // on from, since the state setter above hasn't landed yet when this
    // runs).
    if (turnOrder === "alternate" || sideCompletedFullPass) {
      setTeamTurn(t => t === 0 ? 1 : 0);
    }
    setVisitDarts([]);
    setBust(false);
    setBustMsg("");
  }, [teamNames, turnOrder]);

  const handleDart = useCallback((dart: Dart) => {
    if (bust || visitDarts.length >= 3) return;
    // The winning dart is still on show: a stray tap now was scored as a bust, and moved the next leg on to the wrong player.
    if (visitDarts.length > 0 && scores[teamTurn] === visitDarts.reduce((n, d) => n + d.value, 0)) return;
    const capturedTeam = teamTurn;
    const nv = [...visitDarts, dart];
    const cum = nv.reduce((s, d) => s + d.value, 0);
    const rem = scores[capturedTeam] - cum;
    // Whether this visit is the last one in the current side's own
    // rotation before it loops back to its first player — see
    // advanceTurn's turnOrder doc for why this gates the handover in
    // "full-pass" mode. Computed from the CURRENT playerIdx (pre-advance)
    // since that's what determines where the NEXT advance lands.
    const sideCompletedFullPass = (playerIdx[capturedTeam] + 1) % teamNames[capturedTeam].length === 0;

    if (rem < 0 || (rem === 1 && doubleOut)) {
      setBust(true);
      setBustMsg(rem < 0 ? "BUST — overshot!" : "BUST — can't leave 1!");
      setVisitDarts(nv);
      recordVisit(capturedTeam, nv, scores[capturedTeam], "bust");
      safeTimeout(() => advanceTurn(capturedTeam, sideCompletedFullPass), 1500);
      return;
    }
    if (rem === 0) {
      if (isValidOut(dart)) {
        setVisitDarts(nv);
        const stats = recordVisit(capturedTeam, nv, scores[capturedTeam], "won");
        const won: [number, number] = [...legWins] as [number, number]; won[capturedTeam]++;
        // With sets, a set goes to the first side to legsNeeded legs and the match to the first to setsNeeded sets.
        const sets: [number, number] = [...setWins] as [number, number];
        const setWon = setsNeeded > 0 && won[capturedTeam] >= legsNeeded;
        if (setWon) sets[capturedTeam]++;
        const other = capturedTeam === 0 ? 1 : 0;
        const matchWon = setsNeeded > 0 ? sets[capturedTeam] >= setsNeeded : won[capturedTeam] >= legsNeeded;
        playWin({ kind: matchWon ? "match" : setWon ? "set" : "leg", name: teamNames[capturedTeam].join(" & "), seat: capturedTeam, out: cum, ...(nv.some(d => (d as Dart & { typed?: boolean }).typed) ? {} : { darts: nv.map(d => d.label) }),
          ...(setsNeeded > 0 || legsNeeded > 1 ? { score: { names: [teamNames[0].join(" & "), teamNames[1].join(" & ")] as [string, string], ...(setsNeeded > 0 ? { sets, ...(setWon ? {} : { legs: won }) } : { legs: won }) } } : {}) });
        if (matchWon) {
          setLegWins(won); setSetWins(sets);
          const line = setsNeeded > 0 ? ` ${sets[capturedTeam]}–${sets[other]} in sets` : legsNeeded > 1 ? ` ${won[capturedTeam]}–${won[other]}` : "";
          safeTimeout(() => onWin(capturedTeam, `${teamNames[capturedTeam].join(" & ")} win${line}!`, stats), 300);
        } else {
          // Leg won, match goes on: both sides back to the start, the other side throws first.
          const nextLegs: [number, number] = setWon ? [0, 0] : won;
          setLegMsg(setWon ? `Set to ${teamNames[capturedTeam].join(" & ")} · sets ${sets[0]}–${sets[1]}` : `Leg to ${teamNames[capturedTeam].join(" & ")} · ${won[0]}–${won[1]}`);
          setHistory(h => [...h, { team: capturedTeam, player: playerIdx[capturedTeam], score: cum, left: 0 }]);
          safeTimeout(() => {
            const next: 0 | 1 = legStarter === 0 ? 1 : 0;
            setLegWins(nextLegs); setSetWins(sets); setLegStarter(next);
            setScores([startingScore, startingScore]);
            setPlayerIdx(prev => { const n: [number, number] = [...prev] as [number, number]; n[capturedTeam] = (n[capturedTeam] + 1) % teamNames[capturedTeam].length; return n; });
            setTeamTurn(next); setVisitDarts([]); setBust(false); setBustMsg("");
            safeTimeout(() => setLegMsg(""), 1800);
          }, 1200);
        }
      } else {
        setBust(true);
        setBustMsg(doubleOut ? "BUST — must finish on a double!" : "BUST!");
        setVisitDarts(nv);
        recordVisit(capturedTeam, nv, scores[capturedTeam], "bust");
        safeTimeout(() => advanceTurn(capturedTeam, sideCompletedFullPass), 1500);
      }
      return;
    }
    setVisitDarts(nv);
    if (nv.length === 3) {
      setScores(prev => { const n: [number,number] = [...prev] as [number,number]; n[capturedTeam] -= cum; return n; });
      setHistory(h => [...h, { team: capturedTeam, player: playerIdx[capturedTeam], score: cum, left: rem }]);
      recordVisit(capturedTeam, nv, scores[capturedTeam], "scored");
      advanceTurn(capturedTeam, sideCompletedFullPass);
    }
  }, [bust, visitDarts, teamTurn, scores, playerIdx, doubleOut, isValidOut, advanceTurn, onWin, teamNames, throwerStats, legWins, legStarter, legsNeeded, setWins, setsNeeded]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => { if (!bust && !legMsg && visitDarts.length > 0) setVisitDarts(p => p.slice(0, -1)); };
  const legNo = legWins[0] + legWins[1] + 1;
  const setNo = setWins[0] + setWins[1] + 1;
  const cum = visitDarts.reduce((s, d) => s + d.value, 0);

  const currentPlayerName = (team: 0|1) => teamNames[team][playerIdx[team]];

  // Premium scorer (same frame as the 1v1 X01 scorer), behind New Scoring UI.
  const [preferredTeamStyle] = useScorerStyle();
  const [teamMode, setTeamMode] = useState<ModernMode>(preferredTeamStyle === "perdart" ? "perdart" : "total");
  const [classicTeam, setClassicTeam] = useState(false);
  const [teamQueue, setTeamQueue] = useState<Dart[]>([]);
  const teamDartRef = useRef(handleDart); teamDartRef.current = handleDart;
  useEffect(() => {
    if (!teamQueue.length) return;
    if (bust) { setTeamQueue([]); return; }
    const [d, ...rest] = teamQueue;
    setTeamQueue(rest);
    teamDartRef.current(d);
  }, [teamQueue, bust]);
  if (newScoringUI && !classicTeam) {
    const teamLabel = (t: 0 | 1) => teamNames[t].join(" & ");
    const visits = (t: 0 | 1) => history.filter(h => h.team === t);
    const stat = (t: 0 | 1) => { const v = visits(t); const tot = v.reduce((a, h) => a + h.score, 0); return { avg: v.length ? (tot / v.length).toFixed(1) : "–", darts: v.length * 3 }; };
    const live = Math.max(0, scores[teamTurn] - (bust ? 0 : cum));
    const lastFor = (t: 0 | 1) => { const v = visits(t); return v.length ? v[v.length - 1].score : null; };
    return (
      <ModernX01
        mode={teamMode} canTotal onMode={setTeamMode}
        names={[teamLabel(0), teamLabel(1)]} solo={false}
        scores={scores} turn={teamTurn}
        heading={setsNeeded > 0 ? `Team ${startingScore} · Set ${setNo} · Leg ${legNo}` : legsNeeded > 1 ? `Team ${startingScore} · Leg ${legNo}` : `Team ${startingScore}`}
        legsLine={legMsg || (setsNeeded > 0 ? `First to ${setsNeeded} sets, ${legsNeeded} leg${legsNeeded === 1 ? "" : "s"} per set · ${currentPlayerName(teamTurn)} to throw` : legsNeeded > 1 ? `First to ${legsNeeded} legs · ${currentPlayerName(teamTurn)} to throw` : `${currentPlayerName(teamTurn)} to throw`)}
        legWins={legWins} legsNeeded={legsNeeded} setWins={setsNeeded > 0 ? setWins : undefined}
        stats={[stat(0), stat(1)]}
        routes={[teamTurn === 0 && live <= 170 ? CHECKOUTS[live] : undefined, teamTurn === 1 && live <= 170 ? CHECKOUTS[live] : undefined]}
        visitDarts={visitDarts} bust={bust} bustMsg={bustMsg}
        disabled={bust || !!legMsg || teamQueue.length > 0} doubleOut={doubleOut}
        onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
        onDarts={ds => { if (!bust && visitDarts.length === 0) setTeamQueue(ds.map(d => ({ ...d, typed: true }) as Dart)); }}
        menu={[{ label: "Use classic scorer for this match", onClick: () => setClassicTeam(true) }, { label: "Abandon match", danger: true, onClick: () => { if (window.confirm("Abandon this match?")) onAbandon(); } }]}
        lastVisit={[lastFor(0), lastFor(1)]}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        {(legsNeeded > 1 || setsNeeded > 0) && (
          <div className="text-center text-xs uppercase tracking-widest font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.5)" }}>
            {setsNeeded > 0 && <>Set {setNo} · sets <span style={{ color: TEAM_COLORS[0] }}>{setWins[0]}</span>–<span style={{ color: TEAM_COLORS[1] }}>{setWins[1]}</span> · </>}
            Leg {legNo} · first to {legsNeeded} · <span style={{ color: TEAM_COLORS[0] }}>{legWins[0]}</span>–<span style={{ color: TEAM_COLORS[1] }}>{legWins[1]}</span>
          </div>
        )}
        {legMsg && <div className="text-center font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "#ffd24a" }}>{legMsg}</div>}
        <div className="grid grid-cols-2 gap-3">
          {([0, 1] as const).map(team => (
            <div key={team} className="pdc-card p-3 text-center relative overflow-hidden"
              style={{
                borderColor: teamTurn === team && !bust ? TEAM_COLORS[team] : "rgba(255,255,255,0.06)",
                boxShadow: teamTurn === team && !bust ? `0 0 18px ${TEAM_COLORS[team]}22` : undefined,
              }}>
              {teamTurn === team && !bust && <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background: TEAM_COLORS[team] }} />}
              <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{ fontFamily: "Oswald, sans-serif", color: TEAM_COLORS[team] }}>
                Team {team + 1}
              </div>
              <div className="font-black leading-none" style={{ fontFamily: "Oswald, sans-serif", fontSize: "2.6rem", color: teamTurn === team ? "#fff" : "rgba(255,255,255,0.3)" }}>
                {scores[team]}
              </div>
              <div className="mt-2 space-y-0.5">
                {teamNames[team].map((name, i) => (
                  <div key={i} className="text-xs px-2 py-0.5 rounded" style={{
                    fontFamily: "Oswald, sans-serif",
                    background: teamTurn === team && playerIdx[team] === i ? `${TEAM_COLORS[team]}22` : "transparent",
                    color: teamTurn === team && playerIdx[team] === i ? TEAM_COLORS[team] : "rgba(255,255,255,0.3)",
                    fontWeight: teamTurn === team && playerIdx[team] === i ? 700 : 400,
                  }}>
                    {teamTurn === team && playerIdx[team] === i ? "▶ " : ""}{name}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {(() => {
          const teamLiveRem = !bust ? Math.max(0, scores[teamTurn] - cum) : scores[teamTurn];
          return teamLiveRem >= 2 && teamLiveRem <= 170 && CHECKOUTS[teamLiveRem]
            ? <CheckoutBar checkout={CHECKOUTS[teamLiveRem]!} playerName={currentPlayerName(teamTurn)} playerIdx={teamTurn} />
            : null;
        })()}
        {bust
          ? <BustBanner msg={bustMsg} />
          : <TurnBanner name={currentPlayerName(teamTurn)} turn={teamTurn} msg="— enter your score" />}
        <SectionCard>
          <VisitDarts darts={visitDarts} />
          {visitDarts.length > 0 && (
            <div className="text-center text-xs mt-2" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>
              {cum} scored → leaves {Math.max(0, scores[teamTurn] - cum)}
            </div>
          )}
        </SectionCard>
        {/* Recent Visits */}
        {history.length > 0 && (
          <SectionCard>
            <div className="text-xs uppercase tracking-widest font-bold mb-3" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald, sans-serif" }}>
              Recent Visits
            </div>
            {[...history].reverse().slice(0, 5).map((h, i) => (
              <div key={i} className="flex justify-between text-xs py-0.5">
                <span style={{ color: TEAM_COLORS[h.team], fontFamily: "Oswald, sans-serif" }}>{teamNames[h.team][h.player]}</span>
                <span style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>+{h.score}</span>
                <span style={{ color: "rgba(255,255,255,0.3)", fontFamily: "mono" }}>{h.left} left</span>
              </div>
            ))}
          </SectionCard>
        )}
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard visitDartCount={visitDarts.length} onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo} disabled={bust || !!legMsg} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Team Cricket Scorer ────────────────────────────────────────────────────────
export function TeamCricketScorer({ teamNames, cutThroat = false, onWin, onAbandon, onLiveState, turnOrder = "alternate", initialRecovery, onRecoveryState, newScoringUI }: {
  newScoringUI?: boolean;
  teamNames: [string[], string[]];
  cutThroat?: boolean;
  onWin: (w: 0|1, detail?: string) => void;
  onAbandon: () => void;
  onLiveState?: (state: LiveScoreState) => void;
  /** Same "alternate" (unchanged default) / "full-pass" (new, Uneven Teams) turn-handover choice as TeamX01Scorer — see that component's own doc comment for the full reasoning. */
  turnOrder?: "alternate" | "full-pass";
  initialRecovery?: TeamCricketRecoveryState;
  onRecoveryState?: (state: TeamCricketRecoveryState) => void;
}) {
  const safeTimeout = useSafeTimeout();
  const [marks, setMarks]           = useSnapState<CricketMarks>("TeamCricketScorer.marks", () => initialRecovery?.marks ?? [[0,0,0,0,0,0,0],[0,0,0,0,0,0,0]]);
  const [scores, setScores]         = useSnapState<[number,number]>("TeamCricketScorer.scores", () => initialRecovery?.scores ?? [0,0]);
  const [teamTurn, setTeamTurn]     = useSnapState<0|1>("TeamCricketScorer.teamTurn", () => initialRecovery?.teamTurn ?? 0);
  const [playerIdx, setPlayerIdx]   = useSnapState<[number,number]>("TeamCricketScorer.playerIdx", () => initialRecovery?.playerIdx ?? [0,0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("TeamCricketScorer.visitDarts", () => initialRecovery?.visitDarts ?? []);
  const [lastHit, setLastHit]       = useSnapState("TeamCricketScorer.lastHit", () => initialRecovery?.lastHit ?? "");
  useEffect(() => {
    onLiveState?.({ mode: "cricket", scores, turn: teamTurn, currentPlayer: teamNames[teamTurn][playerIdx[teamTurn]], detail: [`${marks[0].reduce((sum, value) => sum + Math.min(3, value), 0)} marks`, `${marks[1].reduce((sum, value) => sum + Math.min(3, value), 0)} marks`], lastVisit: lastHit || undefined });
  }, [marks, scores, teamTurn, playerIdx, lastHit, onLiveState]); // eslint-disable-line react-hooks/exhaustive-deps

  const checkWin = useCallback((m: typeof marks, sc: [number,number]): 0|1|null => {
    for (const p of [0,1] as const) {
      const closed = m[p].every(x => x >= 3);
      if (!closed) continue;
      const opp: 0|1 = p === 0 ? 1 : 0;
      if (!cutThroat && sc[p] >= sc[opp]) return p;
      if (cutThroat && sc[p] <= sc[opp]) return p;
    }
    return null;
  }, [cutThroat]);

  const recoveryCallbackRef = useRef(onRecoveryState);
  recoveryCallbackRef.current = onRecoveryState;
  useEffect(() => {
    if (checkWin(marks, scores) !== null) return;
    recoveryCallbackRef.current?.({ marks, scores, teamTurn, playerIdx, visitDarts, lastHit });
  }, [marks, scores, teamTurn, playerIdx, visitDarts, lastHit, checkWin]);

  const teamRecorder = useContext(DartRecorderContext);
  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const capturedTeam = teamTurn;
    if (teamRecorder) addDart(teamRecorder.current, (capturedTeam ? teamNames[0].length : 0) + playerIdx[capturedTeam], visitDarts.length, dart);
    const numIdx = CRICKET_NUMS.indexOf(dart.segment);
    const nv = [...visitDarts, dart];

    if (numIdx >= 0) {
      const hits = dart.multiplier;
      { // Marks first, then points once. (Adding points inside the marks update ran it twice and doubled every scoring mark.)
        const prev = marks;
        const nm: typeof marks = [[...prev[0]] as any, [...prev[1]] as any];
        const toClose = Math.max(0, 3 - nm[capturedTeam][numIdx]);
        const extra = hits - Math.min(hits, toClose);
        nm[capturedTeam][numIdx] = Math.min(3, nm[capturedTeam][numIdx] + hits);
        if (extra > 0) {
          const opp: 0|1 = capturedTeam === 0 ? 1 : 0;
          if (nm[opp][numIdx] < 3) {
            setScores(ps => {
              const ns: [number,number] = [...ps] as [number,number];
              const val = CRICKET_NUMS[numIdx];
              if (cutThroat) ns[opp] += extra * val;
              else ns[capturedTeam] += extra * val;
              return ns;
            });
          }
        }
        setMarks(nm);
      }
      const lbl = dart.multiplier === 1 ? `${dart.segment}` : dart.multiplier === 2 ? `D${dart.segment}` : `T${dart.segment}`;
      setLastHit(lbl);
    } else {
      setLastHit("Miss");
    }

    setVisitDarts(nv);
    if (nv.length === 3) {
      setVisitDarts([]);
      setLastHit("");
      // Same "full-pass" gate as TeamX01Scorer's advanceTurn — computed
      // from the CURRENT (pre-advance) playerIdx, since that's what
      // determines where this side's rotation lands next.
      const sideCompletedFullPass = (playerIdx[capturedTeam] + 1) % teamNames[capturedTeam].length === 0;
      setPlayerIdx(prev => {
        const n: [number,number] = [...prev] as [number,number];
        n[capturedTeam] = (n[capturedTeam] + 1) % teamNames[capturedTeam].length;
        return n;
      });
      if (turnOrder === "alternate" || sideCompletedFullPass) {
        setTeamTurn(t => t === 0 ? 1 : 0);
      }
    }

    safeTimeout(() => {
      setMarks(m => {
        setScores(sc => {
          const w = checkWin(m, sc);
          if (w !== null) safeTimeout(() => playWinUnlessShown({ kind: "match", name: teamNames[w].join(" & "), seat: w, note: `${sc[w]}–${sc[w === 0 ? 1 : 0]} on points` }), 0);
          if (w !== null) safeTimeout(() => onWin(w, cutThroat ? "Cut-Throat — lowest score wins" : undefined), 300);
          return sc;
        });
        return m;
      });
    }, 50);
  }, [visitDarts, teamTurn, cutThroat, teamNames, onWin, checkWin, playerIdx, turnOrder, marks]);

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => { if (visitDarts.length > 0) { teamRecorder?.current.pop(); setVisitDarts(p => p.slice(0, -1)); } };

  const currentPlayer = (team: 0|1) => teamNames[team][playerIdx[team]];

  const [classicTeamCri, setClassicTeamCri] = useState(false);
  const [teamMissQueue, setTeamMissQueue] = useState(0);
  const teamCriDartRef = useRef(handleDart); teamCriDartRef.current = handleDart;
  useEffect(() => {
    if (teamMissQueue <= 0) return;
    setTeamMissQueue(q => q - 1);
    teamCriDartRef.current({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  }, [teamMissQueue]);
  if (newScoringUI && !classicTeamCri) {
    return (
      <ModernCricket
        heading={`${cutThroat ? "Cut-Throat" : "Team Cricket"}`} legsLine={`${currentPlayer(teamTurn)} to throw`}
        names={[teamNames[0].join(" & "), teamNames[1].join(" & ")]} solo={false} cutThroat={cutThroat}
        scores={scores} marks={marks as [number[], number[]]} nums={CRICKET_NUMS} labels={CRICKET_NUMS.map(n => n === 25 ? "Bull" : String(n))}
        turn={teamTurn} legWins={[0, 0]} legsNeeded={1}
        visitDarts={visitDarts} disabled={teamMissQueue > 0}
        onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
        onEndVisit={() => { if (teamMissQueue === 0) setTeamMissQueue(Math.max(1, 3 - visitDarts.length)); }}
        menu={[{ label: "Use classic scorer for this match", onClick: () => setClassicTeamCri(true) }, { label: "Abandon match", danger: true, onClick: () => { if (window.confirm("Abandon this match?")) onAbandon(); } }]}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>
            Team {cutThroat ? "Cut-Throat " : ""}Cricket
          </h2>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {([0,1] as const).map(team => (
            <div key={team} className="pdc-card p-3 text-center"
              style={{ borderColor: teamTurn === team ? TEAM_COLORS[team] : "rgba(255,255,255,0.06)" }}>
              <div className="text-xs font-bold uppercase" style={{ color: TEAM_COLORS[team], fontFamily: "Oswald, sans-serif" }}>Team {team + 1}</div>
              <div className="text-3xl font-black" style={{ fontFamily: "Oswald, sans-serif", color: teamTurn === team ? "#fff" : "rgba(255,255,255,0.3)" }}>{scores[team]}</div>
              <div className="mt-1 space-y-0.5">
                {teamNames[team].map((name, i) => (
                  <div key={i} className="text-xs" style={{
                    fontFamily: "Oswald, sans-serif",
                    color: teamTurn === team && playerIdx[team] === i ? TEAM_COLORS[team] : "rgba(255,255,255,0.3)",
                    fontWeight: teamTurn === team && playerIdx[team] === i ? 700 : 400,
                  }}>
                    {teamTurn === team && playerIdx[team] === i ? "▶ " : ""}{name}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <SectionCard>
          <div className="grid" style={{ gridTemplateColumns: "1fr auto 1fr", gap: "0.15rem" }}>
            <div className="text-center text-xs font-bold pb-1" style={{ color: TEAM_COLORS[0], fontFamily: "Oswald, sans-serif" }}>Team 1</div>
            <div className="text-center text-xs font-bold pb-1" style={{ color: "rgba(255,255,255,0.3)", fontFamily: "Oswald, sans-serif" }}>NUM</div>
            <div className="text-center text-xs font-bold pb-1" style={{ color: TEAM_COLORS[1], fontFamily: "Oswald, sans-serif" }}>Team 2</div>
            {CRICKET_NUMS.map((num, idx) => (
              <div key={num} style={{ display: "contents" }}>
                <div className="text-center py-1.5 text-lg font-bold" style={{ fontFamily: "Oswald, sans-serif", color: marks[0][idx] >= 3 ? TEAM_COLORS[0] : "rgba(255,255,255,0.7)" }}>
                  {markSymbol(marks[0][idx])}
                </div>
                <div className="text-center py-1.5 text-sm font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "rgba(255,255,255,0.4)", borderLeft: "1px solid rgba(255,255,255,0.06)", borderRight: "1px solid rgba(255,255,255,0.06)" }}>
                  {CRICKET_LABELS[idx]}
                </div>
                <div className="text-center py-1.5 text-lg font-bold" style={{ fontFamily: "Oswald, sans-serif", color: marks[1][idx] >= 3 ? TEAM_COLORS[1] : "rgba(255,255,255,0.7)" }}>
                  {markSymbol(marks[1][idx])}
                </div>
              </div>
            ))}
          </div>
          {lastHit && <div className="text-center text-xs mt-2 font-bold" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>Hit: {lastHit}</div>}
        </SectionCard>
        <TurnBanner name={currentPlayer(teamTurn)} turn={teamTurn} msg="— hit 15–20 or Bull" />
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard visitDartCount={visitDarts.length} onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
          activeSegments={CRICKET_NUMS} highlightSegments={CRICKET_NUMS} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Multi-player Killer Scorer (3–6 individual players) ────────────────────────
export function MultiKillerScorer({ playerNames, lives = 3, onWin, onAbandon, newScoringUI }: {
  newScoringUI?: boolean;
  playerNames: string[];
  lives?: number;
  onWin: (winnerIdx: number, detail?: string) => void;
  onAbandon: () => void;
}) {
  const safeTimeout = useSafeTimeout();
  const n = playerNames.length;
  const MCOLORS = ["#22c55e","#ee0a78","#ffd24a","#38bdf8","#f97316","#a78bfa"];
  const pColor = (i: number) => MCOLORS[i % MCOLORS.length];

  const [phase, setPhase]           = useSnapState<"assign"|"play">("MultiKillerScorer.phase", "assign");
  const [assigningIdx, setAssigning] = useSnapState("MultiKillerScorer.assigningIdx", 0);
  const [killerNums, setKillerNums] = useSnapState<(number|null)[]>("MultiKillerScorer.killerNums", () => Array(n).fill(null));
  const [isKiller, setIsKiller]     = useSnapState<boolean[]>("MultiKillerScorer.isKiller", () => Array(n).fill(false));
  const [playerLives, setPlayerLives] = useSnapState<number[]>("MultiKillerScorer.playerLives", () => Array(n).fill(lives));
  const [eliminated, setEliminated] = useSnapState<boolean[]>("MultiKillerScorer.eliminated", () => Array(n).fill(false));
  const [turn, setTurn]             = useSnapState("MultiKillerScorer.turn", 0);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("MultiKillerScorer.visitDarts", []);
  const [msg, setMsg]               = useState("");
  useOnUndo(() => setMsg(""));

  const nextLivingPlayer = useCallback((from: number, elim: boolean[]) => {
    let next = (from + 1) % n;
    for (let i = 0; i < n; i++) {
      if (!elim[next]) return next;
      next = (next + 1) % n;
    }
    return from;
  }, [n]);

  const assignNumber = (num: number) => {
    if (killerNums.includes(num)) return;
    const newNums = [...killerNums];
    newNums[assigningIdx] = num;
    setKillerNums(newNums);
    if (assigningIdx < n - 1) setAssigning(assigningIdx + 1);
    else setPhase("play");
  };

  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3 || phase !== "play") return;
    const capturedTurn = turn;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);

    const myNum = killerNums[capturedTurn];
    const isMyDouble = dart.multiplier === 2 && dart.segment === myNum;

    if (!isKiller[capturedTurn] && isMyDouble) {
      setIsKiller(prev => { const n2 = [...prev]; n2[capturedTurn] = true; return n2; });
      setMsg(`${playerNames[capturedTurn]} is now a KILLER!`);
      safeTimeout(() => setMsg(""), 2000);
    } else if (isKiller[capturedTurn]) {
      for (let opp = 0; opp < n; opp++) {
        if (opp === capturedTurn || eliminated[opp]) continue;
        if (dart.multiplier === 2 && dart.segment === killerNums[opp]) {
          setPlayerLives(prev => {
            const newL = [...prev];
            newL[opp]--;
            if (newL[opp] <= 0) {
              setEliminated(prevElim => {
                const newElim = [...prevElim];
                newElim[opp] = true;
                setMsg(`${playerNames[opp]} eliminated!`);
                const survivors = newElim.filter(e => !e).length;
                if (survivors === 1) {
                  const winnerIdx = newElim.findIndex(e => !e);
                  safeTimeout(() => onWin(winnerIdx, `${playerNames[winnerIdx]} is the last survivor!`), 500);
                } else {
                  safeTimeout(() => setMsg(""), 2000);
                }
                return newElim;
              });
            } else {
              setMsg(`${playerNames[opp]} loses a life!`);
              safeTimeout(() => setMsg(""), 2000);
            }
            return newL;
          });
          break;
        }
      }
    }

    if (nv.length === 3) {
      setVisitDarts([]);
      setEliminated(elim => {
        const next = nextLivingPlayer(capturedTurn, elim);
        setTurn(next);
        return elim;
      });
    }
  }, [visitDarts, phase, turn, killerNums, isKiller, eliminated, playerNames, n, onWin, nextLivingPlayer]);

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => { if (visitDarts.length > 0) setVisitDarts(p => p.slice(0, -1)); };

  if (newScoringUI) {
    const cards = playerNames.map((_, i) => ({
      score: phase === "assign" ? (killerNums[i] !== null ? `D${killerNums[i]}` : "—") : Math.max(0, playerLives[i]),
      unit: phase === "assign" ? undefined : (playerLives[i] === 1 ? "life" : "lives"),
      out: eliminated[i], badge: isKiller[i] && !eliminated[i] ? "☠ Killer" : eliminated[i] ? "Out" : undefined,
      line: { label: "Double", value: killerNums[i] !== null ? `D${killerNums[i]}` : "picking" },
    }));
    return (
      <ModernParty
        heading="Killer" sub={`${n} players · ${lives} lives`}
        names={playerNames} turn={phase === "assign" ? assigningIdx : turn}
        cards={cards}
        note={msg || (phase === "play" ? (!isKiller[turn] ? `Hit D${killerNums[turn]} to become Killer` : "Hit an opponent's double") : undefined)}
        visitDarts={phase === "play" ? visitDarts : []}
        onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
        highlight={killerNums.filter((num): num is number => num !== null)}
        onAbandon={onAbandon}
        customPad={phase === "assign" ? <>
          <div className="mx-note">{playerNames[assigningIdx]} — tap your double</div>
          <div className="kp-grid">{Array.from({ length: 20 }, (_, i) => i + 1).map(num => {
            const owner = killerNums.indexOf(num);
            return <button key={num} disabled={owner !== -1} className={owner !== -1 ? "taken" : ""} style={owner !== -1 ? { ["--pc" as any]: pColor(owner) } : undefined} onClick={() => owner === -1 && assignNumber(num)}><span>D{num}</span>{owner !== -1 && <small>{playerNames[owner]}</small>}</button>;
          })}</div>
        </> : undefined}
      />
    );
  }

  if (phase === "assign") {
    return (
      <div style={{ maxWidth: "512px", margin: "0 auto", padding: "1rem 0.5rem" }}>
        <div className="pdc-divider" />
        <div className="text-center mb-4">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily: "Oswald, sans-serif" }}>Killer — Pick Numbers</h2>
          <p className="text-sm mt-1" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            <span style={{ color: pColor(assigningIdx) }}>{playerNames[assigningIdx]}</span> — tap your double (1–20)
          </p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: "0.5rem" }}>
          {Array.from({ length: 20 }, (_, i) => i + 1).map(num => {
            const ownerIdx = killerNums.indexOf(num);
            const taken = ownerIdx !== -1;
            return (
              <button key={num} onClick={() => !taken && assignNumber(num)}
                style={{
                  padding: "0.8rem 0", borderRadius: "0.5rem", fontFamily: "Oswald, sans-serif",
                  fontWeight: 700, fontSize: "1rem", cursor: taken ? "not-allowed" : "pointer",
                  background: taken ? `${pColor(ownerIdx)}22` : "rgba(255,255,255,0.05)",
                  border: taken ? `1.5px solid ${pColor(ownerIdx)}` : "1px solid rgba(255,255,255,0.1)",
                  color: taken ? pColor(ownerIdx) : "rgba(255,255,255,0.8)",
                }}>D{num}
              </button>
            );
          })}
        </div>
        <div className="grid mt-4" style={{ gridTemplateColumns: `repeat(${Math.min(n, 3)},1fr)`, gap: "0.5rem" }}>
          {playerNames.map((name, i) => (
            <div key={i} className="pdc-card p-2 text-center" style={{ borderColor: killerNums[i] !== null ? pColor(i) : "rgba(255,255,255,0.06)" }}>
              <div className="text-xs" style={{ color: pColor(i), fontFamily: "Oswald, sans-serif" }}>{name}</div>
              <div className="text-lg font-bold" style={{ fontFamily: "Oswald, sans-serif", color: "#fff" }}>
                {killerNums[i] !== null ? `D${killerNums[i]}` : "—"}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4"><AbandonBtn onAbandon={onAbandon} /></div>
      </div>
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide text-center" style={{ fontFamily: "Oswald, sans-serif" }}>
          Killer — {n} Players
        </h2>
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(n, 3)},1fr)` }}>
          {playerNames.map((name, i) => (
            <div key={i} className="pdc-card p-3 text-center"
              style={{ borderColor: turn === i && !eliminated[i] ? pColor(i) : "rgba(255,255,255,0.06)", opacity: eliminated[i] ? 0.35 : 1 }}>
              <div className="text-xs font-bold uppercase" style={{ color: pColor(i), fontFamily: "Oswald, sans-serif" }}>{name}</div>
              <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>D{killerNums[i]}</div>
              <div className="text-sm font-bold mt-0.5" style={{ fontFamily: "Oswald, sans-serif", color: eliminated[i] ? "rgba(255,255,255,0.2)" : isKiller[i] ? "#ffd24a" : "rgba(255,255,255,0.3)" }}>
                {eliminated[i] ? "💀 OUT" : isKiller[i] ? "☠ KILLER" : "○"}
              </div>
              <div className="flex justify-center gap-0.5 mt-1">
                {Array.from({ length: lives }).map((_, li) => (
                  <span key={li} style={{ fontSize: "0.75rem", opacity: li < playerLives[i] ? 1 : 0.15 }}>❤</span>
                ))}
              </div>
            </div>
          ))}
        </div>
        {msg && <div className="text-center font-bold text-sm" style={{ color: "#ffd24a", fontFamily: "Oswald, sans-serif" }}>{msg}</div>}
        {!eliminated[turn] && (
          <div className="flex items-center justify-center gap-2 text-sm" style={{ color: "rgba(255,255,255,0.4)", fontFamily: "Oswald, sans-serif" }}>
            <Zap className="w-3.5 h-3.5" style={{ color: pColor(turn) }} />
            <span style={{ color: pColor(turn), fontWeight: 700 }}>{playerNames[turn]}</span>
            <span className="uppercase tracking-wider text-xs">
              {!isKiller[turn] ? `— hit D${killerNums[turn]} to become Killer` : `— hit an opponent's double`}
            </span>
          </div>
        )}
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={turn} visitDartCount={visitDarts.length} onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
          highlightSegments={killerNums.filter((num): num is number => num !== null)} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Doubles Team Cricket Scorer (fixed 2-player-per-side variant) ─────────────
export function DoublesTeamCricketScorer({ team1, team2, cutThroat = false, includesBull = true, onWin, onAbandon }: {
  team1: [string, string]; team2: [string, string];
  cutThroat?: boolean; includesBull?: boolean;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
}) {
  const safeTimeout = useSafeTimeout();
  const numCount = includesBull ? 7 : 6;
  const [marks, setMarks]       = useSnapState<[[number,number,number,number,number,number,number],[number,number,number,number,number,number,number]]>("DoublesTeamCricketScorer.marks", [[0,0,0,0,0,0,0],[0,0,0,0,0,0,0]]);
  const [scores, setScores]     = useSnapState<[number,number]>("DoublesTeamCricketScorer.scores", [0,0]);
  const [turn, setTurn]         = useSnapState<0|1>("DoublesTeamCricketScorer.turn", 0);
  const [active, setActive]     = useSnapState<[0|1, 0|1]>("DoublesTeamCricketScorer.active", [0, 0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("DoublesTeamCricketScorer.visitDarts", []);
  const [lastHit, setLastHit]   = useSnapState<string>("DoublesTeamCricketScorer.lastHit", "");

  const teams = [team1, team2] as [[string, string], [string, string]];
  const TC = (i: 0|1) => i === 0 ? "#22c55e" : "#ee0a78";

  const checkWin = (m: typeof marks, sc: [number,number]): 0|1|null => {
    for (const p of [0,1] as const) {
      const closed = m[p].slice(0, numCount).every(x => x >= 3);
      if (!closed) continue;
      const opp: 0|1 = p === 0 ? 1 : 0;
      if (!cutThroat && sc[p] >= sc[opp]) return p;
      if (cutThroat && sc[p] <= sc[opp]) return p;
    }
    return null;
  };

  const handleDart = useCallback((dart: Dart) => {
    if (visitDarts.length >= 3) return;
    if (!includesBull && dart.segment === 25) {
      const nv = [...visitDarts, dart];
      setVisitDarts(nv);
      setLastHit("Miss (no bull)");
      if (nv.length === 3) {
        setVisitDarts([]); setLastHit("");
        setActive(prev => { const n = [...prev] as [0|1, 0|1]; n[turn] = n[turn] === 0 ? 1 : 0; return n; });
        setTurn(t => t===0?1:0);
      }
      return;
    }
    const numIdx = CRICKET_NUMS.indexOf(dart.segment);
    const nv = [...visitDarts, dart];
    if (numIdx >= 0) {
      const hits = dart.multiplier;
      { // Marks first, then points once. (Adding points inside the marks update ran it twice and doubled every scoring mark.)
        const prev = marks;
        const nm: typeof marks = [[...prev[0]] as any, [...prev[1]] as any];
        const toClose = Math.max(0, 3 - nm[turn][numIdx]);
        const absorbed = Math.min(hits, toClose);
        const extra = hits - absorbed;
        nm[turn][numIdx] = Math.min(3, nm[turn][numIdx] + absorbed + extra);
        if (extra > 0) {
          const opp: 0|1 = turn === 0 ? 1 : 0;
          if (nm[opp][numIdx] < 3) {
            setScores(ps => {
              const ns: [number,number] = [...ps] as [number,number];
              const val = CRICKET_NUMS[numIdx];
              if (cutThroat) ns[opp] += extra * val;
              else ns[turn] += extra * val;
              return ns;
            });
          }
        }
        setMarks(nm);
      }
      const lbl = dart.multiplier === 1 ? `${dart.segment}` : dart.multiplier === 2 ? `D${dart.segment}` : `T${dart.segment}`;
      setLastHit(lbl);
    } else {
      setLastHit("Miss");
    }
    setVisitDarts(nv);
    if (nv.length === 3) {
      setVisitDarts([]); setLastHit("");
      setActive(prev => { const n = [...prev] as [0|1, 0|1]; n[turn] = n[turn] === 0 ? 1 : 0; return n; });
      setTurn(t => t===0?1:0);
    }
    safeTimeout(() => {
      setMarks(m => {
        setScores(sc => {
          const w = checkWin(m, sc);
          if (w !== null) safeTimeout(() => onWin(w, cutThroat ? "Cut-Throat — lowest score wins" : undefined), 300);
          return sc;
        });
        return m;
      });
    }, 50);
  }, [visitDarts, turn, cutThroat, includesBull, numCount, onWin, marks]);

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily:"Oswald,sans-serif" }}>{cutThroat ? "Cut-Throat Cricket" : "Cricket"} Doubles</h2>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {([0,1] as const).map(i => (
            <div key={i} className="pdc-card p-3 text-center relative overflow-hidden" style={{ borderColor:turn===i?TC(i):"rgba(255,255,255,0.06)", boxShadow:turn===i?`0 0 20px ${TC(i)}22`:undefined }}>
              {turn === i && <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background:TC(i) }} />}
              <div className="text-xs font-bold uppercase mb-0.5" style={{ fontFamily:"Oswald,sans-serif", color:TC(i), opacity:turn===i?1:0.5, letterSpacing:"0.08em" }}>Team {i+1}</div>
              <div className="font-black" style={{ fontFamily:"Oswald,sans-serif", fontSize:"2rem", color:turn===i?"#fff":"rgba(255,255,255,0.3)", lineHeight:1 }}>{scores[i]}</div>
              <div className="mt-1.5 space-y-0.5">
                {teams[i].map((name, j) => {
                  const isActive = turn===i && active[i]===j;
                  return <div key={j} className="text-xs flex items-center justify-center gap-1" style={{ fontFamily:"Oswald,sans-serif", color:isActive?TC(i):"rgba(255,255,255,0.3)", fontWeight:isActive?700:400 }}>
                    {isActive && <span style={{ fontSize:"0.55rem" }}>▶</span>}{name}
                  </div>;
                })}
              </div>
            </div>
          ))}
        </div>
        <SectionCard>
          <div className="grid" style={{ gridTemplateColumns:"1fr auto 1fr", gap:"0.15rem" }}>
            <div className="text-center text-xs font-bold pb-1" style={{ color:TC(0), fontFamily:"Oswald,sans-serif" }}>{team1[active[0]].toUpperCase()}</div>
            <div className="text-center text-xs font-bold pb-1" style={{ color:"rgba(255,255,255,0.3)", fontFamily:"Oswald,sans-serif" }}>NUM</div>
            <div className="text-center text-xs font-bold pb-1" style={{ color:TC(1), fontFamily:"Oswald,sans-serif" }}>{team2[active[1]].toUpperCase()}</div>
            {CRICKET_NUMS.slice(0, numCount).map((num, idx) => (
              <div key={num} style={{ display:"contents" }}>
                <div className="text-center py-2 text-lg font-bold" style={{ fontFamily:"Oswald,sans-serif", color:marks[0][idx]>=3?TC(0):"rgba(255,255,255,0.7)" }}>{markSymbol(marks[0][idx])}</div>
                <div className="text-center py-2 text-sm font-bold" style={{ fontFamily:"Oswald,sans-serif", color:"rgba(255,255,255,0.4)", borderLeft:"1px solid rgba(255,255,255,0.06)", borderRight:"1px solid rgba(255,255,255,0.06)" }}>{CRICKET_LABELS[idx]}</div>
                <div className="text-center py-2 text-lg font-bold" style={{ fontFamily:"Oswald,sans-serif", color:marks[1][idx]>=3?TC(1):"rgba(255,255,255,0.7)" }}>{markSymbol(marks[1][idx])}</div>
              </div>
            ))}
          </div>
          {lastHit && <div className="text-center text-xs mt-2 font-bold" style={{ color:"#ffd24a", fontFamily:"Oswald,sans-serif" }}>Hit: {lastHit}</div>}
        </SectionCard>
        <TurnBanner name={teams[turn][active[turn]]} turn={turn} msg={includesBull ? "— hit 15–20 or Bull" : "— hit 15–20 (no bull)"} />
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard visitDartCount={visitDarts.length} onDart={handleDart}
          onMiss={() => handleDart({ segment:0, multiplier:1, value:0, label:"Miss" })}
          onUndo={() => visitDarts.length > 0 && setVisitDarts(p => p.slice(0,-1))}
          activeSegments={CRICKET_NUMS.slice(0, numCount)} highlightSegments={CRICKET_NUMS.slice(0, numCount)}
        />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Team Halve-It Scorer ───────────────────────────────────────────────────────
export function TeamHalveItScorer({ team1, team2, gameKey, onWin, onAbandon }: {
  team1: [string, string]; team2: [string, string]; gameKey: string;
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
}) {
  const safeTimeout = useSafeTimeout();
  const isBobs = gameKey === "bobs_27";
  const targets = isBobs ? Array.from({length:20},(_,i)=>i+1) : HALVEIT_TARGETS;
  const targetLabels = isBobs ? targets.map(n=>`D${n}`) : HALVEIT_LABELS;

  const [round, setRound]           = useSnapState("TeamHalveItScorer.round", 0);
  const [turn, setTurn]             = useSnapState<0|1>("TeamHalveItScorer.turn", 0);
  const [active, setActive]         = useSnapState<[0|1, 0|1]>("TeamHalveItScorer.active", [0, 0]);
  const [scores, setScores]         = useSnapState<[number,number]>("TeamHalveItScorer.scores", isBobs ? [27,27] : [0,0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("TeamHalveItScorer.visitDarts", []);
  const [roundScore, setRoundScore] = useSnapState("TeamHalveItScorer.roundScore", 0);
  const [hit, setHit]               = useSnapState("TeamHalveItScorer.hit", false);

  const teams = [team1, team2] as [[string, string], [string, string]];
  const TC = (i: 0|1) => i === 0 ? "#22c55e" : "#ee0a78";
  const curTarget = targets[round];

  const dartHitsTarget = (dart: Dart): boolean => {
    if (isBobs) { const n = targets[round] as number; return dart.segment === n && dart.multiplier === 2; }
    if (curTarget === "D") return dart.multiplier === 2;
    if (curTarget === "T") return dart.multiplier === 3;
    if (curTarget === "Bull") return dart.segment === 25;
    return dart.segment === curTarget;
  };

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (dartHitsTarget(dart)) { setHit(true); setRoundScore(prev => prev + dart.value); }
    if (nv.length === 3) {
      const hitTarget = hit || dartHitsTarget(dart);
      const rs = roundScore + (dartHitsTarget(dart) ? dart.value : 0);
      setScores(prev => {
        const ns: [number,number] = [...prev] as [number,number];
        if (hitTarget || rs > 0) ns[turn] += rs;
        else if (isBobs) ns[turn] -= (targets[round] as number) * 2;
        else ns[turn] = Math.floor(ns[turn] / 2);
        return ns;
      });
      setVisitDarts([]); setRoundScore(0); setHit(false);
      setActive(prev => { const n = [...prev] as [0|1, 0|1]; n[turn] = n[turn]===0?1:0; return n; });
      if (turn === 1) {
        if (round + 1 >= targets.length) {
          safeTimeout(() => { setScores(sc => { onWin(sc[0]>=sc[1]?0:1, `${sc[0]} vs ${sc[1]}`); return sc; }); }, 300);
        } else { setRound(r => r+1); setTurn(0); }
      } else { setTurn(1); }
    }
  };

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily:"Oswald,sans-serif" }}>{isBobs ? "Bob's 27" : "Halve-It"} Doubles</h2>
          <p className="text-sm" style={{ color:"#ffd24a", fontFamily:"Oswald,sans-serif" }}>Round {round+1}/{targets.length} — Target: {targetLabels[round]}</p>
          {!isBobs && <p className="text-xs" style={{ color:"rgba(255,255,255,0.3)" }}>Miss = team score halved</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {([0,1] as const).map(i => (
            <div key={i} className="pdc-card p-3 text-center relative overflow-hidden" style={{ borderColor:turn===i?TC(i):"rgba(255,255,255,0.06)", boxShadow:turn===i?`0 0 20px ${TC(i)}22`:undefined }}>
              {turn === i && <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background:TC(i) }} />}
              <div className="text-xs font-bold uppercase mb-0.5" style={{ fontFamily:"Oswald,sans-serif", color:TC(i), opacity:turn===i?1:0.5, letterSpacing:"0.08em" }}>Team {i+1}</div>
              <div className="font-black" style={{ fontFamily:"Oswald,sans-serif", fontSize:"2.2rem", color:turn===i?"#fff":"rgba(255,255,255,0.3)", lineHeight:1 }}>{scores[i]}</div>
              <div className="mt-1.5 space-y-0.5">
                {teams[i].map((name, j) => {
                  const isActive = turn===i && active[i]===j;
                  return <div key={j} className="text-xs flex items-center justify-center gap-1" style={{ fontFamily:"Oswald,sans-serif", color:isActive?TC(i):"rgba(255,255,255,0.3)", fontWeight:isActive?700:400 }}>
                    {isActive && <span style={{ fontSize:"0.55rem" }}>▶</span>}{name}
                  </div>;
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-1 flex-wrap justify-center">
          {targets.map((t, i) => (
            <div key={i} style={{ width:"2rem",height:"2rem",borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:"0.6rem",fontFamily:"Oswald,sans-serif",background:i<round?"rgba(34,197,94,0.2)":i===round?"rgba(255,210,74,0.2)":"rgba(255,255,255,0.05)",border:i===round?"1.5px solid #ffd24a":i<round?"1px solid rgba(34,197,94,0.4)":"1px solid rgba(255,255,255,0.08)",color:i<round?"#22c55e":i===round?"#ffd24a":"rgba(255,255,255,0.3)" }}>
              {typeof t === "number" ? (isBobs ? `D${t}` : `${t}`) : t}
            </div>
          ))}
        </div>
        <TurnBanner name={teams[turn][active[turn]]} turn={turn} msg={`— hit ${targetLabels[round]}`} />
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard visitDartCount={visitDarts.length} onDart={handleDart}
          onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
          highlightSegments={typeof curTarget==="number"?[curTarget]:curTarget==="Bull"?[25]:undefined}
        />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Team Count Up Scorer ───────────────────────────────────────────────────────
export function TeamCountUpScorer({ team1, team2, config, onWin, onAbandon }: {
  team1: [string, string]; team2: [string, string];
  config: { target?: number; rounds?: number; bullsOnly?: boolean };
  onWin: (w: 0|1, d?: string) => void; onAbandon: () => void;
}) {
  const safeTimeout = useSafeTimeout();
  const target    = config.target ?? 501;
  const maxRounds = config.rounds ?? 0;
  const bullsOnly = config.bullsOnly ?? false;

  const [scores, setScores]         = useSnapState<[number,number]>("TeamCountUpScorer.scores", [0,0]);
  const [rounds, setRounds]         = useSnapState<[number,number]>("TeamCountUpScorer.rounds", [0,0]);
  const [turn, setTurn]             = useSnapState<0|1>("TeamCountUpScorer.turn", 0);
  const [active, setActive]         = useSnapState<[0|1, 0|1]>("TeamCountUpScorer.active", [0, 0]);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("TeamCountUpScorer.visitDarts", []);

  const teams = [team1, team2] as [[string, string], [string, string]];
  const TC = (i: 0|1) => i === 0 ? "#22c55e" : "#ee0a78";

  const handleDart = (dart: Dart) => {
    if (visitDarts.length >= 3) return;
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const bullHits = nv.filter(d => d.segment === 25).length;
      const cum = bullsOnly ? bullHits : nv.reduce((s,d) => s+d.value, 0);
      setScores(prev => {
        const ns: [number,number] = [...prev] as [number,number];
        ns[turn] += cum;
        if (maxRounds === 0 && ns[turn] >= target) {
          const label = bullsOnly ? `${ns[turn]} bulls!` : `Reached ${target} pts!`;
          safeTimeout(() => onWin(turn, label), 300);
        }
        return ns;
      });
      setRounds(prev => {
        const nr: [number,number] = [...prev] as [number,number];
        nr[turn]++;
        if (maxRounds > 0 && nr[0] >= maxRounds && nr[1] >= maxRounds) {
          safeTimeout(() => { setScores(sc => { onWin(sc[0]>=sc[1]?0:1, `${sc[0]} vs ${sc[1]}`); return sc; }); }, 300);
        }
        return nr;
      });
      setVisitDarts([]);
      setActive(prev => { const n = [...prev] as [0|1, 0|1]; n[turn] = n[turn]===0?1:0; return n; });
      setTurn(t => t===0?1:0);
    }
  };

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily:"Oswald,sans-serif" }}>
            {bullsOnly ? "Bull Rush Doubles" : maxRounds > 0 ? "High Score Doubles" : "Count Up Doubles"}
          </h2>
          <p className="text-xs mt-1" style={{ color:"rgba(255,255,255,0.3)" }}>
            {bullsOnly ? "Only bull hits count" : maxRounds > 0 ? `${maxRounds} rounds each` : `Race to ${target}`}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {([0,1] as const).map(i => (
            <div key={i} className="pdc-card p-3 text-center relative overflow-hidden" style={{ borderColor:turn===i?TC(i):"rgba(255,255,255,0.06)", boxShadow:turn===i?`0 0 20px ${TC(i)}22`:undefined }}>
              {turn === i && <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background:TC(i) }} />}
              <div className="text-xs font-bold uppercase mb-0.5" style={{ fontFamily:"Oswald,sans-serif", color:TC(i), opacity:turn===i?1:0.5, letterSpacing:"0.08em" }}>Team {i+1}</div>
              <div className="font-black" style={{ fontFamily:"Oswald,sans-serif", fontSize:"2.2rem", color:turn===i?"#fff":"rgba(255,255,255,0.3)", lineHeight:1 }}>{scores[i]}</div>
              <div className="text-xs" style={{ color:"rgba(255,255,255,0.2)", fontFamily:"Oswald,sans-serif" }}>
                {maxRounds>0?`${rounds[i]}/${maxRounds} rounds`:`Target: ${target}`}
              </div>
              <div className="mt-1.5 space-y-0.5">
                {teams[i].map((name, j) => {
                  const isActive = turn===i && active[i]===j;
                  return <div key={j} className="text-xs flex items-center justify-center gap-1" style={{ fontFamily:"Oswald,sans-serif", color:isActive?TC(i):"rgba(255,255,255,0.3)", fontWeight:isActive?700:400 }}>
                    {isActive && <span style={{ fontSize:"0.55rem" }}>▶</span>}{name}
                  </div>;
                })}
              </div>
            </div>
          ))}
        </div>
        <TurnBanner name={teams[turn][active[turn]]} turn={turn} msg={bullsOnly ? "— aim at Bull!" : "— score as many as you can"} />
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard visitDartCount={visitDarts.length} onDart={handleDart}
          onMiss={() => handleDart({segment:0,multiplier:1,value:0,label:"Miss"})}
          onUndo={() => visitDarts.length > 0 && setVisitDarts(p=>p.slice(0,-1))}
          highlightSegments={bullsOnly?[25]:undefined}
        />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── 99 Darts Scorer ────────────────────────────────────────────────────────────
export function NinetyNineDartsScorer({ p1Name, config, onWin, onAbandon, onPracticeStats, newScoringUI }: {
  p1Name: string;
  config: { variant?: "standard" | "doubles" | "trebles" };
  onWin: (w: 0|1, d?: string) => void;
  onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void;
  newScoringUI?: boolean;
}) {
  const safeTimeout = useSafeTimeout();
  const variant = config.variant ?? "standard";
  const [target, setTarget]         = useSnapState<number | null>("NinetyNineDartsScorer.target", null);
  const [visitDarts, setVisitDarts] = useSnapState<Dart[]>("NinetyNineDartsScorer.visitDarts", []);
  const [dartsThrown, setDartsThrown] = useSnapState("NinetyNineDartsScorer.dartsThrown", 0);
  const [score, setScore]           = useSnapState("NinetyNineDartsScorer.score", 0);
  const [done, setDone]             = useSnapState("NinetyNineDartsScorer.done", false);
  const [flashMsg, setFlashMsg]     = useState<string | null>(null);

  const TOTAL_DARTS = 99;
  const variantLabel = variant === "doubles" ? "Doubles" : variant === "trebles" ? "Trebles" : "Standard";
  const maxPerDart   = variant === "standard" ? 3 : 1;
  const maxScore     = TOTAL_DARTS * maxPerDart;

  const siteBg: React.CSSProperties = {
    backgroundImage: "linear-gradient(rgba(4,4,10,0.84), rgba(4,4,10,0.92)), url('https://i.postimg.cc/Bbf9fbrp/pdc1.jpg')",
    backgroundSize: "cover", backgroundPosition: "center",
  };

  function getDartScore(dart: Dart, t: number): number {
    if (dart.segment !== t) return 0;
    if (variant === "standard") return dart.multiplier;
    if (variant === "doubles")  return dart.multiplier === 2 ? 1 : 0;
    if (variant === "trebles")  return dart.multiplier === 3 ? 1 : 0;
    return 0;
  }

  const handleDart = (dart: Dart) => {
    if (target === null || done || visitDarts.length >= 3) return;
    const t = target;
    const pts = getDartScore(dart, t);
    if (pts > 0) {
      const label = variant === "standard"
        ? (dart.multiplier === 3 ? "TREBLE!" : dart.multiplier === 2 ? "Double!" : "Hit!")
        : "HIT!";
      setFlashMsg(`${label} +${pts}`);
      safeTimeout(() => setFlashMsg(null), 800);
    }
    const nv = [...visitDarts, dart];
    setVisitDarts(nv);
    if (nv.length === 3) {
      const visitPts = nv.reduce((acc, d) => acc + getDartScore(d, t), 0);
      setScore(prev => {
        const ns = prev + visitPts;
        const newDarts = dartsThrown + 3;
        if (newDarts >= TOTAL_DARTS) {
          setDone(true);
          const pct = Math.round((ns / maxScore) * 100);
          safeTimeout(() => {
            onPracticeStats?.({ sessionData: { mode: "99darts", p1Score: ns } });
            onWin(0, `${ns}/${maxScore} (${pct}%)`);
          }, 1000);
        }
        return ns;
      });
      setDartsThrown(prev => prev + 3);
      setVisitDarts([]);
    }
  };

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => {
    if (visitDarts.length > 0) setVisitDarts(p => p.slice(0, -1));
  };

  // ── Setup screen ─────────────────────────────────────────────────────────────
  if (target === null) {
    const nums = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
    const rule = variant === "standard"
      ? "S = 1pt · D = 2pts · T = 3pts"
      : variant === "doubles"
      ? "Only doubles count · 1 pt per hit · max 99"
      : "Only trebles count · 1 pt per hit · max 99";
    return (
      <div className="kp-root" style={{ minHeight:"100dvh", display:"flex", flexDirection:"column", justifyContent:"center", gap:16, padding:"1.5rem 1rem", ...siteBg }}>
        <div className="kp-head">
          <div className="text-xs font-bold uppercase tracking-widest mb-2" style={{ color:"#00c8a0", fontFamily:"Oswald,sans-serif" }}>
            99 Darts · {variantLabel}
          </div>
          <h2 className="pm-chrome text-3xl font-bold uppercase tracking-wide" style={{ fontFamily:"Oswald,sans-serif" }}>
            Pick Your Target
          </h2>
          <p className="text-xs mt-2" style={{ color:"rgba(255,255,255,0.4)" }}>{rule}</p>
        </div>
        <div className="mc-card" style={{ padding:12, width:"100%", maxWidth:"26rem", margin:"0 auto" }}>
          <div className="kp-grid">
            {nums.map(n => (
              <button key={n} onClick={() => setTarget(n)}><span>{n}</span></button>
            ))}
          </div>
          {variant !== "trebles" && (
            <button onClick={() => setTarget(25)} className="active:scale-95"
              style={{ marginTop:8, width:"100%", height:52, borderRadius:14, fontFamily:"Oswald,sans-serif", fontWeight:700, fontSize:16, letterSpacing:".12em", textTransform:"uppercase",
                background:"linear-gradient(180deg,#2a0f1d,#12080f)", border:"1px solid rgba(255,0,92,.55)", color:"#ff5c93", boxShadow:"0 0 16px rgba(255,0,92,.2)" }}>
              Bull
            </button>
          )}
        </div>
        <button onClick={onAbandon} className="kp-abandon" style={{ width:"100%", maxWidth:"26rem", margin:"0 auto" }}>← Back</button>
      </div>
    );
  }

  // ── Active / done ─────────────────────────────────────────────────────────────
  const targetLabel = target === 25 ? "Bull" : String(target);
  const dartsInFlight = dartsThrown + visitDarts.length;
  const remaining = TOTAL_DARTS - dartsInFlight;
  const visitNum  = Math.floor(dartsThrown / 3) + 1;
  const pct = dartsInFlight > 0 ? Math.round((score / (dartsInFlight * maxPerDart)) * 100) : 0;

  if (newScoringUI) {
    return (
      <ModernParty
        heading={`99 Darts · ${targetLabel}`} sub={variantLabel}
        names={[p1Name, ""]} turn={0} solo
        cards={[{ score, unit: `/${maxScore}`, line: { label: "Accuracy", value: `${pct}%` }, stats: [{ label: "Visit", value: `${done ? 33 : visitNum}/33` }, { label: "Darts left", value: remaining }] }, { score: 0 }]}
        note={flashMsg ?? `Aim at ${targetLabel}`}
        visitDarts={visitDarts} disabled={done}
        onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo}
        targets={[target]} onAbandon={onAbandon}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        <div className="pdc-divider" />
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily:"Oswald,sans-serif", color:"#00c8a0" }}>
            99 Darts at {targetLabel} · {variantLabel}
          </div>
          <div className="text-xs mt-0.5" style={{ color:"rgba(255,255,255,0.25)", fontFamily:"Oswald,sans-serif" }}>{p1Name}</div>
        </div>
        <div className="pdc-divider" />
        <div className="flex items-center justify-around px-4">
          <div className="text-center">
            <div className="text-5xl font-black" style={{ fontFamily:"Oswald,sans-serif", color:"#ffd24a" }}>{score}</div>
            <div className="text-xs mt-1" style={{ color:"rgba(255,255,255,0.25)" }}>/ {maxScore} max</div>
          </div>
          <div className="text-center">
            <div className="text-3xl font-black" style={{ fontFamily:"Oswald,sans-serif", color: pct >= 60 ? "#00c8a0" : pct >= 30 ? "#ffd24a" : "rgba(255,255,255,0.5)" }}>
              {pct}%
            </div>
            <div className="text-xs mt-1" style={{ color:"rgba(255,255,255,0.25)" }}>accuracy</div>
          </div>
          <div className="text-center">
            <div className="text-3xl font-black" style={{ fontFamily:"Oswald,sans-serif", color:"rgba(255,255,255,0.6)" }}>{remaining}</div>
            <div className="text-xs mt-1" style={{ color:"rgba(255,255,255,0.25)" }}>darts left</div>
          </div>
        </div>
        <div className="px-4">
          <div className="flex items-center justify-between mb-1" style={{ color:"rgba(255,255,255,0.2)", fontFamily:"Oswald,sans-serif", fontSize:"0.6rem", letterSpacing:"0.08em" }}>
            <span>VISIT {done ? 33 : visitNum} / 33</span>
            <span>{dartsInFlight} / {TOTAL_DARTS} DARTS</span>
          </div>
          <div className="w-full rounded-full" style={{ height:4, background:"rgba(255,255,255,0.06)" }}>
            <div className="rounded-full transition-all duration-300" style={{ height:4, width:`${(dartsInFlight / TOTAL_DARTS)*100}%`, background:"#00c8a0" }} />
          </div>
        </div>
        {flashMsg && (
          <div className="text-center font-black" style={{ fontFamily:"Oswald,sans-serif", color:"#00c8a0", fontSize:"1rem" }}>{flashMsg}</div>
        )}
        <VisitDarts darts={visitDarts} />
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard seat={0} visitDartCount={visitDarts.length}
          onDart={handleDart}
          onMiss={handleMiss}
          onUndo={handleUndo}
          disabled={done}
          highlightSegments={[target]}
        />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}

// ── Master-501 Scorer ──────────────────────────────────────────────────────────
// Solo 501 double-out vs a per-leg dart budget. Exceed the budget = leg loss.
export function Master501Scorer({
  playerName, dartLimit, legs, legsNeeded, tierName, tierColor, onMatchResult, onAbandon, onPracticeStats, newScoringUI, modifiers = [],
}: {
  newScoringUI?: boolean;
  /** Master 501 Cup twists: "short" (fewer darts, already in dartLimit), "bigDoubles" (finish on D10-D20 or the bull), "noT20" (treble 20 scores nothing). */
  modifiers?: string[];
  playerName: string;
  dartLimit:  number;
  legs:       number;
  legsNeeded: number;
  tierName:   string;
  tierColor:  string;
  onMatchResult: (result: "win" | "loss", legsWon: number, legsLost: number) => void;
  onAbandon:  () => void;
  onPracticeStats?: (s: PracticeStats) => void;
}) {
  const safeTimeout = useSafeTimeout();
  const START = 501;
  const [score,      setScore]      = useSnapState("Master501Scorer.score", START);
  const [legWins,    setLegWins]    = useSnapState("Master501Scorer.legWins", 0);
  const [legLosses,  setLegLosses]  = useSnapState("Master501Scorer.legLosses", 0);
  const [dil,        setDil]        = useSnapState("Master501Scorer.dil", 0);   // darts in current leg (committed)
  const [visitDarts, setVD]         = useSnapState<Dart[]>("Master501Scorer.visitDarts", []);
  const [bust,       setBust]       = useSnapState("Master501Scorer.bust", false);
  const [bustMsg,    setBustMsg]    = useState("");
  const [flash,      setFlash]      = useState("");
  const [legDone,    setLegDone]    = useSnapState<"win" | "loss" | null>("Master501Scorer.legDone", null);
  const [matchDone,  setMatchDone]  = useSnapState<"win" | "loss" | null>("Master501Scorer.matchDone", null);
  const { fs, toggle: toggleFs, supported: fsSupported } = useFullscreen();
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

  const legWinsRef   = useRef(0);
  const legLossesRef = useRef(0);
  const losingThreshold = legsNeeded; // symmetric best-of (e.g. BO5→3, BO9→5, BO11→6)

  // Dart-by-dart tracking for session history
  const dartLogRef    = useRef<DartThrow[]>([]);
  const totalScoreRef = useRef(0);
  const s180sRef      = useRef(0);
  const coAttRef      = useRef(0);
  const coHitsRef     = useRef(0);

  // On a winning visit the darts are already counted in dil (and stay on show in visitDarts).
  const dartsUsed = dil + (legDone ? 0 : visitDarts.length);
  const dartsLeft = dartLimit - dartsUsed;
  const frac      = Math.max(0, dartsLeft) / dartLimit;
  const dColor    = frac > 0.5 ? "#22c55e" : frac > 0.2 ? "#ffd24a" : "#ff005c";

  // Notify parent after match is decided — emit stats first, then result after 1500ms
  useEffect(() => {
    if (!matchDone) return;
    onPracticeStats?.({
      p1Darts: dartLogRef.current.length,
      p1Score: totalScoreRef.current,
      p1_180s: s180sRef.current,
      p1CheckoutAttempts: coAttRef.current,
      p1CheckoutHits: coHitsRef.current,
      dartLog: [...dartLogRef.current],
    });
    const t = safeTimeout(() => onMatchResult(matchDone, legWinsRef.current, legLossesRef.current), 1500);
    return () => clearTimeout(t);
  }, [matchDone]); // eslint-disable-line react-hooks/exhaustive-deps

  const resetLeg = useCallback(() => {
    safeTimeout(() => {
      setScore(START); setDil(0); setVD([]);
      setBust(false); setBustMsg(""); setLegDone(null); setFlash("");
    }, 2000);
  }, []);

  const winLeg = useCallback(() => {
    setFlash("🎯 LEG WON!");
    setLegDone("win");
    setLegWins(prev => {
      const n = prev + 1; legWinsRef.current = n;
      if (n >= legsNeeded) { setMatchDone("win"); } else { resetLeg(); }
      return n;
    });
  }, [legsNeeded, resetLeg]);

  const lossLeg = useCallback(() => {
    setFlash("❌ DARTS EXHAUSTED");
    setLegDone("loss");
    setLegLosses(prev => {
      const n = prev + 1; legLossesRef.current = n;
      if (n >= losingThreshold) { setMatchDone("loss"); } else { resetLeg(); }
      return n;
    });
  }, [losingThreshold, resetLeg]);

  const handleDart = useCallback((thrown: Dart) => {
    if (bust || legDone || matchDone) return;
    if (visitDarts.length >= 3) return;
    if (dil >= dartLimit) return; // guard: dart limit already triggered
    // Twist: treble 20 scores nothing.
    const dart: Dart = modifiers.includes("noT20") && thrown.segment === 20 && thrown.multiplier === 3 ? { ...thrown, value: 0, label: "T20 ✗" } : thrown;

    // Track dart in session log
    const phase: "scoring" | "checkout" = score <= 170 ? "checkout" : "scoring";
    dartLogRef.current.push({ seg: dart.segment, mult: dart.multiplier, val: dart.value, phase });
    if (visitDarts.length === 0 && score <= 170) coAttRef.current++;

    const nv  = [...visitDarts, dart];
    const cum = nv.reduce((s, d) => s + d.value, 0);
    const rem = score - cum;

    if (rem < 0 || rem === 1) {
      const newDil = dil + nv.length;
      setDil(newDil); setBust(true);
      setBustMsg(rem < 0 ? "BUST — overshot!" : "BUST — can't leave 1!");
      safeTimeout(() => {
        setBust(false); setBustMsg(""); setVD([]);
        if (newDil >= dartLimit) lossLeg();
      }, 1200);
      return;
    }

    if (rem === 0) {
      const bull = dart.segment === 25 && dart.value === 50;
      const big = !modifiers.includes("bigDoubles") || bull || dart.segment >= 10;
      const valid = (dart.multiplier === 2 || bull) && big;
      const newDil = dil + nv.length;
      setDil(newDil);
      if (valid) {
        const won = legWinsRef.current + 1;
        playWin({ kind: won >= legsNeeded ? "match" : "leg", name: playerName, seat: 0, out: cum, used: newDil, ...(nv.some(d => (d as Dart & { typed?: boolean }).typed) ? {} : { darts: nv.map(d => d.label) }),
          ...(legsNeeded > 1 ? { score: { names: [playerName, "The dart limit"] as [string, string], legs: [won, legLossesRef.current] as [number, number] } } : {}) });
        totalScoreRef.current += score; coHitsRef.current++; setVD(nv); winLeg(); return;
      }
      setBust(true); setBustMsg(dart.multiplier === 2 || (dart.segment === 25 && dart.value === 50) ? "BUST — big doubles only (D10–D20 or bull)!" : "BUST — must finish on a double!");
      safeTimeout(() => {
        setBust(false); setBustMsg(""); setVD([]);
        if (newDil >= dartLimit) lossLeg();
      }, 1200);
      return;
    }

    setVD(nv);
    if (nv.length === 3) {
      const newDil = dil + 3;
      totalScoreRef.current += cum;
      if (cum === 180) s180sRef.current++;
      setDil(newDil); setScore(prev => prev - cum); setVD([]);
      if (newDil >= dartLimit) safeTimeout(() => lossLeg(), 400);
    }
  }, [bust, legDone, matchDone, visitDarts, score, dil, dartLimit, winLeg, lossLeg, modifiers]);

  const handleMiss = () => handleDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const handleUndo = () => {
    if (!bust && visitDarts.length > 0) {
      dartLogRef.current = dartLogRef.current.slice(0, -1);
      setVD(prev => prev.slice(0, -1));
    }
  };

  // Leg status dots
  const wDots = Array.from({ length: legsNeeded },   (_, i) => i < legWins   ? "win"  : "empty");
  const lDots = Array.from({ length: losingThreshold }, (_, i) => i < legLosses ? "loss" : "empty");

  const isDisabled = !!(bust || legDone || matchDone);

  // Live checkout: update after every dart thrown in the current visit
  const cumRender     = visitDarts.reduce((s, d) => s + d.value, 0);
  const liveScore501  = score - cumRender;
  const m501Checkout  = (!bust && !legDone && liveScore501 >= 2 && liveScore501 <= 170)
    ? CHECKOUTS[liveScore501] : undefined;

  // ── New scorer layout (Visit total / Per dart), like 501 everywhere else ──
  // Presentation only: every score still goes through handleDart, so the dart
  // limit, busts, the double-out and the session stats are unchanged. The
  // Master-501 bits (tier, darts-left meter, win/lose legs) ride in the banner.
  const [preferredM5] = useScorerStyle();
  const [matchStyleM5, setMatchStyleM5] = useSnapState<ModernMode | "classic" | null>("Master501Scorer.matchStyle", null);
  const wantedM5: ModernMode | "classic" = matchStyleM5 ?? preferredM5;
  // Dart-by-dart twists can't be seen in a typed visit total, so those runs are scored per dart.
  const perDartOnly = modifiers.includes("noT20") || modifiers.includes("bigDoubles");
  const modeM5: ModernMode | null = !newScoringUI ? null : perDartOnly ? "perdart" : wantedM5 === "classic" ? null : wantedM5 === "total" ? "total" : "perdart";
  const m5QueueRef = useRef<Dart[]>([]);
  const [m5Tick, setM5Tick] = useState(0);
  const handleDartRefM5 = useRef(handleDart);
  handleDartRefM5.current = handleDart;
  useEffect(() => {
    if (m5QueueRef.current.length === 0) return;
    if (bust || legDone || matchDone) { m5QueueRef.current = []; return; }
    handleDartRefM5.current(m5QueueRef.current.shift()!);
  }, [m5Tick, visitDarts, dil, bust, legDone, matchDone]);
  const m5History = useRef<number[]>([]);
  const lastScoreRef = useRef(score);
  useEffect(() => { if (score < lastScoreRef.current) m5History.current.push(lastScoreRef.current - score); lastScoreRef.current = score; }, [score]);

  if (modeM5) {
    const legNo = legWins + legLosses + 1;
    const banner = (
      <div className="m5-banner" style={{ ["--m5" as any]: tierColor, ["--dc" as any]: dColor }}>
        <div className="m5-row">
          <span className="m5-tier">{tierName}</span>
          <span className="m5-legs" title={`${legLosses} of ${losingThreshold} legs lost`}>
            <b>Legs lost</b>
            {lDots.map((d, i) => <i key={`l${i}`} className={d === "loss" ? "l" : ""} />)}
          </span>
        </div>
        <div className="m5-meter">
          <span className="m5-left"><b>{Math.max(0, dartsLeft)}</b> darts left <small>of {dartLimit}</small></span>
          <span className="m5-bar"><i style={{ width: `${frac * 100}%` }} /></span>
        </div>
        {modifiers.length > 0 && <div className="m5-twists">{modifiers.map(m => <span key={m}>{m === "short" ? "Fewer darts" : m === "bigDoubles" ? "Big doubles" : "No T20"}</span>)}</div>}
        {flash && !bust && <div className={`m5-flash ${legDone === "win" ? "win" : "loss"}`}>{flash}</div>}
      </div>
    );
    const darts = dartLogRef.current.length;
    return (
      <ModernX01
        mode={modeM5}
        canTotal={!perDartOnly}
        onMode={m => setMatchStyleM5(m)}
        names={[playerName, ""]}
        solo
        scores={[score, 0]}
        turn={0}
        heading={`Master 501 · Leg ${legNo}`}
        legsLine={`Win ${legsNeeded} legs before you lose ${losingThreshold}`}
        legWins={[legWins, 0]}
        legsNeeded={legsNeeded}
        stats={[{ avg: darts ? ((totalScoreRef.current / darts) * 3).toFixed(1) : "–", darts: dartsUsed }, { avg: "–", darts: 0 }]}
        routes={[m501Checkout, undefined]}
        visitDarts={visitDarts}
        bust={bust}
        bustMsg={bustMsg}
        waitingMsg={legDone ? (legDone === "win" ? "Leg won" : "Out of darts") : undefined}
        disabled={isDisabled || m5QueueRef.current.length > 0}
        doubleOut
        onDart={handleDart}
        onMiss={handleMiss}
        onUndo={handleUndo}
        onDarts={ds => {
          if (isDisabled || visitDarts.length > 0 || m5QueueRef.current.length > 0) return;
          m5QueueRef.current = ds.map(d => ({ ...d, typed: true }) as Dart);
          setM5Tick(t => t + 1);
        }}
        topBanner={banner}
        menu={[
          ...(fsSupported ? [{ label: fs ? "Exit fullscreen" : "Fullscreen", onClick: toggleFs }] : []),
          { label: "Use classic scorer for this match", onClick: () => setMatchStyleM5("classic") },
          { label: "Abandon match", danger: true, onClick: () => { if (window.confirm("Abandon this match?")) onAbandon(); } },
        ]}
        lastVisit={[m5History.current.length ? m5History.current[m5History.current.length - 1] : null, null]}
      />
    );
  }

  return (
    <ScorerLayout
      top={<div className="space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="text-xs font-black uppercase tracking-widest px-2 py-0.5 rounded"
              style={{ fontFamily: "Oswald,sans-serif", background: tierColor + "20", color: tierColor, border: `1px solid ${tierColor}40` }}>
              {tierName}
            </div>
            <span className="text-xs" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald,sans-serif", letterSpacing: "0.08em" }}>MASTER-501</span>
          </div>
          {fsSupported && (
          <button onClick={toggleFs} className={isMobile ? "" : "opacity-30 hover:opacity-100 transition-opacity"}
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: "0.5rem", padding: "0.4rem 0.75rem", color: "rgba(255,255,255,0.7)", display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.7rem", fontFamily: "Oswald,sans-serif", fontWeight: 700, letterSpacing: "0.08em", cursor: "pointer" }}>
            {fs ? <Minimize size={13} /> : <Maximize size={13} />}
            {fs ? "EXIT FULL" : "FULLSCREEN"}
          </button>
          )}
        </div>
        <div className="pdc-divider" />

        {/* Score + Dart counter */}
        <div className="flex gap-3">
          <div className="flex-1 rounded-xl px-3 py-3 text-center" style={{ background: "rgba(34,197,94,0.07)", border: "2px solid rgba(34,197,94,0.3)" }}>
            <div className="text-xs mb-1 uppercase tracking-wider" style={{ fontFamily: "Oswald,sans-serif", color: "rgba(255,255,255,0.35)", fontSize: "0.62rem" }}>
              {playerName.slice(0, 12).toUpperCase()}
            </div>
            <div className="font-black" style={{ fontFamily: "Oswald,sans-serif", fontSize: "3.2rem", color: "#fff", lineHeight: 1 }}>{score}</div>
          </div>
          <div className="flex-1 rounded-xl px-3 py-3 text-center" style={{ background: dColor + "0f", border: `2px solid ${dColor}55`, transition: "border-color 0.3s" }}>
            <div className="text-xs mb-1 uppercase tracking-wider" style={{ fontFamily: "Oswald,sans-serif", color: "rgba(255,255,255,0.35)", fontSize: "0.62rem" }}>DARTS LEFT</div>
            <div className="font-black" style={{ fontFamily: "Oswald,sans-serif", fontSize: "3.2rem", color: dColor, lineHeight: 1, transition: "color 0.3s" }}>
              {Math.max(0, dartsLeft)}
            </div>
            <div className="w-full rounded-full mt-1" style={{ height: 3, background: "rgba(255,255,255,0.07)" }}>
              <div className="rounded-full transition-all duration-300" style={{ height: 3, width: `${frac * 100}%`, background: dColor }} />
            </div>
            <div style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald,sans-serif", fontSize: "0.58rem", marginTop: 2 }}>of {dartLimit}</div>
          </div>
        </div>

        {/* Leg tracker */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1">
            {wDots.map((d, i) => (
              <div key={i} className="w-6 h-6 rounded-full flex items-center justify-center"
                style={{ background: d === "win" ? "rgba(34,197,94,0.18)" : "rgba(255,255,255,0.04)", border: `1.5px solid ${d === "win" ? "rgba(34,197,94,0.5)" : "rgba(255,255,255,0.1)"}`, fontSize: 9, color: d === "win" ? "#22c55e" : "transparent" }}>
                ✓
              </div>
            ))}
            <span className="ml-1 text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald,sans-serif", fontSize: "0.58rem" }}>/{legsNeeded} WIN</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="mr-1 text-xs" style={{ color: "rgba(255,255,255,0.2)", fontFamily: "Oswald,sans-serif", fontSize: "0.58rem" }}>LOSE/</span>
            {lDots.map((d, i) => (
              <div key={i} className="w-6 h-6 rounded-full flex items-center justify-center"
                style={{ background: d === "loss" ? "rgba(255,0,92,0.18)" : "rgba(255,255,255,0.04)", border: `1.5px solid ${d === "loss" ? "rgba(255,0,92,0.5)" : "rgba(255,255,255,0.1)"}`, fontSize: 9, color: d === "loss" ? "#ff005c" : "transparent" }}>
                ✗
              </div>
            ))}
          </div>
        </div>

        <VisitDarts darts={visitDarts} />

        {m501Checkout && <CheckoutBar checkout={m501Checkout} playerName={playerName} playerIdx={0} />}

        {(bust || flash) && (
          <div className="text-center font-black py-1" style={{ fontFamily: "Oswald,sans-serif", fontSize: "1.1rem", color: bust ? "#ff005c" : (legDone === "win" ? "#22c55e" : "#ff005c") }}>
            {bust ? bustMsg : flash}
          </div>
        )}
      </div>}
      bot={<div className="flex flex-col gap-2">
        <DartInputBoard visitDartCount={visitDarts.length} onDart={handleDart} onMiss={handleMiss} onUndo={handleUndo} disabled={isDisabled} />
        <AbandonBtn onAbandon={onAbandon} />
      </div>}
    />
  );
}
