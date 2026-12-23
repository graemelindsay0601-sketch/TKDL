import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { decryptBackup } from "@/lib/backup-decrypt";
import { Activity, AlertTriangle, CalendarClock, CheckCircle2, Database, Download, FileCheck2, KeyRound, ShieldCheck } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { CollapsibleAdminSection } from "./collapsible-section";

const LAST_BACKUP_KEY="tkdl:last-full-backup-at";

export function DataManagement() {
  const [exporting, setExporting] = useState(false);
  const [validation, setValidation] = useState<{valid:boolean;message:string;tables?:number;rows?:number}|null>(null);
  const [preview,setPreview]=useState<any|null>(null);
  const [lastBackupAt,setLastBackupAt]=useState<string|null>(()=>localStorage.getItem(LAST_BACKUP_KEY));
  const fileRef = useRef<HTMLInputElement>(null);
  // Weekly automatic backups (.github/workflows/weekly-backup.yml): status, and opening one with its password.
  const runs = useQuery({ queryKey: ["admin-backup-runs"], queryFn: async () => {
    const r = await fetch("/api/admin/backup/runs", { credentials: "include" }); if (!r.ok) throw new Error("x");
    return r.json() as Promise<{ configured: boolean; runs: { kind: string; at: string; tables: number; rows: number }[] }>;
  } });
  const [locked, setLocked] = useState<{ name: string; buf: ArrayBuffer } | null>(null);
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [unlocked, setUnlocked] = useState<{ name: string; text: string } | null>(null);
  const { toast } = useToast();

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/admin/export");
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      a.download = `tkdl-backup-${new Date().toISOString().split("T")[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      const downloadedAt=new Date().toISOString();
      localStorage.setItem(LAST_BACKUP_KEY,downloadedAt);
      setLastBackupAt(downloadedAt);
      toast({ title: "Backup downloaded", description: "Full JSON snapshot saved to your device" });
    } catch {
      toast({ title: "Export failed", variant: "destructive" });
    }
    setExporting(false);
  };

  const parsedBackupAt=lastBackupAt?Date.parse(lastBackupAt):NaN;
  const backupAgeDays=Number.isFinite(parsedBackupAt)?Math.floor((Date.now()-parsedBackupAt)/86_400_000):null;
  const backupIsRecent=backupAgeDays!==null&&backupAgeDays<7;

  const validateBackup = async (file: File | undefined) => {
    if (!file) return;
    setPreview(null); setUnlocked(null);
    const buf = await file.arrayBuffer();
    if (new TextDecoder().decode(buf.slice(0, 8)) === "Salted__") {
      // An automatic weekly backup: ask for its password first.
      setLocked({ name: file.name, buf }); setValidation(null); setPassword("");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    await validateText(new TextDecoder().decode(buf));
    if (fileRef.current) fileRef.current.value = "";
  };

  const unlock = async () => {
    if (!locked || !password) return;
    setUnlocking(true);
    try {
      const text = await decryptBackup(locked.buf, password);
      setUnlocked({ name: locked.name.replace(/\.tkdl-backup$/, "") + ".json", text });
      setLocked(null); setPassword("");
      await validateText(text);
    } catch (e: any) { setValidation({ valid: false, message: e?.message ?? "Couldn't open it" }); }
    setUnlocking(false);
  };

  const saveUnlocked = () => {
    if (!unlocked) return;
    const url = URL.createObjectURL(new Blob([unlocked.text], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = unlocked.name; a.click(); URL.revokeObjectURL(url);
  };

  const validateText = async (text: string) => {
    try {
      const parsed = JSON.parse(text);
      if (parsed?.format !== "tkdl-league-backup" || !["2.0","3.0"].includes(parsed?.version) || !parsed?.data || !parsed?.manifest) throw new Error("This is not a supported TKDL backup");
      const required = parsed.version === "3.0"
        ? ["players","matches","match_participants","seasons","achievements","doubles_teams","doubles_matches","shift_wars_teams","shift_wars_matches","admin_audit_log"]
        : ["players","matches","matchParticipants","seasons","achievements","doublesTeams","doublesMatches","shiftWarsTeams","shiftWarsMatches","auditLog"];
      for (const key of required) if (!Array.isArray(parsed.data[key])) throw new Error(`Missing or invalid ${key} table`);
      for (const [key,count] of Object.entries(parsed.manifest)) if (!Array.isArray(parsed.data[key]) || parsed.data[key].length !== count) throw new Error(`${key} row count does not match its manifest`);
      const tables=Object.keys(parsed.manifest).length; const rows=(Object.values(parsed.manifest) as unknown[]).reduce<number>((n,v)=>n+Number(v),0);
      setValidation({valid:true,message:`Valid TKDL backup from ${new Date(parsed.exportedAt).toLocaleString()}`,tables,rows});
      if(parsed.version==="3.0"){
        const response=await fetch("/api/admin/backup/preview",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({format:parsed.format,version:parsed.version,exportedAt:parsed.exportedAt,manifest:parsed.manifest})});
        const comparison=await response.json();
        if(!response.ok)throw new Error(comparison.error??"Could not compare this backup with the live database");
        setPreview(comparison);
      }
    } catch(e:any) { setValidation({valid:false,message:e?.message??"Invalid backup file"}); }
  };

  return (
    <CollapsibleAdminSection title="Data Backup" icon={Download} accent="#6ab0ff">
      <div className="px-4 py-4 space-y-3">
        <p className="text-sm" style={{ color: "rgba(255,255,255,0.4)" }}>
          Export a versioned JSON snapshot of the complete league and app content, including TKDL Live, interviews, community, Singles, uneven teams, Doubles, Shift Wars, Tour progress, Card Clash and admin history.
        </p>
        <div className="rounded-lg p-3 flex items-start gap-3" style={{background:backupIsRecent?"rgba(34,197,94,.05)":"rgba(255,210,74,.045)",border:`1px solid ${backupIsRecent?"rgba(34,197,94,.22)":"rgba(255,210,74,.22)"}`}}>
          {backupIsRecent?<ShieldCheck className="w-5 h-5 shrink-0" style={{color:"#22c55e"}}/>:<AlertTriangle className="w-5 h-5 shrink-0" style={{color:"#ffd24a"}}/>}
          <div><strong className="text-sm" style={{color:backupIsRecent?"#86efac":"#fde68a"}}>{backupIsRecent?"Recent backup recorded":"Backup recommended"}</strong><p className="text-xs text-white/45 mt-0.5">{backupAgeDays===null?"No full backup download has been recorded in this browser yet.":backupAgeDays===0?`Last downloaded today at ${new Date(lastBackupAt!).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}.`:`Last downloaded ${backupAgeDays} day${backupAgeDays===1?"":"s"} ago on this device.`}</p>{!backupIsRecent&&<p className="text-[11px] text-white/30 mt-1">Download a fresh copy before a season reset or a major correction.</p>}</div>
        </div>
        <div className="rounded-lg p-3 flex items-start gap-3" style={{background:"rgba(106,176,255,.045)",border:"1px solid rgba(106,176,255,.2)"}}>
          <CalendarClock className="w-5 h-5 shrink-0" style={{color:"#6ab0ff"}}/>
          <div className="min-w-0">
            <strong className="text-sm" style={{color:"#bfdbfe"}}>Weekly automatic backup</strong>
            {runs.data?.runs.length ? <p className="text-xs text-white/45 mt-0.5">Last ran {new Date(runs.data.runs[0].at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {runs.data.runs[0].rows.toLocaleString()} rows. Kept encrypted on GitHub for 90 days (Actions › Weekly league backup).</p>
              : runs.data?.configured ? <p className="text-xs text-white/45 mt-0.5">Switched on. The first one runs on Sunday night, or start it now from GitHub: Actions › Weekly league backup › Run workflow.</p>
              : <div className="text-xs text-white/45 mt-0.5 space-y-1">
                  <p>Not switched on yet. The free database can only be rewound 6 hours, so this is worth doing once:</p>
                  <ol className="list-decimal pl-4 space-y-0.5">
                    <li>Make up a long random code (30+ letters and numbers). On Render, add it as an environment variable named <b>BACKUP_TOKEN</b>.</li>
                    <li>On GitHub, in the TKDL repo: Settings › Secrets and variables › Actions. Add <b>TKDL_BACKUP_TOKEN</b> (the same code) and <b>TKDL_BACKUP_PASSWORD</b> (a password to lock the backups; write it down somewhere safe).</li>
                    <li>Actions › Weekly league backup › Run workflow, to make the first one.</li>
                  </ol>
                </div>}
          </div>
        </div>
        <StorageCard />
        <NeonUsageCard />
        <ClipsSetupCard />
        <button
          onClick={handleExport}
          disabled={exporting}
          className="flex items-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm uppercase tracking-wider transition-all active:scale-95 disabled:opacity-50"
          style={{ background: exporting ? "rgba(106,176,255,0.06)" : "rgba(106,176,255,0.12)", border: "1px solid rgba(106,176,255,0.3)", color: "#6ab0ff", fontFamily: "Oswald, sans-serif" }}
        >
          {exporting ? (
            <><div className="w-3.5 h-3.5 rounded-full border-2 border-transparent animate-spin" style={{ borderTopColor: "#6ab0ff" }} />Preparing…</>
          ) : (
            <><Download className="w-3.5 h-3.5" />Download Full Backup</>
          )}
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json,.tkdl-backup" className="hidden" onChange={e=>void validateBackup(e.target.files?.[0])}/>
        <button onClick={()=>fileRef.current?.click()} className="flex items-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm uppercase tracking-wider transition-all active:scale-95"
          style={{background:"rgba(34,197,94,.08)",border:"1px solid rgba(34,197,94,.25)",color:"#22c55e",fontFamily:"Oswald, sans-serif"}}>
          <FileCheck2 className="w-3.5 h-3.5"/>Check or open a backup file
        </button>
        {locked && <div className="rounded-lg p-3 space-y-2" style={{background:"rgba(255,210,74,.05)",border:"1px solid rgba(255,210,74,.25)"}}>
          <div className="flex items-center gap-2 text-sm" style={{color:"#fde68a"}}><KeyRound className="w-4 h-4"/><strong>{locked.name}</strong></div>
          <p className="text-xs text-white/45">This is a weekly automatic backup. It's locked with the backup password you set in GitHub. It's opened here on this device; the password isn't sent anywhere.</p>
          <div className="flex gap-2">
            <input type="password" value={password} onChange={e=>setPassword(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")void unlock();}} placeholder="Backup password" autoComplete="off"
              className="flex-1 min-w-0 rounded-lg px-3 py-2 text-sm bg-black/40 border border-white/15 text-white"/>
            <button onClick={()=>void unlock()} disabled={!password||unlocking} className="px-4 py-2 rounded-lg font-bold text-sm uppercase tracking-wider disabled:opacity-50"
              style={{background:"rgba(255,210,74,.14)",border:"1px solid rgba(255,210,74,.4)",color:"#ffd24a",fontFamily:"Oswald, sans-serif"}}>{unlocking?"Opening…":"Open"}</button>
          </div>
        </div>}
        {unlocked && <button onClick={saveUnlocked} className="flex items-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm uppercase tracking-wider"
          style={{background:"rgba(106,176,255,0.12)",border:"1px solid rgba(106,176,255,0.3)",color:"#6ab0ff",fontFamily:"Oswald, sans-serif"}}><Download className="w-3.5 h-3.5"/>Save the opened backup ({unlocked.name})</button>}
        {validation&&<div className="flex items-start gap-2 rounded-lg p-3 text-sm" style={{background:validation.valid?"rgba(34,197,94,.05)":"rgba(255,0,92,.05)",border:`1px solid ${validation.valid?"rgba(34,197,94,.22)":"rgba(255,0,92,.22)"}`,color:validation.valid?"#86efac":"#ff7aa8"}}>
          {validation.valid&&<CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0"/>}<div><strong>{validation.valid?"Backup passed validation":"Backup failed validation"}</strong><div className="text-xs opacity-70 mt-0.5">{validation.message}{validation.valid&&` · ${validation.tables} tables · ${validation.rows} rows`}</div></div>
        </div>}
        {preview&&<div className="rounded-xl p-3 sm:p-4 space-y-3" style={{background:"rgba(56,189,248,.04)",border:"1px solid rgba(56,189,248,.18)"}}>
          <div><strong className="text-sm" style={{color:"#7dd3fc"}}>Read-only restore preview</strong><p className="text-xs text-white/40 mt-0.5">The backup contains {preview.backupRows.toLocaleString()} rows. Only table names and counts were sent for this comparison.</p></div>
          <div className="grid grid-cols-3 gap-2 text-center"><div><strong className="text-lg">{preview.comparisons.length}</strong><div className="text-[9px] uppercase text-white/30">Compared</div></div><div><strong className="text-lg" style={{color:"#ffd24a"}}>{preview.comparisons.filter((x:any)=>x.delta!==0).length}</strong><div className="text-[9px] uppercase text-white/30">Count changes</div></div><div><strong className="text-lg" style={{color:preview.tablesMissingFromBackup.length?"#ff7aa8":"#86efac"}}>{preview.tablesMissingFromBackup.length}</strong><div className="text-[9px] uppercase text-white/30">Missing tables</div></div></div>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-white/[.07]">{preview.comparisons.slice(0,30).map((row:any)=><div key={row.table} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 px-3 py-1.5 text-xs border-b border-white/[.05] last:border-0"><span className="truncate text-white/55">{row.table}</span><span className="text-white/35">live {row.currentRows??"—"}</span><span style={{color:row.delta===0?"#86efac":row.delta>0?"#38bdf8":"#ffd24a"}}>{row.delta===null?"unavailable":row.delta===0?"same":`${row.delta>0?"+":""}${row.delta}`}</span></div>)}</div>
          {preview.tablesMissingFromBackup.length>0&&<p className="text-xs" style={{color:"#ffd24a"}}>Newer live tables absent from this backup: {preview.tablesMissingFromBackup.join(", ")}.</p>}
          <p className="text-[11px] text-white/30">Restore is deliberately still disabled. This preview confirms coverage before a reversible restore workflow is enabled.</p>
        </div>}
        <p className="text-xs" style={{ color: "rgba(255,255,255,0.18)" }}>
          Password hashes, login sessions, device push addresses and temporary job locks are excluded for security. File contents stay in your browser; only the manifest is compared with live table counts. Nothing is restored or changed here: a full restore into a fresh database is done with scripts/restore-backup.mjs (tested 22 Dec 2026).
        </p>
      </div>
    </CollapsibleAdminSection>
  );
}

type Storage = { bytes: number; limit: number; tables: { name: string; bytes: number; rows: number }[]; tidy: { key: string; label: string; rows: number }[] };
const mb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : `${(b / 1024 ** 2).toFixed(b < 10 * 1024 ** 2 ? 1 : 0)} MB`);
const nice = (t: string) => t.replace(/_/g, " ");

/** How full the free 1 GB database is. Past the limit, saves start failing, so this shows it well before. */
function StorageCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const q = useQuery({ queryKey: ["admin-storage"], queryFn: async () => {
    const r = await fetch("/api/admin/storage", { credentials: "include" });
    if (!r.ok) throw new Error("Couldn't load");
    return r.json() as Promise<Storage>;
  }, staleTime: 60_000 });
  const d = q.data;
  if (!d) return null;
  const pct = Math.min(100, (d.bytes / d.limit) * 100);
  const colour = pct >= 85 ? "#ff6b6b" : pct >= 65 ? "#ffd24a" : "#22c55e";
  const clutter = d.tidy.reduce((n, t) => n + t.rows, 0);
  const tidy = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/admin/storage/tidy", { method: "POST", credentials: "include" });
      if (!r.ok) throw new Error();
      const res = await r.json() as Storage & { removed: Record<string, number> };
      const n = Object.values(res.removed).reduce((a, b) => a + b, 0);
      qc.setQueryData(["admin-storage"], res);
      toast({ title: n ? `Tidied ${n.toLocaleString()} old row${n === 1 ? "" : "s"}` : "Nothing to tidy" });
    } catch { toast({ title: "Tidy failed", variant: "destructive" }); }
    setBusy(false);
  };
  return (
    <div className="rounded-lg p-3 flex items-start gap-3" style={{ background: "rgba(255,255,255,.025)", border: "1px solid rgba(255,255,255,.1)" }}>
      <Database className="w-5 h-5 shrink-0" style={{ color: colour }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <strong className="text-sm text-white/85">Database space</strong>
          <span className="text-xs tabular-nums" style={{ color: colour }}>{mb(d.bytes)} of {mb(d.limit)}</span>
        </div>
        <div className="h-2 rounded-full mt-1.5 overflow-hidden" style={{ background: "rgba(255,255,255,.07)" }}>
          <div className="h-full rounded-full" style={{ width: `${Math.max(pct, 1.5)}%`, background: colour }} />
        </div>
        <p className="text-xs text-white/45 mt-1.5">
          {pct >= 85 ? "Nearly full. On the free plan, saves start failing at the limit." : pct >= 65 ? "Getting fuller. Worth a tidy and a look at the biggest tables." : `${Math.round(pct)}% used. Plenty of room.`}
          {" "}Old clutter is tidied automatically once a day; results, stats and Shadow darts are never touched.
        </p>
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <button onClick={() => void tidy()} disabled={busy} className="px-3 py-1.5 rounded-md text-xs font-bold uppercase tracking-wider disabled:opacity-50"
            style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.14)", color: "rgba(255,255,255,.8)", fontFamily: "Oswald, sans-serif" }}>
            {busy ? "Tidying…" : clutter ? `Tidy now (${clutter.toLocaleString()})` : "Tidy now"}
          </button>
          <button onClick={() => setShowTables(v => !v)} className="text-xs text-white/45 underline underline-offset-2">{showTables ? "Hide" : "Biggest tables"}</button>
        </div>
        {showTables && <div className="mt-2 space-y-1">
          {d.tables.map(t => (
            <div key={t.name} className="flex items-center gap-2 text-xs">
              <span className="text-white/60 truncate flex-1 capitalize">{nice(t.name)}</span>
              
              <span className="text-white/70 tabular-nums w-16 text-right">{mb(t.bytes)}</span>
            </div>))}
          {d.tidy.length > 0 && <div className="pt-1.5 mt-1.5 border-t border-white/10 space-y-0.5">
            {d.tidy.map(t => <p key={t.key} className="text-[11px] text-white/40">{t.label}: <b className="text-white/60">{t.rows.toLocaleString()}</b></p>)}
          </div>}
        </div>}
      </div>
    </div>
  );
}

type NeonUsage = { days: { day: string; hours: number; wakes: number }[]; month: { hours: number; wakes: number; since: string | null };
  egressBytes: number; limits: { computeHours: number; cu: number; egressBytes: number };
  clips?: { storageBytes: number; monthViewBytes: number; clips: number; caps: { storageBytes: number; monthViewBytes: number } } | null };

/**
 * Neon this month (23 Dec 2026): how long the server kept the database awake and how much data Neon
 * sent back, against the free plan's allowances. An estimate from the server's own records.
 */
function NeonUsageCard() {
  const q = useQuery({ queryKey: ["admin-neon-usage"], queryFn: async () => {
    const r = await fetch("/api/admin/neon-usage", { credentials: "include" });
    if (!r.ok) throw new Error("Couldn't load");
    return r.json() as Promise<NeonUsage>;
  }, staleTime: 60_000 });
  const d = q.data;
  if (!d) return null;
  const freeHours = d.limits.computeHours / d.limits.cu; // ~400 h at 0.25 CU
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const firstDay = d.month.since ? Number(d.month.since.slice(8, 10)) : now.getDate();
  const daysTracked = Math.max(1, now.getDate() - firstDay + 1);
  const projected = daysTracked >= 3 ? (d.month.hours / daysTracked) * daysInMonth : null;
  const pct = Math.min(100, ((projected ?? d.month.hours) / freeHours) * 100);
  const colour = pct >= 90 ? "#ff6b6b" : pct >= 70 ? "#ffd24a" : "#22c55e";
  const ePct = Math.min(100, (d.egressBytes / d.limits.egressBytes) * 100);
  // Bars are measured against the daily share of the free hours, so a quiet day looks quiet.
  const maxH = Math.max(freeHours / daysInMonth, ...d.days.map(x => x.hours));
  const fmtH = (h: number) => (h >= 10 ? Math.round(h).toString() : h.toFixed(1));
  return (
    <div className="rounded-lg p-3 flex items-start gap-3" style={{ background: "rgba(255,255,255,.025)", border: "1px solid rgba(255,255,255,.1)" }}>
      <Activity className="w-5 h-5 shrink-0" style={{ color: colour }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <strong className="text-sm text-white/85">Neon this month</strong>
          <span className="text-xs tabular-nums" style={{ color: colour }}>{fmtH(d.month.hours)} h awake of ~{freeHours} h free</span>
        </div>
        <div className="h-2 rounded-full mt-1.5 overflow-hidden" style={{ background: "rgba(255,255,255,.07)" }}>
          <div className="h-full rounded-full" style={{ width: `${Math.max(pct, 1.5)}%`, background: colour }} />
        </div>
        <p className="text-xs text-white/45 mt-1.5">
          {projected != null ? `On course for about ${Math.round(projected)} h by the end of the month. ` : "Tracking started recently; a projection appears after 3 days. "}
          Woken {d.month.wakes} time{d.month.wakes === 1 ? "" : "s"}. Free plan: {d.limits.computeHours} compute-hours ({freeHours} h at the smallest size, {d.limits.cu} CU).
        </p>
        {d.days.length > 1 && <div className="flex items-end gap-1 mt-2.5" style={{ height: 44 }} aria-label="Hours awake per day, last 14 days">
          {d.days.map(x => <div key={x.day} title={`${x.day}: ${fmtH(x.hours)} h, woken ${x.wakes}×`} className="flex-1"
            style={{ borderRadius: 2, height: `${Math.max(3, (x.hours / maxH) * 100)}%`, background: x.hours > freeHours / daysInMonth ? "#ffd24a" : "rgba(34,197,94,.7)" }} />)}
        </div>}
        {d.days.length > 1 && <p className="text-[11px] text-white/35 mt-1">Hours awake per day · gold = over the daily share (~{Math.round(freeHours / daysInMonth)} h)</p>}
        <div className="flex items-baseline justify-between gap-2 mt-3">
          <span className="text-xs text-white/60">Data sent back by Neon</span>
          <span className="text-xs tabular-nums text-white/70">{(d.egressBytes / 1024 ** 2).toFixed(d.egressBytes < 10 * 1024 ** 2 ? 1 : 0)} MB of 5 GB</span>
        </div>
        <div className="h-1.5 rounded-full mt-1 overflow-hidden" style={{ background: "rgba(255,255,255,.07)" }}>
          <div className="h-full rounded-full" style={{ width: `${Math.max(ePct, 1)}%`, background: ePct >= 80 ? "#ff6b6b" : "#5aa2ff" }} />
        </div>
        {d.clips && <div className="mt-3 pt-2.5 border-t border-white/10">
          <div className="flex items-baseline justify-between gap-2"><span className="text-xs text-white/60">Clips stored ({d.clips.clips})</span>
            <span className="text-xs tabular-nums text-white/70">{(d.clips.storageBytes / 1024 ** 3).toFixed(2)} GB of {(d.clips.caps.storageBytes / 1024 ** 3).toFixed(0)} GB cap</span></div>
          <div className="flex items-baseline justify-between gap-2 mt-1"><span className="text-xs text-white/60">Clips watched this month</span>
            <span className="text-xs tabular-nums text-white/70">{(d.clips.monthViewBytes / 1024 ** 3).toFixed(2)} GB of {(d.clips.caps.monthViewBytes / 1024 ** 3).toFixed(1)} GB cap</span></div>
          <p className="text-[11px] text-white/35 mt-1">Clips stop at these caps, so they always stay inside Neon's free 5 GB.</p>
        </div>}
        <p className="text-[11px] text-white/35 mt-1.5">Estimated from the server's own records. Neon's console has the exact figures.</p>
      </div>
    </div>
  );
}

/** Clips storage (23 Dec 2026): the one-off setup steps until Neon storage is connected. */
function ClipsSetupCard() {
  const q = useQuery({ queryKey: ["admin-clips-status"], queryFn: async () => {
    const r = await fetch("/api/clips/status", { credentials: "include" });
    return (r.ok ? r.json() : { available: false }) as Promise<{ available: boolean; needsSetup?: boolean }>;
  }, staleTime: 60_000 });
  if (!q.data?.needsSetup) return null;
  return (
    <div className="rounded-lg p-3" style={{ background: "rgba(255,210,74,.05)", border: "1px solid rgba(255,210,74,.3)" }}>
      <strong className="text-sm text-white/85">Clips storage: one-off setup</strong>
      <p className="text-xs text-white/55 mt-1">Clips are saved in Neon's object storage (5 GB free, separate from the database). TKDL caps itself at 3 GB stored and 1.5 GB watched a month, so it stays free.</p>
      <ol className="text-xs text-white/70 mt-2 space-y-1.5 list-decimal pl-4">
        <li>In the Neon console, open the TKDL project and find <b>Object storage</b> (Storage). Create a private bucket called <b>tkdl-clips</b>.</li>
        <li>Create a storage credential (access key) with read and write. Copy the <b>access key ID</b>, the <b>secret</b> (shown once) and the <b>S3 endpoint</b> for the branch.</li>
        <li>On Render, open the TKDL service › Environment and add: <code>CLIPS_S3_ENDPOINT</code>, <code>CLIPS_S3_ACCESS_KEY_ID</code>, <code>CLIPS_S3_SECRET_ACCESS_KEY</code>, <code>CLIPS_S3_BUCKET</code> = tkdl-clips and <code>CLIPS_S3_REGION</code> = eu-central-1 (Frankfurt). Save; Render restarts.</li>
        <li>Turn on the board camera in Practice and throw (or enter) a 180. The clip appears under More › Clips.</li>
      </ol>
    </div>
  );
}
