// Admin: create a tournament (name, game, format, groups, legs, seeding, players), optionally
// making the draw straight away.
import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Swords } from "lucide-react";
import { PageHero, PmCard } from "@/components/premium/Premium";
import { useAuth } from "@/context/auth";
import { api, type Format } from "@/features/tournaments/api";
import "./tournaments.css";

type Player = { id: number; name: string; elo: number; status?: string; isActive?: boolean };
const LEGS = [1, 3, 5, 7];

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
  const [legs, setLegs] = useState(3);
  const [seeding, setSeeding] = useState<"elo" | "random">("elo");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [showInactive, setShowInactive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const eligible = (formats.data?.formats ?? []).filter(f => f.eligible);
  const game = eligible.find(f => f.key === gameKey);
  const list = useMemo(() => (players.data ?? []).filter(p => showInactive || p.status === "ACTIVE" || p.isActive || picked.has(p.id))
    .sort((a, b) => (b.elo ?? 0) - (a.elo ?? 0)), [players.data, showInactive, picked]);
  const n = picked.size;
  const issue = problem(n, format, groups, qualifiers);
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
        settings: { groups, qualifiersPerGroup: qualifiers, legs, seeding }, playerIds: [...picked] });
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
              {eligible.map(f => <option key={f.key} value={f.key}>{f.name}</option>)}
            </select>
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
            {game?.engine === "X01" && (
              <label className="tn-field"><span>Match length</span>
                <select className="tn-select" value={legs} onChange={e => setLegs(Number(e.target.value))}>
                  {LEGS.map(l => <option key={l} value={l}>{l === 1 ? "1 leg" : `Best of ${l} legs`}</option>)}
                </select>
              </label>
            )}
            <div className="tn-field"><span>Seeding</span>
              <div className="tn-seg">
                <button type="button" className={seeding === "elo" ? "on" : ""} onClick={() => setSeeding("elo")}>By Elo</button>
                <button type="button" className={seeding === "random" ? "on" : ""} onClick={() => setSeeding("random")}>Random</button>
              </div>
            </div>
          </div>
          <div className="tn-field">
            <span>Players · {n} picked</span>
            <div className="tn-players">
              {list.map(p => (
                <button key={p.id} type="button" className={`tn-player${picked.has(p.id) ? " on" : ""}`} aria-pressed={picked.has(p.id)}
                  onClick={() => setPicked(s => { const x = new Set(s); x.has(p.id) ? x.delete(p.id) : x.add(p.id); return x; })}>
                  {p.name}<small>{p.elo}</small>
                </button>
              ))}
            </div>
            <button type="button" className="tn-note" style={{ background: "none", border: 0, textAlign: "left", cursor: "pointer", textDecoration: "underline" }}
              onClick={() => setShowInactive(v => !v)}>{showInactive ? "Hide inactive players" : "Show inactive players too"}</button>
          </div>
          {n >= 2 && (
            <div className="tn-summary">
              {format === "single_elimination"
                ? <><b>{n} players</b> in a knockout{byes ? <>, with <b>{byes} bye{byes === 1 ? "" : "s"}</b> for the top seeds</> : ""}.</>
                : <><b>{groups} group{groups === 1 ? "" : "s"}</b> ({groupSizes}), everyone plays everyone in their group, then the <b>top {qualifiers}</b> from each go into a <b>{koSize}-player knockout</b>{byes ? ` (${byes} bye${byes === 1 ? "" : "s"})` : ""}.</>}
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
