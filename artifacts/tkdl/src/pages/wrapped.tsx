/**
 * TKDL Wrapped (22 Dec 2026): the league's year in review as tap-through story screens, plus the
 * logged-in player's own year. Everything comes from /api/wrapped/:year, worked out from recorded
 * results; screens with nothing to show are skipped. Behind the "wrapped" switch.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { X } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { shareCard } from "@/lib/share-card";

type Moment = { kind: string; value: string; who: string; text: string; label: string; date: string; matchId?: number };
type WL = { won: number; lost: number };
type More = {
  doubles: { matches: number; champions: { month: string; name: string }[]; top: (WL & { name: string; titles: number })[]; bestPair: (WL & { name: string }) | null } | null;
  shiftWars: { champions: { month: string; name: string }[]; teams: (WL & { name: string; titles: number })[] } | null;
  tournaments: { name: string; champion: string; month: string }[];
  beyond: { key: string; label: string; name: string; detail: string }[];
};
type MineMore = { doubles: (WL & { titles: number; partner: string | null }) | null; shift: (WL & { team: string; titles: number }) | null; tournaments: number; m501Wins: number; practiceGames: number; showdownWins: number };
type Wrapped = {
  more: More | null;
  year: number;
  numbers: { darts: number; matches: number; s180: number; upsets: number; doubles: number; shiftWars: number; teamGames: number; tournaments: number;
    practiceSessions: number; achievements: number; players: number; busiest: { date: string; matches: number } | null };
  champions: { month: string; name: string | null; live: boolean; leader?: string | null }[];
  topTitles: { name: string; titles: number }[];
  closest: { month: string; name: string; by: number } | null;
  moments: Moment[];
  rivalry: { a: string; aWins: number; b: string; bWins: number; meetings: number; s180: number; lastRun: { name: string; run: number } } | null;
  awards: { key: string; label: string; name: string; detail: string; why?: string | null }[];
  me: null | { name: string; played: number; won: number; winRate: number; rank: number; titles: number;
    bestMonth: { month: string; won: number; lost: number } | null; nemesis: { name: string; beatYou: number; youBeat: number } | null;
    favouriteVictim: { name: string; youBeat: number } | null; double: { label: string; hits: number } | null;
    s180: number; practiceDarts: number; shadowDarts: number; more: MineMore | null };
};

const fmt = (v: number) => v.toLocaleString("en-GB");
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
/** "Graeme", "Graeme and Sean", "Graeme, Sean and Ryan". */
const list = (l: string[]) => (l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
const times = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const BEYOND_ICON: Record<string, string> = { practice: "🎯", "practice-180": "💥", variety: "🎲", m501: "👑", showdown: "⚔️", boss_battle: "👹", board_curse: "🔮", card_clash: "🃏", career: "🧳", online: "📱" };
const AWARD_ICON: Record<string, string> = { poty: "🏆", improved: "📈", max: "🎯", ice: "🧊", iron: "⚙️", pair: "🤝" };

const CSS = `
.wr { position: fixed; inset: 0; z-index: 80; background: #050409; color: #fff; display: flex; justify-content: center; font-family: Inter, system-ui, sans-serif; user-select: none; -webkit-user-select: none; }
.wr-slide { position: relative; width: 100%; max-width: 480px; height: 100%; overflow: hidden; display: flex; flex-direction: column; padding: calc(env(safe-area-inset-top) + 60px) 26px calc(env(safe-area-inset-bottom) + 30px); animation: wr-in .45s ease both; }
@keyframes wr-in { from { opacity: 0; transform: translateY(14px) scale(.985); } to { opacity: 1; transform: none; } }
.wr-slide > * { position: relative; }
.wr-bars { position: absolute !important; top: calc(env(safe-area-inset-top) + 12px); left: 14px; right: 14px; display: flex; gap: 4px; z-index: 3; }
.wr-bars i { flex: 1; height: 3px; border-radius: 2px; background: rgba(255,255,255,.22); overflow: hidden; }
.wr-bars i.on { background: #fff; }
.wr-top { position: absolute !important; top: calc(env(safe-area-inset-top) + 24px); left: 18px; right: 10px; display: flex; justify-content: space-between; align-items: center; font: 600 11px/1 Inter, sans-serif; letter-spacing: .14em; color: rgba(255,255,255,.55); text-transform: uppercase; z-index: 3; }
.wr-x { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 50%; color: rgba(255,255,255,.75); }
.wr-kick { font: 700 12px/1.25 Oswald, sans-serif; letter-spacing: .3em; text-transform: uppercase; color: #ffd24a; }
.wr-lead { margin-top: auto; }
.wr h2 { font: 700 42px/.98 Oswald, sans-serif; text-transform: uppercase; letter-spacing: .01em; margin-top: 12px; }
.wr-muted { color: rgba(255,255,255,.55); }
.wr-glow { position: absolute !important; border-radius: 50%; filter: blur(60px); opacity: .5; pointer-events: none; }
.wr-note { margin-top: auto; padding-top: 18px; text-align: center; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: rgba(255,255,255,.38); }
.wr-card { background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.09); border-radius: 18px; }
.wr-gold { color: #ffd24a; } .wr-red { color: #ff2e73; }
.wr-metal { background: linear-gradient(180deg, #fff 0%, #fff 42%, #b9b6c8 52%, #f5f3fa 70%, #fff 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.wr-goldm { background: linear-gradient(180deg, #fff3c4 0%, #ffd24a 45%, #c8901a 58%, #ffe08a 80%, #ffd24a 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.wr-board { position: absolute !important; left: 50%; top: 42%; width: 520px; height: 520px; transform: translate(-50%, -50%); border-radius: 50%; pointer-events: none;
  background: repeating-conic-gradient(from -9deg, rgba(255,0,92,.16) 0 18deg, rgba(255,255,255,.025) 18deg 36deg);
  -webkit-mask: radial-gradient(circle, transparent 0 34%, #000 34.5% 37%, transparent 37.5% 58%, #000 58.5% 62%, transparent 62.5%); mask: radial-gradient(circle, transparent 0 34%, #000 34.5% 37%, transparent 37.5% 58%, #000 58.5% 62%, transparent 62.5%);
  animation: wr-spin 60s linear infinite; }
@keyframes wr-spin { to { transform: translate(-50%, -50%) rotate(360deg); } }
.wr-big { padding-bottom: .1em; font: 700 96px/.95 Oswald, sans-serif; letter-spacing: -.01em; }
.wr-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.wr-stat { padding: 18px 16px 16px; }
.wr-stat b { display: block; font: 700 40px/1 Oswald, sans-serif; }
.wr-stat span { display: block; margin-top: 5px; font-size: 10.5px; letter-spacing: .12em; text-transform: uppercase; color: rgba(255,255,255,.5); }
.wr-months { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.wr-m { padding: 13px 10px; border-radius: 14px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.08); min-width: 0; }
.wr-m small { display: block; font: 600 9.5px/1 Inter, sans-serif; letter-spacing: .16em; color: rgba(255,255,255,.45); }
.wr-m b { display: block; margin-top: 6px; font: 700 17px/1 Oswald, sans-serif; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wr-m.hot { background: linear-gradient(160deg, rgba(255,210,74,.22), rgba(255,210,74,.05)); border-color: rgba(255,210,74,.5); }
.wr-m.hot b { color: #ffd24a; }
.wr-m.none b { color: rgba(255,255,255,.25); }
.wr-m.live { border-style: dashed; }
.wr-mo { display: flex; gap: 14px; align-items: center; padding: 17px 14px; }
.wr-mo .n { width: 86px; flex: none; font: 700 40px/1 Oswald, sans-serif; text-align: center; }
.wr-mo p { font-size: 13px; line-height: 1.35; color: rgba(255,255,255,.75); }
.wr-mo p b { color: #fff; }
.wr-mo small { display: block; margin-top: 3px; font-size: 10.5px; letter-spacing: .1em; text-transform: uppercase; color: rgba(255,255,255,.4); }
.wr-vs { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 6px; text-align: center; }
.wr-av { width: 96px; height: 96px; margin: 0 auto 10px; border-radius: 50%; display: grid; place-items: center; font: 700 44px/1 Oswald, sans-serif; }
.wr-av.r { background: radial-gradient(circle at 35% 30%, #ff5d95, #8a0033); box-shadow: 0 0 40px rgba(255,0,92,.45); }
.wr-av.b { background: radial-gradient(circle at 35% 30%, #5aa2ff, #0a2f80); box-shadow: 0 0 40px rgba(0,102,255,.45); }
.wr-score { font: 700 76px/1 Oswald, sans-serif; }
.wr-bar { height: 12px; border-radius: 99px; overflow: hidden; display: flex; background: rgba(255,255,255,.06); }
.wr-row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 15px 0; border-bottom: 1px solid rgba(255,255,255,.08); }
.wr-row:last-child { border-bottom: 0; }
.wr-row span { font-size: 12.5px; color: rgba(255,255,255,.6); flex: none; }
.wr-row b { font: 700 20px/1.05 Oswald, sans-serif; text-transform: uppercase; text-align: right; }
.wr-aw { display: flex; align-items: center; gap: 12px; padding: 14px; }
.wr-aw .ico { width: 42px; height: 42px; flex: none; border-radius: 12px; display: grid; place-items: center; font-size: 20px; background: rgba(255,210,74,.12); border: 1px solid rgba(255,210,74,.3); }
.wr-aw small { display: block; font: 600 9.5px/1 Inter, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: rgba(255,255,255,.45); }
.wr-aw b { display: block; margin-top: 4px; font: 700 19px/1 Oswald, sans-serif; text-transform: uppercase; }
.wr-aw em { margin-left: auto; font: 600 11.5px/1.2 Inter, sans-serif; font-style: normal; color: rgba(255,255,255,.5); text-align: right; }
.wr-aw .wr-why { display: block; margin-top: 6px; font: 500 12px/1.35 Inter, sans-serif; color: rgba(255,255,255,.72); }
.wr-tr { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 4px 14px; padding: 12px 16px; }
.wr-tr + .wr-tr { border-top: 1px solid rgba(255,255,255,.08); }
.wr-tr b { font: 700 19px/1.1 Oswald, sans-serif; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wr-tr em { font: 700 12px/1 Inter, sans-serif; font-style: normal; color: #ffd24a; white-space: nowrap; }
.wr-tr strong { font: 700 22px/1 Oswald, sans-serif; font-variant-numeric: tabular-nums; }
.wr-fit { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
@media (max-height: 640px) { .wr-slide.tight { padding-bottom: 14px; } .wr-slide.tight h2 { font-size: 30px; margin-top: 6px; } .wr-slide.tight .wr-tr { padding: 8px 14px; } .wr-slide.tight .wr-aw { padding: 9px 12px; } .wr-slide.tight .wr-note { padding-top: 8px; } .wr-slide.tight .wr-row { padding: 9px 0; } .wr-slide.tight .wr-row b { font-size: 16px; } .wr-slide.tight .wr-big { font-size: 64px; } .wr-slide.tight .wr-m { padding: 8px 10px; } .wr-slide.tight .xtra { display: none; } .wr-slide.tight .wr-stat { padding: 11px 13px; } .wr-slide.tight .wr-stat b { font-size: 30px; } .wr-slide.tight .wr-grid2 { margin-top: 14px !important; gap: 8px; } }
.wr-share { width: 100%; border-radius: 26px; padding: 26px 22px; background: radial-gradient(120% 80% at 0% 0%, #5a0d33 0%, #1a0717 55%, #0b0710 100%); border: 1px solid rgba(255,210,74,.35); overflow: hidden; }
.wr-btn { width: 100%; padding: 16px; border-radius: 16px; text-align: center; font: 700 15px/1 Oswald, sans-serif; letter-spacing: .16em; text-transform: uppercase; position: relative; z-index: 4; }
.wr-btn.g { background: linear-gradient(180deg, #ffe07a, #f2b521); color: #1a1205; }
.wr-btn.o { border: 1px solid rgba(255,255,255,.18); color: rgba(255,255,255,.8); }
.wr-tap { position: absolute !important; top: 0; bottom: 0; z-index: 2; }
`;

const BG: Record<string, string> = {
  cover: "radial-gradient(120% 70% at 50% 10%, #4a0b2c 0%, #1a0717 45%, #07050c 100%)",
  numbers: "linear-gradient(170deg, #0e0b1f 0%, #07060d 60%, #120814 100%)",
  champions: "radial-gradient(90% 60% at 50% 0%, #3b2a06 0%, #120d05 45%, #07060a 100%)",
  moments: "linear-gradient(180deg, #1b0611 0%, #0a060d 55%, #06050a 100%)",
  rivalry: "linear-gradient(90deg, #2a0516 0%, #0b0710 50%, #06132a 100%)",
  doubles: "radial-gradient(100% 60% at 20% 0%, #0b3a4a 0%, #071219 50%, #06070c 100%)",
  shift: "radial-gradient(100% 60% at 80% 0%, #4a2408 0%, #160c07 50%, #07060a 100%)",
  beyond: "radial-gradient(110% 60% at 50% 0%, #2a1258 0%, #0e0918 50%, #07060b 100%)",
  me: "radial-gradient(110% 60% at 50% 0%, #46081f 0%, #150612 50%, #07050b 100%)",
  awards: "linear-gradient(165deg, #121022 0%, #08070e 55%, #160a05 100%)",
  share: "#07060b",
};

export default function WrappedPage() {
  const on = useFeature("wrapped");
  const [, nav] = useLocation();
  const year = new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear();
  const q = useQuery({ queryKey: ["wrapped", year], queryFn: async () => {
    const r = await fetch(`/api/wrapped/${year}`, { credentials: "include" });
    if (!r.ok) throw new Error(r.status === 404 ? "off" : "failed");
    return r.json() as Promise<Wrapped>;
  }, enabled: on, staleTime: 5 * 60_000, retry: false });
  const [i, setI] = useState(0);
  const d = q.data;

  const slides = useMemo(() => {
    if (!d) return [] as string[];
    const s = ["cover", "numbers"];
    if (d.champions.some(c => c.name)) s.push("champions");
    if (d.moments.length) s.push("moments");
    if (d.rivalry) s.push("rivalry");
    if (d.more?.doubles) s.push("doubles");
    if (d.more?.shiftWars) s.push("shift");
    if (d.more && (d.more.tournaments.length || d.more.beyond.length)) s.push("beyond");
    if (d.me) s.push("me");
    if (d.awards.length) s.push("awards");
    s.push("share");
    return s;
  }, [d]);
  const last = slides.length - 1;
  const go = useCallback((dir: 1 | -1) => setI(v => Math.max(0, Math.min(last, v + dir))), [last]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "ArrowRight" || e.key === " ") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "Escape") nav("/"); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [go, nav]);

  const close = () => nav("/");
  if (!on || q.isError) return (
    <div className="wr"><style>{CSS}</style>
      <div className="wr-slide" style={{ background: BG.cover, justifyContent: "center", textAlign: "center" }}>
        <p className="wr-kick">TKDL Wrapped</p>
        <p className="wr-muted" style={{ marginTop: 14 }}>{q.isError && q.error.message !== "off" ? "Couldn't load Wrapped. Try again in a minute." : "Wrapped isn't out yet."}</p>
        <button className="wr-btn o" style={{ marginTop: 26 }} onClick={close}>Back to the Hub</button>
      </div>
    </div>
  );
  if (!d) return <div className="wr"><style>{CSS}</style><div className="wr-slide" style={{ background: BG.cover, justifyContent: "center", alignItems: "center" }}><p className="wr-kick">Counting every dart…</p></div></div>;

  const kind = slides[i];
  const N = d.numbers;
  const km = (N.darts * 0.15) / 1000;
  const hours = Math.round(((N.darts / 3) * 30) / 3600);
  const top = d.topTitles[0];
  const joint = d.topTitles.filter(t => t.titles === top?.titles), others = d.topTitles.find(t => t.titles !== top?.titles)?.titles ?? 0;
  const running = d.champions.find(c => c.live), leading = running?.leader ?? null;
  const me = d.me;

  const share = async () => {
    const stats = me
      ? [{ label: "Win rate", value: `${me.winRate}%` }, { label: "Wins", value: String(me.won) }, { label: "180s", value: String(me.s180) }, ...(me.double ? [{ label: "Most-hit double", value: me.double.label }] : me.titles ? [{ label: "Monthly titles", value: String(me.titles) }] : [])]
      : [{ label: "Matches", value: fmt(N.matches) }, { label: "180s", value: fmt(N.s180) }, { label: "Darts", value: fmt(N.darts) }, { label: "Upsets", value: fmt(N.upsets) }];
    const poty = d.awards.find(a => a.key === "poty");
    await shareCard({ eyebrow: `TKDL Wrapped ${d.year}`, title: me ? me.name : "The league's year", subtitle: me ? `${me.played} matches · ${ordinal(me.rank)} for wins` : `${N.players} players`,
      accent: "#ff005c", secondaryAccent: "#ffd24a", stats, footer: poty ? `Player of the year: ${poty.name}` : "Tesco Kilbirnie Darts League" }, `tkdl-wrapped-${d.year}${me ? `-${me.name.toLowerCase()}` : ""}.png`).catch(() => {});
  };

  return (
    <div className="wr"><style>{CSS}</style>
      <div key={kind} className={`wr-slide${["numbers", "champions", "rivalry", "doubles", "shift", "beyond", "me", "awards"].includes(kind) ? " tight" : ""}`} style={{ background: BG[kind] }}>
        <div className="wr-bars">{slides.map((s, j) => <i key={s} className={j <= i ? "on" : ""} />)}</div>
        <div className="wr-top"><span>{({ cover: "TKDL Wrapped", numbers: "The year in numbers", champions: "Champions", moments: "Moments", rivalry: "Rivalry of the year", doubles: "Doubles", shift: "Shift Wars", beyond: "Away from the league", me: "Your year", awards: `The ${d.year} awards`, share: "Share" } as Record<string, string>)[kind]}</span>
          <button className="wr-x" onClick={close} aria-label="Close" style={{ position: "relative", zIndex: 5 }}><X className="w-5 h-5" /></button></div>
        {kind !== "share" && <>
          <button className="wr-tap" style={{ left: 0, width: "30%" }} aria-label="Back" onClick={() => go(-1)} />
          <button className="wr-tap" style={{ right: 0, width: "70%" }} aria-label="Next" onClick={() => go(1)} />
        </>}

        {kind === "cover" && <>
          <div className="wr-glow" style={{ width: 300, height: 300, left: "calc(50% - 150px)", top: 150, background: "#ff005c" }} />
          <div className="wr-board" />
          <div style={{ marginTop: 96, textAlign: "center" }}>
            <div className="wr-kick">Tesco Kilbirnie Darts League</div>
            <div className="wr-metal" style={{ font: "700 168px/.8 Oswald, sans-serif", letterSpacing: "-.02em", marginTop: 26 }}>{d.year}</div>
            <div style={{ font: "700 40px/1 Oswald, sans-serif", letterSpacing: ".34em", marginTop: 14, paddingLeft: ".34em" }}>WRAPPED</div>
          </div>
          <div style={{ marginTop: "auto", textAlign: "center" }}>
            <p style={{ fontSize: 16, lineHeight: 1.45, color: "rgba(255,255,255,.78)" }}>{fmt(N.matches)} matches. {(w => w.charAt(0).toUpperCase() + w.slice(1))(WORDS[N.players] ?? String(N.players))} players.<br />One board in the break room.</p>
            <p className="wr-note" style={{ marginTop: 26 }}>Tap to start</p>
          </div>
        </>}

        {kind === "numbers" && <>
          <div className="wr-glow" style={{ width: 260, height: 260, right: -60, top: 80, background: "#0066ff", opacity: .35 }} />
          <div className="wr-kick wr-lead">Darts thrown in {d.year}</div>
          <div className="wr-big wr-metal" style={{ marginTop: 14 }}>{fmt(N.darts).split(",").map((p, j, a) => <span key={j}>{p}{j < a.length - 1 && <span style={{ fontFamily: "Inter, sans-serif", fontWeight: 800 }}>,</span>}</span>)}</div>
          <p className="wr-muted" style={{ marginTop: 12, fontSize: 14, lineHeight: 1.45 }}>
            {km >= 0.1 ? <>That's about <b style={{ color: "#fff" }}>{km >= 10 ? Math.round(km) : km.toFixed(1)} km</b> of darts laid end to end{hours >= 1 ? <>, and roughly <b style={{ color: "#fff" }}>{hours} hour{hours === 1 ? "" : "s"}</b> stood at the oche</> : null}.</> : "Every recorded dart from league matches, Practice and the scorer."}
          </p>
          <div className="wr-grid2" style={{ marginTop: 28 }}>
            <div className="wr-card wr-stat"><b>{fmt(N.matches)}</b><span>Singles matches</span></div>
            <div className="wr-card wr-stat"><b className="wr-gold">{fmt(N.s180)}</b><span>180s</span></div>
            <div className="wr-card wr-stat"><b className="wr-red">{fmt(N.upsets)}</b><span>Upsets</span></div>
            <div className="wr-card wr-stat"><b>{fmt(N.doubles + N.shiftWars + N.teamGames)}</b><span>Team games</span></div>
            <div className="wr-card wr-stat"><b>{fmt(N.practiceSessions)}</b><span>Practice sessions</span></div>
            <div className="wr-card wr-stat"><b>{fmt(N.tournaments)}</b><span>Tournaments</span></div>
          </div>
          <p className="wr-note">{N.busiest ? `Busiest day · ${new Date(N.busiest.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · ${N.busiest.matches} matches` : "Tap for the champions"}</p>
        </>}

        {kind === "champions" && <>
          <div className="wr-glow" style={{ width: 280, height: 220, left: "calc(50% - 140px)", top: 40, background: "#ffd24a", opacity: .25 }} />
          <div className="wr-kick wr-lead">{d.champions.filter(c => c.name).length >= 12 ? "Twelve months, twelve crowns" : "The monthly champions"}</div>
          {top && <h2>{joint.length > 3 ? "Shared all round" : <>{list(joint.map(t => t.name))} took <span className="wr-goldm">{WORDS[top.titles] ?? top.titles}{joint.length > 1 ? " each" : ""}</span></>}</h2>}
          <p className="wr-muted" style={{ marginTop: 8, fontSize: 13.5 }}>{joint.length > 3 ? "Shared out across the league." : others ? `Nobody else won more than ${WORDS[others] ?? others}.` : "Nobody else won a month."}{running ? (leading ? ` ${leading} leads the month still being played.` : " One month is still being played.") : ""}</p>
          <div className="wr-months" style={{ marginTop: 22 }}>
            {d.champions.map(c => <div key={c.month} className={`wr-m ${c.name && joint.length <= 3 && joint.some(t => t.name === c.name) ? "hot" : ""} ${!c.name && !c.live ? "none" : ""} ${c.live ? "live" : ""}`}>
              <small>{c.month}</small><b>{c.name ?? (c.live ? c.leader ?? "Live" : "–")}</b>{c.live && c.leader && <small style={{ marginTop: 6, letterSpacing: ".04em", color: "#ffd24a" }}>Leading</small>}</div>)}
          </div>
          {d.closest && <div className="wr-card xtra" style={{ marginTop: 14, padding: "13px 14px", display: "flex", gap: 12, alignItems: "center" }}>
            <span style={{ font: "700 12px/1 Oswald, sans-serif", letterSpacing: ".2em", color: "#ffd24a" }}>CLOSEST</span>
            <span style={{ fontSize: 13, color: "rgba(255,255,255,.75)" }}>{d.closest.month}: {d.closest.name} {d.closest.by === 0 ? <>won it <b style={{ color: "#fff" }}>level on points</b>.</> : <>won it by <b style={{ color: "#fff" }}>{d.closest.by} point{d.closest.by === 1 ? "" : "s"}</b>.</>}</span>
          </div>}
          <p className="wr-note">Singles league · monthly seasons</p>
        </>}

        {kind === "moments" && <>
          <div className="wr-kick wr-lead">The nights people still talk about</div>
          <h2>Moments of the year</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 22 }}>
            {d.moments.map(m => <div key={m.kind} className="wr-card wr-mo">
              <div className={`n ${m.kind === "streak" || m.kind === "upset" ? "wr-red" : m.kind === "quick" ? "wr-goldm" : "wr-metal"}`}>{m.value}</div>
              <div><p><b>{m.who}</b> {m.text}</p><small>{m.label} · {m.date}</small></div>
            </div>)}
          </div>
          <p className="wr-note">From every singles match of {d.year}</p>
        </>}

        {kind === "rivalry" && d.rivalry && (() => { const r = d.rivalry; const pct = Math.round((r.aWins / r.meetings) * 100); return <>
          <div className="wr-kick wr-lead" style={{ textAlign: "center" }}>Played each other {r.meetings} times</div>
          <h2 style={{ textAlign: "center" }}>{r.a} v {r.b}</h2>
          <div className="wr-vs" style={{ marginTop: 40 }}>
            <div><div className="wr-av r">{r.a.charAt(0)}</div><div style={{ font: "600 18px/1 Oswald, sans-serif", letterSpacing: ".06em", textTransform: "uppercase" }}>{r.a}</div></div>
            <div className="wr-muted" style={{ font: "600 16px/1 Oswald, sans-serif", letterSpacing: ".2em" }}>V</div>
            <div><div className="wr-av b">{r.b.charAt(0)}</div><div style={{ font: "600 18px/1 Oswald, sans-serif", letterSpacing: ".06em", textTransform: "uppercase" }}>{r.b}</div></div>
          </div>
          <div className="wr-vs" style={{ marginTop: 20 }}><div className="wr-score" style={{ color: "#ff4d8a" }}>{r.aWins}</div><div /><div className="wr-score" style={{ color: "#5aa2ff" }}>{r.bWins}</div></div>
          <div className="wr-bar" style={{ marginTop: 14 }}><div style={{ width: `${pct}%`, background: "linear-gradient(90deg,#ff005c,#ff5d95)" }} /><div style={{ width: `${100 - pct}%`, background: "linear-gradient(90deg,#5aa2ff,#0066ff)" }} /></div>
          <div className="wr-grid2" style={{ marginTop: 22 }}>
            <div className="wr-card wr-stat"><b>{r.meetings}</b><span>Meetings</span></div>
            <div className="wr-card wr-stat"><b>{r.s180}</b><span>180s between them</span></div>
          </div>
          <p className="wr-note">{r.lastRun.run >= 2 ? `${r.lastRun.name} won the last ${WORDS[r.lastRun.run] ?? r.lastRun.run}` : "Most-played pairing of the year"}</p>
        </>; })()}

        {kind === "doubles" && d.more?.doubles && (() => { const x = d.more.doubles, most = Math.max(0, ...x.top.map(p => p.titles)), best = most ? x.top.filter(p => p.titles === most) : x.top.slice(0, 1); return <>
          <div className="wr-kick wr-lead">{x.matches} {x.matches === 1 ? "match" : "matches"} in pairs</div>
          <h2>{!most ? <>{best[0]?.name} won the most</> : best.length > 3 ? "Titles all round" : <>{list(best.map(p => p.name))} won <span className="wr-goldm">{most > 1 ? `${WORDS[most] ?? most} titles` : "a title"}</span>{best.length > 1 ? " each" : ""}</>}</h2>
          <div className="wr-fit" style={{ marginTop: 20 }}>
            {x.champions.length > 0 && <div className="wr-card">{x.champions.slice(-4).map(c => <div className="wr-tr" key={c.month}><b>{c.name}</b><span /><em>{c.month}</em></div>)}</div>}
            <div className="wr-card">{x.top.slice(0, x.champions.length > 2 ? 3 : 5).map(p => <div className="wr-tr" key={p.name}><b>{p.name}</b><em>{p.titles ? times(p.titles, "title") : ""}</em><strong>{p.won}–{p.lost}</strong></div>)}</div>
            {x.bestPair && <div className="wr-card wr-aw xtra"><div className="ico">🤝</div><div style={{ minWidth: 0 }}><small>Best pair</small><b>{x.bestPair.name}</b></div><em>{x.bestPair.won}–{x.bestPair.lost}</em></div>}
          </div>
          <p className="wr-note">Matches won and lost with any partner</p>
        </>; })()}

        {kind === "shift" && d.more?.shiftWars && (() => { const x = d.more.shiftWars, first = x.teams[0]; return <>
          <div className="wr-kick wr-lead">Department against department</div>
          <h2>{first.titles > 0 ? <>{list(x.teams.filter(t => t.titles === first.titles).map(t => t.name))} won <span className="wr-goldm">{first.titles > 1 ? `${WORDS[first.titles] ?? first.titles} titles` : "a title"}</span>{x.teams[1]?.titles === first.titles ? " each" : ""}</> : <>{first.name} lead the way</>}</h2>
          <div className="wr-fit" style={{ marginTop: 20 }}>
            <div className="wr-card">{x.teams.slice(0, 6).map(t => <div className="wr-tr" key={t.name}><b>{t.name}</b><em>{t.titles ? times(t.titles, "title") : ""}</em><strong>{t.won}–{t.lost}</strong></div>)}</div>
            {x.champions.length > 0 && <div className="wr-card xtra">{x.champions.slice(-4).map(c => <div className="wr-tr" key={c.month}><b>{c.name}</b><span /><em>{c.month}</em></div>)}</div>}
          </div>
          <p className="wr-note">Every Shift Wars match of {d.year}</p>
        </>; })()}

        {kind === "beyond" && d.more && <>
          <div className="wr-kick wr-lead">Cups, practice and the rest</div>
          <h2>{d.more.tournaments[0] ? <>{d.more.tournaments[0].champion} won {/^the /i.test(d.more.tournaments[0].name) ? "" : "the "}<span className="wr-goldm">{d.more.tournaments[0].name}</span></> : "They kept throwing"}</h2>
          <div className="wr-fit" style={{ marginTop: 20 }}>
            {d.more.tournaments.length > 1 && <div className="wr-card">{d.more.tournaments.slice(1, 4).map(t => <div className="wr-tr" key={t.name + t.month}><b>{t.champion}</b><span /><em>{t.name}</em></div>)}</div>}
            {d.more.beyond.map(a => <div key={a.key} className="wr-card wr-aw"><div className="ico">{BEYOND_ICON[a.key] ?? "⭐"}</div><div style={{ minWidth: 0 }}><small>{a.label}</small><b>{a.name}</b></div><em>{a.detail}</em></div>)}
          </div>
          <p className="wr-note">Tournaments, Practice and more</p>
        </>}

        {kind === "me" && me && <>
          <div className="wr-glow" style={{ width: 260, height: 260, left: -50, top: 60, background: "#ff005c", opacity: .4 }} />
          <div className="wr-kick wr-lead">{me.name}, your {d.year}</div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 14 }}>
            <div className="wr-big wr-metal">{me.winRate}%</div><div className="wr-muted" style={{ font: "600 17px/1.1 Oswald, sans-serif", letterSpacing: ".08em" }}>WIN<br />RATE</div>
          </div>
          <p className="wr-muted" style={{ marginTop: 10, fontSize: 13.5 }}>{me.played} matches · {me.won} won · {ordinal(me.rank)} for wins{me.titles ? ` · ${me.titles} monthly title${me.titles === 1 ? "" : "s"}` : ""}</p>
          <div className="wr-card" style={{ marginTop: 22, padding: "4px 16px" }}>
            {me.bestMonth && <div className="wr-row"><span>Best month</span><b>{me.bestMonth.month} · {me.bestMonth.won}–{me.bestMonth.lost}</b></div>}
            {me.nemesis && <div className="wr-row"><span>Your nemesis</span><b className="wr-red">{me.nemesis.name} · beat you {me.nemesis.beatYou}</b></div>}
            {me.favouriteVictim && <div className="wr-row"><span>You had the beating of</span><b>{me.favouriteVictim.name} · {me.favouriteVictim.youBeat}</b></div>}
            {me.double && <div className="wr-row"><span>Most-hit double</span><b className="wr-gold">{me.double.label} · {me.double.hits}×</b></div>}
            <div className="wr-row"><span>180s</span><b>{me.s180}</b></div>
            {me.more?.doubles && <div className="wr-row"><span>Doubles</span><b>{me.more.doubles.won}–{me.more.doubles.lost}{me.more.doubles.titles ? ` · ${times(me.more.doubles.titles, "title")}` : me.more.doubles.partner ? ` · best with ${me.more.doubles.partner}` : ""}</b></div>}
            {me.more?.shift && <div className="wr-row"><span>Shift Wars</span><b>{me.more.shift.team} · {me.more.shift.won}–{me.more.shift.lost}</b></div>}
            {!!me.more?.tournaments && <div className="wr-row"><span>Tournaments won</span><b className="wr-gold">{me.more.tournaments}</b></div>}
            {!!me.more?.m501Wins && <div className="wr-row"><span>Master-501 wins</span><b>{me.more.m501Wins}</b></div>}
            {me.practiceDarts > 0 && <div className="wr-row"><span>Practice darts</span><b>{fmt(me.practiceDarts)}</b></div>}
            {me.shadowDarts > 0 && <div className="wr-row"><span>Your Shadow</span><b>{fmt(me.shadowDarts)} darts learned</b></div>}
          </div>
          <p className="wr-note">Only you see this screen</p>
        </>}

        {kind === "awards" && <>
          <div className="wr-kick wr-lead">Decided by the numbers</div>
          <h2>The awards</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 20 }}>
            {d.awards.map(a => <div key={a.key} className="wr-card wr-aw"><div className="ico">{AWARD_ICON[a.key] ?? "⭐"}</div><div style={{ minWidth: 0 }}><small>{a.label}</small><b>{a.name}</b>{a.why && <span className="wr-why">{a.why}</span>}</div><em>{a.detail}</em></div>)}
          </div>
          <p className="wr-note">Singles matches of {d.year}</p>
        </>}

        {kind === "share" && <>
          <div className="wr-share" style={{ marginTop: 34, position: "relative" }}>
            <div className="wr-board" style={{ width: 420, height: 420, left: "auto", right: -210, top: -40, transform: "none", opacity: .8, animation: "none" }} />
            <div className="wr-kick">TKDL Wrapped {d.year}</div>
            <div style={{ font: "700 44px/1 Oswald, sans-serif", marginTop: 12, textTransform: "uppercase" }}>{me ? me.name : "The league"}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px 10px", marginTop: 22 }}>
              {(me ? [[`${me.winRate}%`, "Win rate", "wr-metal"], [String(me.won), "Wins", "wr-goldm"], [String(me.s180), "180s", "wr-metal"], [me.double?.label ?? String(me.played), me.double ? "Most-hit double" : "Matches", "wr-red"]]
                : [[fmt(N.matches), "Matches", "wr-metal"], [fmt(N.s180), "180s", "wr-goldm"], [fmt(N.upsets), "Upsets", "wr-red"], [String(N.players), "Players", "wr-metal"]]).map(([v, l, c]) =>
                <div key={l}><div className={c} style={{ font: "700 40px/1 Oswald, sans-serif" }}>{v}</div><div className="wr-muted" style={{ fontSize: 11, letterSpacing: ".12em", marginTop: 4, textTransform: "uppercase" }}>{l}</div></div>)}
            </div>
            <div style={{ marginTop: 22, paddingTop: 14, borderTop: "1px solid rgba(255,255,255,.1)", fontSize: 12, color: "rgba(255,255,255,.6)" }}>
              {[d.awards.find(a => a.key === "poty") && `Player of the year: ${d.awards.find(a => a.key === "poty")!.name}`, d.rivalry && `Rivalry: ${d.rivalry.a} v ${d.rivalry.b}`].filter(Boolean).join(" · ")}
            </div>
          </div>
          <div style={{ width: "100%", marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
            <button className="wr-btn g" onClick={() => void share()}>Save picture</button>
            <button className="wr-btn o" onClick={() => setI(0)}>Watch again</button>
            <button className="wr-btn o" style={{ border: 0, padding: 10, fontSize: 13 }} onClick={close}>Back to the Hub</button>
          </div>
        </>}
      </div>
    </div>
  );
}
