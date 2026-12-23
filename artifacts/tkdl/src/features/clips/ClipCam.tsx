/**
 * Clips on the board camera (Graeme, 23 Dec 2026). While a board camera picture is showing on the
 * scoring device and the "clips" switch is on, the last few seconds are kept (recorder.ts). A 180, a
 * finish of 100+, or the clip button saves the moment to the league gallery (Neon storage, capped so
 * it stays free; see api-server routes/clips.ts). If it can't go to the gallery (not logged in, gallery
 * full or paused) the clip stays on this device and can be saved to the phone or shared.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Clapperboard } from "lucide-react";
import { RollingRecorder, clipMime, snapshot, type Captured } from "./recorder";
import { lastThrower, momentOf, onVisit, type Visit } from "./moments";
import { isLite } from "@/lib/motion-mode";
import "./clips.css";

type Status = { available: boolean; loggedIn?: boolean };
let statusP: Promise<Status> | null = null;
export function clipsStatus(): Promise<Status> {
  statusP ??= fetch("/api/clips/status", { credentials: "include" }).then(r => (r.ok ? r.json() : { available: false })).catch(() => ({ available: false }));
  return statusP;
}

// The "clipped" card lives app-wide (ClipToastHost in App), so it survives the scorer closing when
// the game ends on the clipped dart.
let current: Toast | null = null;
const subs = new Set<(t: Toast | null) => void>();
function setToastGlobal(fn: (t: Toast | null) => Toast | null): void { current = fn(current); for (const s of subs) s(current); }

type Toast = { key: number; title: string; who: string; state: "saving" | "saved" | "local" | "failed"; note?: string; thumb: string | null;
  clipId?: number; blob?: Blob; mime?: string; starred?: boolean };

export function shareOrSave(blob: Blob, name: string): void {
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const file = new File([blob], `${name}.${ext}`, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) { void navigator.share({ files: [file], title: name }).catch(() => {}); return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

async function uploadClip(c: Captured, meta: { kind: "180" | "checkout" | "manual"; value: number | null; player: string; context: string; thumb: string | null }): Promise<{ id: number } | { error: string; keep: true }> {
  const start = await fetch("/api/clips/start", { method: "POST", credentials: "include", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: meta.kind, value: meta.value, playerName: meta.player, context: meta.context, bytes: c.blob.size, mime: c.mime, durationMs: Math.round(c.durationMs), thumb: meta.thumb ?? undefined }) });
  const s = await start.json().catch(() => ({})) as { id?: number; url?: string; headers?: Record<string, string>; error?: string };
  if (!start.ok || !s.id || !s.url) return { error: s.error ?? "Couldn't reach the league gallery", keep: true };
  const put = await fetch(s.url, { method: "PUT", headers: s.headers, body: c.blob }).catch(() => null);
  if (!put?.ok) return { error: "The upload didn't go through", keep: true };
  const done = await fetch(`/api/clips/${s.id}/done`, { method: "POST", credentials: "include" });
  if (!done.ok) return { error: "The upload didn't go through", keep: true };
  return { id: s.id };
}

/**
 * Put inside a board camera picture. `accept` says whose visits this camera can see (online: only the
 * other player's board is on this screen).
 */
