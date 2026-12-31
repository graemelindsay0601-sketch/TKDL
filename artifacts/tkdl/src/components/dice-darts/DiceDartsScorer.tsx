/**
 * The Dice Darts scorer: roll the real dice, tap the side, throw. The rules are all in lib/dice-darts.ts; this draws
 * them. Undo and resume come from the shared game state (useSnapState), and every dart is kept for each player.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, MoreHorizontal } from "lucide-react";
import type { Dart } from "@/lib/dartboard";
import type { PracticeStats } from "@/lib/stats-types";
import { useSnapState } from "@/lib/snap-state";
import { useRecordedInput } from "@/lib/dart-recorder";
import {
  average, DAILY_FROM, blocked, brief, canRepick, carryOn, cleanOptions, colourName, coloursOf, counts, DICE, dartName, dartsFor, diceNow, heldByOthers, legChoices, newMatch, pickDice, play, record, repick, rollAgain, rollFor, rollIsLong, rollReady, route, setRoll, side, sidesOf,
  throwDart, type Colour, type D, type DiceOptions, type DieKey, type Match, type Side,
} from "@/lib/dice-darts";
import { botDart, type BotSkill } from "@/lib/dice-bot";
import { rollSound, setSound, soundOn, wakeSound } from "@/lib/dice-sound";
import * as Caller from "@/lib/caller-pack";
import { useFeature } from "@/lib/useFeature";
import { isLite } from "@/lib/motion-mode";
import { DieFace } from "./DieFace";
import { DiceStage } from "./DiceStage";
import { DIE_INFO, InfoButton } from "./DiceInfo";
import { LegScene, RollScene, scenesOn, setScenes } from "./Cutscene";
import "@/lib/scorer-styles.css";
import "./dice-darts.css";

const LASTS = { visit: "this visit", leg: "the whole leg", set: "the whole set", match: "the whole match" } as const;
const toD = (d: { segment: number; multiplier: number }): D => ({ segment: d.segment, multiplier: d.segment ? d.multiplier : 1 });
/** Runs a number to its new value instead of jumping there. */
function useCount(to: number): number {
  const [n, setN] = useState(to), at = useRef(to);
  useEffect(() => {
    const from = at.current; at.current = to;
    if (from === to) return;
    if (isLite()) { setN(to); return; }
    const t0 = performance.now(); let id = 0;
    const step = (now: number) => { const t = Math.min(1, (now - t0) / 420); setN(Math.round(from + (to - from) * (1 - (1 - t) ** 3))); if (t < 1) id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(id); setN(to); };
  }, [to]);
  return n;
}
const Count = ({ n }: { n: number }) => <>{useCount(n)}</>;
/** The dice a visit is being played with, which lights the whole screen. */
const lit = (sides: Side[]) => { const d = [...new Set(sides.map(k => side(k).die))]; return d.length > 1 ? "mix" : d[0] ?? "normal"; };
const why = { left_out: "Left out of this match. Roll again.", never_finishes: "This one could never finish the leg. Roll again.", taken: "Someone already has this. Roll again." } as const;

