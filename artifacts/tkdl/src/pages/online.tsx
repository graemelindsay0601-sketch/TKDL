import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useListPlayers } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Camera, CameraOff, Smartphone, Share2, Flashlight, SwitchCamera } from "lucide-react";
import * as Caller from "@/lib/caller-pack";
import { BoardCams, newCid, openCamera, type Client } from "@/lib/online-rtc";
import { useFeature } from "@/lib/useFeature";
import "./play-wizard.css";
import "@/styles/online.css";

/**
 * Online play: two players on their own devices. Each types their own visits; the match lives on the server and
 * both screens update together (a live stream, with a slower check-in as a fallback). Board camera comes next.
 */

type Visit = { leg: number; seat: 0 | 1; score: number; left: number; bust: boolean; checkout: boolean; at: string };
type Match = {
  id: number; code: string; status: "waiting" | "live" | "finished" | "abandoned"; version: number;
  settings: { start: 301 | 501; legs: number; doubleOut: boolean };
  state: { leg: number; turn: 0 | 1; remaining: [number, number]; legsWon: [number, number]; visits: Visit[]; query: { visit: number; by: 0 | 1 } | null; winner: 0 | 1 | null };
  players: { id: number; name: string; avg: number }[];
  winnerId: number | null;
};
type Me = { allowed: boolean; loggedIn: boolean; me?: number; matches: Match[] };

