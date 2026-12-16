import { Link } from "wouter";
import { Flame } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useListPlayers } from "@workspace/api-client-react";
import { TIER_COLORS } from "@/components/tier-badge";
import { GafferArmband } from "@/components/gaffer/Armband";
import { WantedChip } from "@/components/community/WantedChip";
import "./standings-v2.css";

// Season standings in the broadcast style: a strap and title, the leader slab, 2nd and 3rd cards,
// then a slab per player below. Same data as before (the season leaderboard), only the look changed.

export type SeasonEntry = {
  playerId: number; playerName: string; points: number; elo: number; wins: number; losses: number;
  tier: string; title?: string | null; form?: ("W" | "L")[]; positionChange?: number; currentStreak?: number;
  /** Joined mid-month (admin): can't win the title; games against them are left out of the title race. */
  lateJoiner?: boolean;
  /** Only while a late joiner is in the season: points for the title race (null for late joiners). */
  titlePoints?: number | null;
};

/** "LATE JOINER" tag next to a name. */
export function LateTag({ on }: { on?: boolean }) {
  return on ? <span className="sv2-late" title="Joined mid-month: can't win the title, and games against them don't count in the title race">LATE JOINER</span> : null;
}

/** Under a player's points while a late joiner is in: what counts for the title, if it differs. */
function TitleNote({ e, cls }: { e: SeasonEntry; cls?: string }) {
  if (e.lateJoiner) return <span className={`sv2-tnote no ${cls ?? ""}`}>NOT IN TITLE RACE</span>;
  if (typeof e.titlePoints !== "number" || e.titlePoints === e.points) return null;
  return <span className={`sv2-tnote ${cls ?? ""}`}>{e.titlePoints} FOR TITLE</span>;
}

/** While a late joiner is in the season: the title race on title points (games against late joiners left out). */
export function TitleRace({ rows }: { rows: SeasonEntry[] }) {
  if (!rows.some(r => r.titlePoints !== undefined)) return null;
  const race = rows.filter(r => typeof r.titlePoints === "number").map(r => ({ r, t: r.titlePoints as number }))
    .sort((a, b) => b.t - a.t || b.r.elo - a.r.elo).slice(0, 3);
  if (!race.length) return null;
  return (
    <div className="sv2-race">
      <b>TITLE RACE</b>
      {race.map(({ r, t }, i) => <span key={r.playerId}><em>{i + 1}</em> {r.playerName} <strong>{t}</strong></span>)}
      <small>Late joiners can't win the title, and points won or lost against them don't count here.</small>
    </div>
  );
}

/** Points below this put a player in the Danger Zone. */
export const DANGER_POINTS = 10;

const SEEN_KEY = "tkdl:standings-seen";

function useAvatars() {
  const { data } = useListPlayers();
  return useMemo(() => {
    const m = new Map<number, string>();
    for (const p of (data ?? []) as { id: number; avatarUpdatedAt?: string | null }[]) {
      if (p.avatarUpdatedAt) m.set(p.id, `/api/players/${p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`);
    }
    return m;
  }, [data]);
}

function Avatar({ entry, src }: { entry: SeasonEntry; src?: string }) {
  return <div className="sv2-av">{src ? <img src={src} alt="" loading="lazy" /> : entry.playerName.slice(0, 1).toUpperCase()}</div>;
}

function Form({ form }: { form?: ("W" | "L")[] }) {
  if (!form?.length) return null;
  return <span className="sv2-form" aria-label={`Form: ${form.join(" ")}`}>{form.map((r, i) => <i key={i} className={r === "W" ? "w" : "l"}>{r}</i>)}</span>;
}

function Move({ change }: { change?: number }) {
  if (!change) return null;
  return <span className={`sv2-mv ${change > 0 ? "up" : "dn"}`}>{change > 0 ? "▲" : "▼"}{Math.abs(change)}</span>;
}

const titleLine = (e: SeasonEntry) => [e.title ? `"${e.title.replace(/^"|"$/g, "")}"` : null, e.tier].filter(Boolean).join(" · ");