export function DiceDartsScorer({ names, config, starter = 0, bot, openRules, onWin, onAbandon, onPracticeStats }: {
  names: string[]; config: unknown; starter?: number; /** The second player is the bot. */ bot?: BotSkill & { level?: number }; openRules?: () => void;
  onWin: (winnerIdx: number, detail?: string) => void; onAbandon: () => void; onPracticeStats?: (s: PracticeStats) => void;
}) {
  const o = useMemo(() => cleanOptions(config), [config]);
  const [m, setM] = useSnapState<Match>("DiceDarts.match", () => newMatch(o, names.length, starter));
  const [menu, setMenu] = useState(false);
  // Only ever on screen, never part of the saved game: a reload or an undo goes straight to the darts.
  const [scene, setScene] = useState<"roll" | "leg" | null>(null), [scenes, setOn] = useState(scenesOn);
  // Skipped the cutscene? Then the caller says the roll now, not over the first dart.
  const waiting = useRef<{ t: number; keys: (string | null)[] }[]>([]);
  const endScene = () => { setScene(null); for (const w of waiting.current.splice(0)) { clearTimeout(w.t); Caller.call(w.keys); } };
  const [sound, setSoundOn] = useState(soundOn), callerHere = useFeature("caller_voice"), [calls, setCalls] = useState(Caller.isCallerOn);
  const BOT = bot ? 1 : -1, botUp = m.turn === BOT && m.phase !== "splash" && m.phase !== "done";

  // What the caller says, and the dice landing: worked out from what changed, so an undo says nothing.
  const heard = useRef(m);
  useEffect(() => () => { waiting.current.forEach(w => clearTimeout(w.t)); }, []);
  useEffect(() => { if (callerHere && calls) { Caller.warmUp(names); if (!m.rolls.length && !m.seats.some(s => s.darts)) Caller.call(["game_on"]); } }, [callerHere, calls]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const was = heard.current; heard.current = m;
    if (was === m) return;
    const say = (keys: (string | null)[], after = 0) => { 
      if (!callerHere || !calls) return;
      if (!after) { Caller.call(keys); return; }
      const w = { keys, t: window.setTimeout(() => { waiting.current = waiting.current.filter(x => x !== w); Caller.call(keys); }, after * 1000) }; waiting.current.push(w);
    };
    if (m.rolls.length === was.rolls.length + 1) {
      const [who, roll] = m.rolls[m.rolls.length - 1], shown = scenes || o.virtual || who === BOT, thrown = o.virtual || who === BOT, land = isLite() || !shown ? 0 : thrown ? 2.05 : 1.05;
      rollSound(land, roll.length); say([names.length > 1 ? Caller.nameClip(names[who]) : null, ...roll.map(k => `dice_${k}`)], land + .1);
    }
    if (was.phase === "pick" && m.phase !== "pick" && m.legWith && m.legWith !== "normal") say([`dice_${m.legWith}`], .3);
    const p = was.turn, a = was.seats[p], b = m.seats[p];
    if (was.phase === "throw" && m.phase !== "done" && b && b.darts > a.darts) {
      if (m.splash?.kind === "leg") say([m.splash.set ? "game_shot_set" : "game_shot_leg"]);
      else {
        const got = b.busts > a.busts ? 0 : b.scored - a.scored; say([got > 180 ? "dice_what_a_visit" : `score_${got}`]);
        if (names.length > 1 && m.turn !== BOT) { const need = Caller.requireKeys(names[m.turn], m.seats[m.turn].left); if (need.length) say(need); }
      }
    }
  }, [m]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = (x: Match) => {
    // Here, because the scorer is gone the moment the match is won.
    if (callerHere && calls) Caller.call([o.daily ? (x.seats[0].scored - m.seats[0].scored > 180 ? "dice_what_a_visit" : `score_${x.seats[0].scored - m.seats[0].scored}`) : "game_shot_match"]);
    const w = x.winner!, by = o.sets > 0 ? "sets" as const : "legs" as const, tally = x.seats.map(s => s[by]), most = Math.max(...tally.filter((_, i) => i !== w));
    if (o.daily) { onPracticeStats?.({ sessionData: { mode: "dice_darts", dice: record(o, x) } } as PracticeStats); onWin(0, `Scored ${x.seats[0].scored} in the daily challenge`); return; }
    onPracticeStats?.({ sessionData: { mode: "dice_darts", dice: record(o, x, bot ? { seat: BOT, level: bot.level ?? 0 } : undefined) } } as PracticeStats);
    const how = o.colours ? `${names[w]} won ${o.colours} on every colour` : tally[w] > 1 ? `${names[w]} won ${tally[w]}–${most} ${by}` : `${names[w]} won`;
    onWin(w, `${how} · ${average(x.seats[w]).toFixed(1)} average`);
  };
  const dart = (d: D) => { const x = play(o, m, d); setM(x); if (x.phase === "done") finish(x); };
  const rec = useRecordedInput(m.turn, m.darts.length, { onDart: d => dart(toD(d)), onMiss: () => dart({ segment: 0, multiplier: 1 }), onUndo: () => {} }, 8);
  const throwIt = (d: Dart) => {
    // A placed dart that isn't allowed to win was never thrown: say so, and don't write it down.
    if (m.visit && throwDart(m.roll, m.visit, toD(d), o.placeWins).kind === "refused") { setM(play(o, m, toD(d))); return; }
    rec.onDart(d);
  };

  // "Next player": the rest of the visit goes in as misses, one at a time.
  const [misses, setMisses] = useState(0);
  const missRef = useRef(rec.onMiss); missRef.current = rec.onMiss;
  useEffect(() => { setMisses(0); }, [m.turn, m.phase]);
  useEffect(() => { if (misses > 0) { setMisses(n => n - 1); missRef.current(); } }, [misses]);

  // The bot: picks, rolls and throws at a pace you can follow. Undo goes back past its darts to your own last one.
  const [back, setBack] = useState(0);
  const undo = () => { rec.onUndo(); if (bot) setBack(14); };
  const dartRef = useRef(throwIt); dartRef.current = throwIt;
  useEffect(() => {
    if (!bot || !back) return;
    if (m.turn !== BOT || m.phase === "splash") { setBack(0); return; }
    rec.onUndo(); setBack(back - 1);
  }, [back, m]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!bot || !botUp || back || scene || menu) return;
    const t = setTimeout(() => {
      if (m.phase === "pick") { const can = legChoices(o, m); setM(pickDice(o, m, can[Math.floor(Math.random() * can.length)])); if (scenes) setScene("leg"); }
      else if (m.phase === "roll") { const dice = diceNow(o, m); setM(setRoll(o, m, rollFor(o, m, o.use === "choose" ? [dice[Math.floor(Math.random() * dice.length)]] : dice))); setScene("roll"); }
      else { const d = botDart(o, m, bot); dartRef.current({ segment: d.segment, multiplier: d.multiplier as 1 | 2 | 3, value: d.segment * d.multiplier, label: dartName(d) }); }
    }, m.phase === "throw" ? (m.darts.length ? 750 : 950) : 1100);
    return () => clearTimeout(t);
  }, [m, scene, back, menu]); // eslint-disable-line react-hooks/exhaustive-deps

  const where = o.daily ? `Daily challenge, roll ${Math.min(o.daily.rolls.length, m.rolls.length + (m.phase === "roll" ? 1 : 0))} of ${o.daily.rolls.length}` : o.colours ? `Leg ${m.leg}, first to ${o.colours} on every colour` : [o.sets ? `Set ${m.set}, leg ${m.legInSet}` : o.legs > 1 ? `Leg ${m.leg}` : `${o.start}`, o.sets ? `first to ${o.sets} ${o.sets === 1 ? "set" : "sets"} of ${o.legs}` : o.legs > 1 ? `first to ${o.legs}` : null].filter(Boolean).join(", ");
  const bustBy = m.note === "bust" ? (m.turn + names.length - 1) % names.length : null;
  const common = { o, m, names, onUndo: undo };
  const Roll = o.virtual ? VirtualRoll : RollScreen;
  return (
    <div className={`mx-root dd-root lit-${m.phase === "throw" ? lit(m.roll) : m.phase === "splash" ? (m.splash?.kind === "counter" ? "noob" : m.splash?.colour ?? "mix") : m.phase === "roll" && diceNow(o, m).length === 1 ? diceNow(o, m)[0] : "mix"}`} role="application" aria-label="Dice Darts scorer">
      <div className="mx-col">
        <header className="mx-head">
          <button className="mx-icon" aria-label="Match menu" aria-expanded={menu} onClick={() => setMenu(x => !x)}><MoreHorizontal size={20} /></button>
          <div className="mx-title"><span>Dice Darts</span><small>{where}</small></div>
          <div className="mx-head-spacer" />
        </header>
        {menu && <div className="mx-menu" role="menu">
          {openRules && <button role="menuitem" onClick={() => { setMenu(false); openRules(); }}>How to play</button>}
          <button role="menuitem" onClick={() => { setSound(!sound); setSoundOn(!sound); if (!sound) { wakeSound(); rollSound(.9, 1); } setMenu(false); }}>{sound ? "Turn dice sounds off" : "Turn dice sounds on"}</button>
          {callerHere && <button role="menuitem" onClick={() => { Caller.setCallerOn(!calls); setCalls(!calls); if (calls) Caller.stopCalls(); setMenu(false); }}>{calls ? "Turn the caller off" : "Turn the caller on"}</button>}
          <button role="menuitem" onClick={() => { setScenes(!scenes); setOn(!scenes); setMenu(false); }}>{scenes ? "Turn cutscenes off" : "Turn cutscenes on"}</button>
          <button role="menuitem" className="danger" onClick={() => { setMenu(false); if (window.confirm("Abandon this match?")) onAbandon(); }}>Abandon match</button>
          <button role="menuitem" className="close" onClick={() => setMenu(false)}>Close</button>
        </div>}
        {scene === "roll" && m.phase === "throw" && m.visit && m.roll.length ? <RollScene name={names[m.turn]} roll={m.roll} visit={m.visit} others={names.filter((_, i) => i !== m.turn)} thrown={o.virtual || m.turn === BOT} short={!scenes} onDone={endScene} />
          : scene === "leg" && m.legWith && m.phase !== "pick" ? <LegScene colour={m.legWith} name={names[m.turn]} onDone={endScene} />
          : botUp && m.phase !== "throw" ? <BotWait o={o} m={m} name={names[BOT]} onUndo={undo} />
          : m.phase === "pick" ? <PickScreen {...common} onPick={c => { wakeSound(); setM(pickDice(o, m, c)); if (scenes) setScene("leg"); }} />
          : m.phase === "roll" ? <Roll key={`${m.rolls.length}-${m.turn}`} {...common} bustBy={bustBy} onRoll={picked => { wakeSound(); setM(setRoll(o, m, picked)); if (scenes || o.virtual) setScene("roll"); }} onRepick={() => setM(repick(o, m))} />
          : m.phase === "splash" ? <SplashScreen {...common} onGo={() => setM(carryOn(o, m))} />
          : <ThrowScreen {...common} busy={misses > 0 || m.phase === "done" || botUp} bustBy={bustBy} onDart={throwIt} onMiss={rec.onMiss} onRest={() => setMisses(Math.max(1, dartsFor(m.roll) - m.darts.length))} onChange={() => setM(m.roll.length ? rollAgain(o, m) : repick(o, m))} />}
      </div>
    </div>
  );
}

