import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { format } from "date-fns";
import { ArrowLeft, Award, CalendarDays, Gauge, Images, Newspaper, Swords, Target, Trophy, Users } from "lucide-react";
import { ShareCardButton } from "@/components/ShareCardButton";
import { SessionView } from "@/features/practice/SessionView";
import "./match-centre.css";

type Side={name:string;pointsDelta:number|null;eloDelta:number|null};
type Detail={gameLogId?:number|null;key:string;mode:string;isCombined:boolean;isMulti?:boolean;playedAt:string;seasonName:string|null;gameType:string;notes:string|null;stake:number;winner:Side;loser:Side;participants:any[];stats:{winner:any;loser:any}|null;context?:{meetingNumber:number;winnerWinsBefore:number;loserWinsBefore:number}|null;poster?:{id:number;status:string;kicker:string;reason:string|null;createdAt:string}|null;report?:{records?:string[];headline:string;standfirst:string;paragraphs:string[];keyStats:{label:string;winner:string;loser:string}[]}|null;scoredLive?:boolean;legs?:{winner:number[];loser:number[];sets?:{winner:number;loser:number}|null;format?:{unit:"legs";bestOf:number}|{unit:"sets";bestOfSets:number;bestOfLegsPerSet:number}|null}|null};
/** "First to 3 sets, first to 3 legs per set" / "First to 2 legs": the scorer stores best-of counts, people read first to. */
const lengthText=(f:{unit:"legs";bestOf:number}|{unit:"sets";bestOfSets:number;bestOfLegsPerSet:number})=>{
  if(f.unit==="sets"){const s=Math.ceil(f.bestOfSets/2),l=Math.ceil(f.bestOfLegsPerSet/2);return `${s===1?"One set":`First to ${s} sets`}, ${l===1?"1 leg":`first to ${l} legs`} per set`;}
  const n=Math.ceil(f.bestOf/2);return n<=1?"1 leg":`First to ${n} legs`;
};
const labels:Record<string,string>={singles:"Singles",team:"Uneven Teams",doubles:"Doubles Event",shift_wars:"Shift Wars"};
const game=(s:string)=>s.replace(/^(team_|doubles_|shift_wars_)/,"").replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
const signed=(n:number|null,suffix="")=>n==null?"—":`${n>0?"+":""}${n}${suffix}`;
function checkout(x:any){if(x?.checkoutAttempts==null)return "—";if(!x.checkoutAttempts)return "0%";return `${Math.round(x.checkoutHits/x.checkoutAttempts*100)}%`;}
const PREVIEW:Detail={key:"league-1",mode:"singles",isCombined:false,playedAt:new Date().toISOString(),seasonName:"September 2026",gameType:"501",notes:"A tight league match decided by stronger finishing in the closing visits.",stake:20,winner:{name:"Graeme",pointsDelta:20,eloDelta:18},loser:{name:"Robert",pointsDelta:-20,eloDelta:-18},participants:[],stats:{winner:{darts:67,scores100:6,scores140:2,scores170:1,scores180:1,checkoutAttempts:7,checkoutHits:3},loser:{darts:63,scores100:3,scores140:1,scores170:0,scores180:0,checkoutAttempts:2,checkoutHits:0}},context:{meetingNumber:9,winnerWinsBefore:4,loserWinsBefore:4},legs:{winner:[21,24,22],loser:[],format:{unit:"legs",bestOf:5}}};

