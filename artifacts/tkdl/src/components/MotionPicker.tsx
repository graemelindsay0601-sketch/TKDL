import { useEffect, useState } from "react";
import { Gauge } from "lucide-react";
import { getMotionMode, setMotionMode, getMotionCheck, isLite, type MotionMode } from "@/lib/motion-mode";

// Account › Settings: effects for this device. Lite stops moving effects so older tablets stay quick.
export function MotionPicker() {
  const [mode, setMode] = useState<MotionMode>(getMotionMode());
  useEffect(() => { const on = () => setMode(getMotionMode()); window.addEventListener("tkdl-motion", on); return () => window.removeEventListener("tkdl-motion", on); }, []);
  const check = getMotionCheck();
  const pick = (m: MotionMode) => { setMotionMode(m); setMode(m); };
  const status = mode === "auto"
    ? (isLite() ? "Lite is on: this device was running slowly with full effects." : "Full effects: this device runs them smoothly.")
    : mode === "lite" ? "Lite is on for this device." : "Full effects on this device.";
  const opts: [MotionMode, string, string][] = [["auto", "Auto", "Recommended"], ["full", "Full effects", "Snow, twinkles, motion"], ["lite", "Lite", "Faster on older devices"]];
  return (
    <section className="pdc-card p-4">
      <div className="flex items-center gap-2 text-xs uppercase tracking-widest font-black" style={{ fontFamily: "Oswald, sans-serif", color: "#38bdf8" }}>
        <Gauge className="w-4 h-4" /> Effects on this device
      </div>
      <p className="text-xs mt-1.5" style={{ color: "rgba(255,255,255,.45)" }}>
        Lite stops moving effects (snow, twinkling, looping glows) so older tablets respond quickly. Everything else looks the same. This only changes this device.
      </p>
      <div className="grid grid-cols-3 gap-2 mt-3">
        {opts.map(([m, label, sub]) => (
          <button key={m} type="button" onClick={() => pick(m)} className="rounded-xl py-2.5 px-2 text-center transition-colors"
            style={{ border: `1px solid ${mode === m ? "#38bdf8" : "rgba(255,255,255,.12)"}`, background: mode === m ? "rgba(56,189,248,.16)" : "rgba(255,255,255,.03)" }}>
            <span className="block text-sm font-bold" style={{ fontFamily: "Oswald, sans-serif", color: mode === m ? "#fff" : "#cfcade", letterSpacing: ".04em" }}>{label}</span>
            <span className="block text-[10px] mt-0.5" style={{ color: "rgba(255,255,255,.4)" }}>{sub}</span>
          </button>
        ))}
      </div>
      <p className="text-[11px] mt-2.5" style={{ color: "rgba(255,255,255,.55)" }}>
        {status}{mode === "auto" && check ? ` (measured ${check.fps} frames a second)` : ""}
      </p>
    </section>
  );
}
