import type { CareerFacts } from "../../../../api-server/src/career/facts/types";
import type { LegacyView, SeasonReview, EventHistory, NpcHistory } from "../../../../api-server/src/career/legacy/types";
import type { CareerRelationships } from "../../../../api-server/src/career/relationships/types";
import type { RecognitionView } from "../../../../api-server/src/career/recognition/types";
import type { Focus, GoalDefinition, GoalsView } from "../../../../api-server/src/career/goals/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetchJson, ApiRequestError } from "@/lib/api-fetch";
import { publicText } from "./model";
import type {
  AdvanceResult, CalendarResponse, CareerSave, CareerSaveList, EventDetail, EventFinancePreview, FinanceSummary, HistoryRow, LedgerEntry, Milestone, QSchoolView,
  QualificationResponse, CareerProfile, LiveSession, LiveDart, RankingExplain, RankingHistory, RankingListMeta, RankingTable, SponsorsResponse, SportingSummary, TourCardView,
  SponsorNegotiationChange, SponsorNegotiationInput, SponsorNegotiationResult, SponsorSigningReveal, GuideView,
} from "./types";

/**
 * Thin client over the real A1–A5 Career API (mounted at /api/career). Every
 * Career response is Cache-Control: no-store server-side; React Query only
 * de-duplicates concurrent reads and caches ordinary reads for 30 seconds in
 * this browser. Live match/tournament queries keep their shorter freshness.
 * Mutations invalidate the whole save so every screen re-reads authoritative state.
 */
import { unpackRows, type PackedRows } from "@/lib/darts-rules";
/** Long event lists come packed (repeated venue/content blocks sent once); rebuild the same rows. */
function unpacked<T extends { packed?: PackedRows }>(r: T): Omit<T, "packed"> {
  if (!r?.packed) return r;
  const { packed, ...rest } = r;
  return { ...rest, events: unpackRows(packed) } as unknown as Omit<T, "packed">;
}
const BASE = "/api/career";
const get = <T,>(path: string) => apiFetchJson<T>(`${BASE}${path}`, { credentials: "same-origin", cache: "no-cache" }); // re-checked each time; unchanged = 304
const send = <T,>(method: "POST" | "DELETE" | "PUT", path: string, body?: unknown) => apiFetchJson<T>(`${BASE}${path}`, {
  method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
});
const qs = (params: Record<string, string | number | undefined | null>) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "") as [string, string | number][];
  return entries.length ? `?${entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&")}` : "";
};
const STALE = 30_000;
export const careerKey = (saveId: string, ...rest: unknown[]) => ["career", saveId, ...rest] as const;
export type TournamentView = import("../../../../api-server/src/career/tournament/service").TournamentView;
export const useTournament = (saveId:string,eventId:string) => useQuery({queryKey:careerKey(saveId,"tournament",eventId),queryFn:()=>get<TournamentView>(`/saves/${saveId}/tournaments/${eventId}`),staleTime:0});
export const useActiveTournament = (saveId:string,enabled=true) => useQuery({queryKey:careerKey(saveId,"tournaments"),queryFn:()=>get<{tournaments:{eventId:string;name:string;level:number;terminal:boolean}[]}>(`/saves/${saveId}/tournaments`),enabled,staleTime:5_000});
export const useTournamentAction = (saveId:string,eventId:string) => useSaveMutation(saveId,(input:{action:"group-bull"|"concede"|"withdraw"|"dismiss";body?:unknown})=>send("POST",`/saves/${saveId}/tournaments/${eventId}/${input.action}`,input.body));
export type HumanForm = import("../../../../api-server/src/career/form/human").HumanForm;
/** Your form and confidence (live darts, recent results, the week's practice). */
export const useHumanForm = (saveId: string, enabled = true) => useQuery({ queryKey: careerKey(saveId, "form"), queryFn: () => get<HumanForm>(`/saves/${saveId}/form`), enabled, staleTime: STALE });
export const useUpdateCareerDifficulty = (saveId: string) => useSaveMutation(saveId, (difficulty: "ACCESSIBLE" | "STANDARD" | "CHALLENGING") =>
  send<CareerSave>("PUT", `/saves/${saveId}/difficulty`, { difficulty }));
export const useTournamentPresentation = (saveId:string) => useSaveMutation(saveId,(body:{mode:"FULL"|"BALANCED"|"QUICK";reducedMotion:boolean})=>send("POST",`/saves/${saveId}/tournaments/presentation`,body));

export type WorldRecordsView = import("../../../../api-server/src/career/records/service").WorldRecordsView;
/** The darts world's records book (best recorded match statistics and every nine-darter). */
export const useWorldRecords = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "records"), queryFn: () => get<WorldRecordsView>(`/saves/${saveId}/records`), staleTime: STALE });
export type ClubView = import("../../../../api-server/src/career/club/service").ClubView;
export type HostingView = import("../../../../api-server/src/career/hosting/service").HostingView;
export type HostingPreview = ReturnType<typeof import("../../../../api-server/src/career/hosting/service").hostingPreview>;
/** Your own tournaments: what you've run and the booking rules. */
export const useHosting = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "hosting"), queryFn: () => get<HostingView>(`/saves/${saveId}/hosting`), staleTime: STALE });
export const useHostingPreview = (saveId: string, q: { feePence: number; topUpPence: number; fieldSize: number; fans: number }, enabled: boolean) =>
  useQuery({ queryKey: careerKey(saveId, "hosting", "preview", q), enabled, staleTime: STALE,
    queryFn: () => get<HostingPreview>(`/saves/${saveId}/hosting/preview${qs(q)}`) });
export const useBookHosting = (saveId: string) => useSaveMutation(saveId, (input: { name?: string; week: number; dayOfWeek: number; fieldSize: number; feePence: number; topUpPence: number }) =>
  send<{ eventId: string; turnout: number; view: HostingView }>("POST", `/saves/${saveId}/hosting`, input));
export type InboxView = import("../../../../api-server/src/career/inbox/service").InboxView;
/** The Career Guide: today, your path, next steps and what you're missing. */
export const useGuide = (saveId: string, enabled = true) => useQuery({ queryKey: careerKey(saveId, "guide"), queryFn: () => get<GuideView>(`/saves/${saveId}/guide`), staleTime: 15_000, enabled: enabled && !!saveId });
export const useInbox = (saveId: string, enabled = true) => useQuery({ queryKey: careerKey(saveId, "inbox"), queryFn: () => get<InboxView>(`/saves/${saveId}/inbox`), staleTime: 30_000, enabled: enabled && !!saveId });
/** Read state only: updates the inbox in place without refetching the rest of the Career. */
export const useUpdateInbox = (saveId: string) => { const client = useQueryClient(); return useMutation({
  mutationFn: (body: { seen?: string[]; dismiss?: string[]; mute?: string; unmute?: string }) => send<InboxView>("POST", `/saves/${saveId}/inbox`, body),
  onSuccess: data => client.setQueryData(careerKey(saveId, "inbox"), data) }); };
export type LocalNightsView = Awaited<ReturnType<ReturnType<typeof import("../../../../api-server/src/career/local/service").createCareerLocalNightsService>["read"]>>;
export type LocalSession = import("../../../../api-server/src/career/local/service").LocalSession;
export const useLocalNights = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "local"), queryFn: () => get<LocalNightsView>(`/saves/${saveId}/local`), staleTime: STALE });
export const useBookLocalNight = (saveId: string) => useSaveMutation(saveId, (body: { kind: string; dayOfWeek: number; routine?: string }) =>
  send<{ view: LocalNightsView; nightId: string }>("POST", `/saves/${saveId}/local/book`, body));
export const useJoinPubLeague = (saveId: string) => useSaveMutation(saveId, () => send<LocalNightsView>("POST", `/saves/${saveId}/local/pub-league`, {}));
export const useLocalSession = (saveId: string, nightId: string) => useQuery({ queryKey: careerKey(saveId, "local-night", nightId),
  queryFn: () => get<LocalSession>(`/saves/${saveId}/local/nights/${nightId}`), enabled: !!nightId, staleTime: Infinity });
