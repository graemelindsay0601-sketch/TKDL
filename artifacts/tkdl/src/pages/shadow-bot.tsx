import { PageHero, Chapter } from "@/components/premium/Premium";
import { useState, useEffect } from "react";
import { useFeature } from "@/lib/useFeature";
import "./shadow-page.css";
import { Link } from "wouter";
import { ShadowCup } from "@/components/shadow/ShadowCup";
import { ShadowLadder, HauntAFriend } from "@/components/shadow/ShadowExtras";
import { GhostRun } from "@/components/shadow/GhostRun";
import { Rehearsal } from "@/components/shadow/Rehearsal";
import { ShadowBounty } from "@/components/shadow/ShadowBounty";
import { ShadowReport } from "@/components/shadow/ShadowReport";
import { ShadowDoubles } from "@/components/shadow/ShadowDoubles";
import { ShadowPredictions } from "@/components/shadow/ShadowPredictions";
import { MirrorSeason } from "@/components/shadow/MirrorSeason";
import { Lock, CircuitBoard, Ghost, ChevronRight, TrendingUp, TrendingDown, Minus } from "lucide-react";

type BotLeaderboardRow = {
  playerId: number;
  playerName: string;
  totalDarts: number;
  totalSessions: number;
  gameModes: number;
  locked: boolean;
  computedAvg: number | null;
  accuracyLevel: string | null;
  progressToNext: number;
};

const LEVEL_COLOR: Record<string, string> = {
  beginner: "#94a3b8",
  amateur:  "#22c55e",
  club:     "#3b82f6",
  county:   "#a78bfa",
  pro:      "#ffd24a",
  elite:    "#ff005c",
};

const LEVEL_LABEL: Record<string, string> = {
  beginner: "Beginner",
  amateur:  "Amateur",
  club:     "Club Player",
  county:   "County",
  pro:      "Pro Tour",
  elite:    "Elite",
};

const LEVEL_STEPS = [
  { key: "beginner", label: "Beginner", threshold: "0",    color: "#94a3b8" },
  { key: "amateur",  label: "Amateur",  threshold: "45+",  color: "#22c55e" },
  { key: "club",     label: "Club",     threshold: "62+",  color: "#3b82f6" },
  { key: "county",   label: "County",   threshold: "80+",  color: "#a78bfa" },
  { key: "pro",      label: "Pro Tour", threshold: "95+",  color: "#ffd24a" },
  { key: "elite",    label: "Elite",    threshold: "108+", color: "#ff005c" },
];

const TOTAL_BOT_GAMERSCORE = 1130;

type Tab = "play" | "leagues" | "roster" | "report";
const TAB_KEY = "tkdl.shadow.tab";

