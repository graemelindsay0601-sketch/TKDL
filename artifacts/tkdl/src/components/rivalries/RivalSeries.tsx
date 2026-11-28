// Rivalries part 2: name your rival for the season and play a series (first to 2 wins).
// MySeries is the logged-in player's panel; SeasonSeries lists everyone's this season.
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Check, Crown, Hourglass, Swords, X } from "lucide-react";
import { useListPlayers } from "@workspace/api-client-react";
import "./rival-series.css";

export type Series = { id: number; status: string; challengerId: number; challenger: string; rivalId: number; rival: string; message: string | null;
  winnerId: number | null; challengerWins: number; rivalWins: number; games: { id: number; w: number; at: string }[]; target: number };
type Mine = { season: { id: number; name: string } | null; mine: Series | null; incoming: Series[]; outgoing: Series[]; busy: number[] };

/** First-to-N pips for one side. */
const Pips = ({ n, of }: { n: number; of: number }) => <span className="rs-pips">{Array.from({ length: of }).map((_, i) => <i key={i} className={i < n ? "on" : ""} />)}</span>;

export function SeriesCard({ s, me }: { s: Series; me?: number | null }) {
  const done = s.status === "won" || s.status === "drawn";
  const cLead = s.challengerWins > s.rivalWins, rLead = s.rivalWins > s.challengerWins;
  return (
    <Link href={`/h2h?p1=${s.challengerId}&p2=${s.rivalId}`} className={`rs-card ${done ? "done" : "live"} ${me && (s.challengerId === me || s.rivalId === me) ? "mine" : ""}`}>
      <div className="rs-card-top">
        <span className={`rs-state ${s.status}`}>{s.status === "active" ? "Live series" : s.status === "won" ? <><Crown size={11} />Settled</> : "Drawn"}</span>
        <em>First to {s.target}</em>
      </div>
      <div className="rs-score">
        <div className={`${cLead ? "lead" : ""} ${s.winnerId === s.challengerId ? "won" : ""}`}><strong>{s.challenger}</strong><Pips n={s.challengerWins} of={s.target} /></div>
        <b>{s.challengerWins}–{s.rivalWins}</b>
        <div className={`r ${rLead ? "lead" : ""} ${s.winnerId === s.rivalId ? "won" : ""}`}><strong>{s.rival}</strong><Pips n={s.rivalWins} of={s.target} /></div>
      </div>
      {s.message && <div className="rs-msg">“{s.message}” <span>— {s.challenger}</span></div>}
      {done && <div className="rs-result">{s.winnerId ? `${s.winnerId === s.challengerId ? s.challenger : s.rival} won the series` : "Finished level"}</div>}
    </Link>
  );
}

export function MySeries({ me }: { me: number }) {
  const [d, setD] = useState<Mine | null>(null);
  const [v, setV] = useState(0);
  const [pick, setPick] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState<number[]>([]);
  const { data: playersData } = useListPlayers();
  useEffect(() => { fetch("/api/rival-series/me", { credentials: "include" }).then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null)); }, [v]);
  useEffect(() => { fetch(`/api/players/${me}/rivals`).then(r => r.ok ? r.json() : null).then(x => setSuggest((x?.all ?? []).slice(0, 3).map((r: { opponentId: number }) => r.opponentId))).catch(() => setSuggest([])); }, [me]);
  if (!d) return null;
  if (!d.season) return <div className="rs-panel"><div className="rs-title"><Swords size={14} />Your rival</div><p className="rs-note">There's no singles season running, so rivals can't be named right now.</p></div>;

  const call = async (url: string, body?: unknown) => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? "Something went wrong");
      setV(x => x + 1); setPick(""); setMsg("");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const roster = ((playersData as { id: number; name: string; isActive?: boolean; status?: string }[] | undefined) ?? [])
    .filter(p => p.id !== me && p.isActive !== false && p.status !== "INACTIVE" && !d.busy.includes(p.id))
    .sort((a, b) => (suggest.indexOf(a.id) + 1 || 99) - (suggest.indexOf(b.id) + 1 || 99) || a.name.localeCompare(b.name));

  return (
    <div className="rs-panel">
      <div className="rs-title"><Swords size={14} />Your rival · {d.season.name}</div>
      {d.mine ? <SeriesCard s={d.mine} me={me} /> : <>
        {d.incoming.map(s => (
          <div key={s.id} className="rs-invite">
            <div><strong>{s.challenger} named you their rival</strong><small>First to {s.target} wins between you this season.{s.message ? ` “${s.message}”` : ""}</small></div>
            <div className="rs-invite-btns">
              <button type="button" className="yes" disabled={busy} onClick={() => call(`/api/rival-series/${s.id}/accept`)}><Check size={14} />Accept</button>
              <button type="button" className="no" disabled={busy} onClick={() => call(`/api/rival-series/${s.id}/decline`)}><X size={14} /></button>
            </div>
          </div>
        ))}
        {d.outgoing.map(s => <div key={s.id} className="rs-wait"><Hourglass size={14} />Waiting on {s.rival} to accept. It lapses after 7 days.</div>)}
        {!d.outgoing.length && (
          <div className="rs-declare">
            <p>Name one official rival for the season. If they accept, it's first to 2 wins in singles league games between you. Win the series for an exclusive unlock.</p>
            <select value={pick} onChange={e => setPick(e.target.value)}>
              <option value="" style={{ color: "#111" }}>Pick your rival…</option>
              {roster.map(p => <option key={p.id} value={p.id} style={{ color: "#111" }}>{p.name}{suggest.includes(p.id) ? " · hot rivalry" : ""}</option>)}
            </select>
            <input maxLength={100} value={msg} onChange={e => setMsg(e.target.value)} placeholder="Say something (optional)" />
            <button type="button" disabled={!pick || busy} onClick={() => call("/api/rival-series", { rivalId: Number(pick), message: msg || undefined })}>Name them</button>
          </div>
        )}
      </>}
      {err && <div className="rs-err">{err}</div>}
    </div>
  );
}

export function SeasonSeries({ me }: { me: number | null }) {
  const [d, setD] = useState<{ season: { name: string } | null; series: Series[] } | null>(null);
  useEffect(() => { fetch("/api/rival-series").then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null)); }, []);
  // Your own series is already shown in "Your rival" above.
  const list = (d?.series ?? []).filter(s => !me || (s.challengerId !== me && s.rivalId !== me));
  if (!d?.season || !list.length) return null;
  return (
    <div className="rs-season">
      <div className="rs-title"><Crown size={14} />Season series · {d.season.name}</div>
      <div className="rs-list">{list.map(s => <SeriesCard key={s.id} s={s} me={me} />)}</div>
    </div>
  );
}