function daysLeftInMonth(now = new Date()) {
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return Math.max(0, end.getDate() - now.getDate());
}

/** "2 pts behind Richard · 1 ahead of Scott · 16 off the top" for the signed-in player. */
export function gapLine(rows: SeasonEntry[], idx: number): string {
  const e = rows[idx]; const above = rows[idx - 1]; const below = rows[idx + 1]; const top = rows[0];
  const parts = [
    above ? (above.points === e.points ? `level with ${above.playerName}` : `${above.points - e.points} pt${above.points - e.points === 1 ? "" : "s"} behind ${above.playerName}`) : "top of the table",
    below ? (below.points === e.points ? `level with ${below.playerName}` : `${e.points - below.points} ahead of ${below.playerName}`) : null,
    idx > 1 && top ? `${top.points - e.points} off the top` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

export function SeasonHero({ rows, meId, seasonName }: { rows: SeasonEntry[]; meId?: number | null; seasonName?: string }) {
  const avatars = useAvatars();
  const [lead, second, third] = rows;
  const month = seasonName?.replace(/\s+\d{4}$/, "") ?? new Date().toLocaleString("en-GB", { month: "long" });
  const days = daysLeftInMonth();
  const meIdx = meId ? rows.findIndex(r => r.playerId === meId) : -1;
  return (
    <div className="sv2-hero">
      <div className="sv2-strap"><div className="live"><b />LIVE</div><div className="ttl">{month} table<em>{rows.length} players</em></div></div>
      <h1 className="sv2-h1">The<br />Standings</h1>
      <div className="sv2-sub">Points first, Elo breaks ties · {days === 0 ? `last day of ${month}` : `${days} day${days === 1 ? "" : "s"} left in ${month}`}</div>
      {lead && (
        <Link href={`/players/${lead.playerId}`} className="sv2-leader">
          <div className="pos">1</div>
          <Avatar entry={lead} src={avatars.get(lead.playerId)} />
          <div className="info">
            <div className="k">Leads the league</div>
            <div className="nm"><span className="t">{lead.playerName}</span>{lead.playerId === meId && <span className="sv2-you">YOU</span>}<LateTag on={lead.lateJoiner} /></div>
            <div className="tt">{titleLine(lead)}</div>
            <Form form={lead.form} />
            <div className="chips"><span className="sv2-chip">{lead.wins}–{lead.losses}</span><span className="sv2-chip">{lead.elo} ELO</span></div>
          </div>
          <div className="pts"><b className={lead.lateJoiner ? "sv2-dim" : ""}>{lead.points}</b><span>PTS{second ? ` · ${lead.points - second.points === 0 ? "LEVEL" : `${lead.points - second.points} CLEAR`}` : ""}</span><TitleNote e={lead} /></div>
        </Link>
      )}
      {(second || third) && (
        <div className="sv2-duo">
          {[second, third].map((e, i) => e && (
            <Link key={e.playerId} href={`/players/${e.playerId}`} className={`sv2-mini ${i === 0 ? "s" : "b"} ${e.playerId === meId ? "me" : ""}`}>
              <div className="p">{i + 2}</div>
              <Avatar entry={e} src={avatars.get(e.playerId)} />
              <div className="n">{e.playerName}</div>
              {e.lateJoiner && <div className="sv2-mini-tag"><LateTag on /></div>}
              <div className="w">{e.wins}–{e.losses} · {e.elo}</div>
              <div className={`v ${e.lateJoiner ? "sv2-dim" : ""}`}>{e.points}</div>
              <TitleNote e={e} cls="mini" />
            </Link>
          ))}
        </div>
      )}
      <TitleRace rows={rows} />
      {meIdx > 0 && meIdx < 3 && <div className="sv2-gap" style={{ marginTop: 8, marginBottom: 0 }}>{gapLine(rows, meIdx)}</div>}
    </div>
  );
}

/** Who moved since this phone last opened the table. Stored per device; first visit shows nothing. */
function useSinceLastLooked(rows: SeasonEntry[]) {
  const [moves, setMoves] = useState<{ name: string; by: number }[]>([]);
  useEffect(() => {
    if (!rows.length) return;
    const now: Record<string, number> = {};
    rows.forEach((r, i) => { now[r.playerId] = i + 1; });
    try {
      const prev = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "null") as Record<string, number> | null;
      if (prev) {
        setMoves(rows.map((r, i) => ({ name: r.playerName, by: prev[r.playerId] ? prev[r.playerId] - (i + 1) : 0 }))
          .filter(m => m.by !== 0).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 5));
      }
      localStorage.setItem(SEEN_KEY, JSON.stringify(now));
    } catch { /* storage off: just no movers strip */ }
  }, [rows]);
  return moves;
}

