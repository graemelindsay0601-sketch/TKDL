// Tour walk-on: before every tour match, a full-screen face-off. Your walk-on nickname and colours
// on the left, the opponent's flag, average and line on the right, the event and round across the top.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import "./tour-versus.css";

export type VersusSide = { name: string; nickname?: string; a: string; b: string; avg?: number | null; flag?: string; line?: string };

export function TourVersus({ you, opp, event, round, accent, onGo, onBack }: {
  you: VersusSide; opp: VersusSide; event: string; round: string; accent: string; onGo: () => void; onBack: () => void;
}) {
  useEffect(() => { const t = setTimeout(onGo, 5200); return () => clearTimeout(t); }, [onGo]);
  return createPortal(
    <div className="tv-root" style={{ ["--ac" as string]: accent, ["--ya" as string]: you.a, ["--yb" as string]: you.b, ["--oa" as string]: opp.a, ["--ob" as string]: opp.b }} onClick={onGo} role="dialog" aria-label="Walk-on">
      <div className="tv-half tv-you" />
      <div className="tv-half tv-opp" />
      <div className="tv-beams" aria-hidden="true"><i /><i /><i /><i /></div>
      <header className="tv-head"><small>{event}</small><b>{round}</b></header>
      <div className="tv-side tv-l">
        {you.nickname && <div className="tv-nick">“{you.nickname}”</div>}
        <div className="tv-name">{you.name}</div>
        <div className="tv-tag">You</div>
      </div>
      <div className="tv-vs"><span>VS</span></div>
      <div className="tv-side tv-r">
        <div className="tv-flag">{opp.flag}</div>
        {opp.nickname && <div className="tv-nick">“{opp.nickname}”</div>}
        <div className="tv-name">{opp.name}</div>
        {opp.avg != null && <div className="tv-avg"><b>{opp.avg}</b> avg</div>}
        {opp.line && <div className="tv-line">{opp.line}</div>}
      </div>
      <footer className="tv-foot">
        <button className="tv-go" onClick={e => { e.stopPropagation(); onGo(); }}>Game on · bull up</button>
        <button className="tv-back" onClick={e => { e.stopPropagation(); onBack(); }}>← Back to the draw</button>
      </footer>
    </div>,
    document.body,
  );
}
