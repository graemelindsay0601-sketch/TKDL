// Shadow evidence (experimental, behind the Shadow Testing Grounds flag): after a two-player X01
// Practice game, each player can confirm from their own account that they really played it. That
// confirmation is what lets Shadow trust the darts later. Nothing is used for Shadow yet.
import { useEffect, useState } from "react";
import { Check, ShieldCheck, X } from "lucide-react";
import "./evidence-confirm.css";

type Pending = { sessionId: number; game: string; playedAt: string; players: [string, string]; you: 0 | 1; winner: number | null;
  score: [number, number] | null; unit: string; submittedByYou: boolean };

export function EvidenceConfirm() {
  const [items, setItems] = useState<Pending[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [done, setDone] = useState<Record<number, "CONFIRMED" | "DISPUTED">>({});
  useEffect(() => {
    fetch("/api/practice/x01-evidence/pending", { credentials: "include" }).then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.available) setItems(d.pending ?? []); }).catch(() => {});
  }, []);
  if (!items.length) return null;
  const answer = async (id: number, response: "CONFIRMED" | "DISPUTED") => {
    setBusy(id);
    try {
      const r = await fetch(`/api/practice/x01-evidence/${id}/respond`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ response }) });
      if (r.ok || r.status === 409) { setDone(d => ({ ...d, [id]: response })); window.dispatchEvent(new Event("tkdl-evidence-changed")); }
    } finally { setBusy(null); }
  };
  return (
    <section className="ec-panel" aria-label="Confirm your games">
      <div className="ec-head"><ShieldCheck size={15} /><b>Did you play these?</b><em>Preview</em></div>
      <p className="ec-note">Confirming your own games lets Shadow learn from real darts later. Only you can answer for yourself.</p>
      {items.map(it => {
        const them = it.players[it.you === 0 ? 1 : 0];
        const won = it.winner === it.you;
        const res = done[it.sessionId];
        return (
          <div key={it.sessionId} className={`ec-row${res ? ` ${res.toLowerCase()}` : ""}`}>
            <div className="ec-what">
              <b>{it.players[0]} v {it.players[1]}</b>
              <small>{it.game} · {new Date(it.playedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                {it.winner === null ? "" : ` · ${won ? "you won" : `${them} won`}`}{it.score ? ` ${Math.max(...it.score)}–${Math.min(...it.score)} ${it.unit}` : ""}{it.submittedByYou ? " · saved on your account" : ""}</small>
            </div>
            {res ? <span className="ec-done">{res === "CONFIRMED" ? <><Check size={13} /> Confirmed</> : <><X size={13} /> Not me</>}</span> : (
              <div className="ec-btns">
                <button className="yes" disabled={busy === it.sessionId} onClick={() => answer(it.sessionId, "CONFIRMED")}><Check size={13} /> That was me</button>
                <button className="no" disabled={busy === it.sessionId} onClick={() => answer(it.sessionId, "DISPUTED")}><X size={13} /> Not me</button>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
