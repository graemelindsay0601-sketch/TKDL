// Rivalries hub: every singles pairing ranked by heat, with levels (Rivals → Bitter → Arch).
// Rules in shared/darts-rules/rivalry-rules.ts; data from GET /api/rivalries.
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { ChevronRight, Flame, Info, Swords } from "lucide-react";
import { RIVALRY_LEVELS } from "@/lib/darts-rules";
import { useAuth } from "@/context/auth";
import { MySeries, SeasonSeries } from "@/components/rivalries/RivalSeries";
import { GrudgeInbox, GrudgeTable } from "@/components/rivalries/Grudges";
import "./rivalries.css";

type Row = {
  aId: number; aName: string; bId: number; bName: string; aWins: number; bWins: number; meetings: number;
  heat: number; level: "sparring" | "rivals" | "bitter" | "arch"; levelName: string; streak: { id: number; name: string; length: number } | null;
  leadChanges: number; lastPlayed: string; lastMatchId: number; lastWinnerId: number; season: { aWins: number; bWins: number };
};
type Filter = "all" | "arch" | "bitter" | "mine" | "sparring";

const ago = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 7 ? `${d} days ago` : d < 60 ? `${Math.floor(d / 7)} week${d < 14 ? "" : "s"} ago` : new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const h2h = (r: Row) => `/h2h?p1=${r.aId}&p2=${r.bId}`;
function streakLine(r: Row) {
  if (!r.streak || r.streak.length < 2) return r.lastWinnerId === r.aId ? `${r.aName} won the last one` : `${r.bName} won the last one`;
  return `${r.streak.name} has won the last ${r.streak.length}`;
}

export function HeatBar({ heat }: { heat: number }) {
  return (
    <div className="rv-heat" title={`Heat ${heat}/100`}>
      <div className="rv-heat-track"><i style={{ width: `${heat}%` }} /></div>
      <span><Flame size={11} />{heat}</span>
    </div>
  );
}

function RivalryCard({ r, me }: { r: Row; me: number | null }) {
  const lead = r.aWins === r.bWins ? null : r.aWins > r.bWins ? "a" : "b";
  return (
    <Link href={h2h(r)} className={`rv-card lvl-${r.level} ${me && (r.aId === me || r.bId === me) ? "mine" : ""}`}>
      <div className="rv-card-top">
        <span className={`rv-badge lvl-${r.level}`}>{r.levelName}</span>
        <em>{r.meetings} meetings · last {ago(r.lastPlayed)}</em>
      </div>
      <div className="rv-card-score">
        <strong className={lead === "a" ? "lead" : ""}>{r.aName}</strong>
        <b><span className={lead === "a" ? "lead" : ""}>{r.aWins}</span>–<span className={lead === "b" ? "lead" : ""}>{r.bWins}</span></b>
        <strong className={`r ${lead === "b" ? "lead" : ""}`}>{r.bName}</strong>
      </div>
      <HeatBar heat={r.heat} />
      <div className="rv-card-foot">
        <span>{streakLine(r)}</span>
        {(r.season.aWins + r.season.bWins) > 0 && <span>This season {r.season.aWins}–{r.season.bWins}</span>}
        <ChevronRight size={14} />
      </div>
    </Link>
  );
}

export default function RivalriesPage() {
  const { user } = useAuth();
  const me = user?.playerId ?? null;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [how, setHow] = useState(false);
  useEffect(() => { fetch("/api/rivalries").then(r => r.ok ? r.json() : Promise.reject()).then(setRows).catch(() => setFailed(true)); }, []);

  const shown = useMemo(() => (rows ?? []).filter(r =>
    filter === "all" ? r.level !== "sparring" : filter === "mine" ? r.aId === me || r.bId === me : r.level === filter), [rows, filter, me]);
  const top = (rows ?? []).find(r => r.level !== "sparring") ?? null;
  const count = (f: Filter) => (rows ?? []).filter(r => f === "all" ? r.level !== "sparring" : f === "mine" ? r.aId === me || r.bId === me : r.level === f).length;

  return (
    <div className="pm-page rv">
      <header className="rv-head">
        <div className="rv-kick"><Swords size={13} />League</div>
        <h1>Rivalries</h1>
        <p>Every pairing in the league, ranked by heat: how often they meet, how close it is and how recently they've played. Singles league games only.</p>
      </header>

      {failed ? <div className="rv-empty">Couldn't load rivalries. Try again in a moment.</div>
        : !rows ? <div className="rv-loading" />
        : <>
          {me && <MySeries me={me} />}
          {me && <GrudgeInbox me={me} />}
          <SeasonSeries me={me} />
          <GrudgeTable />
          {top && (
            <Link href={h2h(top)} className={`rv-hero lvl-${top.level}`}>
              <div className="rv-hero-kick"><Flame size={13} />The fiercest rivalry</div>
              <div className="rv-hero-names">
                <div className={top.aWins >= top.bWins ? "lead" : ""}><strong>{top.aName}</strong><b>{top.aWins}</b></div>
                <span>VS</span>
                <div className={top.bWins >= top.aWins ? "lead" : ""}><strong>{top.bName}</strong><b>{top.bWins}</b></div>
              </div>
              <div className="rv-hero-meta">
                <span className={`rv-badge lvl-${top.level}`}>{top.levelName}</span>
                <span>{top.meetings} meetings</span>
                {top.leadChanges > 0 && <span>Lead swapped {top.leadChanges}×</span>}
              </div>
              <HeatBar heat={top.heat} />
              <div className="rv-hero-foot">{streakLine(top)} · last met {ago(top.lastPlayed)}<ChevronRight size={14} /></div>
            </Link>
          )}

          <div className="rv-filters">
            {([["all", "Rivalries"], ["arch", "Arch"], ["bitter", "Bitter"], ...(me ? [["mine", "Mine"]] : []), ["sparring", "Sparring"]] as [Filter, string][]).map(([f, label]) => (
              <button key={f} type="button" className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{label}<em>{count(f)}</em></button>
            ))}
          </div>

          {shown.length ? <div className="rv-list">{shown.map(r => <RivalryCard key={`${r.aId}:${r.bId}`} r={r} me={me} />)}</div>
            : <div className="rv-empty">{filter === "arch" ? "No Arch Rivals yet. It takes 25+ close meetings and a red-hot run." : filter === "bitter" ? "No Bitter Rivals yet." : filter === "mine" ? "You've not met anyone 3 times yet." : "Nothing here yet."}</div>}

          <button type="button" className="rv-how-btn" onClick={() => setHow(h => !h)}><Info size={13} />How rivalries level up</button>
          {how && (
            <div className="rv-how">
              {RIVALRY_LEVELS.map(l => <div key={l.id}><span className={`rv-badge lvl-${l.id}`}>{l.name}</span><small>{l.how}</small></div>)}
              <p>Heat (0–100) mixes how many times you've met, how close the record is (counting fully from 10 meetings), how recently you played, and how often the lead has swapped. A rivalry cools off if you stop playing each other.</p>
            </div>
          )}
        </>}
    </div>
  );
}
