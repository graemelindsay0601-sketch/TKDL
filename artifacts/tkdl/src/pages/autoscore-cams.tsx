/**
 * Board cameras (Graeme, 28 Dec 2026): every camera plugged into this computer at once, for a board with its own
 * cameras round the ring (Graeme's are three USB cameras). First job is the test: do they work as plain webcams, all
 * at the same time, and can each one find the board. Only the cameras are used: nothing from any maker's processor,
 * software or website. Behind the Autoscore Lab switch.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, Check, ClipboardCopy, Crosshair, RefreshCw, X } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { apply, R, type Calibration } from "@/features/autoscore/geometry";
import { findBoardByColour } from "@/features/autoscore/board-colour";
import "@/features/autoscore/lab.css";
import "./autoscore-cams.css";

type Cam = {
  id: string; label: string; stream: MediaStream | null; error: string; w: number; h: number; fps: number;
  found: { cal: Calibration; match: number; sure: boolean; at: number } | null; finding: boolean; tried: boolean; note: string;
};

/** Picture sizes to try, biggest first. Several cameras on one USB share its bandwidth, so if they don't all
 *  open at one size we close them all and try the next one down. */
const LEVELS: { w: number; h: number; fps: number }[] = [
  { w: 1280, h: 720, fps: 30 }, { w: 960, h: 540, fps: 30 }, { w: 640, h: 480, fps: 30 },
  { w: 640, h: 360, fps: 15 }, { w: 424, h: 240, fps: 15 }, { w: 320, h: 240, fps: 15 },
];
const isVirtual = (label: string) => /virtual|obs|mirrorto|snap camera|droidcam|broadcast/i.test(label);

/** Open one camera at no more than this size. resizeMode "none" stops Chrome opening the camera at full HD
 *  and shrinking it afterwards, which would still use the full USB bandwidth. */
async function openCam(deviceId: string, lv: { w: number; h: number; fps: number }): Promise<MediaStream> {
  const base = { deviceId: { exact: deviceId }, width: { max: lv.w }, height: { max: lv.h }, frameRate: { max: lv.fps } };
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { ...base, resizeMode: { exact: "none" } } as MediaTrackConstraints, audio: false });
  } catch (e) {
    if ((e as DOMException)?.name !== "OverconstrainedError") throw e;
    return await navigator.mediaDevices.getUserMedia({ video: base, audio: false });
  }
}

