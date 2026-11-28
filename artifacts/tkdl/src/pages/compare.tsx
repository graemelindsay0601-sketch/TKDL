// Profile 2.0: Compare two players side by side: head to head, each game card rating by
// rating, personal bests and the basics. /compare/:a or /compare/:a/:b.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { ArrowLeft, Swords } from "lucide-react";
import { useListPlayers } from "@workspace/api-client-react";
import { CARD_GAMES, CARD_GAME_NAME, CARD_RATINGS, type CardGame } from "@/lib/darts-rules";
import "./compare.css";

type Card = { game: CardGame; locked: boolean; overall?: number; ratings?: Record<string, number | null>; band?: { id: string; name: string } };
type PB = { key: string; label: string; value: number; display: string };
type Side = { id: number; name: string; elo: number; tier: string; points: number; season: { wins: number; losses: number }; career: { wins: number; losses: number };
  streak: number; avatarUpdatedAt: string | null; cards: Card[]; bests: PB[] };
type Data = { a: Side; b: Side; h2h: { aWins: number; bWins: number; recent: { id: number; winnerId: number; gameType: string; at: string }[] } };

const BAND = { bronze: "#d08a4a", silver: "#cfd8e6", gold: "#ffd24a", elite: "#b388ff" } as Record<string, string>;
/** Personal bests where lower is better. */
const LOWER_BETTER = new Set(["fewest501", "fewest301", "fewestAtw"]);
const TAB: Record<CardGame, string> = { "501": "501", "301": "301", CRICKET: "Cricket", ATW: "ATW" };

function Avatar({ s }: { s: Side }) {
  return (
    <div className="cmp-av">
      {s.avatarUpdatedAt ? <img src={`/api/players/${s.id}/avatar-image?v=${encodeURIComponent(s.avatarUpdatedAt)}`} alt="" /> : <span>{s.name.slice(0, 1).toUpperCase()}</span>}
    </div>
  );
}

/** A tug-of-war bar: who's ahead on one number. */
function Duel({ label, a, b, show = (v: number) => String(v), lowerBetter = false }: { label: string; a: number | null; b: number | null; show?: (v: number) => string; lowerBetter?: boolean }) {
  const aWin = a != null && (b == null || (lowerBetter ? a < b : a > b));
  const bWin = b != null && (a == null || (lowerBetter ? b < a : b > a));
  const total = (a ?? 0) + (b ?? 0);
  const share = a == null && b == null ? 50 : lowerBetter ? (total ? ((b ?? 0) / total) * 100 : 50) : (total ? ((a ?? 0) / total) * 100 : 50);
  return (
    <div className="cmp-duel">
      <b className={aWin ? "win" : ""}>{a == null ? "—" : show(a)}</b>
      <div className="cmp-duel-mid">
        <small>{label}</small>
        <div className="cmp-bar"><i className="a" style={{ width: `${share}%` }} /><i className="b" style={{ width: `${100 - share}%` }} /></div>
      </div>
      <b className={`r ${bWin ? "win" : ""}`}>{b == null ? "—" : show(b)}</b>
    </div>
  );
}

