// The Gauntlet: best of 3 games (301 or 501, Around the World, Cricket), one leg each, played on the real
// scorers. Rules are in lib/gauntlet.ts. Everything here is kept in snap state, so an interrupted
// match comes back on the same game (501 and Cricket also come back mid-leg, like a normal match).
import { setInGauntlet } from "@/lib/win-scene";
import { useContext, useEffect, useRef } from "react";
import { DartRecorderContext } from "@/lib/dart-recorder";
import { packThrows, type ThrownVisit } from "@/lib/dart-log";
import { ArrowRight, Crosshair, Flag, Globe2, Grid3x3, Trophy } from "lucide-react";
import { useSnapState } from "@/lib/snap-state";
import { X01Scorer, CricketScorer, SequenceScorer, type LiveScoreState } from "@/lib/scorers";
import type { X01RecoveryState, CricketRecoveryState } from "@/lib/scorer-recovery";
import type { PracticeStats } from "@/lib/stats-types";
import {
  newGauntlet, nextStep, pickGame, chooseX01, finishGame, gamesWon, gauntletDetail, gameLabel,
  GAUNTLET_LABEL, GAUNTLET_BLURB, type GauntletGame, type GauntletState, type X01Start,
} from "@/lib/gauntlet";
import "./gauntlet.css";

const ICON: Record<GauntletGame, typeof Crosshair> = { "501": Crosshair, atw: Globe2, cricket: Grid3x3 };
const ATW_CONFIG = { type: "sequential", maxNumber: 20, includeBull: true };

