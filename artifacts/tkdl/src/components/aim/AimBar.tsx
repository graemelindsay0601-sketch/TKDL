// Aim bar on the per-dart pad: what the next dart is thrown at. Starts on the automatic aim
// (T20, or the next dart of the checkout route); a tap changes it for the rest of the visit.
import { Crosshair } from "lucide-react";
import { AIM_CHOICES, ALL_AIMS } from "@/lib/aim";
import "./aim-bar.css";

const nice = (a: string) => (a === "DB" ? "Bull" : a);

export function AimBar({ auto, pick, onPick }: { auto: string; pick: string | null; onPick: (a: string | null) => void }) {
  const current = pick ?? auto;
  const chips = [auto, ...AIM_CHOICES.filter(a => a !== auto)].slice(0, 5);
  const other = !chips.includes(current);
  return (
    <div className="aimbar" role="group" aria-label="Aiming at">
      <span className="aimbar-lab"><Crosshair size={11} /> Aim</span>
      <div className="aimbar-chips">
        {chips.map(a => (
          <button key={a} type="button" className={`aimbar-chip${current === a ? " on" : ""}`} aria-pressed={current === a}
            onClick={() => onPick(a === auto ? null : a)}>
            {nice(a)}{a === auto && <small>auto</small>}
          </button>
        ))}
        <select className={`aimbar-other${other ? " on" : ""}`} aria-label="Other target" value={other ? current : ""}
          onChange={e => e.target.value && onPick(e.target.value === auto ? null : e.target.value)}>
          <option value="">Other…</option>
          {ALL_AIMS.map(a => <option key={a} value={a}>{nice(a)}</option>)}
        </select>
      </div>
    </div>
  );
}
