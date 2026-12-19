// Admin: create a tournament (name, game, format, groups, length, nights per tie, draw, players,
// trophy), optionally making the draw straight away.
import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Swords } from "lucide-react";
import { PageHero, PmCard } from "@/components/premium/Premium";
import { useAuth } from "@/context/auth";
import { api, PLAYERS_CHOICE, type Format } from "@/features/tournaments/api";
import "./tournaments.css";

type Player = { id: number; name: string; elo: number; status?: string; isActive?: boolean };
/** First to N legs (best of 2N-1). */
const FIRST_TO = [1, 2, 3, 4, 5, 6, 7];
const NIGHTS = [1, 2, 3, 4, 5, 6, 7];
const nightsText = (n: number) => (n === 1 ? "one night" : `${n} nights`);

/** Same rules as the server's validateDrawSettings, so problems show before saving. */
function problem(n: number, format: Format, groups: number, q: number): string | null {
  if (n < 2) return "Pick at least two players";
  if (format === "single_elimination") return null;
  if (n < groups * 2) return `${groups} groups need at least ${groups * 2} players`;
  const smallest = Math.floor(n / groups);
  if (q >= smallest) return `The smallest group will have ${smallest}, so fewer than ${smallest} can go through from each`;
  if (groups * q < 2) return "At least two players must reach the knockout";
  return null;
}

