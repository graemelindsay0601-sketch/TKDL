// Tour mode 2.0: the road from the pub to Ally Pally. Your Tour Card, tour rank and ranking points
// up top; a road of six tiers to pick from; each tier's events as posters with the difficulty and the
// ranking points it's worth; and the Order of Merit, ranked by points rather than trophy count.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useLocation } from "wouter";
import { useCurrentPlayer } from "@/context/auth";
import { AlertCircle, Check, ChevronRight, Crown, Lock, RotateCcw, Trophy, Tv2, X } from "lucide-react";
import { TOUR_DIFFS, TOUR_TIERS, orderOfMerit, rankingPoints, tourRank, type TrophyRow } from "@/lib/tour-ranking";
import "./tour.css";

const FORMAT_LABELS: Record<string, string> = { knockout: "Knockout", premier_league: "Premier League" };
const UNLOCK_HINTS: Record<string, (v: string | null) => string> = {
  none: () => "",
  any_tier: v => `Win any Tier ${v} event`,
  tier_count: v => { const [t, n] = (v ?? "").split(":"); return `Win ${n} different Tier ${t} events`; },
  specific_tour: () => "Win the Modus Super Series Finals",
  any_of: () => "Win any Modus Super Series Leg",
  achievement: v => (v === "pdc_tour_card" ? "Earn your Tour Card (win any Q-School event)" : "Requires an achievement"),
};
const TIER_BLURB: Record<number, string> = {
  1: "Back-street boards, three-leg shootouts and bragging rights. Where every career starts.",
  2: "League nights across the county. Tougher fields, longer formats.",
  3: "Bigger stages and players who can actually finish. Win here to get noticed.",
  4: "Four days to earn a Tour Card. Win any Q-School event and the Tour opens up.",
  5: "Floor events and Euro Tour weekends against the best in the world.",
  6: "The televised Majors. Walk-ons, sets, and the Palace.",
};

type TourDef = { id: number; slug: string; name: string; emoji: string; description: string; tier: number; format: string; bracket_size: number; legs_per_match: number;
  sort_order: number; unlock_type: string; unlock_value: string | null; unlocked: boolean; activeRunId: number | null; wonDifficulties?: string[] };

