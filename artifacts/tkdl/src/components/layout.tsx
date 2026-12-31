import { CARD_CLASH_BENCHED } from "@/lib/card-clash-bench";
import { useFeature } from "@/lib/useFeature";
import { useLiteMotion } from "@/lib/motion-mode";
import { setWinScenes, winScenesOn } from "@/lib/win-scene";
import { isCallerOn, setCallerOn, stopCalls, call as callerCall } from "@/lib/caller-pack";
import { useOnlineAllowed } from "@/lib/online-access";
import { Link, useLocation } from "wouter";
import { ResumeNudge } from "@/components/ResumeNudge";
import { SeasonalTheme } from "@/components/SeasonalTheme";
import { WelcomeTour } from "@/components/WelcomeTour";
import { useQuery } from "@tanstack/react-query";
import { Camera, Clapperboard, Dices, Globe, Volume2, Gauge, Trophy, Users, History, Medal, Shield, Plus, Target, LayoutDashboard, BookOpen, Menu, X, Swords, Dumbbell, CircuitBoard, Star, Award, UserCircle, LogIn, MessageSquare, Bell, Skull, Flame, Tv, Sparkles, Gift, ChevronLeft, CalendarDays, Download, RefreshCw, Radio, Images, Briefcase, ChevronDown, ChevronRight, ScrollText } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { useGetStatsSummary, useGetLeaderboard } from "@workspace/api-client-react";
import { useAuth } from "@/context/auth";
import { useSettings } from "@/hooks/use-settings";
import { NotificationOptInPrompt } from "@/components/NotificationOptInPrompt";
import { isFeatureOn } from "@/lib/useFeature";
import { useToast } from "@/hooks/use-toast";
import { isUserIdle, onUserBack } from "@/lib/user-idle";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const hubNav = [
  { href: "/",             label: "Hub",          icon: LayoutDashboard },
];
const communityNav = [
  { href: "/community",    label: "Off the Oche", icon: MessageSquare   },
];
const playNav = [
  { href: "/submit",       label: "Submit Match", icon: Plus            },
  { href: "/matchday",     label: "Matchday Control", icon: Radio       },
];
const practiceNav = [
  { href: "/practice",     label: "Practice",     icon: Dumbbell        },
];
const tourModeNav = [
  { href: "/career",       label: "Career BETA",  icon: Briefcase       },
  { href: "/tour",         label: "Classic Tour", icon: Star            },
];
const master501Nav = [
  { href: "/master501",    label: "Master-501",   icon: Target          },
];
const botNav = [
  { href: "/shadow-bot",   label: "Shadow Bot",   icon: CircuitBoard    },
  { href: "/shadow-league", label: "Shadow League", icon: Trophy        },
];
const cardClashNav = [
  { href: "/card-clash",   label: "Card Clash",   icon: Medal           },
];
const bossBattleNav = [
  { href: "/boss-battle",  label: "Boss Battle",  icon: Skull           },
];
const boardCurseNav = [
  { href: "/board-curse",  label: "Board Curse",  icon: Flame           },
];
// Beta — gated behind the tkdl_live feature flag (see routes/broadcast.ts).
// Shown in the nav once an admin flips it live for everyone, or always to
// an admin session so they can reach the preview before that.
const tkdlLiveNav = [
  { href: "/tkdl-live",   label: "TKDL LIVE",    icon: Sparkles        },
];
const leagueNav = [
  { href: "/leaderboard",  label: "Standings",    icon: Trophy          },
  { href: "/players",      label: "Players",      icon: Users           },
  { href: "/match-centre",  label: "Match Centre", icon: CalendarDays    },
  { href: "/seasons",      label: "Seasons",      icon: History         },
  { href: "/rules",        label: "Rules",        icon: BookOpen        },
  // Full-screen spectator/TV view (see pages/broadcast.tsx) — was a fully
  // working route with no link anywhere in the app, so nobody could find it
  // outside of typing the URL directly.
  { href: "/broadcast",    label: "Broadcast",    icon: Tv              },
];

// Records & honours: the league's history in one place (split out of League).
const recordsNav = [
  { href: "/records",       label: "League Records", icon: ScrollText     },
  { href: "/hall-of-fame",  label: "Hall of Fame",   icon: Award          },
  { href: "/hall-of-shame", label: "Hall of Shame",  icon: Skull          },
  // Full head-to-head comparison view (pages/head-to-head.tsx, routed at /h2h).
  { href: "/rivalries",     label: "Rivalries",      icon: Flame          },
  { href: "/h2h",           label: "Head to Head",   icon: Swords         },
  { href: "/posters",       label: "Poster Library", icon: Images         },
];

const achievementsNav = [
  { href: "/achievements", label: "Achievements", icon: Medal           },
];
const configNav = [
  { href: "/admin",        label: "Admin",        icon: Shield          },
];

type TickerEntry = { text: string; cls?: string };

const ACCENT_CLS: Record<string, string> = {
  red:    "accent-red",
  gold:   "accent-gold",
  purple: "accent-purple",
  blue:   "accent-blue",
  green:  "accent-green",
};

/**
 * Poll only while this page is actually visible. A forgotten background tab
 * should not keep the Render service awake or keep querying the database.
 * Refresh immediately when the user returns so badges do not feel stale.
 */
function useVisiblePolling(load: () => void | Promise<void>, intervalMs: number, enabled = true, initialDelayMs = 0) {
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!enabled) return;
    let running = false;
    const refresh = async () => {
      if (isUserIdle() || running) return;
      running = true;
      try { await loadRef.current(); } catch { /* retain the last successful value */ } finally { running = false; }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const initialId = window.setTimeout(() => void refresh(), initialDelayMs);
    const id = window.setInterval(() => void refresh(), intervalMs);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const offBack = onUserBack(() => void refresh());
    return () => {
      offBack();
      window.clearInterval(id);
      window.clearTimeout(initialId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, initialDelayMs, intervalMs]);
}

