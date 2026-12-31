import { playWin } from "@/lib/win-scene";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useParams } from "wouter";
import { useListPlayers } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Camera, CameraOff, Smartphone, Share2, Flashlight, SwitchCamera, X } from "lucide-react";
import { ModernX01, type ModernMode } from "@/lib/modern-x01";
import { ModernCricket } from "@/lib/modern-cricket";
import { CHECKOUTS, type Dart } from "@/lib/dartboard";
import * as Caller from "@/lib/caller-pack";
import { BoardCams, BoardFramer, newCid, openCamera, type Client } from "@/lib/online-rtc";
import { BoardVideo } from "@/components/board-video";
import { useFeature } from "@/lib/useFeature";
import "./play-wizard.css";
import "@/styles/online.css";
import { whenLooking } from "@/lib/user-idle";
import { reportVisit } from "@/features/clips/moments";
import { ClipCam } from "@/features/clips/ClipCam";

/**
 * Online play: two players on their own devices. Each types their own visits; the match lives on the server and
 * both screens update together (a live stream, with a slower check-in as a fallback). Board camera comes next.
 */

type Visit = { leg: number; seat: 0 | 1; score: number; left: number; bust: boolean; checkout: boolean; darts?: number; at: string;
  /** Cricket visits: the darts and what they did. */
  cricket?: never };
type CricketVisit = { leg: number; seat: 0 | 1; darts: { seg: number; mult: number }[]; marks: number; points: number; closedLeg: boolean; at: string };
const CRICKET_NUMS = [20, 19, 18, 17, 16, 15, 25];
type Match = {
  id: number; code: string; status: "waiting" | "live" | "finished" | "abandoned"; version: number;
  settings: { start: 301 | 501; legs: number; doubleOut: boolean; league?: boolean; stake?: number; game?: "x01" | "cricket" };
  state: { leg: number; turn: 0 | 1; remaining: [number, number]; legsWon: [number, number]; visits: Visit[]; query: { visit: number; by: 0 | 1 } | null; winner: 0 | 1 | null;
    /** Cricket only. */ marks?: [number[], number[]]; points?: [number, number] };
  players: { id: number; name: string; avg: number; points?: number }[];
  winnerId: number | null;
  open?: boolean; createdAt?: string;
  confirms?: Record<string, "yes" | "no">; leagueMatchId?: number | null; leagueNote?: string | null;
};
type Me = { allowed: boolean; loggedIn: boolean; me?: number; matches: Match[] };

const isCricket = (m: Match) => m.settings.game === "cricket";
const gameName = (m: Match) => (isCricket(m) ? "Cricket" : String(m.settings.start));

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

