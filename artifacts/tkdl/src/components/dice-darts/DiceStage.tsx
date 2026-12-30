/** Where the 3D dice are shown. The dice (dice-engine.ts, three.js) load the first time one is needed and are shared by every Dice Darts screen; until then, or on a phone that can't draw them, flat dice stand in. */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isLite } from "@/lib/motion-mode";
import type { DiceEngine, How, Shown } from "./dice-engine";
import { DieFace } from "./DieFace";

const Ctx = createContext<{ engine: DiceEngine | null; failed: boolean }>({ engine: null, failed: true });

export function DiceProvider({ children }: { children: ReactNode }) {
  const [v, setV] = useState<{ engine: DiceEngine | null; failed: boolean }>({ engine: null, failed: false });
  useEffect(() => {
    let off = false, made: DiceEngine | null = null;
    // The lettering on the faces is drawn once, so the font has to be there first.
    const font = Promise.race([document.fonts?.load("700 40px Oswald", "ROLL") ?? Promise.resolve(), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
    void Promise.all([import("./dice-engine"), font]).then(([x]) => { if (off) return; made = new x.DiceEngine(isLite); setV({ engine: made, failed: false }); }).catch(() => { if (!off) setV({ engine: null, failed: true }); });
    return () => { off = true; made?.dispose(); };
  }, []);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

export function DiceStage({ dice, how = "tumble", again = false, className = "", onLand }: { dice: Shown[]; how?: How; /** Throw them even if they already show these sides. */ again?: boolean; className?: string; onLand?: () => void }) {
  const { engine, failed } = useContext(Ctx), host = useRef<HTMLDivElement>(null), land = useRef(onLand);
  land.current = onLand;
  const key = useMemo(() => JSON.stringify(dice), [dice]);
  useEffect(() => { const el = host.current; if (!engine || !el) return; engine.attach(el); engine.onLand = () => land.current?.(); return () => { engine.onLand = null; engine.detach(el); }; }, [engine]);
  useEffect(() => { engine?.show(JSON.parse(key) as Shown[], how, again); }, [engine, key, how, again]);
  return <div ref={host} className={`dd-stage n${dice.length} ${className}`} aria-hidden="true">
    {failed && <div className="flat">{dice.map(d => (d.side ? <DieFace key={d.die} k={d.side} /> : <span key={d.die} className={`dd-die ${d.die}`}><i /></span>))}</div>}
  </div>;
}
