import { useState } from "react";
import { Link } from "wouter";
import { Crosshair } from "lucide-react";
import { WantedExplainer } from "@/components/hub/Explainers";
import { useFetch } from "@/hooks/use-fetch";
import "./league-cards.css";

export type Bounty = { id: number; playerId: number; name: string; reason: string; reasonText: string; level: 1 | 2 | 3; levelName: string; since: string };

export function useBounties(): Bounty[] {
  const { data } = useFetch<Bounty[]>("/api/community/bounties");
  return data ?? [];
}

/** "WANTED" chip next to a player with a live bounty on them (Standings, profile). Tap it to see what it means. */
export function WantedChip({ playerId, size = "sm" }: { playerId: number | null | undefined; size?: "sm" | "lg" }) {
  const b = useBounties().find(x => x.playerId === playerId);
  const [open, setOpen] = useState(false);
  if (!b) return null;
  return (
    <>
      <button type="button" className={`lc-wanted l${b.level}${size === "lg" ? " lg" : ""}`} onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        title={`${b.levelName} bounty: ${b.reasonText}. Beat them in a league match to claim it.`}>
        <Crosshair className={size === "lg" ? "w-3.5 h-3.5" : "w-2.5 h-2.5"} />Wanted
      </button>
      {open && <WantedExplainer onClose={() => setOpen(false)} />}
    </>
  );
}

const LEVEL_NEXT: Record<number, string> = { 1: "Silver", 2: "Gold" };
const REWARD: Record<number, string> = { 1: "BOUNTY HUNTER tag", 2: "BOUNTY HUNTER tag + Wanted frame", 3: "Tag, Wanted frame + Gold Bounty name" };

/** Hub: the Wanted board. A poster for every live bounty, what it's for, what it pays and how to claim it. */
export function WantedBoard({ me }: { me?: number | null }) {
  const list = useBounties();
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  return (
    <section className="wb-board" data-testid="wanted-board">
      {open && <WantedExplainer onClose={() => setOpen(false)} />}
      <header className="wb-head">
        <span className="wb-kick"><Crosshair className="w-4 h-4" /> Wanted</span>
        <button type="button" className="hub-how" style={{ ["--hh" as string]: "#e0b25a" }} onClick={() => setOpen(true)}>How it works</button>
      </header>
      <div className="wb-list">
        {list.map(b => {
          const days = Math.max(0, 7 * b.level - Math.floor((Date.now() - new Date(b.since).getTime()) / 86400000));
          return (
            <div key={b.id} className={`wb-poster l${b.level}`}>
              <div className="wb-top"><span>Wanted</span><em>{b.levelName} bounty</em></div>
              <Link href={`/players/${b.playerId}`} className="wb-name">{b.name}</Link>
              <div className="wb-why">{b.reasonText}</div>
              <div className="wb-reward"><b>Reward</b>{REWARD[b.level]}</div>
              <div className="wb-foot">
                {b.playerId === me ? "That's you. Keep winning." : "Beat them in a league match to claim it."}
                {b.level < 3 && <span> Goes {LEVEL_NEXT[b.level]} in {days} day{days === 1 ? "" : "s"}.</span>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
