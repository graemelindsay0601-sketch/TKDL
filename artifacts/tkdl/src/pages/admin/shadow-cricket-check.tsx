// Testing Grounds: the Cricket Shadow check (Cricket Shadow stage 3). For the chosen player, plays
// 200 seeded solo Cricket legs with their Cricket Shadow and with the ordinary bot at their level,
// and compares marks per dart with the player's own aimed Practice darts. Runs in the browser.
import { useEffect, useState } from "react";
import { Crosshair } from "lucide-react";
import { BOT_LEVELS, botLevelForAverage, getBotConfig, type CricketProfile } from "@/lib/bot-engine";
import { cricketShadowCheck, type CricketCheck } from "@/lib/cricket-shadow-check";

export function CricketShadowCheck({ playerId }: { playerId: string }) {
  const [prof, setProf] = useState<{ cricket?: CricketProfile; computedAvg?: number; playerName?: string; locked?: boolean } | null>(null);
  const [check, setCheck] = useState<CricketCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setProf(null); setCheck(null); setErr(null);
    if (!playerId) return;
    fetch(`/api/players/${playerId}/shadow-profile`, { credentials: "include", cache: "no-store" })
      .then(r => r.json()).then(setProf).catch(() => setErr("Couldn't load the Shadow profile"));
  }, [playerId]);
  const c = prof?.cricket;
  const level = botLevelForAverage(Number(prof?.computedAvg) || 0);
  const run = () => { if (c) setCheck(cricketShadowCheck(c, getBotConfig(level))); };
  const row = (label: string, real: number | null, shadow: number, bot: number) => (
    <tr key={label}><td className="py-1 pr-2 text-white/60">{label}</td><td className="text-right text-white/85">{real ?? "—"}</td><td className="text-right text-[#46dc8c]">{shadow}</td><td className="text-right text-white/55">{bot}</td></tr>
  );
  return (
    <div className="rounded-xl p-3 space-y-2" style={{ background: "rgba(70,220,140,0.05)", border: "1px solid rgba(70,220,140,0.22)" }}>
      <div className="text-xs font-bold text-white/80 flex items-center gap-2"><Crosshair className="w-3.5 h-3.5" />Cricket Shadow check</div>
      {err && <p className="text-xs text-red-300">{err}</p>}
      {prof && !c && <p className="text-xs text-white/40">No Cricket profile: switch on shadow_cricket (admin preview) to see it here.</p>}
      {c && !c.ready && <p className="text-xs text-white/50">{prof?.playerName}: {c.numbers.n} of 60 aimed darts at the numbers. The Shadow plays Cricket as the ordinary bot until then.</p>}
      {c?.ready && (
        <>
          <p className="text-xs text-white/50">{prof?.playerName}: {c.numbers.n} aimed darts at the numbers, {c.bull.n} at the bull. The ordinary bot is the {BOT_LEVELS[level].label} level (from a {Number(prof?.computedAvg).toFixed(1)} average).</p>
          {!check && <button type="button" onClick={run} className="text-xs px-3 py-1.5 rounded-lg" style={{ background: "rgba(70,220,140,0.18)", border: "1px solid rgba(70,220,140,0.45)", color: "#bff5d9" }}>Run 200 seeded legs</button>}
          {check && (
            <>
              <table className="w-full text-xs tabular-nums">
                <thead><tr className="text-white/40"><th className="text-left font-normal"></th><th className="text-right font-normal">Real</th><th className="text-right font-normal">Shadow</th><th className="text-right font-normal">Bot</th></tr></thead>
                <tbody>
                  {row("Marks per dart, numbers", check.real.marksPerDartNumbers, check.shadow.marksPerDartNumbers, check.bot.marksPerDartNumbers)}
                  {row("Marks per dart, bull", check.real.marksPerDartBull, check.shadow.marksPerDartBull, check.bot.marksPerDartBull)}
                  {row("Rounds to close everything", null, check.shadow.roundsToClose, check.bot.roundsToClose)}
                </tbody>
              </table>
              <p className="text-[10px] text-white/40">{check.games} seeded solo legs each (same seed every time). Controlled simulations, not observed results. The Shadow's rates are smoothed a little towards a club-level shape, so small samples sit slightly nearer the middle.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
