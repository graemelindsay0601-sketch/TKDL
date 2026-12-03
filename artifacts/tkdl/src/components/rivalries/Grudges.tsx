// Rivalries hub, part 3: grudge matches waiting on you, this season's Rivalry Points table, and the
// rivalry unlock ladder (all exclusive: earned through rivalries, never sold).
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Lock, Swords, Trophy, Check } from "lucide-react";
import { RIVAL_REWARDS } from "@/lib/darts-rules";
import "./rivalry-story.css";

type Open = { id: number; gameName: string; challengerId: number; challenger: string; rivalId: number; rival: string; next: string | null };
type Mine = { open: Open[]; owned: string[]; progress: { series: number; grudge: number } };
type Table = { season: { name: string } | null; table: { playerId: number; name: string; points: number; wins: number; played: number }[] };

const NEXT: Record<string, string> = { answer: "Accept or decline", report: "Report the result", confirm: "Confirm the result", "waiting-answer": "Waiting for them", "waiting-confirm": "Waiting for them to confirm" };

export function GrudgeInbox({ me }: { me: number }) {
  const [d, setD] = useState<Mine | null>(null);
  useEffect(() => { fetch("/api/grudges/me", { credentials: "include" }).then(r => r.ok ? r.json() : null).then(setD).catch(() => {}); }, []);
  if (!d) return null;
  return (
    <>
      {d.open.length > 0 && (
        <section className="rst-block grudge" style={{ marginBottom: 16 }}>
          <div className="rst-k"><Swords size={13} /> Your grudge matches</div>
          {d.open.map(g => {
            const opp = g.challengerId === me ? { id: g.rivalId, name: g.rival } : { id: g.challengerId, name: g.challenger };
            const yourMove = g.next === "answer" || g.next === "report" || g.next === "confirm";
            return (
              <Link key={g.id} href={`/h2h?p1=${me}&p2=${opp.id}`} className="rst-game" style={{ textDecoration: "none" }}>
                <span style={{ color: "#fff", fontSize: ".9rem" }}>vs {opp.name}</span>
                <em>{g.gameName}</em>
                <span style={{ color: yourMove ? "#ffd24a" : "rgba(255,255,255,.55)", fontSize: ".72rem", textAlign: "right" }}>{NEXT[g.next ?? ""] ?? ""}</span>
              </Link>
            );
          })}
        </section>
      )}
      <RivalLadder owned={d.owned} progress={d.progress} />
    </>
  );
}

function RivalLadder({ owned, progress }: { owned: string[]; progress: Mine["progress"] }) {
  const have = new Set(owned);
  const count = (track: string) => track === "series" ? progress.series : track === "grudge" ? progress.grudge : null;
  return (
    <section className="rst-block" style={{ marginBottom: 16 }}>
      <div className="rst-k"><Trophy size={13} /> Rivalry unlocks <small>{RIVAL_REWARDS.filter(r => have.has(r.id)).length} of {RIVAL_REWARDS.length} · earned only</small></div>
      <div className="rl-grid">
        {RIVAL_REWARDS.map(r => {
          const got = have.has(r.id), c = count(r.track);
          return (
            <div key={r.id} className={`rl-item${got ? " got" : ""}`}>
              <span className="rl-ico">{got ? <Check size={14} /> : <Lock size={13} />}</span>
              <div><b>{r.name}</b><small>{r.earnedBy}</small>
                {!got && c != null && <i className="rl-bar"><em style={{ width: `${Math.min(100, (c / r.need) * 100)}%` }} /></i>}
              </div>
              <span className="rl-cat">{r.category === "LEADERBOARD_TAG" ? "Tag" : r.category === "NAME_STYLE" ? "Name" : r.category.charAt(0) + r.category.slice(1).toLowerCase()}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function GrudgeTable() {
  const [d, setD] = useState<Table | null>(null);
  useEffect(() => { fetch("/api/grudges/table").then(r => r.ok ? r.json() : null).then(setD).catch(() => {}); }, []);
  if (!d?.season) return null;
  return (
    <section className="rst-block grudge" style={{ marginBottom: 16 }}>
      <div className="rst-k"><Swords size={13} /> Rivalry Points · {d.season.name} <small>Grudge matches: 3 for a win, 1 for turning up</small></div>
      {d.table.length === 0 ? <p className="rst-note" style={{ marginTop: 0 }}>No grudge matches settled yet this season. Call someone out from your head-to-head page.</p>
        : d.table.slice(0, 10).map((r, i) => (
          <div key={r.playerId} className="rst-game">
            <span style={{ color: i === 0 ? "#ffd24a" : "#fff" }}>{i + 1}. {r.name}</span>
            <em>{r.wins}W · {r.played} played</em>
            <span className="lead" style={{ color: "#ffb36b" }}>{r.points}</span>
          </div>
        ))}
    </section>
  );
}
