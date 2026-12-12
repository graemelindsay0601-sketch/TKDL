// Career achievements (behind career_achievements): milestones, tiered tracks and story moments, worked
// out on the server from the save's own record. Hidden when the server says they're off (404).
import { useQuery } from "@tanstack/react-query";
import { careerKey } from "./api";
import "./career-achievements.css";

type Item = { key: string; name: string; blurb: string; earned: boolean; season?: number | null; tier?: number; tiers?: number[]; value?: number; next?: number | null };
type Group = { key: "milestones" | "tracks" | "stories"; title: string; items: Item[] };
type Data = { groups: Group[]; earned: number; total: number };

const ART: Record<string, string> = {
  "first-event": "seal-first", "first-win": "seal-one", "first-title": "seal-trophy", "first-pro": "seal-up", "tour-card": "seal-card", "q-school-final": "seal-flame",
  "ranked": "seal-stairs", "first-pro-title": "seal-star", "first-major": "seal-podium", "worlds": "seal-crown", "major-title": "seal-king", "world-champion": "seal-crownskull",
  "top-32": "seal-twostar", "world-no-1": "seal-sun", titles: "seal-trophy", finals: "seal-podium", matches: "seal-swords", ranking: "seal-stairs", prize: "seal-chips",
  seasons: "seal-calendar", decider: "seal-pulse", "decider-king": "seal-bolt", flawless: "seal-shield", "home-title": "seal-house", "abroad-title": "seal-ticket",
  "major-semi": "seal-rosette", "comeback-card": "seal-repeat",
};
const money = (n: number) => `£${n.toLocaleString("en-GB")}`;
const fmt = (key: string, n: number) => key === "prize" ? money(n) : key === "ranking" ? `#${n}` : n.toLocaleString("en-GB");

export function CareerAchievements({ saveId }: { saveId: string }) {
  const q = useQuery({ queryKey: careerKey(saveId, "achievements"), staleTime: 60_000, retry: false,
    queryFn: async (): Promise<Data | null> => { const r = await fetch(`/api/career/saves/${saveId}/achievements`, { credentials: "include" }); return r.ok ? r.json() : null; } });
  const d = q.data;
  if (!d) return null;
  return (
    <section className="cach" aria-labelledby="cach-title">
      <header className="cach-head"><h2 id="cach-title">Career achievements</h2><span>{d.earned} / {d.total}</span></header>
      {d.groups.map(g => (
        <div key={g.key} className={`cach-group ${g.key}`}>
          <h3>{g.title}</h3>
          <ul>{g.items.map(i => (
            <li key={i.key} className={i.earned ? "on" : ""} title={i.blurb}>
              <img src={`/achievements-v2/${ART[i.key] ?? "seal-star"}.webp`} alt="" loading="lazy" />
              <div>
                <b>{i.name}</b>
                <small>{i.blurb}</small>
                {i.tiers ? <>
                  <span className="cach-pips" aria-label={`Tier ${i.tier ?? 0} of ${i.tiers.length}`}>{i.tiers.map((t, n) => <i key={t} className={n < (i.tier ?? 0) ? "on" : ""} />)}</span>
                  <em>{fmt(i.key, i.value ?? 0)}{i.next != null ? ` · next ${fmt(i.key, i.next)}` : " · maxed"}</em>
                </> : <em>{i.earned ? (i.season ? `Season ${i.season}` : "Earned") : "Not yet"}</em>}
              </div>
            </li>
          ))}</ul>
        </div>
      ))}
    </section>
  );
}
