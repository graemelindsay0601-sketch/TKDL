import { WinSceneHost } from "@/components/win-scene/WinSceneHost";
import { CARD_CLASH_BENCHED } from "@/lib/card-clash-bench";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/context/auth";
import { useAchievementsV2Access } from "@/components/achievements-v2/api";
import { UnlockCelebration } from "@/components/achievements-v2/UnlockCelebration";
import { Layout } from "@/components/layout";
import { ErrorBoundary } from "@/components/error-boundary";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import { TkdlLoader } from "@/components/TkdlLoader";
import { ClipToastHost } from "@/features/clips/ClipCam";
import { startSaveOutbox } from "@/lib/save-outbox";
import { useToast } from "@/hooks/use-toast";

const Dashboard = lazyWithRetry(() => import("@/pages/dashboard"), "dashboard");
const Leaderboard = lazyWithRetry(() => import("@/pages/leaderboard"), "leaderboard");
const SubmitMatch = lazyWithRetry(() => import("@/pages/submit-match"), "submit-match");
const Players = lazyWithRetry(() => import("@/pages/players"), "players");
const PlayerDetail = lazyWithRetry(() => import("@/pages/player-detail"), "player-detail");
const ComparePage = lazyWithRetry(() => import("@/pages/compare"), "compare");
const ScoutingPage = lazyWithRetry(() => import("@/pages/scouting"), "scouting");
const RivalriesPage = lazyWithRetry(() => import("@/pages/rivalries"), "rivalries");
const Clubhouse = lazyWithRetry(() => import("@/pages/clubhouse"), "clubhouse");
const Seasons = lazyWithRetry(() => import("@/pages/seasons"), "seasons");
const SeasonDetail = lazyWithRetry(() => import("@/pages/season-detail"), "season-detail");
const Achievements = lazyWithRetry(() => import("@/pages/achievements"), "achievements");
const AchievementsV2 = lazyWithRetry(() => import("@/pages/achievements-v2"), "achievements-v2");
const AchievementDetail = lazyWithRetry(() => import("@/pages/achievement-detail"), "achievement-detail");
const Admin = lazyWithRetry(() => import("@/pages/admin"), "admin");
const Rules = lazyWithRetry(() => import("@/pages/rules"), "rules");
const Play = lazyWithRetry(() => import("@/pages/play"), "play");
const CardClash = lazyWithRetry(() => import("@/pages/card-clash"), "card-clash");
const BossBattle = lazyWithRetry(() => import("@/pages/boss-battle"), "boss-battle");
const BossBestiary = lazyWithRetry(() => import("@/pages/boss-bestiary"), "boss-bestiary");
const BoardCurse = lazyWithRetry(() => import("@/pages/board-curse"), "board-curse");
const Practice = lazyWithRetry(() => import("@/pages/practice"), "practice");
const Online = lazyWithRetry(() => import("@/pages/online"), "online");
const Showdown = lazyWithRetry(() => import("@/pages/showdown"), "showdown");
const ShadowBot = lazyWithRetry(() => import("@/pages/shadow-bot"), "shadow-bot");
const ShadowBotDetail = lazyWithRetry(() => import("@/pages/shadow-bot-detail"), "shadow-bot-detail");
const ShadowLeague = lazyWithRetry(() => import("@/pages/shadow-league"), "shadow-league");
const Tour = lazyWithRetry(() => import("@/pages/tour"), "tour");
const TourRun = lazyWithRetry(() => import("@/pages/tour-run"), "tour-run");
const CareerApp = lazyWithRetry(() => import("@/features/career"), "career");
const Master501 = lazyWithRetry(() => import("@/pages/master501"), "master501");
const HallOfFame = lazyWithRetry(() => import("@/pages/hall-of-fame"), "hall-of-fame");
const HallOfShame = lazyWithRetry(() => import("@/pages/hall-of-shame"), "hall-of-shame");
const LeagueRecords = lazyWithRetry(() => import("@/pages/league-records"), "league-records");
const Tournaments = lazyWithRetry(() => import("@/pages/tournaments"), "tournaments");
const CreateTournament = lazyWithRetry(() => import("@/pages/tournaments/create"), "tournament-create");
const TournamentPage = lazyWithRetry(() => import("@/pages/tournaments/detail"), "tournament-detail");
const TournamentMatch = lazyWithRetry(() => import("@/pages/tournaments/play"), "tournament-match");
const Broadcast = lazyWithRetry(() => import("@/pages/broadcast"), "broadcast");
const TkdlLive = lazyWithRetry(() => import("@/pages/tkdl-live"), "tkdl-live");
const Wrapped = lazyWithRetry(() => import("@/pages/wrapped"), "wrapped");
const Clips = lazyWithRetry(() => import("@/pages/clips"), "clips");
const DiceDarts = lazyWithRetry(() => import("@/pages/dice-darts"), "dice-darts");
const Training = lazyWithRetry(() => import("@/pages/training"), "training");
const AutoscoreLab = lazyWithRetry(() => import("@/pages/autoscore-lab"), "autoscore-lab");
const AutoscoreCams = lazyWithRetry(() => import("@/pages/autoscore-cams"), "autoscore-cams");
const Kiosk = lazyWithRetry(() => import("@/pages/kiosk"), "kiosk");
const TkdlLivePreview = import.meta.env.DEV ? lazy(() => import("@/pages/tkdl-live-preview")) : null;
const Login = lazyWithRetry(() => import("@/pages/login"), "login");
const Account = lazyWithRetry(() => import("@/pages/account"), "account");
const InterviewDeskPage = lazyWithRetry(() => import("@/pages/interview-desk"), "interview-desk");
const Community = lazyWithRetry(() => import("@/pages/community"), "community");
const HeadToHead = lazyWithRetry(() => import("@/pages/head-to-head"), "head-to-head");
const MatchCentre = lazyWithRetry(() => import("@/pages/match-centre"), "match-centre");
const MatchDetail = lazyWithRetry(() => import("@/pages/match-detail"), "match-detail");
const Matchday = lazyWithRetry(() => import("@/pages/matchday"), "matchday");
const PosterLibrary = lazyWithRetry(() => import("@/pages/poster-library"), "poster-library");
const NotFound = lazyWithRetry(() => import("@/pages/not-found"), "not-found");

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 60_000,
      retry: 1,
    },
  },
});

