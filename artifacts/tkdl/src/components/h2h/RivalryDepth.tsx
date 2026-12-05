// Head-to-head in depth: what the recorded legs say about two players' meetings.
// Shown only when the h2h_depth switch is on for this session (admin preview first).
import { useEffect, useState } from "react";
import { Layers } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import "./rivalry-depth.css";

type Side = { legsWon: number; average: number | null; holds: number; held: number; breaks: number; broken: number; deciders: number;
  bestCheckout: number | null; fastestLeg: { darts: number; start: number } | null; oneEighties: number; tons: number };
type Depth = { totalMatches: number; scoredMatches: number; legsPlayed: number; deciders: number; firstLegDecided: { won: number; of: number }; p1: Side; p2: Side };

type Row = { label: string; a: string; b: string; av: number | null; bv: number | null; lower?: boolean };
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "–");

export function RivalryDepth({ p1, p2, p1Name, p2Name }: { p1: number; p2: number; p1Name: string; p2Name: string }) {
  const on = useFeature("h2h_depth");
  const [d, setD] = useState<Depth | null>(null);
  useEffect(() => {
    setD(null);
    if (on && p1 && p2) fetch(`/api/stats/h2h/depth?p1=${p1}&p2=${p2}`, { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setD).catch(() => {});
  }, [on, p1, p2]);
  if (!on || !d) return null;
  if (!d.scoredMatches) return (
    <section className="rd"><span className="rd-tag"><Layers size={12} /> Inside the rivalry</span>
      <p className="rd-empty">None of their meetings were played on the scorer yet, so there are no legs to look inside.</p></section>
  );
  const A = d.p1, B = d.p2;
  const fast = (s: Side) => (s.fastestLeg ? `${s.fastestLeg.darts} darts` : "–");
  const rows: Row[] = [
    { label: "Average v each other", a: A.average?.toFixed(1) ?? "–", b: B.average?.toFixed(1) ?? "–", av: A.average, bv: B.average },
    { label: "Legs won", a: String(A.legsWon), b: String(B.legsWon), av: A.legsWon, bv: B.legsWon },
    { label: "Held throw", a: `${A.holds}/${A.held} · ${pct(A.holds, A.held)}`, b: `${B.holds}/${B.held} · ${pct(B.holds, B.held)}`, av: A.held ? A.holds / A.held : null, bv: B.held ? B.holds / B.held : null },
    { label: "Broke throw", a: String(A.breaks), b: String(B.breaks), av: A.breaks, bv: B.breaks },
    { label: "Deciding legs won", a: String(A.deciders), b: String(B.deciders), av: A.deciders, bv: B.deciders },
    { label: "Best checkout", a: A.bestCheckout != null ? String(A.bestCheckout) : "–", b: B.bestCheckout != null ? String(B.bestCheckout) : "–", av: A.bestCheckout, bv: B.bestCheckout },
    { label: `Fastest leg${A.fastestLeg?.start === 301 && B.fastestLeg?.start !== 501 ? " (301)" : ""}`, a: fast(A), b: fast(B),
      av: A.fastestLeg?.darts ?? null, bv: B.fastestLeg?.darts ?? null, lower: true },
    { label: "180s", a: String(A.oneEighties), b: String(B.oneEighties), av: A.oneEighties, bv: B.oneEighties },
    { label: "100+ visits", a: String(A.tons), b: String(B.tons), av: A.tons, bv: B.tons },
  ];
  const lead = (r: Row): "a" | "b" | null => {
    if (r.av == null || r.bv == null || r.av === r.bv) return r.av != null && r.bv == null ? "a" : r.bv != null && r.av == null ? "b" : null;
    return (r.lower ? r.av < r.bv : r.av > r.bv) ? "a" : "b";
  };
  return (
    <section className="rd">
      <div className="rd-top"><span className="rd-tag"><Layers size={12} /> Inside the rivalry</span>
        <span className="rd-dim">{d.scoredMatches} of {d.totalMatches} meetings scored · {d.legsPlayed} legs</span></div>
      <div className="rd-names"><b className="rd-a">{p1Name}</b><b className="rd-b">{p2Name}</b></div>
      <div className="rd-rows">
        {rows.map(r => { const w = lead(r); return (
          <div key={r.label} className="rd-row">
            <span className={`rd-v rd-va${w === "a" ? " is-lead" : ""}`}>{r.a}</span>
            <small>{r.label}</small>
            <span className={`rd-v rd-vb${w === "b" ? " is-lead" : ""}`}>{r.b}</span>
          </div>); })}
      </div>
      {d.firstLegDecided.of > 0 && (
        <p className="rd-note">The first-leg winner went on to win {d.firstLegDecided.won} of {d.firstLegDecided.of} {d.firstLegDecided.of === 1 ? "match" : "matches"}
          {d.deciders > 0 ? ` · ${d.deciders} went to a deciding leg` : ""}.</p>
      )}
    </section>
  );
}
