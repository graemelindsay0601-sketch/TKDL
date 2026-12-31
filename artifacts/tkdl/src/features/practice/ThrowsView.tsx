// Every dart of a party or group game, one person at a time (Graeme, 30 Dec 2026: these games only kept the winner).
import { useState } from "react";
import { Crown } from "lucide-react";
import type { ThrownVisit } from "@/lib/dart-log";
import { throwLabel, throwStats } from "./session-rows";

/** `winner`: whose name gets the crown; a team can have several. */
export function ThrowsView({ throws, names, winner, title = "Every dart" }: { throws: ThrownVisit[]; names: string[]; winner: number | number[] | null; title?: string }) {
  const won = winner === null ? [] : Array.isArray(winner) ? winner : [winner];
  const [who, setWho] = useState(won.find(w => throws.some(v => v[0] === w)) ?? throws[0][0]);
  const visits = throws.filter(v => v[0] === who).map(v => v[1]);
  const st = throwStats(throws, who);
  return (
    <section className="pt-wrap" aria-label="Every dart">
      <div className="tn-ts-sub"><span className="pm-lab">{title}</span><span className="pm-hair" /></div>
      <div className="pt-who" role="tablist">
        {names.map((n, i) => <button key={i} type="button" role="tab" aria-selected={who === i} className={who === i ? "on" : ""} onClick={() => setWho(i)}>
          {n}{won.includes(i) && <Crown size={12} />}<small>{throwStats(throws, i).darts}</small></button>)}
      </div>
      <div className="pt-card">
        <dl className="pt-nums">
          {([["Darts", st.darts], ["Trebles", st.trebles], ["Doubles", st.doubles], ["Bulls", st.bulls], ["Missed", st.misses]] as const).map(([k, v]) => <div key={k}><dd className="pm-num">{v}</dd><dt>{k}</dt></div>)}
        </dl>
        {st.favourite && <p className="pt-fav">Hit most: <b>{st.favourite}</b></p>}
        {visits.length ? <ol className="pt-visits">
          {visits.map((v, i) => <li key={i}><small>{i + 1}</small><span>{v.map((d, k) => <b key={k} className={d[0] === 0 ? "miss" : d[0] === 25 ? "bull" : d[1] === 3 ? "tre" : d[1] === 2 ? "dbl" : ""}>{throwLabel(d)}</b>)}</span></li>)}
        </ol> : <p className="pt-fav">{names[who]} didn't throw a dart in this one.</p>}
      </div>
    </section>
  );
}
