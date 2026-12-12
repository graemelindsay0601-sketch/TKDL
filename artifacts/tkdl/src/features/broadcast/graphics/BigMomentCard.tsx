// TKDL LIVE match highlight (BIG_MOMENT): the standout darts on a board, landing one by one in their real
// beds (the same landing maths as the 3D replay), with a button to watch the visit on the 3D oche.
import { lazy, Suspense, useEffect, useState } from "react";
import { BOARD, SEGMENTS, dartSeed, landing, type ReplayDart } from "@/components/shadow/oche3d/landing";
import type { OcheMatch } from "@/components/shadow/oche3d/OcheReplay";

const OcheReplay = lazy(() => import("@/components/shadow/oche3d/OcheReplay"));
const GOLD = "#ffd24a";
const label = (d: ReplayDart) => (d.val === 0 ? "Miss" : d.seg === 25 ? (d.mult === 2 ? "Bull" : "25") : `${d.mult === 3 ? "T" : d.mult === 2 ? "D" : ""}${d.seg}`);

/** A flat regulation board in SVG, with the darts landing in turn. */
function MiniBoard({ darts, matchId, size }: { darts: ReplayDart[]; matchId: number; size: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => { setShown(0); const t = darts.map((_, i) => window.setTimeout(() => setShown(i + 1), 700 + i * 650)); return () => t.forEach(window.clearTimeout); }, [darts]);
  const k = 100 / BOARD.surround, wedge = 360 / 20;
  const ring = (r0: number, r1: number, colour: (i: number) => string) => SEGMENTS.map((_, i) => {
    const a0 = (i * wedge - wedge / 2 - 90) * Math.PI / 180, a1 = a0 + wedge * Math.PI / 180;
    const p = (r: number, a: number) => `${100 + r * k * Math.cos(a)},${100 + r * k * Math.sin(a)}`;
    return <path key={`${r0}-${i}`} d={`M${p(r0, a0)} A${r0 * k},${r0 * k} 0 0 1 ${p(r0, a1)} L${p(r1, a1)} A${r1 * k},${r1 * k} 0 0 0 ${p(r1, a0)} Z`} fill={colour(i)} />;
  });
  const dark = "#141414", light = "#e3d6b4", red = "#c0222d", green = "#148046";
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label={`Darts: ${darts.map(label).join(", ")}`} style={{ filter: "drop-shadow(0 0 14px rgba(255,210,74,.35))" }}>
      <circle cx="100" cy="100" r="100" fill="#0b0b0c" />
      {ring(BOARD.outerBull, BOARD.trebleIn, i => (i % 2 ? light : dark))}{ring(BOARD.trebleIn, BOARD.trebleOut, i => (i % 2 ? green : red))}
      {ring(BOARD.trebleOut, BOARD.doubleIn, i => (i % 2 ? light : dark))}{ring(BOARD.doubleIn, BOARD.doubleOut, i => (i % 2 ? green : red))}
      <circle cx="100" cy="100" r={BOARD.outerBull * k} fill={green} /><circle cx="100" cy="100" r={BOARD.bull * k} fill={red} />
      {SEGMENTS.map((n, i) => { const a = (i * wedge - 90) * Math.PI / 180, r = (BOARD.doubleOut + 0.026) * k;
        return <text key={n} x={100 + r * Math.cos(a)} y={100 + r * Math.sin(a) + 3} textAnchor="middle" fontSize="9" fill="#dfe3ea" fontFamily="Oswald, sans-serif">{n}</text>; })}
      {darts.slice(0, shown).map((d, i) => { const l = landing(d, dartSeed(matchId, 0, 0, i)); const x = 100 + l.x * k, y = 100 - l.y * k;
        return <g key={i} className="bm-dart"><circle cx={x} cy={y} r="9" fill="rgba(255,210,74,.28)" /><circle cx={x} cy={y} r="3.4" fill={GOLD} stroke="#fff" strokeWidth="1" /></g>; })}
    </svg>
  );
}

export function BigMomentCard({ data, compact }: { data: Record<string, unknown>; compact?: boolean }) {
  const [watch, setWatch] = useState(false);
  const darts = (Array.isArray(data.darts) ? data.darts : []) as ReplayDart[];
  const kind = String(data.momentKind ?? ""), finish = Number(data.finish ?? 0), maxes = Number(data.maximums ?? 0), matchId = Number(data.matchId ?? 0);
  const name = String(data.playerName ?? "Player"), opp = String(data.opponentName ?? "");
  const headline = kind === "BIG_FINISH" ? `${finish} checkout` : maxes > 1 ? `${maxes} × 180` : "180";
  const replay: OcheMatch = { id: matchId, p1: { name }, p2: { name: opp || "Opponent" },
    result: { legs: [{ starter: 0, winner: 0, visits: [{ p: 0, darts, score: darts.reduce((a, d) => a + d.val, 0), left: kind === "BIG_FINISH" ? 0 : 141, ...(kind === "BIG_FINISH" ? { checkout: true } : {}) } as never] }],
      score: [1, 0], winner: 0, avgs: [0, 0] } };
  return (
    <div style={{ display: "flex", gap: compact ? 10 : 18, alignItems: "center", padding: compact ? 12 : 18, borderRadius: 18, maxWidth: compact ? 360 : 520,
      background: "radial-gradient(120% 90% at 90% 0%, rgba(255,210,74,.22), transparent 60%), linear-gradient(165deg, rgba(255,255,255,.06), rgba(8,6,14,.94))",
      border: "1px solid rgba(255,210,74,.5)", boxShadow: "0 0 28px rgba(255,210,74,.18)" }}>
      <MiniBoard darts={darts} matchId={matchId} size={compact ? 118 : 180} />
      <div style={{ minWidth: 0 }}>
        <div style={{ color: GOLD, font: `600 ${compact ? 10 : 12}px Oswald, sans-serif`, letterSpacing: ".22em", textTransform: "uppercase" }}>⚡ Big moment</div>
        <div style={{ font: `700 ${compact ? 26 : 40}px/1 Oswald, sans-serif`, textTransform: "uppercase", marginTop: 4,
          background: "linear-gradient(180deg,#fff,#ffe7a0 55%,#d9a440)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{headline}</div>
        <div style={{ color: "#fff", font: `600 ${compact ? 14 : 18}px Oswald, sans-serif`, textTransform: "uppercase", marginTop: 4 }}>{name}</div>
        {opp && <div style={{ color: "#a9a4bd", fontSize: compact ? 11 : 13 }}>against {opp}</div>}
        <div style={{ color: "#d8d3e6", fontSize: compact ? 11 : 13, marginTop: 4 }}>{darts.map(label).join(" · ")}</div>
        {darts.length > 0 && <button type="button" onClick={() => setWatch(true)} style={{ marginTop: 8, padding: "5px 12px", borderRadius: 999, border: "1px solid rgba(255,210,74,.6)",
          background: "rgba(255,210,74,.12)", color: GOLD, font: "600 11px Oswald, sans-serif", letterSpacing: ".14em", textTransform: "uppercase", cursor: "pointer" }}>▶ Watch in 3D</button>}
      </div>
      {watch && <Suspense fallback={null}><OcheReplay data={replay} tag={kind === "BIG_FINISH" ? "Big finish" : "Maximum"} onClose={() => setWatch(false)} real /></Suspense>}
    </div>
  );
}
