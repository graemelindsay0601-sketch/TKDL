/**
 * Dice Darts, on its own page (Graeme, 30 Dec 2026: not inside Practice). Pick who's playing, set the rules, play.
 * The rules are in lib/dice-darts.ts and the scorer in components/dice-darts. Finished games are saved with everyone's
 * other sessions, so they can be looked back on from a player's profile. Behind the "dice_darts" switch.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useListPlayers } from "@workspace/api-client-react";
import { GameScorer, type GameResult, type GameTypeOption, type PracticeStats } from "@/components/game-scorer";
import { DiceSetup } from "@/components/dice-darts/DiceSetup";
import { ResumeMatchCard } from "@/components/ResumeMatchCard";
import { PracticeOverScreen, type SetupData } from "@/pages/practice";
import { cleanOptions, type DiceOptions } from "@/lib/dice-darts";
import { clearMatchSnapshot, readMatchSnapshot, useExitGuard, useWakeLock, useZoomLock, writeMatchSnapshot } from "@/lib/nativeParity";
import { SnapStateProvider, type SnapValues } from "@/lib/snap-state";
import { useFeature } from "@/lib/useFeature";
import "@/components/dice-darts/dice-darts.css";

const RUN = "tkdl_dice_darts_run", LAST = "tkdl_dice_darts", MAX = 8;
type Run = { setupData: SetupData; scorer: SnapValues };
type P = SetupData["p1"] & { avatarUpdatedAt?: string | null };
const load = (): { options: DiceOptions; ids: number[] } => {
  try { const x = JSON.parse(localStorage.getItem(LAST) ?? "null"); return { options: cleanOptions(x?.options), ids: Array.isArray(x?.ids) ? x.ids.filter(Number.isInteger).slice(0, MAX) : [] }; } catch { return { options: cleanOptions(null), ids: [] }; }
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
    if (!game || who.length < 2) return;
    try { localStorage.setItem(LAST, JSON.stringify({ options, ids: who.map(p => p.id) })); } catch { /* only a convenience */ }
    clearMatchSnapshot(RUN);
    const two = who.length === 2;
    void fetch("/api/practice/session-attempts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ player1Id: who[0].id, player2Id: two ? who[1].id : null, gameTypeKey: game.key, mode: two ? "2p" : "group" }) }).catch(() => {});
    begin({ p1: who[0], p2: two ? who[1] : null, group: two ? undefined : who, gameType: { ...game, config: JSON.stringify(cleanOptions(options)) }, solo: false, bullUp: two && bullUp, startedAt: Date.now() }, null);
  };

  if (!on) return <div className="dd-page"><p>Dice Darts isn't switched on yet.</p></div>;

  if (playing && setup) return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "#06040e" }}>
      <SnapStateProvider key={runId} initial={initial} onChange={scorer => { if (live.current) writeMatchSnapshot(RUN, { setupData: setup, scorer } satisfies Run); }}>
        <GameScorer p1Name={setup.p1.name} p2Name={setup.p2?.name ?? ""} playerNames={setup.group?.map(p => p.name)} gameType={setup.gameType} bullUp={setup.bullUp}
          onWin={r => { end(); setResult(r); setPhase("done"); }} onAbandon={() => { end(); setPhase("setup"); }} onPracticeStats={setStats} />
      </SnapStateProvider>
    </div>, document.body);

  if (phase === "done" && result && setup) return <PracticeOverScreen result={result} data={setup} stats={stats} onBack={() => { setPhase("setup"); setResult(null); setSetup(null); setStats(null); }} />;

  const tap = (id: number) => setIds(l => (l.includes(id) ? l.filter(x => x !== id) : l.length < MAX ? [...l, id] : l));
  return (
    <div className="dd-page">
      {resume && <ResumeMatchCard title="Dice Darts" players={(resume.setupData.group ?? [resume.setupData.p1, resume.setupData.p2]).map(p => p?.name ?? "")}
        onResume={() => begin(resume.setupData, resume.scorer)} onDiscard={() => { clearMatchSnapshot(RUN); setResume(null); }} />}
      <header className="dd-hero">
        <div className="trio" aria-hidden="true"><span className="dd-die noob"><i /></span><span className="dd-die corrupt"><i /></span><span className="dd-die casual"><i /></span></div>
        <div><h1>Dice Darts</h1><p>Roll the dice, do what it says, then try to finish.</p></div>
      </header>
      <h3>Who's playing, in throwing order</h3>
      <div className="dd-who">{players.map(p => { const at = who.indexOf(p); return (
        <button type="button" key={p.id} aria-pressed={at >= 0} className={at >= 0 ? "on" : ""} disabled={at < 0 && who.length >= MAX} onClick={() => tap(p.id)}>
          {at >= 0 && <em>{at + 1}</em>}<span className="av">{p.avatarUpdatedAt ? <img src={`/api/players/${p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`} alt="" /> : p.name[0]?.toUpperCase()}</span><b>{p.name}</b></button>); })}</div>
      <DiceSetup value={options} onChange={setOptions} players={who.length} bullUp={who.length === 2 ? { on: bullUp, flip: () => setBullUp(x => !x) } : undefined} />
      <button type="button" className="dd-start" disabled={!game || who.length < 2} onClick={start}>{who.length < 2 ? "Pick at least two players" : "Start the match"}</button>
    </div>
  );
}