/** The bot's go, before it throws. */
function BotWait({ o, m, name, onUndo }: { o: DiceOptions; m: Match; name: string; onUndo: () => void }) {
  const dice = m.phase === "pick" ? legChoices(o, m) : diceNow(o, m);
  return <div className="dd-roll dd-virtual" aria-live="polite">
    <div className="dd-ask"><h1>{name}</h1><p>{m.phase === "pick" ? "Picking the dice for this leg." : <><b className="left">{m.seats[m.turn].left}</b> left. Rolling now.</>}</p></div>
    <DiceStage dice={dice.map(d => ({ die: d, side: null }))} />
    <div className="dd-small"><button disabled={!m.rolls.length && m.untouched} onClick={onUndo}>Undo last dart</button></div>
  </div>;
}

/** What's on the card: what's left, or in the daily challenge what's been scored. */
const card = (o: DiceOptions, left: number) => (o.daily ? DAILY_FROM - left : left);

type Shared = { o: DiceOptions; m: Match; names: string[]; onUndo: () => void };

/** Legs won on each colour, as coloured numbers. */
function Tally({ o, wins, big }: { o: DiceOptions; wins: Match["seats"][number]["wins"]; big?: boolean }) {
  const all = coloursOf(o);
  return <span className={`dd-tally${big ? " big" : ""}`} role="img" aria-label={all.map(c => `${colourName(c)} ${wins[c] ?? 0}`).join(", ")}>
    {all.map(c => { const n = wins[c] ?? 0, full = o.colours > 0 && n >= o.colours; return <i key={c} className={`${c}${full ? " full" : ""}`}>{full ? <Check size={big ? 16 : 11} strokeWidth={4} /> : n}{big && o.colours > 0 && !full ? <small>/{o.colours}</small> : null}</i>; })}
  </span>;
}

