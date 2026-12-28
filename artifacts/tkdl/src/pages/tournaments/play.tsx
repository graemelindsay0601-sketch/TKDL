// Play a tournament match on the normal scorer. The result goes to the tournament only (not league
// matches, Elo or stats). The match is kept on this device while it's played, so a reload or a
// dropped signal carries on where it was. Ties over several nights are played one night at a time;
// in a knockout, the length of each night is chosen when it starts (the deciding leg is one leg).
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag, Swords } from "lucide-react";
import { GameScorer, type GameResult, type GameTypeOption } from "@/components/game-scorer";
import type { CallItHandle, LiveScoreState, ResumeFrom } from "@/lib/scorers";
import { callResult, firstThrowerFor, resumeProblem, standingOf, type CallItCall } from "@/features/tournaments/call-it";
import type { PracticeStats } from "@/lib/stats-types";
import { summariseMatch, leader, compactLegs, type MatchSummary } from "@/features/tournaments/match-stats";
import { useFeature } from "@/lib/useFeature";
import { SnapStateProvider } from "@/lib/snap-state";
import type { ScorerRecoveryState } from "@/lib/scorer-recovery";
import { api, legsFromDetail, lengthLabel, newKey, nightLabel, roundName, setsLabel } from "@/features/tournaments/api";
import "./tournaments.css";

type Saved = {
  key: string; snap: Record<string, unknown> | null; recovery: ScorerRecoveryState | null; result?: Result;
  /** Which night this is for ("night-2", "decider-1"), and its length (best of). */
  stage?: string; bestOf?: number;
  /** Sets play for this night: best of N sets, best of M legs a set. */
  sets?: number; legsPerSet?: number;
  /** Players' choice tournaments: the game the two players agreed for this night (and which night that was). */
  gameKey?: string; gameFor?: string;
  /** "Resume match": the score it was carried on from (sets, legs this set, who started the next leg). */
  resume?: ResumeFrom;
};
/** A finished match, or one called early ("Call it here": the score as it stood, or none if it was level). */
type Result = { winnerIdx: 0 | 1; detail?: string; called?: boolean; legsA?: number | null; legsB?: number | null };
const FIRST_TO = [1, 2, 3, 4, 5, 6, 7];
/** Sets play: first to 1–5 sets, first to 1–5 legs a set. */
const SETS_TO = [1, 2, 3, 4, 5];
/** Shown first on the "what are you playing" screen; the rest sit under More games. */
const POPULAR = ["501 – Double Out", "Cricket", "301 – Double Out", "The Gauntlet", "501 – Straight Out", "Cut-Throat Cricket"];
const store = (fixtureId: string) => `tkdl.tournament.match.${fixtureId}`;
const load = (fixtureId: string): Saved | null => { try { return JSON.parse(localStorage.getItem(store(fixtureId)) ?? "null"); } catch { return null; } };
const save = (fixtureId: string, s: Saved) => { try { localStorage.setItem(store(fixtureId), JSON.stringify(s)); } catch { /* storage full or blocked */ } };
const clear = (fixtureId: string) => { try { localStorage.removeItem(store(fixtureId)); } catch { /* ignore */ } };

