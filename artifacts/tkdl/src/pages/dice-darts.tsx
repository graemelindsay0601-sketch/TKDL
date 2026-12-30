/**
 * Dice Darts, on its own page (Graeme, 30 Dec 2026: not inside Practice). Pick who's playing, set the rules, play.
 * The rules are in lib/dice-darts.ts and the scorer in components/dice-darts. Finished games are saved with everyone's
 * other sessions, so they can be looked back on from a player's profile. Behind the "dice_darts" switch.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { useListPlayers } from "@workspace/api-client-react";
import { GameScorer, type GameResult, type GameTypeOption, type PracticeStats } from "@/components/game-scorer";
import { DiceSetup } from "@/components/dice-darts/DiceSetup";
import { DiceFinish } from "@/components/dice-darts/DiceFinish";
import { DiceProvider, DiceStage } from "@/components/dice-darts/DiceStage";
import { Avatar } from "@/components/dice-darts/Avatar";
import { DiceDaily, type Daily } from "@/components/dice-darts/DiceDaily";
import { DiceRecords } from "@/components/dice-darts/DiceRecords";
import { useCurrentPlayerId } from "@/context/auth";
import { numLevelConfig, numLevelLabel } from "@/lib/bot-engine";
import { wakeSound } from "@/lib/dice-sound";
import { ResumeMatchCard } from "@/components/ResumeMatchCard";
import { PracticeOverScreen, type SetupData } from "@/pages/practice";
import { cleanOptions, type DiceOptions } from "@/lib/dice-darts";
import { clearMatchSnapshot, readMatchSnapshot, useExitGuard, useWakeLock, useZoomLock, writeMatchSnapshot } from "@/lib/nativeParity";
import { SnapStateProvider, type SnapValues } from "@/lib/snap-state";
import { useFeature } from "@/lib/useFeature";
import "@/components/dice-darts/dice-darts.css";

const RUN = "tkdl_dice_darts_run", LAST = "tkdl_dice_darts", MAX = 8;
const HERO = ["noob", "corrupt", "casual"] as const;
type Run = { setupData: SetupData; scorer: SnapValues };
type P = SetupData["p1"] & { avatarUpdatedAt?: string | null };
type Tab = "play" | "daily" | "records";
const TABS: [Tab, string][] = [["play", "Play"], ["daily", "Daily"], ["records", "Records"]];
const load = (): { options: DiceOptions; ids: number[]; level: number } => {
  try { const x = JSON.parse(localStorage.getItem(LAST) ?? "null"); return { options: cleanOptions(x?.options), ids: Array.isArray(x?.ids) ? x.ids.filter(Number.isInteger).slice(0, MAX) : [], level: Number.isInteger(x?.level) && x.level >= 1 && x.level <= 20 ? x.level : 6 }; } catch { return { options: cleanOptions(null), ids: [], level: 6 }; }
};

export default function DiceDartsPage() {
  const on = useFeature("dice_darts");
  const [game, setGame] = useState<GameTypeOption | null>(null);
  const { data } = useListPlayers();
  const players = ((data ?? []) as unknown as P[]).filter(p => p.isActive !== false).slice().sort((a, b) => a.name.localeCompare(b.name));
  const [last] = useState(load);
  const [options, setOptions] = useState(last.options);
  const [ids, setIds] = useState<number[]>(last.ids);
  const [bullUp, setBullUp] = useState(false);
  const [level, setLevel] = useState(last.level);
  const [tab, setTab] = useState<Tab>(() => { const t = new URLSearchParams(window.location.search).get("tab"); return t === "daily" || t === "records" ? t : "play"; });
  const myId = useCurrentPlayerId(), [dailyId, setDailyId] = useState<number | null>(null), queries = useQueryClient();
  const daily = dailyId ?? (players.some(p => p.id === myId) ? myId ?? null : null);
  const [phase, setPhase] = useState<"setup" | "playing" | "done">("setup");
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [resume, setResume] = useState<Run | null>(() => { const s = readMatchSnapshot<Run>(RUN); return s?.setupData?.gameType && s.scorer ? s : null; });
  const [initial, setInitial] = useState<SnapValues | null>(null);
  const [runId, setRunId] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [stats, setStats] = useState<PracticeStats | null>(null);
  const live = useRef(false);

  useEffect(() => { if (on) void fetch("/api/game-types?for=dice", { credentials: "include" }).then(r => (r.ok ? r.json() : [])).then((l: GameTypeOption[]) => setGame(l.find(g => g.key === "dice_darts") ?? null)).catch(() => {}); }, [on]);
  const end = () => { live.current = false; clearMatchSnapshot(RUN); };
  const playing = phase === "playing";
  useWakeLock(playing); useZoomLock(playing); useExitGuard(playing, () => { end(); setPhase("setup"); });

  const who = ids.map(id => players.find(p => p.id === id)).filter((p): p is P => !!p);
  const begin = (d: SetupData, from: SnapValues | null) => { setSetup(d); setInitial(from); setRunId(n => n + 1); setStats(null); live.current = true; setResume(null); setPhase("playing"); };
  const start = () => {
    if (!game || !who.length) return;
    wakeSound();
    try { localStorage.setItem(LAST, JSON.stringify({ options, ids: who.map(p => p.id), level })); } catch { /* only a convenience */ }
    clearMatchSnapshot(RUN);
    const two = who.length === 2, alone = who.length === 1;
    void fetch("/api/practice/session-attempts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ player1Id: who[0].id, player2Id: two ? who[1].id : null, gameTypeKey: game.key, mode: alone ? "bot" : two ? "2p" : "group" }) }).catch(() => {});
    begin({ p1: who[0], p2: two ? who[1] : null, group: two || alone ? undefined : who, gameType: { ...game, config: JSON.stringify(cleanOptions(options)) }, solo: alone,
      ...(alone ? { botName: `Level ${level} bot`, botSubtitle: numLevelLabel(level), botConfig: { ...numLevelConfig(level), level } as SetupData["botConfig"] } : {}), bullUp: two && bullUp, startedAt: Date.now() }, null);
  };

  const startDaily = (d: Daily) => {
    const p = players.find(x => x.id === daily);
    if (!game || !p) return;
    wakeSound(); clearMatchSnapshot(RUN);
    begin({ p1: p, p2: null, gameType: { ...game, name: "Dice Darts daily challenge", config: JSON.stringify(cleanOptions({ daily: { day: d.day, rolls: d.rolls } })) }, solo: true, noWinner: true, startedAt: Date.now() }, null);
  };
  const isDaily = !!setup?.noWinner;

  if (!on) return <div className="dd-page"><p>Dice Darts isn't switched on yet.</p></div>;

  const tap = (id: number) => setIds(l => (l.includes(id) ? l.filter(x => x !== id) : l.length < MAX ? [...l, id] : l));
  const sum = [`${options.start}`, options.colours ? `${options.colours} on every colour` : options.sets ? `first to ${options.sets} ${options.sets === 1 ? "set" : "sets"} of ${options.legs}` : options.legs > 1 ? `first to ${options.legs} legs` : "one leg", options.every === "visit" ? "roll every visit" : `one roll a ${options.every}`].join(" · ");
  const again = () => { wakeSound(); if (setup) begin({ ...setup, startedAt: Date.now() }, null); setResult(null); };

  return <DiceProvider>
    {playing && setup ? createPortal(
      <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "#06040e" }}>
        <SnapStateProvider key={runId} initial={initial} onChange={scorer => { if (live.current) writeMatchSnapshot(RUN, { setupData: setup, scorer } satisfies Run); }}>
          <GameScorer p1Name={setup.p1.name} p2Name={setup.p2?.name ?? setup.botName ?? ""} soloMode={isDaily} botConfig={setup.botConfig} playerNames={setup.group?.map(p => p.name)} gameType={setup.gameType} bullUp={setup.bullUp}
            onWin={r => { end(); setResult(r); setPhase("done"); window.scrollTo(0, 0); }} onAbandon={() => { end(); setPhase("setup"); }} onPracticeStats={setStats} />
        </SnapStateProvider>
      </div>, document.body)
    : phase === "done" && result && setup ? <PracticeOverScreen key={runId} result={result} data={setup} stats={stats} onBack={() => {}}>
        {state => <DiceFinish dice={(stats?.sessionData as { dice?: unknown } | undefined)?.dice} players={setup.group ?? [setup.p1, setup.p2 ?? (setup.botName ? { id: 0, name: setup.botName } : null)].filter((p): p is NonNullable<typeof p> => !!p)} everyone={players} winner={result.winnerIdx} detail={result.detail} state={state}
          onAgain={again} onSetup={() => { void queries.invalidateQueries({ queryKey: ["dice-daily"] }); if (isDaily) setTab("daily"); setPhase("setup"); setResult(null); setSetup(null); setStats(null); window.scrollTo(0, 0); }} />}
      </PracticeOverScreen>
    : <div className="dd-page">
        {resume && <ResumeMatchCard title="Dice Darts" players={(resume.setupData.group ?? [resume.setupData.p1, resume.setupData.p2]).map(p => p?.name ?? "").concat(!resume.setupData.p2 && !resume.setupData.group && resume.setupData.botName ? [resume.setupData.botName] : []).filter(Boolean)}
          onResume={() => begin(resume.setupData, resume.scorer)} onDiscard={() => { clearMatchSnapshot(RUN); setResume(null); }} />}
        <header className={`dd-hero${tab === "play" ? "" : " small"}`}>
          {tab === "play" && <DiceStage dice={HERO.map(d => ({ die: d, side: null, dim: !options.dice.includes(d) }))} />}
          <h1>Dice Darts</h1>{tab === "play" && <p>Roll the dice, do what it says, then try to finish.</p>}
        </header>
        <div className="dd-nav" role="tablist" aria-label="Dice Darts">{TABS.map(([k, n]) => <button type="button" key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{n}</button>)}</div>
        {tab === "records" ? <DiceRecords players={players} /> : tab === "daily" ? <DiceDaily players={players} me={daily} onMe={setDailyId} onPlay={startDaily} ready={!!game} /> : <>
        <h3>Who's playing, in throwing order</h3>
        <div className="dd-who">{players.map(p => { const at = who.indexOf(p); return (
          <button type="button" key={p.id} aria-pressed={at >= 0} className={at >= 0 ? "on" : ""} disabled={at < 0 && who.length >= MAX} onClick={() => tap(p.id)}>
            {at >= 0 && <em>{at + 1}</em>}<Avatar p={p} /><b>{p.name}</b></button>); })}</div>
        {who.length === 1 && <div className="dd-bot"><div className="txt"><b>On your own? Play the bot</b><small>Or tap somebody else to play them. The bot rolls and throws for itself.</small></div>
          <div className="step"><button type="button" aria-label="Easier bot" disabled={level <= 1} onClick={() => setLevel(level - 1)}>−</button><span aria-live="polite"><strong>Level {level}</strong><small>{numLevelLabel(level)}, about {numLevelConfig(level).avg} average</small></span><button type="button" aria-label="Harder bot" disabled={level >= 20} onClick={() => setLevel(level + 1)}>+</button></div></div>}
        <DiceSetup value={options} onChange={setOptions} players={Math.max(2, who.length)} bullUp={who.length === 2 ? { on: bullUp, flip: () => setBullUp(x => !x) } : undefined} />
        <div className="dd-start-bar"><small>{sum}</small><button type="button" className="dd-start" disabled={!game || !who.length} onClick={start}>{!who.length ? "Pick who's playing" : who.length === 1 ? `Play the level ${level} bot` : "Start the match"}</button></div>
        </>}
      </div>}
  </DiceProvider>;
}
