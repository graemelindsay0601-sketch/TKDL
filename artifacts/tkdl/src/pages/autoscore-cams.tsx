/**
 * Board cameras (Graeme, 28 Dec 2026): every camera plugged into this computer at once, for a board with its own
 * cameras round the ring (Graeme's are three USB cameras). First job is the test: do they work as plain webcams, all
 * at the same time, and can each one find the board. Only the cameras are used: nothing from any maker's processor,
 * software or website. Behind the Autoscore Lab switch.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, Check, ClipboardCopy, Crosshair, Gauge, RefreshCw, X } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { apply, R, type Calibration } from "@/features/autoscore/geometry";
import { findBoardByColour } from "@/features/autoscore/board-colour";
import "@/features/autoscore/lab.css";
import "./autoscore-cams.css";

type Cam = {
  id: string; label: string; stream: MediaStream | null; error: string; w: number; h: number; fps: number;
  found: { cal: Calibration; match: number; sure: boolean; at: number } | null; finding: boolean; tried: boolean; note: string;
  caps: string; test: TestResult | null; testing: boolean;
};
type TestResult = { secs: number; fps: number; worstGapMs: number; slowGaps: number; workMs: number; verdict: "good" | "ok" | "poor" };

/** Quality first. HD at 25+ fps makes Chrome use the camera's compressed (MJPEG) picture, which is the same
 *  quality but a fraction of the USB bandwidth, so three cameras fit where uncompressed HD (about 14 fps) won't.
 *  The picture is never made smaller unless you choose that yourself. */
type Size = "hd" | "small";
const SIZES: Record<Size, { w: number; h: number; label: string }> = {
  hd: { w: 1280, h: 720, label: "HD 1280×720" }, small: { w: 640, h: 480, label: "Smaller 640×480" },
};
const isVirtual = (label: string) => /virtual|obs|mirrorto|snap camera|droidcam|broadcast/i.test(label);

async function gum(v: MediaTrackConstraints) {
  try { return await navigator.mediaDevices.getUserMedia({ video: { ...v, resizeMode: { exact: "none" } } as MediaTrackConstraints, audio: false }); }
  catch (e) { if ((e as DOMException)?.name !== "OverconstrainedError") throw e; return await navigator.mediaDevices.getUserMedia({ video: v, audio: false }); }
}

/** Open one camera at the chosen size, insisting on a real 25+ fps first (the compressed picture). Only if the
 *  camera can't do that does it fall back to whatever frame rate it gives, and says so. */
async function openCam(deviceId: string, size: Size): Promise<{ stream: MediaStream; note: string }> {
  const { w, h } = SIZES[size];
  const base = { deviceId: { exact: deviceId }, width: { exact: w }, height: { exact: h } };
  try { return { stream: await gum({ ...base, frameRate: { min: 25, ideal: 30 } }), note: "" }; }
  catch (e) { if (!["OverconstrainedError", "NotReadableError"].includes((e as DOMException)?.name)) throw e; }
  const stream = await gum({ ...base, frameRate: { ideal: 30 } });
  return { stream, note: "Couldn't get 25+ fps from this camera at this size, so it's on a slower mode. The autoscorer wants 25+." };
}

function capsOf(st: MediaStream): string {
  const t = st.getVideoTracks()[0] as MediaStreamTrack & { getCapabilities?: () => MediaTrackCapabilities };
  const c = t?.getCapabilities?.(); if (!c) return "";
  return `camera can do up to ${c.width?.max ?? "?"}×${c.height?.max ?? "?"} at ${Math.round(c.frameRate?.max ?? 0) || "?"} fps`;
}

