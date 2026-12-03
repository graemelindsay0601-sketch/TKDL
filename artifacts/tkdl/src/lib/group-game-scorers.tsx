// Group games in Practice: 3–8 players taking turns on one device, drawn with the same premium
// ModernParty shell as every other party scorer. Rules live in group-game-rules.ts. State goes
// through useSnapState, so a group game resumes after a reload like any other practice match.
import { useState } from "react";
import { ModernParty, TargetChips } from "@/lib/modern-party";
import { useSnapState } from "@/lib/snap-state";
import { CHECKOUTS, type Dart } from "@/lib/dartboard";
import {
  x01Dart, cricketDart, cricketWinner, newCricket, sequenceDart, sequenceFor, roundWinner,
  type X01Rules, type CricketRules, type CricketState, type RoundGame, type RoundPlayer,
} from "@/lib/group-game-rules";
import "./group-game.css";

type Common = { names: string[]; onWin: (winnerIdx: number, detail?: string) => void; onAbandon: () => void; heading: string; rules?: string };
const nextOf = (t: number, n: number) => (t + 1) % n;

/** Undo for a whole-state scorer: every dart pushes the state before it. */
function useUndo<T>(state: T, set: (s: T) => void) {
  const [stack, setStack] = useState<T[]>([]);
  return {
    push: () => setStack(s => [...s.slice(-60), state]),
    undo: () => setStack(s => { if (!s.length) return s; set(s[s.length - 1]); return s.slice(0, -1); }),
  };
}

// ── X01 ──────────────────────────────────────────────────────────────────────

type X01S = { left: number[]; started: boolean[]; legs: number[]; turn: number; starter: number; visit: Dart[]; visitStart: number; startedAtVisit: boolean;
  darts: number[]; scored: number[]; last: (number | null)[]; leg: number; msg: string | null };

export function GroupX01Scorer({ names, rules, cfg, legsToWin, onWin, onAbandon, heading }: Common & { cfg: X01Rules; legsToWin: number }) {
  const n = names.length;
  const fresh = (legs: number[], starter: number, leg: number, keep?: X01S): X01S => ({
    left: Array(n).fill(cfg.start), started: Array(n).fill(!cfg.doubleIn), legs, turn: starter, starter, visit: [], visitStart: cfg.start, startedAtVisit: !cfg.doubleIn,
    darts: keep?.darts ?? Array(n).fill(0), scored: keep?.scored ?? Array(n).fill(0), last: Array(n).fill(null), leg, msg: null,
  });
  const [s, setS] = useSnapState<X01S>("GroupX01.state", () => fresh(Array(n).fill(0), 0, 1));
  const { push, undo } = useUndo(s, setS);

  const endVisit = (st: X01S, scoredThisVisit: number | null): X01S => {
    const t = nextOf(st.turn, n);
    const last = [...st.last]; last[st.turn] = scoredThisVisit;
    return { ...st, last, turn: t, visit: [], visitStart: st.left[t], startedAtVisit: st.started[t] };
  };

  const onDart = (d: Dart) => {
    if (s.visit.length >= 3) return;
    push();
    const p = s.turn;
    const r = x01Dart(cfg, s.left[p], s.started[p], s.visitStart, s.startedAtVisit, d);
    const darts = [...s.darts]; darts[p]++;
    const visit = [...s.visit, d];
    if (r.kind === "win") {
      const legs = [...s.legs]; legs[p]++;
      const scored = [...s.scored]; scored[p] += s.left[p];
      if (legs[p] >= legsToWin) {
        setS({ ...s, legs, darts, scored, visit, left: s.left.map((x, i) => (i === p ? 0 : x)), msg: `${names[p]} wins!` });
        const avg = (scored[p] / Math.max(1, darts[p])) * 3;
        onWin(p, `${names[p]} won${legsToWin > 1 ? ` ${legs[p]} legs` : ""} · ${avg.toFixed(1)} average`);
        return;
      }
      const next = fresh(legs, nextOf(s.starter, n), s.leg + 1, { ...s, darts, scored });
      setS({ ...next, msg: `${names[p]} takes leg ${s.leg}` });
      return;
    }
    if (r.kind === "bust") {
      const left = [...s.left]; left[p] = r.left;
      const started = [...s.started]; started[p] = r.started;
      const scored = [...s.scored]; scored[p] -= s.visitStart - s.left[p]; // a bust scores nothing
      setS({ ...endVisit({ ...s, left, started, darts, scored }, 0), msg: `Bust! ${names[p]} scores nothing` });
      return;
    }
    const left = [...s.left]; left[p] = r.left;
    const started = [...s.started]; started[p] = r.started;
    const scored = [...s.scored]; scored[p] += s.left[p] - r.left;
    const st = { ...s, left, started, darts, scored, visit, msg: null };
    setS(visit.length === 3 ? endVisit(st, s.visitStart - r.left) : st);
  };
  const onMiss = () => onDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });

  const p = s.turn;
  const checkout = !cfg.doubleOut || cfg.doubleIn && !s.started[p] ? undefined : CHECKOUTS[s.left[p]];
  const legDots = (i: number) => legsToWin > 1 ? "●".repeat(s.legs[i]) + "○".repeat(Math.max(0, legsToWin - s.legs[i])) : undefined;
  return (
    <ModernParty
      heading={heading} sub={`${n} players · ${legsToWin > 1 ? `first to ${legsToWin} legs · leg ${s.leg}` : "one leg"}`} rules={rules}
      names={names} turn={p}
      cards={names.map((_, i) => ({
        score: s.left[i], badge: legDots(i),
        line: { label: "Avg", value: s.darts[i] ? ((s.scored[i] / s.darts[i]) * 3).toFixed(1) : "–" },
        stats: [{ label: "Last", value: s.last[i] ?? "–" }],
      }))}
      note={s.msg ?? (cfg.doubleIn && !s.started[p] ? `${names[p]}: hit a double to start` : checkout ? `${names[p]} needs ${s.left[p]}: ${checkout}` : undefined)}
      noteTone={s.msg?.startsWith("Bust") ? "bust" : "gold"}
      visitDarts={s.visit} visitValue={s.visit.reduce((a, d) => a + d.value, 0)}
      onDart={onDart} onMiss={onMiss} onUndo={undo} onAbandon={onAbandon}
    />
  );
}

