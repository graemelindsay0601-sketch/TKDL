/**
 * A6 Career screen tests. Pages are loaded through Vite's SSR module loader (real
 * aliases, real components) and rendered to static markup with a React Query cache
 * pre-seeded from TEST-ONLY fixtures shaped like the real A1–A5 DTOs. Assertions are
 * about meaning (which facts/actions appear), never pixels.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {mkdirSync,writeFileSync,readFileSync,existsSync,readdirSync} from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { legacy as projectLegacy, review as projectReview, zero } from "../../../../api-server/src/career/legacy/model.ts";
import type { Evidence } from "../../../../api-server/src/career/legacy/types.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createServer, type ViteDevServer } from "vite";
import { event, eventDetail, finance, human, overview, pathway, rankingMeta, row, save, SAVE_ID, sporting } from "./career-fixtures.ts";
import { FOCUSES, type GoalsView } from "../../../../api-server/src/career/goals/types.ts";
import { recognitionModel } from "../../../../api-server/src/career/recognition/model.ts";
import type { RecognitionView } from "../../../../api-server/src/career/recognition/types.ts";
import type { LifeView, Story } from "../../../../api-server/src/career/life/types.ts";
import {ORGANISATIONS,CIRCUIT_CONTENT,COUNTRY_CONTENT,REGIONS,CITIES,VENUE_CONTENT,VENUE_FAMILIES,TROPHIES,GUIDE,ALMANAC,SEASON_RHYTHM,PRESTIGE_CLASSES,venueContent} from "../../../../api-server/src/career/content/world.ts";
import {BRANDS} from "../../../../api-server/src/career/content/brands.ts";
import {identity} from "../../../../api-server/src/career/content/events.ts";
import {assessCapability} from "../../../../api-server/src/career/calendar/formats.ts";
import {catalogueFor} from "../../../../api-server/src/career/calendar/catalogue.ts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
let vite: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let M: Record<string, any> = {};
before(async () => {
  vite = await createServer({ root: ROOT, configFile: path.join(ROOT, "vite.config.ts"), logLevel: "error", appType: "custom",
    plugins:process.env.A9_BROWSER_DIR?[{name:"a9-test-only-auth",enforce:"pre",transform(_code,id){
      if(id.endsWith("/src/context/auth.tsx"))return `export function useAuth(){return {user:{id:1,playerId:1,username:"fixture",playerName:"Fixture Player",isAdmin:false,coins:250,avatar:null},loading:false,login:async()=>({ok:true}),logout:async()=>{},refresh:async()=>{}}} export function useCurrentPlayer(){return {playerId:1,playerName:"Fixture Player"}} export function AuthProvider({children}){return children}`;
    }}]:[],
    optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
  const load = (p: string) => vite.ssrLoadModule(p);
   const [saves, home, rankings, qschool, finances, eventPage, history, shell, api, wouter, fetchMod, relationships, goals, recognition, life] = await Promise.all([
    load("/src/features/career/pages/saves.tsx"), load("/src/features/career/pages/home.tsx"), load("/src/features/career/pages/rankings.tsx"),
    load("/src/features/career/pages/q-school.tsx"), load("/src/features/career/pages/finances.tsx"), load("/src/features/career/pages/event.tsx"),
     load("/src/features/career/pages/history.tsx"), load("/src/features/career/shell.tsx"), load("/src/features/career/api.ts"), load("wouter"), load("/src/lib/api-fetch.ts"), load("/src/features/career/pages/relationships.tsx"), load("/src/features/career/pages/goals.tsx"), load("/src/features/career/pages/recognition.tsx"),load("/src/features/career/pages/life.tsx")]);
   M = { ...saves, ...home, ...rankings, ...qschool, ...finances, ...eventPage, ...history, ...shell, ...api, ...relationships, ...goals, ...recognition,...life,...(await load("/src/features/career/pages/legacy.tsx")),...(await load("/src/features/career/pages/world.tsx")),...(await load("/src/features/career/pages/tournament.tsx")),...(await load("/src/features/career/pages/my-career.tsx")),...(await load("/src/features/career/pages/world-hub.tsx")),...(await load("/src/features/career/identity.tsx")),...(await load("/src/features/career/manager.tsx")),...(await load("/src/features/career/money-matches.tsx")),...(await load("/src/features/career/team-nights.tsx")),...(await load("/src/features/career/hosting.tsx")),...(await load("/src/features/career/pages/streaming.tsx")),...(await load("/src/features/career/road-trips.tsx")),...(await load("/src/features/career/pages/cam-league.tsx")),...(await load("/src/features/career/pro-am.tsx")), Router: wouter.Router, ApiRequestError: fetchMod.ApiRequestError };
   Object.assign(M,await load("/src/features/career/components.tsx"),await load("/src/features/career/guidance.tsx"),await load("/src/features/career/pages/map.tsx"),await load("/src/features/career/pages/nights.tsx"));
  Object.assign(M, await load("/src/features/career/continue-career.tsx"));
  if(process.env.A9_BROWSER_DIR){
    Object.assign(M,await load("/src/components/layout.tsx"),await load("/src/features/career/pages/calendar.tsx"));
    M.ordinary={};
    for(const [name,page] of [["hub","dashboard"],["standings","leaderboard"],["practice","practice"],["account","account"],["classic","tour"],["login","login"]]){
      M.ordinary[name]=(await load(`/src/pages/${page}.tsx`)).default;
    }
    M.TooltipProvider=(await load("/src/components/ui/tooltip.tsx")).TooltipProvider;
  }
});
after(async () => { await vite?.close(); });

const key = (...rest: unknown[]) => ["career", SAVE_ID, ...rest];
function render(el: ReactElement, seed: [unknown[], unknown][], at = `/career/${SAVE_ID}`, errors: [unknown[], unknown][] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: Infinity } } });
  for (const [k, v] of seed) client.setQueryData(k, v);
  for (const [k, e] of errors) client.getQueryCache().build(client, { queryKey: k }).setState({ status: "error", error: e as Error, fetchStatus: "idle" });
  try{return renderToStaticMarkup(h(QueryClientProvider, { client }, h(M.Router, { ssrPath: at.split("?")[0],ssrSearch:at.includes("?")?at.slice(at.indexOf("?")):"" }, el)));}
  finally{client.clear();}
}
/** Optional browser evidence uses only seeded TEST fixtures and actual components. */
function browserScene(name:string,html:string) {
  if(process.env.A9_BROWSER_DIR){
    const out=process.env.A9_BROWSER_DIR;mkdirSync(out,{recursive:true});
    const assets=process.env.A83_CSS_DIR??"/tmp/tkdl-a9-styles/assets";
    const css=readdirSync(assets).filter(f=>f.endsWith(".css")).map(f=>readFileSync(path.join(assets,f),"utf8")).join("\n")+
      readFileSync(path.join(ROOT,"src/features/career/career.css"),"utf8");
    const markup=render(h(M.TooltipProvider,null,name==="login"?h("div",{style:{height:"100%"},dangerouslySetInnerHTML:{__html:html}}):
      h(M.Layout,null,h("div",{dangerouslySetInnerHTML:{__html:html}}))),[],name==="login"?"/login":["hub","standings","practice","account","classic"].includes(name)?name==="hub"?"/":name==="standings"?"/leaderboard":`/${name}`:`/career/${SAVE_ID}/${name}`);
    writeFileSync(path.join(out,`${name}.html`),`<!doctype html><html class="dark"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>A9 fixture: ${name}</title><style>${css}</style><body><div id="root">${markup}</div></body></html>`);
  }
  if(!process.env.A83_BROWSER_DIR)return;
  const out=process.env.A83_BROWSER_DIR;mkdirSync(out,{recursive:true});
  const assets=process.env.A83_CSS_DIR??path.join(ROOT,"dist/public/assets");
  const files=existsSync(assets)?readdirSync(assets).filter(f=>f.endsWith(".css")):[];
  const css=(files.length?files.map(f=>readFileSync(path.join(assets,f),"utf8")).join("\n"):"")+readFileSync(path.join(ROOT,"src/features/career/career.css"),"utf8");
  writeFileSync(path.join(out,`${name}.html`),`<!doctype html><html class="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><title>A8.3 test fixture: ${name}</title><style>${css}</style><body style="background:#080c14;color:#e7edf5;margin:0"><div style="max-width:1180px;margin:auto;padding:16px">${html}</div></body></html>`);
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
const ctx = (s = save(), ov = overview()) => ({ save: s, overview: ov, retired: s.status === "RETIRED" });
// A8.2 presentation fixtures only; authoritative group/live/settlement tests live in the API suite.
function tournamentFixture(champion=false) {
  const entrant=(key:string,name:string)=>({key,name,nickname:null,nationality:"Scotland",ranking:null,titles:0,badges:[],
    source:"HUMAN_ENTRY",status:"LOCKED",seed:null,sponsors:[],shirt:{primaryColour:"#20334A",secondaryColour:"#FFFFFF",accentColour:"#C8A050"}});
  return {saveId:SAVE_ID,event:{id:"event",name:champion?"The Palace World Championship":"Community Open",level:champion?5:1,
    // The real server read carries the event's key: E2 resolves the award from it, never from the name.
    definitionKey:champion?"world-darts-championship":"community-open",circuit:champion?"WORLD_CHAMPIONSHIP":"GRASSROOTS",classification:champion?"RANKING":"RANKING",
    season:1,startDay:1,endDay:1,venue:null,venueFallback:{city:"London",country:"England"},drawLocked:true,fieldLocked:true,
    format:{inRule:"STRAIGHT",scoringUnit:champion?"SETS":"LEGS",legsPerSet:5},executable:true,
    trophy:champion?{name:"The Sovereign Trophy"}:null,qualificationOutputs:[],qSchool:null},
    phase:champion?"CHAMPION":"MATCH_READY",presentation:{mode:"QUICK",reducedMotion:true},
    depth:{arrival:false,drawReveal:false,walkOn:false,fullCeremony:false,animate:false,skippable:true,sportingEffects:false},
    field:[entrant("HUMAN","Fixture Player"),entrant("npc","Fixture Opponent")],routes:[],groups:[],opponents:[],
    matches:champion?[]:[{id:"match",stage_key:"main",round:1,slot:1,best_of:3,scheduled_day:1,a_key:"HUMAN",b_key:"npc",status:"AWAITING_HUMAN"}],
    nextMatchId:champion?null:"match",session:null,latestMatch:null,humanResult:champion?{wins:7,losses:0,matches_played:7}:null,
    results:[],groupBull:null,championKey:champion?"HUMAN":null,position:champion?1:null,
    money:{paid:champion,securedPence:0,prize:champion?{cash_award_pence:200000,ranking_eligible_pence:200000}:null,ledger:[]},
    achievements:{groupWinner:false,tournamentChampion:champion},readOnly:false};
}
test("A8.2 floor hub is quick, factual and offers explicit concession/withdrawal rather than browser-loss penalties",()=>{
  const t=text(render(h(M.TournamentPage,{ctx:ctx(),eventId:"event"}),[[key("tournament","event"),tournamentFixture()]]));
  assert.match(t,/Grassroots Club & community darts/);assert.match(t,/Official draw locked/);assert.match(t,/Fixture Player vs Fixture Opponent/);
  assert.match(t,/Prepare match/);assert.match(t,/Concede this match/);assert.match(t,/Withdraw from tournament/);
  assert.match(t,/no sporting effects/);assert.doesNotMatch(t,/World Champion|Tournament Champion|Event arrival/);
});
test("A8.2 real Palace champion summary uses tall Sovereign silver trophy, settled A4 prize and recorded A3 statistics",()=>{
  const html=render(h(M.TournamentPage,{ctx:ctx(),eventId:"event"}),[[key("tournament","event"),tournamentFixture(true)]]);
  const t=text(html);
  assert.match(t,/World Champion · Sovereign Trophy/);assert.match(t,/7 wins · 0 losses · 7 played matches/);
  assert.match(t,/Prize settled: £2,000/);assert.match(t,/Ranking-eligible money: £2,000/);
  assert.match(html,/data-award="PHYSICAL_TROPHY"[^>]*data-design="sovereign"/,"E2 Sovereign (the tall silver sculpture, not a crown)");assert.doesNotMatch(html,/lucide-crown/);
});
test("A8.2 Home resume opens the saved tournament and explicitly preserves participation",()=>{
  const html=render(h(M.TournamentResume,{saveId:SAVE_ID}),[[key("tournaments"),{tournaments:[{eventId:"event",name:"Saved Vault Nights",level:3}]}]]);
  assert.match(text(html),/Resume Saved Vault Nights/);assert.match(text(html),/Leaving a screen never withdraws you/);
  assert.match(html,new RegExp(`/career/${SAVE_ID}/tournaments/event`));
});
const lifeFixture=():LifeView=>({careerSaveId:SAVE_ID,retired:false,profile:{
  persona:{label:"Reserved",primary:"RESERVED",secondary:null,description:"Actual choices; no sporting modifier."},
  awareness:"Major darts star",reception:"Positive",draw:"Strong",
  commercial:{demand:"Strong sporting demand",activity:"Choosing quiet off-board life",description:"Optional work; not a prize reward."}},
  news:[],threads:[],moments:[],opportunities:[],history:[],commitments:[],relationshipTones:[],
  merchandise:{demand:"Strong sporting demand",incomePence:0,agreement:null,royaltyPence:null,offerRoyaltyPence:7500,canOptIn:true,canStop:false},
  commercialIncomePence:0,clubInvitationProgress:{nextInvitation:"LOCAL_SPOTLIGHT",status:"IN_PROGRESS",appearances:0,wins:0,targetAppearances:3,targetWins:null},
  notes:["Persona and sporting recognition remain separate."]});
test("A7.5 profile preserves reserved sporting fame and separates awareness/reception/draw/commercial activity",()=>{
  const d=lifeFixture(),html=render(h(M.LifePage,{ctx:ctx()}),[[key("life"),d]]),t=text(html);
  for(const label of ["Reserved","Major darts star","Positive","Strong","Choosing quiet off-board life","Narrative relationship tone"])assert.ok(t.includes(label),label);
  assert.doesNotMatch(t,/Follower count|Spend reputation|Upgrade ability/);
  assert.match(html,/News &amp; Story Threads/);
});
test("A7.5 actual moment choices render four contextual answers, never sliders or editable numerical rewards",()=>{
  const d=lifeFixture();d.moments=[{id:"moment",storyId:"moment",title:"The Palace",kind:"DIALOGUE",prompt:"What would you say?",steps:["Actual world draw"],thread:"palace",statementFamily:"palace",
    choices:[{id:"PROFESSIONAL",text:"Take it match by match."},{id:"RESERVED",text:"Let the darts do the talking."},{id:"CONFIDENT",text:"I can compete here."},{id:"FIERY",text:"I am here to make this difficult."}]}];
  const html=render(h(M.LifePage,{ctx:ctx()}),[[key("life"),d]]),t=text(html);
  for(const c of d.moments[0].choices)assert.ok(t.includes(c.text));
  assert.doesNotMatch(html,/<input|type="range"/);assert.match(t,/Actual world draw/);
});
test("A7.5 opportunities preview the agreed fee/day, honest conflicts, optional decline and royalty terms",()=>{
  const d=lifeFixture();d.opportunities=[{id:"opp",family:"EXHIBITION",title:"Darts exhibition",description:"One agreed full-day commitment",season:1,day:22,feePence:7500,contractId:null,compatibility:"Reserved presentation welcomed",conflicts:["County Final"],canAccept:false}];
  const html=render(h(M.LifePage,{ctx:ctx(),initialTab:"Opportunities"}),[[key("life"),d]]),t=text(html);
  assert.match(t,/day 22.*£75/);assert.match(t,/Calendar conflict: County Final/);assert.match(t,/Decline/);
  assert.match(html,/disabled=""[^>]*>Accept commitment/);assert.match(t,/Royalty terms: £75/);
  assert.match(t,/never prize earnings or a separate wallet|no past royalties are invented/);
});
test("A7.5 retired history stays readable without new decision/acceptance/merchandise actions",()=>{
  const d=lifeFixture();d.retired=true;d.merchandise.canOptIn=false;d.merchandise.canStop=false;
  d.history=[{id:"old",kind:"DIALOGUE",choice:"RESERVED",season:1,week:4,data:{}}];
  const t=text(render(h(M.LifePage,{ctx:ctx(save({status:"RETIRED"})),initialTab:"History"}),[[key("life"),d]]));
  assert.match(t,/Retired Career/);assert.match(t,/S1 W4.*reserved/);assert.doesNotMatch(t,/Accept commitment|Stop future merchandise royalties/);
});
test("A7.5 public world news and thread callbacks retain factual sources and real earlier statement links",()=>{
  const d=lifeFixture(),story:Story={id:"story",kind:"world-title",scope:"WORLD",significance:"NEWS",title:"Public opponent wins",body:"A recorded major result.",season:2,week:5,day:29,date:null,eventId:"event",
    thread:"world:npc",sourceIds:["result:event:npc"],callbacks:[{text:"You previously said: let the darts do the talking.",sourceIds:["decision:actual"]}]};
  d.news=[story];d.threads=[{id:story.thread,title:"A public darts Career",stories:[story]}];
  for(const initialTab of ["News","Story Threads"]) {
    const t=text(render(h(M.StoriesPage,{ctx:ctx(),initialTab}),[[key("life"),d]]));
    assert.match(t,/Public opponent wins/);assert.match(t,/You previously said/);assert.match(t,/decision:actual/);assert.match(t,/result:event:npc/);
  }
});
test("A7.5 public NPC identity exposes only presentation and sporting standing, with separate recognition link",()=>{
  const data={careerSaveId:SAVE_ID,id:"npc",name:"Public Opponent",retired:false,personality:{primary:"FIERY",secondary:"INTENSE"},standing:"Professional contender",publicDraw:"Strong",notes:"No hidden sporting attributes."};
  const html=render(h(M.NpcLifePage,{ctx:ctx(),npcId:"npc"}),[[key("life","npc","npc"),data]]);
  assert.match(text(html),/Public Opponent.*Professional contender.*fiery \/ intense/);assert.match(html,/recognition\/npcs\/npc/);
  assert.doesNotMatch(html,/currentAbility|potential|bankAccount|followerCount/);
});
const homeSeed = (s: ReturnType<typeof save>, events: ReturnType<typeof event>[], sp = sporting("UNRANKED_AMATEUR"), fin = finance()): [unknown[], unknown][] => [
  [key("sporting"), sp], [key("finance"), fin], [key("history", { participant: "HUMAN" }), []],
  [key("tournaments"),{tournaments:[]}],[key("legacy-summary"),{pendingReview:null,recentReviews:[]}],
  [key("calendar", { scope: "RELEVANT", fromWeek: Math.max(1,s.currentWeek-2), toWeek: Math.min(52, s.currentWeek + 8) }), { overview: overview({ week: s.currentWeek }), season: 1, scope: "WORLD", events }],
];

const goalsFixture=():GoalsView=>({careerSaveId:SAVE_ID,focus:"OPEN_SCHEDULE",focusOptions:Object.entries(FOCUSES).map(([value,d])=>({value:value as GoalsView["focus"],...d})),
  activeLimit:5,retired:false,mainGoalId:null,nearTermEventId:null,goals:[],options:[{definition:{type:"WIN_TITLE"},label:"Win a Career title"}],
  context:{currentRank:null,holdsCard:false,earningsPence:0},opportunities:[]});
const recognitionFixture=(elite=false):RecognitionView=>({careerSaveId:SAVE_ID,subject:{kind:"HUMAN",id:"HUMAN",name:"Your Career",retired:false},relationships:[],
  ...recognitionModel({appearances:[],qualifications:[],cards:[],rankings:[],results:elite ? Array.from({length:4},(_,i)=>({
    fact:{id:`title-${i}`,source:"A3 event result",label:`National amateur title ${i+1}`,season:1,day:7,week:1,date:"2026-01-07",age:20,eventId:`event-${i}`},
    circuit:"NATIONAL_AMATEUR",classification:"RANKING",tier:"STANDARD",international:false,champion:true,stageReached:"CHAMPION"})) : []})});
test("A7.4 Recognition: elite amateur standing, independent contexts, factual evidence/history and no meters/scores",()=>{
  const data=recognitionFixture(true),html=render(h(M.RecognitionPage,{ctx:ctx()}),[[key("recognition"),data]]),t=text(html);
  for(const s of ["Elite amateur","Local","Amateur","Professional","Major / Stage","International","Why you're recognised","National amateur title","2026-01-07","Age 20","Event result","Recent recognition milestones"])assert.ok(t.includes(s),s);
  assert.doesNotMatch(t,/\bA[1-9](\.\d)?\b/,"internal authority labels are not shown to players");
  assert.match(t,/turning professional is up to you/);assert.match(t,/Focus and personal goals do not grant recognition/);
  assert.ok(html.includes(`/career/${SAVE_ID}/events/event-0`));
  assert.doesNotMatch(html,/<progress|role="progressbar"|\d+\/100/);
  assert.doesNotMatch(t,/reputation points|XP|potential|current ability|level up|fame currency/i);
});
test("A7.4 empty and retired Recognition remain meaningful, readable and without mutation controls",()=>{
  const data=recognitionFixture(),empty=text(render(h(M.RecognitionPage,{ctx:ctx()}),[[key("recognition"),data]]));
  assert.match(empty,/Building a sporting record/);assert.match(empty,/Nothing here yet/);assert.match(empty,/No dated recognition milestones/);
  data.subject.retired=true;
  const retired=text(render(h(M.RecognitionPage,{ctx:ctx(save({status:"RETIRED"}))}),[[key("recognition"),data]]));
  assert.match(retired,/Retired Career/);assert.match(retired,/creates no further progression/);assert.doesNotMatch(retired,/Enter event|Select goal|Spend|Upgrade/);
});
test("A7.4 Hub summary limits badges to strongest contexts and history renders only sourced milestone dates",()=>{
  const data=recognitionFixture(true),summary=render(h(M.RecognitionSummary,{saveId:SAVE_ID}),[[key("recognition"),data]]);
  assert.match(text(summary),/Career standing.*Elite amateur/);assert.ok(summary.includes(`/career/${SAVE_ID}/recognition`));
  assert.doesNotMatch(text(summary),/Professional ·|Major \/ Stage ·|International ·/);
  const history=text(render(h(M.RecognitionTimeline,{saveId:SAVE_ID}),[[key("recognition"),data]]));
  assert.match(history,/Recognition threshold history/);assert.match(history,/Amateur recognition — Elite/);assert.match(history,/2026-01-07/);
  const home=text(render(h(M.MyCareerPage,{ctx:ctx()}),[...homeSeed(save(),[]),[key("recognition"),data]]));
  assert.match(home,/Career standing.*Elite amateur/);
});
test("A7.4 on-demand NPC Recognition and relationship links expose public sporting evidence only",()=>{
  const data=recognitionFixture(true);data.subject={kind:"NPC",id:"public-npc",name:"Public Opponent",retired:true};
  const html=render(h(M.RecognitionPage,{ctx:ctx(),npcId:"public-npc"}),[[key("recognition","npc","public-npc"),data]]);
  assert.match(text(html),/Public opponent recognition/);assert.match(text(html),/Public Opponent/);assert.match(text(html),/Retired player/);
  assert.ok(html.includes(`/career/${SAVE_ID}/relationships`));assert.doesNotMatch(text(html),/potential|ability|development score/i);
});
test("A7.4 loading/error and week-precision milestones never imply an exact sporting date",()=>{
  assert.match(text(render(h(M.RecognitionPage,{ctx:ctx()}),[])),/Reading sporting recognition/);
  assert.match(text(render(h(M.RecognitionPage,{ctx:ctx()}),[],undefined,[[key("recognition"),new Error("Recognition unavailable")]])),/Recognition unavailable/);
  const data=recognitionFixture(true);
  data.milestones[0]={...data.milestones[0],precision:"WEEK",week:3,day:null,date:null,age:null};
  const t=text(render(h(M.RecognitionTimeline,{saveId:SAVE_ID}),[[key("recognition"),data]]));
  assert.match(t,/S1 · W3/);assert.doesNotMatch(t,/2026-01-07|Age 20/);
});
test("A7.3 optional focus/goals render guidance, an unrestricted calendar link, contextual choices and empty state",()=>{
  const data=goalsFixture();
  const html=render(h(M.GoalsPage,{ctx:ctx()}),[[key("goals"),data]]);
  const t=text(html);
  assert.match(t,/focus changes recommendations only/);assert.match(t,/every eligible route stays open/);
  for (const f of Object.values(FOCUSES)) assert.ok(t.includes(f.label));
  assert.match(t,/No active goals/);assert.match(t,/No matching upcoming opportunity/);assert.match(t,/Select goal/);
  assert.ok(html.includes(`/career/${SAVE_ID}/calendar`));assert.match(t,/no penalty/i);
});
test("A7.3 recommendations retain exact costs, eligibility blockers and event links; completions show evidence/date/age",()=>{
  const data=goalsFixture();data.focus="PRIZE_MONEY";data.context.currentRank=81;
  data.opportunities=[{id:"event-1",name:"Regional Open",season:1,startDay:7,circuit:"REGIONAL",classification:"RANKING",tier:"LOCAL",status:"REGISTRATION_OPEN",
    eligible:true,canEnter:false,denials:["INSUFFICIENT_FUNDS"],relationship:"NONE",majorRoute:false,firstPrizePence:1000000,estimatedCostPence:10000,
    registration:{opensWeek:1,closesWeek:1},reason:"Published first prize and estimated costs; winning and profit are not guaranteed"}];
  data.goals=[{id:"goal-1",definition:{type:"WIN_TITLE"},label:"Win a Career title",status:"COMPLETED",created:{season:1,week:1},
    progress:{current:1,target:1,unit:"achievement",note:null},completion:{id:"result:one",source:"A3 event result",label:"Regional Open",season:1,day:7,week:1,date:"2026-01-07",age:20,eventId:"event-1"}}];
  const html=render(h(M.GoalsPage,{ctx:ctx()}),[[key("goals"),data]]),t=text(html);
  // Eligibility blockers are shown in plain language, never as raw server codes.
  assert.match(t,/Cannot afford/);assert.doesNotMatch(t,/INSUFFICIENT_FUNDS/);assert.match(t,/not guaranteed/);assert.match(t,/10,000/);assert.match(t,/£100 estimated Career cost/);
  assert.match(t,/World ranking #81/);assert.match(t,/2026-01-07/);assert.match(t,/Age 20/);assert.match(t,/A3 event result/);
  assert.ok(html.includes(`/career/${SAVE_ID}/events/event-1`));
  assert.doesNotMatch(t,/XP awarded|skill points|loot|level up/i);
});
test("A7.3 retired Careers retain readable goals/focus but no new-goal or abandon actions; Home has a compact summary",()=>{
  const data=goalsFixture();data.retired=true;data.mainGoalId="pending";
  data.goals=[{id:"pending",definition:{type:"WIN_TITLE"},label:"Win a Career title",status:"ACTIVE",created:{season:1,week:1},
    progress:{current:0,target:1,unit:"achievement",note:"Career retired; no further sporting progress."},completion:null,evidence:null}];
  const html=render(h(M.GoalsPage,{ctx:ctx(save({status:"RETIRED"}))}),[[key("goals"),data]]),t=text(html);
  assert.match(t,/Retired Career/);assert.match(t,/no further sporting progress/);
  assert.doesNotMatch(t,/Select goal|Abandon without penalty/);assert.match(html,/<select[^>]*disabled/);
  const summary=text(render(h(M.GoalsSummary,{saveId:SAVE_ID}),[[key("goals"),data]]));
  assert.match(summary,/Open Career/);assert.match(summary,/Main ambition/);assert.match(summary,/Win a Career title/);assert.match(summary,/Manage/);
});

test("A7.2 relationships render factual retired identity, H2H, cohorts, meetings, world context and no gameplay effects",()=>{
  const player={id:"fictional",name:"Fictional Opponent",nationality:"GBR",homeRegion:"Ayrshire",age:65,startingAge:20,createdSeason:1,retiredSeason:8,status:"RETIRED",worldRanking:null};
  const meeting={id:"m1",opponentId:player.id,eventId:"event-one",name:"Fictional Final",season:2,day:7,date:"2027-01-06",round:4,stage:"MAIN",won:true,final:true,major:true,qualification:false,legsHuman:6,legsNpc:3,setsHuman:null,setsNpc:null,humanAge:21};
  const opponent={player,labels:["Career Rival","Q-School Class"],evidence:["Repeated competitive meetings."],meetings:6,humanWins:4,npcWins:2,winPercentage:66.67,eventCount:6,seasonCount:2,finals:1,majorMeetings:1,qualificationMeetings:0,firstMeeting:meeting,latestMeeting:meeting,history:[meeting],cohorts:[{opponentId:player.id,kind:"Q-School Class",season:1,session:"q-school-first-uk",name:"UK first session"}]};
  const data={careerSaveId:SAVE_ID,opponents:[opponent],world:{players:[player],active:0,retired:1,newEntrants:0,youngPlayers:0,youngAgeMaximum:23}};
  const html=render(h(M.RelationshipsPage,{ctx:ctx(save({status:"RETIRED"}))}),[[key("relationships"),data]]);
  const t=text(html);
  for (const s of ["Fictional Opponent","H2H 4–2","HEAD TO HEAD","4–2","66.67% wins","Career Rival","Q-School Class","Retired (season 8)","No current World Ranking","Legs 6–3","Fictional Final","never through scoring, rankings or rewards","Career generations"]) assert.ok(t.includes(s),s);
  assert.ok(html.includes(`/career/${SAVE_ID}/events/event-one`));
  assert.ok(!/Rivalry Score|Potential|Current ability/.test(t));
  const cohortOnly={...opponent,labels:["Q-School Class"],evidence:["Shared played cohort."],meetings:0,humanWins:0,npcWins:0,winPercentage:null,eventCount:0,seasonCount:0,finals:0,majorMeetings:0,qualificationMeetings:0,firstMeeting:null,latestMeeting:null,history:[]};
  const cohortText=text(render(h(M.RelationshipsPage,{ctx:ctx(save())}),[[key("relationships"),{...data,opponents:[cohortOnly]}]]));
  assert.ok(cohortText.includes("No played meetings yet"));
  assert.ok(!cohortText.includes("0–0"));
  const empty=text(render(h(M.RelationshipsPage,{ctx:ctx()}),[[key("relationships"),{...data,opponents:[],world:{...data.world,players:[]}}]]));
  assert.ok(empty.includes("No opponent history here yet"));
});

// ---------------------------------------------------------------- saves
test("save selection: three slots, empty slot, archive and lifecycle actions", () => {
  const list = { slots: [{ slotNumber: 1, career: save({ careerName: "Progressed", professionalRanking: 42, hasTourCard: true, sponsor: "Ochre Darts Co." }) },
    { slotNumber: 2, career: save({ id: "22222222-2222-4222-8222-222222222222", slotNumber: 2, careerName: "Fresh" }) }, { slotNumber: 3, career: null }],
    archived: [save({ id: "33333333-3333-4333-8333-333333333333", careerName: "Old Career", status: "RETIRED", retiredAt: "2026-10-04", slotNumber: 3 })] };
  const t = text(render(h(M.SavesPage), [[["career", "saves"], list]], "/career"));
  for (const s of ["Slot 1", "Slot 2", "Slot 3", "Empty slot", "New Career", "Progressed", "42nd", "Ochre Darts Co.", "Unranked", "Self-funded", "Old Career", "View record", "Retired archive"]) assert.ok(t.includes(s), s);
  assert.equal((t.match(/Continue/g) ?? []).length, 2, "Continue on each active slot only");
  for (const s of ["Restart", "Retire", "Delete"]) assert.ok(t.includes(s), s);
  assert.ok(t.includes("Classic Tour / Trophy Hunt"), "Career is presented as separate from Classic Tour");
});

test("save selection: feature-gated 404 shows an honest unavailable state", () => {
  const t = text(render(h(M.SavesPage), [], "/career", [[["career", "saves"], new M.ApiRequestError("Career not available", 404, "/api/career/saves")]]));
  assert.ok(t.includes("Career is not available yet"), t.slice(0, 600));
});

// ---------------------------------------------------------------- home
test("Career Home, new amateur: unranked, no Tour Card, self-funded, affordable Enter", () => {
  const s = save();
  const t = text(render(h(M.HomePage, { ctx: ctx(s), mode: "details" }), homeSeed(s, [event({ name: "Newcastle Friday Night 501" })])));
  for (const x of ["Next Up","Newcastle Friday Night 501", "Enter · £65", "Unranked", "No Tour Card", "Self-funded", "£250", "No entered commitments", "No results yet"]) assert.ok(t.includes(x), x);
});

test("Career Home: unaffordable next event says Cannot afford and offers no Enter", () => {
  const s = save();
  const e = event({ name: "Vault Qualifier", human: human({ canEnter: false, denials: ["INSUFFICIENT_FUNDS"] }), finance: { affordable: false, estimatedPlayerCostPence: 69000 } });
  const html = render(h(M.HomePage, { ctx: ctx(s), mode: "details" }), homeSeed(s, [e]));
  assert.ok(text(html).includes("Cannot afford"));
  assert.ok(!/>\s*Enter/.test(html), "no Enter button");
});

test("Career Home, ranked professional with sponsor and a pending match: real figures and the live Play match action (A6.5)", () => {
  const s = save({ currentWeek: 12, professionalRanking: 42, hasTourCard: true });
  const live = event({ name: "Pro Circuit Championship 9", status: "IN_PROGRESS", dates: { startWeek: 12, startDay: 79 }, human: human({ relationship: "PLAYING", canEnter: false }) });
  const seed = homeSeed(s, [live], sporting("RANKED_PRO"), finance({ balancePence: 1469000, sponsor: { contractId: "c", sponsorKey: "ochre", displayName: "Ochre Darts Co.", tier: "REGIONAL", endSeason: 1, endWeek: 52 } }));
  const calendarIndex=seed.findIndex(([k])=>k[2]==="calendar");
  seed[calendarIndex] = [seed[calendarIndex][0], { overview: overview({ week: 12, pendingHumanMatches: [{ matchId: "m1", eventId: live.id }] }), season: 1, scope: "WORLD", events: [live] }];
  seed.push([key("event", live.id), eventDetail(live, { human: { nextMatch: { id: "m1", stage: "main", round: 1, roundName: "LAST_128", slot: 31, bestOf: 11, scheduledDay: 79,
    a: { key: "HUMAN", name: "You" }, b: { key: "npc", name: "Arno Auenberg" }, status: "AWAITING_HUMAN", winnerKey: null, legs: null, firstThrow: null, firstThrowMethod: "BULL_UP", resultSource: null, summary: null }, result: null } })]);
  const html = render(h(M.HomePage, { ctx: ctx(s, overview({ week: 12, pendingHumanMatches: [{ matchId: "m1", eventId: live.id }] })), mode: "details" }), seed);
  const t = text(html);
  for (const x of ["42nd", "£14,690", "Active", "Ochre Darts Co.", "Your match is waiting", "Play match"]) assert.ok(t.includes(x), x);
  // Play match opens the same server-owned A6.5 session directly; never a client-reported result.
  assert.match(html, new RegExp(`href="/career/${SAVE_ID}/matches/m1/play"`), "Play match opens the live Career session directly");
  assert.ok(!t.includes("not connected yet"), "no stale A6 boundary copy");
});

test("retired Career Home is read-only: no next-event hero, no Enter, no Continue", () => {
  const s = save({ status: "RETIRED", retiredAt: "2026-10-04T05:39:45Z" });
  const html = render(h(M.HomePage, { ctx: ctx(s), mode: "details" }), homeSeed(s, [event()]));
  const t = text(html);
  assert.ok(t.includes("Career record")||t.includes("Career record".replace("record","Record")));assert.ok(t.includes("Retired"));
  assert.ok(!/>\s*Enter/.test(html));
  assert.ok(!t.includes("Open for entry"));
});

test("retired Career shell shows the read-only notice and no advance control", () => {
  const s = save({ status: "RETIRED", retiredAt: "2026-10-04" });
  const t = text(render(h(M.CareerShell, { saveId: SAVE_ID, children: () => h("p", null, "child") }),
    [[key("save"), s], [key("calendar", { scope: "WORLD", fromWeek: 1, toWeek: 1, view: "overview" }), { overview: overview(), season: 1, scope: "WORLD", events: [] }]]));
  assert.ok(t.includes("This Career is retired"));
  assert.ok(!t.includes("Continue"));
  assert.ok(t.includes("child"));
});

test("active Career header presents Continue Career when no match is waiting", () => {
  const html = render(h(M.CareerShell, { saveId: SAVE_ID, children: () => h("p", null, "child") }),
    [[key("save"), save()], [key("calendar", { scope: "WORLD", fromWeek: 1, toWeek: 1, view: "overview" }),
      { overview: overview(), season: 1, scope: "WORLD", events: [] }]]);
  assert.match(html, /Continue Career/);
  assert.match(html, /Play simulated weeks until your next important date/);
  assert.ok(html.includes(`/career/${SAVE_ID}`), "a direct route back to this save's Overview stays visible from Career pages");
  assert.ok(!text(html).includes("waiting — play it now"), "a normal active save should not look blocked");
});

test("Continue routes only to an activity the calendar actually stopped for", () => {
  const destination = M.continueDestination;
  assert.equal(destination(SAVE_ID, { reason: "STREAM_PENDING", detail: { day: 5 } }), `/career/${SAVE_ID}/streaming`);
  assert.equal(destination(SAVE_ID, { reason: "HUMAN_MATCH_PENDING", detail: { matchIds: ["match-1"] } }), `/career/${SAVE_ID}/matches/match-1/play`);
  assert.equal(destination(SAVE_ID, { reason: "MONEY_MATCH_PENDING", detail: { matchId: "money-1" } }), `/career/${SAVE_ID}/money-matches/money-1/play`);
  assert.equal(destination(SAVE_ID, { reason: "TARGET_REACHED" }), null, "progress after the weekly stream cap stays on Career");
  assert.equal(destination(SAVE_ID, { reason: "MONEY_MATCH_PENDING" }), null, "a missing money-match ID is surfaced instead of navigating to a broken route");
});

test("Career attention read state safely handles stored IDs and malformed browser data", () => {
  const decode = M.decodeCareerAttentionReadIds;
  assert.deepEqual([...decode(JSON.stringify(["news:1", "event:2", 3]))], ["news:1", "event:2"]);
  assert.deepEqual([...decode("not-json")], []);
  assert.deepEqual([...decode(null)], []);
});

// ---------------------------------------------------------------- rankings
test("Rankings default to Around Me, highlight the human and draw A5 cut lines", () => {
  const meta = rankingMeta();
  const rows = [30, 31, 32, 33, 42].map(p => p === 42 ? row(42, { participantKey: "HUMAN", kind: "HUMAN", name: null, nationality: null, movement: -3 }) : row(p, { movement: 2 }));
  const html = render(h(M.RankingsPage, { ctx: ctx() }), [[key("ranking-lists"), [meta]],
    [key("ranking", "pro-world", { view: "AROUND", participant: "HUMAN", radius: 6 }), { list: "pro-world", name: "World Ranking", view: "AROUND", published: meta.published, participant: { key: "HUMAN", position: 42 }, rows }],
    [key("ranking-history", "pro-world", "HUMAN", 12), { list: "pro-world", participantKey: "HUMAN", careerHigh: { position: 20, publicationIndex: 6 }, seasonHighs: [], snapshots: [] }]]);
  const t = text(html);
  assert.match(html, /aria-pressed="true"[^>]*>Around me/);
  assert.match(html, /data-me="true"/);
  assert.ok(t.includes("Top 32 cut"), "cut line after position 32");
  for (const x of ["42nd", "Top 32", "£3,000 behind", "Player 30"]) assert.ok(t.includes(x), x);
  assert.ok(!/ability|potential/i.test(t), "no hidden NPC attributes");
});

test("Rankings for an unranked player default to the top of the table", () => {
  const meta = rankingMeta({ human: { ranked: false, standing: null, careerHighPosition: null, seasonHighPosition: null, cutLines: [] } });
  const t = text(render(h(M.RankingsPage, { ctx: ctx() }), [[key("ranking-lists"), [meta]],
    [key("ranking", "pro-world", { view: "TOP", limit: 32 }), { list: "pro-world", name: "World Ranking", published: meta.published, participant: null, rows: [row(1), row(2)] }]]));
  assert.ok(t.includes("Unranked"));
  assert.ok(!t.includes("Around me"));
});

// ---------------------------------------------------------------- Q-School
test("Q-School shows pathways, standing vs card line and an unmistakable Tour Card result", () => {
  const uk = pathway({ finalStage: { days: 4, completed: 4, dayWinners: [{ day: 1, status: "COMPLETED", winner: "HUMAN" }] },
    participant: { firstStage: [{ day: 1, position: 1 }], finalStageEntry: { route: "EVENT_RESULT", detail: null }, wonDay: [1], orderOfMerit: { position: 10, contenderPosition: 0, points: 9, insideCardLine: true } },
    standings: [{ participantKey: "npc", position: 1, points: 16, bestDayFinish: 1, scoringDays: 4, name: "Callan Thistledown", dayWinner: true },
      { participantKey: "HUMAN", position: 10, points: 9, bestDayFinish: 1, scoringDays: 2, name: "You", dayWinner: true }],
    allocation: { allocatedWeek: 3, directCards: 4, unusedDirectCards: 0, orderOfMeritCards: 10, awards: [{ participantKey: "HUMAN", name: "You", route: "DIRECT", day: 1, orderOfMeritPosition: null, points: 9, cardId: "c" }] } });
  const eu = pathway({ pathway: "EUROPE", cardLine: { orderOfMeritCards: 6, valueAtLinePoints: 9 } });
  const t = text(render(h(M.QSchoolPage, { ctx: ctx() }), [[key("q-school", 1), { season: 1, participantKey: "HUMAN", tieBreaks: ["POINTS_DESC"], pathways: [uk, eu] }],
    [key("calendar", { scope: "WORLD", season: 1, circuit: "Q_SCHOOL" }), { overview: overview(), season: 1, scope: "WORLD", events: [] }]]));
  for (const x of ["UK & Ireland · yours", "Europe", "Tour Card won — Final Stage Day 1 winner", "Not a contender — card already won", "Callan Thistledown", "Day winner — card", "Order of Merit"]) assert.ok(t.includes(x), x);
});

test("Q-School before any participation: Not entered, outside-the-pathway facts only", () => {
  const t = text(render(h(M.QSchoolPage, { ctx: ctx() }), [[key("q-school", 1), { season: 1, participantKey: "HUMAN", tieBreaks: [], pathways: [pathway(), pathway({ pathway: "EUROPE" })] }],
    [key("calendar", { scope: "WORLD", season: 1, circuit: "Q_SCHOOL" }), { overview: overview(), season: 1, scope: "WORLD", events: [] }]]));
  assert.ok(t.includes("Not entered"));
  assert.ok(t.includes("No Final Stage results yet"));
  assert.ok(!t.includes("Tour Card result"));
});

// ---------------------------------------------------------------- finance
test("Finances: four separate headline figures, sponsor terms and no money-buying actions", () => {
  const terms = { sponsorKey: "ochre", displayName: "Ochre Darts Co.", tier: "REGIONAL", duration: { kind: "REMAINDER_OF_SEASON" }, signingBonusPence: 50000, eventPayment: null,
    coverage: [{ costTypes: ["ENTRY_FEE"], percent: 100, perEventCapPence: 5000, seasonCapPence: null, circuits: null }], performanceBonuses: [], renewalRequirement: null, retentionRequirement: null, presentation: { colour: "#c08a3e" } };
  const html = render(h(M.FinancesPage, { ctx: ctx() }), [
    [key("finance"), finance({ balancePence: 1469000, careerEarningsPence: 1200000, sponsorEarningsPence: 95000, careerExpensesPence: 351000 })],
    [key("sponsors"), { active: { id: "c", sponsorKey: "ochre", tier: "REGIONAL", terms, status: "ACTIVE", endReason: null, start: { season: 1, week: 2 }, end: { season: 1, week: 52 }, totals: { paidPence: 95000, coveredPence: 35000 } },
      offers: [{ id: "o1", sponsorKey: "iron", tier: "PROFESSIONAL", kind: "NEW", terms: { ...terms, displayName: "Ironflight" }, status: "OFFERED", statusReason: null, offered: { season: 1, week: 5 }, expires: { season: 1, week: 9 } }],
      history: { contracts: [], offers: [] } }],
    [key("calendar", { scope: "MY_SCHEDULE", season: 1 }), { overview: overview(), season: 1, scope: "MY_SCHEDULE", events: [] }],
    [key("ledger", 25, null), { entries: [{ id: "l1", category: "PRIZE", headline: "INCOME", amountPence: 150000, direction: "CREDIT", season: 1, week: 10, eventId: null, grossAmountPence: null, sponsorCoveredPence: 0, reason: "Prize money — Pro Circuit Championship 8", createdAt: "x" }], next: null }]]);
  const t = text(html);
  for (const x of ["Balance", "£14,690", "Career Earnings", "£12,000", "Sponsor Earnings", "£950", "Career Expenses", "£3,510", "Ochre Darts Co.", "Signing bonus £500", "Ironflight", "Accept", "Decline", "+£1,500"]) assert.ok(t.includes(x), x);
  assert.ok(!/coins?|buy|loan|debt|bet/i.test(t.replace(/Accept|Decline/g, "")), "no coin conversion, purchase, loan, debt or betting");
});

test("Finances: no sponsor and no offers are explicit empty states", () => {
  const t = text(render(h(M.FinancesPage, { ctx: ctx() }), [[key("finance"), finance()], [key("sponsors"), { active: null, offers: [], history: { contracts: [], offers: [] } }],
    [key("calendar", { scope: "MY_SCHEDULE", season: 1 }), { overview: overview(), season: 1, scope: "MY_SCHEDULE", events: [] }], [key("ledger", 25, null), { entries: [], next: null }]]));
  for (const x of ["Self-funded", "No offers right now", "No upcoming commitments", "No transactions on this page"]) assert.ok(t.includes(x), x);
});

// ---------------------------------------------------------------- event
test("unsupported pairs event is explicitly benched, with no Enter and no fabricated draw", () => {
  const wc = event({ name: "Pub Doubles", status: "CANCELLED", capability: { executable: false, code: "UNSUPPORTED_FORMAT", reasons: ["PAIRS"] },
    format: { sideSize: 2, scoringUnit: "LEGS", stages: [{ key: "main", kind: "KNOCKOUT", bestOfByRound: [3, 5] }] }, human: human({ canEnter: false, denials: ["UNSUPPORTED_FORMAT"] }) });
  const html = render(h(M.EventView, { ctx: ctx(), detail: eventDetail(wc) }), []);
  const t = text(html);
  for (const x of ["Intentionally benched", "no entry, field, draw or invented result"]) assert.ok(t.includes(x), x);
  assert.ok(!/>\s*Enter/.test(html));
  assert.ok(!t.includes(">Draw<") && !/aria-pressed="false"[^>]*>Draw</.test(html), "no Draw tab without a persisted draw");
});

test("entered event offers Withdraw; completed event shows the persisted result", () => {
  const entered = event({ human: human({ relationship: "ENTERED", canEnter: false, entryStatus: "ENTERED", denials: ["ALREADY_ENTERED"] }) });
  assert.ok(text(render(h(M.EventView, { ctx: ctx(), detail: eventDetail(entered) }), [])).includes("Withdraw"));
  const done = event({ status: "COMPLETED", human: human({ relationship: "COMPLETED", canEnter: false, result: { finishingPosition: 2, stageReached: "FINAL", champion: false } }) });
  const t = text(render(h(M.EventView, { ctx: ctx(), detail: eventDetail(done, { results: [
    { participantKey: "npc", name: "Callan Thistledown", position: 1, stageReached: "CHAMPION", champion: true, wins: 5, losses: 0, legsFor: 25, legsAgainst: 9 },
    { participantKey: "HUMAN", name: "You", position: 2, stageReached: "FINAL", champion: false, wins: 4, losses: 1, legsFor: 20, legsAgainst: 15 }] }) }), []));
  for (const x of ["Callan Thistledown", "Runner-up", "4W 1L"]) assert.ok(t.includes(x), x);
  assert.ok(!t.includes("Withdraw"));
});

// ---------------------------------------------------------------- history
test("Trophy room is Career-only and states its separation from the Classic Tour trophies", () => {
  const won = [{ eventId: "e1", season: 1, name: "Kilbirnie Friday Night 501", definitionKey: "k", circuit: "GRASSROOTS", classification: "RANKING", presentationTier: "LOCAL", week: 3,
    country: "GBR", participantKey: "HUMAN", position: 1, stageReached: "CHAMPION", champion: true, wins: 5, losses: 0 }];
  const html = render(h(M.HistoryPage, { ctx: ctx(), initialTab: "TROPHIES" }), [[key("facts"), { results: won }]]);
  const t = text(html);
  assert.ok(t.includes("A career in the making"));
  assert.ok(t.includes("Kilbirnie Friday Night 501"));
  assert.ok(t.includes("Separate from the Classic Tour's 305 Trophy Hunt trophies"));
  assert.match(html, /career-history-records/);
  assert.match(html, /career-trophy-seal/);
  const empty = text(render(h(M.HistoryPage, { ctx: ctx(), initialTab: "TROPHIES" }), [[key("facts"), { results: [] }]]));
  assert.ok(empty.includes("The cabinet is empty"));
});

// ---------------------------------------------------------------- mutations (real endpoints, mocked transport)
test("every Career mutation hits the real A1–A5 endpoint with the right method and body", async () => {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (init.method === "DELETE" && /\/saves\/[^/]+$/.test(url)) return new Response(null, { status: 204 });
    const payload = /\/saves$|restart$/.test(url) ? { id: "new-save" } : { ok: true, entered: true, withdrawn: true, denials: [] };
    return new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const r = M.careerRequests;
    await r.enter("s", "e"); await r.withdraw("s", "e"); await r.acceptOffer("s", "o"); await r.declineOffer("s", "o");
    await r.advance("s", { season: 1, week: 12, target: { kind: "NEXT_MEANINGFUL" } }, "ui-fixed-key");
    assert.equal((await r.create({ slot: 3, careerName: "New" })).id, "new-save");
    assert.equal((await r.restart("s")).id, "new-save", "restart adopts the NEW save id");
    await r.retire("s"); assert.equal(await r.remove("s"), null);
    assert.deepEqual(calls.map(c => `${c.method} ${c.url}`), [
      "POST /api/career/saves/s/events/e/entry", "DELETE /api/career/saves/s/events/e/entry",
      "POST /api/career/saves/s/sponsors/offers/o/accept", "POST /api/career/saves/s/sponsors/offers/o/decline",
      "POST /api/career/saves/s/calendar/advance",
      "POST /api/career/saves", "POST /api/career/saves/new-save/initialize",
      "POST /api/career/saves/s/restart", "POST /api/career/saves/new-save/initialize",
      "POST /api/career/saves/s/retire", "DELETE /api/career/saves/s"]);
    assert.deepEqual(calls[4].body, { operationKey: "ui-fixed-key", expectedSeason: 1, expectedWeek: 12, target: { kind: "NEXT_MEANINGFUL" } });
    assert.deepEqual(calls[5].body, { slot: 3, careerName: "New" });
    assert.deepEqual(calls[9].body,{confirmation:"RETIRE CAREER"});
    assert.ok(!Object.keys(r).some(k => /result|score|record/i.test(k)), "no client path to report a human match result");
  } finally { globalThis.fetch = original; }
});

test("new Career saves the chosen shirt before the world is built; a dropped setup never loses it", async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  let initAttempts = 0;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    // A phone losing signal while the world is built (Safari reports "Load failed").
    if (url.endsWith("/initialize")) { initAttempts++; throw new TypeError("Load failed"); }
    return new Response(JSON.stringify(/\/saves$/.test(url) ? { id: "new-save" } : { ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const created = await M.careerRequests.create({ slot: 1, careerName: "Test", shirt: { kitDesignId: "kit-ice-breaker", nickname: null } });
    assert.deepEqual([created.id, created.shirtSaved], ["new-save", true], "the save is adopted; the shell finishes setup on open");
    assert.deepEqual(calls, ["POST /api/career/saves", "POST /api/career/saves/new-save/presentation",
      "POST /api/career/saves/new-save/initialize", "POST /api/career/saves/new-save/initialize"]);
    assert.equal(initAttempts, 2, "setup is retried once");
  } finally { globalThis.fetch = original; }
});

test("an advance whose connection drops is retried with the same operation key; real errors are not", async () => {
  const original = globalThis.fetch;
  const keys: string[] = [];
  let failures = 0;
  const args = { season: 1, week: 3, target: { kind: "NEXT_MEANINGFUL" } as const };
  try {
    globalThis.fetch = (async (_url: string, init: RequestInit = {}) => {
      keys.push(JSON.parse(String(init.body)).operationKey);
      if (failures-- > 0) { if (failures % 2) throw new TypeError("Load failed"); return new Response("", { status: 502 }); }
      return new Response(JSON.stringify({ operationKey: keys[0], to: { season: 1, week: 4 } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    failures = 3;
    const result = await M.careerRequests.advance("s", args, "phone-key-1", [0, 0, 0, 0]);
    assert.equal(result.to.week, 4);
    assert.deepEqual(keys, ["phone-key-1", "phone-key-1", "phone-key-1", "phone-key-1"], "every retry reuses the key");
    keys.length = 0; failures = 10;
    await assert.rejects(M.careerRequests.advance("s", args, "phone-key-2", [0, 0]), /Load failed|502/);
    assert.equal(keys.length, 3, "gives up after the last retry");
    keys.length = 0;
    globalThis.fetch = (async (_url: string, init: RequestInit = {}) => { keys.push(JSON.parse(String(init.body)).operationKey);
      return new Response(JSON.stringify({ error: "Career calendar has moved; refresh before advancing" }), { status: 409 }); }) as typeof fetch;
    await assert.rejects(M.careerRequests.advance("s", args, "phone-key-3", [0, 0]), (e: { status?: number }) => e.status === 409);
    assert.equal(keys.length, 1, "a real answer from the server is never repeated");
  } finally { globalThis.fetch = original; }
});

test("Career delete rejects on HTTP errors and network failures instead of reporting success", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Career save not found" }), { status: 404 })) as typeof fetch;
    await assert.rejects(M.careerRequests.remove("s"), (e: { status?: number; message?: string }) => e.status === 404 && e.message === "Career save not found");
    globalThis.fetch = (async () => { throw new TypeError("network down"); }) as typeof fetch;
    await assert.rejects(M.careerRequests.remove("s"), /network down/);
  } finally { globalThis.fetch = original; }
});
const legacyEvidence=():Evidence=>({saveId:SAVE_ID,currentSeason:2,currentWeek:1,retired:false,
  players:[{id:"HUMAN",name:"Your Career",startingAge:30,createdSeason:1,retiredSeason:null}],
  totals:[{...zero("HUMAN",1),appearances:3,titles:3,amateurTitles:3,nationalTitles:2,wins:10}],
  results:[],rankings:[],cards:[],money:[{season:1,prizePence:10000,commercialPence:5000}],
  sponsors:[],qualifications:[],decisions:[],commitments:[],merchandise:null});
test("A7.6 Legacy is grouped, amateur-valid and explainable without a score or new sidebar",()=>{
  const e=legacyEvidence(),r=projectReview(e,1,"CAPTURED"),d=projectLegacy(e,[r],[],null);
  const t=text(render(h(M.LegacyPage,{ctx:ctx()}),[[key("legacy"),d]]));
  for(const label of ["History & Legacy","Career Record","Seasons","Honours","World History","Event Legends","Records","Hall of Fame","Retirement","Open Circuit Champion","3 amateur titles"])assert.ok(t.includes(label),label);
  assert.doesNotMatch(t,/Legacy Score|Spend legacy|Earn XP|Upgrade ability/);
});
test("A7.6 completed review renders money, awards, source limits and missing evidence honestly",()=>{
  const r=projectReview(legacyEvidence(),1,"CAPTURED");
  const t=text(render(h(M.SeasonReviewPanel,{review:r,saveId:SAVE_ID}),[]));
  for(const label of ["Season 1 Complete","Outstanding Amateur Season","£100","£50","Amateur Player of the Season","Starting World rank: not recorded","Career Changes"])assert.ok(t.includes(label),label);
});
test("A7.6 season-end transition starts at review and cannot offer Begin before the deliberate sequence",()=>{
  const r=projectReview(legacyEvidence(),1,"CAPTURED");
  const t=text(render(h(M.Transition,{saveId:SAVE_ID,season:1}),[[key("legacy-season",1),r]]));
  assert.match(t,/Step 1 of 4/);assert.match(t,/Next section/);assert.doesNotMatch(t,/Begin Season 2/);
  assert.match(t,/Awards & Champions/);assert.match(t,/New Season/);
});
test("A7.6 next-season handoff gives clear first choices and their destinations",()=>{
  const html=render(h(M.NewSeasonPlan,{saveId:SAVE_ID,season:2,cardStatus:"No Tour Card"}),[]);
  const t=text(html);
  assert.ok(html.includes('aria-label="Season 2 priorities"'));
  for(const label of ["Your starting point: No Tour Card","Choose your events","Review your route","Set a personal focus","Check your finances"])assert.ok(t.includes(label),label);
  for(const path of ["/calendar","/road-to-the-tour","/goals","/finances"])assert.ok(html.includes(path),path);
});
test("A7.6 retirement summary is archived, readable and has no progression control",()=>{
  const e={...legacyEvidence(),retired:true};e.players[0].retiredSeason=2;
  const d=projectLegacy(e,[projectReview(e,1,"CAPTURED")],[],null);
  const t=text(render(h(M.LegacyPage,{ctx:ctx(save({status:"RETIRED"})),initialTab:"Retirement"}),[[key("legacy"),d]]));
  assert.match(t,/Final Career Summary/);assert.match(t,/Read-only archive/);assert.doesNotMatch(t,/Confirm permanent retirement|Begin Season|Retire Career This/);
});
test("A7.6 old seasons label reconstruction and do not manufacture awards",()=>{
  const r=projectReview(legacyEvidence(),1),t=text(render(h(M.SeasonReviewPanel,{review:r,saveId:SAVE_ID}),[]));
  assert.match(t,/reconstructed/);assert.match(t,/Older reconstructed seasons do not invent award winners/);
});
const worldFixture=()=>({version:1,eventDatabaseVersion:3,playerDatabaseVersion:2,organisations:ORGANISATIONS,circuits:CIRCUIT_CONTENT,
  countries:COUNTRY_CONTENT,regions:REGIONS,cities:CITIES,venues:VENUE_CONTENT,venueFamilies:VENUE_FAMILIES,trophies:TROPHIES,brands:BRANDS,
  seasonRhythm:SEASON_RHYTHM,prestigeClasses:PRESTIGE_CLASSES,guide:GUIDE,almanac:ALMANAC,eventFamilies:catalogueFor(3).map(d=>({id:d.key,name:d.name,circuit:d.circuit,formatKind:d.format.structure,supported:assessCapability(d.format,d.eventDatabaseVersion).supported,...identity(d),...d.content}))});
test("A8.1 world directory shows real authored identities and paths without invented champions",()=>{
  const t=text(render(h(M.WorldPage,{ctx:ctx()}),[[key("world-content"),worldFixture()]]));
  assert.match(t,/World Darts Union/);assert.match(t,/Vault Darts/);assert.match(t,/Sovereign Trophy/);assert.match(t,/Factual trophy cabinet/);
  assert.doesNotMatch(t,/Historical World Champion:|ability bonus/);
});
test("A8.1 guide preserves optional amateur, women's and youth pathways, not XP gates",()=>{
  const t=text(render(h(M.WorldPage,{ctx:ctx(),guide:true}),[[key("world-content"),worldFixture()]]));
  assert.match(t,/Turning professional is an opportunity/);assert.match(t,/never stops you entering mixed, open/);
  assert.match(t,/Foundation events are for under-18s/);assert.match(t,/There is no XP/);
});
test("Premium ordinary reads cache briefly; deferred summaries stay disabled and live freshness is unchanged",()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  function Probe() {
    M.useCareerLife(SAVE_ID,false);M.useFinance(SAVE_ID,false);M.useSporting(SAVE_ID,false);
    M.useCareerSave(SAVE_ID);M.useWorldMap(SAVE_ID);
    M.useActiveTournament(SAVE_ID,false);M.useTournament(SAVE_ID,"fixture-event");M.useLiveSession(SAVE_ID,"fixture-match");
    return h("p",null,"TEST query policy");
  }
  try {
    renderToStaticMarkup(h(QueryClientProvider,{client},h(Probe)));
    for(const part of ["life","finance","sporting"]) {
      const options=client.getQueryCache().find({queryKey:key(part),exact:true})!.options as {enabled?:boolean;staleTime?:number};
      assert.equal(options.enabled,false,`${part} is deferred`);
      assert.equal(options.staleTime,30_000);
    }
    for(const part of ["save","world-map"])assert.equal((client.getQueryCache().find({queryKey:key(part),exact:true})!.options as {staleTime?:number}).staleTime,30_000);
    assert.equal((client.getQueryCache().find({queryKey:key("tournament","fixture-event"),exact:true})!.options as {staleTime?:number}).staleTime,0);
    const live=client.getQueryCache().getAll().find(q=>q.queryKey.includes("fixture-match"));
    assert.equal((live!.options as {staleTime?:number}).staleTime,2_000);
  } finally {client.clear();}
});

test("Premium cache still invalidates the whole save and save list after a mocked mutation",async()=>{
  const client=new QueryClient(),original=globalThis.fetch;
  const own=[key("save"),key("world-map"),key("finance"),key("sporting"),key("life")];
  const other=["career","other-test-save","world-map"];
  for(const k of [...own,["career","saves"],other])client.setQueryData(k,{test:true});
  let action:any;
  function Probe(){action=M.useEnterEvent(SAVE_ID);return h("p",null,"TEST mutation");}
  globalThis.fetch=async(input,options)=>{
    assert.ok(String(input).includes(`/saves/${SAVE_ID}/events/fixture-event/`));
    assert.equal(options?.method,"POST");
    return new Response(JSON.stringify({test:true}),{status:200,headers:{"Content-Type":"application/json"}});
  };
  try {
    renderToStaticMarkup(h(QueryClientProvider,{client},h(Probe)));
    await action.mutateAsync("fixture-event");
    for(const k of [...own,["career","saves"]])assert.equal(client.getQueryState(k)?.isInvalidated,true);
    assert.equal(client.getQueryState(other)?.isInvalidated,false);
  } finally {globalThis.fetch=original;client.clear();}
});

test("map shows every scheduled event by default (Palace listed but not enterable); My Opportunities narrows it",()=>{
  const d=identity(catalogueFor(3).find(d=>d.key==="world-darts-championship")!);
  const e={id:"palace",name:"The Palace World Championship",status:"SCHEDULED",definitionId:"world-darts-championship",dates:{startWeek:50},venue:venueContent("the-palace-london"),fieldDescriptor:"World Championship Field",
    content:d,opportunity:{state:"NOT_QUALIFIED",reasons:["REQUIRES_RANKING"],canEnter:false}};
  const t=text(render(h(M.WorldMapPage,{ctx:ctx()}),[[key("world-map"),{events:[e]}]]));
  assert.match(t,/Career Map/);assert.match(t,/All events/);assert.match(t,/City-level approximations/);
  assert.match(t,/The Palace World Championship/);assert.match(t,/My Opportunities/);
  assert.doesNotMatch(t,/Enter this event|Buy access/);
});
test("A8.1 retired identity/products render read-only, with contract-controlled placement",()=>{
  const p={identity:{nickname:"The Quiet One",shirtTemplate:"CLASSIC",primaryColour:"#334455",secondaryColour:"#FFFFFF",accentColour:"#C8A050",competitionCategory:"WOMEN"},
    canEdit:false,editWindow:"Season opening week",placements:[{contractId:"equipment",brandName:"Ironflight",position:"UPPER_CHEST",slot:"EQUIPMENT_PARTNER"}],
    products:[{id:"signature",name:"Actual Signature Darts",launchSeason:3,state:"LEGACY"}],productCandidates:[]};
  const html=render(h(M.PresentationPage,{ctx:ctx(save({status:"RETIRED"}))}),[[key("presentation"),p]]),t=text(html);
  assert.match(t,/Contract-controlled shirt placement/);assert.match(t,/Actual Signature Darts/);assert.match(t,/LEGACY/);assert.doesNotMatch(t,/Launch Signature/);
  assert.match(html,/<button[^>]*disabled=""[^>]*>Save presentation/);
});
test("A8.1 empty trophy cabinet invents nothing; repeated genuine wins stay distinct",()=>{
  const empty=text(render(h(M.TrophyPage,{ctx:ctx()}),[[key("trophy-cabinet",0),{total:0,titles:[],nextOffset:null}]]));
  assert.match(empty,/No titles invented/);
  const award={canonicalEventId:"double-crown",name:"The Double Crown",classification:"RANKING",trophy:{name:"Double Crown Trophy"}};
  const fullHtml=render(h(M.TrophyPage,{ctx:ctx()}),[[key("trophy-cabinet",0),{total:2,nextOffset:null,titles:[{...award,eventId:"a",season:2},{...award,eventId:"b",season:3}]}]]),full=text(fullHtml);
  assert.equal((fullHtml.match(/data-trophy="double-crown"/g)??[]).length,1,"repeat wins share one correctly identified trophy");
  assert.match(fullHtml,/aria-label="2 wins"/);assert.match(full,/Season 2/);assert.match(full,/Season 3/);
});

const a83MapFixture=()=>{
  const d=worldFixture().eventFamilies.find(e=>e.id==="world-darts-championship")!;
  return {home:{city:"Ayr",region:"Scotland"},events:[{id:"palace",name:"The Palace World Championship",definitionId:d.id,status:"SCHEDULED",
    dates:{startWeek:50},venue:venueContent("the-palace-london"),content:d,fieldDescriptor:"World Championship Field",
    opportunity:{state:"NOT_QUALIFIED",canEnter:false,reasons:["REQUIRES_RANKING"]},
    financialCommitment:{entryFeePence:0,estimatedTravelPence:10000,estimatedAccommodationPence:15000,estimatedPlayerCostPence:17500,sponsorCoverage:{entryFeePence:0,travelPence:2500,accommodationPence:5000}}}]};
};
test("A8.3 navigation has five compact destinations and only the current section's tabs",()=>{
  for(const [route,section] of [["/map","Map"],["/calendar","Calendar"],["/world/players","Darts World"],["/my-career/achievements","My Career"]]) {
    const html=render(h(M.CareerNav,{saveId:SAVE_ID}),[],`/career/${SAVE_ID}${route}`),t=text(html);
    for(const label of ["Home","Map","Calendar","Darts World","My Career"])assert.ok(t.includes(label));
    assert.match(html,/aria-current="page"/);assert.match(t,new RegExp(section));
    if(route==="/map"||route==="/calendar")assert.doesNotMatch(t,/Overview Performance Achievements Career Life History/);
    if(route==="/world/players")assert.match(t,/Rankings Players Events &amp; Circuits Venues History|Rankings Players Events & Circuits Venues History/);
  }
});
test("A8.3 Home prioritises an actual active tournament, then the mandatory season review",()=>{
  const active={tournaments:[{eventId:"active",name:"Fixture Open",terminal:false,phase:"MATCH_READY"}]};
  const seed=[...homeSeed(save(),[event({id:"opportunity"})]),[key("tournaments"),active]] as [unknown[],unknown][];
  const html=render(h(M.HomePage,{ctx:ctx(),mode:"details"}),seed);
  assert.match(text(html),/Next Up Tournament in progress Fixture Open Return to Tournament/);
  assert.match(html,/tournaments\/active/);
  const reviewing=render(h(M.HomePage,{ctx:ctx(),mode:"details"}),[...seed,[key("legacy-summary"),{pendingReview:1,recentReviews:[]}]]);
  assert.match(text(reviewing),/Continue Season Review/);assert.doesNotMatch(text(reviewing),/Return to Tournament/);
  browserScene("home",render(h("div",{className:"career-root"},h(M.CareerNav,{saveId:SAVE_ID}),h(M.HomePage,{ctx:ctx(),mode:"details"})),seed));
});
test("Career Home presents verified progression, eligibility and personal focus",()=>{
  const s=save();
  const route={eventId:"regional-route",name:"Regional Championship",definitionKey:"regional-championship",circuit:"REGIONAL",
    classification:"RANKING",startWeek:s.currentWeek+1,status:"SCHEDULED",eligible:false,reasons:["REQUIRES_RANKING"],
    routes:{type:"RANKING",met:false,list:"pro-world",maxPosition:32,position:null},seedingList:null,seeds:0};
  const seed:[unknown[],unknown][]=[
    ...homeSeed(s,[event({id:"open-entry",name:"Open Entry",human:human({eligible:true,canEnter:true})})]),
    [key("qualification",{fromWeek:s.currentWeek,weeks:12}),{season:s.currentSeason,tourCard:null,professionalStatus:"AMATEUR",rankings:{},events:[route]}],
    [key("milestones",12),{participantKey:"HUMAN",milestones:[{id:"ranking-entry",kind:"FIRST_RANKING_ENTRY",list_key:"pro-world",season:1,week:4,detail:{position:25}}]}],
    [key("goals"),goalsFixture()],
  ];
  const html=render(h(M.HomePage,{ctx:ctx(s),mode:"details"}),seed);
  const t=text(html);
  for(const label of ["Your next decision","The route ahead","Regional Championship","Top 32","Entry windows","Open Entry","Focus & goals","Latest milestones","First ranking entry","never give you rewards or shortcuts"]) assert.ok(t.includes(label),label);
  assert.ok(html.includes(`/career/${SAVE_ID}/calendar`));
  assert.ok(html.includes(`/career/${SAVE_ID}/rankings`));
});
test("qualification objective links to the actual event rather than sending every route to Q-School",()=>{
  assert.equal(M.qualificationEventHref(SAVE_ID,"world-championship-qualifier"),`/career/${SAVE_ID}/events/world-championship-qualifier`);
  assert.equal(M.qualificationEventHref(SAVE_ID,null),`/career/${SAVE_ID}/q-school`);
});
test("Career home surfaces factual tour movement and a direct rankings link",()=>{
  const movers={available:true,since:{season:1,week:1},at:{season:2,week:1},
    risers:[{key:"npc-a",name:"Rising Player",age:22,nationality:"ENG",human:false,from:40,to:18,change:22}],
    fallers:[],newTop32:[{key:"npc-a",name:"Rising Player",age:22,nationality:"ENG",human:false,from:40,to:18}],
    retirements:[{key:"npc-b",name:"Retired Player",age:41,nationality:"SCO",human:false,season:2,bestRanking:7}]};
  const html=render(h(M.TourPulse,{saveId:SAVE_ID}),[[key("ranking-movers"),movers]]);
  for(const fact of ["Tour movement","Rising Player","#40 → #18 (+22)","Retired Player","career-best #7"])assert.ok(text(html).includes(fact),fact);
  assert.match(html,new RegExp(`/career/${SAVE_ID}/rankings`));
});
test("Career opposition settings explain future-only impact and lock retired saves",()=>{
  const active=render(h(M.DifficultySettings,{saveId:SAVE_ID,difficulty:"STANDARD",retired:false}),[]);
  assert.match(active,/Opposition difficulty/);assert.match(active,/future matches only/);
  assert.match(active,/value="STANDARD" selected/);assert.doesNotMatch(active,/disabled=""/);
  const retired=render(h(M.DifficultySettings,{saveId:SAVE_ID,difficulty:"STANDARD",retired:true}),[]);
  assert.match(retired,/Retired Careers are read-only/);assert.match(retired,/disabled=""/);
});
test("A8.3 All Events map deep link exposes the inaccessible Palace and authoritative cost split",()=>{
  const seed:[unknown[],unknown][]=[[key("world-map"),a83MapFixture()],
    // The inspector reads the sporting routes for the event it shows.
    [key("qualification",{eventId:"palace"}),{events:[{eventId:"palace",routes:{type:"RANKING",met:false,list:"pro-world",maxPosition:32,position:null}}]}]];
  const html=render(h(M.CareerMapPage,{ctx:ctx()}),seed,`/career/${SAVE_ID}/map?filter=ALL&event=palace`);
  for(const fact of ["The Palace World Championship","Not Qualified","Ranking position required","Top 32","Commitment (estimated)","£250","Sponsor coverage","£75","Your cost (estimated)","£175"])assert.ok(text(html).includes(fact),fact);
  assert.match(html,/aria-label="Actual sporting routes"/);
  assert.match(html,/events\/palace/);assert.doesNotMatch(text(html),/Enter ·/);
  assert.match(html,/role="group" tabindex="0"/);assert.match(html,/Accessible location list/);
  browserScene("map",render(h("div",{className:"career-root"},h(M.CareerNav,{saveId:SAVE_ID}),h(M.CareerMapPage,{ctx:ctx()})),seed,`/career/${SAVE_ID}/map?filter=ALL&event=palace`));
});
test("A8.3 World landing is a hub rather than an encyclopaedia dump",()=>{
  const html=render(h(M.WorldHub,{ctx:ctx()}),[[key("world-content"),worldFixture()],[key("world-map"),a83MapFixture()],
    [key("ranking","pro-world",{view:"TOP",limit:5}),{rows:[{...row(),name:"Fixture Published Leader"}]}]]);
  for(const label of ["Darts World","Published World #1","Fixture Published Leader","Upcoming Championships","Players","Venues"])assert.ok(text(html).includes(label),label);
  assert.doesNotMatch(text(html),/World Darts Union.*Organisation Directory/);
  browserScene("world",render(h("div",{className:"career-root"},h(M.CareerNav,{saveId:SAVE_ID}),h(M.WorldHub,{ctx:ctx()})),[[key("world-content"),worldFixture()],[key("world-map"),a83MapFixture()]],`/career/${SAVE_ID}/world`));
});
test("A8.3 championship detail has central Palace identity and no fictional champion",()=>{
  const html=render(h(M.WorldHub,{ctx:ctx(),section:"events",detail:"world-darts-championship"}),[[key("world-content"),worldFixture()],[key("world-map"),a83MapFixture()],[key("event-legacy","world-darts-championship"),{champions:[]}]]);
  assert.match(html,/identity-palace/);assert.match(html,/data-trophy="sovereign"/);assert.match(text(html),/No pre-save history is invented/);
  assert.match(html,/events\/palace/);
  browserScene("palace",`<div class="career-root">${html}</div>`);
});
test("A8.3 shirts have genuinely different silhouettes/patterns, authored marks and no portraits",()=>{
  const sponsor={slot:"EQUIPMENT_PARTNER",brandName:"Ironflight"};
  const classic=render(h(M.CareerPlayerCard,{name:"Fixture Player",nickname:"Quiet",identity:{shirtTemplate:"CLASSIC",primaryColour:"#225577",secondaryColour:"#111111",accentColour:"#ddeeff"},sponsors:[sponsor],scale:"profile"}),[]);
  const chevron=render(h(M.CareerShirt,{name:"Fixture Player",identity:{shirtTemplate:"CHEVRON"},scale:"compact"}),[]);
  // Templates without a saved kit render their premium artwork, with authored sponsor marks and no portraits.
  assert.match(classic,/role="img"/);assert.match(classic,/Fixture Player/);assert.match(classic,/career-kit-library\/kit-50-01\.webp/);assert.match(chevron,/career-kit-library\/thumb\/kit-50-49\.webp/);
  assert.match(classic,/career-sponsor-mark|Ironflight/);
  assert.notEqual(classic,chevron);assert.doesNotMatch(classic,/portrait|avatar|human portrait/i);
  browserScene("identity",`<div class="career-root career-surface">${classic}${chevron}</div>`);
});
test("A8.3 retired player directory uses public cards and still links to historical careers",()=>{
  const player={id:"retired",name:"Fixture Retired Player",nickname:null,country:"GBR",status:"RETIRED",ranking:null,shirt:{shirtTemplate:"SPLIT"},commercial:{portfolio:[]}};
  const html=render(h(M.WorldPlayerDirectory,{ctx:ctx()}),[[key("world-players",0,"","ALL",null),{players:[player],total:1,nextOffset:null}]]);
  assert.match(text(html),/Fixture Retired Player/);assert.match(html,/world\/players\/retired/);assert.match(html,/Retired<\/option>/);
  assert.doesNotMatch(html,/potential|currentAbility|bankAccount/);
});
test("A8.3 guidance preference is explanatory and read-only on retirement",()=>{
  const html=render(h(M.GuidanceSettings,{saveId:SAVE_ID}),[[key("guidance"),{mode:"FULL",dismissed:["home"],canEdit:false}]]);
  assert.match(text(html),/Guidance/);assert.match(text(html),/FULL STANDARD MINIMAL/);assert.match(html,/disabled=""/);
  assert.doesNotMatch(text(html),/Difficulty:|Upgrade ability|Buy/);
});
test("A8.3 long histories render twenty records at a time without discarding totals or old seasons",()=>{
  const html=render(h(M.BoundedList,{rows:Array.from({length:1000},(_,i)=>i),children:(i:number)=>h("p",{key:i},`Recorded season ${i+1}`)}),[]);
  assert.equal((text(html).match(/Recorded season/g)??[]).length,20);
  assert.match(text(html),/1000 records/);assert.match(text(html),/Next records/);assert.doesNotMatch(text(html),/Recorded season 21/);
});
test("A8.3 Q-School session evidence is not portrayed as a championship trophy",()=>{
  const html=render(h(M.TrophyPage,{ctx:ctx()}),[[key("trophy-cabinet",0),{total:1,nextOffset:null,titles:[{eventId:"session",canonicalEventId:"q-school",circuit:"Q_SCHOOL",name:"Q-School day",classification:"QUALIFIER",season:1,trophy:{name:"Session Cup",designKey:"handled-silver"}}]}]]);
  assert.match(text(html),/Q-School session/);assert.match(text(html),/No silverware yet/);
  assert.doesNotMatch(html,/data-trophy=/);assert.doesNotMatch(html,/aria-label="Session Cup"/);
});
test("A9 establishment copy is new-save-only; Career Calendar fixture remains bounded",()=>{
  const seed:[unknown[],unknown][]=[[key("calendar",{scope:"RELEVANT",fromWeek:1,toWeek:9}),{overview:overview(),events:[event()]}],
    [key("finance"),finance()],[key("sporting"),sporting()],[key("tournaments"),{tournaments:[]}],[key("legacy-summary"),{pendingReview:null,recentReviews:[]}],
    [key("guidance"),{mode:"GUIDED",dismissed:[],canEdit:false}]];
  const html=render(h(M.HomePage,{ctx:ctx(save({eventDatabaseVersion:5})),mode:"details"}),seed);
  assert.match(text(html),/Your first season/);assert.match(text(html),/Tour Card routes this season/);assert.match(text(html),/Turning professional is up to you/);
  assert.ok(html.indexOf("Your first season") < html.indexOf('class="home-more"'),"first-season guidance stays outside the collapsed Career details");
  assert.doesNotMatch(text(render(h(M.HomePage,{ctx:ctx(save({eventDatabaseVersion:4})),mode:"details"}),seed)),/Your first season/);
  if(process.env.A9_BROWSER_DIR){
    const q={scope:"WORLD",season:1,fromWeek:1,toWeek:9,circuit:undefined};
    const markup=render(h("div",{className:"career-root"},h(M.CareerNav,{saveId:SAVE_ID}),h(M.CalendarPage,{ctx:ctx()})),
      [[key("calendar",q),{overview:overview(),events:Array.from({length:14},(_,i)=>event({id:`calendar-${i}`,name:`Local fixture event ${i+1}`}))}]]);
    assert.match(text(markup),/Calendar/);browserScene("calendar",markup);
  }
});
test("A9 browser fixtures include actual ordinary TKDL pages and long standings",()=>{
  if(!process.env.A9_BROWSER_DIR)return;
  const standings=Array.from({length:35},(_,i)=>({position:i+1,positionChange:0,playerId:i+1,playerName:`Fixture Player ${i+1}`,wins:8,losses:4,
    gamesPlayed:12,points:200-i,elo:1100-i,tier:"CLUB",winRate:66.7,currentStreak:1,status:"ACTIVE"}));
  const seed:[unknown[],unknown][]=[[["/api/leaderboard"],standings],[["app-settings"],{coins_enabled:false,live_scorer_enabled:false}]];
  const prior=Object.getOwnPropertyDescriptor(globalThis,"window");
  Object.defineProperty(globalThis,"window",{configurable:true,value:{location:{search:""},innerWidth:390,
    matchMedia:()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}})}});
  try{for(const [name,Component] of Object.entries(M.ordinary)){
    const html=render(h(M.TooltipProvider,null,h(Component as never)),seed,name==="hub"?"/":name==="standings"?"/leaderboard":`/${name}`);
    assert.ok(text(html).length>50,`${name}: actual screen content`);browserScene(name,html);
  }}finally{if(prior)Object.defineProperty(globalThis,"window",prior);else Reflect.deleteProperty(globalThis,"window");}
});
test("Career C/D integration keeps the world directory routes and wires news, profile, rivalry and My Career pages",()=>{
  const routes=readFileSync(path.join(ROOT,"src/features/career/index.tsx"),"utf8");
  const world=readFileSync(path.join(ROOT,"src/features/career/pages/world-hub.tsx"),"utf8");
  const news=readFileSync(path.join(ROOT,"src/features/career/pages/newsroom.tsx"),"utf8");
  assert.match(routes,/world\/news\/:storyId/);
  assert.match(routes,/world\/news"/);
  assert.match(routes,/world\/players\/:npcId\/profile/);
  assert.match(routes,/world\/rivalries\/:npcId/);
  assert.match(routes,/world\/players\/:npcId"/);
  assert.match(routes,/my-career\/remembered/);
  assert.match(world,/Full player profile/);
  assert.match(world,/Rivalries & H2H/);
  assert.match(news,/world\/news\/\$\{encodeURIComponent\(story\.id\)\}/);
});

test("Tour Card retention status is stated in plain words against the top-64 cut", async () => {
  const { retentionStatus } = M;
  const card = { retention: { maxPosition: 64 } };
  assert.equal(retentionStatus(card, null), "You are not on the World Ranking yet.");
  assert.equal(retentionStatus(card, 60), "You are 60th — inside the cut with 4 places to spare.");
  assert.equal(retentionStatus(card, 64), "You are 64th — exactly on the cut line.");
  assert.equal(retentionStatus(card, 65), "You are 65th — 1 place outside the cut.");
});

test("Career Compass presents one selected ambition and evidence instead of a progress percentage",()=>{
  const goals=goalsFixture();
  goals.mainGoalId="ambition-1";
  goals.goals=[{id:"ambition-1",definition:{type:"WIN_TITLE"},label:"Win a Career title",status:"ACTIVE",created:{season:1,week:1},
    progress:{current:0,target:1,unit:"achievement",note:null},completion:null,evidence:null}];
  const html=render(h(M.HomePage,{ctx:ctx(),mode:"details"}),[...homeSeed(save(),[event()]),[key("goals"),goals]]);
  const t=text(html);
  assert.match(t,/Main ambition/);
  assert.match(t,/Win a Career title/);
  assert.match(t,/Not done yet/);
  assert.doesNotMatch(t,/0 \/ 1|0%/);
});

test("Career Compass and personal goals load their dedicated spacious styling",()=>{
  const goals=readFileSync(path.join(ROOT,"src/features/career/pages/goals.tsx"),"utf8");
  const goalsCss=readFileSync(path.join(ROOT,"src/features/career/pages/goals.css"),"utf8");
  const homeCss=readFileSync(path.join(ROOT,"src/features/career/pages/home.css"),"utf8");
  assert.match(goals,/import "\.\/goals\.css"/);
  assert.match(goalsCss,/\.career-goals__overview/);
  assert.match(goalsCss,/\.career-goals__routes/);
  assert.match(homeCss,/\.home-compass-opportunities/);
  assert.match(homeCss,/grid-template-columns:minmax\(0,1fr\)/);
});

test("small local events say whether they go ahead, without predicting", async () => {
  const { viabilityText } = await import("../../features/career/model.ts");
  assert.equal(viabilityText(null), null);
  assert.deepEqual(viabilityText({ status: "PENDING", minimum: 4, fieldSetWeek: 12, entrants: null }), { label: "Needs 4+ players", detail: "Field set in week 12", tone: "neutral" });
  assert.deepEqual(viabilityText({ status: "CONFIRMED", minimum: 4, fieldSetWeek: 12, entrants: 9 }), { label: "Going ahead", detail: "9 players", tone: "good" });
  assert.equal(viabilityText({ status: "CANCELLED", minimum: 4, fieldSetWeek: 12, entrants: null })!.label, "Cancelled");
});

test("Manager panel: what your manager brought in and took for it; firms say what they need and which doors they open", () => {
  const firm = (key: string, over: Record<string, unknown> = {}) => ({ key, name: `${key} Management`, kind: "Firm", blurb: "Blurb.", commission: 0.15, signingBonusBoost: 0.3,
    extraOffers: 1, doors: ["World Dart Series invitations"], available: false, unmet: [], leftThisSeason: false, current: false, ...over });
  const view = { season: 3, careerPrizePence: 450000, tourCard: false,
    current: { key: "northgate", name: "Northgate Sports Management", kind: "Regional management", commission: 0.15, signedSeason: 2, signedWeek: 30, doors: ["World Dart Series invitations"] },
    earned: { fromDealsPence: 4500, fromInvitationsPence: 1500, thisSeasonPence: 6000, totalPence: 21000, extraSigningBonusPence: 30000,
      deals: [{ sponsor: "Fixture Brewing", managerName: "Northgate Sports Management", active: true }],
      invitations: [{ eventId: "e1", name: "World Dart Series — Oslo", season: 3, managerName: "Northgate Sports Management", prizePence: 10000, cutPence: 1500 }] },
    firms: [firm("backroom", { available: true, doors: [] }), firm("northgate", { current: true }), firm("oche-elite", { unmet: ["Hold a Tour Card"] })] };
  const t = text(render(h(M.ManagerPanel, { saveId: SAVE_ID, retired: false }), [[key("manager"), view]]));
  for (const fact of ["only earns from what they bring you", "Northgate Sports Management", "takes 15%", "£45", "£15", "£300", "Fixture Brewing", "World Dart Series — Oslo",
    "their cut £15", "Your manager", "Will sign you once you hold a Tour Card", "sponsor deals only", "invitations: World Dart Series invitations", "Switch to backroom Management"])
    assert.ok(t.includes(fact), fact);
});

test("Money matches: a challenge with their price, the haggling so far, form and odds, and your record", () => {
  const member = (key: string, over: Record<string, unknown> = {}) => ({ key, name: `Member ${key}`, professional: false, average: 50, odds: "EVEN", thisWeek: null, talk: null, ...over });
  const played = { id: "m1", season: 1, week: 4, opponentKey: "b", opponentName: "Member b", stakePence: 12000, origin: "YOU_CHALLENGED", status: "PLAYED", won: true, legs: [4, 2], averages: [51.2, 47.9], highestCheckout: 96, maximums: 1 };
  const haggling = { status: "OPEN", asksLeft: 2, theirOfferPence: 11000, agreedPence: null,
    log: [{ who: "YOU", text: "£10, first to four?", pence: 1000 }, { who: "THEM", text: "For £10 I'd not take my coat off. Make it £110.", pence: 11000 }] };
  const view = { season: 1, week: 4, club: "Ayr Darts Club", availablePence: 30000, perWeek: 3, playedThisWeek: 1, bestOf: 7, yourAverage: 49.5, liveMatches: [],
    members: [member("a", { odds: "UNDERDOG", average: 58.1, professional: true, talk: haggling }), member("b", { thisWeek: played }), member("c")],
    challenge: { opponentKey: "c", name: "Member c", stakePence: 13000, odds: "EVEN", average: 50 },
    record: { played: 1, won: 1, netPence: 12000 }, recent: [played] };
  const t = text(render(h(M.MoneyMatches, { saveId: SAVE_ID, retired: false }), [[key("money-matches"), view]]));
  for (const fact of ["Name a stake against someone at Ayr Darts Club", "First to 4 · double out", "£300", "Member c : \"Fancy a game? £130", "Play for £130", "Turn it down", "MA", "PRO", "AVG 58.1", "You're the underdog",
    "Make it £110", "Take £110 and play", "2 more asks before they lose patience", "Won 4-2", "+£120", "won 1 of 1"])
    assert.ok(t.includes(fact.replace('\\"', '"')), fact);
});

test("Team nights: next fixture (and a clash with a booked event), last result singles by singles, and the league table", () => {
  const row = (club: string, position: number, points: number, you = false) => ({ club, name: `${club} Darts Club`, played: 2, won: points / 2, drawn: 0, lost: 2 - points / 2, singlesFor: 7, singlesAgainst: 5, points, position, you });
  const view = { season: 1, week: 9, club: "Ayr Darts Club", nation: "SCO", available: true, joined: true,
    localProfile: { reputationTier: "New face", reputation: 0, appearances: 0, wins: 0 }, firstWeek: 4, lastWeek: 46,
    next: { week: 10, home: false, opponent: "Glasgow Darts Club", youFree: false, clash: "Glasgow Open" },
    last: { week: 7, home: true, opponent: "Dundee Darts Club", us: 4, them: 2, youPlayed: true, youUnavailable: false,
      singles: [{ us: "You", them: "Ian Reid", usLegs: 3, themLegs: 1, you: true }, { us: "Jo Bell", them: "Al Kerr", usLegs: 2, themLegs: 3, you: false }] },
    table: [row("Ayr", 1, 4, true), row("Dundee", 2, 2)], you: { played: 2, won: 1 } };
  const t = text(render(h(M.TeamNights, { saveId: SAVE_ID }), [[key("club", "team-nights"), view]]));
  for (const fact of ["Next: week 10", "away at Glasgow Darts Club", "booked into Glasgow Open that night, so a clubmate will play instead", "Week 7", "at home to Dundee Darts Club",
    "Won 4-2", "You 3-1 Ian Reid", "Ayr Darts Club", "P2 W2 D0 L0", "won 1 of 2"]) assert.ok(t.includes(fact), fact);
  for (const fact of ["Match nights", "Wednesdays · Weeks 4–46", "Six singles", "Top four reach finals"]) assert.ok(t.includes(fact), fact);
  const home = text(render(h(M.TeamNightLine, { saveId: SAVE_ID, week: 9 }), [[key("club", "team-nights"), view]]));
  assert.ok(home.includes("Next Wednesday: club night away at Glasgow Darts Club. You're booked into Glasgow Open, so a clubmate plays."), home);
});

test("Run your own tournament: the booking form with a preview, and your tournaments with their turnout and your share", () => {
  const rules = { leadWeeks: 2, lastWeek: 50, fieldSizes: [16, 32], roomHirePence: { 16: 4000, 32: 7500 }, maxFeePence: 5000, maxTopUpPence: 200000, organiserShare: 0.2 };
  const played = { eventId: "e1", name: "Ayr Darts Club Open", week: 6, day: 41, dayOfWeek: 6, status: "COMPLETED", fieldSize: 16, entrants: 12, feePence: 1000, topUpPence: 5000,
    roomHirePence: 4000, potPence: 14600, takePence: 2400, youPlayed: true, yourPosition: 1 };
  const view = { season: 1, week: 9, club: "Ayr Darts Club", availablePence: 30000, hostedThisSeason: 1, maxPerSeason: 4, fans: 120, rules, events: [played] };
  const preview = { turnout: 0.5, entrants: 8, prize: { key: "prize:hosted", bands: [{ upToPosition: 1, amountPence: 5700 }, { upToPosition: 2, amountPence: 2850 }, { upToPosition: 4, amountPence: 1420 }] },
    takePence: 1600, costPence: 9000 };
  const t = text(render(h(M.HostTournament, { saveId: SAVE_ID, retired: false }), [[key("hosting"), view],
    [key("hosting", "preview", { feePence: 1000, topUpPence: 5000, fieldSize: 16, fans: 120 }), preview]]));
  for (const fact of ["Book the back room at Ayr Darts Club", "you keep 20%", "Week 11", "16 players (room £40)", "Expect about 8 players", "winner £57", "You pay £90 now", "keep about £16",
    "Book it", "Ayr Darts Club Open", "12 players", "you kept £24", "you won it"]) assert.ok(t.includes(fact), fact);
});

test("Nights week plan sends booked items straight to their Career activity", () => {
  const href = M.weekPlanItemHref;
  assert.equal(href(SAVE_ID, "EVENT", "glasgow/open"), `/career/${SAVE_ID}/events/glasgow%2Fopen`);
  assert.equal(href(SAVE_ID, "LIFE", "commitment-1"), `/career/${SAVE_ID}/life`);
  assert.equal(href(SAVE_ID, "stream", "stream-1"), `/career/${SAVE_ID}/streaming`);
  assert.equal(href(SAVE_ID, "trip", "trip-1"), `/career/${SAVE_ID}/road-trips`);
  assert.equal(href(SAVE_ID, "league", "fixture-1"), `/career/${SAVE_ID}/cam-league`);
  assert.equal(href(SAVE_ID, "proam", "night-1"), `/career/${SAVE_ID}/pro-am`);
  assert.equal(href(SAVE_ID, "team", "team"), `/career/${SAVE_ID}/club#team-nights`);

  const page = render(h(M.NightsPage, { ctx: { save: save({ currentWeek: 4 }) } }), [[key("nights"), {
    season: 1, week: 4, days: [{ dayOfWeek: 2, items: [
      { kind: "EVENT", id: "glasgow/open", label: "Glasgow Open" },
      { kind: "stream", id: "stream-1", label: "Streaming night" },
    ] }],
  }]]);
  assert.ok(page.includes(`href="/career/${SAVE_ID}/events/glasgow%2Fopen"`));
  assert.ok(page.includes(`href="/career/${SAVE_ID}/streaming"`));
  assert.ok(page.includes('class="nights-live__day-link"'));
});


/** DartCast shows one studio area at a time: render every tab and read them together. */
const STUDIO_TABS = ["overview", "programming", "audience", "cups", "big-nights", "content", "business", "community", "scene", "vault"];
const allTabs = (seed: Parameters<typeof render>[1], url: string) => STUDIO_TABS.map(tab => text(render(h(M.StreamingPage, { ctx: ctx() }), seed, `${url}${url.includes("?") ? "&" : "?"}tab=${tab}`))).join(" ");
test("DartCast channel: followers and the streamer route, nights to go live, and past streams", () => {
  const view = { community: { size: 1, target: 6, modSlots: 1, vipSlots: 2, mods: 0, vips: 0, modLoyalty: 60, vipLoyalty: 40, viewerBonusPercent: 0, recentlyLeft: [],
      members: [{ key: "r0", name: "DartDad77", persona: "HYPE", personaName: "Hype merchant", emoji: "🔥", loyalty: 70, streams: 9, role: "NONE", joinedSeason: 1, joinedWeek: 3, canMod: true, canVip: true }] },
    scene: { creators: [{ key: "the-oche-show", handle: "TheOcheShow", region: "UK", style: "Variety", blurb: "The biggest.", catchphrase: "Welcome!", followers: 95000, avg: 80, rookie: false, collabs: 0, relationship: "NEW" }], rookies: [], retired: [] },
    season: 2, week: 9, currentWeek: 9, handle: "AyrDarts", followers: 640, tier: { key: "AFFILIATE", name: "Affiliate", perks: "Bits and super chats." },
    pathway: { focus: "DARTCAST", weeklyFrequency: 3, scheduledNights: [2, 5, 6] },
    next: { name: "Partner", followers: 1000, perks: "Subs." }, tiers: [{ key: "NEWCOMER", name: "Newcomer", followers: 0, perks: "Go live.", reached: true },
      { key: "AFFILIATE", name: "Affiliate", followers: 50, perks: "Bits and super chats.", reached: true }, { key: "PARTNER", name: "Partner", followers: 1000, perks: "Subs.", reached: false }],
    streamsThisWeek: 1, perWeek: 3, freeNights: [2, 5, 6], live: null, totals: { streams: 14, earnedPence: 18450, won: 9 },
    videos: [{ id: "v1", season: 2, week: 8, dayOfWeek: 6, format: "CHALLENGER", title: "Stream vs OcheGremlin12", challenger: "OcheGremlin12", result: "WON", peak: 41, followersGained: 12, incomePence: 2350 }],
    subscribers: 0, renewsWeek: 12, dealOffer: null, deal: null, invitations: false,
    formats: [{ key: "CHALLENGER", name: "Play a viewer", blurb: "A viewer steps up.", crowd: 1 }, { key: "KING", name: "King of the Oche", blurb: "Viewer after viewer.", crowd: 1.5 },
      { key: "BOBS_27", name: "Bob's 27 live", blurb: "Every double.", crowd: 0.68 }], pollPick: "KING", lastFormat: "BOBS_27", subGoal: null, goalOptions: null,
    invitational: { open: true, why: null, fromWeek: 40, field: [{ handle: "TheOcheShow", followers: 95000, avg: 80 }, { handle: "NineDartNick", followers: 50000, avg: 82 }],
      prizePence: [25000, 75000, 150000, 400000], result: null }, charity: { doneThisMonth: false, raisedPence: 0 },
    collabs: [{ key: "checkoutqueen", handle: "CheckoutQueen", followers: 3300, avg: 66, blurb: "Any finish in 9.", ok: true, why: null },
      { key: "oche-official", handle: "TheOcheShow", followers: 95000, avg: 80, blurb: "The biggest.", ok: false, why: "Too big for you yet" }],
    clips: [{ id: "c1", season: 2, week: 8, kind: "NINE", title: "NINE-DARTER LIVE ON STREAM", status: "VIRAL", views: 182000, followersGained: 2900, fansGained: 5800 },
      { id: "c2", season: 2, week: 9, kind: "MAX", title: "Maximum!", status: "NEW", views: 0, followersGained: 0, fansGained: 0 }],
    studio: { level: 0, name: "Kitchen table", audienceBonusPercent: 0, next: null, upgrades: [] },
    platform: { adsEligible: false, viewerMinutesThisMonth: 0, streamedWeeksThisMonth: 0, estimatedAdPence: 0, adRatePencePerThousandMinutes: 0, fullRateWeeks: 3 },
    creatorSeries: { selected: null, options: [], startedWeek: null, chapters: [], completed: 0, availableChapters: 0, finale: "NOT_STARTED" } };
  const t = allTabs([[key("streaming"), view]], `/career/${SAVE_ID}/streaming`);
  for (const fact of ["Dart Cast", "AyrDarts", "640", "FOLLOWERS", "Affiliate", "SHOWS", "14", "£184.50", "CAREER EARNED",
    "CHALLENGERS BEATEN", "Go live on Tue", "1 of 3 streams used this week",
    "360 more followers to Partner", "Stream vs OcheGremlin12", "41 peak", "+12", "£23.50",
    "King of the Oche", "CHAT’S PICK", "BIG CROWD", "QUIET NIGHT", "NORMAL CROWD",
    "COLLAB DESK", "CheckoutQueen", "3,300 followers", "Too big for you yet", "NINE-DARTER LIVE ON STREAM", "VIRAL", "182,000 views",
    "+2,900 followers · +5,800 fans", "out this week: will it go viral?",
    "DartCast Invitational", "£250", "£750", "£1,500", "£4,000", "TheOcheShow", "95,000 followers", "AVG 80", "Play the Invitational on Tue"]) assert.ok(t.includes(fact), fact);
  for (const fact of ["The regulars", "DartDad77", "Hype merchant", "Make mod", "Make VIP", "1 of 6 regulars", "DartCast creators", "“Welcome!”"]) assert.ok(t.includes(fact) || t.includes(fact.replace(/[“”]/g, "")), fact);
  const selected = text(render(h(M.StreamingPage, { ctx: ctx() }), [[key("streaming"), view]], `/career/${SAVE_ID}/streaming?day=5`));
  assert.ok(selected.includes("Go live on Fri"), "DartCast should carry the planner's selected night into the booking screen");
  const futureStream = { ...view, week: 10, pathway: { ...view.pathway, scheduledNights: [] } };
  const future = text(render(h(M.StreamingPage, { ctx: ctx() }), [[key("streaming", 10), futureStream]], `/career/${SAVE_ID}/streaming?week=10&day=5`));
  assert.ok(future.includes("Schedule stream on Fri"), "future DartCast links reserve the selected week without going live early");
});

test("DartCast channel money: subs that renew, a brand's offer to answer, and a Star's invitations", () => {
  const view = { community: { size: 1, target: 6, modSlots: 1, vipSlots: 2, mods: 0, vips: 0, modLoyalty: 60, vipLoyalty: 40, viewerBonusPercent: 0, recentlyLeft: [],
      members: [{ key: "r0", name: "DartDad77", persona: "HYPE", personaName: "Hype merchant", emoji: "🔥", loyalty: 70, streams: 9, role: "NONE", joinedSeason: 1, joinedWeek: 3, canMod: true, canVip: true }] },
    scene: { creators: [{ key: "the-oche-show", handle: "TheOcheShow", region: "UK", style: "Variety", blurb: "The biggest.", catchphrase: "Welcome!", followers: 95000, avg: 80, rookie: false, collabs: 0, relationship: "NEW" }], rookies: [], retired: [] },
    season: 3, week: 10, handle: "AyrDarts", followers: 1450, tier: { key: "PARTNER", name: "Partner", perks: "Subs." },
    pathway: { focus: "OPEN", weeklyFrequency: 1, scheduledNights: [] }, next: { name: "Star", followers: 25000, perks: "Big." },
    tiers: [], streamsThisWeek: 0, perWeek: 3, freeNights: [1], live: null, totals: { streams: 40, earnedPence: 90000, won: 25 }, videos: [],
    subscribers: 14, renewsWeek: 12, dealOffer: { id: "d1", brand: "FlightDeck", what: "flights and stems", perStreamPence: 6900, streamsTotal: 6, streamsDone: 0, expiresWeek: 13 },
    deal: null, invitations: true, formats: [{ key: "CHARITY", name: "Charity stream", blurb: "For a good cause.", crowd: 1.1, why: "Done this month" }], pollPick: null, lastFormat: null, collabs: [], clips: [],
    invitational: { open: false, why: null, fromWeek: 40, field: [], prizePence: [25000, 75000, 150000, 400000], result: { wins: 3, prizePence: 400000 } },
    charity: { doneThisMonth: true, raisedPence: 12345 },
    subGoal: { season: 3, month: 3, endsWeek: 12, target: 10, promise: "Throw in fancy dress", progress: 4, status: "ON" },
    goalOptions: { targets: [5, 10, 20, 50], promises: ["Throw in fancy dress"] },
    studio: { level: 0, name: "Kitchen table", audienceBonusPercent: 0, next: null, upgrades: [] },
    platform: { adsEligible: false, viewerMinutesThisMonth: 0, streamedWeeksThisMonth: 0, estimatedAdPence: 0, adRatePencePerThousandMinutes: 0, fullRateWeeks: 3 },
    creatorSeries: { selected: null, options: [], startedWeek: null, chapters: [], completed: 0, availableChapters: 0, finale: "NOT_STARTED" } };
  const t = allTabs([[key("streaming"), view]], `/career/${SAVE_ID}/streaming`);
  for (const fact of ["Channel money", "14", "active subscribers", "Week 12", "£17.50", "FlightDeck", "flights and stems", "£69", "/ STREAM", "Next 6 streams",
    "WEEK 13", "Take the deal", "No thanks", "Televised invitations are listed in your calendar",
    "Subscriber goal", "4", "10 subs", "Your promise · Throw in fancy dress", "You won the Invitational!", "£4,000", "RAISED FOR CHARITY ON STREAM", "£123.45",
    "Charity stream", "Done this month"]) assert.ok(t.includes(fact), fact);
});

test("Road trips: your name on the road, tonight's town with a locked champion, haggling, and a visitor at your club", () => {
  const o = (x: object) => ({ key: "k", name: "Big Tam", role: "LOCAL", average: 52.3, odds: "EVEN", askingPence: 4000, greeting: "Fancy a game, stranger?", locked: null, talk: null, result: null, ...x });
  const view = { season: 2, week: 9, currentWeek: 9, home: "Kilbirnie", availablePence: 50000, freeNights: [3, 5],
    reputation: { towns: 1, title: "Known on the circuit", note: "Word's getting round.", next: { title: "Feared hustler", towns: 3 } },
    trip: { id: "t1", town: "Glasgow", region: "Greater Glasgow/Clyde", dayOfWeek: 3, costPence: 700, played: 1, maxMatches: 3, opponents: [
      o({ key: "c", name: "Jimmy Craig", role: "CHAMPION", average: 61.2, odds: "UNDERDOG", locked: "Beat one of Glasgow's locals first" }),
      o({ key: "l1", result: { won: false, legs: [2, 4], stakePence: 4000, averages: [48.1, 53.9] } }),
      o({ key: "l2", name: "Wee Shug", talk: { status: "OPEN", asksLeft: 2, theirOfferPence: 3000, agreedPence: null, log: [{ who: "YOU", text: "£60, first to four?", pence: 6000 }, { who: "THEM", text: "Too rich for me. £30 and you're on.", pence: 3000 }] } })] },
    canTravel: false, why: "One road trip a week", towns: [], visitor: { ...o({ key: "v", name: "Rab Nesbitt", role: "VISITOR" }), town: "Inverness" },
    record: { trips: 3, played: 7, won: 4, netPence: 6500, conquered: ["Stirling"] }, recent: [] };
  const t = text(render(h(M.RoadTrips, { saveId: SAVE_ID, retired: false }), [[key("road-trips"), view]]));
  for (const fact of ["Known on the circuit", "1 town taken", "2 more to be a feared hustler", "Glasgow · Wed night", "Travel paid: £7", "1 of 3 games played",
    "Jimmy Craig", "Town champion", "Beat one of Glasgow's locals first", "Lost 2-4", "−£40", "Too rich for me. £30 and you're on.", "Take £30 and play", "2 more asks",
    "Rab Nesbitt from Inverness is at your club", "Play for their £40", "won 4 of 7", "+£65", "towns taken: Stirling"]) assert.ok(t.includes(fact), fact);
  const available = { ...view, freeNights: [3, 5], trip: null, canTravel: true, why: null, visitor: null,
    towns: [{ key: "glasgow", city: "Glasgow", region: "Scotland", country: "Scotland", miles: 20, costPence: 700, overnight: false,
      champion: { name: "Jimmy Craig", average: 61.2 }, conquered: false, record: { played: 0, won: 0, netPence: 0 } }] };
  const selected = text(render(h(M.RoadTrips, { saveId: SAVE_ID, retired: false }), [[key("road-trips"), available]], `/career/${SAVE_ID}/road-trips?day=5`));
  assert.ok(selected.includes("Head to Glasgow on Fri"), "road trips should keep the planner's selected night");
  const futureRoad = text(render(h(M.RoadTrips, { saveId: SAVE_ID, retired: false }), [[key("road-trips", 10), { ...available, week: 10, currentWeek: 9 }]],
    `/career/${SAVE_ID}/road-trips?week=10&day=5`));
  assert.ok(futureRoad.includes("Head to Glasgow on Fri"), "future road trips preserve the planner's selected week and night");
});

test("Webcam league: the table with promotion and relegation places, this week's booked match, fixtures and past leagues", () => {
  const row = (key: string, name: string, country: string, points: number, you = false) => ({ key, name, country, you, played: 3, won: points / 2, lost: 3 - points / 2, legsFor: 7, legsAgainst: 6, points });
  const f = (i: number, x: object) => ({ id: `f${i}`, round: i, week: 9 + i, opponent: { key: `o${i}`, name: `Opp ${i}`, country: "NLD", avg: 51.2 }, status: "PLAYED", dayOfWeek: null, legs: [3, 1], source: "LIVE", ...x });
  const view = { season: 2, week: 13, currentWeek: 13, division: { level: 3, name: "Division One", feePence: 1200 }, join: { ok: false, why: "You're in a league already", startsWeek: 13, endsWeek: 19, feePence: 1200, prizes: [12000, 6000, 3600] },
    availablePence: 50000, freeNights: [2, 4],
    league: { id: "l1", level: 3, name: "Division One", weekStart: 10, weekEnd: 16, round: 4, prizes: [12000, 6000, 3600],
      table: [row("a", "Jan de Vries", "NLD", 6), row("HUMAN", "Long", "", 4, true), row("b", "Mike Rowe", "USA", 4), row("c", "Tom Byrne", "IRL", 2)],
      fixtures: [f(1, {}), f(2, { status: "FORFEIT", legs: [0, 3], source: "FORFEIT" }), f(3, { legs: [2, 3], source: "SIM" }), f(4, { status: "BOOKED", dayOfWeek: 4, legs: null, source: null })],
      thisWeek: f(4, { status: "BOOKED", dayOfWeek: 4, legs: null, source: null }) },
    history: [{ season: 1, level: 4, name: "Division Two", position: 2, prizePence: 4000, nextLevel: 3 }] };
  const t = text(render(h(M.CamLeaguePage, { ctx: ctx() }), [[key("cam-league"), view]], `/career/${SAVE_ID}/cam-league`));
  for (const fact of ["Division One", "2nd", "4 of 7", "This week's match", "Opp 4", "averages about 51.2", "Booked for Thu", "Play on camera",
    "Jan de Vries", "You", "£120 / £60 / £36", "Forfeit 0-3", "Booked Thu", "Past leagues", "Division Two", "£40 · promoted"]) assert.ok(t.includes(fact), fact);
  const openView = { ...view, freeNights: [2, 4], league: { ...view.league,
    fixtures: view.league.fixtures.map((fixture, i) => i === 3 ? { ...fixture, status: "SCHEDULED", dayOfWeek: null } : fixture),
    thisWeek: { ...view.league.thisWeek, status: "SCHEDULED", dayOfWeek: null } } };
  const selected = text(render(h(M.CamLeaguePage, { ctx: ctx() }), [[key("cam-league"), openView]], `/career/${SAVE_ID}/cam-league?day=4`));
  assert.ok(selected.includes("Book it for Thu"), "webcam league should keep the planner's selected night");
  const futureFixture = { ...openView.league.thisWeek, week: 14 };
  const futureCam = { ...openView, week: 14, league: { ...openView.league, fixtures: [...openView.league.fixtures.slice(0, 3), futureFixture], thisWeek: futureFixture } };
  const futureBooking = text(render(h(M.CamLeaguePage, { ctx: ctx() }), [[key("cam-league", 14), futureCam]], `/career/${SAVE_ID}/cam-league?week=14&day=4`));
  assert.ok(futureBooking.includes("Next week's match") && futureBooking.includes("Book it for Thu"), "next week's fixture remains bookable on the selected night");
});

test("Pro-Am nights: slots against touring pros as an amateur, and a paid night as the pro", () => {
  const am = { season: 2, week: 9, side: "AMATEUR", availablePence: 30000, booking: null, history: [],
    record: { slots: 3, prosBeaten: 1, prizePence: 30000, nightsAsPro: 0, appearancePence: 0, amateursBeatYou: 0 },
    nights: [{ key: "n0", town: "Kilbirnie", dayOfWeek: 2, travelPence: 0, free: true, pro: { name: "Rook Calder", rank: 12, avg: 96.1 }, feePence: 2500, prizePence: 50000, appearancePence: 0 },
      { key: "n1", town: "Glasgow", dayOfWeek: 4, travelPence: 700, free: false, pro: { name: "Joe Bloggs", rank: null, avg: 88.4 }, feePence: 1000, prizePence: 20000, appearancePence: 0 }] };
  let t = text(render(h(M.ProAmNights, { saveId: SAVE_ID, retired: false }), [[key("pro-am"), am]]));
  for (const fact of ["you throw first", "Kilbirnie", "Tue", "Rook Calder", "WORLD RANK", "#12", "OPPONENT AVG", "96.1", "Slot fee", "£25", "Prize", "£500", "Take a slot · £25",
    "Glasgow", "Thu", "Travel", "£7", "You're booked that night", "Pros beaten", "1", "Prize money", "£300"]) assert.ok(t.includes(fact), fact);
  const futureAm = { ...am, week: 10 };
  const selected = render(h(M.ProAmNights, { saveId: SAVE_ID, retired: false }), [[key("pro-am", 10), futureAm]], `/career/${SAVE_ID}/pro-am?week=10&day=2`);
  assert.match(selected, /aria-pressed="true"[^>]*>[\s\S]*?Selected<\/button>/);
  const pro = { ...am, side: "PRO", nights: [], record: { slots: 0, prosBeaten: 0, prizePence: 0, nightsAsPro: 2, appearancePence: 180000, amateursBeatYou: 3 },
    booking: { id: "b", role: "PRO", town: "Stirling", dayOfWeek: 5, status: "PLAYED", pro: null, feePence: 0, prizePence: 0, appearancePence: 90000,
      result: { legs: [{ name: "Al Day", youWon: true }, { name: "Bo Hill", youWon: false }], beatenBy: 1, source: "SIM" } } };
  t = text(render(h(M.ProAmNights, { saveId: SAVE_ID, retired: false }), [[key("pro-am"), pro]]));
  for (const fact of ["YOU'RE THE PRO", "Stirling", "Fri", "Paid", "£900", "1 of 2 amateurs beaten", "Bo Hill: beat you", "nights as the pro", "2", "£1,800", "Amateurs beat you", "3"])
    assert.ok(t.includes(fact), fact);
});
