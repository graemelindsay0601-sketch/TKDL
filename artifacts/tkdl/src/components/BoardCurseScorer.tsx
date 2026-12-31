import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Flame, Shield } from "lucide-react";
import { X01Scorer, CricketScorer } from "@/lib/scorers";
import type { GameResult } from "./game-scorer";
import type { BotConfig } from "@/lib/bot-engine";
import { createCurseRandom, getCursePool, getTierForVisit, rollCurse, type CurseDef, type CurseGameMode, type CurseTier } from "@/lib/board-curse-data";
import type { CCEffect } from "@/lib/card-effect-engine";
import { useNewScoringUI } from "@/lib/useNewScoringUI";
import { useShadowSender } from "@/lib/shadow-feed";
import { DartRecorderContext } from "@/lib/dart-recorder";
import { useGameLog, type LogSeat } from "@/lib/game-log";
import type { CallItHandle } from "@/lib/scorers";
import "./board-curse/curse-run.css";

// Vivid, tier-scaled colors so the curse readout reads clearly from across
// the room, not just up close — mild (amber) through severe (hot red).
const TIER_COLOR: Record<CurseTier, string> = { 1: "#ffb400", 2: "#ff6a00", 3: "#ff1744" };

export interface BoardCurseResult extends GameResult {
  visitsTaken: number;
  endedByVisitLimit?: boolean;
  decisiveCurse?: string;
  /** Ids of every curse that hit player 1 (you) — for the Curse Codex. */
  cursesFaced: string[];
}

interface BoardCurseScorerProps {
  gameMode: CurseGameMode;
  format: "solo" | "bot" | "local";
  p1Name: string;
  p2Name: string;
  botConfig?: BotConfig;
  /** Best-of-N legs for vs Bot / vs Local. Solo (and each Endless run) always plays exactly one leg at a time. */
  legs?: number;
  /** Extra content (e.g. the Endless-mode leg counter/Stop button) to show above the
   *  match — rendered inside the scorer's own scrollable region alongside the curse
   *  banner, never as a page-level sibling. See X01Scorer's topBanner for why that
   *  distinction matters on mobile. */
  topBanner?: React.ReactNode;
  /** In Survival, beginning another visit after this many visits ends the run. */
  visitLimit?: number;
  wardAvailable?: boolean;
  onWardUsed?: () => void;
  challengeSeed?: string;
  /** Curse Run: effects that sit under every curse for the whole leg (blessings, Dark Pacts). */
  extraEffects?: CCEffect[];
  /** Curse Run: cap on how severe curses get. */
  maxTier?: CurseTier;
  /** Curse Run: a curse strikes every Nth visit (1 = every visit). */
  strikeEvery?: number;
  /** How many wards you hold (overrides wardAvailable). */
  wards?: number;
  /** Curse Run (Lucky Charm): the first curse of the leg is wiped as it lands. */
  autoWardFirst?: boolean;
  /** Spin the curse wheel when the board escalates to a new severity. */
  wheel?: boolean;
  /** Hex Duel: each player picks the curse for their opponent's next visit (one of two). */
  hex?: boolean;
  /** Who is really playing (null: a guest, the bot or the board), so the game goes on their record. */
  playerIds?: [number | null, number | null];
  /** What kind of run this is, kept with the saved game. */
  runLabel?: string;
  onMatchComplete: (result: BoardCurseResult) => void;
  onAbandon: () => void;
}

