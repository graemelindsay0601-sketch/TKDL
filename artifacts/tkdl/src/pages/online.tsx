import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useListPlayers } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Camera, CameraOff, Smartphone, Share2, Flashlight, SwitchCamera } from "lucide-react";
import * as Caller from "@/lib/caller-pack";
import { BoardCams, BoardFramer, newCid, openCamera, type Client } from "@/lib/online-rtc";
import { BoardVideo } from "@/components/board-video";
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
  const phoneFramer = useRef<BoardFramer | null>(null);
  const phoneRaw = useRef<MediaStream | null>(null);
  const [phoneZoom, setPhoneZoom] = useState(1);
  useEffect(() => () => { phoneFramer.current?.stop(); phoneRaw.current?.getTracks().forEach(t => t.stop()); }, []);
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
      try {
        const st = await openCamera();
        const fr = new BoardFramer(st);
        try { const saved = JSON.parse(localStorage.getItem("tkdl:boardcam-frame") ?? "null"); if (saved) { fr.cx = saved.cx; fr.cy = saved.cy; fr.setZoom(saved.zoom); } } catch { /* first time */ }
        phoneFramer.current?.stop(); phoneFramer.current = fr; phoneRaw.current = st; setPhoneZoom(fr.zoom);
        setLocal(fr.output); camsRef.current?.setLocal(fr.output);
      }
      catch { toast({ title: "Camera", description: "Couldn't open the camera. Check the browser has permission to use it.", variant: "destructive" }); return; }
    } else {
      phoneFramer.current?.stop(); phoneFramer.current = null; phoneRaw.current?.getTracks().forEach(t => t.stop()); phoneRaw.current = null;
      setLocal(null); camsRef.current?.setLocal(null);
    }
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
      {camMode === "phone" && (
        <div className="ol-zoom inline">
          <span>YOUR ZOOM</span>
          <input type="range" min={1} max={4} step={0.05} value={phoneZoom} aria-label="Zoom your camera"
            onChange={e => { const f = phoneFramer.current; if (!f) return; f.setZoom(Number(e.target.value)); setPhoneZoom(f.zoom); try { localStorage.setItem("tkdl:boardcam-frame", JSON.stringify({ zoom: f.zoom, cx: f.cx, cy: f.cy })); } catch { /* private mode */ } }} />
          <b>{phoneZoom.toFixed(1)}×</b>
        </div>
      )}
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
  // Callback ref: the corner preview can appear after our camera starts (when their video arrives).
  const lv = (el: HTMLVideoElement | null) => { if (el && el.srcObject !== local) el.srcObject = local; };
  const msg = oppCam ? (linkState === "failed" ? `Couldn't reach ${oppName}'s camera` : `Connecting to ${oppName}'s camera…`) : `${oppName}'s camera is off`;
  const overlays = (
    <>
      <div className="ol-vshade" />
      {remote && <div className="ol-vlive"><i />LIVE</div>}
      {remote && <div className="ol-vexp">TAP TO ZOOM</div>}
      <div className="ol-plate">
        <div className="n">{oppName}{oppThrowing && <em>THROWING</em>}</div>
        <div className="s"><small>LEGS</small>{oppLegs}<b>{oppLeft}</b></div>
      </div>
      {local && <div className="ol-pip" onClick={e => e.stopPropagation()}><video ref={lv} autoPlay playsInline muted /><span>YOU</span></div>}
    </>
  );
  return (
    <div className={`ol-video ${small ? "small" : ""} ${oppThrowing ? "throwing" : ""}`}>
      {remote ? <BoardVideo stream={remote} title={`${oppName}'s board`} className="in">{overlays}</BoardVideo> : (
        <div className="in">
          <div className="ol-novid">
            <svg viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="46" /><circle cx="50" cy="50" r="30" /><circle cx="50" cy="50" r="6" /><path d="M50 4v92M4 50h92M17 17l66 66M83 17 17 83" /></svg>
            <span>{msg}</span>
          </div>
          {overlays}
        </div>
      )}
    </div>
  );
}

