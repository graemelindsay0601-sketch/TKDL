// Card Mastery: under the Player Card, the four cards' peak bands, what each has earned, how far
// to the next finish, and the two deck rewards. All exclusive: earned only, never sold.
import { useEffect, useState } from "react";
import { Lock, Sparkles } from "lucide-react";
import { CARD_GAME_NAME, MASTERY_BANDS, MASTERY_MIN, type CardGame } from "@/lib/darts-rules";

type Band = "bronze" | "silver" | "gold" | "elite";
export type Mastery = { peaks: Record<CardGame, { overall: number; band: Band } | null>; unlocked: string[] };
export const MASTERY_LABEL: Record<string, string> = { silver: "Silver", gold: "Gold", elite: "Elite" };

export function useMastery(playerId: number) {
  const [m, setM] = useState<Mastery | null>(null);
  useEffect(() => { setM(null); fetch(`/api/players/${playerId}/mastery`).then(r => r.ok ? r.json() : null).then(setM).catch(() => {}); }, [playerId]);
  return m;
}

export function CardMastery({ m, cards }: { m: Mastery; cards: { game: CardGame; overall: number | null }[] }) {
  const have = new Set(m.unlocked);
  const total = 14, got = m.unlocked.length;
  const deck = [
    { id: "frame-cm-full-deck", name: "Full Deck frame", need: "All four cards to Gold (70+)" },
    { id: "banner-cm-elite-deck", name: "Elite Deck banner", need: "All four cards to Elite (80+)" },
  ];
  return (
    <section className="cm-panel">
      <div className="cm-head"><span><Sparkles size={13} /> Card Mastery</span><em>{got} of {total} · earned only</em></div>
      {cards.map(({ game }) => {
        const pk = m.peaks[game];
        const next = MASTERY_BANDS.find(b => !pk || pk.overall < MASTERY_MIN[b]);
        return (
          <div key={game} className="cm-row">
            <b>{CARD_GAME_NAME[game]}</b>
            <div className="cm-pips">
              {MASTERY_BANDS.map(b => <i key={b} className={`cm-pip cm-${b}${pk && pk.overall >= MASTERY_MIN[b] ? " on" : ""}`} title={`${MASTERY_LABEL[b]} ${MASTERY_MIN[b]}+`}>{b[0].toUpperCase()}</i>)}
            </div>
            <small>{!pk ? "No card yet" : next ? `Peak ${pk.overall} · ${MASTERY_MIN[next] - pk.overall} to ${MASTERY_LABEL[next]}` : `Peak ${pk.overall} · mastered`}</small>
          </div>
        );
      })}
      <div className="cm-deck">
        {deck.map(x => (
          <div key={x.id} className={`cm-deck-item${have.has(x.id) ? " on" : ""}`}>
            {have.has(x.id) ? <Sparkles size={13} /> : <Lock size={12} />}
            <div><strong>{x.name}</strong><small>{x.need}</small></div>
          </div>
        ))}
      </div>
      <p className="cm-note">Your card wears the finish for its best-ever band, so a bad patch never takes one away.</p>
    </section>
  );
}
