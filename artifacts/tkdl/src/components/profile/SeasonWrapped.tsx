// Season Wrapped (Profile 2.0): a player's season as full-screen story slides (tap or swipe),
// ending on a shareable summary. Data from GET /players/:id/wrapped?season=.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { ChevronRight, Share2, Sparkles, X } from "lucide-react";
import { shareCard } from "@/lib/share-card";
import "./season-wrapped.css";

type W = {
  playerName: string; seasonId: number; seasonName: string; seasonType: string; active: boolean; position: number | null; champion: boolean;
  played: number; wins: number; losses: number; winPct: number; eloChange: number;
  bestNight: { date: string; wins: number; losses: number } | null;
  mostPlayed: { name: string; id: number; played: number; wins: number; losses: number } | null;
  bunny: { name: string; id: number; wins: number } | null; nemesis: { name: string; id: number; losses: number } | null;
  t180s: number; bestLeg: { darts: number; opponent: string; matchId: number } | null; biggestScalp: { elo: number; opponent: string; matchId: number } | null;
  longestRun: number; upsets: number; games: { game: string; played: number }[]; persona: { title: string; why: string };
};
type Season = { id: number; name: string; active: boolean; type: string; games: number };
export type WrappedData = { seasons: Season[]; wrapped: W | null };