// ── Which dice this leg? ─────────────────────────────────────────────────────

const FEEL: Record<Colour, string> = { normal: "No dice, just darts", noob: "The gentle one", casual: "Trickier", corrupt: "The nasty one" };
function PickScreen({ o, m, names, onUndo, onPick }: Shared & { onPick: (c: Colour) => void }) {
  const can = legChoices(o, m);
  return (
    <div className="dd-roll dd-legpick">
      <DiceStage dice={can.map(c => ({ die: c, side: null }))} />
      <div className="dd-ask"><h1>{names[m.turn]}, pick the dice</h1><p>You throw first, so it's your choice. {o.dice.length > 1 || o.normal ? "Everyone's stuck with it until the leg is won." : null}</p></div>
      <div className="dd-cols">
        {coloursOf(o).map(c => <div className="dd-opt" key={c}><button className={c} disabled={!can.includes(c)} onClick={() => onPick(c)}>
          <i aria-hidden="true" /><span><b>{c === "normal" ? "Normal leg" : colourName(c)}</b><small>{can.includes(c) ? FEEL[c] : "Everyone has these wins"}</small></span></button><InfoButton info={DIE_INFO(c)} /></div>)}
      </div>
      {(o.colours > 0 || m.leg > 1) && <ul className="dd-table">{names.map((nm, i) => <li key={i}><b>{nm}</b><Tally o={o} wins={m.seats[i].wins} big /></li>)}</ul>}
      {m.leg > 1 && <div className="dd-small"><button onClick={onUndo}>Undo last dart</button></div>}
    </div>
  );
}