export function BoardCurseScorer({ gameMode, format, p1Name, p2Name, botConfig, legs = 1, topBanner, visitLimit, wardAvailable = false, onWardUsed, challengeSeed, extraEffects, maxTier = 3, strikeEvery = 1, wards, autoWardFirst = false, wheel = true, hex = false, onMatchComplete, onAbandon, playerIds, runLabel }: BoardCurseScorerProps) {
  const newScoringUI = useNewScoringUI();
  if (typeof window !== "undefined") {
    sessionStorage.setItem("card_clash_mode", "true");
    sessionStorage.removeItem("card_clash_chaos_mode");
    sessionStorage.removeItem("card_clash_chaos_lab_mode");
    sessionStorage.setItem("card_clash_p1_cards", "[]");
    sessionStorage.setItem("card_clash_p2_cards", "[]");
  }
  useEffect(() => {
    return () => {
      sessionStorage.removeItem("card_clash_mode");
      sessionStorage.removeItem("card_clash_p1_cards");
      sessionStorage.removeItem("card_clash_p2_cards");
    };
  }, []);

  const [cardEffects, setCardEffects] = useState<CCEffect[]>([]);
  const [activeCurse, setActiveCurse] = useState<{ def: CurseDef; description: string; target: 0 | 1 } | null>(null);
  const [strikeBanner, setStrikeBanner] = useState<{ def: CurseDef; description: string; target: 0 | 1; spin?: boolean; warded?: boolean } | null>(null);
  const [wardsLeft, setWardsLeft] = useState(wards ?? (wardAvailable ? 1 : 0));
  // Your darts count towards your Shadow (Graeme, 21 Dec 2026): solo or against a bot, where you are Player 1.
  const sendShadow = useShadowSender("board_curse", { key: gameMode === "X01" ? "501" : "cricket", name: `Board Curse ${gameMode === "X01" ? "501" : "Cricket"}` }, playerIds);
  // The whole game goes in the game log, win or lose, whoever is playing.
  const seats: LogSeat[] = [{ id: playerIds?.[0] ?? null, name: p1Name }, { id: playerIds?.[1] ?? null, name: p2Name }];
  const glog = useGameLog({ source: "board_curse", key: gameMode === "X01" ? "501" : "cricket", name: `${runLabel ?? "Board Curse"} ${gameMode === "X01" ? "501" : "Cricket"}`, seats, length: { legs }, extra: { format, hex: !!hex } });
  const callItRef: CallItHandle = useRef(null);
  const toShadow = (s: Parameters<typeof sendShadow>[0]) => { glog.stats(s); sendShadow(s); };
  useEffect(() => { if (wards === undefined) setWardsLeft(wardAvailable ? 1 : 0); }, [wardAvailable, wards]);
  // The scorer only takes new effects when the list isn't empty, so "no curse" is sent as the
  // leg-long extras, or a harmless marker if there are none — an empty list would leave the old
  // curse live (that was why a ward used to only clear the readout).
  const base = (): CCEffect[] => extraEffects?.length ? extraEffects : [{ cardName: "No curse", appliedBy: 1, affectsPlayer: 0, status: "active", legDuration: true, hudHidden: true } as CCEffect];
  const facedRef = useRef<Set<string>>(new Set());
  const lastTierRef = useRef<CurseTier | 0>(0);
  const autoWardRef = useRef(autoWardFirst);
  // Hex Duel: the two curses on offer for each player's next visit, and the one their opponent chose.
  type Rolled = ReturnType<typeof rollCurse>;
  const [hexOffer, setHexOffer] = useState<{ for: 0 | 1; options: Rolled[]; picked: number | null } | null>(null);
  const hexOfferRef = useRef<{ for: 0 | 1; options: Rolled[]; picked: number | null } | null>(null);
  const isBot = (p: 0 | 1) => format === "bot" && p === 1;
  const visitCountRef = useRef(0);      // resets every leg — drives curse escalation tier within the current leg
  const totalVisitsRef = useRef(0);     // accumulates across the whole match — what's actually reported at the end
  const lastLegRef = useRef(0);
  // Last few curse IDs drawn (not just the one immediately before), so a
  // long leg doesn't keep cycling the same one or two curses back-to-back.
  const recentCurseIdsRef = useRef<string[]>([]);
  const activeCurseRef = useRef<{ def: CurseDef; description: string; target: 0 | 1 } | null>(null);
  const finishedRef = useRef(false);
  const duelTargetRef = useRef<{ target: 0 | 1; repeats: number } | null>(null);
  const randomRef = useRef<() => number>(challengeSeed ? createCurseRandom(challengeSeed) : Math.random);

  const names: [string, string] = [p1Name, p2Name];

  const handleLegStart = (legNumber: number) => {
    if (legNumber === lastLegRef.current) return;
    lastLegRef.current = legNumber;
    visitCountRef.current = 0;
    recentCurseIdsRef.current = [];
    lastTierRef.current = 0;
    setCardEffects(base());
    setActiveCurse(null);
    activeCurseRef.current = null;
    setStrikeBanner(null);
  };

  const handleVisitStart = (turn: 0 | 1 = 0) => {
    if (finishedRef.current) return;
    if (visitLimit && totalVisitsRef.current >= visitLimit) {
      finishedRef.current = true;
      callItRef.current?.finish(); // the leg never ended, so ask for the darts so far
      glog.done(1, `The curse held after ${visitLimit} visits`, { visits: visitLimit, cursesFaced: [...facedRef.current] });
      onMatchComplete({
        winnerIdx: 1,
        detail: `The curse held after ${visitLimit} visits`,
        visitsTaken: visitLimit,
        endedByVisitLimit: true,
        decisiveCurse: activeCurseRef.current?.def.name,
        cursesFaced: [...facedRef.current],
      });
      return;
    }
    visitCountRef.current += 1;
    totalVisitsRef.current += 1;
    const count = visitCountRef.current;
    const tier = Math.min(getTierForVisit(count), maxTier) as CurseTier;
    if (strikeEvery > 1 && count > 1 && (count - 1) % strikeEvery !== 0) {
      activeCurseRef.current = null; setActiveCurse(null); setCardEffects(base());
      return;
    }

    // A fresh curse strikes on every visit now (previously this was a
    // 15/35/55% roll by tier) — the tier still escalates how nasty the
    // curse can be as the leg drags on, just no longer whether one lands.
    let target: 0 | 1 = format === "solo" ? 0 : hex ? turn : randomRef.current() < 0.5 ? 0 : 1;
    if (format !== "solo" && !hex) {
      const previous = duelTargetRef.current;
      // Random targeting stays unpredictable, but nobody can be hit more
      // than twice in succession. This removes the unfair 4–5 visit runs
      // that could decide a duel before the other player was pressured.
      if (previous?.target === target && previous.repeats >= 2) target = target === 0 ? 1 : 0;
      duelTargetRef.current = previous?.target === target
        ? { target, repeats: previous.repeats + 1 }
        : { target, repeats: 1 };
    }
    // Hex Duel: use the curse the opponent picked for this visit (or the first on offer if they didn't
    // pick in time), then offer the thrower two curses for the opponent's next visit.
    const offered = hex ? hexOfferRef.current : null;
    const { def, effect, description } = offered && offered.for === target
      ? offered.options[offered.picked ?? 0]
      : rollCurse(gameMode, tier, recentCurseIdsRef.current, randomRef.current);
    if (hex) {
      const opp: 0 | 1 = target === 0 ? 1 : 0;
      const nextTier = Math.min(getTierForVisit(count + 1), maxTier) as CurseTier;
      const a = rollCurse(gameMode, nextTier, [def.id, ...recentCurseIdsRef.current], randomRef.current);
      const b = rollCurse(gameMode, nextTier, [def.id, a.def.id, ...recentCurseIdsRef.current], randomRef.current);
      // A CPU picks for you at random; people pick on their own turn.
      const offer = { for: opp, options: [a, b], picked: isBot(target) ? (randomRef.current() < 0.5 ? 0 : 1) : null };
      hexOfferRef.current = offer; setHexOffer(offer);
    }
    recentCurseIdsRef.current = [def.id, ...recentCurseIdsRef.current].slice(0, 3);
    const spin = wheel && tier !== lastTierRef.current;
    lastTierRef.current = tier;
    if (autoWardRef.current && target === 0) {
      autoWardRef.current = false;
      activeCurseRef.current = null; setActiveCurse(null); setCardEffects(base());
      setStrikeBanner({ def, description: "Lucky Charm wiped it before it landed.", target, spin, warded: true });
      return;
    }
    if (target === 0) facedRef.current.add(def.id);

    const fullEffect: CCEffect = {
      cardName: def.name,
      appliedBy: target === 0 ? 1 : 0,
      affectsPlayer: target,
      status: "active",
      // Without this, the shared effects engine expires any active effect
      // the instant the affected player finishes a visit (ccExpireOnTurnEnd)
      // — that's correct for a normal one-visit Card Clash card, but it was
      // silently killing every curse after exactly one visit regardless of
      // whether a new one was due to replace it. legDuration keeps it alive
      // until either a new curse overwrites it (setCardEffects above) or the
      // leg ends (handleLegStart clears it) — matching what the persistent
      // "Active Curse" readout has claimed all along.
      legDuration: true,
      ...effect,
    };
    setCardEffects([...(extraEffects ?? []), fullEffect]);
    const nextCurse = { def, description, target };
    activeCurseRef.current = nextCurse;
    setActiveCurse(nextCurse);
    setStrikeBanner({ ...nextCurse, spin });
  };

  useEffect(() => {
    if (!strikeBanner) return;
    const t = setTimeout(() => setStrikeBanner(null), strikeBanner.spin ? 4600 : 3500);
    return () => clearTimeout(t);
  }, [strikeBanner]);

  const handleMatchComplete = (winnerIdx: 0 | 1, detail?: string) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    glog.done(winnerIdx, detail ?? `${totalVisitsRef.current} visits`, { visits: totalVisitsRef.current, cursesFaced: [...facedRef.current] });
    onMatchComplete({ winnerIdx, detail, visitsTaken: totalVisitsRef.current, decisiveCurse: activeCurseRef.current?.def.name, cursesFaced: [...facedRef.current] });
  };

  const targetLabel = (target: 0 | 1) => format === "solo" ? "you" : names[target];

  const useWard = () => {
    if (wardsLeft <= 0 || !activeCurseRef.current) return;
    activeCurseRef.current = null;
    setWardsLeft(w => w - 1);
    setCardEffects(base());
    setActiveCurse(null);
    setStrikeBanner(null);
    onWardUsed?.();
  };

  // Everything here is rendered INSIDE the scorer's own scrollable top region (via
  // topBanner below), never as a page-level sibling above it — ScorerLayout claims the
  // full 100dvh for the scorer itself, so extra content placed outside/above it adds
  // real page height on top of that and pushes the whole scorer (including the pinned
  // keypad) off the bottom of the screen on mobile, forcing a scroll just to see it.
  // That's exactly what was happening to the "Active Curse" readout before this fix.
  const pickHex = (i: number) => {
    if (!hexOfferRef.current) return;
    const o = { ...hexOfferRef.current, picked: i };
    hexOfferRef.current = o; setHexOffer(o);
  };
  const combinedTopBanner = (
    <>
      {topBanner}
      {hex && hexOffer && !isBot(hexOffer.for === 0 ? 1 : 0) && (
        <div className="hx-picker">
          <div className="hx-head">{names[hexOffer.for === 0 ? 1 : 0]}: hex {names[hexOffer.for]}'s next visit</div>
          <div className="hx-options">
            {hexOffer.options.map((o, i) => (
              <button key={i} type="button" className={`hx-opt t${o.def.tier} ${hexOffer.picked === i ? "on" : ""}`} onClick={() => pickHex(i)}>
                <strong>{o.def.name}</strong>
              </button>
            ))}
          </div>
          <div className="hx-desc">{hexOffer.picked === null ? "Tap one. If you don't pick, the first is used." : hexOffer.options[hexOffer.picked].description}</div>
        </div>
      )}
      {activeCurse && (() => {
        const color = TIER_COLOR[activeCurse.def.tier];
        // Compact readout: kicker + ward on one line, then the curse and what it does, left-aligned,
        // so it stays short enough not to push the scores down on a phone.
        return (
          <div className="bc-curse-readout" style={{ ["--c" as string]: color }}>
            <div className="bcr-top">
              <Flame className="w-3.5 h-3.5 shrink-0" />
              <span>Active curse · {targetLabel(activeCurse.target)}</span>
              {wardsLeft > 0 && <button type="button" onClick={useWard}><Shield className="inline w-3 h-3 mr-1" />Ward{wardsLeft > 1 ? ` (${wardsLeft})` : ""}</button>}
            </div>
            <b>{activeCurse.def.name}</b>
            <p>{activeCurse.description}</p>
          </div>
        );
      })()}
    </>
  );

  return (
    <div style={{ position: "relative" }}>
      {/* Transient "new curse" flash — position:fixed, so (unlike the persistent
          banner above) it never adds page height and is safe to keep as a sibling. */}
      {/* Portalled to <body>: inside the app's <main> (its own stacking context) the flash sat
          under the sticky header and was never actually seen. */}
      {strikeBanner && typeof document !== "undefined" && createPortal((() => {
        const color = TIER_COLOR[strikeBanner.def.tier];
        return (
          <div
            style={{
              position: "fixed", top: "calc(env(safe-area-inset-top, 0px) + 10px)", left: "50%", transform: "translateX(-50%)", zIndex: 10020, width: "max-content",
              maxWidth: "92vw", padding: "14px 24px", borderRadius: "14px",
              background: `linear-gradient(135deg, ${color}38, transparent 70%), #140a0a`, boxShadow: `0 10px 40px rgba(0,0,0,.6), 0 0 24px ${color}55`,
              border: `2px solid ${color}`, color,
              animation: "curse-pulse 0.9s ease-in-out infinite",
              textAlign: "center", fontFamily: "Oswald, sans-serif",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.15em", color, textTransform: "uppercase" }}>
              <Flame className="w-4 h-4" />
              {strikeBanner.warded ? "Curse warded" : strikeBanner.spin && strikeBanner.def.tier > 1 ? `The board escalates — hits ${targetLabel(strikeBanner.target)}` : `New Curse — hits ${targetLabel(strikeBanner.target)}`}
              <Flame className="w-4 h-4" />
            </div>
            {strikeBanner.spin
              ? <CurseWheel key={`${strikeBanner.def.id}:${visitCountRef.current}`} names={getCursePool(gameMode).filter(c => c.tier === strikeBanner.def.tier).map(c => c.name)} final={strikeBanner.def.name} color={color} description={strikeBanner.description} struck={!!strikeBanner.warded} />
              : <>
                <div style={{ fontSize: "1.5rem", fontWeight: 900, color: "#fff", marginTop: "4px", textShadow: `0 0 16px ${color}`, textDecoration: strikeBanner.warded ? "line-through" : undefined }}>{strikeBanner.def.name}</div>
                <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "rgba(255,255,255,0.85)", marginTop: "4px" }}>{strikeBanner.description}</div>
              </>}
          </div>
        );
      })(), document.body)}
      <DartRecorderContext.Provider value={glog.recorder}>
      {gameMode === "X01" ? (
        <X01Scorer
          p1Name={p1Name} p2Name={p2Name}
          config={{ startingScore: 501, doubleOut: true }}
          botConfig={botConfig}
          soloMode={format === "solo"}
          onWin={handleMatchComplete} onAbandon={onAbandon}
          cardEffects={cardEffects} legs={legs}
          onLegStart={handleLegStart} onVisitStart={handleVisitStart}
          topBanner={combinedTopBanner}
          newScoringUI={newScoringUI}
          onPracticeStats={toShadow} callItRef={callItRef}
        />
      ) : (
        <CricketScorer
          p1Name={p1Name} p2Name={p2Name}
          botConfig={botConfig}
          soloMode={format === "solo"}
          onWin={handleMatchComplete} onAbandon={onAbandon}
          cardEffects={cardEffects} legs={legs}
          onLegStart={handleLegStart} onVisitStart={handleVisitStart}
          topBanner={combinedTopBanner}
          newScoringUI={newScoringUI}
          onPracticeStats={toShadow} callItRef={callItRef}
        />
      )}
      </DartRecorderContext.Provider>
    </div>
  );
}

