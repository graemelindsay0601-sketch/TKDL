/**
 * Autoscore Lab (24 Dec 2026): a test bench for camera auto-scoring with one phone. Set the phone to the side of the
 * board; it finds the board by itself (or you tap four points), and throw. Every detector (features/autoscore/engines.ts) guesses each dart;
 * you say what it really was, and that's saved with small before/after pictures. The Results tab shows which detector
 * is right most often, so the numbers decide which one goes into the scorer. Behind the "autoscore_lab" switch.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, RotateCcw, RotateCw, Trash2, Download, MonitorSmartphone, Link2 } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { useAuth } from "@/context/auth";
import { CAL_BOARD, CAL_NAMES, R, ORDER, apply, calibrate, placement, type Calibration, type Pt } from "@/features/autoscore/geometry";
import { boardRegion, ENGINES, localGain, type Gray, type Guess } from "@/features/autoscore/engines";
import { warpGray, Watcher } from "@/features/autoscore/watcher";
import { loadTipModel, modelGuess, whereTipGuess } from "@/features/autoscore/model";
import type { Rgb } from "@/features/autoscore/model-crop";
import { LabLink, joinRoom, keepAwake, dartBeep, type LinkMsg, type LinkState } from "@/features/autoscore/link";
import { DisplayScreen } from "@/features/autoscore/DisplayScreen";
import { findBoard, grabForFinder, loadBoardFinder } from "@/features/autoscore/board-finder";
import { findBoardByColour, turnNumbers } from "@/features/autoscore/board-colour";
import { cropTransform, drawCropped, fitBox, getCrop, MAX_ZOOM, NO_CROP, setCrop, type Crop } from "@/features/autoscore/crop";
import "@/features/autoscore/lab.css";

const W = 640;
const COLOURS: Record<string, string> = { "diff-pca": "#ffd24a", "diff-shaft": "#5aa2ff", "diff-pose": "#3cc878", "diff-model": "#ff6ad5", "where+tip": "#ff8a3d" };
type Frame = { gray: Gray; rgba: ImageData };
type LabDart = { id: number; guesses: Guess[]; before: Frame | null; after: Frame | null; status: "open" | "saved" | "skipped"; confirmed?: string; map?: number[]; at?: string };
type Stage = "intro" | "find" | "calibrate" | "check" | "play";
/** The last calibration on this device, so a phone that hasn't moved needn't be tapped again. */
const CAL_KEY = "tkdl:asl-cal";
type SavedCal = { img: Pt[]; w: number; h: number; at: string; crop?: Crop };
const loadCal = (): SavedCal | null => { try { const v = JSON.parse(localStorage.getItem(CAL_KEY) ?? "null"); return v?.img?.length === 4 ? v : null; } catch { return null; } };
const saveCal = (c: SavedCal) => { try { localStorage.setItem(CAL_KEY, JSON.stringify(c)); } catch { /* private mode */ } };
const nameOf = (id: string) => ENGINES.find(e => e.id === id)?.name ?? (id === "diff-model" ? "Compare + trained model" : id === "where+tip" ? "Two trained models" : id);
const HI = 1280;
/** The full picture (up to 1280 wide) for the trained model. */
function grabHi(video: HTMLVideoElement, canvas: HTMLCanvasElement): Rgb | null {
  if (!video.videoWidth) return null;
  const w = Math.min(HI, video.videoWidth), h = Math.round((w * video.videoHeight) / video.videoWidth);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  drawCropped(ctx, video, w, h);   // the zoomed-in part, at up to 1280 wide
  return { w, h, data: ctx.getImageData(0, 0, w, h).data, channels: 4 };
}

/** Three full-resolution pictures 50 ms apart, averaged (flicker and noise cancel; the board has settled). */
async function grabHiAvg(video: HTMLVideoElement, canvas: HTMLCanvasElement): Promise<Rgb | null> {
  const shots: Rgb[] = [];
  for (let i = 0; i < 3; i++) {
    const r = grabHi(video, canvas); if (r) shots.push({ ...r, data: new Uint8ClampedArray(r.data) });
    if (i < 2) await new Promise(res => setTimeout(res, 50));
  }
  if (!shots.length) return null;
  const out = new Uint8ClampedArray(shots[0].data.length), n = shots.length;
  for (let i = 0; i < out.length; i++) { let t = 0; for (const s of shots) t += s.data[i]; out[i] = t / n; }
  return { ...shots[0], data: out };
}

/** A full-size picture lined up with the newer one: out(x) = in(T x), nearest pixel (the board drifted between them). */
function warpRgb(f: Rgb, T: number[]): Rgb {
  if (T[0] === 1 && T[1] === 0 && T[3] === 0 && T[4] === 1 && Math.abs(T[2]) < 0.5 && Math.abs(T[5]) < 0.5) return f;
  const { w, h, channels: c } = f, out = new Uint8ClampedArray(f.data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(w - 1, Math.max(0, Math.round(T[0] * x + T[1] * y + T[2]))), sy = Math.min(h - 1, Math.max(0, Math.round(T[3] * x + T[4] * y + T[5])));
    const o = (y * w + x) * c, i = (sy * w + sx) * c; for (let k = 0; k < c; k++) out[o + k] = f.data[i + k];
  }
  return { ...f, data: out };
}

/** `before` relit to match `after` place by place (flicker bands, exposure), for the trained models. */
function matchLighting(before: Rgb, after: Rgb): Rgb {
  const { w, h, channels: c } = before, n = w * h, gb = new Uint8Array(n), ga = new Uint8Array(n);
  for (let i = 0; i < n; i++) { gb[i] = (before.data[i * c] * 77 + before.data[i * c + 1] * 150 + before.data[i * c + 2] * 29) >> 8; ga[i] = (after.data[i * c] * 77 + after.data[i * c + 1] * 150 + after.data[i * c + 2] * 29) >> 8; }
  const g = localGain(gb, ga, w, h, 1, 96), out = new Uint8ClampedArray(before.data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = g(x, y), i = (y * w + x) * c;
    out[i] = before.data[i] * k; out[i + 1] = before.data[i + 1] * k; out[i + 2] = before.data[i + 2] * k; if (c === 4) out[i + 3] = 255;
  }
  return { ...before, data: out };
}

/** Of the ways round the colours allow (two segments apart), the one whose 20 is where the trained finder puts it. */
function wayRound(colour: Calibration, model: Calibration): { cal: Calibration; numbersSure: boolean } {
  const m20 = apply(model.toImg, { x: 0, y: -170 }), bull = apply(colour.toImg, { x: 0, y: 0 });
  let best = colour, bestD = Infinity;
  for (let k = -4; k <= 5; k++) {
    const c = turnNumbers(colour, 2 * k), p = apply(c.toImg, { x: 0, y: -170 }), d = Math.hypot(p.x - m20.x, p.y - m20.y);
    if (d < bestD) { bestD = d; best = c; }
  }
  // Sure if the trained finder's 20 is well within a segment of it (a segment out is about a third of the radius).
  const r = Math.hypot(m20.x - bull.x, m20.y - bull.y) || 1;
  return { cal: best, numbersSure: bestD < r * 0.15 };
}

