/**
 * The league's Clips gallery (23 Dec 2026): 180s, big finishes and moments people clipped from the
 * board camera. Clips play straight from storage (not through the server); each "Watch" counts
 * against the month's capped allowance, so TKDL stays free. Behind the "clips" switch.
 */
import { useCallback, useEffect, useState } from "react";
import { Star, Download, Share2, Trash2 } from "lucide-react";
import { useFeature } from "@/lib/useFeature";
import { shareOrSave } from "@/features/clips/ClipCam";
import "@/features/clips/clips.css";

type Clip = { id: number; kind: "180" | "checkout" | "manual"; value: number | null; playerName: string; context: string | null; durationMs: number | null;
  thumb: string | null; starred: boolean; views: number; createdAt: string; canDelete: boolean };
type Usage = { available: boolean; loggedIn?: boolean; needsSetup?: boolean; storageBytes?: number; monthViewBytes?: number; clips?: number;
  caps?: { storageBytes: number; monthViewBytes: number; keepDays: number } };

const FILTERS = [{ k: "", label: "All" }, { k: "180", label: "180s" }, { k: "checkout", label: "Finishes" }, { k: "starred", label: "★ Starred" }, { k: "mine", label: "Mine" }];
const gb = (b: number) => (b < 0.1 * 1024 ** 3 ? `${Math.round(b / 1024 ** 2)} MB` : `${(b / 1024 ** 3).toFixed(1)} GB`);
const tagOf = (c: Clip) => (c.kind === "180" ? "180" : c.kind === "checkout" ? `${c.value} OUT` : "CLIP");
const when = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `Today ${time}`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const dur = (ms: number | null) => (ms ? `0:${String(Math.round(ms / 1000)).padStart(2, "0")}` : "");