export const localNightApi = { darts: (saveId: string, nightId: string, darts: unknown[]) => send<LocalSession>("POST", `/saves/${saveId}/local/nights/${nightId}/darts`, { darts }) };
export type StreamingView = import("../../../../api-server/src/career/streaming/service").StreamingView;
export type StreamSession = import("../../../../api-server/src/career/streaming/service").StreamSession;
export type ChatEvent = import("../../../../api-server/src/career/streaming/model").ChatEvent;
/** Your DartCast channel: followers, the streamer route, nights you can go live, past streams. */
export const useStreaming = (saveId: string, week?: number, enabled = true) => useQuery({ queryKey: careerKey(saveId, "streaming", ...(week === undefined ? [] : [week])),
  queryFn: () => get<StreamingView>(`/saves/${saveId}/streaming${qs({ week })}`), enabled, staleTime: STALE });
export const useBuyStudioUpgrade = (saveId: string) => useSaveMutation(saveId, () =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/studio-upgrade`, {}));
export const useChooseCreatorSeries = (saveId: string) => useSaveMutation(saveId, (seriesKey: "HEADLINER" | "SKILL_LAB" | "CLUBHOUSE") =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/creator-series`, { seriesKey }));
export const useSetStreamingPathway = (saveId: string) => useSaveMutation(saveId, (input: { focus: "OPEN" | "DARTCAST" | "CREATOR"; weeklyFrequency: number }) =>
  send<StreamingView>("PUT", `/saves/${saveId}/streaming/pathway`, input));
export const useScheduleStreamingPathway = (saveId: string) => useSaveMutation(saveId, () =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/schedule`, {}));
export const useStreamSession = (saveId: string, streamId: string) => useQuery({ queryKey: careerKey(saveId, "streaming", "stream", streamId),
  queryFn: () => get<StreamSession>(`/saves/${saveId}/streaming/streams/${streamId}`), staleTime: Infinity });
export type StreamFormat = import("../../../../api-server/src/career/streaming/model").StreamFormat;
export const useGoLive = (saveId: string) => useSaveMutation(saveId, ({ dayOfWeek, format, streamer }: { dayOfWeek: number; format: StreamFormat; streamer?: string }) =>
  send<StreamSession>("POST", `/saves/${saveId}/streaming/live`, { dayOfWeek, format, ...(streamer ? { streamer } : {}) }));
export const useScheduleStreamNight = (saveId: string) => useSaveMutation(saveId, (input: { week: number; dayOfWeek: number }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/schedule-night`, input));
export const useSetSubGoal = (saveId: string) => useSaveMutation(saveId, (goal: { target: number; promise: string }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/sub-goal`, goal));
export const useAnswerBrandDeal = (saveId: string) => useSaveMutation(saveId, ({ dealId, accept }: { dealId: string; accept: boolean }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/deals/${dealId}`, { accept }));
export const useSetRegularRole = (saveId: string) => useSaveMutation(saveId, ({ key, role }: { key: string; role: "NONE" | "MOD" | "VIP" }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/regulars/${encodeURIComponent(key)}/role`, { role }));
export const useNameEmote = (saveId: string) => useSaveMutation(saveId, ({ slot, name }: { slot: number; name: string }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/emotes`, { slot, name }));
export const useMakeShort = (saveId: string) => useSaveMutation(saveId, (input: { clipId: string; boost: boolean }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/shorts`, input));
export const useRecordPodcast = (saveId: string) => useSaveMutation(saveId, (input: { guest: string; topic: string }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/podcast`, input));
export const useBuyStudioSet = (saveId: string) => useSaveMutation(saveId, (set: string) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/sets`, { set }));
export const usePostVlog = (saveId: string) => useSaveMutation(saveId, (source: string) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/vlogs`, { source }));
export const useSetStreamLook = (saveId: string) => useSaveMutation(saveId, (key: string) => send<StreamingView>("POST", `/saves/${saveId}/streaming/look`, { key }));
export const useWatchAlong = (saveId: string) => useSaveMutation(saveId, (input: { eventId: string; dayOfWeek: number }) =>
  send<StreamSession>("POST", `/saves/${saveId}/streaming/watch-along`, input));
