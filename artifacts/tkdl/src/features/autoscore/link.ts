/**
 * Autoscore Lab, two devices (24 Dec 2026): the phone watching the board does the detecting; a second screen (a
 * tablet or TV by the oche) shows the board, each dart and the confirm buttons. Pairing reuses the practice board
 * camera rooms: the display screen opens a room and shows a 6-character code; the camera phone joins with it.
 * The server only passes small messages along (held in memory, nothing stored); the board picture goes phone to
 * screen directly, the same way the practice board camera does.
 */
import { BoardCams, newCid, type Client } from "@/lib/online-rtc";

export type LinkDart = { id: number; guesses: { engine: string; label: string; segment: number; multiplier: number }[]; status: "open" | "saved" | "skipped"; confirmed?: string };
export type LinkState = { stage: string; status: string; darts: LinkDart[]; saved: number; advice?: string; model: string };
export type LinkMsg =
  | { kind: "as"; t: "state"; s: LinkState }
  | { kind: "as"; t: "confirm"; id: number; confirmed: { segment: number; multiplier: 1 | 2 | 3; label: string } }
  | { kind: "as"; t: "skip"; id: number }
  | { kind: "as"; t: "missed" };

export type Room = { room: number; auth: string };

/** One end of the link. `camera`: the phone at the board (sends its video and the lab's state). */
export class LabLink {
  readonly cid = newCid();
  private es: EventSource | null = null;
  private cams: BoardCams;
  private peers: Client[] = [];
  onMsg: (m: LinkMsg) => void = () => {};
  private peersCb: (n: number) => void = () => {};
  /** Told how many screens are on the other end, now and whenever it changes. */
  set onPeers(cb: (n: number) => void) { this.peersCb = cb; cb(this.peers.length); }
  onVideo: (s: MediaStream | null) => void = () => {};
  private room: Room; private camera: boolean;

  constructor(room: Room, camera: boolean) {
    this.room = room; this.camera = camera;
    this.cams = new BoardCams(this.cid, 0, (to, data) => this.post(to, data), { toAnyViewer: true });
    this.cams.onRemote = s => this.onVideo(s);
    const es = new EventSource(`/api/practice-cam/${room.room}/stream?cid=${this.cid}&auth=${encodeURIComponent(room.auth)}`);
    es.addEventListener("presence", e => {
      const d = JSON.parse((e as MessageEvent).data) as { clients: Client[] };
      this.peers = d.clients.filter(c => c.cid !== this.cid && (this.camera ? c.role === "player" : c.role === "camera"));
      this.peersCb(this.peers.length);
      this.cams.setClients(d.clients.filter(c => c.cid !== this.cid));
    });
    es.addEventListener("signal", e => {
      const d = JSON.parse((e as MessageEvent).data) as { from: string; data: unknown };
      const m = d.data as LinkMsg | null;
      if (m && (m as { kind?: string }).kind === "as") this.onMsg(m);
      else void this.cams.handle(d.from, d.data as never);
    });
    this.es = es;
  }

  private post(to: string, data: unknown) {
    void fetch(`/api/practice-cam/${this.room.room}/signal`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ auth: this.room.auth, from: this.cid, to, data }) }).catch(() => {});
  }
  /** To every screen on the other end. */
  send(m: LinkMsg) { for (const p of this.peers) this.post(p.cid, m); }
  /** Camera phone: share the board picture with the display screen (null to stop). */
  shareVideo(s: MediaStream | null) { this.cams.setLocal(s); }
  close() { this.es?.close(); this.cams.stop(); }
}

/** Display screen: open a room. */
export async function openRoom(): Promise<{ room: Room; key: string }> {
  const r = await fetch("/api/practice-cam", { method: "POST", credentials: "include" });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "Couldn't open a link");
  return { room: { room: d.room, auth: d.token }, key: d.key };
}
/** Camera phone: join with the code the display screen shows. */
export async function joinRoom(code: string): Promise<Room> {
  const key = code.trim().toUpperCase();
  const r = await fetch(`/api/practice-cam/key/${encodeURIComponent(key)}`);
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "No screen with that code");
  return { room: d.room, auth: key };
}
