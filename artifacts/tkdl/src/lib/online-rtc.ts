/**
 * Board cameras for online matches. Video goes straight between the two devices (WebRTC); our server only passes
 * the short set-up messages along. The only outside help is Google's free public STUN server, which tells each
 * device its own internet address (no account, no video passes through it).
 *
 * A "source" is any screen with its camera on (a player's own phone, or a phone used only as their camera).
 * Each source sends its video to the other player's scoring screen(s). A scoring screen shows whatever comes in.
 */

export type Client = { cid: string; playerId: number; role: "player" | "camera"; camOn: boolean };
/** ch: "s" = sent by the camera side of a link, "r" = by the viewing side (both phones can be both at once). */
type Signal = ({ kind: "offer" | "answer"; sdp: string } | { kind: "ice"; candidate: RTCIceCandidateInit } | { kind: "bye" }) & { ch: "s" | "r" };

const ICE: RTCConfiguration = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

export class BoardCams {
  // Keyed "s:<cid>" for links where we send our camera, "r:<cid>" where we receive theirs.
  private pcs = new Map<string, RTCPeerConnection>();
  private local: MediaStream | null = null;
  private pending = new Map<string, RTCIceCandidateInit[]>(); // network candidates that arrived before their link was ready
  private clients: Client[] = [];
  onRemote: (stream: MediaStream | null) => void = () => {};
  onState: (s: string) => void = () => {};

  /** toAnyViewer: send to every scoring screen in the room (practice: your own screen), not just the opponent's. */
  constructor(private myCid: string, private myPlayerId: number, private send: (to: string, data: Signal) => void, private opts: { toAnyViewer?: boolean } = {}) {}

  /** Our own camera (null = off). Connects to the other player's screens when on. */
  setLocal(stream: MediaStream | null) {
    if (this.local === stream) return;
    this.local = stream;
    // Drop connections where we were sending; they come back below if the camera is on.
    for (const key of [...this.pcs.keys()]) if (key.startsWith("s:")) { this.send(key.slice(2), { kind: "bye", ch: "s" }); this.close(key); }
    this.sync();
  }

  /** Who's in the match now (from the server's presence messages). */
  setClients(clients: Client[]) { this.clients = clients; this.sync(); }

  private viewersToSendTo(): Client[] {
    return this.clients.filter(c => c.role === "player" && c.cid !== this.myCid && (this.opts.toAnyViewer || c.playerId !== this.myPlayerId));
  }

  private sync() {
    const here = new Set(this.clients.map(c => c.cid));
    for (const key of [...this.pcs.keys()]) if (!here.has(key.slice(2))) { if (key.startsWith("r:")) this.onRemote(null); this.close(key); }
    if (!this.local) return;
    for (const v of this.viewersToSendTo()) if (!this.pcs.has(`s:${v.cid}`)) void this.offerTo(v.cid);
  }

  private make(cid: string, ch: "s" | "r"): RTCPeerConnection {
    const pc = new RTCPeerConnection(ICE);
    const key = `${ch}:${cid}`;
    this.pcs.set(key, pc);
    pc.onicecandidate = e => { if (e.candidate) this.send(cid, { kind: "ice", candidate: e.candidate.toJSON(), ch }); };
    if (ch === "r") pc.ontrack = e => { this.onRemote(e.streams[0] ?? new MediaStream([e.track])); };
    pc.onconnectionstatechange = () => {
      if (ch === "r") this.onState(pc.connectionState);
      if (pc.connectionState === "failed") { this.close(key); if (ch === "r") this.onRemote(null); else this.sync(); }
    };
    return pc;
  }

  private async offerTo(cid: string) {
    const pc = this.make(cid, "s");
    for (const t of this.local?.getTracks() ?? []) pc.addTrack(t, this.local!);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.send(cid, { kind: "offer", sdp: offer.sdp ?? "", ch: "s" });
  }

