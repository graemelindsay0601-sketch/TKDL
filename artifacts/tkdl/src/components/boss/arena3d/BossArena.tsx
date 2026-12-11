// Full-screen 3D arena moment for Boss Battle (part 4, behind boss_extras): the entrance before a
// fight, and the finishing blow (or the boss's victory) after it. Tap to skip. If WebGL isn't
// available it simply hands straight back.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { BossPortrait } from "../BossPortrait";
import type { Boss } from "@/lib/boss-battles-data";
import { buildArena, ARENA_MS, type ArenaMode } from "./arena-scene";
import "./arena.css";

export default function BossArena({ boss, mode, kicker, colour, onDone }: { boss: Boss; mode: ArenaMode; kicker: string; colour: string; onDone: () => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const portraitRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(false);
  const finish = () => { if (!doneRef.current) { doneRef.current = true; onDone(); } };

  useEffect(() => {
    let arena: Awaited<ReturnType<typeof buildArena>> | null = null, cancelled = false;
    const svg = portraitRef.current?.querySelector("svg")?.outerHTML ?? "";
    const line = mode === "entrance" ? boss.lines.entrance[0] ?? "" : mode === "win" ? boss.lines.defeated : boss.lines.victory;
    const timer = window.setTimeout(finish, ARENA_MS[mode]);
    (async () => {
      try {
        const a = await buildArena(stageRef.current!, { mode, portraitSvg: svg, name: boss.name,
          kicker: mode === "win" ? "Defeated" : mode === "loss" ? "Boss wins" : kicker, line, colour, bossColour: boss.portrait.eye });
        if (cancelled) a.dispose(); else arena = a;
      } catch { finish(); }
    })();
    return () => { cancelled = true; window.clearTimeout(timer); arena?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Straight into <body>: the page sits in a container with its own stacking, so a fixed overlay inside it can't cover the app bars.
  return createPortal(
    <div className={`bb-arena ${mode}`} onClick={finish} role="dialog" aria-label={`${boss.name}: ${mode === "entrance" ? "entrance" : mode === "win" ? "defeated" : "wins"}`}>
      <div ref={portraitRef} className="bb-arena-src" aria-hidden><BossPortrait spec={boss.portrait} size={120} mood="idle" id={`arena-${boss.id}`} /></div>
      <div ref={stageRef} className="bb-arena-stage" />
      <div className="bb-arena-skip">Tap to {mode === "entrance" ? "fight" : "continue"}</div>
    </div>,
    document.body,
  );
}