// ── Roll ─────────────────────────────────────────────────────────────────────

/** No real dice: the app rolls them. Press and they're thrown; what comes up stands. */
function VirtualRoll({ o, m, names, onUndo, bustBy, onRoll, onRepick }: Shared & { bustBy: number | null; onRoll: (picked: Side[]) => void; onRepick: () => void }) {
  const dice = diceNow(o, m), choose = o.use === "choose" && dice.length > 1, [die, setDie] = useState<DieKey>(dice[0]), rolling = choose ? [die] : dice;
  const long = rollIsLong(o, m), left = m.seats[m.turn].left;
  return (
    <div className="dd-roll dd-virtual">
      <div className="dd-ask">
        <h1>{names[m.turn]}, you're up</h1>
        <p>{bustBy !== null ? <b className="bust">{names[bustBy]} bust. </b> : null}<b className="left">{card(o, left)}</b> {o.daily ? "so far. " : "left. "}{choose ? "Pick a dice, then roll it." : dice.length > 1 ? "Roll them and see what you get." : `Roll the ${colourName(dice[0])} dice and see what you get.`}</p>
        {o.every !== "visit" && <p className="dd-lasts">{long ? `It stays on you for ${LASTS[o.every]}.` : "You're on a finish, so it's just for this visit."}</p>}
      </div>
      <DiceStage dice={rolling.map(d => ({ die: d, side: null }))} />
      <div className="dd-cols">{dice.map(d => <div className="dd-opt" key={d}>
        {choose ? <button className={`${d}${die === d ? " on" : ""}`} aria-pressed={die === d} onClick={() => setDie(d)}><i aria-hidden="true" /><span><b>{colourName(d)}</b><small>{die === d ? "Rolling this one" : FEEL[d]}</small></span></button>
          : <div className={`dd-has ${d}`}><i aria-hidden="true" /><span><b>{colourName(d)}</b><small>{o.daily ? "Everyone gets the same roll today" : sidesOf(d).filter(s => !o.out.includes(s.key)).map(s => s.name).join(", ")}</small></span></div>}
        <InfoButton info={DIE_INFO(d)} /></div>)}</div>
      <button className="dd-go big" onClick={() => onRoll(rollFor(o, m, rolling))}>Roll the dice</button>
      <div className="dd-small">{canRepick(o, m) ? <button onClick={onRepick}>Change dice</button> : <button disabled={!m.rolls.length && m.untouched} onClick={onUndo}>Undo last dart</button>}</div>
    </div>
  );
}