// ── Cricket ──────────────────────────────────────────────────────────────────

type CricketS = CricketState & { turn: number; visit: Dart[]; msg: string | null };
const MARK = ["", "/", "X", "Ⓧ"];

export function GroupCricketScorer({ names, rules, cfg, onWin, onAbandon, heading }: Common & { cfg: CricketRules }) {
  const n = names.length;
  const [s, setS] = useSnapState<CricketS>("GroupCricket.state", () => ({ ...newCricket(n, cfg), turn: 0, visit: [], msg: null }));
  const { push, undo } = useUndo(s, setS);
  const onDart = (d: Dart) => {
    if (s.visit.length >= 3) return;
    push();
    const next = cricketDart(cfg, s, s.turn, d);
    const visit = [...s.visit, d];
    if (cricketWinner(cfg, next, s.turn)) {
      setS({ ...s, ...next, visit, msg: `${names[s.turn]} wins!` });
      onWin(s.turn, `${names[s.turn]} closed the board on ${next.points[s.turn]} points`);
      return;
    }
    setS(visit.length === 3 ? { ...s, ...next, turn: nextOf(s.turn, n), visit: [], msg: null } : { ...s, ...next, visit, msg: null });
  };
  const onMiss = () => onDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const closedBy = (i: number) => cfg.nums.filter((_, k) => s.marks[i][k] >= 3).length;
  const label = (x: number) => (x === 25 ? "B" : String(x));
  return (
    <ModernParty
      heading={heading} sub={`${n} players${cfg.cutThroat ? " · cut-throat: lowest wins" : ""}`} rules={rules} dense
      names={names} turn={s.turn}
      cards={names.map((_, i) => ({ score: s.points[i], unit: "pts", line: { label: "Closed", value: `${closedBy(i)}/${cfg.nums.length}` } }))}
      panel={
        <div className="gg-marks" style={{ gridTemplateColumns: `minmax(64px,1.4fr) repeat(${cfg.nums.length}, 1fr)` }}>
          <span />{cfg.nums.map(x => <b key={x}>{label(x)}</b>)}
          {names.map((nm, i) => (
            <div key={i} className={`gg-mrow${i === s.turn ? " on" : ""}`} style={{ display: "contents" }}>
              <i>{nm}</i>
              {cfg.nums.map((x, k) => <span key={x} className={s.marks[i][k] >= 3 ? "closed" : ""}>{MARK[s.marks[i][k]]}</span>)}
            </div>
          ))}
        </div>
      }
      note={s.msg ?? undefined}
      visitDarts={s.visit}
      targets={cfg.nums}
      highlight={cfg.nums.filter((_, k) => s.marks[s.turn][k] < 3)}
      onDart={onDart} onMiss={onMiss} onUndo={undo} onAbandon={onAbandon}
    />
  );
}

// ── Around the World family ──────────────────────────────────────────────────

type SeqS = { pos: number[]; turn: number; visit: Dart[]; darts: number[]; vstart: number };