/** A phone or tablet used only as a player's board camera: enter the code, point it at the board. */
function OnlineCamera({ initialKey }: { initialKey: string }) {
  const [key, setKey] = useState(initialKey.toUpperCase());
  // Online match camera, or (practice) a camera for your own practice screen.
  const [info, setInfo] = useState<{ matchId: number; key: string; seat: number; playerId: number; player: string; opponent: string; practice?: boolean } | null>(null);
  const [err, setErr] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [viewers, setViewers] = useState(0);
  const frameBox = useRef<HTMLDivElement>(null);
  const [framer, setFramer] = useState<BoardFramer | null>(null);
  const [zoom, setZoomUi] = useState(1);
  const cid = useRef(newCid()).current;

  const find = async (k: string) => {
    setErr("");
    try { setInfo(await api(`/api/online/cam/${encodeURIComponent(k)}`)); return; } catch { /* maybe a practice code */ }
    try {
      const p = await api<{ room: number; key: string }>(`/api/practice-cam/key/${encodeURIComponent(k)}`);
      setInfo({ matchId: p.room, key: p.key, seat: 0, playerId: 0, player: "Your", opponent: "your practice screen", practice: true });
    } catch { setErr("No match or practice screen with that camera code. Check the code and try again."); }
  };
  useEffect(() => { if (initialKey) void find(initialKey); }, [initialKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Show the framed picture (exactly what's sent) in the preview box.
  useEffect(() => {
    const box = frameBox.current;
    if (!box || !framer) return;
    box.prepend(framer.canvas);
    return () => { framer.canvas.remove(); };
  }, [framer, info]);

  useEffect(() => {
    if (!info) return;
    let cams: BoardCams | null = null; let es: EventSource | null = null; let st: MediaStream | null = null; let dead = false;
    let framerRef: BoardFramer | null = null;
    (async () => {
      try { st = await openCamera(facing); } catch { setErr("Couldn't open the camera. Allow camera access for this site and try again."); return; }
      if (dead) { st.getTracks().forEach(t => t.stop()); return; }
      setStream(st);
      const fr = new BoardFramer(st);
      try { const saved = JSON.parse(localStorage.getItem("tkdl:boardcam-frame") ?? "null"); if (saved) { fr.cx = saved.cx; fr.cy = saved.cy; fr.setZoom(saved.zoom); setZoomUi(fr.zoom); } } catch { /* first time */ }
      framerRef = fr; setFramer(fr);
      const base = info.practice ? `/api/practice-cam/${info.matchId}` : `/api/online/matches/${info.matchId}`;
      cams = new BoardCams(cid, info.playerId, (to, data) => { void fetch(`${base}/signal`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: info.key, auth: info.key, from: cid, to, data }) }); },
        { toAnyViewer: !!info.practice });
      es = new EventSource(info.practice ? `${base}/stream?cid=${cid}&auth=${info.key}` : `${base}/stream?cid=${cid}&role=camera&key=${info.key}`);
      es.addEventListener("presence", e => {
        const d = JSON.parse((e as MessageEvent).data) as { clients: Client[] };
        // BoardCams sends to the other player's scoring screens only.
        setViewers(d.clients.filter(c => c.role === "player" && (info.practice || c.playerId !== info.playerId)).length);
        cams?.setClients(d.clients.filter(c => c.cid !== cid));
      });
      es.addEventListener("signal", e => { const d = JSON.parse((e as MessageEvent).data); void cams?.handle(d.from, d.data); });
      cams.setLocal(fr.output);
    })();
    return () => { dead = true; es?.close(); cams?.stop(); framerRef?.stop(); st?.getTracks().forEach(t => t.stop()); setStream(null); setFramer(null); };
  }, [info, facing, cid]);

  const saveFrame = (f: BoardFramer) => { try { localStorage.setItem("tkdl:boardcam-frame", JSON.stringify({ zoom: f.zoom, cx: f.cx, cy: f.cy })); } catch { /* private mode */ } };
  const setZoom = (z: number) => { if (!framer) return; framer.setZoom(z); setZoomUi(framer.zoom); saveFrame(framer); };
  // One finger drags the picture, two fingers pinch to zoom.
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const onDown = (e: React.PointerEvent) => { (e.target as Element).setPointerCapture?.(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: framer?.zoom ?? 1 }; } };
  const onMove = (e: React.PointerEvent) => {
    const prev = pts.current.get(e.pointerId); if (!prev || !framer) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const box = frameBox.current!.getBoundingClientRect();
    if (pts.current.size === 2 && pinch.current) { const [a, b] = [...pts.current.values()]; setZoom(pinch.current.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d)); }
    else if (pts.current.size === 1) { framer.pan((e.clientX - prev.x) / box.width, (e.clientY - prev.y) / box.height); saveFrame(framer); }
  };
  const onUp = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null; };

  const torch = async () => {
    const t = stream?.getVideoTracks()[0];
    if (!t || !(t.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) return;
    const on = !(t.getSettings() as { torch?: boolean }).torch;
    await t.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {});
  };

  if (!info) return (
    <div className="msw ol"><div className="msw-bg" />
      <div className="msw-big">Board<br /><span>camera</span></div>
      <p className="msw-lead">Use this phone or tablet as your board camera. Enter the camera code from your match or practice screen.</p>
      <div className="ol-code-in" style={{ marginTop: 16 }}>
        <input value={key} onChange={e => setKey(e.target.value.toUpperCase().slice(0, 6))} placeholder="ABC123" aria-label="Camera code" />
        <button type="button" disabled={key.length !== 6} onClick={() => find(key)}>GO</button>
      </div>
      {err && <p className="ol-note">{err}</p>}
    </div>
  );
  return (
    <div className="ol-camfull">
      <div className="ol-frame" ref={frameBox} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <svg className="ol-camguide" viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="44" className="ring" /><path d="M50 2v8M50 90v8M2 50h8M90 50h8" className="tick" /></svg>
        {!framer && <div className="ol-novid"><span>Starting camera…</span></div>}
      </div>
      <div className="ol-camtop">
        <div className="brand">TKDL<span>BOARD CAM</span></div>
        <div className={`pill ${viewers ? "on" : ""}`}><i />{viewers ? "LIVE" : "WAITING"}</div>
      </div>
      <div className="ol-cambot">
        <small>{info.practice ? "Practice board camera" : `${info.player}'s board`}</small>
        <b>{info.practice ? (viewers ? "Showing on your practice screen" : "Waiting for your practice screen…") : viewers ? `${info.opponent} can see your board` : `Waiting for ${info.opponent}…`}</b>
        <p>Pinch or use the slider to zoom, drag to move, until the board fills the circle. This square is exactly what they see.</p>
        {err && <p className="err">{err}</p>}
        <div className="ol-zoom">
          <span>ZOOM</span>
          <input type="range" min={1} max={4} step={0.05} value={zoom} onChange={e => setZoom(Number(e.target.value))} aria-label="Zoom" />
          <b>{zoom.toFixed(1)}×</b>
          <button type="button" onClick={() => { framer?.reset(); setZoomUi(1); if (framer) saveFrame(framer); }}>Reset</button>
        </div>
        <div className="row">
          <button type="button" onClick={() => setFacing(f => (f === "environment" ? "user" : "environment"))}><SwitchCamera size={16} />Flip</button>
          <button type="button" onClick={() => void torch()}><Flashlight size={16} />Torch</button>
        </div>
      </div>
    </div>
  );
}
