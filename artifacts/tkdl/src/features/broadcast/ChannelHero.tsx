// TKDL LIVE channel home — the hero: the studio playing silently behind the latest show's title, like
// a streaming service's featured title. The camera slowly moves between shots on its own; the hosts
// idle. Falls back to a still gradient if WebGL isn't available or the viewer prefers less motion.
import { useEffect, useRef, useState } from "react";
import { Play, Clock, Layers } from "lucide-react";
import { buildStudio, type Studio, type StudioShot } from "./studio3d/studio-scene";
import { presenterPortraitSrc } from "./presenters/presenter-config";
import { LISTENING_STATE } from "./presenters/presenter-state";
import type { CurrentEdition } from "./types";

const SHOTS: StudioShot[] = ["two", "orbit", "two", "left", "two", "right", "wide"];
// A wide screen has the title over the left side, so stay on shots that leave room for it.
const WIDE_SHOTS: StudioShot[] = ["two", "wide"];

function canRun3D() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

function SilentStudio() {
  const host = useRef<HTMLDivElement>(null);
  const [ok] = useState(canRun3D);
  useEffect(() => {
    if (!ok || !host.current) return;
    let studio: Studio | null = null;
    try {
      studio = buildStudio(host.current, { look: "main", titleOnLeft: true, presenters: { left: presenterPortraitSrc("A", LISTENING_STATE), right: presenterPortraitSrc("B", LISTENING_STATE) } });
      studio.setShot("two", { cut: true });
    } catch { return; }
    let i = 0;
    const timer = window.setInterval(() => { const el = host.current, list = el && el.clientWidth / el.clientHeight > 1.3 ? WIDE_SHOTS : SHOTS; i += 1; studio?.setShot(list[i % list.length], { duration: 3800 }); }, 7000);
    return () => { window.clearInterval(timer); studio?.dispose(); };
  }, [ok]);
  return <div ref={host} className="ch2-hero__studio" aria-hidden="true" />;
}

function runtime(edition: CurrentEdition): string {
  const secs = edition.segments.reduce((n, s) => n + s.dialogue.reduce((m, t) => m + (t.holdSeconds ?? 0), 0), 0);
  if (!secs) return "";
  const mins = Math.max(1, Math.round(secs / 60));
  return `${mins} min`;
}

export function ChannelHero({ edition, onWatch }: { edition: CurrentEdition | null | undefined; onWatch: () => void }) {
  // "TKDL LIVE — Latest Edition, 4 December: New Leader" -> "Latest Edition · 4 December" + "New Leader"
  const raw = edition?.title.replace(/^TKDL LIVE\s*[—-]\s*/, "") ?? "";
  const [when, lead] = raw.includes(":") ? [raw.slice(0, raw.indexOf(":")), raw.slice(raw.indexOf(":") + 1).trim()] : [raw, ""];
  const stories = edition?.segments.filter(s => s.storyId !== null).length ?? 0;
  const length = edition ? runtime(edition) : "";
  return (
    <section className="ch2-hero">
      <SilentStudio />
      <div className="ch2-hero__shade" />
      <div className="ch2-hero__copy">
        <span className="ch2-hero__tag"><span className="live-dot" /> {edition ? "Latest show" : "TKDL LIVE"}</span>
        {edition ? <>
          <h1 style={{ marginTop: 12 }}>{lead || when}</h1>
          <p className="ch2-hero__meta">
            <span>{lead ? when.replace(/,\s*/, " · ") : "Today"}</span>
            {stories > 0 && <span><Layers size={13} /> {stories} stor{stories === 1 ? "y" : "ies"}</span>}
            {length && <span><Clock size={13} /> {length}</span>}
          </p>
        </> : edition === null ? <h1>The next show arrives after the next matches</h1> : <h1>&nbsp;</h1>}
        <button className="ch2-hero__watch" onClick={onWatch}><Play size={18} fill="currentColor" /> Watch</button>
      </div>
    </section>
  );
}