export default function ClipsPage() {
  const on = useFeature("clips");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [filter, setFilter] = useState("");
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<Clip | null>(null);

  const loadUsage = useCallback(() => { void fetch("/api/clips/status", { credentials: "include" }).then(r => r.json()).then(setUsage).catch(() => {}); }, []);
  const load = useCallback(async (before?: number) => {
    const q = new URLSearchParams();
    if (filter === "180" || filter === "checkout") q.set("kind", filter);
    if (filter === "starred") q.set("starred", "1");
    if (filter === "mine") q.set("mine", "1");
    if (before) q.set("before", String(before));
    const r = await fetch(`/api/clips?${q}`, { credentials: "include" });
    if (!r.ok) { setClips(c => c ?? []); return; }
    const d = await r.json() as { clips: Clip[] };
    setClips(c => (before ? [...(c ?? []), ...d.clips] : d.clips));
    setMore(d.clips.length === 24);
  }, [filter]);
  useEffect(() => { if (on) loadUsage(); }, [on, loadUsage]);
  useEffect(() => { if (on && usage?.available) { setClips(null); void load(); } }, [on, usage?.available, load]);

  if (!on) return <div className="clg"><p className="clg-empty">Clips aren't switched on yet.</p></div>;
  if (usage && !usage.available) return <div className="clg"><div className="clg-kick">LEAGUE GALLERY</div><h1>Clips</h1>
    <p className="clg-empty">{usage.needsSetup ? "Clips need their storage set up first: Admin › Data Backup has the steps." : "Clips aren't available right now."}</p></div>;

  const caps = usage?.caps;
  const sPct = caps && usage?.storageBytes != null ? Math.min(100, (usage.storageBytes / caps.storageBytes) * 100) : 0;
  const vPct = caps && usage?.monthViewBytes != null ? Math.min(100, (usage.monthViewBytes / caps.monthViewBytes) * 100) : 0;
  const update = (c: Clip | null, id: number) => { setClips(list => list && (c ? list.map(x => (x.id === id ? c : x)) : list.filter(x => x.id !== id))); setOpen(c); if (!c) loadUsage(); };

  return (
    <div className="clg">
      <div className="clg-kick">LEAGUE GALLERY</div>
      <h1>Clips</h1>
      <p className="clg-sub">180s, big finishes and the moments people clipped. Turn on the board camera and they save themselves.</p>
      {caps && <div className="clg-meter">
        <div className="r"><span>League gallery space</span><span>{gb(usage!.storageBytes ?? 0)} of {gb(caps.storageBytes)}</span></div>
        <div className="b"><i style={{ width: `${Math.max(sPct, 1)}%`, background: sPct >= 90 ? "#ff6b6b" : "#22c55e" }} /></div>
        <div className="r"><span>Watching this month</span><span>{gb(usage!.monthViewBytes ?? 0)} of {gb(caps.monthViewBytes)}</span></div>
        <div className="b"><i style={{ width: `${Math.max(vPct, 1)}%`, background: vPct >= 90 ? "#ff6b6b" : "#5aa2ff" }} /></div>
        <p>Kept {caps.keepDays} days unless starred. Stays inside Neon's free allowance; it pauses before it could ever cost anything.</p>
      </div>}
      <div className="clg-chips">{FILTERS.map(f => <button key={f.k} className={filter === f.k ? "on" : ""} onClick={() => setFilter(f.k)}>{f.label}</button>)}</div>
      {clips === null ? <p className="clg-empty">Loading clips…</p>
        : clips.length === 0 ? <p className="clg-empty">{filter ? "Nothing here yet." : "No clips yet. Turn on the board camera in Practice or an online game, and 180s and 100+ finishes clip themselves."}</p>
        : <div className="clg-grid">
          {clips.map(c => (
            <button key={c.id} className="clg-card" onClick={() => setOpen(c)}>
              <div className="v">{c.thumb && <img src={c.thumb} alt="" loading="lazy" />}<span className={`clg-tag k${c.kind}`}>{tagOf(c)}</span><span className="clg-play" /><span className="clg-dur">{dur(c.durationMs)}</span></div>
              <div className="m"><b>{c.playerName}{c.starred && <span className="clg-star">★</span>}</b><small>{[c.context, when(c.createdAt), `${c.views} view${c.views === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</small></div>
            </button>))}
        </div>}
      {more && clips && <button className="clg-more" onClick={() => void load(clips[clips.length - 1].id)}>LOAD MORE</button>}
      {open && <ClipSheet clip={open} loggedIn={!!usage?.loggedIn} onClose={() => { setOpen(null); loadUsage(); }} onChange={c => update(c, open.id)} />}
    </div>
  );
}

function ClipSheet({ clip, loggedIn, onClose, onChange }: { clip: Clip; loggedIn: boolean; onClose: () => void; onChange: (c: Clip | null) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    void fetch(`/api/clips/${clip.id}/watch`, { method: "POST", credentials: "include" }).then(async r => {
      const d = await r.json().catch(() => ({})) as { url?: string; error?: string };
      if (off) return;
      if (r.ok && d.url) setUrl(d.url); else setMsg(d.error ?? "Couldn't load this clip");
    });
    return () => { off = true; };
  }, [clip.id]);
  const star = async () => {
    const r = await fetch(`/api/clips/${clip.id}/star`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: !clip.starred }) });
    if (r.ok) onChange({ ...clip, starred: !clip.starred });
  };
  const save = async () => {
    if (!url) return;
    setBusy(true);
    try { const b = await (await fetch(url)).blob(); shareOrSave(b, `TKDL ${clip.playerName} ${tagOf(clip)}`.replace(/\s+/g, "-")); } catch { setMsg("Couldn't download it"); }
    setBusy(false);
  };
  const del = async () => {
    if (!window.confirm("Delete this clip for everyone? This can't be undone.")) return;
    const r = await fetch(`/api/clips/${clip.id}`, { method: "DELETE", credentials: "include" });
    if (r.ok) onChange(null);
  };
  return (
    <div className="clg-sheet" onClick={onClose}>
      <div className="clg-pane" onClick={e => e.stopPropagation()}>
        <div className="clg-grab" />
        {url ? <video src={url} autoPlay controls playsInline poster={clip.thumb ?? undefined} /> : <div className="msg">{msg ?? "Loading…"}</div>}
        <div className="clg-title">
          <div><b>{clip.playerName} · {clip.kind === "180" ? "180" : clip.kind === "checkout" ? `${clip.value} finish` : "Clip"}</b>
            <small>{[clip.context, when(clip.createdAt), `${clip.views + 1} view${clip.views === 0 ? "" : "s"}`].filter(Boolean).join(" · ")}</small></div>
          {clip.starred && <span className="clg-star" style={{ fontSize: 22 }}>★</span>}
        </div>
        <div className="clg-acts">
          <button className={clip.starred ? "on" : ""} disabled={!loggedIn} onClick={() => void star()}><Star size={18} />{clip.starred ? "Starred" : "Star"}</button>
          <button disabled={!url || busy} onClick={() => void save()}><Download size={18} />Save to phone</button>
          <button disabled={!url || busy} onClick={() => void save()}><Share2 size={18} />Share</button>
          <button disabled={!clip.canDelete} onClick={() => void del()}><Trash2 size={18} />Delete</button>
        </div>
        <p className="clg-note">Starred clips stay. Others are cleared after 90 days. Only the player in the clip, whoever saved it, or an admin can delete.</p>
      </div>
    </div>
  );
}