export function GauntletScorer({ p1Name, p2Name, starterIdx, onWin, onAbandon, onPracticeStats, onLiveState, newScoringUI, scorerThemeColor }: {
  p1Name: string; p2Name: string; starterIdx: 0 | 1;
  onWin: (winnerIdx: 0 | 1, detail: string) => void; onAbandon: () => void;
  onPracticeStats?: (s: PracticeStats) => void; onLiveState?: (s: LiveScoreState) => void;
  newScoringUI?: boolean; scorerThemeColor?: string | null;
}) {
  const names: [string, string] = [p1Name, p2Name];
  const [state, setState] = useSnapState<GauntletState>("Gauntlet.state", () => newGauntlet(starterIdx));
  // A game just ended: show the score before moving on (and before handing back the result).
  const [interlude, setInterlude] = useSnapState<boolean>("Gauntlet.interlude", false);
  const [x01Rec, setX01Rec] = useSnapState<X01RecoveryState | null>("Gauntlet.x01", null);
  const [cricketRec, setCricketRec] = useSnapState<CricketRecoveryState | null>("Gauntlet.cricket", null);
  // The 501 game's numbers (180s, checkouts, every dart): the only part of the match saved as X01 stats.
  const [x01Stats, setX01Stats] = useSnapState<PracticeStats | null>("Gauntlet.x01Stats", null);
  useEffect(() => { if (x01Stats) onPracticeStats?.(x01Stats); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // All three games' darts, one game at a time (the recorder is shared, so it is emptied after each).
  const recorder = useContext(DartRecorderContext);
  const [kept, setKept] = useSnapState<{ game: string; winner: 0 | 1; throws: ThrownVisit[]; stats?: unknown }[]>("Gauntlet.kept", []);
  const gameStats = useRef<PracticeStats | null>(null);
  useEffect(() => { setInGauntlet(true); return () => setInGauntlet(false); }, []);
  const withGames = (): PracticeStats => ({ ...(x01Stats ?? {}), sessionData: { ...(x01Stats?.sessionData ?? {}), mode: "gauntlet", games: kept } });

  const step = nextStep(state);
  const [a, b] = gamesWon(state);

  const header = (
    <div className="gx-head">
      <span className="gx-brand"><Flag size={12} /> The Gauntlet</span>
      <span className="gx-score"><b>{p1Name}</b><i>{a}–{b}</i><b>{p2Name}</b></span>
    </div>
  );

  const gameDone = (winner: 0 | 1, swapNames = false) => {
    const darts = packThrows(recorder?.current ?? [], swapNames); if (recorder) recorder.current.length = 0;
    const was = nextStep(state), game = was.kind === "play" ? gameLabel(was.game, state.x01Start) : "Game";
    // A tick later: the numbers can arrive just after the winner.
    setTimeout(() => { const gs = (gameStats.current?.sessionData as { gameStats?: unknown } | undefined)?.gameStats; gameStats.current = null; setKept(k => [...k, { game, winner, throws: darts, ...(gs ? { stats: gs } : {}) }]); }, 0);
    setState(s => finishGame(s, winner));
    setX01Rec(null); setCricketRec(null);
    setInterlude(true);
  };

  if (interlude || step.kind === "over") {
    const last = state.played[state.played.length - 1];
    const over = step.kind === "over";
    const next = over ? null : step;
    return (
      <div className="gx-screen">
        {header}
        <div className="gx-body">
          {last && <p className="gx-kicker">Game {state.played.length} · {gameLabel(last.game, last.start)}</p>}
          {last && <h1 className="gx-title">{names[last.winner]} takes it</h1>}
          <div className="gx-board">
            {state.played.map((p, i) => {
              const Icon = ICON[p.game];
              return <div key={i} className="gx-result"><Icon size={14} /><span>{gameLabel(p.game, p.start)}</span><b>{names[p.winner]}</b></div>;
            })}
          </div>
          {over ? (
            <>
              <div className="gx-champ"><Trophy size={18} /> {names[step.winner]} wins The Gauntlet {Math.max(a, b)}–{Math.min(a, b)}</div>
              <button className="gx-go" onClick={() => { onPracticeStats?.(withGames()); onWin(step.winner, gauntletDetail(state, names)); }}>
                Finish match <ArrowRight size={16} />
              </button>
            </>
          ) : next?.kind === "pick" ? (
            <button className="gx-go" onClick={() => setInterlude(false)}>{names[next.picker]} picks game {next.gameNo + 1} <ArrowRight size={16} /></button>
          ) : next?.kind === "choose" ? (
            <button className="gx-go" onClick={() => setInterlude(false)}>Game 3: {names[next.chooser]} chooses 301 or 501 <ArrowRight size={16} /></button>
          ) : next?.kind === "play" ? (
            <button className="gx-go" onClick={() => setInterlude(false)}>
              Game {next.gameNo + 1}: {gameLabel(next.game, state.x01Start)} · {names[next.thrower]} throws first <ArrowRight size={16} />
            </button>
          ) : null}
          <button className="gx-quit" onClick={onAbandon}>Abandon match</button>
        </div>
      </div>
    );
  }

  if (step.kind === "pick") {
    const first = step.gameNo === 0;
    return (
      <div className="gx-screen">
        {header}
        <div className="gx-body">
          <p className="gx-kicker">Game {step.gameNo + 1} of 3</p>
          <h1 className="gx-title">{names[step.picker]}, pick the {first ? "first" : "next"} game</h1>
          <p className="gx-sub">{first ? `${names[step.picker]} won the bull-up, so picks the first game and throws first in it.` : `The pick passes across. ${names[step.picker]} throws first in this game.`}</p>
          <div className="gx-picks">
            {step.options.map(g => {
              const Icon = ICON[g];
              if (g === "501") return (
                <div key={g} className="gx-pick gx-pick-x01">
                  <span className="gx-pick-ic"><Icon size={20} /></span>
                  <span className="gx-pick-copy"><b>301 or 501</b><small>{GAUNTLET_BLURB[g]}</small></span>
                  <span className="gx-x01-btns">{([301, 501] as X01Start[]).map(v => <button key={v} onClick={() => setState(s => pickGame(s, g, v))}>{v}</button>)}</span>
                </div>
              );
              return (
                <button key={g} className="gx-pick" onClick={() => setState(s => pickGame(s, g))}>
                  <span className="gx-pick-ic"><Icon size={20} /></span>
                  <span className="gx-pick-copy"><b>{GAUNTLET_LABEL[g]}</b><small>{GAUNTLET_BLURB[g]}</small></span>
                  <ArrowRight size={16} />
                </button>
              );
            })}
          </div>
          {step.options.length === 2 && <p className="gx-sub">The game not picked is played third if it's 1–1.</p>}
          <button className="gx-quit" onClick={onAbandon}>Abandon match</button>
        </div>
      </div>
    );
  }

  if (step.kind === "choose") {
    return (
      <div className="gx-screen">
        {header}
        <div className="gx-body">
          <p className="gx-kicker">Game 3 of 3 · decider</p>
          <h1 className="gx-title">{names[step.chooser]}, 301 or 501?</h1>
          <p className="gx-sub">It's 1–1 and the X01 game is left. {names[step.chooser]} throws first, so chooses the start.</p>
          <div className="gx-picks">
            {([301, 501] as X01Start[]).map(v => (
              <button key={v} className="gx-pick" onClick={() => setState(s => chooseX01(s, v))}>
                <span className="gx-pick-ic"><Crosshair size={20} /></span>
                <span className="gx-pick-copy"><b>{v}</b><small>One leg, double out.</small></span>
                <ArrowRight size={16} />
              </button>
            ))}
          </div>
          <button className="gx-quit" onClick={onAbandon}>Abandon match</button>
        </div>
      </div>
    );
  }

  // A game is on.
  const { game, gameNo, thrower } = step;
  const banner = <div className="gx-banner"><Flag size={11} /> The Gauntlet · Game {gameNo + 1} of 3 · {gameLabel(game, state.x01Start)} · {p1Name} {a}–{b} {p2Name}</div>;
  if (game === "501") {
    return <X01Scorer key={`g${gameNo}`} p1Name={p1Name} p2Name={p2Name} config={{ startingScore: state.x01Start ?? 501, doubleIn: false, doubleOut: true }} legs={1}
      firstThrower={thrower} onWin={w => gameDone(w)} onAbandon={onAbandon} onPracticeStats={s => setX01Stats(s)} onLiveState={onLiveState}
      newScoringUI={newScoringUI} scorerThemeColor={scorerThemeColor} initialRecovery={x01Rec ?? undefined} onRecoveryState={setX01Rec} topBanner={banner} />;
  }
  if (game === "cricket") {
    return <CricketScorer key={`g${gameNo}`} p1Name={p1Name} p2Name={p2Name} cutThroat={false} includesBull firstThrower={thrower}
      onWin={w => gameDone(w)} onAbandon={onAbandon} onPracticeStats={s => { gameStats.current = s; }} onLiveState={onLiveState} newScoringUI={newScoringUI} scorerThemeColor={scorerThemeColor}
      initialRecovery={cricketRec ?? undefined} onRecoveryState={setCricketRec} topBanner={banner} />;
  }
  // Around the World always throws its first name first, so swap the names when player 2 starts.
  const swap = thrower === 1;
  return <SequenceScorer key={`g${gameNo}`} p1Name={swap ? p2Name : p1Name} p2Name={swap ? p1Name : p2Name} config={ATW_CONFIG}
    gameKey="around_the_world" title="Around the World" rules={GAUNTLET_BLURB.atw}
    onWin={w => gameDone((swap ? (w === 0 ? 1 : 0) : w) as 0 | 1, swap)} onAbandon={onAbandon} newScoringUI={newScoringUI} topBanner={banner} />;
}
