// Aim bar on the Cricket pad: which number the next dart is thrown at. Starts on the automatic aim
// (lib/aim.ts cricketAutoAim); a tap changes it for the rest of the visit.
import { Crosshair } from "lucide-react";
import "./aim-bar.css";

export function CricketAimBar({ nums, auto, pick, dead, onPick }: { nums: number[]; auto: number; pick: number | null; dead: (n: number) => boolean; onPick: (n: number | null) => void }) {
  const current = pick ?? auto;
  return (
    <div className="aimbar" role="group" aria-label="Aiming at">
      <span className="aimbar-lab"><Crosshair size={11} /> Aim</span>
      <div className="aimbar-chips">
        {nums.filter(n => !dead(n) || n === current).map(n => (
          <button key={n} type="button" className={`aimbar-chip${current === n ? " on" : ""}`} aria-pressed={current === n}
            onClick={() => onPick(n === auto ? null : n)}>
            {n === 25 ? "Bull" : n}{n === auto && <small>auto</small>}
          </button>
        ))}
      </div>
    </div>
  );
}
