// Play a tournament match on the normal scorer. The result goes to the tournament only (not league
// matches, Elo or stats). The match is kept on this device while it's played, so a reload or a
// dropped signal carries on where it was.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Swords } from "lucide-react";
import { GameScorer, type GameResult, type GameTypeOption } from "@/components/game-scorer";
import { SnapStateProvider } from "@/lib/snap-state";
import type { ScorerRecoveryState } from "@/lib/scorer-recovery";
import { api, legsFromDetail, newKey, roundName } from "@/features/tournaments/api";
import "./tournaments.css";

type Saved = { key: string; snap: Record<string, unknown> | null; recovery: ScorerRecoveryState | null; result?: { winnerIdx: 0 | 1; detail?: string } };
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
  const gameType = games.data?.find(g => g.key === d?.tournament.gameTypeKey);
  const nameA = f && d?.entries.find(e => e.id === f.sideA)?.name;
  const nameB = f && d?.entries.find(e => e.id === f.sideB)?.name;
  const rounds = useMemo(() => Math.max(0, ...(d?.fixtures ?? []).filter(x => x.stage === "knockout").map(x => x.round ?? 0)), [d]);
  const label = f ? (f.stage === "group" ? `Group ${f.groupKey}` : roundName(f.round ?? 1, rounds)) : "";

  const submit = async (r: { winnerIdx: 0 | 1; detail?: string }) => {
    setState("saving"); setErr(null);
    saved.current = { ...saved.current, result: r }; save(fixtureId, saved.current);
    try {
      const legs = legsFromDetail(r.detail, r.winnerIdx);
      await api.result(id, fixtureId, { winner: r.winnerIdx === 0 ? "a" : "b", ...legs, detail: r.detail, key: saved.current.key });
      clear(fixtureId); setState("saved");
      void qc.invalidateQueries({ queryKey: ["tournament", id] }); void qc.invalidateQueries({ queryKey: ["tournaments"] });
      setTimeout(() => go(`/tournaments/${id}`), 1400);
    } catch (e) { setErr((e as Error).message); setState("error"); }
  };

  // A result saved on a previous visit but not confirmed (signal dropped): send it again (same key, so never twice).
  useEffect(() => { if (saved.current.result && d) void submit(saved.current.result); }, [!!d]); // eslint-disable-line react-hooks/exhaustive-deps

  if (t.isError) return <div className="tn-saving"><div><p className="tn-err">{(t.error as Error).message}</p></div></div>;
  if (!d || !games.data) return <div className="tn-saving"><div>Loading…</div></div>;
  if (!f || !gameType || !nameA || !nameB) return <div className="tn-saving"><div><p className="tn-err">This match can't be played.</p><button className="tn-btn ghost" onClick={() => go(`/tournaments/${id}`)}>Back</button></div></div>;
  if (f.status !== "ready" && state === "playing") {
    clear(fixtureId);
    return <div className="tn-saving"><div><h2>{f.status === "completed" ? "Already played" : "Not ready yet"}</h2><p className="tn-note">{f.status === "completed" ? "This match already has a result." : "Both players aren't known yet."}</p>
      <button className="tn-btn ghost" style={{ marginTop: 14 }} onClick={() => go(`/tournaments/${id}`)}>Back to the tournament</button></div></div>;
  }
  if (state !== "playing") return (
    <div className="tn-saving"><div>
      <Swords size={28} color="#ffd24a" />
      <h2>{state === "saved" ? "Result saved" : state === "error" ? "Couldn't save" : "Saving…"}</h2>
      {err && <p className="tn-err" style={{ marginTop: 10 }}>{err}</p>}
      {state === "error" && <div className="tn-actions" style={{ justifyContent: "center" }}>
        <button className="tn-btn" onClick={() => saved.current.result && void submit(saved.current.result)}>Try again</button>
        <button className="tn-btn ghost" onClick={() => go(`/tournaments/${id}`)}>Back</button></div>}
    </div></div>
  );

  const banner = <div className="tn-match-banner"><Swords size={11} /> {d.tournament.name} · {label}</div>;
  return (
    <SnapStateProvider initial={saved.current.snap as never} onChange={(v: unknown) => { saved.current = { ...saved.current, snap: v as Record<string, unknown> }; save(fixtureId, saved.current); }}>
      <GameScorer
        p1Name={nameA} p2Name={nameB} gameType={gameType}
        legs={gameType.engine === "X01" ? d.tournament.settings.legs ?? 1 : undefined}
        bullUp={d.tournament.settings.bullUp !== false}
        topBanner={banner}
        initialRecovery={saved.current.recovery}
        onRecoveryState={(r: ScorerRecoveryState) => { saved.current = { ...saved.current, recovery: r }; save(fixtureId, saved.current); }}
        onWin={(r: GameResult) => void submit({ winnerIdx: (r.winnerIdx === 1 ? 1 : 0), detail: r.detail })}
        onAbandon={() => { if (confirm("Leave this match? Nothing is saved to the tournament.")) { clear(fixtureId); go(`/tournaments/${id}`); } }}
      />
    </SnapStateProvider>
  );
}