/** The curse wheel: names flick past, slowing down, then the curse lands. */
function CurseWheel({ names, final, color, description, struck }: { names: string[]; final: string; color: string; description: string; struck: boolean }) {
  const [shown, setShown] = useState(names[0] ?? final);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    let i = 0, delay = 45, t: ReturnType<typeof setTimeout>;
    const step = () => {
      i += 1;
      if (delay > 230) { setShown(final); setLanded(true); return; }
      setShown(names[i % names.length]);
      delay *= 1.18;
      t = setTimeout(step, delay);
    };
    t = setTimeout(step, delay);
    return () => clearTimeout(t);
  }, [names, final]);
  return (
    <>
      <div style={{ margin: "6px auto 0", padding: "4px 14px", borderRadius: 9, border: `1px dashed ${color}90`, background: "rgba(0,0,0,.35)", minWidth: 200 }}>
        <div style={{ fontSize: "1.5rem", fontWeight: 900, color: landed ? "#fff" : "rgba(255,255,255,.55)", textShadow: landed ? `0 0 16px ${color}` : "none", textDecoration: landed && struck ? "line-through" : undefined, transition: "color .2s" }}>{shown}</div>
      </div>
      <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "rgba(255,255,255,0.85)", marginTop: "6px", visibility: landed ? "visible" : "hidden" }}>{description}</div>
    </>
  );
}