export default function AutoscoreCams() {
  const on = useFeature("autoscore_lab");
  const [cams, setCams] = useState<Cam[]>([]);
  const [state, setState] = useState<"idle" | "starting" | "on" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const camsRef = useRef<Cam[]>([]); camsRef.current = cams;
  const patch = (id: string, p: Partial<Cam>) => setCams(cs => cs.map(c => (c.id === id ? { ...c, ...p } : c)));

  const stopAll = () => { camsRef.current.forEach(c => c.stream?.getTracks().forEach(t => t.stop())); };
  useEffect(() => stopAll, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    stopAll(); setCams([]); setState("starting"); setMsg("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't use cameras here.");
      // Asking once first is what makes the browser show each camera's name. If the camera it picks is busy
      // ("Could not start video source": another app has it), carry on and try each camera on its own.
      try {
        const first = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        first.getTracks().forEach(t => t.stop());
      } catch (e) {
        if ((e as DOMException)?.name === "NotAllowedError" || (e as DOMException)?.name === "SecurityError") throw e;
      }
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
      if (!devices.length) throw new Error("No cameras found. Check they're plugged in, then try again.");
      const list: Cam[] = devices.map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}`, stream: null, error: "", w: 0, h: 0, fps: 0, found: null, finding: false, tried: false, note: "" }));
      setCams(list);
      // Virtual cameras (OBS, phone mirroring…) aren't board cameras: leave them out.
      const real = list.filter(c => !isVirtual(c.label));
      list.filter(c => isVirtual(c.label)).forEach(c => patch(c.id, { error: "Skipped: this is a virtual camera from another app, not a board camera." }));
      // Try every real camera at one size; if any won't open, close them all and step down a size.
      let opened: Record<string, MediaStream> = {}, errs: Record<string, DOMException> = {};
      for (let li = 0; li < LEVELS.length; li++) {
        opened = {}; errs = {};
        for (const c of real) {
          try { opened[c.id] = await openCam(c.id, LEVELS[li]); } catch (e) { errs[c.id] = e as DOMException; }
        }
        const allOk = Object.keys(opened).length === real.length;
        if (allOk || li === LEVELS.length - 1) break;
        Object.values(opened).forEach(st => st.getTracks().forEach(t => t.stop()));
        await new Promise(r => setTimeout(r, 300)); // give Windows a moment to free the USB bandwidth
      }
      for (const c of real) {
        const stream = opened[c.id];
        if (stream) {
          const s = stream.getVideoTracks()[0]?.getSettings() ?? {};
          const note = (s.width ?? 0) < 1280 ? `Opened at ${s.width}×${s.height} so all the cameras fit on USB together.` : "";
          patch(c.id, { stream, note, w: s.width ?? 0, h: s.height ?? 0 });
        } else {
          const err = errs[c.id];
          patch(c.id, { error: err?.name === "NotReadableError" || /could not start video source/i.test(err?.message ?? "") ? "Couldn't open it, even at the smallest size. Something else may be using it, or USB is full: try plugging this camera into a different USB socket (front vs back of the PC), then click Look again." : `Couldn't open it (${err?.name ?? "error"}: ${err?.message ?? ""})` });
        }
      }
      setState("on");
    } catch (e) {
      setState("error");
      const err = e as DOMException;
      setMsg(err?.name === "NotAllowedError" ? "The browser was told not to use the camera. Allow cameras for this site in the browser's settings, then try again." : String(err?.message ?? e));
    }
  }

  function report() {
    const lines = [`Board cameras · ${new Date().toLocaleString("en-GB")} · ${navigator.userAgent}`,
      ...cams.map((c, i) => `${i + 1}. ${c.label} · ${c.error ? `ERROR ${c.error}` : `${c.w}×${c.h} · ${c.fps ? `${c.fps} fps` : "fps ?"}${c.note ? ` · ${c.note}` : ""}`}`
        + (c.found ? ` · board found (match ${c.found.match.toFixed(2)}${c.found.sure ? ", sure" : ""})` : c.tried ? " · board NOT found" : c.stream ? " · board not looked for" : ""))];
    void navigator.clipboard?.writeText(lines.join("\n")).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  }

  if (!on) return <div className="asl"><p className="asl-empty">The Autoscore Lab isn't switched on.</p></div>;
  const working = cams.filter(c => c.stream).length;
  const boardCams = cams.filter(c => !isVirtual(c.label)).length;
  return (
    <div className="asl acm">
      <h1 className="acm-h">Board cameras</h1>
      <p className="acm-lead">Plug the board's cameras into this computer, then click Start. Each one should show a picture. Then click Find the board on each, with the board empty.</p>
      <div className="acm-bar">
        <button type="button" className="acm-go" onClick={() => void start()} disabled={state === "starting"}>
          {state === "on" ? <><RefreshCw size={16} />Look again</> : <><Camera size={16} />{state === "starting" ? "Starting…" : "Start"}</>}
        </button>
        {cams.length > 0 && <button type="button" className="acm-sec" onClick={report}>{copied ? <><Check size={16} />Copied</> : <><ClipboardCopy size={16} />Copy report for Claude</>}</button>}
      </div>
      {msg && <p className="acm-err">{msg}</p>}
      {state === "on" && <p className="acm-sum">{working} of {boardCams} camera{boardCams === 1 ? "" : "s"} working at the same time.</p>}
      <div className="acm-grid">
        {cams.map((c, i) => <CamTile key={c.id} n={i + 1} c={c} onFps={fps => patch(c.id, { fps })} onFound={f => patch(c.id, f)} />)}
      </div>
    </div>
  );
}

