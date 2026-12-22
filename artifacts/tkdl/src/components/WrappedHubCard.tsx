import { Link } from "wouter";
import { useFeature } from "@/lib/useFeature";

/** Hub banner for TKDL Wrapped (shows only while the "wrapped" switch is on, for admins in preview). */
export function WrappedHubCard() {
  const on = useFeature("wrapped");
  if (!on) return null;
  const year = new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear();
  return (
    <Link href="/wrapped" className="block relative overflow-hidden rounded-2xl p-4 fade-in-up"
      style={{ background: "radial-gradient(120% 140% at 0% 0%, #5a0d33 0%, #1a0717 55%, #0b0710 100%)", border: "1px solid rgba(255,210,74,.38)", boxShadow: "0 0 30px rgba(255,0,92,.15)" }}>
      <div aria-hidden className="absolute rounded-full" style={{ width: 240, height: 240, right: -90, top: -90,
        background: "repeating-conic-gradient(from -9deg, rgba(255,0,92,.22) 0 18deg, rgba(255,255,255,.03) 18deg 36deg)",
        WebkitMask: "radial-gradient(circle, transparent 0 34%, #000 34.5% 37%, transparent 37.5% 58%, #000 58.5% 62%, transparent 62.5%)",
        mask: "radial-gradient(circle, transparent 0 34%, #000 34.5% 37%, transparent 37.5% 58%, #000 58.5% 62%, transparent 62.5%)" }} />
      <div className="relative flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div style={{ font: "700 11px/1 Oswald, sans-serif", letterSpacing: ".3em", color: "#ffd24a" }}>TKDL WRAPPED</div>
          <div style={{ font: "700 30px/1 Oswald, sans-serif", marginTop: 6, color: "#fff" }}>YOUR {year} IN DARTS</div>
          <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.65)", marginTop: 5 }}>Champions, moments, rivalries, awards and your own year.</div>
        </div>
        <div className="shrink-0 rounded-xl px-3 py-2" style={{ background: "linear-gradient(180deg,#ffe07a,#f2b521)", color: "#1a1205", font: "700 13px/1 Oswald, sans-serif", letterSpacing: ".12em" }}>WATCH</div>
      </div>
    </Link>
  );
}
