/**
 * CardClashMatchScorer - Simple wrapper
 * Enables Card Clash mode in existing X01Scorer/CricketScorer
 * Card effects and UI already built into those scorers
 */

import React, { useEffect, useMemo, useRef } from "react";
import { X01Scorer, CricketScorer } from "@/lib/scorers";
import { ccActivateCard } from "@/lib/card-effect-engine";
import type { GameResult } from "./game-scorer";
import type { CardData } from "@/lib/cards-data";
import type { BotConfig } from "@/lib/bot-engine";
import { useNewScoringUI } from "@/lib/useNewScoringUI";
import { DartRecorderContext } from "@/lib/dart-recorder";
import { useGameLog } from "@/lib/game-log";

interface EquippedCard extends CardData {
  used?: boolean;
}

interface CardClashMatchScorerProps {
  player1Id: number;
  player1Name: string;
  player2Id: number;
  player2Name: string;
  gameMode: "X01" | "CRICKET";
  player1EquippedCards: EquippedCard[];
  player2EquippedCards: EquippedCard[];
  onMatchComplete: (result: GameResult, cardsUsed: { cardId: string; usedBy: 0 | 1 }[]) => void;
  onAbandon?: () => void;
  isBot: boolean;
  /** The chosen bot's actual stats (Level Bot / Play a Pro / Player Clone).
   *  Falls back to a fixed mid-tier bot if isBot is true but this isn't set. */
  botConfig?: BotConfig;
  legs?: number;
  setsToWin?: number;
  legsToWinSet?: number;
  /** Chaos Mode: no pre-match equipping — 3 face-down mystery cards are
   *  dealt every visit instead. When true, equipped cards are ignored. */
  chaosMode?: boolean;
  /** Chaos Lab (Board Marks v1): a separate mode from Chaos Mode — mystery
   *  cards mix in Board Mark cards (Hot/Cold/Trap/Shield) alongside the
   *  normal chaos pool. Also skips pre-match equipping. */
  chaosLabMode?: boolean;
}

export function CardClashMatchScorer({
  player1Id,
  player1Name,
  player2Id,
  player2Name,
  gameMode,
  player1EquippedCards,
  player2EquippedCards,
  onMatchComplete,
  onAbandon,
  isBot,
  botConfig,
  legs,
  setsToWin = 0,
  legsToWinSet = 3,
  chaosMode = false,
  chaosLabMode = false,
}: CardClashMatchScorerProps) {
  const newScoringUI = useNewScoringUI();

  const cc = chaosLabMode ? "Chaos Lab " : chaosMode ? "Chaos " : "";
  const glog = useGameLog({ source: "card_clash", key: gameMode === "X01" ? "501" : "cricket", name: `Card Clash ${cc}${gameMode === "X01" ? "501" : "Cricket"}`,
    seats: [{ id: player1Id, name: player1Name }, { id: isBot ? null : player2Id, name: player2Name }], length: { legs, setsToWin, legsToWinSet } });

  // Set sessionStorage BEFORE rendering scorers (not in useEffect)
  // This ensures scorers see the flag when they mount
  if (typeof window !== "undefined") {
    sessionStorage.setItem("card_clash_mode", "true");
    if (chaosMode || chaosLabMode) {
      sessionStorage.setItem("card_clash_chaos_mode", chaosMode ? "true" : "false");
      sessionStorage.setItem("card_clash_chaos_lab_mode", chaosLabMode ? "true" : "false");
      sessionStorage.setItem("card_clash_p1_cards", "[]");
      sessionStorage.setItem("card_clash_p2_cards", "[]");
    } else {
      sessionStorage.removeItem("card_clash_chaos_mode");
      sessionStorage.removeItem("card_clash_chaos_lab_mode");
      sessionStorage.setItem("card_clash_p1_cards", JSON.stringify(player1EquippedCards));
      sessionStorage.setItem("card_clash_p2_cards", JSON.stringify(player2EquippedCards));
    }
  }

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      sessionStorage.removeItem("card_clash_mode");
      sessionStorage.removeItem("card_clash_chaos_mode");
      sessionStorage.removeItem("card_clash_chaos_lab_mode");
      sessionStorage.removeItem("card_clash_p1_cards");
      sessionStorage.removeItem("card_clash_p2_cards");
    };
  }, []);

  // Don't pre-activate cards - wait for player to confirm activation in CardActivationOverlay
  // Cards should only activate when player clicks "Confirm"
  const cardEffects: any[] = [];

  // Tracks every card activation (equip mode AND chaos mode, both players) so the
  // real list can be reported on match completion instead of a hardcoded [].
  const cardsUsedRef = useRef<{ cardId: string; usedBy: 0 | 1 }[]>([]);
  const handleCardsUsedChange = (log: { cardId: string; usedBy: 0 | 1 }[]) => {
    cardsUsedRef.current = log;
  };

  // IMPORTANT: X01Scorer/CricketScorer call onWin as onWin(winnerIdx, detail) —
  // two separate positional args, NOT a single GameResult object. This was
  // previously bound directly as onWin={handleMatchComplete} with a
  // (result: GameResult) signature, which meant `result` was actually just
  // the raw winnerIdx number at runtime. Downstream code reading
  // `result.winnerIdx` on that number always got `undefined`, so the winner
  // was silently always resolved to "the opponent" regardless of who
  // actually won — every 2-player Card Clash match recorded the wrong
  // winner. Fixed by matching the real (w: 0|1, detail?) signature here and
  // constructing the GameResult object ourselves.
  const handleMatchComplete = (winnerIdx: 0 | 1, detail?: string) => {
    glog.done(winnerIdx, detail, { cardsUsed: cardsUsedRef.current });
    onMatchComplete({ winnerIdx, detail }, cardsUsedRef.current);
  };

  const handleAbandon = () => {
    onAbandon?.();
  };

  const resolvedBotConfig = isBot ? (botConfig ?? { avg: 62, sd: 12, checkoutPct: 0.34, hitAcc: 0.45 }) : undefined;

  // Render scorer directly - no wrapper, just like GameScorer/Practice mode
  if (gameMode === "X01") {
    return (
      <DartRecorderContext.Provider value={glog.recorder}>
      <X01Scorer
        onPracticeStats={glog.stats}
        p1Name={player1Name}
        p2Name={player2Name}
        config={{ startingScore: 501, doubleOut: true }}
        botConfig={resolvedBotConfig}
        onWin={handleMatchComplete}
        onAbandon={handleAbandon}
        cardEffects={cardEffects}
        legs={legs}
        setsToWin={setsToWin}
        legsToWinSet={legsToWinSet}
        onCardsUsedChange={handleCardsUsedChange}
        newScoringUI={newScoringUI}
      />
      </DartRecorderContext.Provider>
    );
  } else {
    return (
      <DartRecorderContext.Provider value={glog.recorder}>
      <CricketScorer
        onPracticeStats={glog.stats}
        p1Name={player1Name}
        p2Name={player2Name}
        botConfig={resolvedBotConfig}
        onWin={handleMatchComplete}
        onAbandon={handleAbandon}
        cardEffects={cardEffects}
        legs={legs}
        setsToWin={setsToWin}
        legsToWinSet={legsToWinSet}
        onCardsUsedChange={handleCardsUsedChange}
        newScoringUI={newScoringUI}
      />
      </DartRecorderContext.Provider>
    );
  }
}