function CamTile({ n, c, onFps, onFound }: { n: number; c: Cam; onFps: (fps: number) => void; onFound: (p: Partial<Cam>) => void }) {
  const vid = useRef<HTMLVideoElement>(null), over = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const v = vid.current; if (!v || !c.stream) return;
    v.srcObject = c.stream; void v.play().catch(() => {});
    // Frames per second, counted over two seconds.
    let frames = 0, t0 = performance.now(), live = true;
    const tick = () => {
      if (!live) return; frames++;
      const t = performance.now(); if (t - t0 >= 2000) { onFps(Math.round((frames * 1000) / (t - t0))); frames = 0; t0 = t; }
      const rv = v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (rv.requestVideoFrameCallback) rv.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
    };
    tick();
    return () => { live = false; };
  }, [c.stream]); // eslint-disable-line react-hooks/exhaustive-deps

  // The rings drawn over the picture once the board is found, so it's plain whether it lined up.
  useEffect(() => {
    const cv = over.current, v = vid.current; if (!cv || !v) return;
    const w = v.videoWidth || c.w, h = v.videoHeight || c.h; if (!w || !h) return;
    cv.width = w; cv.height = h;
    const g = cv.getContext("2d")!; g.clearRect(0, 0, w, h);
    if (!c.found) return;
    g.lineWidth = Math.max(2, w / 400); g.strokeStyle = c.found.sure ? "#4ade80" : "#facc15";
    for (const r of [R.doubleOut, R.doubleIn, R.trebleOut, R.trebleIn, R.outer]) {
      g.beginPath();
      for (let k = 0; k <= 72; k++) { const a = (k / 72) * Math.PI * 2, p = apply(c.found.cal.toImg, { x: r * Math.sin(a), y: -r * Math.cos(a) }); if (k) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }
      g.stroke();
    }
    const t = apply(c.found.cal.toImg, { x: 0, y: -R.doubleOut - 14 });
    g.fillStyle = "#fff"; g.font = `bold ${Math.round(w / 28)}px Oswald, sans-serif`; g.textAlign = "center"; g.fillText("20", t.x, t.y);
  }, [c.found, c.w, c.h]);

  async function find() {
    const v = vid.current; if (!v || !v.videoWidth) return;
    onFound({ finding: true });
    const cv = document.createElement("canvas"); cv.width = v.videoWidth; cv.height = v.videoHeight;
    const g = cv.getContext("2d", { willReadFrequently: true })!; g.drawImage(v, 0, 0);
    await new Promise(r => setTimeout(r, 30));
    const f = findBoardByColour(g.getImageData(0, 0, cv.width, cv.height), cv.width);
    onFound({ finding: false, tried: true, found: f ? { cal: f.cal, match: f.match, sure: f.sure, at: Date.now() } : null });
  }

  return (
    <div className={`acm-tile${c.error ? " bad" : c.stream ? " ok" : ""}`}>
      <div className="acm-th"><b>{n}</b><span title={c.label}>{c.label}</span>{c.error ? <X size={15} /> : c.stream ? <Check size={15} /> : null}</div>
      <div className="acm-view">
        {c.stream ? <><video ref={vid} muted playsInline /><canvas ref={over} /></> : <div className="acm-none">{c.error || "Opening…"}</div>}
      </div>
      {c.stream && (
        <div className="acm-tf">
          <span>{c.w}×{c.h}{c.fps ? ` · ${c.fps} fps` : ""}</span>
          <button type="button" onClick={() => void find()} disabled={c.finding}><Crosshair size={14} />{c.finding ? "Looking…" : c.found ? "Find again" : "Find the board"}</button>
        </div>
      )}
      {c.note && <p className="acm-note">{c.note}</p>}
      {c.tried && !c.found && !c.finding && <p className="acm-note warn">Couldn't find the board in this picture. Check the board is in view, empty and lit, then try again.</p>}
      {c.found && <p className={`acm-note ${c.found.sure ? "good" : ""}`}>{c.found.sure ? "Board found: the green rings should sit on the board's rings." : "Found something like a board: check the yellow rings sit on the board's rings."}</p>}
    </div>
  );
}