export function GroupSequenceScorer({ names, rules, gameKey, onWin, onAbandon, heading }: Common & { gameKey: string }) {
  const n = names.length;
  const seq = sequenceFor(gameKey);
  const [s, setS] = useSnapState<SeqS>("GroupSequence.state", () => ({ pos: Array(n).fill(0), turn: 0, visit: [], darts: Array(n).fill(0), vstart: 0 }));
  const { push, undo } = useUndo(s, setS);
  const onDart = (d: Dart) => {
    if (s.visit.length >= 3) return;
    push();
    const p = s.turn;
    const pos = [...s.pos]; pos[p] = sequenceDart(gameKey, seq, s.pos[p], d);
    const darts = [...s.darts]; darts[p]++;
    const visit = [...s.visit, d];
    if (pos[p] >= seq.length) {
      setS({ ...s, pos, darts, visit });
      onWin(p, `${names[p]} finished first in ${darts[p]} darts`);
      return;
    }
    setS(visit.length === 3 ? { pos, darts, turn: nextOf(p, n), visit: [], vstart: pos[nextOf(p, n)] } : { ...s, pos, darts, visit, vstart: s.visit.length ? s.vstart : s.pos[p] });
  };
  const onMiss = () => onDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });
  const target = seq[s.pos[s.turn]];
  return (
    <ModernParty
      heading={heading} sub={`${n} players · first to finish wins`} rules={rules}
      names={names} turn={s.turn}
      cards={names.map((_, i) => ({ score: s.pos[i], unit: `/${seq.length}`, line: { label: "Next", value: seq[s.pos[i]]?.label ?? "Done" } }))}
      panel={<TargetChips items={seq.map(t => t.label)} current={s.pos[s.turn]} />}
      note={target ? `${names[s.turn]} needs ${target.label}` : undefined}
      visitDarts={s.visit} visitLabel="Moved" visitValue={`+${s.visit.length ? s.pos[s.turn] - s.vstart : 0}`}
      highlight={target ? [target.seg] : []}
      onDart={onDart} onMiss={onMiss} onUndo={undo} onAbandon={onAbandon}
    />
  );
}

// ── Round games (Halve-It, Bob's 27, Shanghai, Count-Up, Golf, Baseball) ────

type RoundS = { players: RoundPlayer[]; round: number; turn: number; visit: Dart[]; msg: string | null; done: boolean };

export function GroupRoundsScorer({ names, rules, game, onWin, onAbandon, heading }: Common & { game: RoundGame }) {
  const n = names.length;
  const race = game.rounds === 0;
  const [s, setS] = useSnapState<RoundS>(`GroupRounds.${game.key}`, () => ({
    players: names.map(() => ({ score: game.start, last: 0 })), round: 0, turn: 0, visit: [], msg: null, done: false,
  }));
  const { push, undo } = useUndo(s, setS);

  const onDart = (d: Dart) => {
    if (s.done || s.visit.length >= 3) return;
    push();
    const visit = [...s.visit, d];
    if (visit.length < 3 && !game.endsVisit?.(d, s.round)) { setS({ ...s, visit, msg: null }); return; }
    const p = s.turn;
    const r = game.visit(s.players[p], visit, s.round);
    const players = s.players.map((x, i) => (i === p ? r.player : x));
    if (r.instantWin) {
      setS({ ...s, players, visit, msg: r.instantWin, done: true });
      onWin(p, `${names[p]} — ${r.instantWin}`);
      return;
    }
    if (race && game.target !== undefined && r.player.score >= game.target) {
      setS({ ...s, players, visit, msg: `${names[p]} reaches ${game.target}!`, done: true });
      onWin(p, `${names[p]} reached ${game.target} first`);
      return;
    }
    const last = p === n - 1;
    if (last && !race && s.round + 1 >= game.rounds) {
      const scores = players.map(x => x.score);
      const w = roundWinner(scores, game.lowWins);
      const tied = scores.filter(x => x === scores[w]).length > 1;
      setS({ ...s, players, visit, msg: `${names[w]} wins!`, done: true });
      onWin(w, `${names[w]} won with ${scores[w]} ${game.unit}${tied ? " (tie goes to the earlier thrower)" : ""}`);
      return;
    }
    setS({ players, round: last ? s.round + 1 : s.round, turn: nextOf(p, n), visit: [], msg: r.flash ? `${names[p]}: ${r.flash}` : null, done: false });
  };
  const onMiss = () => onDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" });

  const order = s.players.map((x, i) => ({ i, v: x.score })).sort((a, b) => (game.lowWins ? a.v - b.v : b.v - a.v));
  const place = (i: number) => order.findIndex(o => o.i === i) + 1;
  const pad = game.pad?.(s.round);
  const visitValue = s.visit.reduce((t, d) => t + game.dartValue(d, s.round), 0);
  const sub = race ? `${n} players · first to ${game.target} ${game.unit}` : `Round ${s.round + 1} of ${game.rounds} · ${game.labels[s.round] ?? ""}`;
  return (
    <ModernParty
      heading={heading} sub={sub} rules={rules}
      names={names} turn={s.turn}
      cards={names.map((_, i) => ({
        score: s.players[i].score, unit: game.unit,
        line: { label: race ? "To go" : "Place", value: race ? Math.max(0, (game.target ?? 0) - s.players[i].score) : `#${place(i)}` },
        stats: [{ label: "Last", value: s.players[i].last }],
      }))}
      panel={race ? undefined : <TargetChips items={game.chips ?? game.labels} current={s.round} />}
      note={s.msg ?? game.note(s.round, s.players[s.turn])}
      visitDarts={s.visit} visitLabel={game.key === "golf_darts" || game.key === "golf_darts_18" ? "Darts" : "Visit"}
      visitValue={game.lowWins ? s.visit.length : visitValue}
      targets={pad?.targets} targetLabels={pad?.labels} targetMults={pad?.mults} hiTargets={pad?.hi}
      highlight={game.aim(s.round)}
      onDart={onDart} onMiss={onMiss} onUndo={undo} onAbandon={onAbandon}
    />
  );
}