// ── Lobby: quick join, start an open game, challenge someone, rejoin ──
function OnlineLobby() {
  const [, nav] = useLocation();
  const { toast } = useToast();
  const [me, setMe] = useState<Me | null>(null);
  const { data: playersData } = useListPlayers();
  const players = ((playersData ?? []) as { id: number; name: string; points: number; isActive?: boolean; avatarUpdatedAt?: string | null }[]).filter(p => p.isActive !== false);
  // Deep links from Submit, profiles and the Hub: ?opp=12&league=1, or ?code=K73Q to join straight away.
  const q = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const [who, setWho] = useState<"open" | "player">(q.get("opp") ? "player" : "open");
  const [opp, setOpp] = useState<number | null>(q.get("opp") ? Number(q.get("opp")) : null);
  const [league, setLeague] = useState(q.get("league") === "1");
  const [stake, setStake] = useState<number | null>(5);
  const [start, setStart] = useState<301 | 501>(501);
  const [legs, setLegs] = useState(3);
  const [doubleOut, setDoubleOut] = useState(true);
  const [game, setGame] = useState<"x01" | "cricket">("x01");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<Match[]>([]);
  const reload = useCallback(() => {
    api<Me>("/api/online/me").then(setMe).catch(() => setMe({ allowed: false, loggedIn: false, matches: [] }));
    api<{ games: Match[] }>("/api/online/open").then(d => setWaiting(d.games)).catch(() => {});
  }, []);
  useEffect(() => { void reload(); const t = window.setInterval(whenLooking(reload), 8000); return () => window.clearInterval(t); }, [reload]);

  const join = useCallback(async (c: string) => {
    setBusy(true);
    try { const m = await api<Match>("/api/online/join", { code: c }); nav(`/online/${m.id}`); }
    catch (e) { toast({ title: "Couldn't join", description: (e as Error).message, variant: "destructive" }); }
    finally { setBusy(false); }
  }, [nav, toast]);
  const autoCode = q.get("code");
  useEffect(() => { if (autoCode && me?.allowed) void join(autoCode.toUpperCase()); }, [autoCode, me?.allowed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) return <div className="msw"><div className="msw-bg" /><div className="ol-empty">Loading…</div></div>;
  if (!me.loggedIn) return <div className="msw"><div className="msw-bg" /><div className="msw-big">Play<br /><span>online</span></div><p className="ol-note">Log in to play online, so the other player knows it's really you.</p></div>;
  if (!me.allowed) return <div className="msw"><div className="msw-bg" /><div className="msw-big">Play<br /><span>online</span></div><p className="ol-note">Online play is still being tested. It'll appear here when it's switched on for you.</p></div>;

  const create = async () => {
    if (who === "player" && !opp) return;
    setBusy(true);
    try {
      const m = await api<Match>("/api/online/matches", { ...(who === "player" ? { opponentId: opp } : {}), start, legs, doubleOut, ...(game === "cricket" ? { game } : {}), ...(league ? { league: true, ...(stake ? { stake } : {}) } : {}) });
      nav(`/online/${m.id}`);
    }
    catch (e) { toast({ title: "Couldn't start it", description: (e as Error).message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const open = me.matches.filter(m => m.status === "waiting" || m.status === "live");
  const opponentName = (m: Match) => (m.open ? "Open game" : m.players.find(p => p.id !== me.me)?.name ?? "Opponent");
  const fmt = (m: Match) => `${gameName(m)} · ${m.settings.legs === 1 ? "1 leg" : `first to ${Math.floor(m.settings.legs / 2) + 1}`}${m.settings.league ? ` · League${m.settings.stake ? ` ${m.settings.stake} pts` : ""}` : " · Friendly"}`;
  const meP = players.find(p => p.id === me.me), oppP = players.find(p => p.id === opp);
  const maxStake = Math.max(1, Math.max(meP?.points ?? 0, who === "player" ? oppP?.points ?? 0 : 0));

  return (
    <div className="msw ol">
      <div className="msw-bg" />
      <div className="msw-big">Play from<br /><span>anywhere</span></div>
      <p className="msw-lead">You each throw at your own board and score your own visits. Both screens update together.</p>

      <div className="ol-quick">
        <div className="hd"><b>Quick join</b><small>Got a code, or pick a game that's waiting</small></div>
        <div className="ol-code-in">
          <input value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4))} placeholder="CODE" aria-label="Match code" />
          <button type="button" disabled={code.length !== 4 || busy} onClick={() => join(code)}>JOIN</button>
        </div>
        {waiting.length > 0 ? (
          <div className="ol-list" style={{ marginTop: 10 }}>
            {waiting.map(m => (
              <button key={m.id} type="button" className="ol-row hot" disabled={busy} onClick={() => join(m.code)}>
                <div><b>{m.players[0].name}</b><small>{fmt(m)} · waiting {ago(m)}</small></div>
                <span>JOIN</span>
              </button>
            ))}
          </div>
        ) : <p className="ol-quick-none">Nobody's waiting right now. Start an open game below and anyone can jump in.</p>}
      </div>

      {open.length > 0 && <>
        <div className="msw-lbl">Your games</div>
        <div className="ol-list">
          {open.map(m => {
            const invited = m.status === "waiting" && !m.open && m.players[1].id === me.me;
            return (
              <button key={m.id} type="button" className={`ol-row ${invited ? "hot" : ""}`} onClick={() => (invited ? join(m.code) : nav(`/online/${m.id}`))}>
                <div><b>{opponentName(m)}</b><small>{fmt(m)} · {m.status === "waiting" ? (invited ? "challenged you" : m.open ? `code ${m.code}` : "waiting for them") : `${m.state.legsWon[0]}–${m.state.legsWon[1]} in legs`}</small></div>
                <span>{invited ? "ACCEPT" : m.status === "live" ? "REJOIN" : "OPEN"}</span>
              </button>
            );
          })}
        </div>
      </>}

      <div className="msw-lbl">Start a game</div>
      <div className="ol-seg2">
        <button type="button" className={who === "open" ? "on" : ""} onClick={() => setWho("open")}><b>Open game</b><small>Anyone can join with the code</small></button>
        <button type="button" className={who === "player" ? "on" : ""} onClick={() => setWho("player")}><b>Challenge</b><small>Pick a player</small></button>
      </div>
      {who === "player" && (
        <div className="msw-grid" style={{ marginTop: 10 }}>
          {players.filter(p => p.id !== me.me).sort((a, b) => (b.points ?? 0) - (a.points ?? 0)).map(p => (
            <button type="button" key={p.id} className={`msw-pl ${opp === p.id ? "p2" : ""}`} onClick={() => setOpp(p.id)}>
              <div className="a">{p.avatarUpdatedAt ? <img src={`/api/players/${p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`} alt="" /> : p.name[0]?.toUpperCase()}</div>
              <b>{p.name}</b><small>{p.points} pts</small>
            </button>
          ))}
        </div>
      )}

      <div className="msw-lbl">Counts for</div>
      <div className="ol-seg2">
        <button type="button" className={!league ? "on" : ""} onClick={() => setLeague(false)}><b>Friendly</b><small>Just for fun, no points</small></button>
        <button type="button" className={league ? "on gold" : ""} onClick={() => setLeague(true)}><b>League</b><small>Both confirm at the end</small></button>
      </div>
      {league && <StakePicker value={stake} onChange={setStake} max={maxStake} allowLater
        hint="Same as Submit: it can't be more than the loser's points. You can both change it at the end before you confirm." />}

      <div className="msw-lbl">Game</div>
      <div className="msw-fmt ol-fmt">
        {([501, 301] as const).map(v => <button key={v} type="button" className={game === "x01" && start === v ? "on" : ""} onClick={() => { setGame("x01"); setStart(v); }}>{v}</button>)}
        <button type="button" className={game === "cricket" ? "on" : ""} onClick={() => setGame("cricket")}>Cricket</button>
        {[1, 3, 5].map(v => <button key={`l${v}`} type="button" className={legs === v ? "on" : ""} onClick={() => setLegs(v)}>{v === 1 ? "1 leg" : `First to ${(v + 1) / 2}`}</button>)}
        {game === "x01" && <button type="button" className={doubleOut ? "on" : ""} onClick={() => setDoubleOut(d => !d)}>Double out</button>}
      </div>

      {me && (me as Me & { me?: number }).me && <AdminTesters />}

      <div className="msw-cta-space" />
      <button type="button" className="msw-cta" disabled={(who === "player" && !opp) || busy} onClick={create}>
        {who === "open" ? `Start open ${league ? "league game" : "game"}` : opp ? `Challenge ${oppP?.name ?? ""}${league && stake ? ` · ${stake} pts` : ""}` : "Pick who to play"}
      </button>
    </div>
  );
}

/** Stake like Submit: preset chips plus any amount, capped at the loser's points. `allowLater`: agree it at the end instead. */
function StakePicker({ value, onChange, max, allowLater, hint }: { value: number | null; onChange: (v: number | null) => void; max: number; allowLater?: boolean; hint?: string }) {
  const [custom, setCustom] = useState("");
  const presets = [1, 2, 5, 10, 20];
  return (
    <div className="ol-stakebox">
      <div className="ol-stake">
        {presets.map(v => <button key={v} type="button" disabled={v > max} className={value === v ? "on" : ""} onClick={() => { setCustom(""); onChange(v); }}>{v}</button>)}
        {allowLater && <button type="button" className={`later ${value === null ? "on" : ""}`} onClick={() => { setCustom(""); onChange(null); }}>At the end</button>}
      </div>
      <div className="ol-custom">
        <span>Custom</span>
        <input type="number" inputMode="numeric" min={1} max={max} placeholder={value && !presets.includes(value) ? String(value) : "Any amount"} value={custom}
          onChange={e => setCustom(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} />
        <button type="button" disabled={!custom || Number(custom) < 1 || Number(custom) > max} onClick={() => { onChange(Number(custom)); setCustom(""); }}>Set</button>
        <em>max {max}</em>
      </div>
      {hint && <p>{hint}</p>}
    </div>
  );
}

const ago = (m: Match) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(m.createdAt ?? Date.now()).getTime()) / 60000));
  return mins < 1 ? "just now" : `${mins} min`;
};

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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lastVersion = useRef(0);

  useEffect(() => { api<Me>("/api/online/me?check=1").then(d => setMeId(d.me ?? null)).catch(() => {}); }, []);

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
    // Clips: the other player's board is on this screen, so their 180s and 100+ finishes clip here.
    if (n > heard.current && !isCricket(m)) {
      const v = m.state.visits[n - 1] as { seat: 0 | 1; score: number; checkout: boolean; bust?: boolean };
      if (!v.bust) reportVisit({ player: m.players[v.seat].name, score: v.score, checkout: v.checkout, source: "online" });
    }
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
  const other: 0 | 1 = seat === null ? 1 : seat === 0 ? 1 : 0;

  // Same scoring screen as in person. Visit total or per dart (remembered on this device).
  const [mode, setModeState] = useState<ModernMode>(() => { try { return localStorage.getItem("tkdl:ol-mode") === "perdart" ? "perdart" : "total"; } catch { return "total"; } });
  const setMode = (x: ModernMode) => { setModeState(x); try { localStorage.setItem("tkdl:ol-mode", x); } catch { /* private mode */ } };
  const [visitDarts, setVisitDarts] = useState<Dart[]>([]);
  const [bustMsg, setBustMsg] = useState("");
  const [camSheet, setCamSheet] = useState(false);
  // Both phones see the leg and the match won, when the leg count goes up.
  const seenLegs = useRef<{ id: number; legs: number } | null>(null);
  useEffect(() => {
    if (!m || m.status === "waiting") return;
    const [a, b] = m.state.legsWon, was = seenLegs.current; seenLegs.current = { id: m.id, legs: a + b };
    if (!was || was.id !== m.id || a + b !== was.legs + 1 || m.status === "abandoned") return; // opening a match already under way shows nothing
    const last = m.state.visits.at(-1), w = m.state.winner ?? last?.seat; if (w == null || !last) return;
    const x01 = !isCricket(m), used = m.state.visits.filter(v => v.seat === w && v.leg === last.leg).reduce((n, v) => n + (typeof v.darts === "number" ? v.darts : 3), 0);
    playWin({ kind: m.status === "finished" ? "match" : "leg", name: m.players[w]?.name ?? "Player", seat: w, score: { names: [m.players[0]?.name ?? "Player 1", m.players[1]?.name ?? "Player 2"], legs: [a, b] },
      ...(x01 ? { out: last.score, used, darts: ((last as Visit & { d?: { seg: number; mult: number }[] }).d ?? []).map(d => (d.seg === 25 ? (d.mult === 2 ? "Bull" : "25") : `${d.mult === 2 ? "D" : d.mult === 3 ? "T" : ""}${d.seg}`)) } : {}) });
  }, [m]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!bustMsg) return; const t = window.setTimeout(() => setBustMsg(""), 1400); return () => window.clearTimeout(t); }, [bustMsg]);

  const post = async (path: string, body: unknown = {}) => {
    setBusy(true);
    try { const x = await api<Match>(`/api/online/matches/${id}/${path}`, body); if (x.version >= lastVersion.current) { lastVersion.current = x.version; setM(x); } return x; }
    catch (e) { toast({ title: "Online match", description: (e as Error).message, variant: "destructive" }); return null; }
    finally { setBusy(false); }
  };
  const sendCricket = async (ds: Dart[]) => {
    await post("visit", { cricket: ds.map(d => ({ seg: d.segment === 0 || !CRICKET_NUMS.includes(d.segment) ? 0 : d.segment, mult: d.segment === 0 || !CRICKET_NUMS.includes(d.segment) ? 0 : (d.segment === 25 ? (d.value === 50 ? 2 : 1) : d.multiplier) })) });
    setVisitDarts([]);
  };
  // dartList: the actual darts when entered dart by dart (they go to each player's Shadow when the match ends).
  const sendVisit = async (score: number, darts: number, bust: boolean, dartList?: Dart[]) => {
    const x = await post("visit", { score, darts, bust, ...(dartList ? { dartList: dartList.map(d => ({ seg: d.segment, mult: d.segment === 0 ? 0 : d.multiplier, val: d.value })) } : {}) });
    setVisitDarts([]);
    const v = x?.state.visits[x.state.visits.length - 1];
    if (v && v.bust && seat !== null && v.seat === seat) setBustMsg("Bust");
  };

  if (err) return <div className="msw"><div className="msw-bg" /><div className="ol-empty">{err}</div></div>;
  if (!m || seat === null) return <div className="msw"><div className="msw-bg" /><div className="ol-empty">Connecting…</div></div>;

  const opp = m.players[other];
  const oppHere = !m.open && online.includes(opp.id);
  const last = m.state.visits[m.state.visits.length - 1];
  const myTurn = m.status === "live" && m.state.turn === seat;
  const queriedMine = !!(m.state.query && last && last.seat === seat && m.state.query.by === other);
  const label = (v: Visit) => {
    if (isCricket(m)) { const c = v as unknown as CricketVisit; return `${c.marks} mark${c.marks === 1 ? "" : "s"}${c.points ? `, ${c.points} pts` : ""}`; }
    return v.bust ? "Bust" : v.checkout ? `${v.score} checkout` : v.score === 0 ? "No score" : String(v.score);
  };
  const sumDarts = visitDarts.reduce((t, d) => t + d.value, 0);
  const rem = m.state.remaining;
  const live = (s: 0 | 1) => (s === m.state.turn && myTurn ? rem[s] - sumDarts : rem[s]);
  const dartsBy = (s: 0 | 1) => m.state.visits.filter(v => v.seat === s).reduce((t, v) => t + (v.darts ?? 3), 0);
  const lastBy = (s: 0 | 1) => { const v = [...m.state.visits].reverse().find(x => x.seat === s && x.leg === m.state.leg); return v ? v.score : null; };
  const oppCam = clients.some(c => c.playerId === opp.id && c.camOn);

  const onDart = (d: Dart) => {
    if (!myTurn || busy) return;
    const ds = [...visitDarts, d];
    const sum = ds.reduce((t, x) => t + x.value, 0);
    const left = rem[seat] - sum;
    const dbl = d.multiplier === 2 || d.value === 50;
    const bust = left < 0 || (m.settings.doubleOut && left === 1) || (left === 0 && m.settings.doubleOut && !dbl);
    setVisitDarts(ds);
    if (bust || left === 0 || ds.length === 3) void sendVisit(sum, ds.length, bust, ds);
  };

  const camera = (
    <div className="pbc-sheet" role="dialog" aria-label="Board camera">
      <button type="button" className="pbc-x" onClick={() => setCamSheet(false)} aria-label="Close"><X size={16} /></button>
      <small>Board camera</small>
      <b>Show {opp.name === "Anyone" ? "them" : opp.name} your board</b>
      <div className="ol-camseg" role="group" aria-label="Your board camera" style={{ marginTop: 10 }}>
        {([["off", "Off", CameraOff], ["phone", "This phone", Camera], ["other", "2nd device", Smartphone]] as const).map(([k, t, Icon]) => (
          <button key={k} type="button" className={camMode === k ? "on" : ""} onClick={() => void setCamera(k)}><Icon size={15} />{t}</button>
        ))}
      </div>
      {camMode === "phone" && (
        <div className="ol-zoom inline">
          <span>ZOOM</span>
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
      <p className="ol-sheet-note">A second phone gives the best view: prop it facing the board and zoom so the board fills the square.</p>
    </div>
  );

  // ── Waiting for the other player ──
  if (m.status === "waiting") {
    const share = () => { const url = `${window.location.origin}/online?code=${m.code}`; const text = `Join my ${gameName(m)} on TKDL: code ${m.code}`; if (navigator.share) void navigator.share({ title: "TKDL online game", text, url }).catch(() => {}); else void navigator.clipboard?.writeText(`${text} ${url}`); };
    return (
      <div className="msw ol ol-match">
        <div className="msw-bg" />
        <div className="msw-hdr">
          <button type="button" className="msw-x" aria-label="Back" onClick={() => nav("/online")}>‹</button>
          <div className="t">{gameName(m)} · {m.settings.league ? `league${m.settings.stake ? ` · ${m.settings.stake} pts` : ""}` : "friendly"}</div>
        </div>
        <div className="ol-wait">
          <b>{m.open ? "Waiting for a player" : `Waiting for ${opp.name}`}</b>
          <p>{m.open ? "Anyone can join with this code, or tap your game in their Waiting to play list." : "They've had a notification. Or send them this code:"}</p>
          <div className="ol-code">{m.code}</div>
          <button type="button" className="ol-share" onClick={share}><Share2 size={16} />Share the code</button>
        </div>
        <div className="msw-lbl">Set up your camera while you wait</div>
        <button type="button" className="ol-qbtn" onClick={() => setCamSheet(true)}><Camera size={15} /> {camMode === "off" ? "Board camera: off" : camMode === "phone" ? "Board camera: this phone" : "Board camera: 2nd device"}</button>
        {camSheet && camera}
        <button type="button" className="ol-leave" onClick={() => { if (window.confirm("Cancel this game?")) void post("leave").then(() => nav("/online")); }}>Cancel game</button>
      </div>
    );
  }

  // ── Finished: result, league confirm, rematch ──
  if (m.status === "finished" || m.status === "abandoned") {
    const won = m.winnerId === meId;
    const c = m.confirms ?? {};
    const mine = c[String(seat)], theirs = c[String(other)];
    const loserSeat = m.state.winner === 0 ? 1 : 0;
    const loserPts = Math.max(1, m.players[loserSeat]?.points ?? 1), loserName = m.players[loserSeat]?.name ?? "the loser";
    const rematch = async () => { try { const x = await api<Match>("/api/online/matches", { opponentId: opp.id, start: m.settings.start, legs: m.settings.legs, doubleOut: m.settings.doubleOut, ...(isCricket(m) ? { game: "cricket" } : {}), ...(m.settings.league ? { league: true, stake: m.settings.stake } : {}) }); nav(`/online/${x.id}`); } catch (e) { toast({ title: "Rematch", description: (e as Error).message, variant: "destructive" }); } };
    return (
      <div className="msw ol ol-match">
        <div className="msw-bg" />
        <div className="msw-hdr">
          <button type="button" className="msw-x" aria-label="Back" onClick={() => nav("/online")}>‹</button>
          <div className="t">{gameName(m)} · {m.settings.league ? "league" : "friendly"} · online</div>
        </div>
        <div className="ol-done">
          <b>{m.status === "abandoned" ? "Match ended early" : won ? "You win!" : `${m.players.find(p => p.id === m.winnerId)?.name ?? "They"} wins`}</b>
          <p>{m.state.legsWon[0]}–{m.state.legsWon[1]} in legs · {isCricket(m) ? "marks per round" : "averages"} {m.players[0].name} {m.players[0].avg.toFixed(isCricket(m) ? 2 : 1)}, {m.players[1].name} {m.players[1].avg.toFixed(isCricket(m) ? 2 : 1)}</p>
          {m.status === "finished" && !m.settings.league && <p className="sub">Friendly: not in the league.</p>}
          {m.status === "finished" && m.settings.league && (
            <div className="ol-confirm">
              {m.leagueMatchId ? (
                <div className="ok">✓ Saved to the league · {won ? "+" : "−"}{m.settings.stake ?? 0} pts{m.leagueNote ? ` (${m.leagueNote})` : ""}
                  <button type="button" onClick={() => nav(`/matches/${m.leagueMatchId}`)}>See the match</button></div>
              ) : mine === "no" || theirs === "no" ? (
                <div className="bad">Not saved: {mine === "no" ? "you said" : `${opp.name} says`} the result's wrong. Sort it out between you, then enter it on Submit.</div>
              ) : (
                <>
                  <div className="row"><span>League match · stake {m.settings.stake ? `${m.settings.stake} pts` : "not set yet"}</span></div>
                  <StakePicker value={m.settings.stake ?? null} max={loserPts}
                    onChange={v => { if (v && v !== m.settings.stake) void post("stake", { stake: v }); }}
                    hint={`Either of you can change it (max ${loserPts}, ${loserName}'s points). Changing it means you both confirm again.`} />
                  <div className="who"><span className={mine === "yes" ? "y" : ""}>You {mine === "yes" ? "✓ confirmed" : "· not yet"}</span><span className={theirs === "yes" ? "y" : ""}>{opp.name} {theirs === "yes" ? "✓ confirmed" : "· not yet"}</span></div>
                  {m.leagueNote && <p className="note">{m.leagueNote}</p>}
                  {mine !== "yes" && <div className="btns">
                    <button type="button" className="go" disabled={busy || !m.settings.stake} onClick={() => post("confirm", { agree: true })}>{m.settings.stake ? `Confirm · ${m.settings.stake} pts` : "Pick the stake"}</button>
                    <button type="button" disabled={busy} onClick={() => { if (window.confirm("Say the result's wrong? It won't be saved to the league.")) void post("confirm", { agree: false }); }}>It's wrong</button>
                  </div>}
                  {mine === "yes" && theirs !== "yes" && <p className="note">Waiting for {opp.name} to confirm. It goes into the league as soon as they do.</p>}
                </>
              )}
            </div>
          )}
          <button type="button" onClick={rematch}>REMATCH</button>
        </div>
      </div>
    );
  }

  // ── Live: the in-person scorer, linked ──
  const banner = (
    <div className="ol-mxbanner">
      <div className="ol-mxtop">
        <span className={`ol-live ${oppHere ? "" : "off"}`}><i />{oppHere ? `${opp.name.toUpperCase()} HERE` : `${opp.name.toUpperCase()} AWAY`}</span>
        <span className="tag">{m.settings.league ? `LEAGUE${m.settings.stake ? ` · ${m.settings.stake} PTS` : ""}` : "FRIENDLY"}</span>
        <button type="button" onClick={() => setCamSheet(true)}><Camera size={14} />{camMode === "off" ? "Camera" : "Camera on"}</button>
      </div>
      {(remote || oppCam) ? (
        <div className={`ol-mxcam ${myTurn ? "" : "big"}`}>
          <BoardView remote={remote} local={local} oppName={opp.name} oppLeft={rem[other]} oppLegs={m.state.legsWon[other]}
            oppCam={oppCam} oppThrowing={m.state.turn === other} small={false} linkState={linkState} />
        </div>
      ) : (
        <div className="ol-camnote">
          {local || camMode === "other" ? <><i className="ok" />Your camera is on · {opp.name}'s camera is off</> : <>Cameras off · tap Camera to show your board</>}
        </div>
      )}
      {queriedMine && (
        <div className="ol-query">
          <b>{opp.name} queried your {label(last!)}</b>
          <p>If it was wrong, undo it and enter the right score.</p>
          <button type="button" disabled={busy} onClick={() => post("undo")}>UNDO MY {label(last!).toUpperCase()}</button>
        </div>
      )}
      {last && last.seat === other && m.state.query?.by === seat && <div className="ol-feed"><span>You queried {opp.name}'s {label(last)}</span><em>WAITING</em></div>}
    </div>
  );
  const menu = [
    ...(last && last.seat === other && !m.state.query ? [{ label: `Query ${opp.name}'s ${label(last)}`, onClick: () => void post("query") }] : []),
    { label: "Board camera", onClick: () => setCamSheet(true) },
    { label: "Back to Play online (match carries on)", onClick: () => nav("/online") },
    { label: "End match for both of you", danger: true, onClick: () => { if (window.confirm("End this match for both of you?")) void post("leave"); } },
  ];
  if (isCricket(m)) {
    const cm = m.state.marks ?? [CRICKET_NUMS.map(() => 0), CRICKET_NUMS.map(() => 0)];
    const cp = m.state.points ?? [0, 0];
    return createPortal(
      <div className="ol-scorer">
        <ModernCricket
          heading={`Cricket · Leg ${m.state.leg}`}
          legsLine={`${m.settings.legs === 1 ? "1 leg" : `First to ${Math.floor(m.settings.legs / 2) + 1}`} · online`}
          names={[m.players[0].name, m.players[1].name]} solo={false} cutThroat={false}
          scores={cp} marks={cm} nums={CRICKET_NUMS} labels={CRICKET_NUMS.map(n => (n === 25 ? "Bull" : String(n)))}
          turn={m.state.turn} legWins={m.state.legsWon} legsNeeded={Math.floor(m.settings.legs / 2) + 1}
          visitDarts={myTurn ? visitDarts : []}
          disabled={!myTurn || busy}
          waitingMsg={myTurn ? undefined : `${opp.name} throwing…`}
          onDart={d => { if (!myTurn || busy) return; const ds = [...visitDarts, d]; setVisitDarts(ds); if (ds.length === 3) void sendCricket(ds); }}
          onMiss={() => { if (!myTurn || busy) return; const ds = [...visitDarts, { segment: 0, multiplier: 1, value: 0, label: "Miss" } as Dart]; setVisitDarts(ds); if (ds.length === 3) void sendCricket(ds); }}
          onUndo={() => { if (visitDarts.length) setVisitDarts(ds => ds.slice(0, -1)); else void post("undo"); }}
          onEndVisit={() => { if (myTurn && !busy) void sendCricket(visitDarts.length ? visitDarts : [{ segment: 0, multiplier: 1, value: 0, label: "Miss" } as Dart]); }}
          menu={menu} topBanner={banner} bannerClass="ol-tall"
        />
        {camSheet && camera}
      </div>,
      document.body,
    );
  }
  // Full screen over the app, like the in-person scorer.
  return createPortal(
    <div className="ol-scorer">
      <ModernX01
        mode={mode} canTotal onMode={setMode}
        names={[m.players[0].name, m.players[1].name]} solo={false}
        scores={rem}
        turn={m.state.turn}
        heading={`${m.settings.start} · Leg ${m.state.leg}`}
        legsLine={`${m.settings.legs === 1 ? "1 leg" : `First to ${Math.floor(m.settings.legs / 2) + 1}`} · online`}
        legWins={m.state.legsWon} legsNeeded={Math.floor(m.settings.legs / 2) + 1}
        stats={[{ avg: m.players[0].avg.toFixed(1), darts: dartsBy(0) }, { avg: m.players[1].avg.toFixed(1), darts: dartsBy(1) }]}
        routes={[0, 1].map(i => { const v = live(i as 0 | 1); return i === m.state.turn && v <= 170 && v > 1 ? CHECKOUTS[v] : undefined; }) as [string | undefined, string | undefined]}
        visitDarts={myTurn ? visitDarts : []}
        bust={!!bustMsg} bustMsg={bustMsg}
        waitingMsg={myTurn ? undefined : `${opp.name} throwing…`}
        disabled={!myTurn || busy || !!bustMsg}
        doubleOut={m.settings.doubleOut}
        onDart={onDart}
        onMiss={() => onDart({ segment: 0, multiplier: 1, value: 0, label: "Miss" })}
        onUndo={() => { if (visitDarts.length) setVisitDarts(ds => ds.slice(0, -1)); else void post("undo"); }}
        onDarts={ds => { if (myTurn && !busy) void sendVisit(ds.reduce((t, d) => t + d.value, 0), ds.length, false); }}
        topBanner={banner} bannerClass="ol-tall"
        menu={menu}
        lastVisit={[lastBy(0), lastBy(1)]}
      />
      {camSheet && camera}
    </div>,
    document.body,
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
      {remote && <ClipCam stream={remote} context="Online" accept={v => v.player === oppName} />}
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