export function SeasonTable({ rows, meId, glowFor, flairFor }: {
  rows: SeasonEntry[]; meId?: number | null;
  glowFor?: (e: SeasonEntry) => string | undefined; flairFor?: (e: SeasonEntry) => ReactNode;
}) {
  const avatars = useAvatars();
  const moves = useSinceLastLooked(rows);
  const leadPts = Math.max(rows[0]?.points ?? 0, 1);
  const pack = rows.slice(3);
  const firstDanger = pack.findIndex(e => e.points < DANGER_POINTS);
  return (
    <div>
      {moves.length > 0 && (
        <div className="sv2-movers">
          <b>SINCE YOU LAST LOOKED</b>
          {moves.map(m => <span key={m.name}><span className={m.by > 0 ? "sv2-up" : "sv2-dn"}>{m.by > 0 ? "▲" : "▼"}{Math.abs(m.by)}</span> {m.name}</span>)}
        </div>
      )}
      {pack.length > 0 && <div className="sv2-pack"><span>The chasing pack</span><em>Bar = points against the leader</em></div>}
      {pack.map((e, k) => {
        const idx = k + 3; const pos = idx + 1;
        const isMe = e.playerId === meId; const danger = e.points < DANGER_POINTS;
        const glow = glowFor?.(e);
        const style = { "--c": isMe ? "#ff5c8a" : danger ? "#ff6b7d" : TIER_COLORS[e.tier] ?? "#dfe6f3", animationDelay: `${k * 35}ms`,
          ...(glow && !isMe && !danger ? { borderColor: glow, boxShadow: `0 12px 26px rgba(0,0,0,.45), 0 0 22px ${glow}66` } : {}) } as CSSProperties;
        const streak = e.currentStreak ?? 0;
        return (
          <div key={e.playerId}>
            {k === firstDanger && <div className="sv2-zone">Danger zone · under {DANGER_POINTS} pts</div>}
            <Link href={`/players/${e.playerId}`} className={`sv2-slab fade-in-up ${isMe ? "me" : danger ? "danger" : ""}`} style={style}>
              <div className="sv2-wedge"><span className={pos > 9 ? "two" : ""}>{pos}</span></div>
              <Avatar entry={e} src={avatars.get(e.playerId)} />
              <div className="sv2-body">
                <div className="sv2-nm">
                  <span className="t">{e.playerName}</span>
                  {isMe && <span className="sv2-you">YOU</span>}
                  <LateTag on={e.lateJoiner} />
                  <Move change={e.positionChange} />
                  {streak >= 3 && <span className="sv2-fire"><Flame className="w-3 h-3" />{streak}</span>}
                </div>
                <div className="sv2-tt"><GafferArmband playerId={e.playerId} /><WantedChip playerId={e.playerId} />{flairFor?.(e)}<span>{titleLine(e)}</span></div>
                <div className="sv2-chips"><span>{e.wins}–{e.losses}</span><span>{e.elo} ELO</span><Form form={e.form} /></div>
              </div>
              <div className="sv2-pts"><b className={e.lateJoiner ? "sv2-dim" : ""}>{e.points}</b><small>PTS</small><TitleNote e={e} cls="slab" /></div>
              <div className="sv2-bar"><i style={{ width: `${Math.max(3, Math.min(100, (e.points / leadPts) * 100))}%` }} /></div>
            </Link>
            {isMe && <div className="sv2-gap">{gapLine(rows, idx)}</div>}
          </div>
        );
      })}
    </div>
  );
}