function RollScreen({ o, m, names, onUndo, bustBy, onRoll, onRepick }: Shared & { bustBy: number | null; onRoll: (picked: Side[]) => void; onRepick: () => void }) {
  const dice = diceNow(o, m);
  const long = rollIsLong(o, m), left = m.seats[m.turn].left, held = heldByOthers(m);
  const [picked, setPicked] = useState<Side[]>([]);
  const [die, setDie] = useState<DieKey>(dice[0]);
  const [told, setTold] = useState<string | null>(null);
  const many = o.use === "stack" && dice.length > 1, tabs = dice.length > 1; // stacked: one dice at a time, each with its own tab
  const tap = (k: Side) => {
    const no = blocked(o, k, long, held);
    if (no) { setTold(`${side(k).name}: ${why[no].charAt(0).toLowerCase()}${why[no].slice(1)}`); return; }
    setTold(null);
    const on = picked.includes(k), now = on ? picked.filter(x => x !== k) : [...(many ? picked.filter(x => side(x).die !== side(k).die) : []), k];
    setPicked(now);
    // On to the next dice that still needs a side.
    const next = many && !on ? dice.find(x => !now.some(y => side(y).die === x)) : undefined;
    if (next) setTimeout(() => setDie(next), 260);
  };
  const rollForMe = () => {
    const from = (d: DieKey) => sidesOf(d).map(s => s.key).filter(k => !blocked(o, k, long, held)), any = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
    setTold(null); setPicked(many ? dice.map(d => any(from(d))) : [any(from(die))]);
  };
  const ready = rollReady(o, m, picked), info = picked.map(side);
  const rolled = m.rolls.length > 0;
  return (
    <div className={`dd-roll${many ? " many" : ""}`}>
      <div className="dd-ask">
        <h1>{names[m.turn]}, roll</h1>
        <p>{bustBy !== null ? <b className="bust">{names[bustBy]} bust. </b> : null}<b className="left">{left}</b> left. {many ? `Roll ${dice.length === 3 ? "all three" : "both"}, then tap what they landed on.` : `Roll ${o.use === "leg" ? `the ${colourName(dice[0])} dice` : "your dice"}, then tap what it landed on.`}</p>
        {o.every !== "visit" && <p className="dd-lasts">{long ? `It stays on you for ${LASTS[o.every]}.` : "You're on a finish, so it's just for this visit."}</p>}
      </div>
      <DiceStage dice={(many ? dice : [die]).map(d => ({ die: d, side: picked.find(k => side(k).die === d) ?? null }))} how="turn" />
      <div className={`dd-told${info.length ? " got" : ""}`} aria-live="polite">{told ?? (info.length ? info.map(s => <span key={s.key} className={s.die}><b>{s.name}</b><em>{s.rule}</em></span>) : <span className="dd-hint">{many ? "One side for each dice" : "What did it land on?"}</span>)}</div>
      {tabs && <div className="dd-tabs" role="tablist" aria-label="Which dice">{dice.map(d => { const got = many && picked.some(k => side(k).die === d); return <button key={d} role="tab" aria-selected={die === d} className={`${d}${die === d ? " on" : ""}`} onClick={() => { setDie(d); setTold(null); if (!many) setPicked([]); }}>{got && <Check size={15} strokeWidth={3.5} aria-label="Done" />}{DICE.find(x => x.key === d)!.name}</button>; })}</div>}
      <section className={`dd-dice ${die}`} aria-label={`${DICE.find(x => x.key === die)!.name} dice`}>
        <div className="dd-faces">{sidesOf(die).map(s => {
          const no = blocked(o, s.key, long, held);
          return <button key={s.key} className={`${picked.includes(s.key) ? "on" : ""}${no ? " no" : ""}`} aria-pressed={picked.includes(s.key)} aria-label={`${s.name}. ${no ? why[no] : s.rule}`} onClick={() => tap(s.key)}><DieFace k={s.key} /></button>;
        })}</div>
      </section>
      <button className="dd-go" disabled={!ready} onClick={() => onRoll(picked)}>That's my roll</button>
      <div className="dd-small">{canRepick(o, m) ? <button onClick={onRepick}>Change dice</button> : <button disabled={!rolled && m.untouched} onClick={onUndo}>Undo last dart</button>}<button onClick={rollForMe}>No dice with you? Roll for me</button></div>
    </div>
  );
}

// ── Throw ────────────────────────────────────────────────────────────────────

function Scores({ o, m, names }: Shared | Omit<Shared, "onUndo">) {
  const n = names.length;
  // With a crowd there's room for one line: the wins when that's what they're playing for, legs and average otherwise.
  const tally = o.use === "leg" && coloursOf(o).length > 1 && (o.colours > 0 || (n < 4 && (o.legs > 1 || o.sets > 0)));
  return (
    <div className={`dd-scores${n > 2 ? " lots" : ""}`} style={{ ["--n" as string]: n > 4 ? Math.ceil(n / 2) : n }}>
      {names.map((nm, i) => { const s = m.seats[i], on = i === m.turn, sides = on ? m.roll : s.held ?? []; return (
        <div key={i} className={`mx-card${on ? " is-on" : ""}`}>
          <div className="mx-card-top"><span className="mx-name">{nm}</span><span className="dd-dots">{sides.map(k => <i key={k} className={side(k).die} title={side(k).name} />)}</span></div>
          <div className="mx-score" data-v={card(o, on && m.visit ? m.visit.left : s.left)}><Count n={card(o, on && m.visit ? m.visit.left : s.left)} /></div>
          {tally && <Tally o={o} wins={s.wins} />}
          {!(tally && n > 3) && <span className="mx-last">{o.colours ? null : o.sets ? <>{n <= 2 && <span className="sl-long">{`Sets ${s.sets}, legs ${s.legs} · `}</span>}<span className={n > 2 ? undefined : "sl-short"}>{`S${s.sets} L${s.legs} · `}</span></> : o.legs > 1 ? `${s.legs} ${s.legs === 1 ? "leg" : "legs"} · ` : null}{n > 2 ? "" : "Avg "}<b>{s.darts ? average(s).toFixed(1) : "–"}</b></span>}
        </div>); })}
    </div>
  );
}