export default function TournamentMatch() {
  const { id, fixtureId } = useParams<{ id: string; fixtureId: string }>();
  const [, go] = useLocation();
  const qc = useQueryClient();
  const t = useQuery({ queryKey: ["tournament", id], queryFn: () => api.get(id) });
  const games = useQuery({ queryKey: ["game-types"], queryFn: async () => (await (await fetch("/api/game-types", { credentials: "include" })).json()) as GameTypeOption[] });
  const saved = useRef<Saved>(load(fixtureId) ?? { key: newKey(), snap: null, recovery: null });
  const [state, setState] = useState<"playing" | "saving" | "saved" | "error">(saved.current.result ? "saving" : "playing");
  const [err, setErr] = useState<string | null>(null);

  const d = t.data;
  const f = d?.fixtures.find(x => x.id === fixtureId);
  const choice = !!d?.tournament.playersChoice;
  const [pickedGame, setPickedGame] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const nameA = f && d?.entries.find(e => e.id === f.sideA)?.name;
  const nameB = f && d?.entries.find(e => e.id === f.sideB)?.name;
  const rounds = useMemo(() => Math.max(0, ...(d?.fixtures ?? []).filter(x => x.stage === "knockout").map(x => x.round ?? 0)), [d]);
  const label = f ? (f.stage === "group" ? `Group ${f.groupKey}` : roundName(f.round ?? 1, rounds)) : "";
  const night = f ? nightLabel(f) : null;
  const stage = f?.tie?.next ? `${f.tie.next}-${f.tie.next === "decider" ? 1 : f.tie.nextNight}` : "match";
  // Players' choice: the game picked for this night (kept with the match on this device), else the tournament's game.
  const chosenKey = choice ? (saved.current.gameFor === stage ? saved.current.gameKey : null) ?? pickedGame : d?.tournament.gameTypeKey;
  const gameType = games.data?.find(g => g.key === chosenKey);
  const isDecider = f?.tie?.next === "decider";
  const [picking, setPicking] = useState<number | null>(null);
  const [unit, setUnit] = useState<"legs" | "sets">("legs");
  const [setsPick, setSetsPick] = useState(3);
  const [legsSetPick, setLegsSetPick] = useState(3);
  const savedLabel = useRef<string | null>(null);
  // After the match: both players' numbers from the scorer, shown until they tap back (21 Dec 2026).
  const statsRef = useRef<PracticeStats | null>(null);
  const [summary, setSummary] = useState<MatchSummary | null>(null);
  const [resultFor, setResultFor] = useState<Result | null>(null);
  // "Call it here" (behind tournament_call_it): end a match that's running too long, score as it stands.
  const callOn = useFeature("tournament_call_it");
  const callItRef: CallItHandle = useRef(null);
  const [calling, setCalling] = useState<CallItCall | null>(null);
  // "Resume match" (same switch): opened from the draw with ?resume, before any darts are thrown here.
  const resumeAsked = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("resume");
  const [resumeSkipped, setResumeSkipped] = useState(false);
  const [rs, setRs] = useState<{ sets: [number, number]; legs: [number, number]; starter: 0 | 1 | null }>({ sets: [0, 0], legs: [0, 0], starter: null });

  // Spectator mode (behind tournament_live): while the scorer is up, send the normal live heartbeat
  // (the same one league matches use) tagged with the tournament, round, night and tie score.
  const liveOn = useFeature("tournament_live");
  const liveScore = useRef<LiveScoreState | null>(null);
  const liveSession = useRef<string | null>(null);
  const liveDone = useRef(false);
  const [scoring, setScoring] = useState(false);
  const tie: [number, number] = f?.tie ? [f.tie.played.filter(n => n.winner === f.sideA).length, f.tie.played.filter(n => n.winner === f.sideB).length] : [0, 0];
  const liveBody = (extra: Record<string, unknown>) => d && f && nameA && nameB ? JSON.stringify({
    sessionId: liveSession.current, format: d.tournament.name.slice(0, 80), game: gameType?.name ?? d.tournament.gameName,
    sides: [[nameA], [nameB]], score: liveScore.current,
    presentation: { headline: d.tournament.name, spotlight: { level: "major", kicker: d.tournament.name.toUpperCase().slice(0, 40), reason: `${label}${night ? ` · ${night}` : ""}` },
      tournament: { id, fixtureId, name: d.tournament.name, round: label, night, tie, nights: f.nights, final: f.stage === "knockout" && !f.next } },
    ...extra,
  }) : null;
  const liveBodyRef = useRef(liveBody); liveBodyRef.current = liveBody;
  useEffect(() => {
    if (!liveOn || !scoring) return;
    const sessionId = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    liveSession.current = sessionId; liveDone.current = false;
    let stopped = false;
    const publish = () => {
      const body = !stopped && liveBodyRef.current({ status: "live" });
      if (body) void fetch("/api/live-match", { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body }).catch(() => {});
    };
    publish();
    const timer = window.setInterval(publish, 3_000);
    return () => {
      stopped = true; window.clearInterval(timer);
      if (!liveDone.current) void fetch(`/api/live-match/${encodeURIComponent(sessionId)}`, { method: "DELETE", credentials: "include", keepalive: true }).catch(() => {});
    };
  }, [liveOn, scoring]);
  const finishLive = (winnerIdx: 0 | 1) => {
    if (!liveOn || !liveSession.current || liveDone.current) return;
    liveDone.current = true;
    const body = liveBodyRef.current({ status: "finished", winnerSide: winnerIdx, winnerName: winnerIdx === 0 ? nameA : nameB });
    if (body) void fetch("/api/live-match", { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body, keepalive: true }).catch(() => {});
  };

  const submit = async (r: Result) => {
    finishLive(r.winnerIdx); setScoring(false);
    setState("saving"); setErr(null);
    if (savedLabel.current == null) savedLabel.current = night ? (night.startsWith("Deciding") ? "Deciding leg saved" : `${night.replace(/ of \d+$/, "")} saved`) : "Result saved";
    saved.current = { ...saved.current, result: r }; save(fixtureId, saved.current);
    try {
      const legs = r.called ? { legsA: r.legsA ?? null, legsB: r.legsB ?? null } : legsFromDetail(r.detail, r.winnerIdx);
      const sum = summariseMatch(statsRef.current);
      setSummary(sum); setResultFor(r);
      await api.result(id, fixtureId, { winner: r.winnerIdx === 0 ? "a" : "b", ...legs, detail: r.detail, bestOf: saved.current.bestOf, key: saved.current.key,
        ...(() => { const legs = compactLegs((statsRef.current as { legLog?: unknown } | null)?.legLog); return sum || legs ? { stats: { ...(sum ? { summary: sum } : {}), ...(legs ? { legs } : {}) } } : {}; })(),
        ...(choice ? { gameKey: saved.current.gameKey ?? null } : {}),
        ...(saved.current.sets ? { setsBestOf: saved.current.sets, legsPerSet: saved.current.legsPerSet ?? 5 } : {}) });
      clear(fixtureId); setState("saved");
      void qc.invalidateQueries({ queryKey: ["tournament", id] }); void qc.invalidateQueries({ queryKey: ["tournaments"] });
      if (!sum) setTimeout(() => go(`/tournaments/${id}`), 1400);
    } catch (e) { setErr((e as Error).message); setState("error"); }
  };

  // A result saved on a previous visit but not confirmed (signal dropped): send it again (same key, so never twice).
  useEffect(() => { if (saved.current.result && d) void submit(saved.current.result); }, [!!d]); // eslint-disable-line react-hooks/exhaustive-deps

  if (t.isError) return <div className="tn-saving"><div><p className="tn-err">{(t.error as Error).message}</p></div></div>;
  if (!d || !games.data) return <div className="tn-saving"><div>Loading…</div></div>;
  // Players' choice: before each night the two players agree what they're playing.
  if (choice && f && nameA && nameB && (f.status === "ready" || f.tie?.deadRubber) && state === "playing" && !chosenKey) {
    const pool = d.choiceGames ?? [];
    return (
      <div className="tn-saving"><div style={{ width: "min(440px, 100%)" }}>
        <div className="tn-match-banner" style={{ marginBottom: 14 }}><Swords size={11} /> {d.tournament.name} · {label}{night ? ` · ${night}` : ""}</div>
        <h2>{nameA} v {nameB}</h2>
        <p className="tn-note" style={{ margin: "6px 0 14px" }}>What are you two playing {night ? "tonight" : "this match"}? Agree it between you, then tap it.</p>
        {(() => {
          const pick = (k: string) => { saved.current = { ...saved.current, gameKey: k, gameFor: stage }; save(fixtureId, saved.current); setPickedGame(k); };
          const top = pool.filter(g => POPULAR.includes(g.name));
          const rest = pool.filter(g => !POPULAR.includes(g.name));
          return <>
            <div className="tn-gamepick">{top.map(g => <button key={g.key} type="button" className="tn-btn" onClick={() => pick(g.key)}>{g.name}</button>)}</div>
            {rest.length > 0 && (showAll
              ? <div className="tn-gamepick" style={{ marginTop: 8 }}>{rest.map(g => <button key={g.key} type="button" className="tn-btn ghost" onClick={() => pick(g.key)}>{g.name}</button>)}</div>
              : <button className="tn-btn ghost small" style={{ marginTop: 10 }} onClick={() => setShowAll(true)}>More games ({rest.length})</button>)}
          </>;
        })()}
        <button className="tn-btn ghost small" style={{ marginTop: 14 }} onClick={() => go(`/tournaments/${id}`)}>Back</button>
      </div></div>
    );
  }
  if (!f || !gameType || !nameA || !nameB) return <div className="tn-saving"><div><p className="tn-err">This match can't be played.</p><button className="tn-btn ghost" onClick={() => go(`/tournaments/${id}`)}>Back</button></div></div>;
  // Kept from a night that has since been recorded elsewhere (and nothing waiting to send): start afresh.
  if (state === "playing" && !saved.current.result && saved.current.stage && saved.current.stage !== stage) {
    const keep = saved.current.gameFor === stage ? { gameKey: saved.current.gameKey, gameFor: stage } : {};
    clear(fixtureId); saved.current = { key: newKey(), snap: null, recovery: null, ...keep };
  }
  if (f.status !== "ready" && !f.tie?.deadRubber && state === "playing") {
    clear(fixtureId);
    return <div className="tn-saving"><div><h2>{f.status === "completed" ? "Already played" : "Not ready yet"}</h2><p className="tn-note">{f.status === "completed" ? "This match already has a result." : "Both players aren't known yet."}</p>
      <button className="tn-btn ghost" style={{ marginTop: 14 }} onClick={() => go(`/tournaments/${id}`)}>Back to the tournament</button></div></div>;
  }
  if (state === "saved" && summary && resultFor) {
    const w = resultFor.winnerIdx;
    return (
      <div className="tn-saving"><div className="tn-stats">
        <Swords size={24} color="#ffd24a" />
        <h2>{(w === 0 ? nameA : nameB) ?? "Winner"} wins</h2>
        <p className="tn-note" style={{ margin: "4px 0 0" }}>{[resultFor.detail, savedLabel.current].filter(Boolean).join(" · ")}</p>
        <div className="tn-stats-head"><b className={w === 0 ? "w" : ""}>{nameA}</b><span /><b className={w === 1 ? "w" : ""}>{nameB}</b></div>
        {summary.rows.map(r => { const l = leader(r); return (
          <div className="tn-stats-row" key={r.label}><strong className={l === "a" ? "lead" : ""}>{r.a}</strong><span>{r.label}</span><strong className={l === "b" ? "lead" : ""}>{r.b}</strong></div>
        ); })}
        <button type="button" className="tn-btn" style={{ marginTop: 18, width: "100%" }} onClick={() => go(`/tournaments/${id}`)}>Back to the draw</button>
      </div></div>
    );
  }
  if (state !== "playing") return (
    <div className="tn-saving"><div>
      <Swords size={28} color="#ffd24a" />
      <h2>{state === "saved" ? savedLabel.current ?? "Result saved" : state === "error" ? "Couldn't save" : "Saving…"}</h2>
      {err && <p className="tn-err" style={{ marginTop: 10 }}>{err}</p>}
      {state === "error" && <div className="tn-actions" style={{ justifyContent: "center" }}>
        <button className="tn-btn" onClick={() => saved.current.result && void submit(saved.current.result)}>Try again</button>
        <button className="tn-btn ghost" onClick={() => go(`/tournaments/${id}`)}>Back</button></div>}
    </div></div>
  );

  const x01 = gameType.engine === "X01";
  // Legs and sets work on 501/301-type games and Cricket.
  const lengthy = x01 || gameType.engine === "Cricket";
  const chooseLength = lengthy && f.stage === "knockout" && !isDecider;
  if (state === "playing" && saved.current.stage !== stage) {
    if (chooseLength && picking == null && !saved.current.bestOf && !saved.current.sets) {
      const usual = d.tournament.settings.legs ?? 1;
      const head = (
        <>
          <div className="tn-match-banner" style={{ marginBottom: 14 }}><Swords size={11} /> {d.tournament.name} · {label}</div>
          <h2>{nameA} v {nameB}</h2>
          <p className="tn-note" style={{ margin: "6px 0 12px" }}>{night ? `${night}. ` : ""}{choice ? `${gameType.name}. ` : ""}How long tonight?</p>
          <div className="tn-seg" style={{ marginBottom: 12 }}>
            <button type="button" className={unit === "legs" ? "on" : ""} onClick={() => setUnit("legs")}>Legs</button>
            <button type="button" className={unit === "sets" ? "on" : ""} onClick={() => setUnit("sets")}>Sets</button>
          </div>
        </>
      );
      return (
        <div className="tn-saving"><div style={{ width: "min(420px, 100%)" }}>
          {head}
          {unit === "legs" ? (
            <div className="tn-length">
              {FIRST_TO.map(n => (
                <button key={n} type="button" className={`tn-btn${n * 2 - 1 === usual ? "" : " ghost"}`} onClick={() => setPicking(n * 2 - 1)}>
                  {n === 1 ? "1 leg" : `First to ${n}`}
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="tn-note" style={{ textAlign: "left", marginBottom: 6 }}>Sets</div>
              <div className="tn-length five">
                {SETS_TO.map(n => <button key={n} type="button" className={`tn-btn${setsPick === n ? "" : " ghost"}`} onClick={() => setSetsPick(n)}>{n === 1 ? "1 set" : `First to ${n}`}</button>)}
              </div>
              <div className="tn-note" style={{ textAlign: "left", margin: "12px 0 6px" }}>Legs in each set</div>
              <div className="tn-length five">
                {SETS_TO.map(n => <button key={n} type="button" className={`tn-btn${legsSetPick === n ? "" : " ghost"}`} onClick={() => setLegsSetPick(n)}>{n === 1 ? "1 leg" : `First to ${n}`}</button>)}
              </div>
              <button type="button" className="tn-btn" style={{ marginTop: 16, width: "100%" }} onClick={() => {
                saved.current = { ...saved.current, stage, bestOf: undefined, sets: setsPick * 2 - 1, legsPerSet: legsSetPick * 2 - 1 };
                save(fixtureId, saved.current); setPicking(-1);
              }}>Play {setsLabel(setsPick * 2 - 1, legsSetPick * 2 - 1).toLowerCase()}</button>
            </>
          )}
          <button className="tn-btn ghost small" style={{ marginTop: 14 }} onClick={() => go(`/tournaments/${id}`)}>Back</button>
        </div></div>
      );
    }
    if (!saved.current.sets || saved.current.stage !== stage) {
      saved.current = { ...saved.current, stage, sets: undefined, legsPerSet: undefined,
        bestOf: !lengthy ? undefined : isDecider ? 1 : chooseLength ? (picking && picking > 0 ? picking : saved.current.bestOf) : x01 ? d.tournament.settings.legs ?? 1 : undefined };
    }
    save(fixtureId, saved.current);
  }
  const bestOf = saved.current.bestOf;
  const sets = saved.current.sets, legsPerSet = saved.current.legsPerSet ?? 5;
  if (callOn && resumeAsked && lengthy && !resumeSkipped && !saved.current.resume && !saved.current.recovery) {
    const setPlay = !!sets;
    const setsToWin = setPlay ? Math.ceil(sets / 2) : 0, legsToWin = setPlay ? Math.ceil(legsPerSet / 2) : Math.ceil((bestOf ?? 1) / 2);
    const problem = resumeProblem(setPlay, rs.sets, rs.legs, setsToWin, legsToWin);
    const step = (k: "sets" | "legs", i: 0 | 1, by: number) => setRs(v => { const n = [...v[k]] as [number, number]; n[i] = Math.max(0, n[i] + by); return { ...v, [k]: n }; });
    const names = [nameA, nameB];
    return (
      <div className="tn-saving"><div className="tn-resume" style={{ width: "min(420px, 100%)" }}>
        <div className="tn-match-banner" style={{ marginBottom: 14 }}><Swords size={11} /> {d.tournament.name} · {label}</div>
        <h2>Resume match</h2>
        <p className="tn-note" style={{ margin: "6px 0 12px" }}>Already started off the scorer? Put in the score so far and carry on from the start of the next leg. {setPlay ? setsLabel(sets, legsPerSet) : bestOf ? lengthLabel(bestOf).replace(/^./, c => c.toUpperCase()) : ""}.</p>
        <div className="tn-resume-grid">
          <span />{names.map(n => <b key={n}>{n}</b>)}
          {(setPlay ? (["sets", "legs"] as const) : (["legs"] as const)).map(k => (
            <div key={k} style={{ display: "contents" }}>
              <em>{k === "sets" ? "Sets" : setPlay ? "Legs this set" : "Legs"}</em>
              {([0, 1] as const).map(i => (
                <div key={i} className="tn-stepper">
                  <button type="button" aria-label={`${names[i]} ${k} down`} onClick={() => step(k, i, -1)}>−</button>
                  <strong>{rs[k][i]}</strong>
                  <button type="button" aria-label={`${names[i]} ${k} up`} onClick={() => step(k, i, 1)}>+</button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="tn-note" style={{ textAlign: "left", margin: "14px 0 6px" }}>Who throws first in the next leg?</div>
        <div className="tn-seg">{([0, 1] as const).map(i => <button key={i} type="button" className={rs.starter === i ? "on" : ""} onClick={() => setRs(v => ({ ...v, starter: i }))}>{names[i]}</button>)}</div>
        {problem && <p className="tn-err" style={{ marginTop: 10 }}>{problem}</p>}
        <button type="button" className="tn-btn" style={{ marginTop: 16, width: "100%" }} disabled={!!problem || rs.starter == null} onClick={() => {
          saved.current = { ...saved.current, resume: { sets: setPlay ? rs.sets : [0, 0], legs: rs.legs, starter: rs.starter! } }; save(fixtureId, saved.current); setResumeSkipped(true);
        }}>Carry on from here</button>
        <p className="tn-note small" style={{ marginTop: 10 }}>Only darts thrown from here on count towards stats.</p>
        <button className="tn-btn ghost small" style={{ marginTop: 8 }} onClick={() => setResumeSkipped(true)}>Start from 0–0 instead</button>
      </div></div>
    );
  }
  const resume = saved.current.resume;
  const banner = <div className="tn-match-banner"><Swords size={11} style={{ flexShrink: 0 }} /><span className="tn-mb-text">{d.tournament.name} · {label}{night ? ` · ${night}` : ""}{choice ? ` · ${gameType.name}` : ""}{sets ? ` · ${setsLabel(sets, legsPerSet)}` : lengthy && bestOf ? ` · ${lengthLabel(bestOf)}` : ""}</span>
    {callOn && <button type="button" className="tn-callit-btn" onClick={() => setCalling(standingOf(callItRef.current?.peek() ?? null))}><Flag size={11} />Call it here</button>}</div>;
  const callIt = (winnerIdx: 0 | 1) => {
    if (!calling) return;
    const r = callResult(calling, winnerIdx);
    callItRef.current?.finish(); // the darts so far go to the stats and Shadow, as at the end of a match
    setCalling(null);
    window.setTimeout(() => void submit({ winnerIdx, called: true, ...r }), 50);
  };
  const names2 = [nameA, nameB] as const;
  const callSheet = calling && (
    <div className="tn-callit" role="dialog" aria-modal="true" aria-label="Call it here">
      <div className="tn-callit-card">
        <Flag size={22} color="#ffd24a" />
        <h2>Call it here?</h2>
        {calling.unit && <p className="tn-callit-score"><b className={calling.leader === 0 ? "w" : ""}>{nameA}</b><span>{calling.a}–{calling.b}</span><b className={calling.leader === 1 ? "w" : ""}>{nameB}</b><em>{calling.unit}</em></p>}
        {calling.leader != null ? <>
          <p className="tn-note">{names2[calling.leader]} is ahead, so wins with the score as it stands.</p>
          <button type="button" className="tn-btn" onClick={() => callIt(calling.leader!)}>Call it: {names2[calling.leader]} wins</button>
        </> : <>
          <p className="tn-note">{calling.unit ? "It's level." : "This game has no legs to go on."} Who takes it? Agree it between you.</p>
          <div className="tn-callit-pick">{[0, 1].map(i => <button key={i} type="button" className="tn-btn" onClick={() => callIt(i as 0 | 1)}>{names2[i]}</button>)}</div>
        </>}
        <p className="tn-note small">The darts thrown so far still count towards both players' stats.</p>
        <button type="button" className="tn-btn ghost" onClick={() => setCalling(null)}>Keep playing</button>
      </div>
    </div>
  );
  return (
    <>{callSheet}<SnapStateProvider initial={saved.current.snap as never} onChange={(v: unknown) => { saved.current = { ...saved.current, snap: v as Record<string, unknown> }; save(fixtureId, saved.current); }}>
      <GameScorer
        p1Name={nameA} p2Name={nameB} gameType={gameType}
        legs={lengthy && !sets ? bestOf ?? 1 : undefined}
        setsToWin={sets ?? 0} legsToWinSet={sets ? legsPerSet : undefined}
        bullUp={d.tournament.settings.bullUp !== false}
        topBanner={banner}
        initialRecovery={saved.current.recovery}
        onRecoveryState={(r: ScorerRecoveryState) => { saved.current = { ...saved.current, recovery: r }; save(fixtureId, saved.current); }}
        onLiveState={(s: LiveScoreState) => { liveScore.current = s; if (!scoring) setScoring(true); }}
        onPracticeStats={(s: PracticeStats) => { statsRef.current = s; }}
        // Every night counts towards both players' Shadow (Graeme, 21 Dec 2026); admin can remove one.
        callItRef={callItRef}
        {...(resume ? { resumeFrom: resume, firstThrower: firstThrowerFor(resume.starter, !!sets, resume.sets, resume.legs) } : {})}
        shadowFeed={{ source: "tournament", ref: `tournament:${saved.current.key}:${stage}`,
          playerIds: [d.entries.find(e => e.id === f.sideA)?.playerId ?? null, d.entries.find(e => e.id === f.sideB)?.playerId ?? null] }}
        // The scorer sends its stats straight after the win, so give it a moment before saving.
        onWin={(r: GameResult) => { window.setTimeout(() => void submit({ winnerIdx: (r.winnerIdx === 1 ? 1 : 0), detail: r.detail }), 50); }}
        onAbandon={() => { if (confirm("Leave this match? Nothing is saved to the tournament.")) { clear(fixtureId); go(`/tournaments/${id}`); } }}
      />
    </SnapStateProvider></>
  );
}
