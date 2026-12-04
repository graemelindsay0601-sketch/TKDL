// Shadow evidence (experimental, behind the Shadow Testing Grounds flag): the player's own view of
// which confirmed Practice X01 games count, coach insights built only from those games, and their
// own controls to pause or reset. Nothing here feeds the Shadow bot yet.
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Layers, Pause, Play, RotateCcw } from "lucide-react";
import "./evidence-confirm.css";

type Insight = { id: string; title: string; detail: string; value: number; sampleSize: number; activities: number; confidence: string };
type Withheld = { id: string; title: string; reason: string; have?: { darts: number; activities: number }; need?: { darts: number; activities: number } };
type Session = { sessionId: number; playedAt: string; opponent: string; included: boolean; reason: string | null; darts: number };
type Coach = { insights: Insight[]; withheld: Withheld[] };
type Mine = {
  available: boolean; paused: boolean; totalSessions: number; sessions: Session[];
  summary: { activities: number; darts: number };
  coach: Coach;
  cricket?: { totalSessions: number; sessions: Session[]; summary: { activities: number; darts: number }; coach: Coach };
};

function CoachBlock({ coach }: { coach: Coach }) {
  const shortOf = coach.withheld.filter(w => w.need);
  return (
    <>
      {coach.insights.length ? coach.insights.map(i => (
        <div key={i.id} className="es-insight">
          <div><b>{i.title}</b><span className="es-conf">{i.confidence.toLowerCase()} confidence</span></div>
          <p>{i.detail}</p>
        </div>
      )) : null}
      {shortOf.length > 0 && (
        <p className="es-need">Still building: {shortOf.map(w => w.title.toLowerCase()).join(", ")}. {coach.insights.length ? "These need" : "Findings need"} at least {Math.min(...shortOf.map(w => w.need!.darts))} darts across {shortOf[0].need!.activities} confirmed games (you have {shortOf[0].have!.darts} across {shortOf[0].have!.activities}).</p>
      )}
      <p className="es-need">Not measured: {coach.withheld.filter(w => !w.need).map(w => w.title.toLowerCase()).join(", ")}. Your games don't record enough for these yet, so they aren't guessed.</p>
    </>
  );
}

const REASON: Record<string, string> = {
  PAUSED: "Paused", EXCLUDED: "Taken out after a review", DISPUTED: "Someone said “Not me”", NOT_CONFIRMED_BY_YOU: "Not confirmed",
  NOT_REPLAY_VALID: "Didn't pass the check", CHANGED_SINCE_VALIDATION: "Changed since it was checked",
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export const EVIDENCE_CHANGED = "tkdl-evidence-changed";

export function EvidenceSummary() {
  const [data, setData] = useState<Mine | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/practice/x01-evidence/me", { credentials: "include", cache: "no-store" }).then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.available) setData(d as Mine); }).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(EVIDENCE_CHANGED, load);
    return () => window.removeEventListener(EVIDENCE_CHANGED, load);
  }, [load]);

  const cricketGames = data?.cricket?.totalSessions ?? 0;
  if (!data || (!data.totalSessions && !cricketGames && !data.paused)) return null;

  const post = async (url: string, body: unknown, done: (j: any) => string) => {
    setBusy(true); setNote(null);
    try {
      const r = await fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => null);
      setNote(r.ok ? done(j) : j?.error ?? "That didn't work. Try again.");
      load(); window.dispatchEvent(new Event(EVIDENCE_CHANGED));
    } finally { setBusy(false); setConfirmReset(false); }
  };
  const games = [...data.sessions.map(s => ({ ...s, game: "X01" })), ...(data.cricket?.sessions ?? []).map(s => ({ ...s, game: "Cricket" }))]
    .sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  const used = games.filter(s => s.included).length;
  const total = data.totalSessions + cricketGames;
  const counted = data.summary.activities + (data.cricket?.summary.activities ?? 0);
  const darts = data.summary.darts + (data.cricket?.summary.darts ?? 0);

  return (
    <section className="ec-panel es-panel" aria-label="Your Shadow evidence">
      <button className="es-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="ec-head"><Layers size={15} /><b>Your Shadow evidence</b><em>Preview</em></span>
        <span className="es-sub">
          {data.paused ? "Paused · none of your Practice games are being used"
            : `${counted} game${counted === 1 ? "" : "s"} · ${darts.toLocaleString("en-GB")} darts counted`}
          <ChevronDown size={15} className={open ? "es-chev on" : "es-chev"} />
        </span>
      </button>

      {open && (
        <div className="es-body">
          <p className="ec-note">Only Practice X01 and Cricket games you confirmed with “That was me” count, and only your own darts. Nothing is used by the Shadow bot yet.</p>

          {data.totalSessions > 0 && <>
            <h4 className="es-h">X01 · what your darts show</h4>
            <CoachBlock coach={data.coach} />
          </>}
          {data.cricket && cricketGames > 0 && <>
            <h4 className="es-h">Cricket · what your darts show</h4>
            <CoachBlock coach={data.cricket.coach} />
          </>}

          <h4 className="es-h">Games · {used} of {total} counted</h4>
          <div className="es-list">
            {games.map(s => (
              <div key={s.sessionId} className="es-game">
                <span>{s.game} v {s.opponent} · {day(s.playedAt)}</span>
                <span className={s.included ? "ok" : ""}>{s.included ? `${s.darts} darts` : REASON[s.reason ?? ""] ?? "Not counted"}</span>
              </div>
            ))}
          </div>

          <div className="es-ctrls">
            <button disabled={busy} onClick={() => post("/api/practice/x01-evidence/preferences", { paused: !data.paused },
              j => j?.paused ? "Paused. Your Practice games won't be used or asked about." : "Back on. Games you'd confirmed count again.")}>
              {data.paused ? <><Play size={13} /> Use my Practice games</> : <><Pause size={13} /> Pause</>}
            </button>
            {!confirmReset
              ? <button className="warn" disabled={busy} onClick={() => setConfirmReset(true)}><RotateCcw size={13} /> Reset</button>
              : <button className="warn on" disabled={busy} onClick={() => post("/api/practice/x01-evidence/reset", { confirm: "RESET" },
                  j => `Done. Forgot ${j?.forgotten ?? 0} confirmation${j?.forgotten === 1 ? "" : "s"} and paused.`)}>Tap again to forget all your confirmations</button>}
          </div>
          <p className="es-fine">Reset forgets every “That was me” you've given and pauses. A “Not me” is kept, because it protects the other player.</p>
          {note && <p className="es-note" role="status">{note}</p>}
        </div>
      )}
    </section>
  );
}
