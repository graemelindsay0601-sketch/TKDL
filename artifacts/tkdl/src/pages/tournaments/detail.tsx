// One tournament: groups (tables + fixtures) and the knockout bracket. Ready matches can be played
// on the scorer; admins can make the draw, enter or clear a result, and delete.
import { useFeature } from "@/lib/useFeature";
import { useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, ChevronRight, Crown, Play, Swords } from "lucide-react";
import { PageHero, PmCard, Chapter } from "@/components/premium/Premium";
import { useAuth } from "@/context/auth";
import { api, formatLabel, isInMatch, lengthLabel, newKey, nightLabel, roundName, setsLabel, PLAYERS_CHOICE, type Fixture, type TournamentDetail } from "@/features/tournaments/api";
import { LiveTie } from "@/features/tournaments/LiveTie";
import { NightView, NightViewCtx, useOpenNight, type NightPick } from "@/features/tournaments/NightView";
import { TournamentStats } from "@/features/tournaments/TournamentStats";
import "./tournaments.css";

export default function TournamentPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [, go] = useLocation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["tournament", id], queryFn: () => api.get(id), staleTime: 15_000,
    // While it's running, check every 30 s (an unchanged tournament costs a near-empty 304).
    refetchInterval: d => (d.state.data?.tournament.lifecycle === "in_progress" ? 30_000 : false) });
  const [tab, setTab] = useState<"groups" | "knockout" | null>(null);
  const [entering, setEntering] = useState<Fixture | null>(null);
  const [viewing, setViewing] = useState<NightPick | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["tournament", id] }); void qc.invalidateQueries({ queryKey: ["tournaments"] }); };
  const act = async (fn: () => Promise<unknown>) => { setErr(null); setBusy(true); try { await fn(); refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };

  const d = q.data;
  const admin = !!d?.canManage;
  const names = useMemo(() => new Map((d?.entries ?? []).map(e => [e.id, e])), [d]);
  if (q.isError) return <div className="tn-page"><p className="tn-err">{(q.error as Error).message}</p></div>;
  if (!d) return <div className="tn-empty">Loading…</div>;
  const t = d.tournament;
  const hasGroups = t.format === "groups_then_knockout";
  const groupDone = d.fixtures.filter(f => f.stage === "group").every(f => f.status === "completed");
  const view = tab ?? (hasGroups && !groupDone ? "groups" : "knockout");
  const champion = t.championEntryId ? names.get(t.championEntryId) : null;

  return (
    <NightViewCtx.Provider value={setViewing}>
    <div className="tn-page">
      <Link href="/tournaments" className="tn-note" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><ArrowLeft size={13} /> Tournaments</Link>
      <PageHero kicker={t.lifecycle === "in_progress" ? "Live tournament" : t.lifecycle === "completed" ? "Finished" : "Draft"}
        icon={<Swords className="w-3.5 h-3.5" />} title={t.name} gold>
        <div className="tn-meta">
          <span>{t.playersChoice ? "Players' choice each night" : t.gameName}{t.settings.legs && (t.playersChoice || t.engine === "X01") ? ` · ${t.playersChoice ? "X01 " : ""}usually ${lengthLabel(t.settings.legs)}` : ""}</span>
          <span>{formatLabel(t)}</span>
          {(t.settings.nightsPerTie ?? 1) > 1 && <span>Ties over {t.settings.nightsPerTie} nights</span>}
          {(t.settings.finalNights ?? 1) > 1 && <span>Final over {t.settings.finalNights} nights</span>}
          <span>{d.entries.length} players</span>
        </div>
        {admin && t.lifecycle === "draft" && (
          <div className="tn-actions">
            <button className="tn-btn" disabled={busy} onClick={() => void act(() => api.start(id))}>Make the draw</button>
            <button className="tn-btn danger" disabled={busy} onClick={() => { if (confirm(`Delete ${t.name}? This can't be undone.`)) void act(async () => { await api.remove(id); go("/tournaments"); }); }}>Delete</button>
          </div>
        )}
        {admin && t.lifecycle !== "completed" && <GameSwitch id={id} current={t.gameTypeKey} busy={busy} onSet={k => act(() => api.setGame(id, k))} />}
        {admin && t.lifecycle !== "draft" && (
          <div className="tn-actions">
            <button className="tn-btn danger small" disabled={busy} onClick={() => { if (confirm(`Delete ${t.name} and all its results? This can't be undone.`)) void act(async () => { await api.remove(id); go("/tournaments"); }); }}>Delete tournament</button>
          </div>
        )}
      </PageHero>
      {!admin && user?.isAdmin && <p className="tn-note">To manage this tournament, unlock <Link href="/admin" style={{ color: "#ffd24a" }}>Admin</Link> with your PIN first.</p>}
      {err && !entering && <p className="tn-err">{err}</p>}
      {t.lifecycle === "in_progress" && <LiveTie tournamentId={id} onFinished={refresh} />}
      {champion && (
        <div className="tn-champion"><small><Crown size={12} style={{ display: "inline", verticalAlign: -2 }} /> Champion</small><b>{champion.name}</b></div>
      )}

      {t.lifecycle === "draft" ? (
        <PmCard accent="#ffd24a" className="p-4">
          <div style={{ position: "relative", zIndex: 1 }}>
            <p className="tn-note" style={{ marginBottom: 10 }}>Players in seed order. Make the draw to set the groups and bracket.</p>
            <div className="tn-fixtures">
              {d.entries.map(e => <div key={e.id} className="tn-fx" style={{ gridTemplateColumns: "auto 1fr auto" }}>
                <span className="sc" style={{ minWidth: 28 }}>{e.seed}</span><span className="n">{e.name}</span><span className="tn-note">{e.elo}</span></div>)}
            </div>
          </div>
        </PmCard>
      ) : (
        <>
          {hasGroups && (
            <div className="tn-tabs" role="tablist">
              <button className={view === "groups" ? "on" : ""} onClick={() => setTab("groups")}>Groups</button>
              <button className={view === "knockout" ? "on" : ""} onClick={() => setTab("knockout")}>Knockout</button>
            </div>
          )}
          {view === "groups" && hasGroups ? (
            d.groups.map(g => (
              <section key={g.key}>
                <Chapter title={`Group ${g.key}`} accent="#ffd24a" />
                <PmCard accent="#ffd24a" className="p-3">
                  <div style={{ position: "relative", zIndex: 1, display: "grid", gap: 12 }}>
                    <table className="tn-table">
                      <thead><tr><th>#</th><th>Player</th><th>P</th><th>W</th><th>L</th><th>+/-</th><th>Pts</th></tr></thead>
                      <tbody>
                        {g.standings.map((s, i) => (
                          <tr key={s.entryId} className={`${i < (t.settings.qualifiersPerGroup ?? 0) ? "q" : ""}${i === (t.settings.qualifiersPerGroup ?? 0) ? " tn-qline" : ""}`}>
                            <td>{i + 1}</td><td>{names.get(s.entryId)?.name}</td><td>{s.played}</td><td>{s.won}</td><td>{s.lost}</td>
                            <td>{s.legsFor - s.legsAgainst > 0 ? "+" : ""}{s.legsFor - s.legsAgainst}</td><td className="pts">{s.points}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="tn-note">Top {t.settings.qualifiersPerGroup} go through. 2 points a win; ties split on leg difference, legs won, then the match between them.</p>
                    <div className="tn-fixtures">
                      {d.fixtures.filter(f => f.stage === "group" && f.groupKey === g.key).map(f => (
                        <FixtureRow key={f.id} f={f} d={d} admin={admin} busy={busy} onEnter={() => { setErr(null); setEntering(f); }}
                          onReset={() => void act(() => api.reset(id, f.id))} />
                      ))}
                    </div>
                  </div>
                </PmCard>
              </section>
            ))
          ) : (
            <Bracket d={d} admin={admin} busy={busy} onEnter={f => { setErr(null); setEntering(f); }} onReset={f => void act(() => api.reset(id, f.id))} waiting={hasGroups && !groupDone} />
          )}
        </>
      )}
      {entering && <EnterResult d={d} f={entering} busy={busy} err={err} onClose={() => { setErr(null); setEntering(null); }}
        onSave={(winner, legsA, legsB, gameKey, sets) => act(async () => {
          const expectNight = entering.tie?.next ? { kind: entering.tie.next, number: entering.tie.nextNight } : null;
          const extra = sets ? { setsBestOf: sets.setsBestOf, legsPerSet: sets.legsPerSet, ...(sets.setScores ? { setScores: sets.setScores, detail: sets.detail } : {}) } : {};
          // Admins keep their own route; the two players use theirs. If it's refused (the other player got there first), refresh so the page behind shows what's saved.
          try { await (admin ? api.adminResult : api.playerResult)(id, entering.id, { winner, legsA, legsB, key: newKey(), gameKey, expectNight, ...extra }); }
          catch (e) { refresh(); throw e; }
          setEntering(null);
        })} />}
      {t.settings.trophyName && t.lifecycle !== "draft" && <p className="tn-note" style={{ textAlign: "center" }}>The winner takes the <b style={{ color: "#ffd24a" }}>{t.settings.trophyName}</b>, shown on their profile.</p>}
      {t.lifecycle === "completed" ? <TournamentStats d={d} /> : t.lifecycle === "in_progress" && <TournamentStats d={d} sofar />}
      {viewing && <NightView tournamentId={id} pick={viewing} onClose={() => setViewing(null)} />}
    </div>
    </NightViewCtx.Provider>
  );
}

function nameOf(d: TournamentDetail, entryId: string | null) {
  return entryId ? d.entries.find(e => e.id === entryId)?.name ?? "?" : null;
}

function FixtureRow({ f, d, admin, busy, onEnter, onReset }: { f: Fixture; d: TournamentDetail; admin: boolean; busy: boolean; onEnter: () => void; onReset: () => void }) {
  const done = f.status === "completed";
  return (
    <div className="tn-fx">
      <span className={`n${f.winner && f.winner === f.sideA ? " w" : ""}`}>{nameOf(d, f.sideA) ?? "TBC"}</span>
      <span className={`sc${done ? "" : " vs"}`}>{done ? `${f.legsA ?? ""}–${f.legsB ?? ""}` : "v"}</span>
      <span className={`n r${f.winner && f.winner === f.sideB ? " w" : ""}`}>{nameOf(d, f.sideB) ?? "TBC"}</span>
      <MatchActions f={f} d={d} admin={admin} busy={busy} onEnter={onEnter} onReset={onReset} />
      {done && f.nights <= 1 && <div className="tn-fx-foot"><span /><SeeMatch f={f} d={d} /></div>}
    </div>
  );
}

/** One-night match: look back at it (sets, legs, stats). */
function SeeMatch({ f, d }: { f: Fixture; d: TournamentDetail }) {
  const openNight = useOpenNight();
  return <button type="button" className="tn-see" onClick={() => openNight({ fixtureId: f.id, title: `${nameOf(d, f.sideA)} v ${nameOf(d, f.sideB)}`, nameA: nameOf(d, f.sideA) ?? "?", nameB: nameOf(d, f.sideB) ?? "?" })}>See match <ChevronRight size={12} /></button>;
}

/** Where a tie over several nights stands, in words. */
function tieStatus(f: Fixture, d: TournamentDetail): string {
  const a = f.legsA ?? 0, b = f.legsB ?? 0;
  if (f.status === "completed") return f.detail ?? "Decided";
  if (!f.tie?.played.length) return `Over ${f.nights} nights`;
  if (f.tie.next === "decider") return `Level ${a}–${b} on nights`;
  if (a === b) return `Level ${a}–${b} after ${a + b} night${a + b === 1 ? "" : "s"}`;
  return `${nameOf(d, a > b ? f.sideA : f.sideB)} leads ${Math.max(a, b)}–${Math.min(a, b)} on nights`;
}

function MatchActions({ f, d, admin, busy, onEnter, onReset }: { f: Fixture; d: TournamentDetail; admin: boolean; busy: boolean; onEnter: () => void; onReset: () => void }) {
  // The two players can type in their own score when logged in; clearing one stays with the admin.
  const { user } = useAuth();
  const canEnter = admin || isInMatch(d, f, user?.playerId);
  const resumeOn = useFeature("tournament_call_it");
  // A decided tie with nights left: they can still be played, for the stats only.
  const rubber = !!f.tie?.deadRubber && d.tournament.lifecycle !== "cancelled";
  const ready = (f.status === "ready" && d.tournament.lifecycle === "in_progress") || rubber;
  const done = f.status === "completed";
  const multi = f.nights > 1;
  const canClear = admin && (done || (multi && !!f.tie?.played.length));
  if (!ready && !canClear) return null;
  const next = nightLabel(f);
  return (
    <div className="tn-fx-foot">
      <small>{multi ? tieStatus(f, d) : done ? (f.source === "admin" ? "Entered by admin" : f.source === "players" ? "Score entered by the players" : "Played on the scorer") : "Ready to play"}</small>
      <span style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {ready && <Link href={`/tournaments/${d.tournament.id}/play/${f.id}`} className={`tn-btn small${rubber ? " ghost" : ""}`}><Play size={12} /> {rubber ? `Play night ${f.tie!.nextNight} (for stats)` : next ? `Play ${next.replace(/^Night/, "night").replace(/^Deciding/, "the deciding")}` : "Play"}</Link>}
        {ready && !rubber && resumeOn && <Link href={`/tournaments/${d.tournament.id}/play/${f.id}?resume=1`} className="tn-btn ghost small">Resume match</Link>}
        {ready && !rubber && canEnter && <button className="tn-btn ghost small" disabled={busy} onClick={onEnter}>Enter score</button>}
        {canClear && <button className="tn-btn ghost small" disabled={busy} onClick={() => { if (confirm(multi ? "Clear the last night played?" : "Clear this result so it can be played again?")) onReset(); }}>{multi ? "Clear last night" : "Clear result"}</button>}
      </span>
    </div>
  );
}

function NightList({ f, d }: { f: Fixture; d: TournamentDetail }) {
  const openNight = useOpenNight();
  if (!f.tie?.played.length) return null;
  const n0 = f.tie.played.length;
  // Folded away by default (Graeme, 27 Dec 2026): the tie score is on the card already; open it to see each night.
  return (
    <details className="tn-nl">
      <summary><span>{n0} night{n0 === 1 ? "" : "s"} played</span><ChevronDown size={14} /></summary>
      <div className="tn-nl-list">
        {f.tie.played.map(n => {
          const score = n.legsA != null && n.legsB != null ? (n.winner === f.sideA ? `${n.legsA}–${n.legsB}` : `${n.legsB}–${n.legsA}`) : null;
          const fmt = n.setsBestOf ? setsLabel(n.setsBestOf, n.legsPerSet ?? 5) : n.bestOf && n.kind !== "decider" ? lengthLabel(n.bestOf) : "";
          // Each part kept whole on one line ("first to 2" never splits); the length reads on from the game name.
          const parts = [n.gameName, n.gameName ? fmt.replace(/^F/, "f") : fmt].filter(Boolean) as string[];
          return (
            <button type="button" key={`${n.kind}${n.number}`} aria-label={`See ${n.kind === "decider" ? "the decider" : `night ${n.number}`}`}
              onClick={() => openNight({ fixtureId: f.id, kind: n.kind, number: n.number, title: `${n.kind === "decider" ? "Decider" : `Night ${n.number}`} · ${nameOf(d, f.sideA)} v ${nameOf(d, f.sideB)}`, nameA: nameOf(d, f.sideA) ?? "?", nameB: nameOf(d, f.sideB) ?? "?" })}>
              <i>{n.kind === "decider" ? "D" : n.number}</i>
              <span className="w"><b>{nameOf(d, n.winner)}</b>{score && <em>{score}</em>}</span>
              <ChevronRight size={14} />
              {parts.length > 0 && <small>{parts.map((t, k) => <span key={k}>{k ? " · " : ""}{t.split(", ").map((x, m, all) => <span key={m}>{m ? " " : ""}<span className="nw">{x}{m < all.length - 1 ? "," : ""}</span></span>)}</span>)}</small>}
            </button>
          );
        })}
      </div>
    </details>
  );
}

function Bracket({ d, admin, busy, onEnter, onReset, waiting }: { d: TournamentDetail; admin: boolean; busy: boolean; onEnter: (f: Fixture) => void; onReset: (f: Fixture) => void; waiting: boolean }) {
  const ko = d.fixtures.filter(f => f.stage === "knockout");
  const rounds = Math.max(0, ...ko.map(f => f.round ?? 0));
  // Seeds mean something only in a seeded draw (not your own pairings, and not after groups).
  const seed = (id: string | null) => (id && d.tournament.format === "single_elimination" && d.tournament.settings.pairing !== "own" ? d.entries.find(e => e.id === id)?.seed : null);
  return (
    <section>
      <Chapter title="Knockout" accent="#ffd24a" aside={waiting ? <span className="tn-note">Fills in when the groups finish</span> : undefined} />
      <div className="tn-bracket">
        {Array.from({ length: rounds }, (_, i) => i + 1).map(r => (
          <div key={r} className="tn-round">
            <h4>{roundName(r, rounds)}</h4>
            <div className="tn-round-body">
              {ko.filter(f => f.round === r).map(f => {
                const side = (entry: string | null, legs: number | null) => {
                  const name = nameOf(d, entry);
                  const bye = f.status === "bye" && !entry;
                  return (
                    <div className={`tn-side${f.winner && f.winner === entry ? " w" : ""}${!name ? " tbd" : ""}`}>
                      <span>{seed(entry) ? <span className="seed">{seed(entry)}</span> : null}{name ?? (bye ? "Bye" : "TBC")}</span>
                      {(f.status === "completed" || (f.nights > 1 && legs != null)) && <em>{legs ?? ""}</em>}
                    </div>
                  );
                };
                return (
                  <div key={f.id} className={`tn-tie${f.status === "ready" ? " ready" : ""}${r === rounds ? " final" : ""}`}>
                    {side(f.sideA, f.legsA)}
                    {side(f.sideB, f.legsB)}
                    <NightList f={f} d={d} />
                    {(f.status === "ready" || f.tie?.deadRubber || (admin && f.status === "completed")) && d.tournament.lifecycle !== "draft" && (
                      <div className="tn-tie-foot"><MatchActions f={f} d={d} admin={admin} busy={busy} onEnter={() => onEnter(f)} onReset={() => onReset(f)} /></div>
                    )}
                    {f.nights > 1 && f.status === "completed" && !admin && !f.tie?.deadRubber && <div className="tn-tie-foot"><small className="tn-note">{f.detail}</small></div>}
                    {f.nights <= 1 && f.gameName && d.tournament.playersChoice && <div className="tn-tie-foot"><small className="tn-note">Played as {f.gameName}</small></div>}
                    {f.nights <= 1 && f.status === "completed" && f.sideA && f.sideB && <div className="tn-tie-foot"><SeeMatch f={f} d={d} /></div>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

type SetsPlayed = { setsBestOf: number; legsPerSet: number; setScores?: [number, number][]; detail?: string };
function EnterResult({ d, f, busy, err, onClose, onSave }: { d: TournamentDetail; f: Fixture; busy: boolean; err: string | null; onClose: () => void; onSave: (w: "a" | "b", a: number | null, b: number | null, gameKey: string | null, sets: SetsPlayed | null) => void }) {
  const [winner, setWinner] = useState<"a" | "b" | null>(null);
  const [game, setGame] = useState("");
  const [a, setA] = useState(""); const [b, setB] = useState("");
  // Set play (Graeme, 28 Dec 2026): the score is in sets, and how long the match was.
  const [unit, setUnit] = useState<"legs" | "sets">("legs");
  const [setsTo, setSetsTo] = useState(3); const [legsTo, setLegsTo] = useState(3);
  const legs = (s: string) => (s.trim() === "" ? null : Number(s));
  // Sets are entered one by one with their leg score (Graeme: "Richard won 3 sets 3–2, Sean won 2 sets 3–2").
  const [rows, setRows] = useState<{ a: string; b: string }[]>([{ a: "", b: "" }]);
  const setRow = (i: number, k: "a" | "b", v: string) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v.replace(/\D/g, "").slice(0, 1) } : r)));
  const parsed = rows.map(r => [legs(r.a), legs(r.b)] as const);
  const filled = parsed.filter(([x, y]) => x != null && y != null) as [number, number][];
  const rowBad = parsed.some(([x, y]) => (x == null) !== (y == null))
    || filled.some(([x, y]) => Math.max(x, y) !== legsTo || Math.min(x, y) >= legsTo);
  const tA = filled.filter(([x, y]) => x > y).length, tB = filled.filter(([x, y]) => y > x).length;
  const setsMode = unit === "sets";
  const autoWinner: "a" | "b" | null = setsMode && tA !== tB ? (tA > tB ? "a" : "b") : null;
  const w = autoWinner ?? winner;
  const na = setsMode ? (filled.length && tA !== tB ? tA : null) : legs(a);
  const nb = setsMode ? (filled.length && tA !== tB ? tB : null) : legs(b);
  const wrongWay = !setsMode && w && na != null && nb != null && (w === "a" ? na <= nb : nb <= na);
  const tooMany = setsMode && (tA > setsTo || tB > setsTo || (filled.length > 0 && filled.length > tA + tB));
  const word = setsMode ? "sets" : "legs";
  const nA = nameOf(d, f.sideA), nB = nameOf(d, f.sideB);
  const setDetail = () => `${Math.max(tA, tB)}–${Math.min(tA, tB)} in sets: ${filled.map(([x, y]) => x > y ? `${nA} ${x}–${y}` : `${nB} ${y}–${x}`).join(", ")}`;
  return (
    <div className="tn-modal" onClick={onClose}>
      <div className="tn-sheet" onClick={e => e.stopPropagation()}>
        <h3>Enter score{nightLabel(f) ? ` · ${nightLabel(f)}` : ""}</h3>
        <p className="tn-note">For a {f.nights > 1 ? "night" : "match"} played without the scorer, or one called early. The score is optional{f.stage === "group" ? " but helps the group tables" : ""}.</p>
        <div className="tn-seg">
          <button type="button" className={w === "a" ? "on" : ""} onClick={() => setWinner("a")} disabled={!!autoWinner}>{nameOf(d, f.sideA)} won</button>
          <button type="button" className={w === "b" ? "on" : ""} onClick={() => setWinner("b")} disabled={!!autoWinner}>{nameOf(d, f.sideB)} won</button>
        </div>
        <div className="tn-seg">
          <button type="button" className={unit === "legs" ? "on" : ""} onClick={() => setUnit("legs")}>Legs</button>
          <button type="button" className={unit === "sets" ? "on" : ""} onClick={() => setUnit("sets")}>Sets</button>
        </div>
        {unit === "sets" && <>
          <div className="tn-note" style={{ textAlign: "left" }}>Match was</div>
          <div className="tn-length five">
            {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" className={`tn-btn${setsTo === n ? "" : " ghost"}`} onClick={() => setSetsTo(n)}>{n === 1 ? "1 set" : `First to ${n}`}</button>)}
          </div>
          <div className="tn-note" style={{ textAlign: "left" }}>Legs in each set</div>
          <div className="tn-length five">
            {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" className={`tn-btn${legsTo === n ? "" : " ghost"}`} onClick={() => setLegsTo(n)}>{n === 1 ? "1 leg" : `First to ${n}`}</button>)}
          </div>
        </>}
        {setsMode ? (
          <div className="tn-setrows">
            <div className="tn-setrow head"><span /><b>{nA}</b><span /><b>{nB}</b></div>
            {rows.map((r, i) => (
              <div className="tn-setrow" key={i}>
                <em>Set {i + 1}</em>
                <input className="tn-input" inputMode="numeric" aria-label={`Set ${i + 1} ${nA} legs`} value={r.a} onChange={e => setRow(i, "a", e.target.value)} />
                <span className="tn-note">–</span>
                <input className="tn-input" inputMode="numeric" aria-label={`Set ${i + 1} ${nB} legs`} value={r.b} onChange={e => setRow(i, "b", e.target.value)} />
              </div>
            ))}
            <div className="tn-actions" style={{ marginTop: 0, justifyContent: "flex-start" }}>
              {rows.length < 9 && <button type="button" className="tn-btn ghost small" onClick={() => setRows(rs => [...rs, { a: "", b: "" }])}>+ Add set</button>}
              {rows.length > 1 && <button type="button" className="tn-btn ghost small" onClick={() => setRows(rs => rs.slice(0, -1))}>Remove last set</button>}
            </div>
            {filled.length > 0 && <p className="tn-setsum">{nA} <b>{tA}</b> – <b>{tB}</b> {nB} <small>in sets</small></p>}
            {rowBad && <p className="tn-err" style={{ margin: 0 }}>Each set needs a leg score where one player reached {legsTo}, e.g. {legsTo}–{Math.max(0, legsTo - 1)}.</p>}
            {tooMany && !rowBad && <p className="tn-err" style={{ margin: 0 }}>That's more sets than first to {setsTo} allows.</p>}
          </div>
        ) : (
          <div className="tn-legs">
          <label>{nameOf(d, f.sideA)} {word}<input className="tn-input" inputMode="numeric" value={a} onChange={e => setA(e.target.value.replace(/\D/g, ""))} /></label>
          <span className="tn-note">–</span>
          <label>{nameOf(d, f.sideB)} {word}<input className="tn-input" inputMode="numeric" value={b} onChange={e => setB(e.target.value.replace(/\D/g, ""))} /></label>
        </div>
        )}
        {d.tournament.playersChoice && (
          <label className="tn-field"><span>What they played</span>
            <select className="tn-select" value={game} onChange={e => setGame(e.target.value)}>
              <option value="">Not sure</option>
              {(d.choiceGames ?? []).map(g => <option key={g.key} value={g.key}>{g.name}</option>)}
            </select>
          </label>
        )}
        {err && <p className="tn-err" role="alert">{err}</p>}
        {wrongWay && <p className="tn-err" style={{ margin: 0 }}>The winner needs more {word} than the loser. If it was called level, leave the score blank.</p>}
        <div className="tn-actions" style={{ marginTop: 0 }}>
          <button className="tn-btn" disabled={!w || busy || !!wrongWay || (setsMode && (rowBad || tooMany))} onClick={() => w && onSave(w, na, nb, game || null, setsMode
            ? { setsBestOf: setsTo * 2 - 1, legsPerSet: legsTo * 2 - 1, ...(filled.length ? { setScores: filled, detail: setDetail() } : {}) } : null)}>Save result</button>
          <button className="tn-btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

/** Admin: change the game, even mid-tournament. Players' choice = they agree the game before each match or night. */
function GameSwitch({ id, current, busy, onSet }: { id: string; current: string; busy: boolean; onSet: (key: string) => void }) {
  const q = useQuery({ queryKey: ["tournament-formats"], queryFn: () => api.formats(), staleTime: 300_000 });
  const opts = (q.data?.formats ?? []).filter(f => f.eligible);
  return (
    <label className="tn-field" style={{ marginTop: 12 }}><span>Game</span>
      <select className="tn-select" value={current} disabled={busy || !q.data} onChange={e => {
        const k = e.target.value;
        const label = k === PLAYERS_CHOICE ? "Players' choice (they pick the game before each match or night)" : opts.find(o => o.key === k)?.name ?? k;
        if (confirm(`Change the game to ${label}? Results already played keep the game they were played as.`)) onSet(k);
      }}>
        <option value={PLAYERS_CHOICE}>Players' choice each night</option>
        {opts.map(o => <option key={o.key} value={o.key}>{o.name}</option>)}
        {!opts.some(o => o.key === current) && current !== PLAYERS_CHOICE && <option value={current}>{current}</option>}
      </select>
      <small className="tn-note">You can change this any time; games already played stay as they were.</small>
    </label>
  );
}