  async handle(from: string, data: Signal) {
    // A message from their camera side is for our receiving link, and the other way round.
    const key = `${data.ch === "s" ? "r" : "s"}:${from}`;
    if (data.kind === "bye") { this.close(key); if (data.ch === "s") this.onRemote(null); return; }
    if (data.kind === "offer") {
      const old = this.pcs.get(key); if (old) { old.close(); this.pcs.delete(key); } // keep any early candidates
      const pc = this.make(from, "r");
      await pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
      await this.flush(key, pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.send(from, { kind: "answer", sdp: answer.sdp ?? "", ch: "r" });
      return;
    }
    const pc = this.pcs.get(key);
    if (data.kind === "ice" && (!pc || !pc.remoteDescription)) { const l = this.pending.get(key) ?? []; l.push(data.candidate); this.pending.set(key, l); return; }
    if (!pc) return;
    if (data.kind === "answer") { await pc.setRemoteDescription({ type: "answer", sdp: data.sdp }); await this.flush(key, pc); }
    else if (data.kind === "ice") await pc.addIceCandidate(data.candidate).catch(() => {});
  }

  private async flush(key: string, pc: RTCPeerConnection) {
    for (const c of this.pending.get(key) ?? []) await pc.addIceCandidate(c).catch(() => {});
    this.pending.delete(key);
  }

  private close(key: string) { const pc = this.pcs.get(key); if (pc) { pc.close(); this.pcs.delete(key); } this.pending.delete(key); }

  stop() {
    for (const key of [...this.pcs.keys()]) { this.send(key.slice(2), { kind: "bye", ch: key[0] as "s" | "r" }); this.close(key); }
    this.local?.getTracks().forEach(t => t.stop());
    this.local = null;
  }
}

/** The back camera if there is one (pointing at the board), at a size that's light on data. */
export async function openCamera(facing: "environment" | "user" = "environment"): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } } });
}

/**
 * Frames the board on the camera phone: zoom (1–4×) and drag to move, sent as a square picture of just
 * the board (what you see on the camera phone is exactly what the other screen gets). Uses the phone's
 * own optical/hardware zoom first where it has one (sharper), then crops for the rest and for moving.
 */
export class BoardFramer {
  readonly canvas = document.createElement("canvas");
  readonly output: MediaStream;
  private video = document.createElement("video");
  private timer = 0;
  private hwMax = 1;
  private hw = 1;
  zoom = 1;
  /** Centre of the crop, 0–1 across the camera picture. */
  cx = 0.5; cy = 0.5;

  constructor(private src: MediaStream, size = 720) {
    this.canvas.width = this.canvas.height = size;
    this.video.muted = true; this.video.playsInline = true; this.video.autoplay = true;
    this.video.srcObject = src;
    void this.video.play().catch(() => {});
    const t = src.getVideoTracks()[0];
    const cap = (t?.getCapabilities?.() ?? {}) as { zoom?: { min: number; max: number } };
    if (cap.zoom && cap.zoom.max > 1) this.hwMax = Math.min(cap.zoom.max, 4);
    const ctx = this.canvas.getContext("2d")!;
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, size, size);
    this.output = this.canvas.captureStream(24);
    const draw = () => {
      const w = this.video.videoWidth, h = this.video.videoHeight;
      if (w && h) {
        const digital = Math.max(1, this.zoom / this.hw);
        const side = Math.min(w, h) / digital;
        const x = Math.max(0, Math.min(w - side, this.cx * w - side / 2));
        const y = Math.max(0, Math.min(h - side, this.cy * h - side / 2));
        ctx.drawImage(this.video, x, y, side, side, 0, 0, size, size);
      }
    };
    this.timer = window.setInterval(draw, 1000 / 24);
  }

  get maxZoom() { return 4; }
  /** Set zoom 1–4. Hardware zoom (if any) takes the first part. */
  setZoom(z: number) {
    this.zoom = Math.max(1, Math.min(4, z));
    const want = Math.min(this.hwMax, this.zoom);
    if (this.hwMax > 1 && Math.abs(want - this.hw) > 0.05) {
      const t = this.src.getVideoTracks()[0];
      void t?.applyConstraints({ advanced: [{ zoom: want } as MediaTrackConstraintSet] }).then(() => { this.hw = want; }).catch(() => { this.hwMax = 1; this.hw = 1; });
    }
  }
  /** Move the crop by a fraction of the visible square (drag on the preview). */
  pan(dx: number, dy: number) {
    const w = this.video.videoWidth || 1, h = this.video.videoHeight || 1;
    const vis = Math.min(w, h) / Math.max(1, this.zoom / this.hw);
    this.cx = Math.max(0, Math.min(1, this.cx - (dx * vis) / w));
    this.cy = Math.max(0, Math.min(1, this.cy - (dy * vis) / h));
  }
  reset() { this.cx = this.cy = 0.5; this.setZoom(1); }
  stop() { window.clearInterval(this.timer); this.output.getTracks().forEach(t => t.stop()); this.video.srcObject = null; }
}

export const newCid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
