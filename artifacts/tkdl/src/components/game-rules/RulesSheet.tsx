// The "how this game works" card shown when a Boss Battle or Board Curse match starts, and again
// from the Rules button mid-match. Themed per game through --rs (accent) and --rs2 (glow).
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import "./rules-sheet.css";

export type RulesRow = { title: string; text: string; tone?: "good" | "bad" | "warn" };
export type RulesSection = { label: string; rows: RulesRow[] };

export function RulesSheet({ kicker, title, intro, art, sections, accent, glow, cta = "Let's go", onClose, onCta }: {
  kicker: string; title: string; intro?: string; art?: ReactNode; sections: RulesSection[];
  accent: string; glow?: string; cta?: string; onClose: () => void;
  /** The main button does this instead of closing (the X still closes). */
  onCta?: () => void;
}) {
  // Portalled to <body> above everything (curse flashes included), so nothing lands on top of it.
  const sheet = (
    <div className="rsh-back" role="dialog" aria-modal="true" aria-label={`${title}: rules`} onClick={onClose}>
      <div className="rsh-card" style={{ ["--rs" as string]: accent, ["--rs2" as string]: glow ?? accent }} onClick={e => e.stopPropagation()}>
        <div className="rsh-glow" />
        <button className="rsh-x" onClick={onClose} aria-label="Close rules"><X size={18} /></button>
        <div className="rsh-head">
          {art && <div className="rsh-art">{art}</div>}
          <div className="rsh-kick">{kicker}</div>
          <h2 className="rsh-title">{title}</h2>
          {intro && <p className="rsh-intro">{intro}</p>}
        </div>
        <div className="rsh-body">
          {sections.filter(s => s.rows.length).map(s => (
            <section key={s.label} className="rsh-sec">
              <div className="rsh-label">{s.label}</div>
              {s.rows.map((r, i) => (
                <div key={i} className={`rsh-row ${r.tone ?? ""}`}>
                  <i />
                  <div><b>{r.title}</b><span>{r.text}</span></div>
                </div>
              ))}
            </section>
          ))}
        </div>
        <button className="rsh-go" onClick={onCta ?? onClose}>{cta}</button>
      </div>
    </div>
  );
  return typeof document === "undefined" ? sheet : createPortal(sheet, document.body);
}

/** Small pill that reopens the rules mid-match. */
export function RulesButton({ onClick, accent }: { onClick: () => void; accent?: string }) {
  // Font set inline: the scorers' own button styles would otherwise blow it up.
  return <button type="button" className="rsh-pill" style={{ ...(accent ? { ["--rs" as string]: accent } : {}), font: "700 10px Oswald, sans-serif", letterSpacing: ".14em", lineHeight: 1.2 }} onClick={onClick}>Rules</button>;
}