async function api<T>(url: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const r = await fetch(url, { method, credentials: "include", headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error ?? "Something went wrong");
  return d as T;
}

export default function OnlinePage() {
  const params = useParams<{ id?: string; key?: string }>();
  const [loc] = useLocation();
  if (loc.startsWith("/online/cam")) return <OnlineCamera initialKey={params.key ?? ""} />;
  return params.id ? <OnlineMatch id={Number(params.id)} /> : <OnlineLobby />;
}

// ── Lobby: challenge someone, answer a challenge, rejoin ──
function OnlineLobby() {
  const [, nav] = useLocation();
  const { toast } = useToast();
  const [me, setMe] = useState<Me | null>(null);
  const { data: playersData } = useListPlayers();
  const players = ((playersData ?? []) as { id: number; name: string; points: number; isActive?: boolean; avatarUpdatedAt?: string | null }[]).filter(p => p.isActive !== false);
  const [opp, setOpp] = useState<number | null>(null);
  const [start, setStart] = useState<301 | 501>(501);
  const [legs, setLegs] = useState(3);
  const [doubleOut, setDoubleOut] = useState(true);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => api<Me>("/api/online/me").then(setMe).catch(() => setMe({ allowed: false, loggedIn: false, matches: [] })), []);
  useEffect(() => { void reload(); const t = window.setInterval(reload, 15000); return () => window.clearInterval(t); }, [reload]);

  if (!me) return <div className="msw"><div className="msw-bg" /><div className="ol-empty">Loading…</div></div>;
  if (!me.loggedIn) return <div className="msw"><div className="msw-bg" /><div className="msw-big">Play<br /><span>online</span></div><p className="ol-note">Log in to play online, so the other player knows it's really you.</p></div>;
  if (!me.allowed) return <div className="msw"><div className="msw-bg" /><div className="msw-big">Play<br /><span>online</span></div><p className="ol-note">Online play is still being tested. It'll appear here when it's switched on for you.</p></div>;

  const challenge = async () => {
    if (!opp) return;
    setBusy(true);
    try { const m = await api<Match>("/api/online/matches", { opponentId: opp, start, legs, doubleOut }); nav(`/online/${m.id}`); }
    catch (e) { toast({ title: "Couldn't send it", description: (e as Error).message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const join = async (c: string) => {
    setBusy(true);
    try { const m = await api<Match>("/api/online/join", { code: c }); nav(`/online/${m.id}`); }
    catch (e) { toast({ title: "Couldn't join", description: (e as Error).message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const open = me.matches.filter(m => m.status === "waiting" || m.status === "live");
  const opponentName = (m: Match) => m.players.find(p => p.id !== me.me)?.name ?? "Opponent";

  return (
    <div className="msw ol">
      <div className="msw-bg" />
      <div className="msw-big">Play from<br /><span>anywhere</span></div>
      <p className="msw-lead">You each throw at your own board and type your own visits. Both screens update together.</p>

      {open.length > 0 && <>
        <div className="msw-lbl">Your matches</div>
        <div className="ol-list">
          {open.map(m => {
            const invited = m.status === "waiting" && m.players[1].id === me.me;
            return (
              <button key={m.id} type="button" className={`ol-row ${invited ? "hot" : ""}`} onClick={() => (invited ? join(m.code) : nav(`/online/${m.id}`))}>
                <div><b>{opponentName(m)}</b><small>{m.settings.start} · best of {m.settings.legs} · {m.status === "waiting" ? (invited ? "challenged you" : "waiting for them") : `${m.state.legsWon[0]}–${m.state.legsWon[1]} in legs`}</small></div>
                <span>{invited ? "ACCEPT" : m.status === "live" ? "REJOIN" : "OPEN"}</span>
              </button>
            );
          })}
        </div>
      </>}

      <div className="msw-lbl">Challenge</div>
      <div className="msw-grid">
        {players.filter(p => p.id !== me.me).sort((a, b) => (b.points ?? 0) - (a.points ?? 0)).map(p => (
          <button type="button" key={p.id} className={`msw-pl ${opp === p.id ? "p2" : ""}`} onClick={() => setOpp(p.id)}>
            <div className="a">{p.avatarUpdatedAt ? <img src={`/api/players/${p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`} alt="" /> : p.name[0]?.toUpperCase()}</div>
            <b>{p.name}</b><small>{p.points} pts</small>
          </button>
        ))}
      </div>

      <div className="msw-lbl">Game</div>
      <div className="msw-fmt ol-fmt">
        {([501, 301] as const).map(v => <button key={v} type="button" className={start === v ? "on" : ""} onClick={() => setStart(v)}>{v}</button>)}
        {[1, 3, 5].map(v => <button key={`l${v}`} type="button" className={legs === v ? "on" : ""} onClick={() => setLegs(v)}>{v === 1 ? "1 leg" : `Best of ${v}`}</button>)}
        <button type="button" className={doubleOut ? "on" : ""} onClick={() => setDoubleOut(d => !d)}>Double out</button>
      </div>

      <div className="msw-lbl">Got a code?</div>
      <div className="ol-code-in">
        <input value={code} onChange={e => setCode(e.target.value.toUpperCase().slice(0, 4))} placeholder="K73Q" aria-label="Match code" />
        <button type="button" disabled={code.length !== 4 || busy} onClick={() => join(code)}>JOIN</button>
      </div>

      {me && (me as Me & { me?: number }).me && <AdminTesters />}

      <div className="msw-cta-space" />
      <button type="button" className="msw-cta" disabled={!opp || busy} onClick={challenge}>
        {opp ? `Challenge ${players.find(p => p.id === opp)?.name ?? ""}` : "Pick who to play"}
      </button>
    </div>
  );
}

/** Admins: pick who can try online play before it's live for everyone. Shows only for admins. */
function AdminTesters() {
  const [ids, setIds] = useState<number[] | null>(null);
  const { data } = useListPlayers();
  const players = ((data ?? []) as { id: number; name: string; isActive?: boolean }[]).filter(p => p.isActive !== false);
  useEffect(() => { api<{ testers: number[] }>("/api/admin/online/testers").then(d => setIds(d.testers)).catch(() => setIds(null)); }, []);
  if (ids === null) return null;
  const toggle = async (id: number) => {
    const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
    setIds(next);
    await api("/api/admin/online/testers", { testers: next }, "PUT").catch(() => {});
  };
  return (
    <>
      <div className="msw-lbl">Admin · who can try it</div>
      <div className="ol-testers">
        {players.map(p => <button key={p.id} type="button" className={ids.includes(p.id) ? "on" : ""} onClick={() => toggle(p.id)}>{p.name}</button>)}
      </div>
    </>
  );
}

// ── The match ──
function OnlineMatch({ id }: { id: number }) {
  const [, nav] = useLocation();
  const { toast } = useToast();
  const [m, setM] = useState<Match | null>(null);
  const [meId, setMeId] = useState<number | null>(null);
  const [online, setOnline] = useState<number[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const cid = useRef(newCid()).current;
  const camsRef = useRef<BoardCams | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [camMode, setCamMode] = useState<"off" | "phone" | "other">("off");
  const [camKey, setCamKey] = useState<string | null>(null);
  const [linkState, setLinkState] = useState("");
  const [entry, setEntry] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lastVersion = useRef(0);

  useEffect(() => { api<Me>("/api/online/me").then(d => setMeId(d.me ?? null)).catch(() => {}); }, []);

  // Live updates: a stream from the server; if it drops, check in every few seconds until it's back.
  useEffect(() => {
    let es: EventSource | null = null; let poll: number | undefined; let closed = false;
    const take = (x: Match) => { if (x.version >= lastVersion.current) { lastVersion.current = x.version; setM(x); } };
    const startPoll = () => { if (poll) return; poll = window.setInterval(() => api<Match>(`/api/online/matches/${id}`).then(take).catch(() => {}), 3000); };
    const connect = () => {
      if (closed) return;
      es = new EventSource(`/api/online/matches/${id}/stream?cid=${cid}&role=player`, { withCredentials: true });
      es.addEventListener("match", e => { take(JSON.parse((e as MessageEvent).data)); if (poll) { window.clearInterval(poll); poll = undefined; } });
      es.addEventListener("presence", e => { const d = JSON.parse((e as MessageEvent).data); setOnline(d.online ?? []); setClients(d.clients ?? []); });
      es.addEventListener("signal", e => { const d = JSON.parse((e as MessageEvent).data); void camsRef.current?.handle(d.from, d.data); });
      es.onerror = () => { startPoll(); es?.close(); window.setTimeout(connect, 4000); };
    };
    api<Match>(`/api/online/matches/${id}`).then(take).catch(e => setErr((e as Error).message));
    connect();
    return () => { closed = true; es?.close(); if (poll) window.clearInterval(poll); };
  }, [id, cid]);

  // Board cameras: video goes straight between the devices; the server only passes the set-up messages.
  useEffect(() => {
    if (!meId) return;
    const cams = new BoardCams(cid, meId, (to, data) => { void fetch(`/api/online/matches/${id}/signal`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: cid, to, data }) }); });
    cams.onRemote = setRemote;
    cams.onState = setLinkState;
    camsRef.current = cams;
    return () => { cams.stop(); camsRef.current = null; };
  }, [id, cid, meId]);
  useEffect(() => { camsRef.current?.setClients(clients); }, [clients]);
  const setCamera = async (mode: "off" | "phone" | "other") => {
    if (mode === "phone") {
      try { const st = await openCamera(); setLocal(st); camsRef.current?.setLocal(st); }
      catch { toast({ title: "Camera", description: "Couldn't open the camera. Check the browser has permission to use it.", variant: "destructive" }); return; }
    } else { local?.getTracks().forEach(t => t.stop()); setLocal(null); camsRef.current?.setLocal(null); }
    if (mode === "other" && !camKey) api<{ key: string }>(`/api/online/matches/${id}/camera-key`, {}).then(d => setCamKey(d.key)).catch(() => {});
    setCamMode(mode);
    void fetch(`/api/online/matches/${id}/client`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ cid, camOn: mode === "phone" }) });
  };

  // Recorded caller (if switched on): the score of each new visit, then "you require" for whoever's up, then game shot.
  const callerPack = useFeature("caller_voice");
  const heard = useRef<number | null>(null);
  useEffect(() => {
    if (!m) return;
    const n = m.state.visits.length;
    if (heard.current === null) { heard.current = n; return; }
    if (n > heard.current && callerPack && Caller.isCallerOn()) {
      const v = m.state.visits[n - 1];
      if (v.checkout) Caller.call([m.state.winner !== null ? "game_shot_match" : "game_shot_leg"]);
      else {
        const nextSeat = m.state.turn;
        Caller.call([...Caller.visitKeys(v.score, v.left), ...Caller.requireKeys(m.players[nextSeat].name, m.state.remaining[nextSeat])]);
      }
    }
    heard.current = n;
  }, [m, callerPack]);

  const seat: 0 | 1 | null = m && meId ? (m.players[0].id === meId ? 0 : m.players[1].id === meId ? 1 : null) : null;
  const other = seat === null ? 1 : seat === 0 ? 1 : 0;

  const post = async (path: string, body: unknown = {}) => {
    setBusy(true);
    try { const x = await api<Match>(`/api/online/matches/${id}/${path}`, body); if (x.version >= lastVersion.current) { lastVersion.current = x.version; setM(x); } return true; }
    catch (e) { toast({ title: "Online match", description: (e as Error).message, variant: "destructive" }); return false; }
    finally { setBusy(false); }
  };
  const submit = async () => {
    const score = Number(entry || "0");
    if (await post("visit", { score })) setEntry("");
  };

  if (err) return <div className="msw"><div className="msw-bg" /><div className="ol-empty">{err}</div></div>;
  if (!m || seat === null) return <div className="msw"><div className="msw-bg" /><div className="ol-empty">Connecting…</div></div>;

  const opp = m.players[other];
  const oppHere = online.includes(opp.id);
  const visitsThisLeg = m.state.visits.filter(v => v.leg === m.state.leg);
  const last = m.state.visits[m.state.visits.length - 1];
  const myTurn = m.status === "live" && m.state.turn === seat;
  const queriedMine = m.state.query && last && last.seat === seat && m.state.query.by === other;
  const label = (v: Visit) => (v.bust ? "Bust" : v.checkout ? `${v.score} checkout` : v.score === 0 ? "No score" : String(v.score));

  return (
    <div className="msw ol ol-match">
      <div className="msw-bg" />
      <div className="msw-hdr">
        <button type="button" className="msw-x" aria-label="Back" onClick={() => nav("/online")}>‹</button>
        <div className="t">{m.settings.start} · leg {m.state.leg} · online</div>
        <div className={`ol-live ${oppHere ? "" : "off"}`}><i />{oppHere ? `${opp.name.toUpperCase()} HERE` : `${opp.name.toUpperCase()} AWAY`}</div>
      </div>

      <BoardView remote={remote} local={local} oppName={opp.name} oppLeft={m.state.remaining[other]} oppLegs={m.state.legsWon[other]}
        oppCam={clients.some(c => c.playerId === opp.id && c.camOn)} oppThrowing={m.status === "live" && m.state.turn === other} small={myTurn} linkState={linkState} />
      <div className="ol-camseg" role="group" aria-label="Your board camera">
        {([["off", "Off", CameraOff], ["phone", "This phone", Camera], ["other", "2nd device", Smartphone]] as const).map(([k, t, Icon]) => (
          <button key={k} type="button" className={camMode === k ? "on" : ""} onClick={() => void setCamera(k)}><Icon size={15} />{t}</button>
        ))}
      </div>
      {camMode === "other" && (
        <div className="ol-camkey">
          <div className="l">
            <small>Camera code</small>
            <em>{camKey ?? "······"}</em>
            <p>{clients.some(c => c.playerId === meId && c.role === "camera")
              ? <><i className="ok" />Camera connected</>
              : <>Open <b>{window.location.host}/online/cam</b> on your other phone or tablet</>}</p>
          </div>
          <button type="button" disabled={!camKey} onClick={() => { const url = `${window.location.origin}/online/cam/${camKey}`; if (navigator.share) void navigator.share({ title: "TKDL board camera", url }).catch(() => {}); else void navigator.clipboard?.writeText(url); }}><Share2 size={16} />Share</button>
        </div>
      )}

      {m.status === "waiting" && (
        <div className="ol-wait">
          <b>Waiting for {opp.name}</b>
          <p>They've had a notification. Or send them this code to enter under Play online:</p>
          <div className="ol-code">{m.code}</div>
        </div>
      )}

      <div className="ol-sc">
        {[0, 1].map(s => {
          const p = m.players[s as 0 | 1];
          const on = m.status === "live" && m.state.turn === s;
          return (
            <div key={s} className={on ? "on" : ""}>
              <b>{p.name}{s === seat ? " · you" : ""}{on ? (s === seat ? " · your throw" : " · throwing") : ""}</b>
              <strong>{m.state.remaining[s as 0 | 1]}</strong>
              <small>LEGS {m.state.legsWon[s as 0 | 1]} · AVG {p.avg.toFixed(1)}</small>
            </div>
          );
        })}
      </div>

      {last && m.status !== "waiting" && (
        <div className="ol-feed"><span>{m.players[last.seat].name} {last.checkout ? "checked out" : "scored"}</span><em>{label(last)}</em></div>
      )}

      {queriedMine && (
        <div className="ol-query">
          <b>{opp.name} queried your {label(last!)}</b>
          <p>If it was wrong, undo it and enter the right score.</p>
          <button type="button" disabled={busy} onClick={() => post("undo")}>UNDO MY {label(last!).toUpperCase()}</button>
        </div>
      )}

      {m.status === "live" && !myTurn && (
        <>
          <div className="ol-waitbar">◷ {opp.name.toUpperCase()} IS THROWING…</div>
          {last && last.seat === seat && !queriedMine && <button type="button" className="ol-qbtn" disabled={busy} onClick={() => post("undo")}>Undo my {label(last)}</button>}
        </>
      )}

      {m.status === "live" && last && last.seat === other && !m.state.query && (
        <button type="button" className="ol-qbtn" disabled={busy} onClick={() => post("query")}>Query {opp.name}'s {label(last)}</button>
      )}
      {m.status === "live" && last && last.seat === other && m.state.query && m.state.query.by === seat && (
        <div className="ol-feed"><span>You queried {opp.name}'s {label(last)}</span><em>WAITING</em></div>
      )}

      {myTurn && (
        <div className="ol-pad">
          <div className="ol-entry"><span>Your visit</span><b>{entry || "0"}</b></div>
          <div className="ol-keys">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(k => <button key={k} type="button" onClick={() => setEntry(e => (e + k).replace(/^0+/, "").slice(0, 3))}>{k}</button>)}
            <button type="button" className="sm" onClick={() => setEntry(e => e.slice(0, -1))}>⌫</button>
            <button type="button" onClick={() => setEntry(e => (e ? (e + "0").slice(0, 3) : "0"))}>0</button>
            <button type="button" className="ok" disabled={busy || Number(entry || 0) > 180} onClick={submit}>{entry ? "ENTER" : "NO SCORE"}</button>
          </div>
          {m.state.remaining[seat] <= 170 && <p className="ol-hint">You need {m.state.remaining[seat]}. Type the full visit; if it takes you to 0 it's the checkout, over is a bust.</p>}
        </div>
      )}

      {(m.status === "finished" || m.status === "abandoned") && (
        <div className="ol-done">
          <b>{m.status === "abandoned" ? "Match ended early" : m.winnerId === meId ? "You win!" : `${m.players.find(p => p.id === m.winnerId)?.name ?? "They"} wins`}</b>
          <p>{m.state.legsWon[0]}–{m.state.legsWon[1]} in legs · averages {m.players[0].avg.toFixed(1)} and {m.players[1].avg.toFixed(1)} · saved as a friendly</p>
          <button type="button" onClick={async () => { try { const x = await api<Match>("/api/online/matches", { opponentId: opp.id, start: m.settings.start, legs: m.settings.legs, doubleOut: m.settings.doubleOut }); nav(`/online/${x.id}`); } catch (e) { toast({ title: "Rematch", description: (e as Error).message, variant: "destructive" }); } }}>REMATCH</button>
        </div>
      )}

      {visitsThisLeg.length > 0 && (
        <div className="ol-log">
          {visitsThisLeg.slice(-8).reverse().map((v, i) => <div key={i}><span>{m.players[v.seat].name}</span><em>{label(v)}</em><small>{v.left}</small></div>)}
        </div>
      )}

      {m.status === "live" && <button type="button" className="ol-leave" onClick={() => { if (window.confirm("End this match for both of you?")) void post("leave"); }}>End match</button>}
    </div>
  );
}

/** The other player's board, big, styled like a TV feed, with your own camera small in the corner. */
function BoardView({ remote, local, oppName, oppLeft, oppLegs, oppCam, oppThrowing, small, linkState }: {
  remote: MediaStream | null; local: MediaStream | null; oppName: string; oppLeft: number; oppLegs: number;
  oppCam: boolean; oppThrowing: boolean; small: boolean; linkState: string;
}) {
  const rv = useRef<HTMLVideoElement>(null), lv = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (rv.current) rv.current.srcObject = remote; }, [remote]);
  useEffect(() => { if (lv.current) lv.current.srcObject = local; }, [local]);
  const msg = oppCam ? (linkState === "failed" ? `Couldn't reach ${oppName}'s camera` : `Connecting to ${oppName}'s camera…`) : `${oppName}'s camera is off`;
  return (
    <div className={`ol-video ${small ? "small" : ""} ${oppThrowing ? "throwing" : ""}`}>
      <div className="in">
        {remote ? <video ref={rv} autoPlay playsInline muted /> : (
          <div className="ol-novid">
            <svg viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="46" /><circle cx="50" cy="50" r="30" /><circle cx="50" cy="50" r="6" /><path d="M50 4v92M4 50h92M17 17l66 66M83 17 17 83" /></svg>
            <span>{msg}</span>
          </div>
        )}
        <div className="ol-vshade" />
        {remote && <div className="ol-vlive"><i />LIVE</div>}
        <div className="ol-plate">
          <div className="n">{oppName}{oppThrowing && <em>THROWING</em>}</div>
          <div className="s"><small>LEGS</small>{oppLegs}<b>{oppLeft}</b></div>
        </div>
        {local && <div className="ol-pip"><video ref={lv} autoPlay playsInline muted /><span>YOU</span></div>}
      </div>
    </div>
  );
}

/** A phone or tablet used only as a player's board camera: enter the code, point it at the board. */
function OnlineCamera({ initialKey }: { initialKey: string }) {
  const [key, setKey] = useState(initialKey.toUpperCase());
  const [info, setInfo] = useState<{ matchId: number; key: string; seat: number; playerId: number; player: string; opponent: string } | null>(null);
  const [err, setErr] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [viewers, setViewers] = useState(0);
  const v = useRef<HTMLVideoElement>(null);
  const cid = useRef(newCid()).current;

  const find = async (k: string) => {
    setErr("");
    try { setInfo(await api(`/api/online/cam/${encodeURIComponent(k)}`)); } catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { if (initialKey) void find(initialKey); }, [initialKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (v.current) v.current.srcObject = stream; }, [stream]);

  useEffect(() => {
    if (!info) return;
    let cams: BoardCams | null = null; let es: EventSource | null = null; let st: MediaStream | null = null; let dead = false;
    (async () => {
      try { st = await openCamera(facing); } catch { setErr("Couldn't open the camera. Allow camera access for this site and try again."); return; }
      if (dead) { st.getTracks().forEach(t => t.stop()); return; }
      setStream(st);
      cams = new BoardCams(cid, info.playerId, (to, data) => { void fetch(`/api/online/matches/${info.matchId}/signal`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: info.key, from: cid, to, data }) }); });
      es = new EventSource(`/api/online/matches/${info.matchId}/stream?cid=${cid}&role=camera&key=${info.key}`);
      es.addEventListener("presence", e => {
        const d = JSON.parse((e as MessageEvent).data) as { clients: Client[] };
        // BoardCams sends to the other player's scoring screens only.
        setViewers(d.clients.filter(c => c.role === "player" && c.playerId !== info.playerId).length);
        cams?.setClients(d.clients.filter(c => c.cid !== cid));
      });
      es.addEventListener("signal", e => { const d = JSON.parse((e as MessageEvent).data); void cams?.handle(d.from, d.data); });
      cams.setLocal(st);
    })();
    return () => { dead = true; es?.close(); cams?.stop(); st?.getTracks().forEach(t => t.stop()); setStream(null); };
  }, [info, facing, cid]);

  const torch = async () => {
    const t = stream?.getVideoTracks()[0];
    if (!t || !(t.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) return;
    const on = !(t.getSettings() as { torch?: boolean }).torch;
    await t.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {});
  };

  if (!info) return (
    <div className="msw ol"><div className="msw-bg" />
      <div className="msw-big">Board<br /><span>camera</span></div>
      <p className="msw-lead">Use this phone or tablet as your board camera. Enter the camera code from your match screen.</p>
      <div className="ol-code-in" style={{ marginTop: 16 }}>
        <input value={key} onChange={e => setKey(e.target.value.toUpperCase().slice(0, 6))} placeholder="ABC123" aria-label="Camera code" />
        <button type="button" disabled={key.length !== 6} onClick={() => find(key)}>GO</button>
      </div>
      {err && <p className="ol-note">{err}</p>}
    </div>
  );
  return (
    <div className="ol-camfull">
      <video ref={v} autoPlay playsInline muted />
      <svg className="ol-camguide" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs><mask id="olhole"><rect width="100" height="100" fill="#fff" /><circle cx="50" cy="44" r="34" fill="#000" /></mask></defs>
        <rect width="100" height="100" fill="rgba(6,4,12,.55)" mask="url(#olhole)" />
        <circle cx="50" cy="44" r="34" className="ring" />
      </svg>
      <div className="ol-camtop">
        <div className="brand">TKDL<span>BOARD CAM</span></div>
        <div className={`pill ${viewers ? "on" : ""}`}><i />{viewers ? "LIVE" : "WAITING"}</div>
      </div>
      <div className="ol-cambot">
        <small>{info.player}'s board</small>
        <b>{viewers ? `${info.opponent} can see your board` : `Waiting for ${info.opponent}…`}</b>
        <p>Line the board up inside the circle. Keep scoring on your other device.</p>
        {err && <p className="err">{err}</p>}
        <div className="row">
          <button type="button" onClick={() => setFacing(f => (f === "environment" ? "user" : "environment"))}><SwitchCamera size={16} />Flip</button>
          <button type="button" onClick={() => void torch()}><Flashlight size={16} />Torch</button>
        </div>
      </div>
    </div>
  );
}
