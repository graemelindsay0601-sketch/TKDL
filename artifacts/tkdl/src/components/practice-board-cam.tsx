import { useEffect, useRef, useState } from "react";
import { Camera, X, Share2, Minimize2, Maximize2, ArrowLeftRight } from "lucide-react";
import { BoardCams, newCid, type Client } from "@/lib/online-rtc";
import { BoardVideo } from "@/components/board-video";
import "@/styles/online.css";
import { ClipCam } from "@/features/clips/ClipCam";

/**
 * Practice board camera: point a second phone at the board and see it on the device you're
 * practising on. Floats over any practice game. No login needed on either device; the video
 * goes phone to phone (same as online matches), the server only passes the set-up messages.
 */
type Room = { room: number; token: string; key: string };

export function PracticeBoardCam() {
  // Same switch as Online Play; works logged out too (shared-device Practice).
  const [allowed, setAllowed] = useState(false);
  useEffect(() => { fetch("/api/practice-cam/allowed", { credentials: "include" }).then(r => r.json()).then(d => setAllowed(!!d.allowed)).catch(() => {}); }, []);
  const [room, setRoom] = useState<Room | null>(null);
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [camHere, setCamHere] = useState(false);
  const [big, setBig] = useState(false);
  // Which side the small picture sits on, so it never hides a score you need (remembered on this device).
  const [left, setLeft] = useState(() => { try { return localStorage.getItem("tkdl:pbc-side") === "left"; } catch { return false; } });
  const flipSide = () => setLeft(l => { try { localStorage.setItem("tkdl:pbc-side", l ? "right" : "left"); } catch { /* private mode */ } return !l; });
  const [err, setErr] = useState("");
  const cid = useRef(newCid()).current;


  useEffect(() => {
    if (!room) return;
    const cams = new BoardCams(cid, 0, (to, data) => {
      void fetch(`/api/practice-cam/${room.room}/signal`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ auth: room.token, from: cid, to, data }) });
    }, { toAnyViewer: true });
    cams.onRemote = s => { setRemote(s); if (s) setOpen(false); };
    const es = new EventSource(`/api/practice-cam/${room.room}/stream?cid=${cid}&auth=${room.token}`);
    es.addEventListener("presence", e => {
      const d = JSON.parse((e as MessageEvent).data) as { clients: Client[] };
      setCamHere(d.clients.some(c => c.role === "camera"));
      cams.setClients(d.clients.filter(c => c.cid !== cid));
    });
    es.addEventListener("signal", e => { const d = JSON.parse((e as MessageEvent).data); void cams.handle(d.from, d.data); });
    return () => { es.close(); cams.stop(); setRemote(null); };
  }, [room, cid]);

  if (!allowed) return null;

  const start = async () => {
    setOpen(true); setErr("");
    if (room) return;
    try {
      const r = await fetch("/api/practice-cam", { method: "POST", credentials: "include" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Couldn't start the camera");
      setRoom(d);
    } catch (e) { setErr((e as Error).message); }
  };
  const stop = () => { setRoom(null); setOpen(false); setRemote(null); setCamHere(false); };
  const url = room ? `${window.location.origin}/online/cam/${room.key}` : "";

  return (
    <>
      {!remote && !open && (
        <button type="button" className="pbc-fab" onClick={() => void start()} aria-label="Board camera"><Camera size={17} /><span>Board cam</span></button>
      )}
      {open && !remote && (
        <div className="pbc-sheet" role="dialog" aria-label="Board camera">
          <button type="button" className="pbc-x" onClick={stop} aria-label="Close"><X size={16} /></button>
          <small>Board camera</small>
          <b>See your board on this screen</b>
          <p>On a second phone or tablet open <strong>{window.location.host}/online/cam</strong> and enter the code, or send it the link. Then prop it up facing the board.</p>
          <div className="ol-camkey" style={{ marginTop: 10 }}>
            <div className="l"><small>Camera code</small><em>{room?.key ?? "······"}</em>
              <p>{camHere ? <><i className="ok" />Camera connected, starting video…</> : err || "Waiting for the camera phone…"}</p></div>
            <button type="button" disabled={!room} onClick={() => { if (navigator.share) void navigator.share({ title: "TKDL board camera", url }).catch(() => {}); else void navigator.clipboard?.writeText(url); }}><Share2 size={16} />Share</button>
          </div>
        </div>
      )}
      {remote && (
        <div className={`pbc-pip ${big ? "big" : ""} ${left ? "left" : ""}`}>
          <BoardVideo stream={remote} title="Your board"><div className="ol-vlive"><i />BOARD</div><ClipCam stream={remote} context="Practice" /></BoardVideo>
          <div className="pbc-btns">
            {!big && <button type="button" onClick={flipSide} aria-label="Move to the other side"><ArrowLeftRight size={14} /></button>}
            <button type="button" onClick={() => setBig(b => !b)} aria-label={big ? "Smaller" : "Bigger"}>{big ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
            <button type="button" onClick={stop} aria-label="Turn off the board camera"><X size={14} /></button>
          </div>
        </div>
      )}
    </>
  );
}
