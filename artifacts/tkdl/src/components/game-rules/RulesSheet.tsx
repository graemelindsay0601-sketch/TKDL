// The "how this game works" card shown when a Boss Battle or Board Curse match starts, and again
// from the Rules button mid-match. Themed per game through --rs (accent) and --rs2 (glow).
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import "./rules-sheet.css";

export type RulesRow = { title: string; text: string; tone?: "good" | "bad" | "warn" };
export type RulesSection = { label: string; rows: RulesRow[] };

export function RulesSheet({ kicker, title, intro, art, sections, accent, glow, cta = "Let's go", onClose }: {
  kicker: string; title: string; intro?: string; art?: ReactNode; sections: RulesSection[];
  accent: string; glow?: string; cta?: string; onClose: () => void;
}) {
  // Portalled to <body> above everything (curse flashes included), so nothing lands on top of it.
  const sheet = (
    <div className="rs-back" role="dialog" aria-modal="true" aria-label={`${title}: rules`} onClick={onClose}>
      <div className="rs-card" style={{ ["--rs" as string]: accent, ["--rs2" as string]: glow ?? accent }} onClick={e => e.stopPropagation()}>
        <div className="rs-glow" />
        <button className="rs-x" onClick={onClose} aria-label="Close rules"><X size={18} /></button>
        <div className="rs-head">
          {art && <div className="rs-art">{art}</div>}
          <div className="rs-kick">{kicker}</div>
          <h2 className="rs-title">{title}</h2>
          {intro && <p className="rs-intro">{intro}</p>}
        </div>
        <div className="rs-body">
          {sections.filter(s => s.rows.length).map(s => (
            <section key={s.label} className="rs-sec">
              <div className="rs-label">{s.label}</div>
              {s.rows.map((r, i) => (
                <div key={i} className={`rs-row ${r.tone ?? ""}`}>
                  <i />
                  <div><b>{r.title}</b><span>{r.text}</span></div>
                </div>
              ))}
            </section>
          ))}
        </div>
        <button className="rs-go" onClick={onClose}>{cta}</button>
      </div>
    </div>
  );
  return typeof document === "undefined" ? sheet : createPortal(sheet, document.body);
}

/** Small pill that reopens the rules mid-match. */
export function RulesButton({ onClick, accent }: { onClick: () => void; accent?: string }) {
  // Font set inline: the scorers' own button styles would otherwise blow it up.
  return <button type="button" className="rs-pill" style={{ ...(accent ? { ["--rs" as string]: accent } : {}), font: "700 10px Oswald, sans-serif", letterSpacing: ".14em", lineHeight: 1.2 }} onClick={onClick}>Rules</button>;
}