function PageLoader() {
  return (
    <div className="flex justify-center items-center" style={{ minHeight: "50vh" }}>
      <TkdlLoader />
    </div>
  );
}

/** The new achievements once they're switched on (admins see a preview before); the old page lives on as Classics. */
function AchievementsHome() {
  const { enabled, admin } = useAchievementsV2Access();
  const { user } = useAuth();
  return enabled || admin || user?.isAdmin ? <AchievementsV2 /> : <Achievements />;
}

function RoutePage({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        {/* Each page eases in when opened (pm-route-in, premium.css). */}
        <div className="pm-route-in">{children}</div>
      </Suspense>
    </ErrorBoundary>
  );
}

function AppRoutes() {
  return (
    <Switch>
      {TkdlLivePreview && (
        <Route path="/__tkdl-live-preview">
          <Suspense fallback={null}><TkdlLivePreview /></Suspense>
        </Route>
      )}
      <Route path="/broadcast">
        <Suspense fallback={null}><Broadcast /></Suspense>
      </Route>
      <Route path="/clubhouse/:id">
        <Suspense fallback={null}><Clubhouse /></Suspense>
      </Route>
      <Route path="/wrapped">
        <Suspense fallback={null}><Wrapped /></Suspense>
      </Route>
      <Route path="/tkdl-live">
        <Suspense fallback={null}><TkdlLive /></Suspense>
      </Route>
      <Route path="/tournaments/:id/play/:fixtureId">
        <Suspense fallback={null}><TournamentMatch /></Suspense>
      </Route>
      <Route path="/online/cam/:key">
        <Suspense fallback={null}><Online /></Suspense>
      </Route>
      <Route path="/online/cam">
        <Suspense fallback={null}><Online /></Suspense>
      </Route>
      <Route path="/kiosk">
        <Suspense fallback={null}><Kiosk /></Suspense>
      </Route>
      <Route path="/login">
        <RoutePage><Login /></RoutePage>
      </Route>
      <Route>
        <Layout>
          <UnlockCelebration />
          <Switch>
            <Route path="/">
              <RoutePage><Dashboard /></RoutePage>
            </Route>
            <Route path="/leaderboard">
              <RoutePage><Leaderboard /></RoutePage>
            </Route>
            <Route path="/submit">
              <RoutePage><SubmitMatch /></RoutePage>
            </Route>
            <Route path="/players">
              <RoutePage><Players /></RoutePage>
            </Route>
            <Route path="/players/:id/scouting">
              <RoutePage><ScoutingPage /></RoutePage>
            </Route>
            <Route path="/compare/:a/:b?">
              <RoutePage><ComparePage /></RoutePage>
            </Route>
            <Route path="/players/:id">
              <RoutePage><PlayerDetail /></RoutePage>
            </Route>
            <Route path="/seasons">
              <RoutePage><Seasons /></RoutePage>
            </Route>
            <Route path="/seasons/:id">
              <RoutePage><SeasonDetail /></RoutePage>
            </Route>
            <Route path="/achievements/:system/:key">
              <RoutePage><AchievementDetail /></RoutePage>
            </Route>
            <Route path="/achievements/classics">
              <RoutePage><Achievements /></RoutePage>
            </Route>
            <Route path="/achievements">
              <RoutePage><AchievementsHome /></RoutePage>
            </Route>
            <Route path="/rules">
              <RoutePage><Rules /></RoutePage>
            </Route>
            <Route path="/admin">
              <RoutePage><Admin /></RoutePage>
            </Route>
            <Route path="/play">
              <RoutePage><Play /></RoutePage>
            </Route>
            <Route path="/matchday">
              <RoutePage><Matchday /></RoutePage>
            </Route>
            <Route path="/posters">
              <RoutePage><PosterLibrary /></RoutePage>
            </Route>
            <Route path="/card-clash">
              {/* Benched (lib/card-clash-bench.ts): the Card Clash page and its art are never loaded. */}
              <RoutePage>{CARD_CLASH_BENCHED ? <CardClashBenched /> : <CardClash />}</RoutePage>
            </Route>
            <Route path="/boss-battle/bestiary">
              <RoutePage><BossBestiary /></RoutePage>
            </Route>
            <Route path="/boss-battle">
              <RoutePage><BossBattle /></RoutePage>
            </Route>
            <Route path="/board-curse">
              <RoutePage><BoardCurse /></RoutePage>
            </Route>
            <Route path="/dice-darts">
              <RoutePage><DiceDarts /></RoutePage>
            </Route>
            <Route path="/practice">
              <RoutePage><Practice /></RoutePage>
            </Route>
            <Route path="/showdown">
              <RoutePage><Showdown /></RoutePage>
            </Route>
            <Route path="/online/:id">
              <RoutePage><Online /></RoutePage>
            </Route>
            <Route path="/online">
              <RoutePage><Online /></RoutePage>
            </Route>
            <Route path="/shadow-bot/:playerId">
              <RoutePage><ShadowBotDetail /></RoutePage>
            </Route>
            <Route path="/shadow-bot">
              <RoutePage><ShadowBot /></RoutePage>
            </Route>
            <Route path="/career/*?">
              <RoutePage><CareerApp /></RoutePage>
            </Route>
            <Route path="/tour/:runId">
              <RoutePage><TourRun /></RoutePage>
            </Route>
            <Route path="/tour">
              <RoutePage><Tour /></RoutePage>
            </Route>
            <Route path="/master501">
              <RoutePage><Master501 /></RoutePage>
            </Route>
            <Route path="/hall-of-fame">
              <RoutePage><HallOfFame /></RoutePage>
            </Route>
            <Route path="/hall-of-shame">
              <RoutePage><HallOfShame /></RoutePage>
            </Route>
            <Route path="/autoscore-cams">
              <RoutePage><AutoscoreCams /></RoutePage>
            </Route>
            <Route path="/autoscore-lab">
              <RoutePage><AutoscoreLab /></RoutePage>
            </Route>
            <Route path="/training">
              <RoutePage><Training /></RoutePage>
            </Route>
            <Route path="/clips">
              <RoutePage><Clips /></RoutePage>
            </Route>
            <Route path="/records">
              <RoutePage><LeagueRecords /></RoutePage>
            </Route>
            <Route path="/tournaments/new">
              <RoutePage><CreateTournament /></RoutePage>
            </Route>
            <Route path="/tournaments/:id">
              <RoutePage><TournamentPage /></RoutePage>
            </Route>
            <Route path="/tournaments">
              <RoutePage><Tournaments /></RoutePage>
            </Route>
            <Route path="/community">
              <RoutePage><Community /></RoutePage>
            </Route>
            <Route path="/account">
              <RoutePage><Account /></RoutePage>
            </Route>
            <Route path="/interview-desk/:id">
              <RoutePage><InterviewDeskPage /></RoutePage>
            </Route>
            <Route path="/rivalries">
              <RoutePage><RivalriesPage /></RoutePage>
            </Route>
            <Route path="/h2h">
              <RoutePage><HeadToHead /></RoutePage>
            </Route>
            <Route path="/match-centre/:key">
              <RoutePage><MatchDetail /></RoutePage>
            </Route>
            <Route path="/match-centre">
              <RoutePage><MatchCentre /></RoutePage>
            </Route>
            <Route path="/shadow-league">
              <RoutePage><ShadowLeague /></RoutePage>
            </Route>
            <Route>
              <RoutePage><NotFound /></RoutePage>
            </Route>
          </Switch>
        </Layout>
      </Route>
    </Switch>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <ErrorBoundary>
              <AppRoutes />
            </ErrorBoundary>
          </WouterRouter>
          <Toaster />
          <ClipToastHost />
          <LateSavesHost />
          <WinSceneHost />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

/** Games kept on this phone while there was no signal: sends them, and says so when they get through. */
function LateSavesHost() {
  const { toast } = useToast();
  useEffect(() => startSaveOutbox(items => {
    const games = items.filter(i => i.url.endsWith("/practice/sessions"));
    if (games.length) toast({ title: games.length === 1 ? "Your game has been saved" : `${games.length} games have been saved`, description: `${[...new Set(games.map(g => g.label))].join(", ")}, played while there was no signal.` });
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function CardClashBenched() {
  return (
    <div style={{ maxWidth: 520, margin: "64px auto", padding: "0 20px", textAlign: "center", color: "rgba(255,255,255,0.75)" }}>
      <h1 style={{ fontFamily: "Oswald, sans-serif", fontSize: "1.6rem", color: "#fff", marginBottom: 8 }}>Card Clash is resting</h1>
      <p>Card Clash is switched off for now. Your cards and coins are safe and will be here when it comes back.</p>
      <a href="/" style={{ display: "inline-block", marginTop: 18, color: "#00d9ff" }}>Back to TKDL</a>
    </div>
  );
}