export default function CreateTournament() {
  const { user } = useAuth();
  const [, go] = useLocation();
  const formats = useQuery({ queryKey: ["tournament-formats"], queryFn: api.formats, retry: false });
  const players = useQuery({ queryKey: ["players-all"], queryFn: async () => (await (await fetch("/api/players", { credentials: "include" })).json()) as Player[] });
  const [name, setName] = useState("");
  const [gameKey, setGameKey] = useState("501_double_out");
  const [format, setFormat] = useState<Format>("single_elimination");
  const [groups, setGroups] = useState(2);
  const [qualifiers, setQualifiers] = useState(2);
  const [legs, setLegs] = useState(9);
  const [draw, setDraw] = useState<"elo" | "random" | "own">("elo");
  const [nightsPerTie, setNightsPerTie] = useState(1);
  const [finalNights, setFinalNights] = useState(1);
  const [trophy, setTrophy] = useState("");
  /** Picked players in the order they were picked (the pairing order for "your own pairings"). */
  const [order, setOrder] = useState<number[]>([]);
  const picked = useMemo(() => new Set(order), [order]);
  const [showInactive, setShowInactive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const eligible = (formats.data?.formats ?? []).filter(f => f.eligible);
  const game = eligible.find(f => f.key === gameKey);
  const list = useMemo(() => (players.data ?? []).filter(p => showInactive || p.status === "ACTIVE" || p.isActive || picked.has(p.id))
    .sort((a, b) => (b.elo ?? 0) - (a.elo ?? 0)), [players.data, showInactive, picked]);
  const n = picked.size;
  const own = draw === "own" && format === "single_elimination";
  const issue = problem(n, format, groups, qualifiers);
  const byName = new Map((players.data ?? []).map(p => [p.id, p.name]));
  const move = (i: number, by: number) => setOrder(o => { const x = [...o]; const j = i + by; if (j < 0 || j >= x.length) return o; [x[i], x[j]] = [x[j], x[i]]; return x; });
  /** Same as the server's own-pairings draw: 1st v 2nd, 3rd v 4th; the first players listed get any byes. */
  const pairings = useMemo(() => {
    if (!own || order.length < 2) return [];
    const size = 2 ** Math.ceil(Math.log2(order.length)), byeCount = size - order.length;
    const out: { a: string; b: string | null }[] = []; let k = 0;
    for (let i = 0; i < size / 2; i++) out.push(i < byeCount ? { a: byName.get(order[k++]) ?? "?", b: null } : { a: byName.get(order[k++]) ?? "?", b: byName.get(order[k++]) ?? "?" });
    return out;
  }, [own, order, byName]);
  const groupSizes = format === "groups_then_knockout" && n >= groups ? `${Math.floor(n / groups)}${n % groups ? `–${Math.ceil(n / groups)}` : ""} players each` : "";
  const koSize = format === "single_elimination" ? n : groups * qualifiers;
  const byes = koSize >= 2 ? 2 ** Math.ceil(Math.log2(koSize)) - koSize : 0;

  if (formats.isError) return <div className="tn-empty">Only admins can create tournaments{user?.isAdmin ? <>. Unlock <Link href="/admin" style={{ color: "#ffd24a" }}>Admin</Link> with your PIN first.</> : "."}</div>;

  const submit = async (start: boolean) => {
    setErr(null);
    if (!name.trim()) { setErr("Give the tournament a name"); return; }
    if (issue) { setErr(issue); return; }
    setBusy(true);
    try {
      const { id } = await api.create({ name: name.trim(), gameTypeKey: gameKey, format,
        settings: { groups, qualifiersPerGroup: qualifiers, legs, seeding: own ? "manual" : draw === "own" ? "elo" : draw, pairing: own ? "own" : "seeded",
          nightsPerTie, finalNights, trophyName: trophy.trim() || undefined },
        playerIds: order, seedOrder: own ? order : undefined });
      if (start) await api.start(id);
      go(`/tournaments/${id}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <div className="tn-page">
      <Link href="/tournaments" className="tn-note" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><ArrowLeft size={13} /> Tournaments</Link>
      <PageHero kicker="Admin" icon={<Swords className="w-3.5 h-3.5" />} title="New tournament" gold />
      <PmCard accent="#ffd24a" className="p-4">
        <div className="tn-form" style={{ position: "relative", zIndex: 1 }}>
          <label className="tn-field"><span>Name</span>
            <input className="tn-input" value={name} maxLength={120} placeholder="e.g. Christmas Cup" onChange={e => setName(e.target.value)} />
          </label>
          <label className="tn-field"><span>Game</span>
            <select className="tn-select" value={gameKey} onChange={e => setGameKey(e.target.value)}>
              <option value={PLAYERS_CHOICE}>Players' choice: they pick the game each night</option>
              {eligible.map(f => <option key={f.key} value={f.key}>{f.name}</option>)}
            </select>
            {gameKey === PLAYERS_CHOICE && <small className="tn-note">Before each match or night the two players agree what to play: 501 one night, Cricket the next. Each night's game shows on the bracket.</small>}
          </label>
          <div className="tn-field"><span>Format</span>
            <div className="tn-seg">
              <button type="button" className={format === "single_elimination" ? "on" : ""} onClick={() => setFormat("single_elimination")}>Knockout</button>
              <button type="button" className={format === "groups_then_knockout" ? "on" : ""} onClick={() => setFormat("groups_then_knockout")}>Groups, then knockout</button>
            </div>
          </div>
          {format === "groups_then_knockout" && (
            <div className="tn-row">
              <label className="tn-field"><span>Groups</span>
                <select className="tn-select" value={groups} onChange={e => setGroups(Number(e.target.value))}>
                  {[1, 2, 3, 4, 6, 8].map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
              <label className="tn-field"><span>Through from each</span>
                <select className="tn-select" value={qualifiers} onChange={e => setQualifiers(Number(e.target.value))}>
                  {[1, 2, 3, 4].map(q => <option key={q} value={q}>Top {q}</option>)}
                </select>
              </label>
            </div>
          )}
          <div className="tn-row">
            <label className="tn-field"><span>{format === "single_elimination" ? "Nights per tie" : "Nights per knockout tie"}</span>
              <select className="tn-select" value={nightsPerTie} onChange={e => setNightsPerTie(Number(e.target.value))}>
                {NIGHTS.map(x => <option key={x} value={x}>{x === 1 ? "1 night" : `${x} nights`}</option>)}
              </select>
            </label>
            <label className="tn-field"><span>Final</span>
              <select className="tn-select" value={finalNights} onChange={e => setFinalNights(Number(e.target.value))}>
                {NIGHTS.map(x => <option key={x} value={x}>{x === 1 ? "1 night" : `${x} nights`}</option>)}
              </select>
            </label>
          </div>
          {(nightsPerTie > 1 || finalNights > 1) && <p className="tn-note" style={{ marginTop: -6 }}>Whoever wins more nights goes through. If it's level after the last night, one deciding leg settles it.</p>}
          {(game?.engine === "X01" || gameKey === PLAYERS_CHOICE) && (
            <label className="tn-field"><span>{gameKey === PLAYERS_CHOICE ? "Usual length of an X01 night" : "Usual length of a night"}</span>
              <select className="tn-select" value={legs} onChange={e => setLegs(Number(e.target.value))}>
                {FIRST_TO.map(f => <option key={f} value={f * 2 - 1}>{f === 1 ? "1 leg" : `First to ${f} legs`}</option>)}
              </select>
              <small className="tn-note">You can change it when each night starts.</small>
            </label>
          )}
          <div className="tn-field"><span>Draw</span>
            <div className="tn-seg">
              <button type="button" className={draw === "elo" ? "on" : ""} onClick={() => setDraw("elo")}>Seed by Elo</button>
              <button type="button" className={draw === "random" ? "on" : ""} onClick={() => setDraw("random")}>Random</button>
              {format === "single_elimination" && <button type="button" className={draw === "own" ? "on" : ""} onClick={() => setDraw("own")}>Pick pairings</button>}
            </div>
          </div>
          <div className="tn-field">
            <span>Players · {n} picked</span>
            <div className="tn-players">
              {list.map(p => (
                <button key={p.id} type="button" className={`tn-player${picked.has(p.id) ? " on" : ""}`} aria-pressed={picked.has(p.id)}
                  onClick={() => setOrder(o => (o.includes(p.id) ? o.filter(x => x !== p.id) : [...o, p.id]))}>
                  {p.name}<small>{p.elo}</small>
                </button>
              ))}
            </div>
            <button type="button" className="tn-note" style={{ background: "none", border: 0, textAlign: "left", cursor: "pointer", textDecoration: "underline" }}
              onClick={() => setShowInactive(v => !v)}>{showInactive ? "Hide inactive players" : "Show inactive players too"}</button>
          </div>
          {own && n >= 2 && (
            <div className="tn-field"><span>Pairings · in the order you picked, move players to change them</span>
              <div className="tn-order">
                {order.map((pid, i) => (
                  <div key={pid} className="tn-order-row">
                    <span className="n">{byName.get(pid)}</span>
                    <button type="button" aria-label={`Move ${byName.get(pid)} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
                    <button type="button" aria-label={`Move ${byName.get(pid)} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
                  </div>
                ))}
              </div>
              <div className="tn-pairs">
                {pairings.map((p, i) => <div key={i}><b>{p.a}</b> {p.b ? <>v <b>{p.b}</b></> : <em>bye</em>}</div>)}
              </div>
            </div>
          )}
          <label className="tn-field"><span>Trophy (on the winner's profile)</span>
            <input className="tn-input" value={trophy} maxLength={80} placeholder={name.trim() || "e.g. Christmas Trophy 2026"} onChange={e => setTrophy(e.target.value)} />
          </label>
          {n >= 2 && (
            <div className="tn-summary">
              {format === "single_elimination"
                ? <><b>{n} players</b> in a knockout{byes ? <>, with <b>{byes} bye{byes === 1 ? "" : "s"}</b>{own ? "" : " for the top seeds"}</> : ""}.</>
                : <><b>{groups} group{groups === 1 ? "" : "s"}</b> ({groupSizes}), everyone plays everyone in their group, then the <b>top {qualifiers}</b> from each go into a <b>{koSize}-player knockout</b>{byes ? ` (${byes} bye${byes === 1 ? "" : "s"})` : ""}.</>}
              {koSize > 2 && <> Each knockout tie is over <b>{nightsText(nightsPerTie)}</b>; the final is over <b>{nightsText(finalNights)}</b>.</>}
              {koSize === 2 && finalNights > 1 && <> The final is over <b>{nightsText(finalNights)}</b>.</>}
              {" "}Results stay in the tournament and don't change league stats or Elo.
            </div>
          )}
          {(err || (n >= 2 && issue)) && <p className="tn-err">{err ?? issue}</p>}
          <div className="tn-actions" style={{ marginTop: 0 }}>
            <button type="button" className="tn-btn" disabled={busy || !!issue} onClick={() => void submit(true)}>Create and make the draw</button>
            <button type="button" className="tn-btn ghost" disabled={busy || !!issue} onClick={() => void submit(false)}>Save as draft</button>
          </div>
        </div>
      </PmCard>
    </div>
  );
}