const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10]}`;
const typeName = (t: string) => t === "doubles" ? "Doubles" : t === "shift_wars" ? "Shift Wars" : "Singles";
const nice = (d: string) => new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

export function useWrapped(playerId: number, season: number | null) {
  const [d, setD] = useState<WrappedData | null>(null);
  useEffect(() => {
    setD(null);
    fetch(`/api/players/${playerId}/wrapped${season ? `?season=${season}` : ""}`).then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null));
  }, [playerId, season]);
  return d;
}

/** The slides. Each is a big stat with a line of context. */
function slidesFor(w: W) {
  const s: { key: string; tone: string; kicker: string; big: string; line: string; sub?: string; link?: string }[] = [];
  s.push({ key: "intro", tone: "gold", kicker: `${w.seasonName} · ${typeName(w.seasonType)}`, big: w.playerName, line: w.active ? "Your season so far, wrapped." : "Your season, wrapped.", sub: `${w.played} league game${w.played === 1 ? "" : "s"}` });
  s.push({ key: "record", tone: w.winPct >= 50 ? "green" : "pink", kicker: "The record", big: `${w.wins}–${w.losses}`,
    line: `${w.winPct}% of games won`, sub: w.position ? `${w.champion ? "Champion" : `${ordinal(w.position)} in the table`}${w.active ? " right now" : ""}` : undefined });
  s.push({ key: "elo", tone: w.eloChange >= 0 ? "blue" : "pink", kicker: "ELO this season", big: `${w.eloChange >= 0 ? "+" : ""}${w.eloChange}`,
    line: w.eloChange >= 40 ? "A proper climb." : w.eloChange >= 0 ? "Heading the right way." : "One to build on next season." });
  if (w.bestNight) s.push({ key: "night", tone: "purple", kicker: "Your best day", big: `${w.bestNight.wins} win${w.bestNight.wins === 1 ? "" : "s"}`,
    line: nice(w.bestNight.date), sub: w.bestNight.losses ? `and ${w.bestNight.losses} loss${w.bestNight.losses === 1 ? "" : "es"}` : "without losing one" });
  if (w.mostPlayed) s.push({ key: "rival", tone: "cyan", kicker: "Most played", big: w.mostPlayed.name, line: `${w.mostPlayed.played} games · you went ${w.mostPlayed.wins}–${w.mostPlayed.losses}`,
    sub: [w.bunny && w.bunny.id !== w.mostPlayed.id ? `Bunny: ${w.bunny.name} (${w.bunny.wins} wins)` : null, w.nemesis ? `Nemesis: ${w.nemesis.name} (${w.nemesis.losses} losses)` : null].filter(Boolean).join(" · ") || undefined });
  const moments = [w.t180s ? `${w.t180s} × 180` : null, w.bestLeg ? `${w.bestLeg.darts}-dart 501 leg` : null, w.longestRun >= 3 ? `${w.longestRun} wins in a row` : null, w.biggestScalp ? `+${w.biggestScalp.elo} ELO scalp of ${w.biggestScalp.opponent}` : null].filter(Boolean) as string[];
  if (moments.length) s.push({ key: "moments", tone: "orange", kicker: "Big moments", big: moments[0], line: moments.slice(1).join(" · ") || "The one that counted.",
    link: w.bestLeg ? `/match-centre/league-${w.bestLeg.matchId}` : undefined });
  if (w.games.length > 1) s.push({ key: "games", tone: "green", kicker: "Your games", big: w.games[0].game, line: `${Math.round((w.games[0].played / w.played) * 100)}% of your games`,
    sub: w.games.slice(1, 4).map(g => `${g.game} ${g.played}`).join(" · ") });
  s.push({ key: "persona", tone: "gold", kicker: "Your season in one line", big: w.persona.title, line: w.persona.why });
  return s;
}

export function SeasonWrapped({ playerId, seasonId, onClose }: { playerId: number; seasonId: number | null; onClose: () => void }) {
  const [season, setSeason] = useState<number | null>(seasonId);
  const d = useWrapped(playerId, season);
  const [i, setI] = useState(0);
  const [shared, setShared] = useState(false);
  const touch = useRef<number | null>(null);
  useEffect(() => { setI(0); setShared(false); }, [season]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const w = d?.wrapped;
  const slides = w ? slidesFor(w) : [];
  const total = slides.length + 1; // + the summary
  const go = (dir: 1 | -1) => setI(x => Math.max(0, Math.min(total - 1, x + dir)));
  const save = async () => {
    if (!w) return;
    try {
      await shareCard({ eyebrow: `${w.seasonName} Wrapped`, title: w.playerName, subtitle: w.persona.title, accent: "#ffd24a", secondaryAccent: "#a855f7",
        badge: `${w.wins}–${w.losses}`, stats: [
          { label: "Win %", value: `${w.winPct}%` }, { label: "ELO", value: `${w.eloChange >= 0 ? "+" : ""}${w.eloChange}` },
          { label: "Position", value: w.position ? ordinal(w.position) : "—" }, { label: "180s", value: String(w.t180s) },
        ], footer: w.persona.why }, `tkdl-wrapped-${w.seasonName}-${w.playerName}`);
      setShared(true);
    } catch { /* cancelled */ }
  };

  return createPortal(
    <div className="sw-back" role="dialog" aria-label="Season Wrapped">
      <div className="sw-phone"
        onTouchStart={e => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={e => { if (touch.current == null) return; const dx = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); }}>
        <div className="sw-bars">{Array.from({ length: total }).map((_, n) => <i key={n} className={n < i ? "done" : n === i ? "on" : ""} />)}</div>
        <button type="button" className="sw-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
        {!d ? <div className="sw-slide"><div className="sw-loading" /></div>
          : !w ? <div className="sw-slide tone-gold"><small>Season Wrapped</small><b className="sm">No league games yet</b><p>Wrapped appears once there's a season with games in it.</p></div>
          : i < slides.length ? (() => {
            const sl = slides[i];
            return (
              <div key={sl.key} className={`sw-slide tone-${sl.tone}`}>
                <small>{sl.kicker}</small>
                <b className={sl.big.length > 9 ? "sm" : ""}>{sl.big}</b>
                <p>{sl.line}</p>
                {sl.sub && <em>{sl.sub}</em>}
                {sl.link && <Link href={sl.link} className="sw-link" onClick={onClose}>See the match <ChevronRight size={13} /></Link>}
              </div>
            );
          })() : (
            <div className="sw-slide tone-summary">
              <small><Sparkles size={12} />{w.seasonName} Wrapped</small>
              <div className="sw-sum-name">{w.playerName}</div>
              <div className="sw-sum-title">{w.persona.title}</div>
              <div className="sw-sum-grid">
                <div><b>{w.wins}–{w.losses}</b><span>Record</span></div>
                <div><b>{w.winPct}%</b><span>Won</span></div>
                <div><b>{w.position ? ordinal(w.position) : "—"}</b><span>{w.active ? "Position now" : "Finished"}</span></div>
                <div><b>{w.eloChange >= 0 ? "+" : ""}{w.eloChange}</b><span>ELO</span></div>
                <div><b>{w.t180s}</b><span>180s</span></div>
                <div><b>{w.longestRun}</b><span>Best run</span></div>
              </div>
              <button type="button" className="sw-share" onClick={save}><Share2 size={15} />{shared ? "Saved" : "Save or share"}</button>
              {d.seasons.length > 1 && (
                <select className="sw-season" value={w.seasonId} onChange={e => setSeason(Number(e.target.value))}>
                  {d.seasons.map(s => <option key={s.id} value={s.id} style={{ color: "#111" }}>{s.name} · {typeName(s.type)}{s.active ? " (so far)" : ""}</option>)}
                </select>
              )}
            </div>
          )}
        <button type="button" className="sw-tap left" aria-label="Back" onClick={() => go(-1)} />
        <button type="button" className="sw-tap right" aria-label="Next" onClick={() => go(1)} />
      </div>
    </div>, document.body);
}

/** A launch card for the profile (Overview and History). */
export function WrappedLauncher({ playerId, own, name }: { playerId: number; own: boolean; name: string }) {
  const d = useWrapped(playerId, null);
  const [open, setOpen] = useState(false);
  const w = d?.wrapped;
  if (!w) return null;
  return (
    <>
      <button type="button" className="sw-launch" onClick={() => setOpen(true)}>
        <Sparkles size={18} />
        <div><small>{own ? "Your" : `${name}'s`} season{w.active ? " so far" : ""}</small><strong>{w.seasonName} Wrapped</strong></div>
        <span>{w.persona.title}</span>
      </button>
      {open && <SeasonWrapped playerId={playerId} seasonId={w.seasonId} onClose={() => setOpen(false)} />}
    </>
  );
}
