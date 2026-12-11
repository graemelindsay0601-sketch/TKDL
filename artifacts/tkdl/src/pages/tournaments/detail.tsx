// One tournament: groups (tables + fixtures) and the knockout bracket. Ready matches can be played
// on the scorer; admins can make the draw, enter or clear a result, and delete.
import { useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Crown, Play, Swords } from "lucide-react";
import { PageHero, PmCard, Chapter } from "@/components/premium/Premium";
import { useAuth } from "@/context/auth";
import { api, formatLabel, newKey, roundName, type Fixture, type TournamentDetail } from "@/features/tournaments/api";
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
    <div className="tn-page">
      <Link href="/tournaments" className="tn-note" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><ArrowLeft size={13} /> Tournaments</Link>
      <PageHero kicker={t.lifecycle === "in_progress" ? "Live tournament" : t.lifecycle === "completed" ? "Finished" : "Draft"}
        icon={<Swords className="w-3.5 h-3.5" />} title={t.name} gold>
        <div className="tn-meta">
          <span>{t.gameName}{t.settings.legs ? ` · ${t.settings.legs === 1 ? "1 leg" : `best of ${t.settings.legs}`}` : ""}</span>
          <span>{formatLabel(t)}</span>
          <span>{d.entries.length} players</span>
        </div>
        {admin && t.lifecycle === "draft" && (
          <div className="tn-actions">
            <button className="tn-btn" disabled={busy} onClick={() => void act(() => api.start(id))}>Make the draw</button>
            <button className="tn-btn danger" disabled={busy} onClick={() => { if (confirm(`Delete ${t.name}? This can't be undone.`)) void act(async () => { await api.remove(id); go("/tournaments"); }); }}>Delete</button>
          </div>
        )}
        {admin && t.lifecycle !== "draft" && (
          <div className="tn-actions">
            <button className="tn-btn danger small" disabled={busy} onClick={() => { if (confirm(`Delete ${t.name} and all its results? This can't be undone.`)) void act(async () => { await api.remove(id); go("/tournaments"); }); }}>Delete tournament</button>
          </div>
        )}
      </PageHero>
      {!admin && user?.isAdmin && <p className="tn-note">To manage this tournament, unlock <Link href="/admin" style={{ color: "#ffd24a" }}>Admin</Link> with your PIN first.</p>}
      {err && <p className="tn-err">{err}</p>}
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
                        <FixtureRow key={f.id} f={f} d={d} admin={admin} busy={busy} onEnter={() => setEntering(f)}
                          onReset={() => void act(() => api.reset(id, f.id))} />
                      ))}
                    </div>
                  </div>
                </PmCard>
              </section>
            ))
          ) : (
            <Bracket d={d} admin={admin} busy={busy} onEnter={setEntering} onReset={f => void act(() => api.reset(id, f.id))} waiting={hasGroups && !groupDone} />
          )}
        </>
      )}
      {entering && <EnterResult d={d} f={entering} onClose={() => setEntering(null)}
        onSave={(winner, legsA, legsB) => act(async () => { await api.adminResult(id, entering.id, { winner, legsA, legsB, key: newKey() }); setEntering(null); })} />}
    </div>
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
    </div>
  );
}

function MatchActions({ f, d, admin, busy, onEnter, onReset }: { f: Fixture; d: TournamentDetail; admin: boolean; busy: boolean; onEnter: () => void; onReset: () => void }) {
  const ready = f.status === "ready" && d.tournament.lifecycle === "in_progress";
  const done = f.status === "completed";
  if (!ready && !(admin && done)) return null;
  return (
    <div className="tn-fx-foot">
      <small>{done ? (f.source === "admin" ? "Entered by admin" : "Played on the scorer") : "Ready to play"}</small>
      <span style={{ display: "flex", gap: 6 }}>
        {ready && <Link href={`/tournaments/${d.tournament.id}/play/${f.id}`} className="tn-btn small"><Play size={12} /> Play</Link>}
        {ready && admin && <button className="tn-btn ghost small" disabled={busy} onClick={onEnter}>Enter result</button>}
        {done && admin && <button className="tn-btn ghost small" disabled={busy} onClick={() => { if (confirm("Clear this result so it can be played again?")) onReset(); }}>Clear result</button>}
      </span>
    </div>
  );
}

function Bracket({ d, admin, busy, onEnter, onReset, waiting }: { d: TournamentDetail; admin: boolean; busy: boolean; onEnter: (f: Fixture) => void; onReset: (f: Fixture) => void; waiting: boolean }) {
  const ko = d.fixtures.filter(f => f.stage === "knockout");
  const rounds = Math.max(0, ...ko.map(f => f.round ?? 0));
  const seed = (id: string | null) => (id && d.tournament.format === "single_elimination" ? d.entries.find(e => e.id === id)?.seed : null);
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
                      {f.status === "completed" && <em>{legs ?? ""}</em>}
                    </div>
                  );
                };
                return (
                  <div key={f.id} className={`tn-tie${f.status === "ready" ? " ready" : ""}${r === rounds ? " final" : ""}`}>
                    {side(f.sideA, f.legsA)}
                    {side(f.sideB, f.legsB)}
                    {(f.status === "ready" || (admin && f.status === "completed")) && d.tournament.lifecycle !== "draft" && (
                      <div className="tn-tie-foot"><MatchActions f={f} d={d} admin={admin} busy={busy} onEnter={() => onEnter(f)} onReset={() => onReset(f)} /></div>
                    )}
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

function EnterResult({ d, f, onClose, onSave }: { d: TournamentDetail; f: Fixture; onClose: () => void; onSave: (w: "a" | "b", a: number | null, b: number | null) => void }) {
  const [winner, setWinner] = useState<"a" | "b" | null>(null);
  const [a, setA] = useState(""); const [b, setB] = useState("");
  const legs = (s: string) => (s.trim() === "" ? null : Number(s));
  return (
    <div className="tn-modal" onClick={onClose}>
      <div className="tn-sheet" onClick={e => e.stopPropagation()}>
        <h3>Enter result</h3>
        <p className="tn-note">For a match played without the scorer. Leg scores are optional but help the group tables.</p>
        <div className="tn-seg">
          <button type="button" className={winner === "a" ? "on" : ""} onClick={() => setWinner("a")}>{nameOf(d, f.sideA)} won</button>
          <button type="button" className={winner === "b" ? "on" : ""} onClick={() => setWinner("b")}>{nameOf(d, f.sideB)} won</button>
        </div>
        <div className="tn-legs">
          <label>{nameOf(d, f.sideA)} legs<input className="tn-input" inputMode="numeric" value={a} onChange={e => setA(e.target.value.replace(/\D/g, ""))} /></label>
          <span className="tn-note">–</span>
          <label>{nameOf(d, f.sideB)} legs<input className="tn-input" inputMode="numeric" value={b} onChange={e => setB(e.target.value.replace(/\D/g, ""))} /></label>
        </div>
        <div className="tn-actions" style={{ marginTop: 0 }}>
          <button className="tn-btn" disabled={!winner} onClick={() => winner && onSave(winner, legs(a), legs(b))}>Save result</button>
          <button className="tn-btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