function ThrowScreen({ o, m, names, onUndo, busy, bustBy, onDart, onMiss, onRest, onChange }: Shared & {
  busy: boolean; bustBy: number | null; onDart: (d: Dart) => void; onMiss: () => void; onRest: () => void; onChange: () => void;
}) {
  const [mult, setMult] = useState<1 | 2 | 3>(1);
  const v = m.visit!, n = dartsFor(m.roll), sides = m.roll.map(side);
  useEffect(() => { setMult(1); }, [m.darts.length, m.turn]);
  const way = useMemo(() => (v.left <= 340 && m.phase === "throw" ? route(m.roll, v, o.placeWins) : null), [m.roll, v, o.placeWins, m.phase]);
  const fire = (segment: number, multiplier: 1 | 2 | 3) => { if (busy) return; onDart({ segment, multiplier, value: segment * multiplier, label: dartName({ segment, multiplier }) }); };
  // Graeme, 30 Dec 2026: faded numbers could still be tapped, so it looked like the dice did nothing. What can't count can't be tapped.
  const dead = (segment: number, multiplier: number) => counts(m.roll, v, { segment, multiplier }) === 0 && !(multiplier === 2 && !v.open);
  const anyDead = !v.open || Array.from({ length: 20 }, (_, i) => i + 1).some(x => dead(x, 1)) || dead(25, 1);
  const next = way?.[0], placing = m.roll.includes("place") && v.thrown === 0;
  const sofar = m.seats[m.turn].left - v.left, togo = n - v.thrown;
  const note = m.note && m.note !== "bust" ? m.note : way ? `${way.map(dartName).join("  ")} to win`
    : v.thrown ? `${sofar} so far, ${togo} ${togo === 1 ? "dart" : "darts"} left` : bustBy !== null ? `${names[bustBy]} bust, still on ${m.seats[bustBy].left}` : placing ? "Place your first dart, then tap where it is" : `${n} darts`;
  return (
    <div className="mx-body dd-throw"><div className="mx-side mx-l">
      <Scores o={o} m={m} names={names} />
      <div className={`dd-now${sides.length > 1 ? " mixed" : ""}`}>
        {sides.length === 1 && <div className="dd-bf" aria-hidden="true">{sides.map(s => <DieFace key={s.key} k={s.key} />)}</div>}
        <div className="tx">
          <div className="dd-chips">{sides.map(s => <span key={s.key} className={s.die}>{sides.length > 1 && <i />}{s.name}</span>)}{!sides.length && <span className="normal">Normal leg</span>}</div>
          <p>{sides.length ? brief(m.roll, v) : "No dice this leg, just darts."}{sides.some(s => s.clear) && <b> Keep everyone well back.</b>}{anyDead && <em> {v.open ? "Hit anything else? Tap Miss." : "Tap Double first. Anything else is a Miss."}</em>}</p>
        </div>
        {(sides.length ? m.fresh && !m.darts.length : canRepick(o, m)) && <button onClick={onChange}>Change</button>}
      </div>
    </div><div className="mx-side mx-r">
      <div className="dd-slots" style={{ ["--n" as string]: n + (v.bonus ? 1 : 0) }} aria-live="polite">
        {v.bonus > 0 && <div className="bonus">+50<small>off</small></div>}
        {Array.from({ length: n }, (_, i) => { const x = m.darts[i]; return <div key={i} className={x ? x.c || !x.d.segment ? "done" : "done nil" : i === m.darts.length ? "next" : ""}>{x ? <>{dartName(x.d)}<small>{x.c}</small></> : i + 1}</div>; })}
      </div>
      <div className={`dd-note${m.note ? " bust" : ""}${way ? " way" : ""}${!m.note && !way && !v.thrown ? " plain" : ""}`}>{note}</div>
      <div className="mx-mult" role="group" aria-label="Ring">
        {([1, 2, 3] as const).map(x => <button key={x} className={`m${x}${mult === x ? " on" : ""}`} aria-pressed={mult === x} disabled={busy} onClick={() => setMult(mult === x ? 1 : x)}>{["Single", "Double", "Treble"][x - 1]}</button>)}
      </div>
      <div className={`mx-grid mult-${mult}`}>
        {Array.from({ length: 20 }, (_, i) => 20 - i).map(s => <button key={s} disabled={busy || dead(s, mult)} className={`${next?.segment === s && next.multiplier === mult ? "hi" : ""}${dead(s, mult) ? " dd-dead" : ""}`} onClick={() => fire(s, mult)}><span>{s}</span></button>)}
      </div>
      <div className="mx-row4">
        <button className={`bull25${next?.segment === 25 && next.multiplier === 1 ? " hi" : ""}${dead(25, 1) ? " dd-dead" : ""}`} disabled={busy || dead(25, 1)} onClick={() => fire(25, 1)}>25</button>
        <button className={`bull50${next?.segment === 25 && next.multiplier === 2 ? " hi" : ""}${dead(25, 2) ? " dd-dead" : ""}`} disabled={busy || dead(25, 2)} onClick={() => fire(25, 2)}>Bull</button>
        <button className="ghost" disabled={busy} onClick={onMiss}>Miss</button>
        <button className="ghost" onClick={onUndo}>Undo</button>
      </div>
      <button className="mp-next dd-next" disabled={busy} onClick={onRest}>{!v.thrown ? "No score" : names.length > 1 ? "Next player" : "Next roll"}</button>
    </div></div>
  );
}

