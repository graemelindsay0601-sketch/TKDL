// Profile Level and prestige: the level emblem with its XP ring, where XP comes from, the level and
// prestige reward ladders (all exclusive: earned only, never sold) and, at Level 50, the prestige button.
import { useEffect, useState } from "react";
import { Check, ChevronRight, Lock, Sparkles, Star } from "lucide-react";
import { RulesSheet } from "@/components/game-rules/RulesSheet";
import "./profile-level.css";

type Reward = { id: string; name: string; category: string; rarity: string; color: string | null; glow: string | null; gradient: string | null;
  iconKey: string | null; level: number | null; prestige: number | null; owned: boolean };
export type LevelData = {
  xp: number; prestige: number; level: number; into: number; need: number; canPrestige: boolean; maxed: boolean; prestigeLabel: string | null;
  sources: { key: string; label: string; each: string; count: number; xp: number; showCount: boolean }[];
  allSources: { key: string; label: string; each: string }[];
  levelRewards: Reward[]; prestigeRewards: Reward[]; next: Reward | null;
};

export function useLevel(playerId: number) {
  const [d, setD] = useState<LevelData | null>(null);
  const load = () => fetch(`/api/players/${playerId}/level`).then(r => r.ok ? r.json() : null).then(setD).catch(() => {});
  useEffect(() => { setD(null); void load(); }, [playerId]); // eslint-disable-line react-hooks/exhaustive-deps
  return { d, reload: load, set: setD };
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const KIND: Record<string, string> = { STICKER: "Sticker", LEADERBOARD_TAG: "Tag", GLOW: "Row glow", AVATAR_BADGE: "Avatar badge", FRAME: "Frame", BANNER: "Banner", NAME_STYLE: "Name style" };
const fmt = (n: number) => n.toLocaleString("en-GB");

/** Small level pill for the profile header: "LVL 31" with prestige stars. */
export function LevelChip({ d }: { d: LevelData }) {
  return (
    <span className={`pl-chip${d.prestige ? " pres" : ""}`} title={d.prestige ? `Prestige ${d.prestigeLabel} · Level ${d.level}` : `Profile Level ${d.level}`}>
      {d.prestige > 0 && <span className="pl-chip-p"><Star size={10} fill="currentColor" />{d.prestigeLabel}</span>}
      LVL <b>{d.level}</b>
    </span>
  );
}

/** The emblem: level number inside a ring that fills with XP. */
function Emblem({ d, size = 112 }: { d: LevelData; size?: number }) {
  const r = 44, c = 2 * Math.PI * r;
  const pct = d.need ? Math.min(1, d.into / d.need) : 1;
  return (
    <div className={`pl-emblem${d.prestige ? " pres" : ""}${d.level === 50 ? " max" : ""}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient id="pl-arc" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={d.prestige ? "#ff4fd8" : "#19c3c8"} />
            <stop offset="1" stopColor={d.prestige ? "#ffd24a" : "#7fe9ff"} />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r={r} className="pl-track" />
        <circle cx="50" cy="50" r={r} className="pl-arc" stroke="url(#pl-arc)" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 50 50)" />
      </svg>
      <div className="pl-emblem-in">
        <small>Level</small>
        <b>{d.level}</b>
        {d.prestige > 0 && <em>{Array.from({ length: Math.min(d.prestige, 5) }, (_, i) => <Star key={i} size={9} fill="currentColor" />)}{d.prestige > 5 ? `+${d.prestige - 5}` : ""}</em>}
      </div>
    </div>
  );
}

function Swatch({ r }: { r: Reward }) {
  const bg = r.gradient ?? (r.color ? `radial-gradient(circle at 35% 30%, ${r.color}, ${r.glow ?? r.color}55 70%)` : "#2a2638");
  return (
    <span className={`pl-sw ${r.category.toLowerCase()}`} style={{ background: r.category === "NAME_STYLE" || r.category === "LEADERBOARD_TAG" ? "rgba(0,0,0,.35)" : bg,
      boxShadow: r.glow || r.color ? `0 0 12px ${(r.glow ?? r.color)}66` : undefined }}>
      {r.category === "STICKER" && r.iconKey}
      {r.category === "LEADERBOARD_TAG" && <i style={{ color: r.color ?? "#fff" }}>{r.name.slice(0, 3)}</i>}
      {r.category === "NAME_STYLE" && <i style={{ background: r.gradient ?? undefined, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>Aa</i>}
      {r.category === "AVATAR_BADGE" && <Star size={14} fill={r.color ?? "#fff"} color={r.color ?? "#fff"} />}
    </span>
  );
}

function Ladder({ items, at, label }: { items: Reward[]; at: (r: Reward) => string; label: string }) {
  return (
    <div className="pl-ladder" role="list" aria-label={label}>
      {items.map(r => (
        <div key={r.id} role="listitem" className={`pl-step${r.owned ? " on" : ""}`}>
          <span className="pl-step-at">{at(r)}</span>
          <Swatch r={r} />
          <b>{r.name}</b>
          <small>{KIND[r.category] ?? r.category}</small>
          <span className="pl-step-ic">{r.owned ? <Check size={12} /> : <Lock size={11} />}</span>
        </div>
      ))}
    </div>
  );
}

export function ProfileLevel({ playerId, own, data }: { playerId: number; own: boolean; data: ReturnType<typeof useLevel> }) {
  const { d } = data;
  const [how, setHow] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!d) return null;
  const owned = d.levelRewards.filter(r => r.owned).length + d.prestigeRewards.filter(r => r.owned).length;
  const total = d.levelRewards.length + d.prestigeRewards.length;
  const prestige = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/players/${playerId}/prestige`, { method: "POST", credentials: "include" });
      const j = await r.json();
      if (!r.ok) setErr(j.error ?? "Couldn't prestige"); else { data.set(j); setConfirm(false); }
    } catch { setErr("Couldn't prestige"); } finally { setBusy(false); }
  };
  return (
    <section className={`pl-panel${d.prestige ? " pres" : ""}`}>
      <div className="pl-head"><span><Sparkles size={13} /> Profile Level</span><em>{owned} of {total} rewards · earned only</em></div>
      <div className="pl-top">
        <Emblem d={d} />
        <div className="pl-top-txt">
          {d.prestige > 0 && <div className="pl-pres">Prestige {d.prestigeLabel}</div>}
          <div className="pl-lvl">Level {d.level}<span>/50</span></div>
          {d.need > 0 ? (
            <>
              <div className="pl-bar"><i style={{ width: `${Math.min(100, (d.into / d.need) * 100)}%` }} /></div>
              <div className="pl-sub"><b>{fmt(d.into)}</b> / {fmt(d.need)} XP to Level {d.level + 1}</div>
            </>
          ) : (
            <div className="pl-sub gold">{d.maxed ? "Prestige Master. Every reward earned." : "Max level! Prestige when you're ready."}</div>
          )}
          <div className="pl-total">{fmt(d.xp)} XP all-time</div>
        </div>
      </div>

      {d.next && (
        <div className="pl-next">
          <Swatch r={d.next} />
          <div><small>Next reward · {d.next.prestige ? `Prestige ${ROMAN[d.next.prestige]}` : `Level ${d.next.level}`}</small><b>{d.next.name}</b><em>{KIND[d.next.category] ?? d.next.category}</em></div>
        </div>
      )}

      {own && d.canPrestige && (
        <button type="button" className="pl-prestige-go" onClick={() => setConfirm(true)}><Star size={15} fill="currentColor" /> Prestige to {ROMAN[d.prestige + 1]}</button>
      )}

      <div className="pl-sec">Level rewards</div>
      <Ladder items={d.levelRewards} at={r => `Lv ${r.level}`} label="Level rewards" />
      <div className="pl-sec">Prestige rewards <span>reach 50, then start again</span></div>
      <Ladder items={d.prestigeRewards} at={r => ROMAN[r.prestige ?? 0]} label="Prestige rewards" />

      <button type="button" className="pl-how" onClick={() => setHow(true)}>Where your XP comes from <ChevronRight size={14} /></button>

      {how && (
        <RulesSheet kicker="Profile Level" title="Everything counts" accent="#19c3c8" glow="#0d6efd" cta="Got it" art={<Emblem d={d} size={84} />}
          intro="Your whole TKDL history earns XP: league nights, practice, challenges, achievements and more. Levels go to 50, then you can prestige for a star and more rewards."
          sections={[
            { label: "Your XP so far", rows: d.sources.length ? d.sources.map(s => ({ title: `${s.label} · ${fmt(s.xp)} XP`, text: s.showCount ? `${fmt(s.count)} × ${s.each}` : s.each, tone: "good" as const }))
              : [{ title: "Nothing yet", text: "Play a league match to get going." }] },
            { label: "Every way to earn", rows: d.allSources.map(s => ({ title: s.label, text: s.each })) },
            { label: "Prestige", rows: [
              { title: "At Level 50", text: "Choose to prestige: you go back to Level 1 with a prestige star. Your rewards stay." },
              { title: "Ten stars", text: "Each prestige from I to X unlocks its own exclusive reward." },
              { title: "Your call", text: "Prestige is never automatic. Stay at 50 as long as you like." },
            ] },
          ]}
          onClose={() => setHow(false)} />
      )}
      {confirm && (
        <RulesSheet kicker="Prestige" title={`Go to Prestige ${ROMAN[d.prestige + 1]}?`} accent="#ff4fd8" glow="#7f5bff" art={<Star size={44} color="#ffd24a" fill="#ffd24a" />}
          intro={`You go back to Level 1 with a new star. Everything you've unlocked stays yours, and Prestige ${ROMAN[d.prestige + 1]} unlocks straight away.`}
          sections={[{ label: "You'll get", rows: d.prestigeRewards.filter(r => r.prestige === d.prestige + 1).map(r => ({ title: r.name, text: KIND[r.category] ?? r.category, tone: "good" as const })) },
            ...(err ? [{ label: "Problem", rows: [{ title: "Not done", text: err, tone: "bad" as const }] }] : [])]}
          cta={busy ? "Working…" : `Prestige to ${ROMAN[d.prestige + 1]}`} onCta={busy ? () => {} : prestige} onClose={() => setConfirm(false)} />
      )}
    </section>
  );
}
