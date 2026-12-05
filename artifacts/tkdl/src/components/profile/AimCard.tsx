// "Your aim": how Practice darts land against what they were aimed at (aim recording).
// Behind the aim_recording switch; shows once there are enough aimed darts to say anything.
import { useFetch } from "@/hooks/use-fetch";
import { useFeature } from "@/lib/useFeature";
import { Chapter, PmCard } from "@/components/premium/Premium";
import "./aim-card.css";

type Target = { aim: string; n: number; hit: number; bed: number; neighbours: { seg: number; n: number }[]; other: number };
type Summary = { darts: number; targets: Target[]; doubles: { n: number; hit: number } };
const MIN_DARTS = 30, MIN_PER_TARGET = 6;

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const name = (a: string) => (a === "DB" ? "the bull" : a === "25" ? "the 25" : a);
const bedName = (a: string) => {
  if (a === "DB") return "the 25";
  if (a === "25") return "the bull";
  const seg = a.slice(1), ring = a[0];
  return ring === "S" ? `the treble or double ${seg}` : `single ${seg}`;
};

export function AimCard({ playerId, own }: { playerId: number; own: boolean }) {
  const on = useFeature("aim_recording");
  const { data } = useFetch<Summary>(on ? `/api/players/${playerId}/aim` : null);
  if (!on || !data || data.darts < MIN_DARTS) return null;
  const rows = data.targets.filter(t => t.n >= MIN_PER_TARGET);
  if (!rows.length) return null;
  return (
    <section id="pm-aim" style={{ scrollMarginTop: 64 }}>
      <Chapter title={own ? "Your aim" : "Their aim"} accent="#ffd24a" aside={<span className="pm-chip">{data.darts.toLocaleString("en-GB")} aimed darts</span>} />
      <PmCard accent="#ffd24a" className="p-4">
        <div className="aimc-rows">
          {rows.map(t => {
            const nb = t.neighbours.reduce((n, x) => n + x.n, 0);
            const parts = [
              { k: "hit", v: t.hit }, { k: "bed", v: t.bed }, { k: "nb", v: nb }, { k: "other", v: t.other },
            ];
            const nbNames = t.neighbours.map(x => x.seg).join(" or ");
            return (
              <div key={t.aim} className="aimc-row">
                <div className="aimc-top"><b>Aiming {name(t.aim)}</b><small>{t.n} darts</small></div>
                <div className="aimc-bar" aria-hidden>{parts.map(p => p.v > 0 && <span key={p.k} className={`aimc-${p.k}`} style={{ flexGrow: p.v }} />)}</div>
                <p className="aimc-copy">
                  <span className="aimc-k aimc-hit" />{pct(t.hit, t.n)}% hit it
                  {t.bed > 0 && <> · <span className="aimc-k aimc-bed" />{pct(t.bed, t.n)}% {bedName(t.aim)}</>}
                  {nb > 0 && <> · <span className="aimc-k aimc-nb" />{pct(nb, t.n)}% into {nbNames}</>}
                  {t.other > 0 && <> · <span className="aimc-k aimc-other" />{pct(t.other, t.n)}% elsewhere</>}
                </p>
              </div>
            );
          })}
        </div>
        {data.doubles.n >= MIN_PER_TARGET && (
          <p className="aimc-dbl">Doubles: <b>{data.doubles.hit} of {data.doubles.n}</b> hit when aimed at ({pct(data.doubles.hit, data.doubles.n)}%).</p>
        )}
        <p className="aimc-note">From Practice, darts entered one at a time.</p>
      </PmCard>
    </section>
  );
}
