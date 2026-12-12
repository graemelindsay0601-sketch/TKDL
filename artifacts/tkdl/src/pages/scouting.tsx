/**
 * Scouting Report ("Darts DNA"): how a player plays, read from the league record. Behind scouting_reports.
 * The numbers and wording come from the shared rules (shared/darts-rules/scouting.ts) via /api/players/:id/scouting.
 */
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Crosshair, Flame, Fingerprint, ShieldAlert, Swords, Target } from "lucide-react";
import { PageHero, PmCard, PmEmpty, Chapter, Tile, TileGrid, Bar } from "@/components/premium/Premium";
import { useAuth } from "@/context/auth";
import type { ScoutReport } from "@/lib/darts-rules";

const TONE = { good: "#22e08a", bad: "#ff4d6d", neutral: "#e4e0f0" } as const;
const ARCH_COLOR: Record<string, string> = { complete: "#ffd24a", scorer: "#ff7a1a", assassin: "#ff2d55", grinder: "#22d3ee", allround: "#a78bfa", unknown: "#8b86a0" };
const ord = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] ?? "th"}`;

function Lines({ items, color, icon }: { items: string[]; color: string; icon: React.ReactNode }) {
  return (
    <PmCard accent={color}>
      <ul className="p-4 space-y-2.5">
        {items.map(t => (
          <li key={t} className="flex gap-2.5 text-sm" style={{ color: "#d9d5e8" }}>
            <span className="mt-0.5 flex-none" style={{ color }}>{icon}</span><span>{t}</span>
          </li>
        ))}
      </ul>
    </PmCard>
  );
}

export default function ScoutingPage() {
  const { id } = useParams<{ id: string }>();
  const pid = Number(id);
  const { user } = useAuth();
  const q = useQuery<ScoutReport>({
    queryKey: ["scouting", pid],
    queryFn: async () => { const r = await fetch(`/api/players/${pid}/scouting`, { credentials: "include" }); if (!r.ok) throw new Error(String(r.status)); return r.json(); },
    enabled: Number.isInteger(pid) && pid > 0,
    retry: false,
  });
  const back = (
    <Link href={`/players/${pid}`} className="inline-flex items-center gap-1.5 text-xs hover:underline" style={{ color: "rgba(255,255,255,0.35)" }}>
      <ArrowLeft className="w-3 h-3" /> Back to profile
    </Link>
  );

  if (q.isLoading) return <div className="p-4 max-w-3xl mx-auto space-y-4">{back}<div className="section-card py-16 text-center animate-pulse" style={{ color: "rgba(255,255,255,.25)", fontFamily: "Oswald, sans-serif" }}>Reading the file…</div></div>;
  if (q.isError || !q.data) return <div className="p-4 max-w-3xl mx-auto space-y-4">{back}<PmEmpty icon={<Fingerprint className="w-6 h-6" />} title="No report" line="There's no scouting report for this player." /></div>;

  const r = q.data;
  const own = user?.playerId === r.player.id;
  const ac = ARCH_COLOR[r.archetype.key] ?? "#ffd24a";
  const wins = r.form.last.filter(x => x === "W").length;

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5">
      {back}
      <PageHero kicker="Scouting report" icon={<Fingerprint className="w-3.5 h-3.5" />} title={r.player.name} accent={ac} accent2="#a855f7"
        sub={`From ${r.matches} league match${r.matches === 1 ? "" : "es"}${r.legs ? `, ${r.legs} with scores entered` : ""}.`}>
        <div className="mt-4 rounded-2xl p-3.5" style={{ background: "rgba(0,0,0,.35)", border: `1px solid ${ac}55` }}>
          <div className="text-[10px] font-black uppercase tracking-[.2em]" style={{ color: ac, fontFamily: "Oswald, sans-serif" }}>Darts DNA</div>
          <div className="pm-chrome uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 24, lineHeight: 1.1 }}>{r.archetype.name}</div>
          <div className="text-sm mt-1" style={{ color: "#c9c4da" }}>{r.archetype.line}</div>
        </div>
        {r.vs && (
          <div className="mt-3 flex items-center gap-2 text-sm" style={{ color: "#c9c4da" }}>
            <Swords className="w-4 h-4" style={{ color: "#ffd24a" }} />
            {r.vs.wins + r.vs.losses > 0
              ? <span>You against {r.player.name}: <b style={{ color: "#fff" }}>{r.vs.wins}–{r.vs.losses}</b></span>
              : <span>You haven't played {r.player.name} in the league yet.</span>}
          </div>
        )}
      </PageHero>

      {r.stats.length > 0 && (
        <>
          <Chapter title="The numbers" accent="#ffd24a" />
          <TileGrid cols={[2, 4]} accent="#ffd24a">
            {r.stats.map(s => (
              <Tile key={s.key} label={s.label} value={s.value} color={TONE[s.tone]}
                note={s.rank ? `${ord(s.rank)} of ${s.of} · league ${s.league}` : s.league ? `League ${s.league}` : "Career total"} />
            ))}
          </TileGrid>
        </>
      )}

      <Chapter title="Form" accent="#22e08a" aside={r.form.streak && r.form.streak.n >= 2 ? <span className="text-xs font-bold" style={{ color: r.form.streak.kind === "W" ? "#22e08a" : "#ff4d6d" }}>{r.form.streak.n} {r.form.streak.kind === "W" ? "wins" : "losses"} in a row</span> : undefined} />
      <PmCard accent="#22e08a">
        <div className="p-4">
          <div className="flex gap-1">
            {r.form.last.map((x, i) => (
              <span key={i} className="w-6 h-6 flex-none rounded-full flex items-center justify-center text-[11px] font-black"
                style={{ fontFamily: "Oswald, sans-serif", background: x === "W" ? "rgba(34,224,138,.18)" : "rgba(255,77,109,.16)", border: `1px solid ${x === "W" ? "#22e08a" : "#ff4d6d"}88`, color: x === "W" ? "#22e08a" : "#ff4d6d" }}>{x}</span>
            ))}
          </div>
          <div className="text-xs mt-2" style={{ color: "#8b86a0" }}>{wins} of the last {r.form.last.length}, oldest first.</div>
        </div>
      </PmCard>

      {r.strengths.length > 0 && (<><Chapter title="Strengths" accent="#22e08a" /><Lines items={r.strengths} color="#22e08a" icon={<Check className="w-4 h-4" />} /></>)}
      {r.weaknesses.length > 0 && (<><Chapter title="Weak spots" accent="#ff4d6d" /><Lines items={r.weaknesses} color="#ff4d6d" icon={<ShieldAlert className="w-4 h-4" />} /></>)}
      {r.beat.length > 0 && (<><Chapter title={own ? "What opponents will try" : "How to beat them"} accent="#ffd24a" /><Lines items={r.beat} color="#ffd24a" icon={<Target className="w-4 h-4" />} /></>)}

      {r.formats.length > 0 && (
        <>
          <Chapter title="By game" accent="#a78bfa" />
          <PmCard accent="#a78bfa">
            <div className="p-4 space-y-3">
              {r.formats.map(f => (
                <div key={f.key}>
                  <div className="flex justify-between text-sm mb-1"><span style={{ color: "#e4e0f0", fontFamily: "Oswald, sans-serif", letterSpacing: ".05em" }}>{f.label}</span><span style={{ color: "#a9a4bd" }}>{f.winPct}% · {f.played} played</span></div>
                  <Bar value={f.winPct / 100} color="#a78bfa" />
                </div>
              ))}
              {r.lateNight && (
                <div className="pt-2 text-xs flex items-center gap-2" style={{ color: "#a9a4bd", borderTop: "1px solid rgba(255,255,255,.07)" }}>
                  <Flame className="w-3.5 h-3.5" style={{ color: "#ff7a1a" }} />
                  First two matches of a night: {r.lateNight.early}% won. After that: {r.lateNight.late}%.
                </div>
              )}
            </div>
          </PmCard>
        </>
      )}

      {(r.targets.treble || r.targets.double) && (
        <>
          <Chapter title="Where the darts go" accent="#22d3ee" aside={<span className="text-xs" style={{ color: "#8b86a0" }}>{r.targets.darts.toLocaleString()} logged darts</span>} />
          <TileGrid cols={[2, 2]} accent="#22d3ee">
            {[
              r.targets.treble && <Tile key="t" label="Favourite treble" value={`T${r.targets.treble.seg}`} color="#22d3ee" note={`${r.targets.treble.share}% of trebles hit`} />,
              r.targets.double && <Tile key="d" label="Favourite double" value={r.targets.double.seg === 25 ? "Bull" : `D${r.targets.double.seg}`} color="#22d3ee" note={`${r.targets.double.share}% of doubles hit`} />,
            ].filter(Boolean) as React.ReactNode[]}
          </TileGrid>
        </>
      )}

      {(r.opponents.best || r.opponents.toughest) && (
        <>
          <Chapter title="Opponents" accent="#ff2d55" />
          <div className="grid grid-cols-2 gap-3">
            {[["Best record against", r.opponents.best, "#22e08a"], ["Toughest opponent", r.opponents.toughest, "#ff4d6d"]].map(([label, o, c]) => o && (
              <Link key={label as string} href={`/players/${(o as any).id}/scouting`}>
                <PmCard accent={c as string}>
                  <div className="p-3.5">
                    <div className="text-[10px] font-black uppercase tracking-[.15em]" style={{ color: c as string, fontFamily: "Oswald, sans-serif" }}>{label as string}</div>
                    <div className="text-lg font-bold uppercase truncate" style={{ fontFamily: "Oswald, sans-serif", color: "#fff" }}>{(o as any).name}</div>
                    <div className="text-xs" style={{ color: "#a9a4bd" }}>{(o as any).wins}–{(o as any).losses}</div>
                  </div>
                </PmCard>
              </Link>
            ))}
          </div>
        </>
      )}

      {r.upsets.pulled + r.upsets.suffered > 0 && (
        <div className="text-xs flex items-center gap-2 px-1" style={{ color: "#8b86a0" }}>
          <Crosshair className="w-3.5 h-3.5" /> Upsets: {r.upsets.pulled} won as the underdog, {r.upsets.suffered} lost as the favourite.
        </div>
      )}
    </div>
  );
}
