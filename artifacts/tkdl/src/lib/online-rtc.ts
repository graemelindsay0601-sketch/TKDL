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

  constructor(private myCid: string, private myPlayerId: number, private send: (to: string, data: Signal) => void) {}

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
    return this.clients.filter(c => c.role === "player" && c.playerId !== this.myPlayerId);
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
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } } });
}

export const newCid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