// ── Between visits ───────────────────────────────────────────────────────────

/** Starts at the old score and climbs to the new one. */
function Climb({ from, to }: { from: number; to: number }) {
  const [n, setN] = useState(isLite() ? to : from);
  useEffect(() => { const t = setTimeout(() => setN(to), 380); return () => clearTimeout(t); }, [to]);
  return <Count n={n} />;
}
function SplashScreen({ o, m, names, onUndo, onGo }: Shared & { onGo: () => void }) {
  const s = m.splash!, up = names[m.turn], over = s.kind === "counter" ? s.after.map((x, i) => (x > o.start ? names[i] : "")).filter(Boolean) : [];
  return (
    <div className={`dd-splash ${s.kind}${names.length > 4 ? " lots" : ""}`}>
      {s.kind === "counter" ? <>
        <div className="dd-boom"><DiceStage dice={[{ die: "noob", side: "counter" }]} /><p>{names[s.by]} hits everyone for</p><strong>{s.scored}</strong></div>
        <ul>{names.map((nm, i) => <li key={i} className={i === s.by ? "by" : ""}><b>{nm}</b><s>{s.before[i]}</s><strong data-v={s.after[i]}><Climb from={s.before[i]} to={s.after[i]} /></strong></li>)}</ul>
        {over.length > 0 && <p className="dd-over">{over.join(over.length > 2 ? ", " : " and ")} {over.length > 1 ? "are" : "is"} above {o.start}.</p>}
      </> : <>
        <div className="dd-boom">{s.colour && <DiceStage dice={[{ die: s.colour, side: null }]} />}<p className={s.set ? "set" : undefined}>{s.set ? `Set ${m.set - 1} goes to` : s.colour ? `${s.colour === "normal" ? "Normal leg" : `${colourName(s.colour)} leg`} to` : "Leg to"}</p><strong className="nm">{names[s.by]}</strong></div>
        <ul>{names.map((nm, i) => <li key={i} className={i === s.by ? "by" : ""}><b>{nm}</b>{o.use === "leg" && coloursOf(o).length > 1 && <Tally o={o} wins={m.seats[i].wins} big />}{!o.colours && <span>{o.sets && !s.set ? `${m.seats[i].legs} ${m.seats[i].legs === 1 ? "leg" : "legs"} this set` : `Average ${average(m.seats[i]).toFixed(1)}`}</span>}{!o.colours && <strong>{o.sets ? <>{m.seats[i].sets}<small>{m.seats[i].sets === 1 ? "set" : "sets"}</small></> : m.seats[i].legs}</strong>}</li>)}</ul>
      </>}
      <button className="dd-go" onClick={onGo}>{s.kind === "leg" && o.use === "leg" && legChoices(o, m).length > 1 ? `${up} picks next` : `${up} is up`}</button>
      <div className="dd-small"><button onClick={onUndo}>Undo last dart</button></div>
    </div>
  );
}
