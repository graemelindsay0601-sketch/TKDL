import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { Showdown } from "@/pages/showdown";
import "@/styles/showdown.css";

/** Standings → Showdown: the team score, then every player ranked by straight wins and losses. */
export function ShowdownStandings() {
  const [d, setD] = useState<{ showdown?: Showdown | null; last?: Showdown | null } | null>(null);
  useEffect(() => {
    fetch("/api/showdown/current", { credentials: "include" }).then(r => r.json()).then(setD).catch(() => setD({}));
  }, []);
  if (!d) return <div className="sd-empty">Loading…</div>;
  const s = d.showdown && d.showdown.status !== "picking" ? d.showdown : d.last ?? null;
  if (!s) return (
    <div className="pdc-card pm-empty px-6 py-12 text-center">
      <div className="font-black uppercase" style={{ fontFamily: "Oswald, sans-serif", color: "#ff005c" }}>{d.showdown?.status === "picking" ? "Teams are being picked" : "No Showdown yet"}</div>
      <div className="text-sm mt-2" style={{ color: "rgba(255,255,255,0.45)" }}>{d.showdown?.status === "picking" ? "The table appears once the teams are set." : "When this month's Showdown starts, the table shows here."}</div>
      <Link href="/showdown" className="sd-btn inline-block">Open Showdown</Link>
    </div>
  );
  const first = (t: "a" | "b") => s.captains[t].name.split(" ")[0];
  const players = (["a", "b"] as const).flatMap(t => s.teams[t].map(p => ({ ...p, team: t })))
    .sort((x, y) => y.w - x.w || x.l - y.l || x.name.localeCompare(y.name));
  const total = s.score.a + s.score.b;
  return (
    <div className="sd">
      <div className="sd-sb" style={{ marginTop: 0 }}><div className="in">
        <div className="sbr">
          <div className="tm a"><small>TEAM</small><b>{first("a")}</b><strong>{s.score.a}</strong></div>
          <div className="sd-vs">{s.status === "finished" ? "FINAL" : "VS"}</div>
          <div className="tm b"><small>TEAM</small><b>{first("b")}</b><strong>{s.score.b}</strong></div>
        </div>
        <div className="bar"><i className="a" style={{ width: `${total ? (s.score.a / total) * 100 : 50}%` }} /><i className="b" style={{ width: `${total ? (s.score.b / total) * 100 : 50}%` }} /></div>
        <div className="meta"><span>{s.monthName} · {s.gamesPlayed} game{s.gamesPlayed === 1 ? "" : "s"}</span><Link href="/showdown" style={{ color: "#ff7aa8" }}>Open →</Link></div>
      </div></div>
      <div className="sd-table">
        <div className="hd"><span>#</span><span>Player</span><span>W–L</span><span>Win %</span></div>
        {players.map((p, i) => (
          <Link key={p.id} href={`/players/${p.id}`} className={`row ${p.team}`}>
            <span className="rk">{i + 1}</span>
            <span className="nm"><i />{p.name}{p.how === "captain" && <em>C</em>}</span>
            <span className="wl">{p.w}–{p.l}</span>
            <span className="pc">{p.w + p.l ? Math.round((p.w / (p.w + p.l)) * 100) : 0}%</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