export default function AutoscoreLab() {
  const on = useFeature("autoscore_lab");
  const [tab, setTab] = useState<"lab" | "results">("lab");
  // This device: the camera phone (or the only device), or the screen that shows the scores.
  const [role, setRole] = useState<"camera" | "display">("camera");
  if (!on) return <div className="asl"><p className="asl-empty">The Autoscore Lab isn't switched on.</p></div>;
  return (
    <div className="asl">
      <div className="asl-kick">CAMERA SCORING · TEST BENCH</div>
      <h1>Autoscore Lab</h1>
      <p className="asl-sub">One phone at the side of the board. Every detector guesses each dart, you say what it really was, and the results show which one to keep.</p>
      <div className="asl-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "lab"} className={tab === "lab" ? "on" : ""} onClick={() => setTab("lab")}>Lab</button>
        <button role="tab" aria-selected={tab === "results"} className={tab === "results" ? "on" : ""} onClick={() => setTab("results")}>Results</button>
      </div>
      {tab === "results" ? <Results /> : role === "display" ? <DisplayScreen onBack={() => setRole("camera")} /> : <Lab onDisplay={() => setRole("display")} />}
    </div>
  );
}

function grab(video: HTMLVideoElement, canvas: HTMLCanvasElement): Frame | null {
  if (!video.videoWidth) return null;
  const h = Math.round((W * video.videoHeight) / video.videoWidth);
  if (canvas.width !== W || canvas.height !== h) { canvas.width = W; canvas.height = h; }
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  drawCropped(ctx, video, W, h);
  const rgba = ctx.getImageData(0, 0, W, h), d = rgba.data, g = new Uint8Array(W * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
  return { gray: { w: W, h, data: g }, rgba };
}
function jpeg(f: Frame | null): string | undefined {
  if (!f) return undefined;
  const c = document.createElement("canvas"); c.width = f.rgba.width; c.height = f.rgba.height;
  c.getContext("2d")!.putImageData(f.rgba, 0, 0);
  return c.toDataURL("image/jpeg", 0.72);
}

/** Board rings and wires, drawn through the calibration. */
function drawBoard(ctx: CanvasRenderingContext2D, cal: Calibration, k: number) {
  ctx.save(); ctx.scale(k, k);
  ctx.strokeStyle = "rgba(255,210,74,.85)"; ctx.lineWidth = 1.4 / k;
  for (const r of [R.bull, R.outer, R.trebleIn, R.trebleOut, R.doubleIn, R.doubleOut]) {
    ctx.beginPath();
    for (let a = 0; a <= 72; a++) { const p = apply(cal.toImg, { x: r * Math.sin(a * Math.PI / 36), y: -r * Math.cos(a * Math.PI / 36) }); a ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
    ctx.stroke();
  }
  for (let s = 0; s < 20; s++) {
    const a = ((s * 18 + 9) * Math.PI) / 180, p0 = apply(cal.toImg, { x: R.outer * Math.sin(a), y: -R.outer * Math.cos(a) }), p1 = apply(cal.toImg, { x: R.doubleOut * Math.sin(a), y: -R.doubleOut * Math.cos(a) });
    ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  }
  ctx.fillStyle = "#fff"; ctx.font = `bold ${13 / k}px Oswald, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ORDER.forEach((n, s) => { const a = (s * 18 * Math.PI) / 180, p = apply(cal.toImg, { x: 188 * Math.sin(a), y: -188 * Math.cos(a) }); ctx.fillText(String(n), p.x, p.y); });
  ctx.restore();
}

function Lab({ onDisplay }: { onDisplay: () => void }) {
  const { user } = useAuth();
  const videoRef = useRef<HTMLVideoElement>(null), workRef = useRef<HTMLCanvasElement>(document.createElement("canvas")), overRef = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage>("intro");
  const [err, setErr] = useState<string | null>(null);
  const [still, setStill] = useState<Frame | null>(null);
  const [taps, setTaps] = useState<Pt[]>([]);
  const [loupe, setLoupe] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [cal, setCal] = useState<Calibration | null>(null);
  const [darts, setDarts] = useState<LabDart[]>([]);
  const [status, setStatus] = useState("");
  const [pad, setPad] = useState<number | null>(null);
  const [mult, setMult] = useState<1 | 2 | 3>(1);
  const watcher = useRef<Watcher | null>(null);
  // Live readout while playing, so a test on a real phone shows why darts are or aren't being picked up.
  const [diag, setDiag] = useState<{ fps: number; motion: number; change: number; moving: number; frozen: number } | null>(null);
  const fpsRef = useRef<number[]>([]);
  const hiCanvas = useRef<HTMLCanvasElement>(document.createElement("canvas"));
  const hiRef = useRef<Rgb | null>(null);
  const [model, setModel] = useState<"loading" | "on" | "none">("loading");
  useEffect(() => { void loadTipModel().then(m => setModel(m ? "on" : "none")); }, []);
  const frames = useRef(new WeakMap<Gray, Frame>());
  const nextId = useRef(1);
  // Two devices: the display screen's code (from the box below or a ?pair= link), and how many screens are linked.
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get("pair") ?? "");
  const [link, setLink] = useState<LabLink | null>(null);
  const [linked, setLinked] = useState(0);
  const [linkErr, setLinkErr] = useState("");
  const dartsRef = useRef<LabDart[]>([]); dartsRef.current = darts;
  const linkedRef = useRef(0); linkedRef.current = linked;
  const pair = async () => {
    setLinkErr("");
    try { const room = await joinRoom(code); link?.close(); setLink(new LabLink(room, true)); }
    catch (e) { setLinkErr((e as Error).message); }
  };
  // If the link's room goes (the server restarted), keep trying the same code: the screen asks for it back.
  useEffect(() => {
    if (!link) return;
    let t = 0;
    link.onLost = () => {
      setLinked(0);
      const retry = () => { t = window.setTimeout(() => { void joinRoom(code).then(room => { link.close(); setLink(new LabLink(room, true)); }).catch(retry); }, 3000); };
      retry();
    };
    return () => window.clearTimeout(t);
  }, [link, code]);
  // Keep the phone awake while the camera's on: the camera stops if the screen locks.
  useEffect(() => { if (stage === "intro") return; return keepAwake(); }, [stage]);
  const [savedCal, setSavedCal] = useState<SavedCal | null>(() => loadCal());
  // Find the board by itself (board-finder.ts). `found` says how the lines on screen came about, for the wording.
  const [found, setFound] = useState<"auto" | "hand" | "saved" | null>(null);
  const [findNote, setFindNote] = useState("");
  const [numbersOk, setNumbersOk] = useState(true);
  // Zoom (crop.ts): React state for the screen, mirrored into the module everything reads frames through.
  const [crop, setCropState] = useState<Crop>(NO_CROP);
  const applyCrop = (c: Crop) => { const k = setCrop(c); setCropState(k); return k; };
  const nextFrame = () => new Promise(r => setTimeout(r, 350));   // let the new zoom reach the picture
  // Zooming or moving by hand: the lines no longer fit, so look for the board again once the hand stops.
  const refind = useRef<number | null>(null);
  const zoomBy = (c: Crop) => {
    applyCrop(c);
    if (stage === "check") { setCal(null); setTaps([]); }
    if (refind.current) window.clearTimeout(refind.current);
    refind.current = window.setTimeout(() => {
      refind.current = null;
      if (stageRef.current === "calibrate") { setTaps([]); setStill(grab(videoRef.current!, workRef.current)); }
      else void autoFind(false);
    }, 900);
  };
  const stageRef = useRef(stage); stageRef.current = stage;
  const pan = useRef<{ x: number; y: number; c: Crop } | null>(null);
  const [showPair, setShowPair] = useState(() => !!new URLSearchParams(location.search).get("pair"));
  useEffect(() => { void loadBoardFinder(); }, []);
  /** Find the board in the current (zoomed) picture: colours for the rings, the trained finder for which way round. */
  const findHere = async (): Promise<{ cal: Calibration; sure: boolean; numbersSure?: boolean } | null> => {
    const v = videoRef.current; if (!v) return null;
    const f = grab(v, workRef.current), img = grabForFinder(v);
    if (f) setStill(f);
    // Its colours first (quick, nothing to download), then the trained board finder if it's there.
    let res: { cal: Calibration; sure: boolean; numbersSure?: boolean } | null = img ? findBoardByColour(img, W) : null;
    const model = img ? await findBoard(img, W).catch(() => null) : null;
    if (res?.sure && model && model.kept >= 30) {
      // Colours give the exact rings; the trained finder has learned the numbers. Sure of the numbers only when the
      // two agree on where the 20 is. If they don't, ask: an upright phone trusts the colours, a turned one the model.
      const byModel = wayRound(res.cal, model.cal), c20 = apply(res.cal.toImg, { x: 0, y: -170 }), m20 = apply(byModel.cal.toImg, { x: 0, y: -170 });
      const agree = Math.hypot(c20.x - m20.x, c20.y - m20.y) < 2;
      // Which to show when they disagree: the model when nearly all its 81 points held together tightly (on test
      // pictures: right at 76-80 kept / ~5 px, wrong at 65 / 11 px), else the colours.
      const modelStrong = model.kept >= 70 && model.residPx < 8;
      res = agree ? { ...res, numbersSure: true } : { cal: modelStrong || !res.numbersSure ? byModel.cal : res.cal, sure: true, numbersSure: false };
    } else if (!res?.sure && model) res = model;
    return res;
  };
  /** Find the board; with `auto`, zoom in to fit it and look again. */
  const autoFind = async (auto = true) => {
    const v = videoRef.current; if (!v) return;
    setStage("find"); setFindNote(""); setErr(null);
    await new Promise(r => setTimeout(r, 60));   // let "Finding the board…" show first
    let res = await findHere();
    const f = grab(v, workRef.current);
    if (res?.sure && auto) {
      // Zoom in to fit the board (like DartsMind), then find it again on the closer picture for precision.
      const ring = Array.from({ length: 72 }, (_, i) => apply(res!.cal.toImg, { x: 170 * Math.sin(i * Math.PI / 36), y: -170 * Math.cos(i * Math.PI / 36) }));
      const box = { x0: Math.min(...ring.map(p => p.x)), y0: Math.min(...ring.map(p => p.y)), x1: Math.max(...ring.map(p => p.x)), y1: Math.max(...ring.map(p => p.y)) };
      const before = getCrop(), fit = fitBox(before, W, f?.gray.h ?? W, box, 0.45);
      if (fit.z > before.z * 1.25) {
        applyCrop(fit); await nextFrame();
        const again = await findHere();
        if (again?.sure) { res = again; }
        else { applyCrop(before); await nextFrame(); }
      }
    }
    if (res?.sure) { setTaps(res.cal.img); setCal(res.cal); setNumbersOk(res.numbersSure ?? true); setFound("auto"); setStage("check"); return; }
    setTaps([]); setCal(null); setStage("calibrate");
    setFindNote(res ? "Couldn't make the board out clearly. Move the phone so the whole board is in view and press Find the board, or tap it yourself." : "Couldn't find the board automatically here. Tap it yourself on the picture.");
  };
  useEffect(() => () => link?.close(), [link]);
  const place = useMemo(() => (cal && still ? placement(cal, still.gray.w, still.gray.h) : null), [cal, still]);

  // What the camera did, for the report (iPhones stop it when you leave the page or the app).
  const events = useRef<string[]>([]);
  const log = (e: string) => { events.current.push(`${new Date().toTimeString().slice(0, 8)} ${e}`); if (events.current.length > 30) events.current.shift(); };
  const watchTrack = (stream: MediaStream) => {
    const tr = stream.getVideoTracks()[0]; if (!tr) return;
    const st = tr.getSettings?.() ?? {};
    log(`camera on ${st.width ?? "?"}x${st.height ?? "?"} ${st.frameRate ? Math.round(st.frameRate) + "fps" : ""}`.trim());
    tr.addEventListener("mute", () => log("camera muted"));
    tr.addEventListener("unmute", () => log("camera unmuted"));
    tr.addEventListener("ended", () => { log("camera ended"); void restartCamera("camera ended"); });
  };
  const restarting = useRef(false);
  /** Bring the camera back (same zoom and calibration: the phone hasn't moved). */
  const restartCamera = async (why: string) => {
    if (restarting.current || stageRef.current === "intro") return;
    restarting.current = true; log(`restarting camera: ${why}`);
    try {
      const old = videoRef.current?.srcObject as MediaStream | null; old?.getTracks().forEach(t => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
      const v = videoRef.current!; v.srcObject = stream; await v.play(); watchTrack(stream);
      pending.current = [];
      if (stageRef.current === "play" && watcher.current) { const f = grab(v, workRef.current); if (f) watcher.current.reset(f.gray); }
      setStatus(s => (stageRef.current === "play" ? "Camera back on: throw when you're ready" : s));
    } catch (e) { log(`restart failed: ${(e as Error).message}`); }
    finally { restarting.current = false; }
  };
  useEffect(() => {
    const onVis = () => {
      log(`page ${document.visibilityState}`);
      if (document.visibilityState !== "visible") return;
      const v = videoRef.current, tr = (v?.srcObject as MediaStream | null)?.getVideoTracks()[0];
      if (v && (!v.videoWidth || !tr || tr.readyState === "ended" || v.paused)) void restartCamera("back on the page");
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const startCamera = async () => {
    setErr(null);
    try {
      // As sharp as the camera will give (zooming in works on this full picture).
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
      applyCrop(NO_CROP);
      const v = videoRef.current!; v.srcObject = stream; await v.play(); watchTrack(stream);
      setTaps([]); setCal(null); setStage("find");
      setTimeout(() => void autoFind(), 700);
    } catch (e) { setErr(`Couldn't open the camera: ${(e as Error).message}`); }
  };
  useEffect(() => () => { const s = videoRef.current?.srcObject as MediaStream | null; s?.getTracks().forEach(t => t.stop()); }, []);

  // Draw the still (calibrating) or the overlay (checking / playing).
  const [drift, setDrift] = useState({ dx: 0, dy: 0 });
  const paint = useCallback(() => {
    const c = overRef.current, v = videoRef.current; if (!c || !v) return;
    const box = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(box.width * dpr); c.height = Math.round(box.height * dpr);
    const ctx = c.getContext("2d")!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, box.width, box.height);
    const k = box.width / W;
    if (stage === "calibrate" && still) {
      const tmp = document.createElement("canvas"); tmp.width = still.rgba.width; tmp.height = still.rgba.height; tmp.getContext("2d")!.putImageData(still.rgba, 0, 0);
      ctx.drawImage(tmp, 0, 0, box.width, box.height);
      taps.forEach((p, i) => { ctx.fillStyle = "#ffd24a"; ctx.beginPath(); ctx.arc(p.x * k, p.y * k, 5, 0, 7); ctx.fill(); ctx.fillStyle = "#000"; ctx.font = "bold 10px Inter"; ctx.textAlign = "center"; ctx.fillText(CAL_NAMES[i], p.x * k, p.y * k + 3.5); });
    }
    if ((stage === "check" || stage === "play") && cal) {
      // While throwing, the lines follow the board as the picture drifts.
      drawBoard(ctx, stage === "play" && watcher.current ? watcher.current.calNow : cal, k);
      for (const d of darts.filter(x => x.status === "open" || x.status === "saved")) for (const g of d.guesses) {
        ctx.strokeStyle = COLOURS[g.engine] ?? "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(g.tip.x * k, g.tip.y * k, 6, 0, 7); ctx.stroke();
      }
    }
  }, [stage, still, taps, cal, darts, drift]);
  useEffect(() => { paint(); const r = () => paint(); window.addEventListener("resize", r); return () => window.removeEventListener("resize", r); }, [paint]);

  const toFrame = (e: React.PointerEvent): Pt => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * W, y: ((e.clientY - b.top) / b.height) * (still?.gray.h ?? 360) };
  };
  const onDown = (e: React.PointerEvent) => {
    if (stage === "check" && crop.z > 1) { (e.target as Element).setPointerCapture?.(e.pointerId); pan.current = { x: e.clientX, y: e.clientY, c: crop }; return; }
    if (stage !== "calibrate" || taps.length >= 4) return; (e.target as Element).setPointerCapture?.(e.pointerId); const p = toFrame(e); setLoupe({ ...p, cx: e.clientX, cy: e.clientY }); };
  const onMove = (e: React.PointerEvent) => {
    if (pan.current) {
      const b = (e.currentTarget as HTMLElement).getBoundingClientRect(), p0 = pan.current;
      zoomBy({ z: p0.c.z, x: p0.c.x - (e.clientX - p0.x) / b.width / p0.c.z, y: p0.c.y - (e.clientY - p0.y) / b.height / p0.c.z });
      return;
    }
    if (loupe) { const p = toFrame(e); setLoupe({ ...p, cx: e.clientX, cy: e.clientY }); } };
  const onUp = () => {
    if (pan.current) { pan.current = null; return; }
    if (!loupe) return;
    const next = [...taps, { x: loupe.x, y: loupe.y }]; setTaps(next); setLoupe(null);
    if (next.length === 4) { try { setCal(calibrate(next)); setFound("hand"); setStage("check"); } catch { setErr("Those points don't make a board shape. Try again."); setTaps([]); } }
  };

  const startPlay = () => {
    if (!cal) return;
    const v = videoRef.current!, f = grab(v, workRef.current); if (!f) return;
    log("started throwing");
    const region = boardRegion(cal, f.gray.w, f.gray.h);
    watcher.current = new Watcher(cal, region);
    watcher.current.reset(f.gray); frames.current.set(f.gray, f);
    hiRef.current = grabHi(v, hiCanvas.current);
    void grabHiAvg(v, hiCanvas.current).then(r => { if (r) hiRef.current = r; });
    setDarts([]); setStage("play"); setStatus("Throw when you're ready");
    const sc = { img: cal.img, w: f.gray.w, h: f.gray.h, at: new Date().toISOString(), crop: getCrop() }; saveCal(sc); setSavedCal(sc);
  };

  // The loop: a picture every 100 ms while playing. (Averaging was tried for flicker, but phones nudge the picture a
  // pixel or so between frames, so averages blur; the watcher lines pictures up instead.)
  const pending = useRef<Frame[]>([]);
  useEffect(() => {
    if (stage !== "play") return;
    pending.current = [];
    let dead = 0;
    const t = window.setInterval(() => {
      const raw = grab(videoRef.current!, workRef.current);
      if (!raw || !watcher.current) {
        setDiag(d => ({ motion: 0, change: 0, moving: 0, frozen: 0, ...d, fps: 0 }));
        if (++dead === 25) void restartCamera("no picture for 1.5 s");
        return;
      }
      dead = 0;
      const f = raw;
      frames.current.set(f.gray, f);
      const ev = watcher.current.push(f.gray);
      const now = performance.now(), ts = fpsRef.current; ts.push(now); while (ts.length && now - ts[0] > 2000) ts.shift();
      const L = watcher.current.last, o = watcher.current.offset;
      setDrift(d => (Math.hypot(o.dx - d.dx, o.dy - d.dy) > 0.75 ? { ...o } : d));
      if (L.frames % 4 === 0) setDiag({ fps: ts.length / 2, motion: L.motion, change: L.change, moving: L.moving, frozen: L.frozen });
      if (!ev) return;
      if (ev.kind === "dart") {
        const id = nextId.current++, hiBefore = hiRef.current;
        setDarts(ds => [...ds, { id, guesses: ev.guesses, before: frames.current.get(ev.beforeRaw) ?? null, after: frames.current.get(ev.after) ?? null, status: "open", map: ev.beforeMap, at: new Date().toTimeString().slice(0, 8) }]);
        setStatus(`Dart ${watcher.current.darts}: ${ev.guesses[0]?.hit.label ?? "?"}`);
        if (!linkedRef.current) dartBeep();
        // The trained models run alongside on averaged full-resolution pictures; their guesses join the others.
        const afterW = ev.after.w, prep = ev.prep, gs = ev.guesses;
        const t0 = performance.now();
        log(`dart seen (change ${(watcher.current.last.change * 100).toFixed(2)}%, patch ${watcher.current.last.blob} px)`); noteRec(`dart seen: ${ev.guesses.map(g => g.hit.label + "/" + g.engine).join(" ")}`);
        void grabHiAvg(videoRef.current!, hiCanvas.current).then(hiAfter => {
          if (!hiAfter) return;
          log(`full pictures ready in ${Math.round(performance.now() - t0)} ms`);
          hiRef.current = hiAfter;
          if (!hiBefore || !cal) return;
          const k = hiAfter.w / afterW, T = ev.beforeMap, moved = warpRgb(hiBefore, [T[0], T[1], T[2] * k, T[3], T[4], T[5] * k]);
          const lit = moved.w === hiAfter.w && moved.h === hiAfter.h ? matchLighting(moved, hiAfter) : moved;
          log(`relit in ${Math.round(performance.now() - t0)} ms`);
          void modelGuess(lit, hiAfter, gs, prep, ev.cal, afterW, hiAfter.w / afterW)
            .then(g => { if (g) setDarts(ds => ds.map(d => (d.id === id ? { ...d, guesses: [...d.guesses, g] } : d))); }).catch(() => {});
          void whereTipGuess(lit, hiAfter, ev.cal, hiAfter.w / afterW)
            .then(g => { if (g) setDarts(ds => ds.map(d => (d.id === id ? { ...d, guesses: [...d.guesses, g] } : d))); }).catch(() => {});
        });
      } else if (ev.kind === "takeout") {
        log("darts out"); noteRec("darts out");
        void grabHiAvg(videoRef.current!, hiCanvas.current).then(r => { if (r) hiRef.current = r; });
        setDarts(ds => ds.filter(d => d.status === "open"));
        setStatus("Darts out: next visit");
      } else { log(`big change ${(ev.fraction * 100).toFixed(1)}%`); void grabHiAvg(videoRef.current!, hiCanvas.current).then(r => { if (r) hiRef.current = r; }); setStatus("Big change: if the phone moved, recalibrate"); }
    }, 100);
    return () => window.clearInterval(t);
  }, [stage]);

  /**
   * Record for Claude: the raw camera video (what the lab analyses, before any zoom) for up to 45 s (about 20 MB, small enough to attach), plus the lab's log
   * with times from the start of the recording, shared together. Claude plays the video back through the same code as
   * if it were the camera, so a problem on this phone can be seen and fixed exactly.
   */
  const rec = useRef<{ r: MediaRecorder; chunks: Blob[]; t0: number; timer: number } | null>(null);
  // iPhones only open the share menu straight from a tap, so files are made first and shared from a second button.
  const [ready, setReady] = useState<{ files: File[]; what: string } | null>(null);
  const [shareNote, setShareNote] = useState("");
  const shareReady = async () => {
    if (!ready) return;
    try {
      if (navigator.canShare?.({ files: ready.files })) { await navigator.share({ files: ready.files }); setShareNote("Shared."); return; }
      setShareNote("This browser can't share files. Try Safari.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setShareNote(`Couldn't share: ${(e as Error).message}`);
    }
  };
  const [recSecs, setRecSecs] = useState<number | null>(null);
  const recLog = useRef<string[]>([]);
  const startRecording = () => {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    if (!stream || typeof MediaRecorder === "undefined") { setErr("This browser can't record the camera."); return; }
    const type = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find(t => MediaRecorder.isTypeSupported?.(t)) ?? "";
    const r = new MediaRecorder(new MediaStream(stream.getVideoTracks()), { mimeType: type || undefined, videoBitsPerSecond: 4_000_000 });
    const chunks: Blob[] = [], t0 = performance.now();
    r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => void finishRecording(chunks, r.mimeType || type || "video/mp4");
    recLog.current = [`recording started ${new Date().toISOString()}`, `crop ${JSON.stringify(getCrop())}`, `calibration ${JSON.stringify(cal?.img ?? null)}`, `lab picture ${W} wide`];
    r.start(1000);
    const timer = window.setInterval(() => {
      const secs = Math.round((performance.now() - t0) / 1000); setRecSecs(secs);
      if (secs >= 45) stopRecording();
    }, 500);
    rec.current = { r, chunks, t0, timer }; setRecSecs(0); log("recording for Claude");
  };
  const stopRecording = () => { const c = rec.current; if (!c) return; window.clearInterval(c.timer); rec.current = null; setRecSecs(null); if (c.r.state !== "inactive") c.r.stop(); };
  const finishRecording = async (chunks: Blob[], mime: string) => {
    const ext = mime.includes("mp4") ? "mp4" : "webm", stamp = Date.now();
    const video = new File([new Blob(chunks, { type: mime })], `autoscore-recording-${stamp}.${ext}`, { type: mime });
    const lines = [...recLog.current, ...events.current.map(e => `log ${e}`),
      ...darts.map(d => `dart ${d.status}${d.confirmed ? " = " + d.confirmed : ""}: ${d.guesses.map(g => `${g.hit.label} (${g.engine})`).join(", ") || "none"}`)];
    // The log goes into "Copy report" (a text file alongside a video can stop iPhones sharing at all).
    recordingLog.current = lines;
    setShareNote(""); setReady({ files: [video], what: `recording (${Math.round(video.size / 1e6)} MB)` });
  };
  const recordingLog = useRef<string[]>([]);
  // While recording, note each dart and takeout with its time, so Claude can line the log up with the video.
  const noteRec = (e: string) => { const c = rec.current; if (c) recLog.current.push(`${((performance.now() - c.t0) / 1000).toFixed(1)}s ${e}`); };

  /** A plain-text summary to paste into the chat: phone, readout, and how each detector did on the darts confirmed. */
  const [copied, setCopied] = useState(false);
  const copyReport = async () => {
    const v = videoRef.current, L = watcher.current?.last, saved = darts.filter(d => d.status === "saved" && d.confirmed);
    const engines = [...new Set(saved.flatMap(d => d.guesses.map(g => g.engine)))];
    const lines = [
      `TKDL autoscore report ${new Date().toISOString().slice(0, 16)}`,
      `Phone: ${navigator.userAgent.slice(0, 140)}`,
      `Camera: ${v?.videoWidth}x${v?.videoHeight}, zoom ${getCrop().z.toFixed(2)}x, found by: ${found ?? "?"}`,
      watcher.current ? `Movement lately: typical ${(watcher.current.movementSpread().median * 100).toFixed(2)}%, high ${(watcher.current.movementSpread().high * 100).toFixed(2)}% (lined up)` : "",
      diag ? `Readout: ${diag.fps.toFixed(1)} pictures/s, moving ${(diag.motion * 100).toFixed(2)}% (still under ${(diag.moving * 100).toFixed(2)}%), changed ${(diag.change * 100).toFixed(2)}%, frozen ${diag.frozen}` : "Readout: none yet",
      `Darts: ${darts.length} seen, ${saved.length} confirmed, ${darts.filter(d => d.status === "skipped").length} not a dart, ${darts.filter(d => !d.guesses.length).length} missed by the camera`,
      ...engines.map(e => { const right = saved.filter(d => d.guesses.find(g => g.engine === e)?.hit.label === d.confirmed).length; return `${nameOf(e)}: ${right}/${saved.length} right`; }),
      "Last darts (real: guesses):",
      ...saved.slice(-15).map(d => `  ${d.confirmed}: ${d.guesses.map(g => `${g.hit.label} (${g.engine})`).join(", ") || "none"}`),
      ...(open.length ? ["Waiting to be confirmed:", ...open.map(d => `  ${d.guesses.map(g => `${g.hit.label} (${g.engine})`).join(", ") || "none"}`)] : []),
      ...(recordingLog.current.length ? ["Last recording log:", ...recordingLog.current.map(l => `  ${l}`)] : []),
      "Camera log:",
      ...events.current.slice(-15).map(e => `  ${e}`),
    ].filter(Boolean);
    const text = lines.join("\n");
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { try { await navigator.share?.({ text }); } catch { /* nothing else to do */ } }
  };

  /** The settled picture and the current one side by side, with the readout, to share (or download). */
  const savePictures = async () => {
    const v = videoRef.current, w = watcher.current; if (!v || !w) return;
    // The last three darts it saw: before, after, and what changed (red), so Claude can see what it reacted to.
    const recent = darts.filter(d => d.before && d.after).slice(-3), S = 300;
    const now = grab(v, document.createElement("canvas")); if (!now) return;
    const sc = S / now.rgba.width, RH = Math.round(now.rgba.height * sc);
    const c = document.createElement("canvas"); c.width = S * 3; c.height = Math.max(1, recent.length) * (RH + 22) + 60;
    const ctx = c.getContext("2d")!; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, c.width, c.height);
    const put = (img: ImageData, x: number, y: number) => { const t = document.createElement("canvas"); t.width = img.width; t.height = img.height; t.getContext("2d")!.putImageData(img, 0, 0); ctx.drawImage(t, x, y, S, RH); };
    ctx.fillStyle = "#fff"; ctx.font = "13px sans-serif";
    recent.forEach((d, r) => {
      const y = r * (RH + 22);
      const before = d.before!, after = d.after!, lined = d.map ? warpGray(before.gray, d.map) : before.gray;
      put(before.rgba, 0, y); put(after.rgba, S, y);
      const diff = new ImageData(new Uint8ClampedArray(after.rgba.data), after.rgba.width, after.rgba.height), gw = after.gray.w, gh = after.gray.h;
      for (let yy = 1; yy < gh - 1; yy++) for (let xx = 1; xx < gw - 1; xx++) {
        const i = yy * gw + xx; let lo = 255, hi = 0;
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const q = lined.data[i + j * gw + k]; if (q < lo) lo = q; if (q > hi) hi = q; }
        const val = after.gray.data[i];
        if (val < lo - 28 || val > hi + 28) { diff.data[i * 4] = 255; diff.data[i * 4 + 1] = 0; diff.data[i * 4 + 2] = 0; }
      }
      put(diff, S * 2, y);
      ctx.fillStyle = "#fff"; ctx.fillText(`${d.at ?? ""} · ${d.status}${d.confirmed ? " = " + d.confirmed : ""} · ${d.guesses.map(g => g.hit.label).join(" / ") || "no guess"}`, 6, y + RH + 15);
    });
    const L = w.last, y0 = Math.max(1, recent.length) * (RH + 22);
    ctx.fillText(`before · after · changed (red) · ${(diag?.fps ?? 0).toFixed(1)} pictures/s · moving ${(L.motion * 100).toFixed(2)}% · changed ${(L.change * 100).toFixed(2)}% · patch ${L.blob} px · darts ${w.darts}`, 6, y0 + 20);
    ctx.fillText(`${v.videoWidth}x${v.videoHeight} · zoom ${getCrop().z.toFixed(2)} · ${navigator.userAgent.slice(13, 60)}`, 6, y0 + 42);
    const blob: Blob | null = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob) return;
    setShareNote(""); setReady({ files: [new File([blob], `autoscore-debug-${Date.now()}.jpg`, { type: "image/jpeg" })], what: "pictures" });
  };

  const save = async (d: LabDart, confirmed: { segment: number; multiplier: 1 | 2 | 3; label: string }) => {
    setDarts(ds => ds.map(x => (x.id === d.id ? { ...x, status: "saved", confirmed: confirmed.label } : x)));
    setPad(null);
    if (!user) return;
    const body = {
      confirmed, width: d.after?.gray.w ?? W, height: d.after?.gray.h ?? 0, calibration: cal!.img,
      placement: place ? { angle: place.angle, fill: Math.round(place.fill * 100) / 100 } : undefined,
      device: navigator.userAgent.slice(0, 120),
      guesses: d.guesses.map(g => ({ engine: g.engine, segment: g.hit.segment, multiplier: g.hit.multiplier, label: g.hit.label, confidence: Math.round(g.confidence * 100) / 100, tip: g.tip, board: g.board })),
      before: jpeg(d.before), after: jpeg(d.after),
    };
    await fetch("/api/autoscore/captures", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
  };
  const missed = () => { const d: LabDart = { id: nextId.current++, guesses: [], before: null, after: null, status: "open" }; setDarts(ds => [...ds, d]); setPad(d.id); };

  // The display screen's buttons act here, as if tapped on this phone.
  const actRef = useRef<(m: LinkMsg) => void>(() => {});
  actRef.current = (m: LinkMsg) => {
    if (m.t === "confirm") { const d = dartsRef.current.find(x => x.id === m.id && x.status === "open"); if (d) void save(d, m.confirmed); }
    else if (m.t === "skip") setDarts(ds => ds.map(x => (x.id === m.id ? { ...x, status: "skipped" } : x)));
    else if (m.t === "missed") { const d: LabDart = { id: nextId.current++, guesses: [], before: null, after: null, status: "open" }; setDarts(ds => [...ds, d]); }
  };
  useEffect(() => {
    if (!link) return;
    link.onMsg = m => actRef.current(m);
    link.onPeers = n => setLinked(n);
    const s = videoRef.current?.srcObject as MediaStream | null;
    if (s) link.shareVideo(s);
  }, [link, stage]);
  // Keep the display screen up to date.
  useEffect(() => {
    if (!link || !linked) return;
    const s: LinkState = { stage, status, saved: darts.filter(d => d.status === "saved").length, advice: place?.advice, model,
      darts: darts.filter(d => d.status !== "skipped").slice(-6).map(d => ({ id: d.id, status: d.status, confirmed: d.confirmed,
        guesses: d.guesses.map(g => ({ engine: g.engine, label: g.hit.label, segment: g.hit.segment, multiplier: g.hit.multiplier })) })) };
    link.send({ kind: "as", t: "state", s });
  }, [link, linked, darts, status, stage, place, model]);

  const open = darts.filter(d => d.status === "open");
  const label = (seg: number, m: 1 | 2 | 3) => seg === 0 ? "Miss" : seg === 25 ? (m === 2 ? "DB" : "25") : m === 1 ? String(seg) : `${m === 2 ? "D" : "T"}${seg}`;

  return (
    <div className="asl-lab">
      {err && <p className="asl-err">{err}</p>}
      {!user && <p className="asl-warn">Log in to save your test darts to the results.</p>}
      {stage === "intro" && (
        <section className="asl-card">
          <h2>Set the phone up</h2>
          <ol className="asl-steps">
            <li><b>Off to the side, 30–45°.</b> The camera has to see the dart's barrel from the side; straight on it only sees the flight.</li>
            <li><b>Level with the bull, 50–100 cm away,</b> with the whole double ring in the picture.</li>
            <li><b>Keep it still:</b> a tripod, a board clamp or a shelf. If it moves, recalibrate.</li>
            <li><b>Even light.</b> A light ring helps most; avoid hard shadows and changing daylight.</li>
          </ol>
          <button className="asl-go" onClick={startCamera}><Camera size={18} /> Open the camera</button>
          <p className="asl-note">It finds the board by itself. If it can't, you tap four points instead.</p>
        </section>
      )}
      {(stage === "intro" || stage === "check") && !showPair && !linked ? (
        <>
          <button className="asl-more" onClick={() => setShowPair(true)}><MonitorSmartphone size={16} /> Use a second screen for the scores (optional)</button>
          <a className="asl-more" href="/autoscore-cams"><Camera size={16} /> Board with its own USB cameras? Test them on a computer</a>
        </>
      ) : null}
      {(stage === "intro" || stage === "check") && (showPair || linked > 0) ? (
        <section className="asl-card asl-pair">
          <h2><MonitorSmartphone size={16} /> Scores on another screen</h2>
          {linked ? <p className="asl-place ok"><b>Linked to {linked === 1 ? "a display screen" : `${linked} screens`}</b><small>Each dart and the buttons show there too; this phone keeps watching the board.</small></p> : <>
            <p className="asl-prompt">Want to read the scores by the oche? On the tablet or TV, open the Autoscore Lab and pick <b>Show the scores on this screen</b>, then type its code here.</p>
            <div className="asl-row">
              <input className="asl-code" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="Code" maxLength={8} aria-label="Display screen code" />
              <button onClick={() => void pair()} disabled={code.trim().length < 4}><Link2 size={16} /> Link</button>
            </div>
            {link && !linked && <p className="asl-note">Waiting for the screen…</p>}
            {linkErr && <p className="asl-err">{linkErr}</p>}
            {stage === "intro" && <div className="asl-row"><button onClick={onDisplay}><MonitorSmartphone size={16} /> This device shows the scores</button></div>}
          </>}
          {!linked && <div className="asl-row"><button onClick={() => setShowPair(false)}>Just this phone</button></div>}
        </section>
      ) : null}

      <div className={`asl-view${stage === "intro" ? " hidden" : ""}${stage === "play" ? " play" : ""}`}
        style={{ ["--ar" as string]: videoRef.current?.videoWidth ? videoRef.current.videoWidth / videoRef.current.videoHeight : 0.5625 } as React.CSSProperties}>
        <video ref={videoRef} playsInline muted className={stage === "calibrate" ? "under" : ""} style={{ transform: cropTransform(crop), transformOrigin: "0 0" }} />
        <canvas ref={overRef} className="asl-over" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { setLoupe(null); pan.current = null; }} />
        {loupe && still && <Loupe frame={still} at={loupe} />}
      </div>
      {(stage === "check" || stage === "calibrate") && (
        <div className="asl-zoom">
          <button aria-label="Zoom out" onClick={() => zoomBy({ ...crop, z: crop.z / 1.25, x: crop.x + (0.5 / crop.z - 0.5 / (crop.z / 1.25)), y: crop.y + (0.5 / crop.z - 0.5 / (crop.z / 1.25)) })}>−</button>
          <input type="range" min={1} max={MAX_ZOOM} step={0.05} value={crop.z} aria-label="Zoom"
            onChange={e => { const z = +e.target.value; zoomBy({ z, x: crop.x + (0.5 / crop.z - 0.5 / z), y: crop.y + (0.5 / crop.z - 0.5 / z) }); }} />
          <button aria-label="Zoom in" onClick={() => zoomBy({ ...crop, z: crop.z * 1.25, x: crop.x + (0.5 / crop.z - 0.5 / (crop.z * 1.25)), y: crop.y + (0.5 / crop.z - 0.5 / (crop.z * 1.25)) })}>+</button>
          <span>{crop.z.toFixed(1)}×</span>
          <button className="txt" onClick={() => void autoFind(true)}>Zoom to the board</button>
          {crop.z > 1 && <button className="txt" onClick={() => zoomBy(NO_CROP)}>Whole picture</button>}
        </div>
      )}
      {stage === "check" && crop.z > 1 && <p className="asl-note">Drag the picture to move it while zoomed.</p>}

      {stage === "find" && (
        <section className="asl-card"><p className="asl-prompt">Finding the board… keep the phone still.</p></section>
      )}

      {stage === "calibrate" && (
        <section className="asl-card">
          {findNote && <p className="asl-warn">{findNote}</p>}
          <p className="asl-prompt">{taps.length < 4 ? <>Tap the <b>outside edge of the double ring</b>, in the middle of the <b>{CAL_NAMES[taps.length]}</b>. Hold and drag to fine-tune.</> : "Working it out…"}</p>
          <div className="asl-row">
            <button onClick={() => { setTaps([]); setStill(grab(videoRef.current!, workRef.current)); }}><RotateCcw size={16} /> New picture</button>
            {taps.length > 0 && <button onClick={() => setTaps(t => t.slice(0, -1))}>Undo tap</button>}
            {taps.length === 0 && <button onClick={() => void autoFind()}><Camera size={16} /> Find the board</button>}
            {taps.length === 0 && savedCal && still && savedCal.w === still.gray.w && savedCal.h === still.gray.h && (
              <button className="asl-go sm" onClick={() => { applyCrop(savedCal.crop ?? NO_CROP); setTaps(savedCal.img); setCal(calibrate(savedCal.img)); setFound("saved"); setStage("check"); }}>Use last calibration</button>
            )}
          </div>
        </section>
      )}

      {stage === "check" && place && (
        <section className="asl-card">
          <p className="asl-prompt">{found === "auto"
            ? numbersOk ? <><b>Found the board.</b> Do the gold lines sit on its wires, and do the numbers match the board's?</>
              : <><b>Found the board, but check the numbers:</b> is the 20 on the screen where the 20 is on the board? If not, turn them.</>
            : "Do the gold lines sit on the board's wires?"}</p>
          {found === "auto" && (
            <div className="asl-row">
              <button onClick={() => { const c = turnNumbers(cal!, -2); setCal(c); setTaps(c.img); setNumbersOk(true); }}><RotateCcw size={16} /> Turn numbers</button>
              <button onClick={() => { const c = turnNumbers(cal!, 2); setCal(c); setTaps(c.img); setNumbersOk(true); }}>Turn numbers <RotateCw size={16} /></button>
            </div>
          )}
          <div className={`asl-place${place.ok ? " ok" : ""}`}><b>{place.advice}</b><small>About {place.angle}° to the side · board fills {Math.round(place.fill * 100)}% of the picture</small></div>
          <div className="asl-row">
            <button onClick={() => void autoFind()}><RotateCcw size={16} /> Find again</button>
            <button onClick={() => { setTaps([]); setFindNote(""); setStage("calibrate"); setStill(grab(videoRef.current!, workRef.current)); }}>Mark it by hand</button>
            <button className="asl-go" onClick={startPlay}><Check size={18} /> Lines look right: start</button>
          </div>
          <p className="asl-note">Start with the board empty: it takes its first picture when you press start.</p>
          <div className="asl-row">
          </div>
        </section>
      )}

      {stage === "play" && (
        <section className="asl-card asl-play">
          <div className="asl-status"><span>{status}</span><button onClick={() => { setStage("check"); setStatus(""); }}>Recalibrate</button></div>
          {linked > 0 && <p className="asl-note" style={{ textAlign: "left", marginTop: 4 }}>Linked: scores and buttons are on your display screen too.</p>}
          {open.length === 0 && <p className="asl-empty sm">Throw a dart. When it settles, tap what it really was.</p>}
          {open.slice(0, 1).map(d => {
            // One button per answer the detectors gave, most votes first, with a dot for each detector that said it.
            const byLabel = new Map<string, Guess[]>();
            for (const g of d.guesses) byLabel.set(g.hit.label, [...(byLabel.get(g.hit.label) ?? []), g]);
            const opts = [...byLabel.entries()].sort((a, b) => b[1].length - a[1].length);
            const n = darts.indexOf(d) + 1;
            return (
              <div key={d.id} className="asl-dart compact">
                <div className="q">Dart {n}: what was it?{open.length > 1 && <span> · {open.length - 1} more waiting</span>}</div>
                <div className="asl-answers">
                  {opts.map(([l, gs]) => (
                    <button key={l} onClick={() => save(d, { segment: gs[0].hit.segment, multiplier: gs[0].hit.multiplier, label: l })}>
                      <b>{l}</b><span className="dots">{gs.map(g => <i key={g.engine} style={{ background: COLOURS[g.engine] ?? "#fff" }} title={nameOf(g.engine)} />)}</span>
                    </button>
                  ))}
                  {!d.guesses.length && <em>Missed by the camera</em>}
                </div>
                <div className="asl-row">
                  <button onClick={() => { setPad(pad === d.id ? null : d.id); setMult(1); }}>Something else</button>
                  {d.guesses.length > 0 && <button onClick={() => setDarts(ds => ds.map(x => (x.id === d.id ? { ...x, status: "skipped" } : x)))}>Not a dart</button>}
                </div>
                {pad === d.id && (
                  <div className="asl-pad">
                    <div className="m">{([1, 2, 3] as const).map(m => <button key={m} className={mult === m ? "on" : ""} onClick={() => setMult(m)}>{m === 1 ? "Single" : m === 2 ? "Double" : "Treble"}</button>)}</div>
                    <div className="n">{Array.from({ length: 20 }, (_, k) => 20 - k).map(n2 => <button key={n2} onClick={() => save(d, { segment: n2, multiplier: mult, label: label(n2, mult) })}>{n2}</button>)}</div>
                    <div className="b">
                      <button onClick={() => save(d, { segment: 25, multiplier: 1, label: "25" })}>25</button>
                      <button onClick={() => save(d, { segment: 25, multiplier: 2, label: "DB" })}>Bull</button>
                      <button onClick={() => save(d, { segment: 0, multiplier: 1, label: "Miss" })}>Miss</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <div className="asl-row"><button onClick={missed}>The camera missed a dart</button><span className="asl-count">Saved {darts.filter(d => d.status === "saved").length}</span></div>
          <details className="asl-claude">
            <summary>For Claude: readout and report</summary>
            <div className="asl-legend">{[...ENGINES.map(e => e.id), "diff-model", "where+tip"].map(id => <span key={id}><i style={{ background: COLOURS[id] ?? "#fff" }} />{nameOf(id)}</span>)}</div>
            {diag && (
              <p className="asl-diag">
                {diag.frozen > 24 ? <b>The camera picture isn't updating. </b> : null}
                Camera {diag.fps.toFixed(1)} pictures/s · moving {(diag.motion * 100).toFixed(2)}% (still under {(diag.moving * 100).toFixed(2)}%) · changed since last dart {(diag.change * 100).toFixed(2)}%
              </p>
            )}
            <div className="asl-row">
              <button onClick={() => void copyReport()}>{copied ? "Copied: paste it to Claude" : "Copy report for Claude"}</button>
              <button onClick={() => void savePictures()}>Save pictures for Claude</button>
            </div>
            <div className="asl-row">
              {recSecs === null
                ? <button className="asl-go sm" onClick={startRecording}>Record for Claude (up to 45 s)</button>
                : <button className="asl-rec" onClick={stopRecording}><i /> Recording {recSecs}s: tap to stop</button>}
            </div>
            {ready && (
              <div className="asl-ready">
                <button className="asl-go sm" onClick={() => void shareReady()}>Share the {ready.what}</button>
                <p className="asl-note">Pick <b>Save Video</b> or <b>Save Image</b> to put it in your Photos, then attach it in the Claude chat (or pick Claude if it's in the list). For a recording, also tap Copy report and paste that too.</p>
                {shareNote && <p className="asl-note">{shareNote}</p>}
              </div>
            )}
            <p className="asl-note">Keep throwing as normal while it records, and confirm the darts as you go.</p>
          </details>
        </section>
      )}
    </div>
  );
}

function Loupe({ frame, at }: { frame: Frame; at: { x: number; y: number; cx: number; cy: number } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext("2d")!; const tmp = document.createElement("canvas"); tmp.width = frame.rgba.width; tmp.height = frame.rgba.height;
    tmp.getContext("2d")!.putImageData(frame.rgba, 0, 0);
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, 130, 130);
    ctx.drawImage(tmp, at.x - 16, at.y - 16, 32, 32, 0, 0, 130, 130);
    ctx.strokeStyle = "#ffd24a"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(65, 0); ctx.lineTo(65, 130); ctx.moveTo(0, 65); ctx.lineTo(130, 65); ctx.stroke();
  }, [frame, at]);
  return <canvas ref={ref} width={130} height={130} className="asl-loupe" style={{ left: at.cx - 65, top: at.cy - 170 }} />;
}

type ResultData = { darts: number; engines: { engine: string; darts: number; right: number; numberRight: number; missed: number; byAngle: Record<string, { darts: number; right: number }> }[];
  recent: { id: number; at: string; confirmed: string; guesses: { engine: string; label: string }[]; angle: number | null; pics: boolean }[] };

function Results() {
  const { user } = useAuth();
  const [d, setD] = useState<ResultData | null>(null);
  const load = () => void fetch("/api/autoscore/results", { credentials: "include" }).then(r => (r.ok ? r.json() : null)).then(setD).catch(() => {});
  useEffect(load, []);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  if (!d) return <p className="asl-empty">Loading…</p>;
  return (
    <div className="asl-res">
      <p className="asl-note">{d.darts} test darts confirmed so far. A detector is "right" when it got the number and the ring.</p>
      <div className="asl-table">
        <div className="hd"><span>Detector</span><span>Right</span><span>Number right</span><span>Missed</span></div>
        {d.engines.map((e, k) => (
          <div key={e.engine} className={k === 0 && e.darts >= 30 ? "lead" : ""}>
            <span><i style={{ background: COLOURS[e.engine] ?? "#888" }} />{nameOf(e.engine)}</span>
            <b>{pct(e.right, e.darts)}</b><span>{pct(e.numberRight, e.darts)}</span><span>{e.missed}</span>
          </div>
        ))}
      </div>
      {d.engines.length > 0 && <div className="asl-angles">{Object.keys(d.engines[0].byAngle).sort().map(a => (
        <div key={a}><small>Phone {a}</small>{d.engines.map(e => <span key={e.engine}><i style={{ background: COLOURS[e.engine] ?? "#888" }} />{pct(e.byAngle[a]?.right ?? 0, e.byAngle[a]?.darts ?? 0)}</span>)}</div>
      ))}</div>}
      {d.darts < 30 && <p className="asl-note">Around 100 darts gives a fair verdict; under 30 it's too early to call.</p>}
      <p className="asl-note">Trained models: TKDL's own, trained on the dartscribe dataset by Ercan Akyurek (CC BY-SA 4.0). On 1,941 real test darts the two models together scored 83% exactly right.</p>
      <h2 className="asl-h">Latest darts</h2>
      <div className="asl-recent">{d.recent.map(r => (
        <div key={r.id}>
          {r.pics ? <img src={`/api/autoscore/captures/${r.id}/after`} alt="" loading="lazy" /> : <span className="ph" />}
          <div><b>{r.confirmed}</b><small>{r.guesses.map(g => `${nameOf(g.engine)}: ${g.label}`).join(" · ") || "Missed"}</small></div>
          <span className={r.guesses.length && r.guesses.every(g => g.label === r.confirmed) ? "ok" : "no"}>{r.guesses.length && r.guesses.every(g => g.label === r.confirmed) ? <Check size={14} /> : "✕"}</span>
        </div>
      ))}</div>
      {user?.isAdmin && <div className="asl-row">
        <a className="asl-btn" href="/api/autoscore/export"><Download size={16} /> Download all test darts</a>
        <button onClick={() => { if (confirm("Delete every saved test dart?")) void fetch("/api/autoscore/captures", { method: "DELETE", credentials: "include" }).then(load); }}><Trash2 size={16} /> Clear</button>
      </div>}
    </div>
  );
}

void CAL_BOARD;
