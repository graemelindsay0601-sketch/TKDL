/**
 * Keeps the last few seconds of the board camera so a 180 can be clipped after it happens.
 * A recording needs its own start, so overlapping recordings are started every 7 seconds and each
 * lives about 15. On a moment the one that started at least 7 seconds earlier is kept, given 2.5
 * more seconds, and stopped: about 10 to 17 seconds with the moment near the end.
 */
const TYPES = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
export function clipMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return TYPES.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) ?? null;
}

type Rec = { rec: MediaRecorder; start: number; chunks: Blob[]; kept: boolean };
export type Captured = { blob: Blob; durationMs: number; mime: string };

export class RollingRecorder {
  private recs: Rec[] = [];
  private timer: number | null = null;
  constructor(private stream: MediaStream, readonly mime: string, private bitrate = 1_000_000) {}

  start(): void {
    if (this.timer != null) return;
    this.spawn();
    this.timer = window.setInterval(() => this.spawn(), 7_000);
  }

  stop(): void {
    if (this.timer != null) window.clearInterval(this.timer);
    this.timer = null;
    for (const r of this.recs) if (!r.kept && r.rec.state !== "inactive") { try { r.rec.stop(); } catch { /* already stopped */ } }
    this.recs = [];
  }

  private spawn(): void {
    const now = Date.now();
    for (const r of this.recs) if (!r.kept && now - r.start > 15_000 && r.rec.state !== "inactive") { try { r.rec.stop(); } catch { /* ignore */ } }
    this.recs = this.recs.filter(r => r.kept || r.rec.state !== "inactive");
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(this.stream, { mimeType: this.mime, videoBitsPerSecond: this.bitrate }); }
    catch { return; }
    const r: Rec = { rec, start: now, chunks: [], kept: false };
    rec.ondataavailable = e => { if (e.data && e.data.size) r.chunks.push(e.data); };
    try { rec.start(1_000); this.recs.push(r); } catch { /* stream ended */ }
  }

  /**
   * Keep the moment that just happened (plus a little after). If the camera picture closes first (the
   * game ended on that dart and the scorer closed), the clip ends there instead; it still saves.
   */
  async capture(afterMs = 2_500): Promise<Captured | null> {
    const now = Date.now();
    const live = this.recs.filter(r => !r.kept && r.rec.state === "recording").sort((a, b) => a.start - b.start);
    const pick = live.find(r => now - r.start >= 7_000) ?? live[0];
    if (!pick) return null;
    pick.kept = true;
    const stopped = new Promise<Captured | null>(resolve => {
      pick.rec.onstop = () => {
        this.recs = this.recs.filter(r => r !== pick);
        const blob = new Blob(pick.chunks, { type: this.mime.split(";")[0] });
        resolve(blob.size > 1_000 ? { blob, durationMs: Date.now() - pick.start, mime: this.mime } : null);
      };
    });
    await Promise.race([new Promise(res => window.setTimeout(res, afterMs)), stopped]);
    if (pick.rec.state !== "inactive") { try { pick.rec.stop(); } catch { /* already stopping */ } }
    return stopped;
  }
}

/** A small picture of the board right now, for the gallery card. */
export function snapshot(stream: MediaStream): Promise<string | null> {
  return new Promise(resolve => {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.srcObject = stream;
    const done = (s: string | null) => { v.srcObject = null; resolve(s); };
    v.onloadeddata = () => {
      try {
        const w = 240, h = Math.round(240 * ((v.videoHeight || 3) / (v.videoWidth || 4)));
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        c.getContext("2d")!.drawImage(v, 0, 0, w, h);
        const url = c.toDataURL("image/jpeg", 0.6);
        done(url.length < 39_000 ? url : c.toDataURL("image/jpeg", 0.4));
      } catch { done(null); }
    };
    void v.play().catch(() => done(null));
    window.setTimeout(() => done(null), 2_000);
  });
}