export default function ShadowBot() {
  const [roster, setRoster] = useState<BotLeaderboardRow[]>([]);
  const reportOn = useFeature("shadow_monthly_report");
  const [tab, setTab] = useState<Tab>(() => { try { return (sessionStorage.getItem(TAB_KEY) as Tab) || "play"; } catch { return "play"; } });
  const pick = (t: Tab) => { setTab(t); try { sessionStorage.setItem(TAB_KEY, t); } catch { /* private mode */ } };

  useEffect(() => {
    fetch("/api/bots/leaderboard")
      .then(r => r.json()).then(d => setRoster(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);

  const onlineCount = roster.filter(r => !r.locked).length;
  const tabs: { id: Tab; label: string }[] = [
    { id: "play", label: "Play" }, { id: "leagues", label: "Shadow leagues" }, { id: "roster", label: "Roster" },
    ...(reportOn ? [{ id: "report" as Tab, label: "My report" }] : []),
  ];
  const view: Tab = tabs.some(t => t.id === tab) ? tab : "play";

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5 pm-page">
      {/* ══ HERO ══ */}
      <PageHero kicker="TKDL shadow bot protocol" icon={<CircuitBoard className="w-3.5 h-3.5" />} accent="#ff005c" accent2="#22d3ee"
        title={<><span>Play yourself.</span><br /><span style={{ WebkitTextFillColor: "#ff2f72", textShadow: "0 0 26px rgba(255,0,92,.55)" }}>Beat yourself.</span></>}
        sub={<>Every dart you throw teaches your Shadow Bot — your patterns, favourite segments and checkout targets — then turns them into an opponent you can face. <b style={{ color: "#fff" }}>250 darts to activate.</b></>}>
        <div className="grid grid-cols-3 gap-2 mt-4">
          {[
            { v: onlineCount, l: "Bots online", c: "#ff7aa6" },
            { v: `${TOTAL_BOT_GAMERSCORE}G`, l: "Available", c: "#ffd24a" },
            { v: roster.length, l: "Roster", c: "#7ff0ff" },
          ].map(t => (
            <div key={t.l} className="rounded-2xl px-1 py-2.5 text-center" style={{ background: "linear-gradient(180deg, rgba(255,255,255,.08), rgba(255,255,255,.015))", border: "1px solid rgba(255,255,255,.12)" }}>
              <div className="tabular-nums leading-none" style={{ fontFamily: "Oswald, sans-serif", fontWeight: 700, fontSize: 24, color: t.c, textShadow: `0 0 14px ${t.c}77` }}>{t.v}</div>
              <div className="pm-lab justify-center mt-1" style={{ fontSize: 8.5, letterSpacing: ".12em" }}>{t.l}</div>
            </div>
          ))}
        </div>
        {/* Level roadmap */}
        <div className="mt-4 rounded-2xl p-3" style={{ background: "rgba(0,0,0,.25)", border: "1px solid rgba(255,255,255,.08)" }}>
          <div className="pm-lab mb-2.5" style={{ fontSize: 9 }}>Bot levels · 3-dart avg</div>
          <div className="grid grid-cols-6 gap-2">
            {LEVEL_STEPS.map((step, i) => (
              <div key={step.key} className="flex flex-col items-center min-w-0">
                <div className="rounded-md w-full" style={{ height: 6 + i * 4, marginTop: 20 - i * 4, background: `linear-gradient(180deg, ${step.color}, ${step.color}33)`, boxShadow: `0 0 8px ${step.color}66` }} />
                <span className="whitespace-nowrap mt-1.5" style={{ fontFamily: "Oswald, sans-serif", fontSize: 8, letterSpacing: "0", textTransform: "uppercase", color: step.color }}>{step.label.replace("Pro Tour", "Pro")}</span>
                <span className="tabular-nums" style={{ fontFamily: "Oswald, sans-serif", fontSize: 9.5, color: "#8f8aa3" }}>{step.threshold}</span>
              </div>
            ))}
          </div>
        </div>
      </PageHero>


      <nav className="sh-tabs" aria-label="Shadow sections">
        {tabs.map(t => <button key={t.id} type="button" className={view === t.id ? "on" : ""} aria-pressed={view === t.id} onClick={() => pick(t.id)}>{t.label}</button>)}
      </nav>

      {view === "play" && (<>
        {/* each one shows only when its switch is on */}
        <GhostRun />
        <Rehearsal />
        <ShadowBounty />
        <ShadowDoubles />
        <HauntAFriend />
      </>)}

      {view === "leagues" && (<>
        <Chapter title="Shadow Cup" accent="#a78bfa" aside={<span className="pm-chip">Weekly</span>} />
        <ShadowCup />
        <Chapter title="Shadow Ladder" accent="#a78bfa" aside={<span className="pm-chip">Nightly</span>} />
        <ShadowLadder />
        <MirrorSeason />
        <ShadowPredictions />
      </>)}

      {view === "report" && <ShadowReport />}

      {view === "roster" && (<>
        <Chapter title="Roster" accent="#22d3ee" aside={<span className="pm-chip">{onlineCount} / {roster.length} online</span>} />
        {roster.length === 0 ? (
          <div className="pm-card py-10 text-center">
            <div className="text-sm animate-pulse" style={{ color: "#8f8aa3" }}>Loading bots…</div>
          </div>
        ) : (
          <div className="sh-roster">
            {roster.map((bot, rank) => {
              const color = bot.locked ? "#ff5c93" : (LEVEL_COLOR[bot.accuracyLevel ?? "beginner"] ?? "#94a3b8");
              const label = bot.locked ? "Offline" : (LEVEL_LABEL[bot.accuracyLevel ?? "beginner"] ?? "Beginner");
              const activeLvl = bot.accuracyLevel ? LEVEL_STEPS.findIndex(st => st.key === bot.accuracyLevel) : -1;
              const Trend = bot.locked ? null : bot.progressToNext > 70 && activeLvl < LEVEL_STEPS.length - 1 ? TrendingUp : bot.progressToNext < 20 && activeLvl > 0 ? TrendingDown : Minus;
              const trendC = Trend === TrendingUp ? "#4ade80" : Trend === TrendingDown ? "#ff5c93" : "#8f8aa3";
              const medal = !bot.locked && rank < 3 ? ["gold", "silver", "bronze"][rank] : "";
              return (
                <Link key={bot.playerId} href={`/shadow-bot/${bot.playerId}`}>
                  <div className={`sh-bot${bot.locked ? " locked" : ""}${medal ? ` ${medal}` : ""}`} style={{ ["--c" as any]: color }}>
                    <span className="sh-rank">{rank + 1}</span>
                    <span className="sh-ic">{bot.locked ? <Lock className="w-4 h-4" /> : <Ghost className="w-4 h-4" />}</span>
                    <span className="sh-main">
                      <b><em>Shadow</em> {bot.playerName}</b>
                      <small><span className="sh-lvl">{label}</span>{bot.locked ? `${bot.totalDarts} / 250 darts to activate` : `${bot.totalDarts.toLocaleString()} darts`}</small>
                      <i className="sh-bar"><i style={{ width: `${bot.locked ? Math.min(100, bot.totalDarts / 2.5) : bot.progressToNext}%` }} /></i>
                    </span>
                    <span className="sh-avg">{!bot.locked && bot.computedAvg != null ? <><b>{bot.computedAvg.toFixed(1)}</b><small>avg {Trend && <Trend className="inline w-3 h-3" style={{ color: trendC }} />}</small></> : <ChevronRight className="w-4 h-4" />}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </>)}
    </div>
  );
}
