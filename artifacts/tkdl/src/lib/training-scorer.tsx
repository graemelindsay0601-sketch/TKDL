/**
 * Scorer for the six training games (lib/training-games.ts): Two Thirds, Big Fish, Doubles Lock, Catch 40, 121
 * and Matchplay Checkouts. Solo, two players or against a bot, in the premium party scorer frame.
 * Every dart is kept in one list (who threw it and what it was), so undo is "drop the last dart" and the game
 * itself is replayed from the list each time.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dart } from "./dartboard";
import { useSnapState } from "./snap-state";
import { useSafeTimeout } from "./use-safe-timeout";
import { ModernParty } from "./modern-party";
import { type BotConfig, botX01Visit } from "./bot-engine";
import type { PracticeStats } from "./stats-types";
import { TRAINING_INFO, nextThrower, replayTraining, scoreText, shadowLog, type PlayerState, type TrainingKey } from "./training-games";

type Throw = { p: 0 | 1; d: Dart };
const MISS: Dart = { segment: 0, multiplier: 1, value: 0, label: "Miss" };
const mk = (segment: number, multiplier: 1 | 2 | 3): Dart => ({ segment, multiplier, value: segment === 25 ? (multiplier === 2 ? 50 : 25) : segment * multiplier,
  label: segment === 25 ? (multiplier === 2 ? "DB" : "Bull") : multiplier === 1 ? String(segment) : `${multiplier === 2 ? "D" : "T"}${segment}` });

/** A bot's visit for the round it's on. */
export function botTrainingVisit(key: TrainingKey, s: PlayerState, cfg: BotConfig, r = Math.random): Dart[] {
  if (s.remaining !== null) return botX01Visit(s.remaining, true, cfg);
  if (key === "two_thirds") {
    const t = s.aim[0];
    return [0, 1, 2].map(() => { const x = r(); return x < cfg.checkoutPct * 0.85 ? mk(t, 2) : x < 0.55 ? (t === 25 ? mk(25, 1) : mk(t, 1)) : MISS; });
  }
  // Big Fish: two at T20, one at the bull.
  const t20 = () => { const x = r(); return x < cfg.hitAcc * 0.4 ? mk(20, 3) : x < 0.75 ? mk(20, 1) : x < 0.88 ? mk(1, 1) : mk(5, 1); };
  const bull = () => { const x = r(); return x < cfg.hitAcc * 0.18 ? mk(25, 2) : x < cfg.hitAcc * 0.6 ? mk(25, 1) : mk(20, 1); };
  return [t20(), t20(), bull()];
}