export function ClipCam({ stream, context, accept }: { stream: MediaStream | null; context: string; accept?: (v: Visit) => boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const rec = useRef<RollingRecorder | null>(null);
  const setToast = setToastGlobal;
  const busy = useRef(false);
  const acceptRef = useRef(accept); acceptRef.current = accept;
  const ctxRef = useRef(context); ctxRef.current = context;

  useEffect(() => { void clipsStatus().then(setStatus); }, []);
  const on = !!status?.available && !!stream && !!clipMime();

  useEffect(() => {
    if (!on || !stream) return;
    // Lite mode (slow devices): a lighter recording, so the scorer stays quick.
    const r = new RollingRecorder(stream, clipMime()!, isLite() ? 600_000 : 1_000_000);
    r.start(); rec.current = r;
    return () => { r.stop(); rec.current = null; };
  }, [on, stream]);

  const clip = useCallback(async (kind: "180" | "checkout" | "manual", value: number | null, player: string) => {
    const r = rec.current;
    if (!r || !stream || busy.current) return;
    busy.current = true;
    const key = Date.now();
    // Keep the recording first (the camera can close straight after a winning dart), then the picture.
    const capturing = r.capture();
    const thumb = await snapshot(stream);
    const title = kind === "180" ? "180 clipped" : kind === "checkout" ? `${value} finish clipped` : "Clip saved";
    setToast(() => ({ key, title, who: player, state: "saving", thumb }));
    const c = await capturing;
    busy.current = false;
    if (!c) { setToast(t => (t?.key === key ? { ...t, state: "failed", note: "The camera picture dropped, so nothing was saved." } : t)); return; }
    if (!status?.loggedIn) { setToast(t => (t?.key === key ? { ...t, state: "local", blob: c.blob, mime: c.mime, note: "Kept on this device. Log in to add clips to the league gallery." } : t)); return; }
    const res = await uploadClip(c, { kind, value, player, context: ctxRef.current, thumb });
    setToast(t => (t?.key !== key ? t : "id" in res ? { ...t, state: "saved", clipId: res.id, blob: c.blob, mime: c.mime }
      : { ...t, state: "local", blob: c.blob, mime: c.mime, note: `${res.error}. Kept on this device.` }));
  }, [stream, status]);

  useEffect(() => {
    if (!on) return;
    return onVisit(v => {
      if (acceptRef.current && !acceptRef.current(v)) return;
      const m = momentOf(v);
      if (m) void clip(m.kind, m.value, m.player);
    });
  }, [on, clip]);

  if (!on) return null;
  return (
    <>
      <button className="clip-btn" aria-label="Save the last few seconds as a clip" title="Save clip"
        onClick={e => { e.stopPropagation(); void clip("manual", null, lastThrower() ?? "TKDL"); }}>
        <Clapperboard size={16} />
      </button>
      <span className="clip-rec" aria-hidden><i />REC</span>
    </>
  );
}

/** Shows the "clipped" card wherever the app is (mounted once in App). */
export function ClipToastHost() {
  const [toast, setToast] = useState<Toast | null>(current);
  const [watch, setWatch] = useState<string | null>(null);
  useEffect(() => { subs.add(setToast); return () => { subs.delete(setToast); }; }, []);
  // The card goes away by itself after a while, unless it needs a decision (kept on this device).
  useEffect(() => {
    if (!toast || toast.state === "saving" || toast.state === "local") return;
    const t = window.setTimeout(() => setToastGlobal(x => (x?.key === toast.key ? null : x)), 7_000);
    return () => window.clearTimeout(t);
  }, [toast]);
  if (!toast && !watch) return null;
  const star = async () => {
    if (!toast?.clipId) return;
    const want = !toast.starred;
    const r = await fetch(`/api/clips/${toast.clipId}/star`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: want }) });
    if (r.ok) setToastGlobal(t => (t ? { ...t, starred: want } : t));
  };
  const undo = async () => {
    if (toast?.clipId) await fetch(`/api/clips/${toast.clipId}`, { method: "DELETE", credentials: "include" });
    setToastGlobal(() => null);
  };
  const fileName = (t: Toast) => `TKDL ${t.who} ${t.title.replace(" clipped", "")}`.replace(/\s+/g, "-");
  return (
    <>
      {toast && createPortal(
        <div className={`clip-toast ${toast.state}`} role="status">
          {toast.thumb ? <img src={toast.thumb} alt="" /> : <span className="ph" />}
          <div className="tx">
            <b>{toast.title}</b>
            <small>{toast.who} · {toast.state === "saving" ? "saving the last few seconds…" : toast.state === "saved" ? "saved to the league gallery" : toast.note}</small>
            {toast.state !== "saving" && <div className="acts">
              {toast.blob && <button className="g" onClick={() => setWatch(URL.createObjectURL(toast.blob!))}>Watch</button>}
              {toast.state === "saved" && <button onClick={() => void star()}>{toast.starred ? "★ Starred" : "☆ Star"}</button>}
              {toast.blob && (toast.state === "local" || toast.state === "saved") && <button onClick={() => shareOrSave(toast.blob!, fileName(toast))}>{toast.state === "local" ? "Save to phone" : "Share"}</button>}
              <button onClick={() => void undo()}>{toast.state === "saved" ? "Undo" : "Dismiss"}</button>
            </div>}
          </div>
        </div>, document.body)}
      {watch && createPortal(
        <div className="clip-watch" onClick={() => { URL.revokeObjectURL(watch); setWatch(null); }}>
          <video src={watch} autoPlay controls playsInline onClick={e => e.stopPropagation()} />
          <p>Tap outside to close</p>
        </div>, document.body)}
    </>
  );
}
