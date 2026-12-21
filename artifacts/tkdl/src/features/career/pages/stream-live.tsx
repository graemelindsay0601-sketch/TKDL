import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CareerScorerStage } from "../scorer-stage";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Heart, Loader2, Radio, Sparkles, Star } from "lucide-react";
import { GameScorer } from "@/components/game-scorer";
import type { Dart } from "@/lib/darts-rules";
import { careerKey, streamingApi, useStreaming, useStreamSession, errorMessage, type ChatEvent, type StreamSession } from "../api";
import { CareerError, CareerLoading } from "../components";
import { careerBotVisit, careerGameType, recoveryFromLog, scorerLength, shouldCheckpoint } from "../live-model";
import { formatPence } from "../model";
import type { ShellContext } from "../shell";
import type { LiveSession } from "../types";
import { DrillScorer } from "./drill-scorer";
import { RaidPicker, RecapList, StreamHud } from "./stream-hud";
import "./streaming.css";

const money = (p: number) => formatPence(p);

function ChatLine({ e }: { e: ChatEvent }) {
  if (e.kind === "CHAT") return <li className="dc-chat__line">{e.role && <i className="dc-chat__badge" data-role={e.role}>{e.role}</i>}<b>{e.user}</b> {e.text}</li>;
  if (e.kind === "ALERT") return <li className="dc-chat__alert" data-kind="ALERT"><Sparkles aria-hidden /> {e.text}</li>;
  if (e.kind === "FOLLOW") return <li className="dc-chat__note"><Heart aria-hidden /> {e.user} followed</li>;
  if (e.kind === "SUB") return <li className="dc-chat__alert" data-kind="SUB"><Star aria-hidden /> <b>{e.user}</b> subscribed{e.months > 1 ? ` for ${e.months} months` : ""}!</li>;
  if (e.kind === "BITS") return <li className="dc-chat__alert" data-kind="BITS"><Sparkles aria-hidden /> <b>{e.user}</b> cheered {e.pence} bits <span>{e.text}</span></li>;
  if (e.kind === "PLEDGE") return <li className="dc-chat__alert" data-kind="PLEDGE"><Sparkles aria-hidden /> <b>{e.user}</b> pledged {e.pence} bits <span>{e.text}</span></li>;
  return <li className="dc-chat__alert" data-kind="SUPERCHAT"><b>{e.user}</b> <em>{money(e.pence)}</em><span>{e.text}</span></li>;
}

/**
 * A live DartCast stream: the scorer is the stream (you against a viewer, first to two legs), chat runs alongside. After each
 * visit the darts go to the server, which replays them and sends back chat, cheers, follows and the viewer count. When the
 * match is over the stream ends and you see the night's numbers.
 */