export default function ComparePage() {
  const params = useParams<{ a: string; b?: string }>();
  const [, nav] = useLocation();
  const a = Number(params.a), b = params.b ? Number(params.b) : null;
  const { data: playersData } = useListPlayers();
  const roster = ((playersData as { id: number; name: string; isActive?: boolean; status?: string }[] | undefined) ?? [])
    .filter(p => p.isActive !== false && p.status !== "INACTIVE").sort((x, y) => x.name.localeCompare(y.name));
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [game, setGame] = useState<CardGame>("501");
  useEffect(() => {
    setD(null); setErr(null);
    if (!b) return;
    fetch(`/api/compare/${a}/${b}`).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error ?? "Couldn't compare"); return r.json(); })
      .then((x: Data) => {
        setD(x);
        // Open on a game both have a card for, if there is one.
        const both = CARD_GAMES.find(g => !x.a.cards.find(c => c.game === g)?.locked && !x.b.cards.find(c => c.game === g)?.locked);
        if (both) setGame(both);
      }).catch(e => setErr(e.message));
  }, [a, b]);

  const lead = useMemo(() => {
    if (!d) return null;
    const ca = d.a.cards.find(c => c.game === game), cb = d.b.cards.find(c => c.game === game);
    if (!ca || !cb || ca.locked || cb.locked) return null;
    let aw = 0, bw = 0;
    for (const i of CARD_RATINGS[game]) { const x = ca.ratings?.[i.key], y = cb.ratings?.[i.key]; if (x != null && y != null) { if (x > y) aw++; else if (y > x) bw++; } }
    return { aw, bw };
  }, [d, game]);

  const picker = (
    <select className="cmp-select" value={b ?? ""} onChange={e => nav(`/compare/${a}/${e.target.value}`)}>
      <option value="" style={{ color: "#111" }}>Compare with…</option>
      {roster.filter(p => p.id !== a).map(p => <option key={p.id} value={p.id} style={{ color: "#111" }}>{p.name}</option>)}
    </select>
  );

  if (!b) {
    const me = roster.find(p => p.id === a);
    return (
      <div className="pm-page cmp">
        <Link href={`/players/${a}`} className="cmp-back"><ArrowLeft size={13} />Back to {me?.name ?? "profile"}</Link>
        <div className="cmp-pick">
          <Swords size={26} />
          <h1>Compare {me?.name ?? ""}</h1>
          <p>Pick someone to put side by side: head to head, every game card and personal bests.</p>
          {picker}
        </div>
      </div>
    );
  }
  if (err) return <div className="pm-page cmp"><div className="cmp-pick"><p>{err}</p>{picker}</div></div>;
  if (!d) return <div className="pm-page cmp"><div className="cmp-loading" /></div>;
  const ca = d.a.cards.find(c => c.game === game)!, cb = d.b.cards.find(c => c.game === game)!;
  const bestKeys = [...new Set([...d.a.bests, ...d.b.bests].map(x => x.key))];

  return (
    <div className="pm-page cmp">
      <Link href={`/players/${a}`} className="cmp-back"><ArrowLeft size={13} />Back to {d.a.name}</Link>
      <div className="cmp-hero">
        <Link href={`/players/${d.a.id}`} className="cmp-side"><Avatar s={d.a} /><strong>{d.a.name}</strong><small>{d.a.tier} · {d.a.elo}</small></Link>
        <div className="cmp-score">
          <small>Head to head</small>
          <div><b className={d.h2h.aWins > d.h2h.bWins ? "win" : ""}>{d.h2h.aWins}</b><span>–</span><b className={d.h2h.bWins > d.h2h.aWins ? "win" : ""}>{d.h2h.bWins}</b></div>
          <em>{d.h2h.aWins + d.h2h.bWins ? `${d.h2h.aWins + d.h2h.bWins} league games` : "Never played"}</em>
        </div>
        <Link href={`/players/${d.b.id}`} className="cmp-side"><Avatar s={d.b} /><strong>{d.b.name}</strong><small>{d.b.tier} · {d.b.elo}</small></Link>
      </div>
      {d.h2h.recent.length > 0 && (
        <div className="cmp-recent">
          {d.h2h.recent.map(m => (
            <Link key={m.id} href={`/match-centre/league-${m.id}`} className={m.winnerId === d.a.id ? "a" : "b"} title={m.gameType}>{m.winnerId === d.a.id ? d.a.name.slice(0, 1) : d.b.name.slice(0, 1)}</Link>
          ))}
          <span>Latest first</span>
        </div>
      )}
      <div className="cmp-change">{picker}</div>

      <div className="cmp-section">Player cards</div>
      <div className="cmp-games">
        {CARD_GAMES.map(g => <button key={g} type="button" className={g === game ? "on" : ""} onClick={() => setGame(g)}>{TAB[g]}</button>)}
      </div>
      <div className="cmp-cards">
        {[ca, cb].map((c, i) => (
          <div key={i} className="cmp-ovr" style={{ ["--c" as string]: c.locked ? "#6b6780" : BAND[c.band!.id] }}>
            <b>{c.locked ? "—" : c.overall}</b><small>{c.locked ? "Locked" : `${c.band!.name} · ${CARD_GAME_NAME[game]}`}</small>
          </div>
        ))}
      </div>
      {lead && <div className="cmp-lead">{lead.aw === lead.bw ? `Level on ${CARD_GAME_NAME[game]} ratings` : `${lead.aw > lead.bw ? d.a.name : d.b.name} leads on ${Math.max(lead.aw, lead.bw)} of 6 ${CARD_GAME_NAME[game]} ratings`}</div>}
      <div className="cmp-box">
        {CARD_RATINGS[game].map(i => <Duel key={i.key} label={i.name} a={ca.locked ? null : ca.ratings?.[i.key] ?? null} b={cb.locked ? null : cb.ratings?.[i.key] ?? null} />)}
      </div>

      <div className="cmp-section">The basics</div>
      <div className="cmp-box">
        <Duel label="ELO" a={d.a.elo} b={d.b.elo} />
        <Duel label="Season points" a={d.a.points} b={d.b.points} />
        <Duel label="Season wins" a={d.a.season.wins} b={d.b.season.wins} />
        <Duel label="Career win %" a={d.a.career.wins + d.a.career.losses ? Math.round((d.a.career.wins / (d.a.career.wins + d.a.career.losses)) * 100) : null}
          b={d.b.career.wins + d.b.career.losses ? Math.round((d.b.career.wins / (d.b.career.wins + d.b.career.losses)) * 100) : null} show={v => `${v}%`} />
        <Duel label="Current win streak" a={d.a.streak} b={d.b.streak} />
      </div>

      {bestKeys.length > 0 && <>
        <div className="cmp-section">Personal bests</div>
        <div className="cmp-box">
          {bestKeys.map(k => {
            const x = d.a.bests.find(p => p.key === k), y = d.b.bests.find(p => p.key === k);
            const label = (x ?? y)!.label;
            return <Duel key={k} label={label} a={x?.value ?? null} b={y?.value ?? null} lowerBetter={LOWER_BETTER.has(k)}
              show={v => (k === "bestMpr" ? (v / 100).toFixed(2) : String(v))} />;
          })}
        </div>
      </>}
    </div>
  );
}