export const useDropMerch = (saveId: string) => useSaveMutation(saveId, (input: { item: string; units: number }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/merch`, input));
export const useAnswerAffiliate = (saveId: string) => useSaveMutation(saveId, ({ id, action }: { id: string; action: "ACCEPT" | "DECLINE" | "END" }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/affiliates/${id}`, { action }));
export const useSetTeam = (saveId: string) => useSaveMutation(saveId, (input: { role: string; hire: boolean }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/team`, input));
export const useAnswerSponsor = (saveId: string) => useSaveMutation(saveId, ({ id, action }: { id: string; action: "ACCEPT" | "DECLINE" | "END" }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/sponsors/${id}`, { action }));
export const useAnswerPartner = (saveId: string) => useSaveMutation(saveId, ({ id, action }: { id: string; action: "ACCEPT" | "DECLINE" | "END" }) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/partners/${id}`, { action }));
export const useAnswerPlatform = (saveId: string) => useSaveMutation(saveId, (accept: boolean) =>
  send<StreamingView>("POST", `/saves/${saveId}/streaming/platform`, { accept }));
export const useAnswerStreamCampaign=(saveId:string)=>useSaveMutation(saveId,({campaignId,accept}:{campaignId:string;accept:boolean})=>
  send<StreamingView>("POST",`/saves/${saveId}/streaming/campaigns/${campaignId}`,{accept}));
export type MatchStream = import("../../../../api-server/src/career/streaming/service").MatchStream;
export const streamingApi = {
  /** Streaming a real match from the venue: whether you can, and (start) go live / catch chat up with the match's darts. */
  /** Stream any other live Career match (money match, road trip, club/county, Pro-Am, webcam league, local competition): extra to stream nights. */
  sideMatch: (saveId: string, refId: string, body: { start: boolean; kind: SideMatchKind; format: unknown; firstThrower: 0 | 1; opponentName: string; opponentAvg: number; darts: unknown[] }) =>
    send<MatchStream>("POST", `/saves/${saveId}/streaming/side-match/${refId}`, body),
  match: (saveId: string, matchId: string, start: boolean) => start ? send<MatchStream>("POST", `/saves/${saveId}/streaming/match/${matchId}`)
    : get<MatchStream>(`/saves/${saveId}/streaming/match/${matchId}`),
  darts: (saveId: string, streamId: string, darts: unknown[]) => send<{ session: StreamSession; events: ChatEvent[] }>("POST", `/saves/${saveId}/streaming/streams/${streamId}/darts`, { darts }),
  end: (saveId: string, streamId: string) => send<StreamSession>("POST", `/saves/${saveId}/streaming/streams/${streamId}/end`),
  /** Raid another creator with your audience once the stream ends. */
  raid: (saveId: string, streamId: string, streamer: string) => send<StreamSession>("POST", `/saves/${saveId}/streaming/streams/${streamId}/raid`, { streamer }),
  /** Accept or skip the viewer request on offer (between legs). */
  answerRequest: (saveId: string, streamId: string, accept: boolean) => send<StreamSession>("POST", `/saves/${saveId}/streaming/streams/${streamId}/request`, { accept }),
};
export type WeekNights = { season: number; week: number; days: import("../../../../api-server/src/career/nights").WeekNight[] };
/** What each night of this week holds: events, commitments and your own nights out. */
export const useWeekNights = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "nights"), queryFn: () => get<WeekNights>(`/saves/${saveId}/nights`), staleTime: STALE });
export type TeamNightsView = import("../../../../api-server/src/career/club/team-service").TeamNightsView;
/** Club team nights: the league table, your next fixture (and whether you're free for it) and the last result. */
export const useTeamNights = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "club", "team-nights"),
  queryFn: () => get<TeamNightsView>(`/saves/${saveId}/club/team-nights`), staleTime: STALE });
export const useJoinTeamNights = (saveId: string) => useSaveMutation(saveId, () => send("POST", `/saves/${saveId}/club/team-nights/join`));
export type TeamMatchSession = import("../../../../api-server/src/career/club/team-service").TeamMatchSession;
export const useTeamLiveMatch = (saveId: string, matchId: string) => useQuery({ queryKey: careerKey(saveId, "club-team-match", matchId),
  queryFn: () => get<TeamMatchSession>(`/saves/${saveId}/club/team-matches/${matchId}`), staleTime: 0 });
export const teamLiveApi = { darts: (saveId: string, matchId: string, darts: unknown[]) =>
  send<TeamMatchSession>("POST", `/saves/${saveId}/club/team-matches/${matchId}/darts`, { darts }) };
export type LocalCompetition = import("../../../../api-server/src/career/club/local-competitions").Competition;
export type LocalCompetitionState = { season: number; week: number; competitions: LocalCompetition[] };
export const useLocalCompetitions = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "club", "local-competitions"),
  queryFn: () => get<LocalCompetitionState>(`/saves/${saveId}/club/local-competitions`), staleTime: 0 });
export const useCreateLocalCompetition = (saveId: string) => useSaveMutation(saveId, (input: {
  name: string; kind: "LEAGUE" | "SINGLES_CUP" | "TEAM_CUP"; startingScore: 301 | 501 | 701;
  bestOfLegs: 3 | 5 | 7; inRule: "STRAIGHT" | "DOUBLE"; outRule: "STRAIGHT" | "DOUBLE";
}) => send<LocalCompetition>("POST", `/saves/${saveId}/club/local-competitions`, input));
export const localCompetitionApi = {
  start: (saveId: string, competitionId: string, fixtureId: string) =>
    send<{ competition: LocalCompetition; fixture: LocalCompetition["fixtures"][number] }>("POST",
      `/saves/${saveId}/club/local-competitions/${competitionId}/fixtures/${fixtureId}/start`, {}),
  darts: (saveId: string, competitionId: string, fixtureId: string, darts: unknown[]) =>
    send<{ competition: LocalCompetition; fixture: LocalCompetition["fixtures"][number] }>("POST",
      `/saves/${saveId}/club/local-competitions/${competitionId}/fixtures/${fixtureId}/darts`, { darts }),
};
/** Your home club: members, captain, county league table and history. */
export const useHomeClub = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "club"), queryFn: () => get<ClubView>(`/saves/${saveId}/club`), staleTime: STALE });
export const useSetCountyCategory = (saveId: string) => useSaveMutation(saveId, (category: "MEN" | "WOMEN") =>
  send("PUT", `/saves/${saveId}/club/county-category`, { category }));
export type CountyLiveSession = import("../../../../api-server/src/career/club/county-live-service").CountySession;
export const useCountyLiveMatch = (saveId: string, matchId: string) => useQuery({ queryKey: careerKey(saveId, "county-match", matchId),
  queryFn: () => get<CountyLiveSession>(`/saves/${saveId}/club/county-matches/${matchId}`), staleTime: 0 });
export const countyLiveApi = {
  darts: (saveId: string, matchId: string, darts: unknown[]) => send<CountyLiveSession>("POST", `/saves/${saveId}/club/county-matches/${matchId}/darts`, { darts }),
};
export type CountyTrialView = import("../../../../api-server/src/career/club/county-trials").CountyTrialView;
export type CountyTrialSession = import("../../../../api-server/src/career/club/county-trial-service").CountyTrialSession;
export const useCountyTrial = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "county-trial"),
  queryFn: () => get<CountyTrialView>(`/saves/${saveId}/club/county-trial`), staleTime: STALE });
export const useStartCountyTrial = (saveId: string) => useSaveMutation(saveId, () =>
  send<CountyTrialSession>("POST", `/saves/${saveId}/club/county-trial/start`));
export const useCountyTrialMatch = (saveId: string, matchId: string) => useQuery({ queryKey: careerKey(saveId, "county-trial-match", matchId),
  queryFn: () => get<CountyTrialSession>(`/saves/${saveId}/club/county-trials/${matchId}`), staleTime: 0 });
export const countyTrialApi = { darts: (saveId: string, matchId: string, darts: unknown[]) =>
  send<CountyTrialSession>("POST", `/saves/${saveId}/club/county-trials/${matchId}/darts`, { darts }) };
export type DoubleStat = { double: string; attempts: number; hits: number; percent: number | null };
export type DartStats = { matches: number; legsPlayed: number; legsWon: number; darts: number; average: number | null; first9Average: number | null;
  tons: { "100+": number; "140+": number; "180": number };
  checkout: { attempts: number; hits: number; percent: number | null; highest: number | null; bySize: { upTo40: number; from41To100: number; over100: number } };
  doubles: DoubleStat[]; favouriteDouble: DoubleStat | null; weakestDouble: DoubleStat | null; bestLeg: number | null;
  deciders: { played: number; won: number; average: number | null }; minimumAttempts: number };
/** Dart-by-dart statistics from the matches you threw yourself: this season and the whole Career. */
export const useDartStats = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "dart-stats"),
  queryFn: () => get<{ season: number; thisSeason: DartStats; career: DartStats }>(`/saves/${saveId}/dart-stats`), staleTime: STALE });
export const useCareerFacts = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "facts"), queryFn: () => get<CareerFacts>(`/saves/${saveId}/facts`), staleTime: STALE });
export const useCareerRelationships = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "relationships"), queryFn: () => get<CareerRelationships>(`/saves/${saveId}/relationships`), staleTime: STALE });
export const useCareerRecognition = (saveId: string, enabled = true) => useQuery({ queryKey: careerKey(saveId, "recognition"), queryFn: () => get<RecognitionView>(`/saves/${saveId}/recognition`), enabled, staleTime: STALE });
type LifeViewT=import("../../../../api-server/src/career/life/types").LifeView;
type StoryT=import("../../../../api-server/src/career/life/types").Story;
/** Story text is shown with player-facing wording (no internal authority labels); sources and ids are untouched. */
const publicStory=(s:StoryT):StoryT=>({...s,title:publicText(s.title),body:publicText(s.body),callbacks:s.callbacks.map(c=>({...c,text:publicText(c.text)}))});
const publicLife=(d:LifeViewT):LifeViewT=>({...d,news:d.news.map(publicStory),threads:d.threads.map(t=>({...t,title:publicText(t.title),stories:t.stories.map(publicStory)}))});
export const useCareerLife = (saveId:string,enabled=true) => useQuery({queryKey:careerKey(saveId,"life"),queryFn:()=>get<LifeViewT>(`/saves/${saveId}/life`),select:publicLife,enabled,staleTime:STALE});
export const useNpcLife = (saveId:string,npcId:string) => useQuery({queryKey:careerKey(saveId,"life","npc",npcId),queryFn:()=>get<import("../../../../api-server/src/career/life/types").NpcLifeView>(`/saves/${saveId}/life/npcs/${npcId}`),staleTime:STALE});
export const useLifeChoice = (saveId:string) => useSaveMutation(saveId,(input:{kind:"moments"|"opportunities";id:string;choice:string})=>send("POST",`/saves/${saveId}/life/${input.kind}/${input.id}`,{choice:input.choice}));
export const useMerchandiseChoice = (saveId:string) => useSaveMutation(saveId,(choice:string)=>send("POST",`/saves/${saveId}/life/merchandise`,{choice}));
export const useNpcRecognition = (saveId: string, npcId?: string) => useQuery({ queryKey: careerKey(saveId, "recognition", "npc", npcId ?? ""), queryFn: () => get<RecognitionView>(`/saves/${saveId}/recognition/npcs/${npcId}`), enabled:!!npcId, staleTime: STALE });
export const useCareerGoals = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "goals"), queryFn: () => get<GoalsView>(`/saves/${saveId}/goals`), staleTime: STALE });
/** Set the Guide path straight after creating a save (no save-scoped cache to invalidate yet). */
export const setCareerFocus = (saveId: string, focus: Focus) => send<{focus:Focus}>("POST",`/saves/${saveId}/focus`,{focus});
export const useCareerFocus = (saveId: string) => useSaveMutation(saveId, (focus: Focus) => send<{focus:Focus}>("POST",`/saves/${saveId}/focus`,{focus}));
export const useCreateCareerGoal = (saveId: string) => useSaveMutation(saveId, (body: {requestKey:string;definition:GoalDefinition}) => send<{id:string;created:boolean}>("POST",`/saves/${saveId}/goals`,body));
export const useSetMainCareerGoal = (saveId: string) => useSaveMutation(saveId, (goalId:string|null) => send<{mainGoalId:string|null}>("PUT",`/saves/${saveId}/goals/main`,{goalId}));
export const useSetCareerRoute = (saveId: string) => useSaveMutation(saveId, (eventId:string|null) => send<{nearTermEventId:string|null}>("PUT",`/saves/${saveId}/goals/route`,{eventId}));
export const useAbandonCareerGoal = (saveId: string) => useSaveMutation(saveId, (goalId:string) => send<{id:string;status:string}>("POST",`/saves/${saveId}/goals/${goalId}/abandon`,{}));

// ---------------------------------------------------------------- reads
export const useCareerSaves = (enabled = true) => useQuery({ queryKey: ["career", "saves"], queryFn: () => get<CareerSaveList>("/saves"), enabled, staleTime: STALE, retry: false });
export const useCareerSave = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "save"), queryFn: () => get<CareerSave>(`/saves/${saveId}`), staleTime: STALE });
export const useSporting = (saveId: string, enabled=true) => useQuery({ queryKey: careerKey(saveId, "sporting"), queryFn: () => get<SportingSummary>(`/saves/${saveId}/sporting`), enabled, staleTime: STALE });
export type CalendarQuery = { scope?: "WORLD" | "MY_SCHEDULE" | "AVAILABLE" | "FEATURED" | "RELEVANT"; season?: number; fromWeek?: number; toWeek?: number; circuit?: string; classification?: string; /** Home locality key: the server sends only events near home, with no locality, or that you are in. */ near?: string;
  /** "overview": the season overview only, no events (the Career header). */
  view?: "overview" };
export const useCalendar = (saveId: string, q: CalendarQuery, enabled = true) => useQuery({ queryKey: careerKey(saveId, "calendar", q), enabled, staleTime: STALE,
  queryFn: () => get<CalendarResponse & { packed?: PackedRows }>(`/saves/${saveId}/calendar${qs({ ...q, pack: "1" } as CalendarQuery)}`).then(unpacked) });
export const useEvent = (saveId: string, eventId: string) => useQuery({ queryKey: careerKey(saveId, "event", eventId), queryFn: () => get<EventDetail>(`/saves/${saveId}/events/${eventId}`), staleTime: STALE });
export type EventMoneyHistory = { eventId: string; visits: { eventId: string; name: string; season: number; week: number; finishingPosition: number; stageReached: string; champion: boolean; spentPence: number; wonPence: number }[];
  totals: { visits: number; titles: number; spentPence: number; wonPence: number; netPence: number };
  best: { finishingPosition: number; stageReached: string; champion: boolean; season: number } | null };
export const useEventHistory = (saveId: string, eventId: string) => useQuery({ queryKey: careerKey(saveId, "event-history", eventId), staleTime: STALE,
  queryFn: () => get<EventMoneyHistory>(`/saves/${saveId}/events/${eventId}/history`) });
export const useEventFinance = (saveId: string, eventId: string) => useQuery({ queryKey: careerKey(saveId, "event-finance", eventId), staleTime: STALE,
  queryFn: () => get<{ eventId: string; status: string; preview: unknown; actuals: Record<string, unknown> | null }>(`/saves/${saveId}/events/${eventId}/finance`) });
export const useHistory = (saveId: string, q: { participant?: string; season?: number; definition?: string } = { participant: "HUMAN" }) => useQuery({ queryKey: careerKey(saveId, "history", q), staleTime: STALE,
  queryFn: () => get<HistoryRow[]>(`/saves/${saveId}/history${qs(q)}`) });
export type FinanceWeek = { week: number; events: number; spentPence: number; wonPence: number; sponsorPence: number; dartsNetPence: number };
export const useFinanceWeeks = (saveId: string, enabled = true) => useQuery({ queryKey: careerKey(saveId, "finance", "weeks"),
  queryFn: () => get<{ season: number; currentWeek: number; weeks: FinanceWeek[] }>(`/saves/${saveId}/finance/weeks`), enabled, staleTime: STALE });
export type SeasonPlanSnapshot = { season: number; savedAt: string; events: { eventId: string; name: string; week: number; finance: EventFinancePreview;
  conditionalSponsorIncome?: { contractId: string; sponsorName: string; amountPence: number }[] }[] };
export const useSeasonPlanSnapshot = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "calendar", "season-plan"),
  queryFn: () => get<{ snapshot: SeasonPlanSnapshot | null }>(`/saves/${saveId}/calendar/season-plan`), staleTime: STALE });
export type SavingsGoal = { kind: "EVENT" | "AMOUNT"; label: string; eventId: string | null; event: { week: number; closesWeek: number } | null;
  targetPence: number; availablePence: number; remainingPence: number; progress: number; status: "SAVING" | "READY" | "ENTERED" | "MISSED";
  averageWeeklyPence: number; weeksToGo: number | null; setSeason: number; setWeek: number };
export const useSavingsGoal = (saveId: string, enabled = true) => useQuery({ queryKey: careerKey(saveId, "finance", "goal"),
  queryFn: () => get<{ goal: SavingsGoal | null }>(`/saves/${saveId}/finance/goal`), enabled, staleTime: STALE });
export const useSetSavingsGoal = (saveId: string) => useSaveMutation(saveId, (input: { eventId: string } | { label: string; targetPence: number }) =>
  send<{ goal: SavingsGoal | null }>("PUT", `/saves/${saveId}/finance/goal`, input));
export type MoneyMatchesView = import("../../../../api-server/src/career/money/service").MoneyMatchesView;
export type MoneyMatchResult = import("../../../../api-server/src/career/money/service").MoneyMatchResult;
export type MoneyMatchSession = import("../../../../api-server/src/career/money/service").MoneyMatchSession;
export type MoneyGameFormat = import("../../../../api-server/src/career/money/service").MoneyGameFormat;
export const useMoneyMatchSession = (saveId: string, matchId: string) => useQuery({ queryKey: careerKey(saveId,"money-match",matchId),
  queryFn: () => get<MoneyMatchSession>(`/saves/${saveId}/money-matches/${matchId}`), enabled: !!matchId, staleTime: Infinity });
export const moneyMatchApi = { darts: (saveId: string, matchId: string, darts: unknown[]) =>
  send<MoneyMatchSession>("POST", `/saves/${saveId}/money-matches/${matchId}/darts`, { darts }) };
/** Money matches at your club: this week's members, any challenge, your record. */
export type ProAmView = import("../../../../api-server/src/career/proam/service").ProAmView;
export type ProAmSession = import("../../../../api-server/src/career/proam/service").ProAmSession;
/** Pro-Am nights: this week's nights (as an amateur or, with a Tour Card, as the pro), your booking and record. */
export const useProAm = (saveId: string, week?: number) => useQuery({ queryKey: careerKey(saveId, "pro-am", ...(week === undefined ? [] : [week])),
  queryFn: () => get<ProAmView>(`/saves/${saveId}/pro-am${qs({ week })}`), staleTime: STALE });
export const useBookProAm = (saveId: string) => useSaveMutation(saveId, (input: { nightKey: string; week?: number }) =>
  send<ProAmView>("POST", `/saves/${saveId}/pro-am/book`, input));
export const useProAmLeg = (saveId: string, nightId: string) => useQuery({ queryKey: careerKey(saveId, "pro-am", "leg", nightId),
  queryFn: () => get<ProAmSession>(`/saves/${saveId}/pro-am/nights/${nightId}`), staleTime: Infinity });
export const proAmApi = { darts: (saveId: string, nightId: string, darts: unknown[], matchNumber: number) =>
  send<ProAmSession>("POST", `/saves/${saveId}/pro-am/nights/${nightId}/darts`, { darts, matchNumber }) };
export type CamLeagueView = import("../../../../api-server/src/career/camleague/service").CamLeagueView;
export type CamMatchSession = import("../../../../api-server/src/career/camleague/service").CamMatchSession;
/** Webcam leagues: your division, this league's table and fixtures, and joining the next one. */
export const useCamLeague = (saveId: string, week?: number) => useQuery({ queryKey: careerKey(saveId, "cam-league", ...(week === undefined ? [] : [week])),
  queryFn: () => get<CamLeagueView>(`/saves/${saveId}/cam-league${qs({ week })}`), staleTime: STALE });
export const useJoinCamLeague = (saveId: string) => useSaveMutation(saveId, () => send<CamLeagueView>("POST", `/saves/${saveId}/cam-league/join`));
export const useBookCamMatch = (saveId: string) => useSaveMutation(saveId, (input: { fixtureId: string; dayOfWeek: number; week?: number }) => send<CamLeagueView>("POST", `/saves/${saveId}/cam-league/book`, input));
export const useCamMatch = (saveId: string, fixtureId: string) => useQuery({ queryKey: careerKey(saveId, "cam-league", "match", fixtureId),
  queryFn: () => get<CamMatchSession>(`/saves/${saveId}/cam-league/fixtures/${fixtureId}`), staleTime: Infinity });
export const camLeagueApi = { darts: (saveId: string, fixtureId: string, darts: unknown[]) => send<CamMatchSession>("POST", `/saves/${saveId}/cam-league/fixtures/${fixtureId}/darts`, { darts }) };
export type RoadTripsView = import("../../../../api-server/src/career/roadtrip/service").RoadTripsView;
export type RoadTripSession = import("../../../../api-server/src/career/roadtrip/service").RoadTripSession;
/** Road trips: towns on your road, this week's trip, your name on the road, and a visitor at your club. */
export const useRoadTrips = (saveId: string, week?: number) => useQuery({ queryKey: careerKey(saveId, "road-trips", ...(week === undefined ? [] : [week])),
  queryFn: () => get<RoadTripsView>(`/saves/${saveId}/road-trips${qs({ week })}`), staleTime: STALE });
export const useGoOnRoadTrip = (saveId: string) => useSaveMutation(saveId, (input: { localityKey: string; dayOfWeek: number; week?: number }) => send<RoadTripsView>("POST", `/saves/${saveId}/road-trips`, input));
export const useOfferRoadMatch = (saveId: string) => useSaveMutation(saveId, (input: { opponentKey: string; stakePence: number }) => send<RoadTripsView>("POST", `/saves/${saveId}/road-trips/offer`, input));
export const usePlayRoadMatch = (saveId: string) => useSaveMutation(saveId, (input: { opponentKey: string; stakePence: number }) =>
  send<{ session: RoadTripSession; created: boolean }>("POST", `/saves/${saveId}/road-trips/play`, input));
export const useRoadTripSession = (saveId: string, matchId: string) => useQuery({ queryKey: careerKey(saveId, "road-trips", "match", matchId),
  queryFn: () => get<RoadTripSession>(`/saves/${saveId}/road-trips/matches/${matchId}`), enabled: !!matchId, staleTime: Infinity });
export const roadTripApi = { darts: (saveId: string, matchId: string, darts: unknown[]) =>
  send<RoadTripSession>("POST", `/saves/${saveId}/road-trips/matches/${matchId}/darts`, { darts }) };
export const useMoneyMatches = (saveId: string, enabled = true) => useQuery({ queryKey: careerKey(saveId, "money-matches"),
  queryFn: () => get<MoneyMatchesView>(`/saves/${saveId}/money-matches`), enabled, staleTime: STALE });
export const useOfferMoneyMatch = (saveId: string) => useSaveMutation(saveId, (input: { opponentKey: string; stakePence: number }) =>
  send<MoneyMatchesView>("POST", `/saves/${saveId}/money-matches/offer`, input));
export const usePlayMoneyMatch = (saveId: string) => useSaveMutation(saveId, (input: { opponentKey: string; stakePence: number; gameFormat: MoneyGameFormat }) =>
  send<{ session: MoneyMatchSession | null; match: MoneyMatchResult | null; created: boolean }>("POST", `/saves/${saveId}/money-matches/play`, input));
export const useDeclineMoneyMatch = (saveId: string) => useSaveMutation(saveId, () => send<MoneyMatchesView>("POST", `/saves/${saveId}/money-matches/decline`));
export type ManagerView = import("../../../../api-server/src/career/manager/service").ManagerView;
/** Your manager and the firms that would (or would not yet) sign you. */
export const useManager = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "manager"), queryFn: () => get<ManagerView>(`/saves/${saveId}/manager`), staleTime: STALE });
export const useSignManager = (saveId: string) => useSaveMutation(saveId, (managerKey: string) => send<ManagerView>("POST", `/saves/${saveId}/manager/sign`, { managerKey }));
export const useLeaveManager = (saveId: string) => useSaveMutation(saveId, () => send<ManagerView>("POST", `/saves/${saveId}/manager/leave`));
export const useClearSavingsGoal = (saveId: string) => useSaveMutation(saveId, () => send<{ goal: null }>("DELETE", `/saves/${saveId}/finance/goal`));
export type CareerPurchasesView=import("../../../../api-server/src/career/finance/service").CareerPurchasesView;
export const useCareerPurchases=(saveId:string)=>useQuery({queryKey:careerKey(saveId,"finance","purchases"),
  queryFn:()=>get<CareerPurchasesView>(`/saves/${saveId}/finance/purchases`),staleTime:STALE});
export const useBuyCareerPurchase=(saveId:string)=>useSaveMutation(saveId,(key:string)=>
  send<CareerPurchasesView>("POST",`/saves/${saveId}/finance/purchases`,{key}));
export const useFinance = (saveId: string, enabled=true) => useQuery({ queryKey: careerKey(saveId, "finance"), queryFn: () => get<FinanceSummary>(`/saves/${saveId}/finance`), enabled, staleTime: STALE });
export const useLedger = (saveId: string, limit = 25, before?: { beforeCreatedAt: string; beforeId: string } | null) => useQuery({ queryKey: careerKey(saveId, "ledger", limit, before ?? null), staleTime: STALE,
  queryFn: () => get<{ entries: LedgerEntry[]; next: { beforeCreatedAt: string; beforeId: string } | null }>(`/saves/${saveId}/finance/ledger${qs({ limit, ...(before ?? {}) })}`) });
/** Only "who could sign you next" (a few KB, for Home) instead of the whole sponsor workspace. */
export const useSponsorProspects = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "sponsors", "prospects"), queryFn: () => get<{ prospects: unknown[] }>(`/saves/${saveId}/sponsors?view=prospects`), staleTime: STALE });
export const useSponsors = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "sponsors"), queryFn: () => get<SponsorsResponse>(`/saves/${saveId}/sponsors`), staleTime: STALE });
export type CommercialInboxMessage={id:string;source:"SPONSOR_JOURNEY"|"PRODUCT_LIFECYCLE";eventType:string;sponsorKey:string;sponsorName:string;
  representative:string;title:string;summary:string;createdAt:string;read:boolean};
export type CommercialInboxResponse={messages:CommercialInboxMessage[];unreadCount:number;
  milestones:{id:string;title:string;summary:string;season:number;week:number}[];source:string};
export const useCommercialInbox=(saveId:string)=>useQuery({queryKey:careerKey(saveId,"commercial-inbox"),
  queryFn:()=>get<CommercialInboxResponse>(`/saves/${saveId}/commercial-inbox`),staleTime:0});
export const useMarkCommercialMessageRead=(saveId:string)=>useSaveMutation(saveId,(messageId:string)=>
  send<{messageId:string;read:boolean}>("POST",`/saves/${saveId}/commercial-inbox/read`,{messageId}));
export type SponsorMarketRelationship = {id:string;npcId:string;npcName:string;sponsorKey:string;sponsorName:string;category:string;tier:string;
  status:string;startSeason:number;startWeek:number;endSeason:number|null;endWeek:number|null};
export type SponsorMarketEvent = {id:string;eventType:string;npcId:string;npcName:string;sponsorKey:string;sponsorName:string;season:number;week:number;
  title:string;summary:string;relationshipId:string;sourceEventId:string|null};
export type SponsorMarketResponse = {
  period: { season: number; week: number };
  relationships: SponsorMarketRelationship[];
  events: SponsorMarketEvent[];
  brandRosters:Array<{sponsorKey:string;sponsorName:string;category:string;tier:string;
    players:Array<{npcId:string;npcName:string;category:string;tier:string}>}>;
  npcCommercialProfiles:Array<{npcId:string;npcName:string;sponsors:SponsorMarketRelationship[];history:SponsorMarketEvent[]}>;
};
export const useSponsorMarket = (saveId: string) => useQuery({ queryKey: careerKey(saveId,"sponsor-market"),
  queryFn: () => get<SponsorMarketResponse>(`/saves/${saveId}/sponsors/market`), staleTime: STALE });
export const updateSponsorActivity = (saveId:string,activityId:string,action:"ACCEPT"|"DECLINE"|"SCHEDULE"|"COMPLETE",week?:number) =>
  send("PUT",`/saves/${saveId}/sponsors/activities/${activityId}`,{action,...(week===undefined?{}:{week})});
export const useWorldContent=(saveId:string)=>useQuery({queryKey:careerKey(saveId,"world-content"),queryFn:()=>get<import("../../../../api-server/src/career/content/service").WorldContent>(`/saves/${saveId}/world-content`),staleTime:STALE});
export const useWorldLocalities=(saveId:string,enabled=true)=>useQuery({queryKey:careerKey(saveId,"world-localities"),queryFn:()=>get<import("../../../../api-server/src/career/content/service").WorldLocalitiesContent>(`/saves/${saveId}/world-localities`),enabled,staleTime:STALE});
export const useWorldMap=(saveId:string,enabled=true)=>useQuery({queryKey:careerKey(saveId,"world-map"),queryFn:()=>get<import("../../../../api-server/src/career/content/service").MapContent & { packed?: PackedRows }>(`/saves/${saveId}/world-map?pack=1`).then(unpacked),enabled,staleTime:STALE});
export const useWorldPlayers=(saveId:string,offset=0,search="",status="ALL",id?:string)=>useQuery({queryKey:careerKey(saveId,"world-players",offset,search,status,id??null),queryFn:()=>get<import("../../../../api-server/src/career/content/service").WorldPlayersContent>(`/saves/${saveId}/world-players?offset=${offset}&limit=50&search=${encodeURIComponent(search)}&status=${status}${id?`&id=${id}`:""}`),staleTime:STALE});
export const useGuidance=(saveId:string)=>useQuery({queryKey:careerKey(saveId,"guidance"),queryFn:()=>get<{mode:string;dismissed:string[];canEdit:boolean}>(`/saves/${saveId}/guidance`),staleTime:STALE});
export const useEditGuidance=(saveId:string)=>useSaveMutation(saveId,(body:{mode?:string;dismiss?:string})=>send("PUT",`/saves/${saveId}/guidance`,body));
export const useTrophyCabinet=(saveId:string,offset=0)=>useQuery({queryKey:careerKey(saveId,"trophy-cabinet",offset),queryFn:()=>get<import("../../../../api-server/src/career/content/service").TrophyContent>(`/saves/${saveId}/trophy-cabinet?offset=${offset}&limit=50`),staleTime:STALE});
export const usePresentation=(saveId:string,enabled=true)=>useQuery({queryKey:careerKey(saveId,"presentation"),queryFn:()=>get<import("../../../../api-server/src/career/content/service").PresentationContent>(`/saves/${saveId}/presentation`),enabled,staleTime:STALE});
export const useEditPresentation=(saveId:string)=>useSaveMutation(saveId,(body:Record<string,unknown>)=>send("POST",`/saves/${saveId}/presentation`,body));
export const useLaunchSignature=(saveId:string)=>useSaveMutation(saveId,(body:{contractId:string;productType:"SIGNATURE_DARTS"|"SIGNATURE_RANGE"})=>send("POST",`/saves/${saveId}/signature-products`,body));
export const useEquipmentStudio=(saveId:string)=>useQuery({queryKey:careerKey(saveId,"equipment-studio"),queryFn:()=>get<any>(`/saves/${saveId}/equipment-studio`),staleTime:STALE});
export const useSaveEquipmentLoadout=(saveId:string)=>useSaveMutation(saveId,(body:unknown)=>send("PUT",`/saves/${saveId}/equipment-loadout`,body));
export const useCreateProductDraft=(saveId:string)=>useSaveMutation(saveId,(body:unknown)=>send("POST",`/saves/${saveId}/signature-product-drafts`,body));
export const useApproveProductDraft=(saveId:string)=>useSaveMutation(saveId,(draftId:string)=>send("POST",`/saves/${saveId}/signature-product-drafts/${draftId}/approve`));
export const useLaunchProductDraft=(saveId:string)=>useSaveMutation(saveId,(draftId:string)=>send("POST",`/saves/${saveId}/signature-product-drafts/${draftId}/launch`));
export const useRetireProductDraft=(saveId:string)=>useSaveMutation(saveId,(draftId:string)=>send("POST",`/saves/${saveId}/signature-product-drafts/${draftId}/retire`));
export type MoverPerson = { key: string; name: string; age: number | null; nationality: string | null; human: boolean };
export type RankingMovers = { available: false } | { available: true; since: { season: number; week: number }; at: { season: number; week: number };
  risers: (MoverPerson & { from: number | null; to: number; change: number })[]; fallers: (MoverPerson & { from: number; to: number | null; change: number; retired: boolean })[];
  newTop32: (MoverPerson & { from: number | null; to: number })[]; retirements: (MoverPerson & { season: number; bestRanking: number })[] };
export const useRankingMovers = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "ranking-movers"), queryFn: () => get<RankingMovers>(`/saves/${saveId}/rankings-movers`), staleTime: STALE });
export const useRankingLists = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "ranking-lists"), queryFn: () => get<RankingListMeta[]>(`/saves/${saveId}/rankings`), staleTime: STALE });
export type TableQuery = { view: "TOP" | "AROUND" | "PAGE"; limit?: number; offset?: number; participant?: string; radius?: number };
export const useRankingTable = (saveId: string, list: string, q: TableQuery, enabled = true) => useQuery({ queryKey: careerKey(saveId, "ranking", list, q), enabled, staleTime: STALE,
  queryFn: () => get<RankingTable>(`/saves/${saveId}/rankings/${encodeURIComponent(list)}${qs(q)}`) });
export const useRankingHistory = (saveId: string, list: string, participant = "HUMAN", limit = 52) => useQuery({ queryKey: careerKey(saveId, "ranking-history", list, participant, limit), staleTime: STALE,
  queryFn: () => get<RankingHistory>(`/saves/${saveId}/rankings/${encodeURIComponent(list)}/history${qs({ participant, limit })}`) });
export const useRankingExplain = (saveId: string, list: string, participant = "HUMAN", enabled = true) => useQuery({ queryKey: careerKey(saveId, "ranking-explain", list, participant), enabled, staleTime: STALE,
  queryFn: () => get<RankingExplain>(`/saves/${saveId}/rankings/${encodeURIComponent(list)}/explain${qs({ participant })}`) });
export type SideMatchKind = "MONEY" | "ROAD" | "TEAM" | "COUNTY" | "COUNTY_TRIAL" | "PROAM" | "CAM" | "LOCAL";
export type PathwaysView = Awaited<ReturnType<typeof import("../../../../api-server/src/career/sporting/pathways").pathwaysView>>;
/** Road to the Tour: every route to a card and to the Worlds, and where you stand. */
export const usePathways = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "pathways"), queryFn: () => get<PathwaysView>(`/saves/${saveId}/pathways`), staleTime: STALE });
/** Accept or decline a Tour Card offer (declining keeps you amateur; the card passes down). */
export const useDecideTourCard = (saveId: string) => useSaveMutation(saveId, (decision: "ACCEPT" | "DECLINE") =>
  send<{ decision: string; passedTo: string | null }>("POST", `/saves/${saveId}/tour-card/decision`, { decision }));
export const useTourCard = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "tour-card"), queryFn: () => get<TourCardView>(`/saves/${saveId}/tour-card`), staleTime: STALE });
export const useQSchool = (saveId: string, season?: number) => useQuery({ queryKey: careerKey(saveId, "q-school", season ?? null), staleTime: STALE,
  queryFn: () => get<QSchoolView>(`/saves/${saveId}/q-school${qs({ season })}`) });
export const useQualification = (saveId: string, q: { eventId?: string; fromWeek?: number; weeks?: number }, enabled = true) => useQuery({ queryKey: careerKey(saveId, "qualification", q), enabled, staleTime: STALE,
  queryFn: () => get<QualificationResponse>(`/saves/${saveId}/qualification${qs(q)}`) });
export const useMilestones = (saveId: string, limit = 50) => useQuery({ queryKey: careerKey(saveId, "milestones", limit), staleTime: STALE,
  queryFn: () => get<{ participantKey: string; milestones: Milestone[] }>(`/saves/${saveId}/milestones${qs({ limit })}`) });

// ---------------------------------------------------------------- mutations (each maps 1:1 to a real backend action)
/**
 * Every Career write the UI can perform, as plain request functions (unit-tested
 * against a mocked fetch). There is intentionally NO function for reporting a human
 * match result: A3 keeps that boundary server-side (see pages/match-boundary.tsx).
 */
export type EntryResult = { entered: boolean; created: boolean; denials: string[] };
export type WithdrawResult = { withdrawn: boolean; postLock?: boolean; denials: string[] };
export type AdvanceTarget = { kind: "NEXT_MEANINGFUL" } | { kind: "NEXT_MATCH" } | { kind: "WEEKS"; weeks: number };
/** One retry for idempotent setup requests (a dropped mobile connection is the usual failure). */
const twice = async <T,>(run: () => Promise<T>) => { try { return await run(); } catch { return await run(); } };

/** Waits between retries of an advance whose connection dropped (about 15 seconds in all). */
export const ADVANCE_RETRY_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000];
const DROPPED_STATUS = new Set([408, 502, 503, 504]);
/** Repeats an idempotent request when the connection failed (no answer, or a gateway timeout); real errors are thrown at once. */
async function retryDropped<T>(request: () => Promise<T>, delays: readonly number[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await request(); }
    catch (error) {
      const dropped = !(error instanceof ApiRequestError) || DROPPED_STATUS.has(error.status);
      if (!dropped || attempt >= delays.length) throw error;
      await signalBack(delays[attempt]);
    }
  }
}
/** The retry delay, first waiting (up to 30 seconds) for the device to come back online when it knows it is offline. */
async function signalBack(ms: number) {
  if (typeof window !== "undefined" && typeof navigator !== "undefined" && navigator.onLine === false) {
    await new Promise<void>(resolve => {
      const done = () => { window.removeEventListener("online", done); clearTimeout(timer); resolve(); };
      const timer = setTimeout(done, 30_000);
      window.addEventListener("online", done);
    });
  }
  if (ms > 0) await new Promise(resolve => setTimeout(resolve, ms));
}

export const careerRequests = {
  enter: (saveId: string, eventId: string, travelChoice?: "AUTO" | "GROUND_COMMUTE" | "AIR_STAY") =>
    send<EntryResult>("POST", `/saves/${saveId}/events/${eventId}/entry`, travelChoice ? { travelChoice } : undefined),
  withdraw: (saveId: string, eventId: string) => send<WithdrawResult>("DELETE", `/saves/${saveId}/events/${eventId}/entry`),
  acceptOffer: (saveId: string, offerId: string,replaceContractIds?:string[]) => send<{ contractId: string; sponsorKey: string; created: boolean; status: string; signingReveal: SponsorSigningReveal|null }>("POST", `/saves/${saveId}/sponsors/offers/${offerId}/accept`,replaceContractIds?.length?{replaceContractIds}:undefined),
  declineOffer: (saveId: string, offerId: string) => send<unknown>("POST", `/saves/${saveId}/sponsors/offers/${offerId}/decline`),
  negotiateOffer: (saveId: string, offerId: string, input: { requestKey: string; expectedRevision: number; change?: SponsorNegotiationChange; changes?: SponsorNegotiationChange[] }) =>
    send<SponsorNegotiationResult>("POST", `/saves/${saveId}/sponsors/offers/${offerId}/negotiate`, input),
  /**
   * A3 advance: retry-safe via a client-generated operation key; expected position guards against stale screens.
   * A dropped connection (a phone losing signal, or the host cutting a long request) is retried with the SAME key:
   * the server returns the stored result, or joins the advance that is still running, so time never moves twice.
   */
  advance: (saveId: string, args: { season: number; week: number; target: AdvanceTarget }, operationKey = newOperationKey(), delays = ADVANCE_RETRY_DELAYS_MS) =>
    retryDropped(() => send<AdvanceResult>("POST", `/saves/${saveId}/calendar/advance`, { operationKey, expectedSeason: args.season, expectedWeek: args.week, target: args.target }), delays),
  /** Idempotent composed initialize: A2 world, A3 calendar, A4 finance, A5 sporting state. */
  initialize: (saveId: string) => send<unknown>("POST", `/saves/${saveId}/initialize`, {}),
  /**
   * New Career: create the save, store the chosen shirt straight away, then build the world. The shirt goes
   * first so a slow or dropped world setup (a phone losing signal mid-request) can never lose it. Setup is
   * idempotent: one retry here, and the Career shell finishes it on open if it still did not complete.
   */
  create: async (body: { slot: number; careerName?: string; difficulty?: string; dateOfBirth?: string; homeLocality?: string;
    careerPathway?: { focus: "OPEN" | "DARTCAST"; weeklyFrequency: number }; shirt?: Record<string, unknown> }) => {
    const { shirt, ...input } = body;
    const save = await send<CareerSave>("POST", "/saves", input);
    const shirtSaved = shirt ? await twice(() => send("POST", `/saves/${save.id}/presentation`, shirt)).then(() => true, () => false) : true;
    await twice(() => careerRequests.initialize(save.id)).catch(() => undefined);
    if (body.careerPathway?.focus === "DARTCAST")
      await twice(() => send("PUT", `/saves/${save.id}/streaming/pathway`, body.careerPathway)).catch(() => undefined);
    if (body.careerPathway?.focus === "DARTCAST")
      await twice(() => send("POST", `/saves/${save.id}/focus`, { focus: "DARTCAST_CREATOR" })).catch(() => undefined);
    return { ...save, shirtSaved };
  },
  /** A1 restart returns a NEW save id in the same slot; the client must adopt it. */
  restart: async (saveId: string) => {
    const save = await send<CareerSave>("POST", `/saves/${saveId}/restart`, {});
    await twice(() => careerRequests.initialize(save.id)).catch(() => undefined);
    return save;
  },
  retire: (saveId: string) => send<CareerSave>("POST", `/saves/${saveId}/retire`, {confirmation:"RETIRE CAREER"}),
  /** A1 delete answers 204 No Content; any other outcome (HTTP error or network failure) rejects. */
  remove: async (saveId: string) => {
    const response = await fetch(`${BASE}/saves/${saveId}`, { method: "DELETE", credentials: "same-origin" });
    if (response.status === 204 || response.ok) return null;
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new ApiRequestError(body?.error ?? `Request failed (${response.status})`, response.status, `${BASE}/saves/${saveId}`);
  },
};

function useSaveMutation<TArgs, TOut>(saveId: string, fn: (args: TArgs) => Promise<TOut>, onSuccess?: () => void) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess, onSettled: async () => { await client.invalidateQueries({ queryKey: ["career", saveId] }); await client.invalidateQueries({ queryKey: ["career", "saves"] }); } });
}
export const useEnterEvent = (saveId: string) => useSaveMutation(saveId, (input: string | { eventId: string; travelChoice?: "AUTO" | "GROUND_COMMUTE" | "AIR_STAY" }) =>
  typeof input === "string" ? careerRequests.enter(saveId, input) : careerRequests.enter(saveId, input.eventId, input.travelChoice));
/** "Plan my week": enter each chosen event in turn (each is checked by the server as a normal entry), stopping at none. */
export const useEnterEvents = (saveId: string) => useSaveMutation(saveId, async (eventIds: string[]) => {
  const results: { eventId: string; result: EntryResult | null; error: unknown }[] = [];
  for (const eventId of eventIds) {
    try { results.push({ eventId, result: await careerRequests.enter(saveId, eventId), error: null }); }
    catch (error) { results.push({ eventId, result: null, error }); }
  }
  return results;
});
export const useSaveSeasonPlanSnapshot = (saveId: string) => useSaveMutation(saveId, (input: { season: number; eventIds: string[] }) =>
  send<{ snapshot: SeasonPlanSnapshot }>("POST", `/saves/${saveId}/calendar/season-plan`, input));
export const useWithdrawEvent = (saveId: string) => useSaveMutation(saveId, (eventId: string) => careerRequests.withdraw(saveId, eventId));
export const useAcceptOffer = (saveId: string) => useSaveMutation(saveId, (input: string|{offerId:string;replaceContractIds:string[]}) => typeof input==="string"?careerRequests.acceptOffer(saveId,input):careerRequests.acceptOffer(saveId,input.offerId,input.replaceContractIds));
export const useDeclineOffer = (saveId: string) => useSaveMutation(saveId, (offerId: string) => careerRequests.declineOffer(saveId, offerId));
export const useNegotiateOffer = (saveId: string) => useSaveMutation(saveId, (input: SponsorNegotiationInput) => {
  const { offerId, ...body } = input;
  return careerRequests.negotiateOffer(saveId, offerId, body);
});
export const useUpdateSponsorActivity=(saveId:string)=>useSaveMutation(saveId,(input:{activityId:string;action:"ACCEPT"|"DECLINE"|"SCHEDULE"|"COMPLETE";week?:number})=>
  updateSponsorActivity(saveId,input.activityId,input.action,input.week));
export const useRequestSponsorRelease=(saveId:string)=>useSaveMutation(saveId,(input:{contractId:string;operationKey:string;releaseType:"IMMEDIATE_NO_COST"|"MUTUAL"|"PRICED_BUYOUT"})=>
  send<{id:string;status:string;releaseType:string;amountPence:number;sponsorDecision:string|null}>("POST",`/saves/${saveId}/sponsors/releases`,input));
export const useAcceptSponsorRelease=(saveId:string)=>useSaveMutation(saveId,(caseId:string)=>
  send<{id:string;status:string;amountPence:number}>("POST",`/saves/${saveId}/sponsors/releases/${caseId}/accept`));
export const useAcknowledgeSponsorNotice=(saveId:string)=>useSaveMutation(saveId,(noticeId:string)=>
  send<{id:string;status:string}>("POST",`/saves/${saveId}/sponsors/compliance/${noticeId}/acknowledge`));
export const useAdvance = (saveId: string) => useSaveMutation(saveId, (args: { season: number; week: number; target: AdvanceTarget }) => careerRequests.advance(saveId, args));

export function useSaveLifecycle() {
  const client = useQueryClient();
  const settle = { onSettled: () => client.invalidateQueries({ queryKey: ["career"] }) };
  return {
    create: useMutation({ ...settle, mutationFn: careerRequests.create }),
    initialize: useMutation({ ...settle, mutationFn: careerRequests.initialize }),
    restart: useMutation({ ...settle, mutationFn: careerRequests.restart }),
    retire: useMutation({ ...settle, mutationFn: careerRequests.retire }),
    remove: useMutation({ ...settle, mutationFn: careerRequests.remove }),
  };
}

export function newOperationKey() {
  const c: Crypto | undefined = typeof globalThis.crypto !== "undefined" ? globalThis.crypto : undefined;
  const random = c && typeof c.randomUUID === "function" ? c.randomUUID()
    : `${Date.now()}-${Array.from(c ? c.getRandomValues(new Uint32Array(2)) : [Date.now() >>> 0, performance.now() >>> 0], (n: number) => n.toString(36)).join("")}`;
  return `ui-${random}`.replace(/[^A-Za-z0-9:_-]/g, "").slice(0, 100);
}
export const errorMessage = (e: unknown) => e instanceof ApiRequestError ? e.message : e instanceof Error ? e.message : "Something went wrong";
export const errorStatus = (e: unknown) => e instanceof ApiRequestError ? e.status : null;
export type CareerLegacySummary={pendingReview:number|null;recentReviews:{season:number;identity:string;provenance:"CAPTURED"|"RECONSTRUCTED"}[]};
export const useCareerLegacySummary=(id:string,enabled=true)=>useQuery({queryKey:careerKey(id,"legacy-summary"),staleTime:STALE,enabled,
  queryFn:()=>get<CareerLegacySummary>(`/saves/${id}/legacy/summary`)});
export const useLegacy=(id:string,enabled=true)=>useQuery({queryKey:careerKey(id,"legacy"),staleTime:STALE,enabled,queryFn:()=>get<LegacyView>(`/saves/${id}/legacy`)});
export const useSeasonReview=(id:string,season:number|null)=>useQuery({queryKey:careerKey(id,"legacy-season",season),enabled:season!==null,staleTime:STALE,
  queryFn:()=>get<SeasonReview>(`/saves/${id}/legacy/seasons/${season}`)});
export const useEventLegacy=(id:string,key:string|null)=>useQuery({queryKey:careerKey(id,"legacy-event",key),enabled:key!==null,staleTime:STALE,
  queryFn:()=>get<EventHistory>(`/saves/${id}/legacy/events/${encodeURIComponent(key!)}`)});
export const useNpcLegacy=(id:string,npc:string)=>useQuery({queryKey:careerKey(id,"legacy-npc",npc),staleTime:STALE,
  queryFn:()=>get<NpcHistory>(`/saves/${id}/legacy/npcs/${npc}`)});
export const useBeginSeason=(id:string,onSuccess?:()=>void)=>useSaveMutation(id,(season:number)=>send<{acknowledged:boolean}>("POST",`/saves/${id}/legacy/seasons/${season}/begin`,{confirmation:"BEGIN SEASON"}),onSuccess);

// ---------------------------------------------------------------- A6.5 identity + live matches
export const useCareerProfile = (saveId: string) => useQuery({ queryKey: careerKey(saveId, "profile"), queryFn: () => get<CareerProfile>(`/saves/${saveId}/profile`), staleTime: STALE });
export const useSetCareerProfile = (saveId: string) => {
  const client = useQueryClient();
  return useMutation({ mutationFn: (body: { dateOfBirth: string; homeLocality?: string }) => apiFetchJson<CareerProfile>(`${BASE}/saves/${saveId}/profile`, {
    method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    onSettled: async () => { await client.invalidateQueries({ queryKey: ["career", saveId] }); } });
};
/** Choose a home area once (saves that never picked one play out of Ayrshire until then). */
export const useChooseHome = (saveId: string) => {
  const client = useQueryClient();
  return useMutation({ mutationFn: (homeLocality: string) => apiFetchJson<CareerProfile>(`${BASE}/saves/${saveId}/profile/home`, {
    method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ homeLocality }) }),
    onSettled: async () => { await client.invalidateQueries({ queryKey: ["career", saveId] }); } });
};
/** Existing session for a match, or null (404 = none yet). Never creates one. */
export const useLiveSession = (saveId: string, matchId: string | null | undefined) => useQuery({
  queryKey: careerKey(saveId, "live", matchId ?? "none"), enabled: !!matchId, staleTime: 2_000, retry: false,
  queryFn: async () => { try { return await get<LiveSession | null>(`/saves/${saveId}/matches/${matchId}/session?ifExists=1`); } catch (e) { if (errorStatus(e) === 404) return null; throw e; } },
});
export const liveApi = {
  open: (saveId: string, matchId: string) => send<LiveSession>("POST", `/saves/${saveId}/matches/${matchId}/session`, {}),
  read: (saveId: string, matchId: string) => get<LiveSession>(`/saves/${saveId}/matches/${matchId}/session`),
  bull: (saveId: string, matchId: string, body: { throw: "INNER" | "OUTER" | "MISS"; expectedRevision: number }) => send<LiveSession>("POST", `/saves/${saveId}/matches/${matchId}/session/bull`, body),
  darts: (saveId: string, matchId: string, body: { darts: LiveDart[]; expectedRevision: number }) => apiFetchJson<LiveSession>(`${BASE}/saves/${saveId}/matches/${matchId}/session/darts`, {
    method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
};