export default function AutoscoreCams() {
  const on = useFeature("autoscore_lab");
  const [cams, setCams] = useState<Cam[]>([]);
  const [state, setState] = useState<"idle" | "starting" | "on" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [size, setSize] = useState<Size>("hd");
  const [testRun, setTestRun] = useState(0);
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
      const list: Cam[] = devices.map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}`, stream: null, error: "", w: 0, h: 0, fps: 0, found: null, finding: false, tried: false, note: "", caps: "", test: null, testing: false }));
      setCams(list);
      // Virtual cameras (OBS, phone mirroring…) aren't board cameras: leave them out.
      const real = list.filter(c => !isVirtual(c.label));
      list.filter(c => isVirtual(c.label)).forEach(c => patch(c.id, { error: "Skipped: this is a virtual camera from another app, not a board camera." }));
      // One at a time: each one reserves its USB bandwidth as it opens.
      for (const c of real) {
        try {
          const { stream, note } = await openCam(c.id, size);
          const st = stream.getVideoTracks()[0]?.getSettings() ?? {};
          patch(c.id, { stream, note, w: st.width ?? 0, h: st.height ?? 0, caps: capsOf(stream) });
        } catch (e) {
          const err = e as DOMException;
          patch(c.id, { error: err?.name === "NotReadableError" || /could not start video source/i.test(err?.message ?? "")
            ? "Couldn't open it: USB has no room left for it (or another app has it). Try this camera in a USB socket on the other side of the PC (front vs back are usually separate), then click Look again."
            : err?.name === "OverconstrainedError" ? `This camera can't do ${SIZES[size].label}.` : `Couldn't open it (${err?.name ?? "error"}: ${err?.message ?? ""})` });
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
    const lines = [`Board cameras · ${new Date().toLocaleString("en-GB")} · ${SIZES[size].label} · ${navigator.hardwareConcurrency ?? "?"} CPU threads · ${navigator.userAgent}`,
      ...cams.map((c, i) => `${i + 1}. ${c.label} · ${c.error ? `ERROR ${c.error}` : `${c.w}×${c.h} · ${c.fps ? `${c.fps} fps` : "fps ?"}${c.note ? ` · ${c.note}` : ""}`}`
        + (c.found ? ` · board found (match ${c.found.match.toFixed(2)}${c.found.sure ? ", sure" : ""})` : c.tried ? " · board NOT found" : c.stream ? " · board not looked for" : "")
        + (c.caps ? ` · ${c.caps}` : "")
        + (c.test ? ` · LOAD TEST ${c.test.secs}s: ${c.test.fps} fps, worst gap ${c.test.worstGapMs} ms, ${c.test.slowGaps} slow gaps, ${c.test.workMs} ms work per frame → ${c.test.verdict.toUpperCase()}` : ""))];
    void navigator.clipboard?.writeText(lines.join("\n")).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  }

  if (!on) return <div className="asl"><p className="asl-empty">The Autoscore Lab isn't switched on.</p></div>;
  const working = cams.filter(c => c.stream).length;
  const boardCams = cams.filter(c => !isVirtual(c.label)).length;
  const testing = cams.some(c => c.testing);
  return (
    <div className="asl acm">
      <h1 className="acm-h">Board cameras</h1>
      <p className="acm-lead">Plug the board's cameras into this computer, then click Start. Each one should show a picture. Then click Find the board on each, with the board empty. Load test runs all the cameras flat out for a minute, doing the same work per frame the autoscorer will, and says whether each keeps up.</p>
      <div className="acm-bar">
        <button type="button" className="acm-go" onClick={() => void start()} disabled={state === "starting"}>
          {state === "on" ? <><RefreshCw size={16} />Look again</> : <><Camera size={16} />{state === "starting" ? "Starting…" : "Start"}</>}
        </button>
        <select className="acm-size" value={size} onChange={e => setSize(e.target.value as Size)} disabled={state === "starting" || testing} aria-label="Picture size">
          {(Object.keys(SIZES) as Size[]).map(k => <option key={k} value={k}>{SIZES[k].label}</option>)}
        </select>
        {working > 0 && <button type="button" className="acm-sec" onClick={() => setTestRun(n => n + 1)} disabled={testing}><Gauge size={16} />{testing ? "Testing… 60s" : "Load test (60s)"}</button>}
        {cams.length > 0 && <button type="button" className="acm-sec" onClick={report}>{copied ? <><Check size={16} />Copied</> : <><ClipboardCopy size={16} />Copy report for Claude</>}</button>}
      </div>
      {msg && <p className="acm-err">{msg}</p>}
      {state === "on" && <p className="acm-sum">{working} of {boardCams} camera{boardCams === 1 ? "" : "s"} working at the same time.</p>}
      <div className="acm-grid">
        {cams.map((c, i) => <CamTile key={c.id} n={i + 1} c={c} onFps={fps => patch(c.id, { fps })} onFound={f => patch(c.id, f)} testRun={testRun} />)}
      </div>
    </div>
  );
}

function CamTile({ n, c, onFps, onFound, testRun }: { n: number; c: Cam; onFps: (fps: number) => void; onFound: (p: Partial<Cam>) => void; testRun: number }) {
  const vid = useRef<HTMLVideoElement>(null), over = useRef<HTMLCanvasElement>(null);

  // Load test: for 60 seconds, on every new frame, copy the full picture out and compare it with the last one,
  // which is the work the autoscorer does to spot a dart landing. Records the real frame rate, the longest wait
  // between frames, and how long that work takes. All cameras run at once, so it tests the whole computer.
  useEffect(() => {
    const v = vid.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }) | null;
    if (!testRun || !v || !c.stream || !v.requestVideoFrameCallback) return;
    onFound({ testing: true, test: null });
    const cv = document.createElement("canvas"); cv.width = v.videoWidth; cv.height = v.videoHeight;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    let prev: Uint8ClampedArray | null = null, motion = 0, frames = 0, last = 0, worst = 0, slow = 0, work = 0, live = true;
    const t0 = performance.now(), DUR = 60000;
    const tick = () => {
      if (!live) return;
      const now = performance.now();
      if (last) { const gap = now - last; worst = Math.max(worst, gap); if (gap > 100) slow++; }
      last = now; frames++;
      const w0 = performance.now();
      g.drawImage(v, 0, 0); const px = g.getImageData(0, 0, cv.width, cv.height).data;
      if (prev) { let d = 0; for (let i = 0; i < px.length; i += 16) d += Math.abs(px[i] - prev[i]); motion = d; }
      prev = px; work += performance.now() - w0; void motion;
      if (now - t0 < DUR) v.requestVideoFrameCallback!(tick);
      else {
        const secs = Math.round((now - t0) / 1000), fps = Math.round((frames / (now - t0)) * 10000) / 10, workMs = Math.round((work / frames) * 10) / 10;
        const verdict = fps >= 25 && worst < 150 && slow <= 5 ? "good" : fps >= 20 && worst < 300 ? "ok" : "poor";
        onFound({ testing: false, test: { secs, fps, worstGapMs: Math.round(worst), slowGaps: slow, workMs, verdict } });
      }
    };
    v.requestVideoFrameCallback(tick);
    return () => { live = false; };
  }, [testRun]); // eslint-disable-line react-hooks/exhaustive-deps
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
      {c.note && <p className="acm-note warn">{c.note}</p>}
      {c.caps && <p className="acm-note">This {c.caps}.</p>}
      {c.testing && <p className="acm-note">Load test running…</p>}
      {c.test && <p className={`acm-note ${c.test.verdict === "good" ? "good" : "warn"}`}>
        Load test: {c.test.fps} fps, longest wait {c.test.worstGapMs} ms, {c.test.workMs} ms of work per frame. {c.test.verdict === "good" ? "Good enough for the autoscorer." : c.test.verdict === "ok" ? "Usable, but some frames came late." : "Not keeping up: frames are slow or missing."}
      </p>}
      {c.tried && !c.found && !c.finding && <p className="acm-note warn">Couldn't find the board in this picture. Check the board is in view, empty and lit, then try again.</p>}
      {c.found && <p className={`acm-note ${c.found.sure ? "good" : ""}`}>{c.found.sure ? "Board found: the green rings should sit on the board's rings." : "Found something like a board: check the yellow rings sit on the board's rings."}</p>}
    </div>
  );
}
