import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Swords, Dumbbell, Crosshair, Zap } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";
import { CollapsibleAdminSection } from "./collapsible-section";
import { applySettingsPatch, replaceAppSettings, type AppSettings } from "@/hooks/use-settings";
import { CareerBetaReset } from "./career-beta-reset";
import { useListPlayers } from "@workspace/api-client-react";
import { nameClip } from "@/lib/caller-pack";

/** Recorded Caller: which active players have no name call yet (the caller skips their name until one is made). */
function CallerNamesCheck() {
  const { data } = useListPlayers();
  const players = ((data ?? []) as { id: number; name: string; isActive?: boolean }[]).filter(p => p.isActive !== false);
  if (!players.length) return null;
  const missing = players.filter(p => !nameClip(p.name));
  return (
    <div className="rounded-xl p-3 mt-3" style={{ background: "rgba(0,229,160,0.05)", border: "1px solid rgba(0,229,160,0.2)" }}>
      <div className="text-xs font-bold uppercase tracking-wider" style={{ fontFamily: "Oswald, sans-serif", color: "#00e5a0" }}>Recorded Caller · player names</div>
      <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.55)" }}>
        {missing.length === 0 ? "Every active player has a name call."
          : <>No name call yet for <b style={{ color: "#fff" }}>{missing.map(p => p.name).join(", ")}</b>. The caller leaves the name out for them ("You require 40") until a clip is made. Ask Claude to make the missing names.</>}
      </p>
    </div>
  );
}

// Friendly display names for the two-stage (admin-preview → live-for-everyone)
// flags stored in featureFlagsTable, as opposed to the simple on/off flags
// above that live in the plain settingsTable. card_shop/coins are long since
// fully live with no reason to ever move again, so they're left out. Card
// Clash used to be in that same "never moves" category too — this comment
// used to say so — but it's since been given a real kill switch
// (routes/card-clash.ts) so it CAN be turned off, which means it needs to
// live here, driving the real featureFlagsTable row, not the old plain
// "Card Clash" switch below (now removed) that patched the unrelated
// settingsTable and never touched the row this kill switch actually reads.
// That mismatch is exactly why the toggle looked like it worked while Card
// Clash stayed reachable (or, as happened here, looked "on" while the real
// flag was actually off with no way to change it back from this page).
const STAGED_FLAG_LABELS: Record<string, string> = {
  card_clash: "Card Clash",
  tkdl_live: "TKDL Live",
  new_scoring_ui: "New Scoring UI",
  clubhouse: "The Clubhouse",
  league_target: "League Target",
  gaffer: "The Gaffer",
  tour_career_2: "Career 2.0 BETA",
  // Newer features that shipped behind admin preview (Dec 2026). Shadow flags live on the Shadow page; Card Clash's shop and coins stay benched.
  gauntlet: "The Gauntlet",
  dice_darts: "Dice Darts",
  scouting_reports: "Scouting Reports",
  career_achievements: "Career Achievements",
  boss_extras: "Boss Battle Extras (Krampus, 3D arena)",
  tournament_live: "Tournaments on TKDL LIVE",
  tournament_creator: "Tournament Creator",
  m501_bosses: "Master-501 Tier Bosses",
  m501_cup: "Master-501 Monthly Cup",
  match_of_the_week: "Match of the Week",
  h2h_depth: "Head-to-Head in Depth",
  aim_recording: "Dart Map Recording",
  caller_voice: "Recorded Caller",
  late_joiners: "Late Joiners",
  online_play: "Online Play (with board camera)",
  showdown: "Showdown (monthly picked teams)",
  autoscore_lab: "Autoscore Lab (camera scoring test)",
  training: "Training (coach, ladder, new games)",
  clips: "Clips (board camera highlights)",
  wrapped: "2026 Wrapped",
  season_stats: "Season stats tab",
  tournament_call_it: "Tournaments: Call it here",
};
const STAGED_FLAG_ORDER = ["card_clash", "tkdl_live", "new_scoring_ui", "clubhouse", "league_target", "gaffer", "tour_career_2",
  "gauntlet", "dice_darts", "scouting_reports", "career_achievements", "boss_extras", "tournament_live", "tournament_creator", "m501_bosses", "m501_cup",
  "match_of_the_week", "h2h_depth", "aim_recording", "caller_voice", "late_joiners", "online_play", "showdown",
  "autoscore_lab", "training", "clips", "wrapped", "season_stats", "tournament_call_it"];