export function TrainingScorer({ gameKey, p1Name, p2Name, soloMode, botConfig, onWin, onAbandon, onPracticeStats }: {
  gameKey: TrainingKey; p1Name: string; p2Name: string; soloMode?: boolean; botConfig?: BotConfig;
  onWin: (w: 0 | 1, detail?: string) => void; onAbandon: () => void; onPracticeStats?: (s: PracticeStats) => void;
}) {
  const info = TRAINING_INFO[gameKey];
  const safeTimeout = useSafeTimeout();
  const [throws, setThrows] = useSnapState<Throw[]>(`TrainingScorer.${gameKey}.throws`, []);
  const [seed] = useSnapState<number>(`TrainingScorer.${gameKey}.seed`, () => Math.floor(Math.random() * 2 ** 31));
  const [flash, setFlash] = useState<{ text: string; tone: "gold" | "bust" } | null>(null);
  const seats: (0 | 1)[] = soloMode ? [0] : [0, 1];
  const names = [p1Name, p2Name];

  const states = useMemo(() => seats.map(p => replayTraining(gameKey, throws.filter(t => t.p === p).map(t => t.d), seed)),
    [throws, seed, gameKey, soloMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const turn = nextThrower(states);
  const me = turn >= 0 ? states[turn] : null;
  const isBot = !!botConfig && turn === 1;

  // Game over: report each seat's numbers and the result once.
  const ended = useRef(false);
  useEffect(() => {
    if (turn >= 0 || ended.current || !throws.length) return;
    ended.current = true;
    const [a, b] = states;
    const log = (s: PlayerState) => shadowLog(gameKey, s) as PracticeStats["dartLog"];
    const stats: PracticeStats = {
      p1Darts: a.rounds.reduce((n, r) => n + r.darts.length, 0), dartLog: log(a),
      sessionData: { mode: gameKey, p1Score: a.score, ...(a.best ? { best: a.best } : {}), ...(b ? { p2Score: b.score } : {}) },
      ...(b && !botConfig ? { p2Darts: b.rounds.reduce((n, r) => n + r.darts.length, 0), p2DartLog: log(b) } : {}),
    };
    const winner: 0 | 1 = b && b.score > a.score ? 1 : 0;
    const detail = b ? `${scoreText(gameKey, a)} v ${scoreText(gameKey, b)}` : scoreText(gameKey, a);
    safeTimeout(() => { onPracticeStats?.(stats); onWin(winner, detail); }, 900);
  }, [turn, throws.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (text: string, tone: "gold" | "bust" = "gold") => { setFlash({ text, tone }); safeTimeout(() => setFlash(null), 1600); };

  const throwDart = (d: Dart) => {
    if (turn < 0) return;
    const before = states[turn];
    const next = [...throws, { p: turn as 0 | 1, d }];
    setThrows(next);
    const after = replayTraining(gameKey, next.filter(t => t.p === turn).map(t => t.d), seed);
    if (after.rounds.length > before.rounds.length) {
      const r = after.rounds[after.rounds.length - 1];
      if (r.note === "BIG_FISH") say("BIG FISH! 240");
      else if (r.note === "PASS") say(`${r.target} passed`);
      else if (r.note === "FAIL") say(after.lives ? `Missed ${r.target}: ${after.lives} ${after.lives === 1 ? "life" : "lives"} left` : `Out of lives`, "bust");
      else if (r.note === "CHECKOUT") say(gameKey === "doubles_lock" ? `${r.target} locked` : `${r.target} finished${r.points ? ` · +${r.points}` : ""}`);
      else if (r.note === "MISSED") say(gameKey === "doubles_lock" ? `${r.target} missed` : `${r.target} not finished`, "bust");
      else say(`${r.points} pts`);
    } else if (before.remaining !== null && after.remaining === before.remaining && after.visit > before.visit && d.value > 0) say("Bust", "bust");
  };

  const undo = () => setThrows(prev => {
    const out = [...prev];
    if (botConfig) while (out.length && out[out.length - 1].p === 1) out.pop();
    out.pop();
    return out;
  });

  // Bot: plan a visit when one starts, then throw it a dart at a time.
  const plan = useRef<{ key: string; darts: Dart[] } | null>(null);
  const throwRef = useRef(throwDart); throwRef.current = throwDart;
  useEffect(() => {
    if (!isBot || !me) return;
    const key = `${me.rounds.length}:${me.visit}`;
    if (!plan.current || plan.current.key !== key) plan.current = { key, darts: botTrainingVisit(gameKey, me, botConfig!) };
    const dart = plan.current.darts[me.visitDarts.length] ?? MISS;
    const t = safeTimeout(() => throwRef.current(dart), 750);
    return () => clearTimeout(t);
  }, [isBot, throws.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = me ?? states[0];
  const roundNo = Math.min(show.rounds.length + 1, show.totalRounds);
  const sub = turn < 0 ? "Game over" : gameKey === "two_thirds" ? `Round ${roundNo} · ${show.lives} ${show.lives === 1 ? "life" : "lives"}` : `Round ${roundNo} of ${show.totalRounds}`;
  const card = (s: PlayerState) => ({
    score: s.score.toLocaleString("en-GB"), unit: gameKey === "doubles_lock" ? "/21" : undefined, out: s.done,
    line: s.done ? "Finished" : { label: s.remaining !== null ? "Left" : "Aim", value: s.remaining !== null ? s.remaining : s.target },
    stats: [
      { label: gameKey === "two_thirds" ? "Lives" : "Round", value: gameKey === "two_thirds" ? "♥".repeat(s.lives ?? 0) || "–" : `${Math.min(s.rounds.length + 1, s.totalRounds)}/${s.totalRounds}` },
      ...(s.remaining !== null && s.visits > 1 ? [{ label: "Visit", value: `${s.visit}/${s.visits}` }] : []),
      ...(gameKey === "nine_dart_121" && s.best ? [{ label: "Best", value: s.best }] : []),
    ],
  });

  const recent = show.rounds.slice(-8);
  const panel = (
    <div className="tg-panel">
      <div className="tg-target"><small>{show.remaining !== null ? (show.visits > 1 ? `${show.target} · visit ${show.visit} of ${show.visits}` : `${show.target} · left`) : gameKey === "big_fish" ? (show.visitDarts.length < 2 ? "Score" : "Now the bull") : "Target"}</small>
        <b>{turn < 0 ? "Done" : show.remaining !== null ? show.remaining : show.target}</b></div>
      <div className="tg-trail" aria-label="Recent rounds">
        {recent.map((r, k) => <span key={k} className={r.points > 0 ? "ok" : "no"} title={`${r.target}: ${r.points}`}>{gameKey === "big_fish" ? r.points : r.target}</span>)}
      </div>
    </div>
  );

  return (
    <ModernParty
      heading={info.name} sub={sub} rules={info.rules}
      names={seats.map(p => names[p])} turn={Math.max(0, turn)} solo={soloMode}
      cards={states.map(card)}
      panel={panel}
      note={flash?.text ?? (me ? (me.remaining !== null ? `${names[turn]}: ${me.remaining} left` : gameKey === "big_fish" ? (me.visitDarts.length < 2 ? `${names[turn]}: score with darts ${me.visitDarts.length + 1}${me.visitDarts.length ? "" : " and 2"}` : `${names[turn]}: bull for the multiplier`) : `${names[turn]}: hit ${me.target} twice`) : "Game over")}
      noteTone={flash?.tone === "bust" ? "bust" : "gold"}
      visitDarts={me?.visitDarts ?? []}
      visitValue={gameKey === "two_thirds" && me ? `${me.visitDarts.filter(d => d.multiplier === 2 && d.segment === me.aim[0]).length}/2` : undefined}
      visitLabel={gameKey === "two_thirds" ? "Hits" : undefined}
      disabled={isBot || turn < 0}
      waitingMsg={isBot ? `${p2Name} throwing` : undefined}
      onDart={throwDart} onMiss={() => throwDart(MISS)} onUndo={undo}
      highlight={me?.aim ?? []}
      onAbandon={onAbandon}
    />
  );
}