function LiveTicker() {
  const { data: summary }     = useGetStatsSummary();
  const { data: leaderboard } = useGetLeaderboard();
  const [items, setItems]     = useState<TickerEntry[]>([]);
  const [feed, setFeed]       = useState<{ text: string; accent: string }[]>([]);

  useVisiblePolling(async () => {
    const response = await fetch("/api/stats/live-feed");
    if (!response.ok) return;
    const data = await response.json() as { text: string; accent: string }[];
    setFeed(data);
  }, 60_000, true, 2_000);

  useEffect(() => {
    const entries: TickerEntry[] = [];

    if (summary?.currentSeasonName) {
      entries.push({ text: `⚡ ${summary.currentSeasonName.toUpperCase()}`, cls: "accent-red" });
    }
    const top3 = leaderboard?.filter(e => e.status !== "ELIMINATED").slice(0, 3) ?? [];
    const medals = ["🥇", "🥈", "🥉"];
    top3.forEach((p, i) => {
      entries.push({ text: `${medals[i]} ${p.playerName.toUpperCase()} · ${p.points}pts`, cls: i === 0 ? "accent-gold" : undefined });
    });

    for (const item of feed) {
      entries.push({ text: item.text, cls: ACCENT_CLS[item.accent] });
    }

    if (entries.length > 0) setItems(entries);
  }, [summary, leaderboard, feed]);

  if (items.length === 0) return null;
  const doubled  = [...items, ...items];
  const duration = Math.max(40, items.length * 5);

  return (
    <div className="ticker-bar">
      <div className="ticker-label">LIVE</div>
      <div className="ticker-scroll-wrap">
        <div className="ticker-track" style={{ "--ticker-duration": `${duration}s` } as React.CSSProperties}>
          {doubled.map((item, i) => (
            <span key={i} className={`ticker-item ${item.cls ?? ""}`}>
              {item.text}<span className="ticker-sep">◆</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function AccountWidget({ unreadCount = 0, collapsed = false }: { unreadCount?: number; collapsed?: boolean }) {
  // No `loading` gate here on purpose — `user` is seeded from a cached copy
  // of the last confirmed session (see context/auth.tsx) so this renders
  // its real content on the very first paint instead of blanking out and
  // popping in a moment later once /api/auth/me resolves. If the session
  // actually changed since the cache was written, refresh() corrects
  // `user` and this re-renders — same as any other optimistic UI.
  const { user } = useAuth();
  return (
    <div style={{ borderTop: "1px solid rgba(255,255,255,0.05)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
      {user ? (
        <Link href="/account"
          className={`flex items-center gap-2.5 mx-2 my-1.5 px-3 py-2 rounded-xl transition-colors hover:bg-white/5 ${collapsed ? "justify-center px-2" : ""}`}
          style={{ background: "rgba(255,0,92,0.06)", border: "1px solid rgba(255,0,92,0.12)" }}>
          <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 relative"
            style={{ background: "rgba(255,0,92,0.18)", border: "1px solid rgba(255,0,92,0.3)" }}>
            <UserCircle className="w-4 h-4" style={{ color: "#ff005c" }} />
            {unreadCount > 0 && (
              <div className={`absolute rounded-full flex items-center justify-center text-white font-black ${collapsed ? "-top-0.5 -right-0.5 w-2.5 h-2.5" : "-top-1 -right-1 w-4 h-4"}`}
                style={{ background: "#ff005c", fontSize: "0.45rem", fontFamily: "Oswald, sans-serif", border: "1.5px solid #0a0612", zIndex: 10 }}>
                {!collapsed && (unreadCount > 9 ? "9+" : unreadCount)}
              </div>
            )}
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.75rem", fontWeight: 700, color: "#fff", letterSpacing: "0.04em", lineHeight: 1.2 }} className="truncate">
                {user.playerName}
              </div>
              <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.5rem", color: "rgba(255,255,255,0.28)", letterSpacing: "0.08em" }} className="truncate">
                @{user.username}{user.isAdmin ? " · Admin" : ""}
              </div>
            </div>
          )}
          {!collapsed && unreadCount > 0 && (
            <Bell className="w-3.5 h-3.5 shrink-0 animate-pulse" style={{ color: "#ff005c" }} />
          )}
        </Link>
      ) : (
        <Link href="/login"
          className={`flex items-center gap-2 mx-2 my-1.5 px-3 py-2 rounded-xl transition-opacity hover:opacity-70 ${collapsed ? "justify-center px-2" : ""}`}
          style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
          <LogIn className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,255,255,0.3)" }} />
          {!collapsed && (
            <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.72rem", color: "rgba(255,255,255,0.3)", letterSpacing: "0.08em" }}>
              Sign In
            </span>
          )}
        </Link>
      )}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const [location]                  = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const { toast } = useToast();
  const { data: summary }           = useGetStatsSummary();
  const { data: leaderboard }       = useGetLeaderboard();
  const eliminated                  = (summary as any)?.eliminatedCount ?? 0;

  const now         = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft    = daysInMonth - now.getDate();
  const monthPct    = Math.round((now.getDate() / daysInMonth) * 100);
  const leader      = leaderboard?.filter(e => e.status !== "ELIMINATED")[0] ?? null;

  useEffect(() => { setDrawerOpen(false); }, [location]);

  const { user: authUser }              = useAuth();
  const { data: appSettings }           = useSettings();
  const liveScorer       = appSettings?.live_scorer_enabled ?? false;
  const communityEnabled = appSettings?.community_enabled   ?? false;
  const cardClashEnabled = !CARD_CLASH_BENCHED && (appSettings?.card_clash_enabled ?? false);
  const bossBattleEnabled = appSettings?.boss_battle_enabled ?? false;
  const boardCurseEnabled = appSettings?.board_curse_enabled ?? false;
  const tkdlLiveEnabled  = appSettings?.tkdl_live_enabled   ?? false;
  const isStandalone = typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
  const isIos = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
  const canOfferInstall = !isStandalone && (installPrompt !== null || isIos);
  const careerStatus = useQuery({
    queryKey: ["feature-status", "tour_career_2", authUser?.playerId, authUser?.isAdmin],
    enabled: !!authUser,
    queryFn: async () => {
      // Batched with the other switches the page checks (lib/useFeature.ts).
      return { available: await isFeatureOn("tour_career_2") };
    },
    staleTime: 30_000,
  });
  const careerAvailable = !!authUser && careerStatus.data?.available === true;
  // Tournaments (admin preview behind tournament_creator until switched on for everyone).
  const tournamentsOn = useFeature("tournament_creator");
  const [liteOn, toggleLite] = useLiteMotion();
  // Recorded caller switch (only while the "caller_voice" flag is on or in admin preview).
  const callerAvailable = useFeature("caller_voice");
  const onlineAllowed = useOnlineAllowed();
  const showdownOn = useFeature("showdown");
  const wrappedOn = useFeature("wrapped");
  const clipsOn = useFeature("clips");
  const trainingOn = useFeature("training");
  const diceOn = useFeature("dice_darts");
  const autoscoreOn = useFeature("autoscore_lab");
  const [scenes, setScenesState] = useState(winScenesOn);
  useEffect(() => { const f = () => setScenesState(winScenesOn()); window.addEventListener("tkdl:win-scenes", f); return () => window.removeEventListener("tkdl:win-scenes", f); }, []);
  const [callerOn, setCallerOnState] = useState(() => isCallerOn());
  useEffect(() => {
    const sync = () => setCallerOnState(isCallerOn());
    window.addEventListener("tkdl:caller-change", sync);
    return () => window.removeEventListener("tkdl:caller-change", sync);
  }, []);
  const toggleCaller = () => { const on = !isCallerOn(); setCallerOn(on); if (on) callerCall(["game_on"]); else stopCalls(); };
  // Inside a Career save, Career has its own bottom bar; the league ticker and app nav would pull you out of it.
  const inCareerSave = /^\/career\/[^/]+/.test(location);
  const matchInProgressRoute = /^\/(play|practice|dice-darts|master501|card-clash|boss-battle|board-curse)(\/|$)/.test(location) || /^\/tour\/[^/]+/.test(location);

  useEffect(() => {
    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("sw-update", onUpdate);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("sw-update", onUpdate);
    };
  }, []);

  async function offerInstall() {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setInstallPrompt(null);
      return;
    }
    toast({ title: "Install TKDL on iPhone", description: "In Safari, tap Share, then choose Add to Home Screen." });
  }

  const mobileNavItems = [
    { href: "/",            label: "Hub",       icon: LayoutDashboard, color: "#0066ff" },
    { href: "/leaderboard", label: "Standings", icon: Trophy,          color: "#ffd24a" },
    liveScorer
      ? { href: "/play",   label: "Score",     icon: Swords,          color: "#ff005c" }
      : { href: "/submit", label: "Submit",    icon: Plus,            color: "#ff005c" },
    { href: "/practice",    label: "Practice",  icon: Dumbbell,        color: "#00e5a0" },
  ];
  const [unreadCount, setUnreadCount]   = useState(0);
  const [communityUnread, setCommunityUnread] = useState(0);
  useVisiblePolling(async () => {
    const response = await fetch("/api/notifications/unread-count", { credentials: "include" });
    const data = response.ok ? await response.json() as { count: number; communityCount?: number } : { count: 0, communityCount: 0 };
    setUnreadCount(data.count);
    setCommunityUnread(data.communityCount ?? 0);
  }, 30_000, Boolean(authUser));

  // The same response also carries the Community-only subtotal, avoiding a
  // second session lookup and database count every 30 seconds on every page.

  // TKDL LIVE nav badge — lights up when a broadcast edition has published
  // since this player last opened /tkdl-live (see GET /broadcast/live-status
  // and the mark-seen call in pages/tkdl-live.tsx).
  const [hasNewEdition, setHasNewEdition] = useState(false);
  useVisiblePolling(async () => {
    const response = await fetch("/api/broadcast/live-status", { credentials: "include" });
    const data = response.ok ? await response.json() as { hasNewEdition: boolean } : { hasNewEdition: false };
    setHasNewEdition(data.hasNewEdition);
  }, 60_000, Boolean(authUser && (tkdlLiveEnabled || authUser.isAdmin)));

  // Desktop-only rail collapse — remembered per browser, never applies to
  // the mobile drawer (see .sidebar-rail.collapsed's min-width guard).
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem("tkdl-sidebar-collapsed") === "1"); } catch { /* ignore */ }
  }, []);
  function toggleCollapsed() {
    setCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem("tkdl-sidebar-collapsed", next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  }

  // Single shared tooltip for collapsed-mode nav items — a fixed-position
  // element positioned via getBoundingClientRect on hover/focus, rather than
  // one per item, so it isn't clipped by <nav>'s own overflow-y:auto (which
  // also clips the x-axis — see the .nav-edge-fade comment in index.css).
  const [tooltip, setTooltip] = useState<{ label: string; x: number; y: number } | null>(null);

  type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }> };
  const dynamicPlayNav: NavItem[] = [
    ...(liveScorer ? [...playNav, { href: "/play", label: "Match Scorer", icon: Swords }] : playNav),
    ...(onlineAllowed ? [{ href: "/online", label: "Play Online", icon: Globe }] : []),
    ...(showdownOn ? [{ href: "/showdown", label: "Showdown", icon: Swords }] : []),
  ];
  const dynamicBotNav: NavItem[] = botNav;
  const dynamicCardClashNav: NavItem[] = cardClashEnabled ? cardClashNav : [];
  const dynamicBossBattleNav: NavItem[] = bossBattleEnabled ? bossBattleNav : [];
  const dynamicBoardCurseNav: NavItem[] = boardCurseEnabled ? boardCurseNav : [];
  // Visible once live for everyone, or always to an admin session (so they
  // can reach the preview screen while it's still being built) — same
  // "enabled OR admin" shape as the Community section just above.
  const dynamicTkdlLiveNav: NavItem[] = (tkdlLiveEnabled || authUser?.isAdmin) ? tkdlLiveNav : [];

  // One accent colour per nav section, reused for its label dot, its items'
  // active-icon chip, and any badge on those items — the colour pass the
  // desktop sidebar preview was approved on. Card Clash keeps its own
  // established brand orange like every other section; it's not muted here
  // — Card Clash itself is on hold, but colouring its nav row the same way
  // as the rest isn't a change to the feature, just to this row's paint.
  // Hub on its own, then Play, League, Practice & Arcade, Tour, TKDL (the shows, news and Wrapped) and Records, plus
  // Admin (Graeme, 30 Dec). The Autoscore Lab sits in Admin until it works, then becomes an option when a match starts. Broadcast, the Poster
  // Library and Card Clash are hidden from players; admins reach them from the Admin group.
  const isAdmin = !!authUser?.isAdmin;
  const showCommunity = communityEnabled || isAdmin;
  const NAV_SECTIONS: Array<{ key: string; label: string; items: NavItem[]; color: string; show: boolean }> = [
    { key: "hub", label: "Hub", color: "#c4b5fd", show: true, items: hubNav },
    { key: "play", label: "Play", color: "#ff005c", show: true, items: dynamicPlayNav },
    { key: "league", label: "League", color: "#38bdf8", show: true, items: [
      ...leagueNav.filter(i => i.href !== "/broadcast" && i.href !== "/rules").slice(0, 3),
      ...(tournamentsOn ? [{ href: "/tournaments", label: "Tournaments", icon: Swords }] : []),
      ...leagueNav.filter(i => i.href === "/seasons"),
      ...recordsNav.filter(i => i.href === "/rivalries" || i.href === "/h2h"),
      ...leagueNav.filter(i => i.href === "/rules"),
    ] },
    { key: "practice", label: "Practice & Arcade", color: "#00e5a0", show: true, items: [
      ...practiceNav, ...(trainingOn ? [{ href: "/training", label: "Training", icon: Dumbbell }] : []), ...(diceOn ? [{ href: "/dice-darts", label: "Dice Darts", icon: Dices }] : []), ...master501Nav, ...dynamicBotNav, ...dynamicBossBattleNav, ...dynamicBoardCurseNav,
    ] },
    // Career (A6) is listed only when the tour_career_2 flag makes it available to this account.
    { key: "tour", label: "Tour", color: "#6366f1", show: true, items: careerAvailable ? tourModeNav : tourModeNav.filter(i => i.href !== "/career") },
    { key: "tkdl", label: "TKDL", color: "#fb923c", show: true, items: [
      ...dynamicTkdlLiveNav, ...(showCommunity ? communityNav : []), ...(wrappedOn ? [{ href: "/wrapped", label: "Wrapped", icon: Gift }] : []),
    ] },
    { key: "records", label: "Records", color: "#ffd24a", show: true, items: [
      ...achievementsNav, ...recordsNav.filter(i => i.href === "/records" || i.href === "/hall-of-fame" || i.href === "/hall-of-shame"),
      ...(clipsOn ? [{ href: "/clips", label: "Clips", icon: Clapperboard }] : []),
    ] },
    { key: "admin", label: "Admin", color: "#8a8a94", show: isAdmin, items: [
      ...configNav, ...(autoscoreOn ? [{ href: "/autoscore-lab", label: "Autoscore Lab", icon: Camera }] : []), ...leagueNav.filter(i => i.href === "/broadcast"), ...recordsNav.filter(i => i.href === "/posters"), ...dynamicCardClashNav,
    ] },
  ];

  function NavLink({ item, color, sectionIndex, itemIndex }: { item: NavItem; color: string; sectionIndex: number; itemIndex: number }) {
    const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
    const badge: "dot" | number | undefined =
      item.href === "/tkdl-live" ? (hasNewEdition ? "dot" : undefined) :
      item.href === "/community" ? (communityUnread > 0 ? communityUnread : undefined) :
      undefined;
    const delayMs = 150 + sectionIndex * 45 + 20 + itemIndex * 14;

    const showTip = (e: React.FocusEvent | React.MouseEvent) => {
      if (!collapsed) return;
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setTooltip({ label: item.label, x: r.right + 10, y: r.top + r.height / 2 });
    };
    const hideTip = () => setTooltip(null);

    return (
      <Link href={item.href}
        className={`nav-item sidebar-fade-in flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors duration-200 text-sm relative ${
          isActive ? "active text-white" : "text-white/60 hover:text-white"
        } ${collapsed ? "justify-center px-2" : ""}`}
        style={{ "--c": color, animationDelay: `${delayMs}ms` } as React.CSSProperties}
        onMouseEnter={showTip} onMouseLeave={hideTip} onFocus={showTip} onBlur={hideTip}>
        <div className="nav-item-icon shrink-0 relative flex items-center justify-center rounded-lg" style={{ width: "1.65rem", height: "1.65rem" }}>
          <item.icon className="h-4 w-4 relative z-10" style={{ color: isActive ? "#0a0a10" : color, opacity: isActive ? 1 : 0.68 }} />
          {badge === "dot" && <span className="nav-item-badge-dot absolute" style={{ "--c": color, top: -2, right: -2 } as React.CSSProperties} />}
        </div>
        {!collapsed && (
          <span style={{ fontFamily: "Oswald, sans-serif", letterSpacing: isActive ? "0.06em" : "0.03em", fontSize: "0.82rem", fontWeight: isActive ? 700 : 400 }}>
            {item.label}
          </span>
        )}
        {!collapsed && typeof badge === "number" && (
          <span className="ml-auto shrink-0 rounded-full flex items-center justify-center font-black"
            style={{ minWidth: 16, height: 16, padding: "0 4.5px", fontSize: "0.5rem", color: "#0a0a10", background: color, boxShadow: `0 0 7px color-mix(in srgb, ${color} 55%, transparent)` }}>
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </Link>
    );
  }

  // Each section is a premium card. One-page sections go straight to their
  // page; the rest open to show their pages, and the section you're in is
  // open already. The line under each title lists what's inside.
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  function NavSection({ sectionKey, label, items, color, sectionIndex }: { sectionKey: string; label: string; items: NavItem[]; color: string; sectionIndex: number }) {
    const hasActive = items.some(item => location === item.href || (item.href !== "/" && location.startsWith(item.href)));
    const Icon = items[0].icon;
    const list = (
      <div className="navx-items">
        {items.map((item, i) => <NavLink key={item.href} item={item} color={color} sectionIndex={sectionIndex} itemIndex={i} />)}
      </div>
    );
    if (collapsed) return <section className="navx navx-collapsed" style={{ "--c": color } as React.CSSProperties}>{list}</section>;
    const head = (inner: React.ReactNode) => (
      <>
        <span className="navx-ico"><Icon className="w-4 h-4" /></span>
        <span className="navx-titles">
          <span className="navx-title pm-metal">{sectionKey === "tkdl" && items.length === 1 ? items[0].label : label}</span>
          {items.length > 1 && <span className="navx-sub">{items.map(i => i.label).join(" · ")}</span>}
        </span>
        {inner}
      </>
    );
    if (items.length === 1) {
      const it = items[0];
      return (
        <section className={`navx navx-acc ${hasActive ? "has-active" : ""}`} style={{ "--c": color } as React.CSSProperties}>
          <Link href={it.href} className="navx-acc-head">
            {head(<>
              {it.href === "/community" && communityUnread > 0 && <span className="navx-badge">{communityUnread > 9 ? "9+" : communityUnread}</span>}
              <ChevronRight className="navx-chev w-4 h-4" />
            </>)}
          </Link>
        </section>
      );
    }
    const open = openSections[sectionKey] ?? hasActive;
    return (
      <section className={`navx navx-acc ${open ? "open" : ""} ${hasActive ? "has-active" : ""}`} style={{ "--c": color } as React.CSSProperties}>
        <button type="button" className="navx-acc-head" aria-expanded={open}
          onClick={() => setOpenSections(prev => ({ ...prev, [sectionKey]: !open }))}>
          {head(<>
            <span className="navx-count">{items.length}</span>
            <ChevronDown className="navx-chev w-4 h-4" />
          </>)}
        </button>
        {open && list}
      </section>
    );
  }

  const visibleNavSections = NAV_SECTIONS.filter(s => s.show && s.items.length > 0);

  const SidebarInner = () => (
    <>
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div style={{ position: "absolute", top: -80, left: -80, width: 300, height: 300, background: "radial-gradient(circle, rgba(255,0,92,0.22) 0%, transparent 60%)" }} />
        <div style={{ position: "absolute", bottom: 60, right: -60, width: 200, height: 200, background: "radial-gradient(circle, rgba(0,102,255,0.07) 0%, transparent 60%)" }} />
      </div>

      {/* Logo */}
      <div className={`relative sidebar-fade-in ${collapsed ? "flex flex-col items-center px-2 pt-6 pb-4" : "px-5 pt-6 pb-4"}`}
        style={{ borderBottom: "1px solid rgba(255,0,92,0.2)" }}>
        <div className="absolute top-0 left-0 right-0 h-0.5"
          style={{ background: "linear-gradient(90deg, #ff005c 0%, rgba(255,0,92,0.5) 55%, transparent 100%)" }} />
        <div className={`flex items-center gap-3 ${collapsed ? "mb-2" : "mb-1.5"}`}>
          <div className="relative shrink-0 cursor-default">
            <div className="absolute" style={{ inset: -4, background: "rgba(255,0,92,0.3)", filter: "blur(12px)", borderRadius: "0.7rem" }} />
            <img src="/icon-192.png" alt="TKDL" className="relative z-10" style={{ width: "3.2rem", height: "3.2rem", borderRadius: "0.6rem", objectFit: "cover" }} />
          </div>
          {!collapsed && (
            <p style={{ fontFamily: "'Montserrat', sans-serif", textTransform: "uppercase", lineHeight: 1.2, marginBottom: 0, letterSpacing: "0.04em" }}>
              <span style={{ display: "block", fontSize: "1rem", fontWeight: 900, color: "#00539F", fontFamily: "'Nunito', sans-serif", letterSpacing: "-0.01em" }}>Tesco</span>
              <span style={{ display: "block", fontSize: "0.85rem", fontWeight: 900, color: "#EE1C25" }}>Kilbirnie</span>
              <span style={{ display: "block", fontSize: "0.7rem", fontWeight: 800, color: "rgba(255,255,255,0.9)", letterSpacing: "0.1em" }}>Darts League</span>
            </p>
          )}
        </div>
        <div className={`flex items-center gap-2.5 ${collapsed ? "" : "pl-1"}`}>
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full" style={{ background: "rgba(255,0,92,0.12)", border: "1px solid rgba(255,0,92,0.25)" }}>
            <span className="live-dot" style={{ width: 5, height: 5 }} />
            {!collapsed && <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.55rem", color: "#ff005c", fontWeight: 800, letterSpacing: "0.12em" }}>LIVE</span>}
          </div>
          {!collapsed && summary && <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.6rem", color: "rgba(255,255,255,0.3)" }}>{summary.activePlayers ?? summary.totalPlayers} active</span>}
          {!collapsed && eliminated > 0 && <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.6rem", color: "#ff005c", fontWeight: 700 }}>☠ {eliminated}</span>}
        </div>
      </div>

      {/* Season leader mini-card */}
      {leader && (
        <Link href={`/players/${leader.playerId}`}>
          <div className={`sidebar-fade-in mt-3 rounded-xl cursor-pointer transition-opacity hover:opacity-80 ${collapsed ? "mx-2 px-2 py-2 flex flex-col items-center" : "mx-3 px-3 py-2.5"}`}
            style={{ animationDelay: "70ms", border: "1px solid transparent", background: "radial-gradient(90% 120% at 100% 0%, rgba(255,210,74,.22), transparent 60%) padding-box, linear-gradient(160deg, rgba(30,24,16,.96), rgba(12,10,18,.98)) padding-box, linear-gradient(160deg, rgba(255,210,74,.75), rgba(255,255,255,.08) 50%, rgba(255,210,74,.3)) border-box", boxShadow: "0 8px 20px rgba(0,0,0,.4), 0 0 18px rgba(255,210,74,.12)" } as React.CSSProperties}>
            {collapsed ? (
              <>
                <div style={{ fontSize: "0.8rem" }}>🏆</div>
                <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.85rem", fontWeight: 900, color: "#ff005c", lineHeight: 1, textShadow: "0 0 12px rgba(255,0,92,0.55)" }}>
                  {leader.points}
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.47rem", letterSpacing: "0.2em", color: "rgba(255,210,74,0.45)", textTransform: "uppercase", marginBottom: "0.3rem" }}>
                    🏆 Season Leader
                  </div>
                  <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.05rem", fontWeight: 700, letterSpacing: "0.04em", lineHeight: 1.1, textTransform: "uppercase" }} className="truncate pm-metal">
                    {leader.playerName}
                  </div>
                  <div style={{ fontSize: "0.55rem", color: "rgba(255,255,255,0.28)", marginTop: 2 }}>
                    {leader.wins}W–{leader.losses}L · ELO {leader.elo}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.7rem", fontWeight: 700, color: "#ffd24a", lineHeight: 1, textShadow: "0 0 16px rgba(255,210,74,0.6)" }}>
                    {leader.points}
                  </div>
                  <div style={{ fontSize: "0.5rem", color: "rgba(255,255,255,0.22)", lineHeight: 1 }}>pts</div>
                </div>
              </div>
            )}
          </div>
        </Link>
      )}

      {/* Navigation — one accent colour per section, see NAV_SECTIONS above */}
      <nav className="nav-edge-fade flex-1 overflow-y-auto py-3 px-2.5 navx-wrap">
        {visibleNavSections.map((section, si) => (
          <NavSection key={section.key} sectionKey={section.key} label={section.label} items={section.items} color={section.color} sectionIndex={si} />
        ))}
      </nav>

      {/* Account widget */}
      <AccountWidget unreadCount={unreadCount} collapsed={collapsed} />

      {/* Lite mode: one tap for older devices (the shared tablet may have no one logged in to reach Settings). */}
      <button type="button" onClick={toggleLite} role="switch" aria-checked={liteOn}
        className={`flex items-center gap-2 mx-2 my-1.5 px-3 py-2 rounded-xl transition-colors hover:bg-white/5 ${collapsed ? "justify-center px-2" : ""}`}
        style={{ border: `1px solid ${liteOn ? "rgba(56,189,248,0.45)" : "rgba(255,255,255,0.08)"}`, background: liteOn ? "rgba(56,189,248,0.1)" : "rgba(255,255,255,0.02)", color: liteOn ? "#7dd3fc" : "rgba(255,255,255,0.55)" }}
        title={liteOn ? "Lite mode on: moving effects off for speed" : "Lite mode: turn off moving effects for older devices"} aria-label="Lite mode">
        <Gauge className="w-3.5 h-3.5 shrink-0" />
        {!collapsed && <>
          <span className="flex-1 text-left" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.68rem", letterSpacing: "0.08em", fontWeight: 700 }}>LITE MODE</span>
          <span className="relative shrink-0" style={{ width: 30, height: 17, borderRadius: 9, background: liteOn ? "#38bdf8" : "rgba(255,255,255,0.18)" }}>
            <span className="absolute" style={{ top: 2, left: liteOn ? 15 : 2, width: 13, height: 13, borderRadius: "50%", background: "#fff" }} />
          </span>
        </>}
      </button>

      <button type="button" onClick={() => setWinScenes(!scenes)} role="switch" aria-checked={scenes}
        className={`flex items-center gap-2 mx-2 my-1.5 px-3 py-2 rounded-xl transition-colors hover:bg-white/5 ${collapsed ? "justify-center px-2" : ""}`}
        style={{ border: `1px solid ${scenes ? "rgba(255,210,74,0.4)" : "rgba(255,255,255,0.08)"}`, background: scenes ? "rgba(255,210,74,0.08)" : "rgba(255,255,255,0.02)", color: scenes ? "#ffe28a" : "rgba(255,255,255,0.55)" }}
        title={scenes ? "Win scenes on: leg, set and match wins play full screen" : "Win scenes: play leg, set and match wins full screen"} aria-label="Win scenes">
        <Trophy className="w-3.5 h-3.5 shrink-0" />
        {!collapsed && <>
          <span className="flex-1 text-left" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.68rem", letterSpacing: "0.08em", fontWeight: 700 }}>WIN SCENES</span>
          <span className="relative shrink-0" style={{ width: 30, height: 17, borderRadius: 9, background: scenes ? "#ffc62e" : "rgba(255,255,255,0.18)" }}>
            <span className="absolute" style={{ top: 2, left: scenes ? 15 : 2, width: 13, height: 13, borderRadius: "50%", background: "#fff" }} />
          </span>
        </>}
      </button>

      {callerAvailable && (
        <button type="button" onClick={toggleCaller} role="switch" aria-checked={callerOn}
          className={`flex items-center gap-2 mx-2 my-1.5 px-3 py-2 rounded-xl transition-colors hover:bg-white/5 ${collapsed ? "justify-center px-2" : ""}`}
          style={{ border: `1px solid ${callerOn ? "rgba(0,229,160,0.45)" : "rgba(255,255,255,0.08)"}`, background: callerOn ? "rgba(0,229,160,0.1)" : "rgba(255,255,255,0.02)", color: callerOn ? "#6ff5c8" : "rgba(255,255,255,0.55)" }}
          title={callerOn ? "Caller on: scores are called out in the X01 scorer" : "Caller: have scores called out in the X01 scorer"} aria-label="Caller">
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && <>
            <span className="flex-1 text-left" style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.68rem", letterSpacing: "0.08em", fontWeight: 700 }}>CALLER</span>
            <span className="relative shrink-0" style={{ width: 30, height: 17, borderRadius: 9, background: callerOn ? "#00e5a0" : "rgba(255,255,255,0.18)" }}>
              <span className="absolute" style={{ top: 2, left: callerOn ? 15 : 2, width: 13, height: 13, borderRadius: "50%", background: "#fff" }} />
            </span>
          </>}
        </button>
      )}

      {canOfferInstall && (
        <button onClick={() => void offerInstall()}
          className={`flex items-center gap-2 mx-2 my-1.5 px-3 py-2 rounded-xl transition-colors hover:bg-white/5 ${collapsed ? "justify-center px-2" : ""}`}
          style={{ border: "1px solid rgba(0,229,160,0.18)", background: "rgba(0,229,160,0.045)", color: "#00e5a0" }}
          title="Install TKDL" aria-label="Install TKDL">
          <Download className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.68rem", letterSpacing: "0.08em", fontWeight: 700 }}>INSTALL TKDL</span>}
        </button>
      )}

      {/* Footer — season countdown. Skipped entirely when collapsed: nothing
          here is essential to icon-only navigation, and there isn't room to
          show it meaningfully at 66px. */}
      {!collapsed && (
        <div className="relative px-4 py-3" style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
          <div className="flex items-center justify-between mb-1.5">
            <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.6rem", color: "rgba(255,0,92,0.65)", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              {summary?.currentSeasonName ?? "Season"}
            </div>
            <div style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.58rem", color: "rgba(255,255,255,0.28)" }}>{daysLeft}d left</div>
          </div>
          <div style={{ height: 3, background: "rgba(255,255,255,0.06)", borderRadius: 2, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${monthPct}%`, background: "linear-gradient(90deg, #ff005c, rgba(255,0,92,0.45))", borderRadius: 2 }} />
          </div>
          <div style={{ color: "rgba(255,255,255,0.1)", fontSize: "0.47rem", marginTop: "0.3rem", fontFamily: "Oswald, sans-serif", letterSpacing: "0.12em" }}>
            PDC-STYLE WAGER LEAGUE
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="tkdl-app-shell flex text-foreground overflow-hidden" style={{ position: "relative" }}>
      <div className="ambient-blob-red" />
      <div className="ambient-blob-blue" />

      {/* Overlay — tablet/mobile drawer backdrop */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setDrawerOpen(false)}
          style={{ background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)" }} />
      )}

      {/* Sidebar — hidden off-screen on tablet/mobile, permanent on desktop (≥1024px) */}
      <aside className={`
        tkdl-drawer sidebar-rail ${collapsed ? "collapsed" : ""}
        fixed lg:relative inset-y-0 left-0 z-50
        w-64 lg:w-56 flex flex-col shrink-0
        transition-transform duration-300 ease-in-out
        ${drawerOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
      `}
        id="tkdl-navigation-drawer"
        style={{ background: "rgba(3,3,8,0.99)", borderRight: "1px solid rgba(255,255,255,0.07)", backdropFilter: "blur(24px)" }}>
        <button className="absolute top-4 right-4 lg:hidden z-10 p-1 rounded-lg"
          aria-label="Close navigation"
          style={{ color: "rgba(255,255,255,0.5)", background: "rgba(255,255,255,0.05)" }}
          onClick={() => setDrawerOpen(false)}>
          <X className="w-4 h-4" />
        </button>
        {/* Collapse toggle — desktop only; the mobile drawer is a full-width
            overlay where an icon-only mode doesn't make sense. */}
        <button className="sidebar-collapse-btn hidden lg:flex"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={toggleCollapsed}>
          <ChevronLeft className="w-3 h-3" />
        </button>
        <SidebarInner />
      </aside>

      {/* Shared tooltip for collapsed-mode nav items (see NavLink's showTip) */}
      {tooltip && (
        <div className="sidebar-tooltip show" style={{ left: tooltip.x, top: tooltip.y }}>
          {tooltip.label}
        </div>
      )}

      <div className="tkdl-app-column flex flex-col flex-1 overflow-hidden min-w-0">
        {/* Top bar — visible on tablet/mobile (<1024px) */}
        <header className="tkdl-mobile-header lg:hidden grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 px-3 shrink-0"
          style={{ height: "3.25rem", background: "rgba(4,4,10,0.95)", borderBottom: "1px solid rgba(255,255,255,0.07)", zIndex: 20 }}>
          <button onClick={() => setDrawerOpen(true)} className="tkdl-mobile-header-action grid h-11 w-11 place-items-center rounded-xl transition-colors"
            aria-label="Open navigation menu" aria-expanded={drawerOpen} aria-controls="tkdl-navigation-drawer" data-testid="button-open-navigation"
            style={{ color: "rgba(255,255,255,0.6)", background: "rgba(255,255,255,0.04)" }}>
            <Menu className="w-5 h-5" />
          </button>
          <div className="tkdl-mobile-brand flex items-center justify-center gap-2" aria-label="TKDL Tour">
            <img src="/icon-192.png" alt="TKDL" style={{ width: "2rem", height: "2rem", borderRadius: "0.4rem", objectFit: "cover" }} />
            <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.3rem", fontWeight: 800, letterSpacing: "0.2em", color: "#fff", textShadow: "0 0 20px rgba(255,0,60,0.5)" }}>
              TKDL
            </span>
          </div>
          {canOfferInstall ? (
            <button onClick={() => void offerInstall()} className="tkdl-mobile-header-action grid h-11 w-11 place-items-center rounded-xl" title="Install TKDL" aria-label="Install TKDL"
              style={{ color: "#00e5a0", background: "rgba(0,229,160,0.07)", border: "1px solid rgba(0,229,160,0.16)" }}>
              <Download className="w-4 h-4" />
            </button>
          ) : <div aria-hidden className="h-11 w-11" />}
        </header>
        <SeasonalTheme />

        <main className="tkdl-main flex-1 overflow-y-auto" style={{ position: "relative", zIndex: 1 }}>
          <div className="tkdl-content-frame max-w-5xl mx-auto p-4 md:p-6 lg:p-8">
            <ResumeNudge />
            {children}
          </div>
        </main>
      </div>

      {!inCareerSave && <LiveTicker />}

      <NotificationOptInPrompt />
      <WelcomeTour />

      {updateReady && !matchInProgressRoute && (
        <div className="fixed z-40 left-1/2 -translate-x-1/2 bottom-20 lg:bottom-10 flex items-center gap-3 rounded-xl px-4 py-3 shadow-2xl"
          style={{ background: "rgba(8,8,15,.98)", border: "1px solid rgba(0,229,160,.3)", color: "#fff", maxWidth: "calc(100vw - 2rem)" }}>
          <RefreshCw className="w-4 h-4 shrink-0" style={{ color: "#00e5a0" }} />
          <div className="min-w-0"><strong className="block text-sm" style={{ fontFamily: "Oswald, sans-serif" }}>TKDL update ready</strong><span className="block text-xs text-white/45">Reload when convenient to use the latest version.</span></div>
          <button onClick={() => window.location.reload()} className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold"
            style={{ background: "#00e5a0", color: "#04100c", fontFamily: "Oswald, sans-serif" }}>RELOAD</button>
          <button onClick={() => setUpdateReady(false)} aria-label="Dismiss update" className="shrink-0 text-white/35 hover:text-white"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* The shared bottom nav also stays visible on Career subpages: Career's own
          destinations now sit in the page instead of occupying the bottom edge. */}
      {!inCareerSave && <nav aria-label="Primary navigation" className="tkdl-app-nav lg:hidden fixed bottom-0 left-0 right-0 z-30 flex"
        style={{ background: "rgba(4,4,10,0.97)", borderTop: "1px solid rgba(255,255,255,0.08)", backdropFilter: "blur(20px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
        {mobileNavItems.map(item => {
          const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
          const col = item.color;
          return (
            <Link key={item.href} href={item.href}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 transition-colors duration-150 relative"
              aria-current={isActive ? "page" : undefined}
              data-testid={`link-mobile-nav-${item.href === "/" ? "hub" : item.href.slice(1).replace(/\//g, "-")}`}
              style={{ WebkitTapHighlightColor: "transparent", outline: "none" }}>
              {isActive && (
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full" style={{ background: col, boxShadow: `0 0 8px ${col}` }} />
              )}
              <item.icon className="w-5 h-5" aria-hidden style={{ color: isActive ? col : "rgba(255,255,255,0.5)", filter: isActive ? `drop-shadow(0 0 6px ${col})` : "none", transition: "color 0.15s, filter 0.15s" }} />
              <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.58rem", letterSpacing: "0.08em", fontWeight: isActive ? 700 : 400, color: isActive ? col : "rgba(255,255,255,0.5)", transition: "color 0.15s" }}>
                {item.label}
              </span>
            </Link>
          );
        })}
        <button
          className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 transition-colors duration-150 relative"
          type="button" aria-label="Open more navigation" aria-expanded={drawerOpen} aria-controls="tkdl-navigation-drawer"
          data-testid="button-mobile-nav-more"
          style={{ WebkitTapHighlightColor: "transparent", outline: "none", background: "none", border: "none" }}
          onClick={() => setDrawerOpen(true)}>
          {drawerOpen && (
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full" style={{ background: "#ffffff", boxShadow: "0 0 8px rgba(255,255,255,0.6)" }} />
          )}
          <Menu className="w-5 h-5" aria-hidden style={{ color: drawerOpen ? "#ffffff" : "rgba(255,255,255,0.5)", filter: drawerOpen ? "drop-shadow(0 0 6px rgba(255,255,255,0.7))" : "none", transition: "color 0.15s" }} />
          <span style={{ fontFamily: "Oswald, sans-serif", fontSize: "0.58rem", letterSpacing: "0.08em", fontWeight: drawerOpen ? 700 : 400, color: drawerOpen ? "#ffffff" : "rgba(255,255,255,0.5)", transition: "color 0.15s" }}>
            More
          </span>
        </button>
      </nav>}
    </div>
  );
}