interface StagedFlag {
  featureName: string;
  enabled: boolean;
  adminTestMode: boolean;
  description: string | null;
}
type StagedState = "off" | "preview" | "live";

function stagedStateOf(f: StagedFlag): StagedState {
  if (f.enabled) return "live";
  if (f.adminTestMode) return "preview";
  return "off";
}

export function FeatureFlags() {
  const [liveScorer,        setLiveScorer]        = useState<boolean | null>(null);
  const [communityOn,       setCommunityOn]        = useState<boolean | null>(null);
  const [messagingOn,       setMessagingOn]        = useState<boolean | null>(null);
  const [notificationsOn,   setNotificationsOn]    = useState<boolean | null>(null);
  const [shadowLeagueOn,    setShadowLeagueOn]     = useState<boolean | null>(null);
  const [doublesEventOn,    setDoublesEventOn]     = useState<boolean | null>(null);
  const [heatmapOn,         setHeatmapOn]          = useState<boolean | null>(null);
  const [voiceCalloutsOn,   setVoiceCalloutsOn]    = useState<boolean | null>(null);
  const [bossBattleOn,      setBossBattleOn]       = useState<boolean | null>(null);
  const [boardCurseOn,      setBoardCurseOn]       = useState<boolean | null>(null);
  const [shiftWarsOn,       setShiftWarsOn]        = useState<boolean | null>(null);
  const [unevenTeamsOn,     setUnevenTeamsOn]      = useState<boolean | null>(null);
  const [stagedFlags,       setStagedFlags]        = useState<StagedFlag[] | null>(null);
  const [stagedBusy,        setStagedBusy]         = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const loadStagedFlags = () => {
    return fetch("/api/admin/feature-flags", { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then((rows: StagedFlag[]) => setStagedFlags(rows.filter(r => STAGED_FLAG_LABELS[r.featureName])))
      .catch(() => setStagedFlags([]));
  };

  useEffect(() => { loadStagedFlags(); }, []);

  // Each target state maps to a deterministic sequence of the three existing
  // endpoints (admin-test / enable-all / disable) so the result is always
  // exactly the state clicked, regardless of whatever combination the flag
  // was previously in — e.g. "Off" always calls both admin-test(false) and
  // disable(), since disable() alone leaves a flag that was mid-preview
  // still visible to the admin (it only clears `enabled`, not
  // `adminTestMode` — see setAdminTestMode/disableFeature in
  // feature-flags-service.ts).
  const setStagedState = async (featureName: string, target: StagedState, label: string) => {
    setStagedBusy(featureName);
    try {
      if (target === "live") {
        const preview = await fetch(`/api/admin/feature-flags/${featureName}/admin-test`, {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        });
        if (!preview.ok) throw new Error((await preview.json().catch(() => null))?.error ?? "Could not finish preview");
        const response = await fetch(`/api/admin/feature-flags/${featureName}/enable-all`, { method: "POST", credentials: "include" });
        if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Could not enable feature");
      } else if (target === "preview") {
        const disabled = await fetch(`/api/admin/feature-flags/${featureName}/disable`, { method: "POST", credentials: "include" });
        if (!disabled.ok) throw new Error((await disabled.json().catch(() => null))?.error ?? "Could not enter preview");
        const response = await fetch(`/api/admin/feature-flags/${featureName}/admin-test`, {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: true }),
        });
        if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Could not enable preview");
      } else {
        const disabled = await fetch(`/api/admin/feature-flags/${featureName}/disable`, { method: "POST", credentials: "include" });
        if (!disabled.ok) throw new Error((await disabled.json().catch(() => null))?.error ?? "Could not disable feature");
        const preview = await fetch(`/api/admin/feature-flags/${featureName}/admin-test`, {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        });
        if (!preview.ok) throw new Error((await preview.json().catch(() => null))?.error ?? "Could not disable preview");
      }
      await loadStagedFlags();
      await queryClient.invalidateQueries({ queryKey: ["feature-status", featureName] });
      if (featureName === "tour_career_2") await queryClient.invalidateQueries({ queryKey: ["career"] });
      const settingsResponse = await fetch("/api/settings", { cache: "no-store" });
      if (settingsResponse.ok) replaceAppSettings(queryClient, await settingsResponse.json() as AppSettings);
      toast({ title: `${label} — ${target === "live" ? "live for everyone" : target === "preview" ? "admin preview only" : "hidden"}` });
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to update feature flag", variant: "destructive" });
    } finally {
      setStagedBusy(null);
    }
  };

  useEffect(() => {
    fetch("/api/settings")
      .then(r => r.ok ? r.json() : {})
      .then((s: Record<string, unknown>) => {
        setLiveScorer(s.live_scorer_enabled === true);
        setCommunityOn(s.community_enabled === true);
        setMessagingOn(s.messaging_enabled === true);
        setNotificationsOn(s.notifications_enabled === true);
        setShadowLeagueOn(s.shadow_league_enabled === true);
        setDoublesEventOn(s.doubles_event_enabled !== false);
        setHeatmapOn(s.dartboard_heatmap_enabled === true);
        setVoiceCalloutsOn(s.voice_callouts_enabled === true);
        setBossBattleOn(s.boss_battle_enabled === true);
        setBoardCurseOn(s.board_curse_enabled === true);
        setShiftWarsOn(s.shift_wars_enabled === true);
        setUnevenTeamsOn(s.uneven_teams_enabled === true);
      })
      .catch(() => {
        setLiveScorer(false);
        setCommunityOn(false); setMessagingOn(false); setNotificationsOn(false); setShadowLeagueOn(false);
        setDoublesEventOn(true);
        setHeatmapOn(false); setVoiceCalloutsOn(false); setBossBattleOn(false); setBoardCurseOn(false); setShiftWarsOn(false);
        setUnevenTeamsOn(false);
      });
  }, []);

  const patchSetting = async (key: string, val: boolean, label: string) => {
    try {
      const response = await fetch(`/api/admin/settings/${key}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: String(val) }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Failed to update setting");
      applySettingsPatch(queryClient, { [key]: val } as Partial<AppSettings>);
      toast({ title: label });
    } catch (error) {
      await queryClient.invalidateQueries({ queryKey: ["app-settings"] });
      toast({ title: "Error", description: error instanceof Error ? error.message : "Failed to update setting", variant: "destructive" });
      throw error;
    }
  };

  const row = (label: string, desc: string, val: boolean | null, setter: (v: boolean) => void, key: string, onLabel: string, offLabel: string) => (
    <div className="flex items-center justify-between">
      <div>
        <div className="text-sm font-bold" style={{ color: "rgba(255,255,255,0.8)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>{label}</div>
        <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.3)" }}>{desc}</div>
      </div>
      <Switch
        checked={val === true}
        disabled={val === null}
        onCheckedChange={v => {
          const previous = val === true;
          setter(v);
          void patchSetting(key, v, v ? onLabel : offLabel).catch(() => setter(previous));
        }}
      />
    </div>
  );

  return (
    <CollapsibleAdminSection title="Feature Flags" icon={Zap} accent="#a78bfa" borderColor="rgba(167,139,250,0.15)" background="rgba(167,139,250,0.02)"
      badge={<span className="text-xs font-bold uppercase px-2 py-0.5 rounded-full ml-1" style={{ background: "rgba(167,139,250,0.12)", border: "1px solid rgba(167,139,250,0.3)", color: "#a78bfa", fontFamily: "Oswald, sans-serif" }}>Dev</span>}>
      <div className="px-5 py-4 space-y-5">
        {row("Match Scorer", "Show the in-game scorer in the nav for all players", liveScorer, setLiveScorer, "live_scorer_enabled", "Match Scorer enabled", "Match Scorer hidden")}
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
        {row("Community Feed", "Show the Community section in the nav, allow players to post, and enable automatic match posts (180s, checkouts, eliminations, etc.)", communityOn, setCommunityOn, "community_enabled", "Community enabled", "Community hidden")}
        {row("Direct Messaging", "Allow players to send each other private messages via the Account page", messagingOn, setMessagingOn, "messaging_enabled", "Messaging enabled", "Messaging disabled")}
        {row("Notifications", "Fire in-app notifications for reactions, comments, messages, and match events", notificationsOn, setNotificationsOn, "notifications_enabled", "Notifications enabled", "Notifications disabled")}
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
        {row("Shadow League", "Enable the /shadow-league page — shows all bots ranked by average. Enable once 4+ bots are active", shadowLeagueOn, setShadowLeagueOn, "shadow_league_enabled", "Shadow League live", "Shadow League hidden")}
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
        <div>
          <div className="text-xs font-bold uppercase mb-1" style={{ color: "rgba(255,255,255,0.25)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>Season Events</div>
          <div className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.2)" }}>Turn a season event on or off — handy for events you only run some seasons.</div>
          {row("Doubles Event", "Random-draw team event alongside the main season — Play, Submit Match, and Match Scorer all hide it when off", doublesEventOn, setDoublesEventOn, "doubles_event_enabled", "Doubles Event live", "Doubles Event hidden")}
        </div>
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
        <div>
          <div className="text-xs font-bold uppercase mb-1" style={{ color: "rgba(255,210,74,0.5)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>⚠ Beta Features</div>
          <div className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.2)" }}>New and untested — try them out yourself first before turning them on for everyone.</div>
          <div className="space-y-5">
            {row("Dartboard Heatmap", "Visual board showing where a player's darts actually land, on their stats page — needs 60+ logged darts to show anything", heatmapOn, setHeatmapOn, "dartboard_heatmap_enabled", "Dartboard Heatmap live", "Dartboard Heatmap hidden")}
            {row("Voice Call-Outs", "Match Scorer announces scores, checkouts, and 180s out loud using the browser's built-in voice — players can still mute it themselves at the table", voiceCalloutsOn, setVoiceCalloutsOn, "voice_callouts_enabled", "Voice Call-Outs live", "Voice Call-Outs hidden")}
            {row("Boss Battle", "A ladder of CPU bosses with fixed debuffs built from Card Clash's effects system — arcade only, no Elo impact. Test the ladder yourself before turning it on for everyone", bossBattleOn, setBossBattleOn, "boss_battle_enabled", "Boss Battle live", "Boss Battle hidden")}
            {row("Board Curse", "A standalone mode where random curses strike as a leg goes on, getting worse the longer it runs — solo, vs a bot, or vs a friend. Arcade only, no Elo impact. Test it yourself before turning it on for everyone", boardCurseOn, setBoardCurseOn, "board_curse_enabled", "Board Curse live", "Board Curse hidden")}
            {row("Shift Wars", "A standing 3-team department competition using the same points/wager rules as the Doubles Event — fixed rosters, no random draw. Manage teams and rosters below once live", shiftWarsOn, setShiftWarsOn, "shift_wars_enabled", "Shift Wars live", "Shift Wars hidden")}
            {row("Uneven Teams", "A toggle in Match Scorer, under Singles/2v2/3v3/Doubles Event/Shift Wars once one of those is picked — lets one side have more players than the other (e.g. 1v2). One shared score per side, bigger side gets more throws per round instead of a score head start. Under Singles/2v2/3v3, sides can be any grouping of players you like, even across official Doubles pairings — it settles against individual points/Elo, like a Team Match. Under Doubles Event/Shift Wars it only ever means \"short-handed\" — fewer of that pairing's or department's own players than usual — and still counts for the real season standings; it can never mix players from two different pairings or departments into one side. Different from 'Turn this into a Team Match' on Submit Match, which settles individual points after a match already played elsewhere — this one plays live, right here in the scorer. Kept off the Format list until you turn it on", unevenTeamsOn, setUnevenTeamsOn, "uneven_teams_enabled", "Uneven Teams live", "Uneven Teams hidden")}
          </div>
        </div>
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
        <div>
          <div className="text-xs font-bold uppercase mb-1" style={{ color: "rgba(255,210,74,0.5)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>⚠ Staged Rollout</div>
          <div className="text-xs mb-3" style={{ color: "rgba(255,255,255,0.2)" }}>These roll out in two steps — preview it yourself first, then flip it live for everyone once you're happy with it.</div>
          <div className="space-y-4">
            {STAGED_FLAG_ORDER.map(name => {
              const flag = stagedFlags?.find(f => f.featureName === name);
              const label = STAGED_FLAG_LABELS[name];
              const state = flag ? stagedStateOf(flag) : null;
              const busy = stagedBusy === name;
              const opt = (target: StagedState, text: string) => (
                <button
                  key={target}
                  disabled={!flag || busy}
                  onClick={() => setStagedState(name, target, label)}
                  className="flex-1 py-1.5 text-[0.65rem] font-bold uppercase rounded-md tracking-wider transition-colors"
                  style={{
                    fontFamily: "Oswald, sans-serif",
                    background: state === target ? (target === "live" ? "rgba(0,229,160,0.18)" : target === "preview" ? "rgba(255,210,74,0.18)" : "rgba(255,255,255,0.06)") : "transparent",
                    color: state === target ? (target === "live" ? "#00e5a0" : target === "preview" ? "#ffd24a" : "rgba(255,255,255,0.5)") : "rgba(255,255,255,0.3)",
                    border: `1px solid ${state === target ? (target === "live" ? "rgba(0,229,160,0.4)" : target === "preview" ? "rgba(255,210,74,0.4)" : "rgba(255,255,255,0.15)") : "transparent"}`,
                    cursor: !flag || busy ? "default" : "pointer",
                    opacity: busy ? 0.5 : 1,
                  }}
                >
                  {text}
                </button>
              );
              return (
                <div key={name}>
                  <div className="text-sm font-bold" style={{ color: "rgba(255,255,255,0.8)", fontFamily: "Oswald, sans-serif", letterSpacing: "0.06em" }}>{label}</div>
                  {flag?.description && <div className="text-xs mt-0.5 mb-2" style={{ color: "rgba(255,255,255,0.3)" }}>{flag.description}</div>}
                  <div className="flex gap-1.5 p-1 rounded-lg" style={{ background: "rgba(0,0,0,0.25)" }}>
                    {opt("off", "Hidden")}
                    {opt("preview", "Admin Preview")}
                    {opt("live", "Live For Everyone")}
                  </div>
                </div>
              );
            })}
            <CareerBetaReset />
          </div>
        </div>
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
        <div className="flex gap-2">
          <a href="/community" className="flex-1 py-2.5 text-center text-xs font-bold uppercase rounded-lg tracking-wider"
            style={{ background: "rgba(0,229,160,0.08)", border: "1px solid rgba(0,229,160,0.25)", color: "#00e5a0", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em" }}>
            Community →
          </a>
        </div>
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
        <div className="flex gap-2">
          <a href="/play" className="flex-1 py-2.5 text-center text-xs font-bold uppercase rounded-lg tracking-wider"
            style={{ background: "rgba(255,0,92,0.1)", border: "1px solid rgba(255,0,92,0.3)", color: "#ff005c", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em" }}>
            <Swords className="inline w-3.5 h-3.5 mr-1.5" />Match Scorer →
          </a>
          <a href="/practice" className="flex-1 py-2.5 text-center text-xs font-bold uppercase rounded-lg tracking-wider"
            style={{ background: "rgba(167,139,250,0.1)", border: "1px solid rgba(167,139,250,0.3)", color: "#a78bfa", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em" }}>
            <Dumbbell className="inline w-3.5 h-3.5 mr-1.5" />Practice →
          </a>
          <a href="/shadow-bot" className="flex-1 py-2.5 text-center text-xs font-bold uppercase rounded-lg tracking-wider"
            style={{ background: "rgba(0,212,255,0.08)", border: "1px solid rgba(0,212,255,0.25)", color: "#00d4ff", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em" }}>
            <Crosshair className="inline w-3.5 h-3.5 mr-1.5" />Shadow Bot →
          </a>
          <a href="/shadow-league" className="flex-1 py-2.5 text-center text-xs font-bold uppercase rounded-lg tracking-wider"
            style={{ background: "rgba(255,210,74,0.08)", border: "1px solid rgba(255,210,74,0.25)", color: "#ffd24a", fontFamily: "Oswald, sans-serif", letterSpacing: "0.1em" }}>
            Shadow League →
          </a>
        </div>
      </div>
      <CallerNamesCheck />
    </CollapsibleAdminSection>
  );
}