export default function MatchDetail(){
  const {key}=useParams<{key:string}>(); const [data,setData]=useState<Detail|null>(null); const [error,setError]=useState(""); const [darts,setDarts]=useState(false);
  // This component is reused across /match-centre/:key navigations (a param
  // change, not a remount) — previously neither `data` nor `error` was reset
  // when `key` changed, so (a) the previous match's result briefly stayed on
  // screen under the new URL while the new fetch was in flight, and (b) once
  // any single fetch failed, `error` stayed set forever for the rest of this
  // mounted instance — the success path only ever called setData, never
  // setError("") — so every later navigation to a perfectly valid match kept
  // showing the old error screen even after the new data had loaded fine.
  useEffect(()=>{setData(null);setError("");if(import.meta.env.DEV&&new URLSearchParams(location.search).get("preview")==="1"){setData(PREVIEW);return;}fetch(`/api/match-centre/${encodeURIComponent(key)}`).then(async r=>{if(!r.ok)throw new Error(r.status===404?"Match not found":"Unable to load match");return r.json();}).then(setData).catch(e=>setError(e.message));},[key]);
  if(error)return <div className="mc-shell"><Link href="/match-centre" className="md-back"><ArrowLeft size={15}/> Match Centre</Link><div className="mc-empty"><Swords/><strong>{error}</strong></div></div>;
  if(!data)return <div className="mc-shell"><div className="mc-empty">Loading match report…</div></div>;
  const statsAvailable=data.stats&&Object.values(data.stats.winner).some(v=>v!=null);
  return <div className="mc-shell md-shell">
    <Link href="/match-centre" className="md-back"><ArrowLeft size={15}/> Back to Match Centre</Link>
    <header className="md-hero">
      <div className="md-meta"><span>{labels[data.mode]??data.mode}</span>{data.isCombined&&<b>UNEVEN FORMAT</b>}{data.isMulti&&<b>MULTI-TEAM</b>}<span>{game(data.gameType)}</span>{data.scoredLive&&<b className="md-live-badge" title="Played on the TKDL scorer: its 180s and checkouts count toward league challenges"><Target size={11}/> SCORED LIVE</b>}</div>
      <div className="md-date"><CalendarDays size={14}/>{format(new Date(data.playedAt),"EEEE, d MMMM yyyy · HH:mm")}{data.seasonName&&<> · {data.seasonName}</>}</div>
      <div className="md-scoreboard">
        <div className="md-team winner"><small>WINNER</small><Trophy/><h1>{data.winner.name}</h1><div>{signed(data.winner.pointsDelta," PTS")} {data.winner.eloDelta!=null&&<span>{signed(data.winner.eloDelta," ELO")}</span>}</div></div>
        <div className="md-result-mark"><strong>DEF.</strong><span>{data.stake}</span><small>POINT MATCH</small></div>
        <div className="md-team loser"><small>RUNNER-UP</small><Swords/><h1>{data.loser.name}</h1><div>{signed(data.loser.pointsDelta," PTS")} {data.loser.eloDelta!=null&&<span>{signed(data.loser.eloDelta," ELO")}</span>}</div></div>
      </div>
    </header>
    {data.report&&<section className="md-panel md-report"><small className="md-report-kicker"><Newspaper size={13}/> MATCH REPORT</small>{(data.report.records??[]).map(r=><div key={r} className="md-report-record"><Trophy size={14}/> <span><b>LEAGUE RECORD</b> {r}</span></div>)}<h2 className="md-report-head">{data.report.headline}</h2><p className="md-report-sub">{data.report.standfirst}</p>{data.report.paragraphs.map((p,i)=><p key={i} className="md-report-p">{p}</p>)}{data.report.keyStats.length>0&&<div className="md-report-stats">{data.report.keyStats.map(k=><div key={k.label}><b>{k.winner}</b><span>{k.label}</span><b>{k.loser}</b></div>)}</div>}</section>}
    {statsAvailable&&<section className="md-panel"><h2><Target/> Match statistics{data.legs?.format&&<small className="md-format">{lengthText(data.legs.format)}</small>}</h2><div className="md-stat-head"><span>{data.winner.name}</span><b>STAT</b><span>{data.loser.name}</span></div>{data.legs&&(()=>{const L=data.legs!,avg=(a:number[])=>a.length?(Math.round(a.reduce((x,y)=>x+y,0)/a.length*10)/10).toString():"—",best=(a:number[])=>a.length?`${Math.min(...a)} darts`:"—";return [...(L.sets?[["Sets won",String(L.sets.winner),String(L.sets.loser)]]:[]),["Legs won",String(L.winner.length),String(L.loser.length)],["Darts per leg won",avg(L.winner),avg(L.loser)],["Best leg",best(L.winner),best(L.loser)]].map(([label,w,l])=><div className="md-stat" key={label}><strong>{w}</strong><span>{label}</span><strong>{l}</strong></div>);})()}{[[data.legs?`Total darts (${data.legs.winner.length+data.legs.loser.length} legs)`:"Total darts (all legs)","darts"],["100+ scores","scores100"],["140+ scores","scores140"],["170+ scores","scores170"],["180s","scores180"]].map(([label,k])=><div className="md-stat" key={k}><strong>{data.stats!.winner[k]??"—"}</strong><span>{label}</span><strong>{data.stats!.loser[k]??"—"}</strong></div>)}<div className="md-stat"><strong>{checkout(data.stats!.winner)}</strong><span>Checkout rate</span><strong>{checkout(data.stats!.loser)}</strong></div></section>}
    {data.context&&<section className="md-panel"><h2><Swords/> Rivalry entering the match</h2><div className="md-rivalry"><div><small>{data.winner.name}</small><strong>{data.context.winnerWinsBefore}</strong><span>previous wins</span></div><div><small>MEETING</small><strong>#{data.context.meetingNumber}</strong><span>{data.context.meetingNumber===1?"First recorded meeting":"recorded head-to-head"}</span></div><div><small>{data.loser.name}</small><strong>{data.context.loserWinsBefore}</strong><span>previous wins</span></div></div></section>}
    {data.participants.length>0&&<section className="md-panel"><h2><Users/> Result settlement</h2><div className="md-settlement">{data.participants.map((p,i)=><div key={i}><div><small>{p.team==="winner"?"WINNING SIDE":"OPPOSITION"}</small><strong>{p.playerName}</strong>{p.fieldedCount&&<span>{p.fieldedCount} darts in rotation</span>}</div><b className={(p.pointsDelta??0)>=0?"positive":"negative"}>{signed(p.pointsDelta," pts")}</b><b>{signed(p.eloDelta," Elo")}</b></div>)}</div></section>}
    <section className="md-panel md-media-panel"><div><h2><Images/> Match media</h2><p>{data.poster?"The final result is saved in the Poster Library and can be recreated at full resolution.":"Create a result poster from this match report. It will use the same TKDL broadcast styling."}</p></div><div className="md-media-actions"><ShareCardButton filename={`tkdl-${data.key}`} label={data.poster?"Open result poster":"Create result poster"} spec={{eyebrow:`TKDL · ${labels[data.mode]??data.mode}`,title:`${data.winner.name} beat ${data.loser.name}`,subtitle:`${game(data.gameType)} · ${data.stake} points at stake`,badge:data.poster?.kicker??"Final result",accent:data.mode==="shift_wars"?"#a855f7":data.mode==="doubles"?"#0066ff":"#ff005c",secondaryAccent:"#ffd24a",versus:{sideA:data.winner.name,sideB:data.loser.name},stats:[{label:"Winner",value:data.winner.name},{label:"Opposition",value:data.loser.name},{label:"Stake",value:String(data.stake)}]}}/><Link href="/posters" className="md-library-link">Poster Library</Link></div></section>
    <section className="md-summary-grid"><div><Award/><small>COMPETITION</small><strong>{labels[data.mode]??data.mode}</strong></div><div><Gauge/><small>FORMAT</small><strong>{game(data.gameType)}{data.legs?.format&&(data.legs.format.unit==="sets"||data.legs.format.bestOf>1)?` · ${lengthText(data.legs.format)}`:""}</strong></div><div><CalendarDays/><small>SEASON</small><strong>{data.seasonName??"Historical result"}</strong></div></section>
    {data.gameLogId&&<button type="button" className="md-darts" onClick={()=>setDarts(true)}><Target size={16}/> See every dart</button>}
    {darts&&data.gameLogId&&<SessionView sessionId={data.gameLogId} log onClose={()=>setDarts(false)}/>}
    {data.notes&&<section className="md-panel"><h2>Match notes</h2><p className="md-notes">{data.notes}</p></section>}
  </div>;
}
