// "What happened": a small link from any match row to its full match page (report, stats, legs).
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { matchCentreHref } from "@/lib/match-link";

export function MatchLink({ id, label = "Match" }: { id: number; label?: string }) {
  const href = matchCentreHref(id);
  if (!href) return null;
  return (
    <Link href={href} aria-label="See what happened in this match"
      className="inline-flex items-center gap-0.5 shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider hover:brightness-125"
      style={{ fontFamily: "Oswald, sans-serif", color: "#e9e4ff", background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.14)" }}>
      {label}<ChevronRight size={12} />
    </Link>
  );
}