export default function Tour() {
  const [, navigate] = useLocation();
  const me = useCurrentPlayer();
  const [players, setPlayers] = useState<{ id: number; name: string }[]>([]);
  const [pid, setPid] = useState<number | null>(null);
  const [tours, setTours] = useState<TourDef[]>([]);
  const [trophies, setTrophies] = useState<TrophyRow[]>([]);
  const [diffs, setDiffs] = useState<Record<string, string>>({});
  const [tier, setTier] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/players").then(r => r.json()).then((ps: any[]) => {
      const active = ps.filter(p => p.isActive !== false).map(p => ({ id: p.id, name: p.name }));
      setPlayers(active);
      const mine = me ? active.find(p => p.id === me.playerId)?.id : null;
      setPid(mine ?? active[0]?.id ?? null);
    }).catch(() => {});
    fetch("/api/tour/all-trophies").then(r => (r.ok ? r.json() : [])).then(setTrophies).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pid) return;
    setLoading(true);
    fetch(`/api/tour/definitions?playerId=${pid}`).then(r => r.json()).then((data: TourDef[]) => {
      setTours(data);
      setDiffs(Object.fromEntries(data.map(t => [t.slug, nextDiff(t.wonDifficulties ?? [])])));
      // Open on the tier with a live run, else the highest tier with something unlocked
      const live = data.find(t => t.activeRunId);
      const top = Math.max(1, ...data.filter(t => t.unlocked).map(t => t.tier));
      setTier(live?.tier ?? top);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [pid]);

  const merit = useMemo(() => orderOfMerit(trophies), [trophies]);
  const pos = merit.findIndex(m => m.playerId === pid);
  const mine = pos >= 0 ? merit[pos] : null;
  const points = mine?.points ?? 0;
  const rank = tourRank(points);
  const total = tours.length * TOUR_DIFFS.length;
  const won = tours.reduce((n, t) => n + (t.wonDifficulties?.length ?? 0), 0);
  const hasCard = tours.some(t => t.tier >= 4 && (t.wonDifficulties?.length ?? 0) > 0);
  const live = tours.filter(t => t.activeRunId);
  const name = players.find(p => p.id === pid)?.name ?? "";
  const tierMeta = TOUR_TIERS.find(t => t.num === tier) ?? TOUR_TIERS[0];
  const tierTours = tours.filter(t => t.tier === tierMeta.num).sort((a, b) => a.sort_order - b.sort_order);

  async function enter(t: TourDef) {
    if (!pid) return;
    if (t.activeRunId) { navigate(`/tour/${t.activeRunId}`); return; }
    const difficulty = diffs[t.slug] ?? "amateur";
    setStarting(t.slug);
    try {
      const res = await fetch("/api/tour/runs", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: pid, tourSlug: t.slug, difficulty, playerName: name }) });
      if (!res.ok) { const e = await res.json().catch(() => ({})); setStartError(e.error ?? "Couldn't start that event"); return; }
      const { runId } = await res.json();
      navigate(`/tour/${runId}`);
    } catch { setStartError("Couldn't start that event"); } finally { setStarting(null); }
  }

  return (
    <div className="tr-page">
      {startError && (
        <div className="tr-err"><AlertCircle size={16} /><span>{startError}</span><button onClick={() => setStartError(null)} aria-label="Dismiss"><X size={16} /></button></div>
      )}

      {/* ── Hero: your tour career ── */}
      <section className="tr-hero">
        <div className="tr-hero-glow" />
        <div className="tr-kick"><Crown size={13} /> TKDL Tour</div>
        <h1>From the pub oche <em>to Ally Pally</em></h1>
        <label className="tr-player">
          <span>Playing as</span>
          <select value={pid ?? ""} onChange={e => setPid(Number(e.target.value))}>
            {players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="tr-hero-row">
          <div className={`tr-card${hasCard ? " on" : ""}`}>
            <div className="tr-card-top"><span>TKDL</span><b>Tour Card</b></div>
            <div className="tr-card-chip" />
            <div className="tr-card-name">{name || "—"}</div>
            <div className="tr-card-foot"><span>No. {String(pid ?? 0).padStart(4, "0")}</span><span>{hasCard ? "Valid 2026" : "Not yet earned"}</span></div>
            {!hasCard && <div className="tr-card-lock"><Lock size={16} /> Win a Q-School event to earn it</div>}
          </div>
          <div className="tr-stats">
            <div className="tr-rank"><small>Tour rank</small><b>{rank.title}</b></div>
            <div className="tr-rank-bar"><i style={{ width: `${Math.round(rank.progress * 100)}%` }} /></div>
            <div className="tr-rank-next">{rank.next ? <>{rank.toNext} pts to <b>{rank.next.title}</b></> : "Top of the game"}</div>
            <div className="tr-nums">
              <div><b>{points.toLocaleString("en-GB")}</b><small>Ranking pts</small></div>
              <div><b>{pos >= 0 ? `#${pos + 1}` : "–"}</b><small>Order of Merit</small></div>
              <div><b>{won}<i>/{total}</i></b><small>Trophies</small></div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Live runs ── */}
      {live.map(t => {
        const tm = TOUR_TIERS.find(x => x.num === t.tier) ?? TOUR_TIERS[0];
        return (
          <button key={t.slug} className="tr-live" style={{ "--tc": tm.color } as CSSProperties} onClick={() => navigate(`/tour/${t.activeRunId}`)}>
            <span className="tr-live-dot" /><span className="tr-live-emoji">{t.emoji}</span>
            <span className="tr-live-txt"><small>In progress · {tm.label}</small><b>{t.name}</b></span>
            <span className="tr-live-go">Continue <ChevronRight size={15} /></span>
          </button>
        );
      })}

      {/* ── The road: pick a tier ── */}
      <div className="tr-sec"><span>The road</span><em>Six tiers · {tours.length} events</em></div>
      <div className="tr-road" role="tablist" aria-label="Tiers">
        {TOUR_TIERS.map(tm => {
          const ts = tours.filter(t => t.tier === tm.num);
          const done = ts.filter(t => (t.wonDifficulties?.length ?? 0) > 0).length;
          const locked = ts.length > 0 && ts.every(t => !t.unlocked);
          const pct = ts.length ? done / ts.length : 0;
          return (
            <button key={tm.num} role="tab" aria-selected={tier === tm.num} className={`tr-stop${tier === tm.num ? " on" : ""}${locked ? " locked" : ""}`}
              style={{ "--tc": tm.color, "--p": `${pct * 360}deg` } as CSSProperties} onClick={() => setTier(tm.num)}>
              <span className="tr-stop-ring"><span>{locked ? <Lock size={13} /> : tm.num}</span></span>
              <b>{tm.label}</b>
              <small>{done}/{ts.length} won</small>
            </button>
          );
        })}
      </div>

      {/* ── The selected tier's events ── */}
      <section className="tr-venue" style={{ "--tc": tierMeta.color } as CSSProperties}>
        <div className="tr-venue-k">Tier {tierMeta.num} · {tierMeta.venue}</div>
        <h2>{tierMeta.label}</h2>
        <p>{TIER_BLURB[tierMeta.num]}</p>
      </section>
      {loading ? <div className="tr-loading">Loading events…</div> : (
        <div className="tr-events">
          {tierTours.map((t, i) => {
            const locked = !t.unlocked;
            const d = diffs[t.slug] ?? "amateur";
            const wonD = t.wonDifficulties ?? [];
            const wonThis = wonD.includes(d);
            const pts = rankingPoints(t.tier, d);
            return (
              <article key={t.slug} className={`tr-ev${locked ? " locked" : ""}${t.activeRunId ? " live" : ""}`} style={{ "--tc": tierMeta.color, animationDelay: `${i * 0.04}s` } as CSSProperties}>
                <div className="tr-ev-top">
                  <span className="tr-ev-emoji">{t.emoji}</span>
                  <div className="tr-ev-chips">
                    <span>{FORMAT_LABELS[t.format] ?? t.format}</span>
                    <span>{t.bracket_size === 10 ? "10 players" : `${t.bracket_size} players`}</span>
                    <span>{t.legs_per_match} legs</span>
                  </div>
                  <div className="tr-pips" title={`${wonD.length} of 5 difficulties won`}>
                    {TOUR_DIFFS.map(x => <i key={x.key} style={{ background: wonD.includes(x.key) ? x.color : undefined, boxShadow: wonD.includes(x.key) ? `0 0 6px ${x.color}` : undefined }} />)}
                  </div>
                </div>
                <h3>{t.name}</h3>
                <p>{t.description}</p>
                {locked ? (
                  <div className="tr-ev-lock"><Lock size={13} /> {UNLOCK_HINTS[t.unlock_type]?.(t.unlock_value) ?? "Locked"}</div>
                ) : (
                  <>
                    {!t.activeRunId && (
                      <div className="tr-diffs" role="radiogroup" aria-label="Difficulty">
                        {TOUR_DIFFS.map(x => (
                          <button key={x.key} role="radio" aria-checked={d === x.key} className={d === x.key ? "on" : ""} style={{ "--dc": x.color } as CSSProperties}
                            onClick={() => setDiffs(p => ({ ...p, [t.slug]: x.key }))}>
                            {wonD.includes(x.key) && <Check size={10} />}{x.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="tr-ev-foot">
                      {t.activeRunId ? <span className="tr-ev-live">Run in progress</span>
                        : <span className="tr-ev-pts">{wonThis ? "Won on " + TOUR_DIFFS.find(x => x.key === d)?.label : <>+{pts} ranking pts</>}</span>}
                      <button className={`tr-go${t.activeRunId ? " live" : wonThis ? " again" : ""}`} onClick={() => enter(t)} disabled={starting === t.slug}>
                        {starting === t.slug ? <RotateCcw size={14} className="animate-spin" /> : t.activeRunId ? <><Tv2 size={14} /> Continue</> : wonThis ? <><RotateCcw size={13} /> Play again</> : <>Enter <ChevronRight size={14} /></>}
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* ── Order of Merit ── */}
      <div className="tr-sec"><span>Order of Merit</span><em>Tier × difficulty</em></div>
      <section className="tr-oom">
        {merit.length === 0 ? (
          <div className="tr-oom-empty"><Trophy size={26} /><b>No ranking points yet</b><span>Win any event to get on the Order of Merit.</span></div>
        ) : (
          <>
            {merit.slice(0, 10).map((m, i) => <MeritRow key={m.playerId} m={m} i={i} me={m.playerId === pid} />)}
            {pos >= 10 && mine && <><div className="tr-oom-gap">···</div><MeritRow m={mine} i={pos} me /></>}
          </>
        )}
        <div className="tr-oom-key">
          {TOUR_TIERS.map(t => <span key={t.num} style={{ color: t.color }}>T{t.num} {rankingPoints(t.num, "amateur")}–{rankingPoints(t.num, "elite")}</span>)}
        </div>
      </section>
    </div>
  );
}

function MeritRow({ m, i, me }: { m: ReturnType<typeof orderOfMerit>[number]; i: number; me: boolean }) {
  const tm = TOUR_TIERS.find(t => t.num === m.highestTier);
  return (
    <div className={`tr-row${i < 3 ? ` top top${i + 1}` : ""}${me ? " me" : ""}`}>
      <span className="tr-row-pos">{i + 1}</span>
      <span className="tr-row-name"><b>{m.name}</b><small>{tourRank(m.points).title}{tm ? <> · <em style={{ color: tm.color }}>best T{tm.num}</em></> : null}{m.elite ? ` · ${m.elite} elite` : ""}</small></span>
      <span className="tr-row-pts"><b>{m.points.toLocaleString("en-GB")}</b><small>{m.trophies} 🏆</small></span>
    </div>
  );
}

/** Default difficulty: the easiest one not yet won (Elite once they're all won). */
function nextDiff(won: string[]) {
  return TOUR_DIFFS.find(d => !won.includes(d.key))?.key ?? "elite";
}
