// Profile themes (Profile 2.0): an earned look for the whole profile page. Everyone sees the
// equipped theme; only the owner sees the picker. Rules in shared/darts-rules/profile-themes.ts.
import { useEffect, useState } from "react";
import { Check, Lock, Palette } from "lucide-react";
import "./profile-themes.css";

export type ThemeRow = { id: string; name: string; how: string; accent: string; unlocked: boolean; tier?: "starter" | "earned" | "hard" | "legendary" };
const TIERS = [["starter", "Starter"], ["earned", "Earned"], ["hard", "Hard"], ["legendary", "Legendary"]] as const;
export function useProfileTheme(playerId: number) {
  const [d, setD] = useState<{ equipped: string; themes: ThemeRow[] } | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    fetch(`/api/players/${playerId}/themes`).then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null));
  }, [playerId, v]);
  return { theme: d?.equipped ?? "match-night", themes: d?.themes ?? [], reload: () => setV(x => x + 1), setLocal: (id: string) => setD(x => x ? { ...x, equipped: id } : x) };
}

export function ThemePicker({ playerId, equipped, themes, onPicked }: { playerId: number; equipped: string; themes: ThemeRow[]; onPicked: (id: string) => void }) {
  const [info, setInfo] = useState<ThemeRow | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!themes.length) return null;
  const pick = async (t: ThemeRow) => {
    setInfo(t); setErr(null);
    if (!t.unlocked || t.id === equipped) return;
    onPicked(t.id); // show it straight away
    const r = await fetch(`/api/players/${playerId}/theme`, { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme: t.id }) });
    if (!r.ok) { setErr("Couldn't save that theme"); onPicked(equipped); }
  };
  const unlocked = themes.filter(t => t.unlocked).length;
  return (
    <div className="pt-picker">
      <div className="pt-head"><span><Palette size={13} />Profile theme</span><em>{unlocked} of {themes.length} unlocked</em></div>
      {TIERS.map(([tier, label]) => {
        const list = themes.filter(t => (t.tier ?? "earned") === tier);
        if (!list.length) return null;
        return (
          <div key={tier}>
            <div className="pt-tier">{label}</div>
            <div className="pt-row">
              {list.map(t => (
                <button key={t.id} type="button" className={`pt-swatch pt-sw-${t.id} ${t.id === equipped ? "on" : ""} ${t.unlocked ? "" : "locked"}`} onClick={() => pick(t)} aria-label={t.name}>
                  {t.id === equipped ? <Check size={16} /> : !t.unlocked ? <Lock size={13} /> : null}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <div className="pt-info">
        {info ? <><strong>{info.name}</strong> · {info.unlocked ? (info.id === equipped ? "On your profile now" : "Unlocked") : `Locked: ${info.how}`}</>
          : <>Earned themes only, nobody can buy them. Tap one to see how it's unlocked.</>}
      </div>
      {err && <div className="pt-err">{err}</div>}
    </div>
  );
}
