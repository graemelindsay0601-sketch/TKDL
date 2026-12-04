import type { CSSProperties, ReactNode } from "react";
import "./editorial.css";

/**
 * Editorial page parts for Career screens (the Road Trips / Money Matches family): a photo hero with a serif
 * headline and a row of real figures, a strip for rules or a key fact, and section subheads. The photo is
 * decorative; every figure shown comes from the caller's data.
 */
export type EditorialStat = { label: string; value: ReactNode; sub?: ReactNode; tone?: "up" | "down" };

export function EditorialHero({ kicker, title, accentTitle, lede, stats = [], image = "/images/career-night-local.jpg", accent = "#e2bf63", children }: {
  kicker: ReactNode; title: ReactNode; accentTitle?: ReactNode; lede?: ReactNode; stats?: EditorialStat[]; image?: string; accent?: string; children?: ReactNode;
}) {
  return <header className="ed-hero" style={{ "--ed-accent": accent } as CSSProperties}>
    <img src={image} alt="" aria-hidden="true" />
    <div className="ed-hero__copy">
      <p className="ed-kicker"><i />{kicker}</p>
      <h1>{title}{accentTitle && <><br /><em>{accentTitle}</em></>}</h1>
      {lede && <p className="ed-hero__lede">{lede}</p>}
      {stats.length > 0 && <dl className="ed-hero__stats">
        {stats.map(s => <div key={s.label}><dt>{s.label}</dt><dd data-tone={s.tone}>{s.value}</dd>{s.sub && <small>{s.sub}</small>}</div>)}
      </dl>}
      {children}
    </div>
  </header>;
}

export function EditorialStrip({ icon, label, title, children, aside }: { icon: ReactNode; label: string; title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return <div className="ed-strip">
    <span className="ed-strip__mark" aria-hidden="true">{icon}</span>
    <span className="ed-strip__copy"><small>{label}</small><b>{title}</b>{children && <span>{children}</span>}</span>
    {aside}
  </div>;
}

export function EditorialHead({ icon, label, title, children }: { icon?: ReactNode; label: string; title: ReactNode; children?: ReactNode }) {
  return <div className="ed-head"><p className="ed-kicker">{icon}{label}</p><h2>{title}</h2>{children && <span>{children}</span>}</div>;
}
