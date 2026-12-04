// Shadow Bounty: each week the strongest Shadow carries a bounty. Race it over one leg; the first to
// finish in fewer darts claims it and the earned-only Bounty Hunter tag. Their name stays on it all week.
// Shown only when the shadow_bounty switch is on for this session (admin preview first).
import { useEffect, useState } from "react";
import { Crosshair, Award } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { GhostRace, postJson, type GVisit, type RaceResult } from "./GhostRun";
import "./ghost-run.css";
import "./bounty.css";

type Bounty = { week: string; targetId: number; targetName: string; targetAvg: number; claimedBy: number | null; claimedName: string | null; claimDarts: number | null; targetDarts: number | null; claimedAt: string | null };
type View = { locked: true; darts: number; needed: number }
  | { locked: false; bounty: Bounty | null; block: "OWN_SHADOW" | "CLAIMED" | null; hunters: number; yourTries: number; yourBest?: number | null; past: Bounty[]; canVoid?: boolean };
type Leg = { visits: GVisit[]; darts: number; finished: boolean };

const weekLabel = (w: string) => `Week of ${new Date(`${w}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;

export function ShadowBounty() {
  const on = useFeature("shadow_bounty");
  const [view, setView] = useState<View | null>(null);
  const [leg, setLeg] = useState<Leg | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(0); // 0 idle, 1 asked to confirm, 2 removing
  const load = () => fetch("/api/shadow-bounty", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(setView).catch(() => {});
  useEffect(() => { if (on) void load(); }, [on]);
  if (!on || !view) return null;
  if (view.locked) return (
    <div className="gr-card sb-card"><div className="gr-top"><span className="gr-tag"><Crosshair size={12} /> Shadow Bounty</span></div>
      <p className="gr-sub">Each week the strongest Shadow carries a bounty. Your Shadow unlocks at {view.needed} darts; you're on {view.darts}.</p></div>
  );
  const b = view.bounty;
  if (!b) return null;
  const hunt = async () => {
    setErr(null);
    try {
      const r = await fetch("/api/shadow-bounty/leg", { credentials: "include", cache: "no-store" });
      const out = await r.json().catch(() => null);
      if (!r.ok) throw new Error(out?.error ?? "Couldn't load the bounty");
      setLeg(out.leg as Leg);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load the bounty"); void load(); }
  };
  return (
    <div className={`gr-card sb-card${b.claimedBy ? " claimed" : ""}`}>
      <div className="gr-top"><span className="gr-tag"><Crosshair size={12} /> Shadow Bounty</span><span className="gr-dim">{weekLabel(b.week)}</span></div>
      <div className="sb-poster">
        <small>WANTED</small>
        <b>{b.targetName}'s Shadow</b>
        <span>The strongest Shadow this week · {b.targetAvg.toFixed(1)} average</span>
        {b.claimedBy && <div className="sb-stamp" aria-label="Claimed">CLAIMED</div>}
      </div>
      <div className="sb-reward"><Award size={15} /><span><b>Reward: BOUNTY HUNTER tag</b><small>Earned only. Never in the Store.</small></span></div>
      {b.claimedBy ? (
        <>
          <p className="sb-claimed">Claimed by <b>{b.claimedName}</b> in {b.claimDarts} darts{b.targetDarts ? `; the Shadow needed ${b.targetDarts}` : ""}. A new bounty goes up on Monday.</p>
          {view.canVoid && (
            <button className={`sb-void${voiding === 1 ? " sure" : ""}`} disabled={voiding === 2} onClick={async () => {
              if (voiding === 0) { setVoiding(1); return; }
              setVoiding(2);
              await fetch(`/api/admin/shadow-bounty/${b.week}/void`, { method: "POST", credentials: "include" }).catch(() => {});
              setVoiding(0); void load();
            }}>{voiding === 1 ? `Tap again: remove ${b.claimedName}'s claim and their tag` : voiding === 2 ? "Removing…" : "Admin: remove claim"}</button>
          )}
        </>
      ) : view.block === "OWN_SHADOW" ? (
        <p className="sb-claimed">Your Shadow carries this week's bounty. Everyone's after it: {view.hunters} hunter{view.hunters === 1 ? "" : "s"} so far.</p>
      ) : (
        <>
          <p className="gr-sub">Race one leg of 501 against {b.targetName}'s Shadow. First to finish in fewer darts claims the bounty. A fresh leg each day.</p>
          <div className="sb-meta"><span>{view.hunters} hunter{view.hunters === 1 ? "" : "s"} so far</span>{view.yourTries > 0 && <span>You: {view.yourTries} tr{view.yourTries === 1 ? "y" : "ies"}{view.yourBest != null ? `, best ${view.yourBest} darts` : ""}</span>}</div>
          <button className="gr-go" onClick={hunt}><Crosshair size={16} /> Hunt the bounty</button>
          {err && <p className="rh-err sb-err">{err}</p>}
        </>
      )}
      {view.past.length > 0 && (
        <div className="sb-past">
          <small>PAST BOUNTIES</small>
          {view.past.map(p => (
            <div key={p.week} className="sb-past-row"><span>{weekLabel(p.week).replace("Week of ", "")}</span><b>{p.targetName}</b><em>{p.claimedName ? `${p.claimedName} · ${p.claimDarts} darts` : "Unclaimed"}</em></div>
          ))}
        </div>
      )}
      {leg && (
        <GhostRace ghost={leg} tag="Bounty hunt" rival={`${b.targetName.toUpperCase()}'S SHADOW`} rivalShort={`${b.targetName}'s Shadow`}
          words={{ beat: "Bounty claimed!", tied: "Dead heat: not quite", lost: "The bounty survives" }} allowAgain={r => r.verdict !== "BEAT"}
          post={async (visits, lastDarts) => {
            const r = await postJson("/api/shadow-bounty/result", { visits, lastDarts });
            if (r.verdict === "BEAT" && !r.claimed) throw new Error("You beat it, but someone claimed it first");
            return { verdict: r.verdict, yourDarts: r.yourDarts, ghostDarts: r.targetDarts } as RaceResult;
          }}
          onClose={() => { setLeg(null); void load(); }} />
      )}
    </div>
  );
}
