// "How it works" explainers for the Hub's league systems (League Target, The Gaffer, Wanted).
// Each opens the shared themed rules sheet: what it is, how to take part, and what every unlock
// needs. Rules text mirrors the server rules (league-target.ts, gaffer.ts, oche-extras.ts).
import { useState } from "react";
import { Crown, Crosshair, HelpCircle, Target } from "lucide-react";
import { RulesSheet, type RulesSection } from "@/components/game-rules/RulesSheet";
import "./hub.css";

type Step = { hits: number; name: string; category: string; owned?: boolean };
const KIND: Record<string, string> = { LEADERBOARD_TAG: "Tag", BANNER: "Banner", FRAME: "Frame", CLUBHOUSE_ROOM: "Clubhouse room", NAME_STYLE: "Name style", STICKER: "Sticker" };
const ladderRows = (steps: Step[], what: (n: number) => string): RulesSection["rows"] =>
  steps.map(s => ({ title: `${s.name} · ${KIND[s.category] ?? s.category}`, text: `${what(s.hits)}${s.owned ? " · You've got this" : ""}`, tone: s.owned ? "good" : undefined }));

/** A small "How it works" pill that opens an explainer. */
export function HowButton({ onClick, accent }: { onClick: () => void; accent: string }) {
  return (
    <button type="button" onClick={onClick} className="hub-how" style={{ ["--hh" as string]: accent }}>
      <HelpCircle className="w-3.5 h-3.5" /> How it works
    </button>
  );
}

export function useExplainer() {
  const [open, setOpen] = useState<null | { focus?: string }>(null);
  return { open, show: (focus?: string) => setOpen({ focus }), close: () => setOpen(null) };
}

export function LeagueTargetExplainer({ label, blurb, minMatches, ladder, focus, onClose }: {
  label: string; blurb: string; minMatches: number; ladder: Step[]; focus?: string; onClose: () => void;
}) {
  const f = ladder.find(s => s.name === focus);
  return (
    <RulesSheet kicker="League Target" title={f ? f.name : "One target, the whole league"} accent="#19c3c8" glow="#0d6efd" cta="Got it"
      art={<Target size={44} color="#19c3c8" />}
      intro={f ? `${KIND[f.category] ?? f.category}. Unlocked when you've helped hit ${f.hits === 1 ? "a League Target" : `${f.hits} League Targets`}.${f.owned ? " You've already got it." : ""}`
        : "Every month the league shares one target. Play your part and everyone who did gets the credit when it's hit."}
      sections={[
        { label: "How it works", rows: [
          { title: "This month", text: `${label}: ${blurb}` },
          { title: "Take part", text: `Play at least ${minMatches} league matches this month. That puts you in the share.`, tone: "good" },
          { title: "If it's hit", text: "Everyone in the share banks one target hit. Hits add up month after month, and they never reset." },
          { title: "Fair targets", text: "Each target is set from the league's last two months, so it's always reachable but never a gimme." },
        ] },
        { label: "Unlocks (League Targets only, never in the Store)", rows: ladderRows(ladder, n => `Help hit ${n === 1 ? "1 League Target" : `${n} League Targets`}`) },
      ]}
      onClose={onClose} />
  );
}

const CHALLENGES = [
  ["Meet the League", "Players who face 3 different opponents"], ["180 Hunt", "180s thrown in league matches on the scorer"],
  ["Game of the Month", "League matches in the Gaffer's chosen game"], ["Revenge Month", "Wins over whoever beat you last time"],
  ["Finishing School", "The league's checkout % on the scorer"], ["Drill Squad", "Daily drills done across the league"],
];

export function GafferExplainer({ squad, gaffer, contributes, focus, onClose }: {
  squad: Step[]; gaffer: Step[]; contributes?: string; focus?: string; onClose: () => void;
}) {
  const f = [...squad, ...gaffer].find(s => s.name === focus);
  const isGaffer = f && gaffer.includes(f);
  return (
    <RulesSheet kicker="The Gaffer" title={f ? f.name : "The league's monthly captain"} accent="#22c55e" glow="#ffd24a" cta="Got it"
      art={<Crown size={44} color="#ffd24a" />}
      intro={f ? `${KIND[f.category] ?? f.category}. ${isGaffer ? `Be the Gaffer when ${f.hits === 1 ? "your challenge is hit" : `${f.hits} of your challenges are hit`}.` : `Help hit ${f.hits === 1 ? "a Gaffer's challenge" : `${f.hits} Gaffer challenges`}.`}${f.owned ? " You've already got it." : ""}`
        : "Each month the league votes in a Gaffer. They set the squad a challenge, and everyone who pitches in shares the reward."}
      sections={[
        { label: "How it works", rows: [
          { title: "The vote", text: "In the last 5 days of the month, vote for next month's Gaffer. Anyone with 3+ matches that month can stand. No votes? It goes to whoever played most." },
          { title: "The challenge", text: "The Gaffer picks one challenge and how hard to make it (Steady, Push or All in) in the first 2 days. If they don't, it's Meet the League." },
          { title: "Join the squad", text: contributes ? `This month: ${contributes.toLowerCase()}. Do that and you're in the squad.` : "Do your bit for the challenge and you're in the squad.", tone: "good" },
          { title: "If it's hit", text: "The whole squad banks a hit, and the Gaffer banks one as Gaffer. Both add up over the months." },
        ] },
        { label: "Squad unlocks", rows: ladderRows(squad, n => `Help hit ${n === 1 ? "1 Gaffer challenge" : `${n} Gaffer challenges`}`) },
        { label: "Gaffer unlocks", rows: ladderRows(gaffer, n => `Be the Gaffer when ${n === 1 ? "your challenge is hit" : `${n} of your challenges are hit`}`) },
        { label: "The challenge menu", rows: CHALLENGES.map(([t, d]) => ({ title: t, text: d })) },
      ]}
      onClose={onClose} />
  );
}

export function WantedExplainer({ onClose }: { onClose: () => void }) {
  return (
    <RulesSheet kicker="Wanted" title="Bounties" accent="#e0b25a" glow="#ff6a00" cta="Got it"
      art={<Crosshair size={44} color="#e0b25a" />}
      intro="When someone's on top of the league, a bounty goes on their head. Beat them and it's yours."
      sections={[
        { label: "Who gets a bounty", rows: [
          { title: "Top of the table", text: "Whoever's leading the singles league." },
          { title: "On a run", text: "Anyone who's won 5+ league games in a row." },
          { title: "Call-out king", text: "Whoever's on a 3+ call-out winning streak." },
        ] },
        { label: "How to claim it", rows: [
          { title: "Beat them", text: "Win a singles league match against them. The bounty's yours the moment the result is saved.", tone: "good" },
          { title: "It grows", text: "Bronze when it's placed, Silver after a week unclaimed, Gold after two.", tone: "warn" },
          { title: "It can slip away", text: "If they stop qualifying (lose the lead or their run ends), the bounty comes off." },
        ] },
        { label: "Rewards (never in the Store)", rows: [
          { title: "Bronze bounty", text: "BOUNTY HUNTER tag" },
          { title: "Silver bounty", text: "BOUNTY HUNTER tag + Wanted frame" },
          { title: "Gold bounty", text: "All of the above + Gold Bounty name style" },
        ] },
      ]}
      onClose={onClose} />
  );
}