export function StreamLivePage({ ctx, streamId }: { ctx: ShellContext; streamId: string }) {
  const id = ctx.save.id, q = useStreamSession(id, streamId), client = useQueryClient(), look = useStreaming(id).data?.look;
  const [session, setSession] = useState<StreamSession | null>(null);
  const [chat, setChat] = useState<ChatEvent[]>([]);
  const [fresh, setFresh] = useState<ChatEvent[]>([]);
  const [answering, setAnswering] = useState(false);
  const [message, setMessage] = useState("");
  const [ending, setEnding] = useState(false);
  const log = useRef<Dart[]>([]), queue = useRef<Promise<void>>(Promise.resolve()), chatBox = useRef<HTMLOListElement>(null);
  useEffect(() => { if (q.data && !session) { setSession(q.data); setChat(q.data.chat); log.current = q.data.darts as Dart[];
    // A fresh stream: show the opening alerts (go-live notification, an incoming raid, VIPs arriving) on the overlay.
    if (q.data.status === "LIVE" && q.data.processedVisits === 0) setFresh(q.data.chat); } }, [q.data, session]);
  useEffect(() => { chatBox.current?.scrollTo({ top: chatBox.current.scrollHeight }); }, [chat]);

  const send = useCallback((darts: Dart[]) => {
    queue.current = queue.current.then(async () => {
      try {
        const r = await streamingApi.darts(id, streamId, darts);
        setSession(prev => {
          // King of the Oche: a new viewer means a fresh leg (the scorer remounts on the round).
          if (prev && r.session.round !== prev.round) log.current = r.session.darts as Dart[];
          return r.session;
        });
        if (r.events.length) { setFresh(r.events); setChat(c => [...c, ...r.events].slice(-150)); }
        if (r.session.status === "ENDED") await client.invalidateQueries({ queryKey: careerKey(id) });
      } catch (e) { setMessage(errorMessage(e)); }
    });
  }, [id, streamId, client]);
  const liveSession = useMemo(() => session?.challenger.bot ? { bot: session.challenger.bot, format: session.format } as unknown as LiveSession : null, [session]);
  const onDartLog = useCallback((darts: Dart[]) => {
    log.current = darts;
    if (session && session.status === "LIVE" && !session.drill && shouldCheckpoint(session.format, session.firstThrower, darts)) send(darts);
  }, [session, send]);
  const botVisitPlanner = useCallback((c: { remaining: number; opened: boolean }) => careerBotVisit(liveSession!, session!.firstThrower, log.current, c), [liveSession, session]);
  const initialRecovery = useMemo(() => session && !session.drill && (session.darts as Dart[]).length ? recoveryFromLog(session.format, session.firstThrower, session.darts as Dart[]) : null,
    // Only for the session (and King of the Oche round) we opened with: later updates come from the scorer itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.id, session?.round]);

  const answer = useCallback((accept: boolean) => {
    setAnswering(true);
    streamingApi.answerRequest(id, streamId, accept).then(setSession).catch(e => setMessage(errorMessage(e))).finally(() => setAnswering(false));
  }, [id, streamId]);
  if (q.isLoading || (!session && !q.error)) return <CareerLoading />;
  if (q.error || !session) return <CareerError error={q.error} onRetry={() => q.refetch()} />;
  const t = session.tally, over = session.status === "ENDED", king = session.streamFormat === "KING", inv = session.streamFormat === "INVITATIONAL", drill = session.drill;
  const cupNight = session.streamFormat === "CUP", cupRounds = session.kingRounds;
  const cupRound = (r: number) => { const left = cupRounds - r; return left === 1 ? "Final" : left === 2 ? "Semi-final" : left === 3 ? "Quarter-final" : "Round of 16"; };
  const cupWins = session.rounds.filter(r => r.result === "WON").length;
  const ROUND_NAMES = ["Quarter-final", "Semi-final", "Final"];
  const invWins = session.rounds.filter(r => r.result === "WON").length;
  const title = drill ? <><b>{session.formatName}</b> <small>{drill.kind === "SCORING" ? `target average ${drill.targetAverage}` : drill.kind === "CHECKOUTS" ? `finishes ${drill.targets.join(", ")}` : "D1 to the bull"}</small></>
    : king ? <><b>{session.handle}</b> vs <b>{session.challenger.name}</b> <small>King of the Oche · viewer {session.round + 1} of {session.kingRounds} · one leg · they average about {session.challenger.avg}</small></>
    : session.streamFormat === "SUBATHON" || session.streamFormat === "MARATHON" ? <><b>{session.handle}</b> vs <b>{session.challenger.name}</b> <small>{session.formatName} · game {session.round + 1} · one leg · {t.ov?.marathon?.visitsLeft ?? 0} visits on the clock</small></>
    : cupNight ? <><b>{session.handle}</b> vs <b>{session.challenger.name}</b> <small>Creator Cup · {cupRound(session.round)} · first to {session.format.unit === "LEGS" ? (session.format.bestOfLegs + 1) / 2 : "?"} · they average about {session.challenger.avg}</small></>
    : inv ? <><b>{session.handle}</b> vs <b>{session.challenger.name}</b> <small>DartCast Invitational · {ROUND_NAMES[session.round]} · first to 2 · they average about {session.challenger.avg}</small></>
    : <><b>{session.handle}</b> vs <b>{session.challenger.name}</b> <small>first to 2 · they average about {session.challenger.avg}</small></>;
  const headline = drill ? (session.result === "WON" ? `${session.formatName}: done it!` : session.result === "LOST" ? `${session.formatName}: not this time` : "Stream ended")
    : session.streamFormat === "WATCHALONG" ? `Watch-along: ${session.challenger.name}`
    : session.streamFormat === "SUBATHON" || session.streamFormat === "MARATHON" ? `${session.formatName}: ${cupWins} of ${session.rounds.length} legs won${t.ov?.marathon?.targetHit ? ", target smashed!" : ""}`
    : cupNight ? (cupWins >= cupRounds ? "Creator Cup champion! 🏆" : `Out in the ${cupRound(cupWins).toLowerCase()}`)
    : inv ? (invWins >= 3 ? "DartCast Invitational champion!" : `Out in the ${ROUND_NAMES[Math.min(2, invWins)].toLowerCase()}`)
    : king ? (session.result === "WON" ? `King of the Oche: all ${session.kingRounds} seen off` : `${session.rounds.filter(r => r.result === "WON").length} viewer${session.rounds.filter(r => r.result === "WON").length === 1 ? "" : "s"} seen off`)
    : session.result === "WON" ? `You beat ${session.challenger.name}` : session.result === "LOST" ? `${session.challenger.name} beat you` : "Stream ended";
  return (
    <div className="dc dc--live">
      <header className="dc__bar">
        <Link className="dc__logo" href={`/career/${id}/streaming`}><Radio aria-hidden /><span>Dart<b>Cast</b></span></Link>
        <div className="dc__channel-ident">
          <span className="dc__channel-mark" aria-hidden>{session.handle.slice(0, 1).toUpperCase()}</span>
          <span><b>{session.handle}</b><small>THE OCHE · LIVE MATCH NIGHT</small></span>
        </div>
        <div className="dc__broadcast-status">
          <span className="dc__badge" data-live={!over || undefined}><i aria-hidden />{over ? "ENDED" : "LIVE"}</span>
          <span className="dc__viewers"><Eye aria-hidden /> {t.viewers.toLocaleString("en-GB")} <small>watching</small></span>
        </div>
      </header>
      <div className="dc-live" data-look={look?.theme} style={look ? { ["--look-accent" as string]: look.accent } : undefined}>
        <section className="dc-live__stage" aria-label="Stream">
          <div className="dc-live__title">{title}</div>
          {session.campaign && <aside className="dc__note" aria-label="Sponsored stream campaign">
            <b>Sponsored by {session.campaign.sponsorName}</b> · {session.campaign.brief} · {money(session.campaign.rewardPence)} on completion
          </aside>}
          {(king || inv || cupNight) && session.rounds.length > 0 && <ol className="dc-live__rounds" aria-label="Rounds so far">{session.rounds.map((r, i) => <li key={i} data-result={r.result}>{inv ? `${ROUND_NAMES[i]}: ` : cupNight ? `${cupRound(i)}: ` : ""}{r.challenger} {r.result === "WON" ? (inv || cupNight ? "beaten" : "seen off") : "won"}</li>)}</ol>}
          {!over && drill && <StreamHud inline session={session} chat={chat} fresh={fresh} onAnswer={answer} answering={answering} />}
          {!over && drill ? <div className="dc-live__scorer">
            <DrillScorer key={session.id} spec={drill} initialDarts={session.darts as Dart[]} onVisit={send} />
          </div> : !over ? <CareerScorerStage title={`${session.handle} vs ${session.challenger.name}`}
            hud={<StreamHud session={session} chat={chat} fresh={fresh} onAnswer={answer} answering={answering} />}>
            <GameScorer key={`${session.id}:${session.round}`} shadowFeed={{ source: "career", ref: `career:${String(`${session.id}:${session.round}`)}`, playerIds: "me" }} p1Name={session.handle} p2Name={session.challenger.name} gameType={careerGameType(session.format as LiveSession["format"])}
              botConfig={session.challenger.bot!.config} firstThrower={session.firstThrower} {...scorerLength(session.format as LiveSession["format"])}
              initialRecovery={initialRecovery} onRecoveryState={() => { /* the server keeps the stream's dart log */ }}
              botVisitPlanner={botVisitPlanner} onDartLog={onDartLog} onWin={() => send(log.current)} onAbandon={() => setEnding(true)} />
          </CareerScorerStage> : <div className="dc-live__summary">
            <h2>{headline}</h2>
            <dl>
              <div><dt>Peak viewers</dt><dd>{t.peak}</dd></div>
              <div><dt>New followers</dt><dd>+{session.followersGained ?? 0}</dd></div>
              <div><dt>Bits</dt><dd>{money(t.bitsPence)}</dd></div>
              <div><dt>Super chats</dt><dd>{money(t.superchatsPence)}</dd></div>
              {t.raisedPence !== undefined ? <div><dt>Raised for charity</dt><dd>{money(t.raisedPence)}</dd></div> : null}
              {t.pledgedPence ? <div><dt>Pledges</dt><dd>{money(t.pledgedPence)}{session.result === "WON" ? "" : " (not paid)"}</dd></div> : null}
              <div><dt>New subs</dt><dd>{t.subs}</dd></div>
              <div><dt>Earned</dt><dd>{money(session.incomePence ?? 0)}</dd></div>
            </dl>
            <RecapList session={session} />
            <RaidPicker saveId={id} session={session} onRaided={setSession} />
            {session.poll && <div className="dc-live__poll"><h3>Chat's vote for next time</h3><ul>{[...session.poll.options].sort((a, b) => b.share - a.share).map(o =>
              <li key={o.key} data-winner={o.key === session.poll!.winner || undefined}><span>{o.name}</span><span className="dc-live__bar"><span style={{ width: `${o.share}%` }} /></span><b>{o.share}%</b></li>)}</ul>
              <p className="dc__note">Stream what chat picked and more of them turn up.</p></div>}
            {session.tier === "NEWCOMER" && <p className="dc__note">Bits and super chats start once you're an Affiliate (50 followers).</p>}
            <Link className="dc__go" href={`/career/${id}/streaming`}>Back to your channel</Link>
          </div>}
          {!over && <div className="dc-live__meta">
            <span>{money(t.bitsPence + t.superchatsPence)} in cheers so far · +{t.followersGained} followers · {t.subs} subs</span>
            {ending ? <span>End the stream now? <button type="button" className="dc__link" onClick={() => streamingApi.end(id, streamId).then(s => { setSession(s); return client.invalidateQueries({ queryKey: careerKey(id) }); }).catch(e => setMessage(errorMessage(e)))}>End stream</button>
              <button type="button" className="dc__link" onClick={() => setEnding(false)}>Keep going</button></span>
              : <button type="button" className="dc__link" onClick={() => setEnding(true)}>End stream</button>}
          </div>}
          {message && <p className="dc__warn" role="alert">{message}</p>}
        </section>
        <aside className="dc-chat" aria-label="Stream chat">
          <h2>Stream chat</h2>
          <ol ref={chatBox} aria-live="polite">{chat.map((e, i) => <ChatLine key={i} e={e} />)}</ol>
          {!over && <p className="dc-chat__wait">{session.status === "LIVE" ? <><Loader2 aria-hidden className="animate-spin" /> chat is watching your darts</> : null}</p>}
        </aside>
      </div>
    </div>
  );
}
