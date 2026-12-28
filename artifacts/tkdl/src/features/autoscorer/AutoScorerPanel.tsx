import { useState } from "react";
import { ChevronDown, Radio, Undo2 } from "lucide-react";
import { connect, disconnect, SOURCES, testBounce, testTakeout, testThrow, toDart, useAutoScorer, type BoardEvent } from "./feed";
import "./auto-scorer.css";

/**
 * The auto-scorer strip at the top of the X01 scorer (admin preview, "auto_scorers"): pick a board, see that it's
 * connected and what it last read. With the test board, buttons throw darts so the flow can be tried without one.
 */
export function AutoScorerPanel() {
  const s = useAutoScorer();
  const [open, setOpen] = useState(false);
  const info = SOURCES.find(x => x.id === s.source);
  return (
    <div className={`asc${s.connected ? " on" : ""}`}>
      <button type="button" className="asc-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <i className={`asc-dot${s.connected ? (s.boardReady ? " ok" : " wait") : ""}`} />
        <span className="asc-t">Auto-scorer</span>
        <span className="asc-s">{s.connected ? `${info?.name} · ${s.status}` : "Off"}</span>
        <ChevronDown size={14} className={open ? "up" : ""} />
      </button>
      {open && (
        <div className="asc-body">
          {!s.connected && <div className="asc-sources">
            {SOURCES.map(src => (
              <button key={src.id} type="button" className={s.source === src.id ? "sel" : ""} disabled={!src.ready}
                onClick={() => (s.source === src.id ? disconnect() : connect(src.id))}>
                <b>{src.name}</b><small>{s.source === src.id ? "Connected · tap to stop" : src.note}</small>
              </button>
            ))}
          </div>}
          {s.source === "test" && (
            <div className="asc-test">
              <div className="asc-row">
                <button type="button" onClick={() => testThrow({ segment: 20, multiplier: 3 })}>T20</button>
                <button type="button" onClick={() => testThrow({ segment: 16, multiplier: 2 })}>D16</button>
                <button type="button" onClick={() => testThrow("random")}>Random</button>
                <button type="button" onClick={testBounce}>Bounce</button>
                <button type="button" onClick={testTakeout} aria-label="Take darts out"><Undo2 size={13} />Out</button>
              </div>
            </div>
          )}
          {s.connected && (
            <div className="asc-foot">
              <div className="asc-log"><Radio size={12} />{s.log.filter(e => e.kind !== "status").slice(0, 5).map((e, i) => <span key={i}>{label(e)}</span>)}{!s.log.some(e => e.kind !== "status") && <em>Waiting for a dart</em>}</div>
              <button type="button" className="asc-stop" onClick={disconnect}>Stop</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function label(e: BoardEvent): string {
  if (e.kind === "dart") return toDart(e.segment, e.multiplier).label;
  if (e.kind === "takeout") return e.phase === "start" ? "Takeout" : "Clear";
  return e.text;
}
