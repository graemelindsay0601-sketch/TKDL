/**
 * The app's player picker: a tap-button that opens a sheet of player chips, in place of the old "Pick…"
 * dropdowns. Same look as Submit Match and the Match Scorer's 1v1 chips. You (if logged in) come first,
 * then the table order. Tapping the picked player again clears the pick (when `clearable`).
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "lucide-react";

export type PickablePlayer = { id: number; name: string; elo?: number | null; points?: number | null; avatarUpdatedAt?: string | null };

function order<T extends PickablePlayer>(players: T[], meId: number | null | undefined): T[] {
  return [...players].sort((a, b) =>
    Number(b.id === meId) - Number(a.id === meId) || (b.points ?? 0) - (a.points ?? 0) || String(a.name).localeCompare(String(b.name)));
}

export function PlayerPickSheet<T extends PickablePlayer>({ open, title, players, exclude = [], value, meId, accent = "#ff2d55", clearable = true, onPick, onClose }: {
  open: boolean; title: string; players: T[]; exclude?: (number | string)[]; value: number | string | null | undefined;
  meId?: number | null; accent?: string; clearable?: boolean; onPick: (p: T | null) => void; onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  const ex = new Set(exclude.map(String));
  const list = order(players.filter(p => !ex.has(String(p.id)) || String(p.id) === String(value)), meId);
  return createPortal(
    <div className="fixed inset-0 flex items-end sm:items-center justify-center" style={{ zIndex: 10060, background: "rgba(4,3,10,.72)", backdropFilter: "blur(4px)" }} onClick={onClose}>
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-4 pb-6" onClick={e => e.stopPropagation()}
        style={{ maxHeight: "78vh", overflowY: "auto", background: "linear-gradient(180deg, #1a1530, #0c0a16)", border: `1px solid ${accent}66`, boxShadow: `0 -10px 40px ${accent}33`, paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}>
        <div className="flex items-center justify-between mb-3">
          <div className="pm-chrome uppercase" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 20, letterSpacing: ".05em" }}>{title}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: "rgba(255,255,255,.06)", color: "#cfcade" }}><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {list.map(p => {
            const on = String(p.id) === String(value);
            return (
              <button key={p.id} type="button" onClick={() => { onPick(on && clearable ? null : p); onClose(); }}
                className="text-left active:scale-[.97] transition-all"
                style={{
                  borderRadius: 14, padding: "9px 8px 8px", border: "1px solid transparent",
                  background: `linear-gradient(160deg, ${on ? accent + "33" : "rgba(255,255,255,.05)"}, rgba(20,17,30,.97) 60%) padding-box, linear-gradient(160deg, ${on ? accent : "rgba(255,255,255,.18)"}, rgba(255,255,255,.05) 50%, ${on ? accent + "55" : "rgba(255,255,255,.08)"}) border-box`,
                  boxShadow: on ? `0 0 16px ${accent}44` : undefined,
                }}>
                <div className="uppercase truncate leading-tight" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 13, color: on ? accent : "#fff" }}>{p.name}</div>
                <div className="leading-tight" style={{ fontSize: 10, color: on ? accent : "#8b86a0", fontFamily: "Oswald, sans-serif", letterSpacing: ".06em" }}>
                  {on ? (clearable ? "PICKED · TAP TO CLEAR" : "PICKED") : p.id === meId ? "YOU" : p.elo != null ? `${p.points != null ? `${p.points}PTS · ` : ""}${p.elo}` : ""}
                </div>
              </button>
            );
          })}
        </div>
        {list.length === 0 && <div className="py-6 text-center text-sm" style={{ color: "#8b86a0" }}>Nobody left to pick.</div>}
      </div>
    </div>,
    document.body,
  );
}

/** A slot that shows the picked player (or "Tap to pick") and opens the sheet. Drop-in for a player <select>. */
export function PlayerPickButton<T extends PickablePlayer>({ label, players, value, onChange, exclude, meId, accent = "#ff2d55", placeholder = "Tap to pick", clearable = true, sub, align = "left", compact = false }: {
  label?: string; players: T[]; value: number | string | null | undefined; onChange: (p: T | null) => void;
  exclude?: (number | string)[]; meId?: number | null; accent?: string; placeholder?: string; clearable?: boolean;
  sub?: (p: T) => string; align?: "left" | "right"; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const picked = players.find(p => String(p.id) === String(value ?? ""));
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="w-full flex items-center gap-2 transition-all active:scale-[.98]"
        style={{
          textAlign: align, justifyContent: "space-between", borderRadius: compact ? 999 : 14, padding: compact ? "0 12px" : "9px 12px", minHeight: compact ? 42 : 52,
          border: "1px solid transparent",
          background: `linear-gradient(180deg, ${accent}${picked ? "30" : "14"}, ${accent}08) padding-box, linear-gradient(180deg, ${accent}${picked ? "cc" : "66"}, ${accent}33) border-box`,
          boxShadow: picked ? `0 0 16px ${accent}33` : undefined,
        }}>
        <span className="min-w-0 flex-1" style={{ order: align === "right" ? 2 : 1 }}>
          {label && !compact && <span className="block text-[10px] font-bold uppercase" style={{ fontFamily: "Oswald, sans-serif", letterSpacing: ".12em", color: accent }}>{label}</span>}
          <span className="block uppercase truncate" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 15, letterSpacing: ".04em", color: picked ? "#fff" : "rgba(255,255,255,.45)" }}>
            {picked ? picked.name : placeholder}
          </span>
          {picked && sub && !compact && <span className="block text-[11px] truncate" style={{ color: "rgba(255,255,255,.4)", fontFamily: "Oswald, sans-serif" }}>{sub(picked)}</span>}
        </span>
        <ChevronDown className="w-4 h-4 shrink-0" style={{ color: accent, order: align === "right" ? 1 : 2 }} />
      </button>
      <PlayerPickSheet open={open} title={label ? `Pick ${label}` : "Pick a player"} players={players} exclude={exclude} value={value} meId={meId}
        accent={accent} clearable={clearable} onPick={onChange} onClose={() => setOpen(false)} />
    </>
  );
}
