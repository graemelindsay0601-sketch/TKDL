import { Link } from "wouter";
import { useAuth } from "@/context/auth";
import { useFetch } from "@/hooks/use-fetch";

/** Cabinet | Classics: the one Achievements page, with the frozen original badges as its second tab. */
export function AchievementsSwitch({ on }: { on: "cabinet" | "classics" }) {
  const { user } = useAuth();
  const { data: gs } = useFetch<{ total?: number }>(on === "classics" && user?.playerId ? `/api/players/${user.playerId}/gamerscore` : null);
  const search = typeof window !== "undefined" ? window.location.search : "";
  const tab = (key: "cabinet" | "classics", label: string, href: string) => (
    <Link href={href + search} aria-current={on === key ? "page" : undefined}
      className="flex-1 text-center py-2.5 rounded-xl text-xs font-bold uppercase transition-all"
      style={{
        fontFamily: "Oswald, sans-serif", letterSpacing: "0.14em",
        background: on === key ? "linear-gradient(180deg, #ffe58a, #e0a800)" : "transparent",
        color: on === key ? "#1a1200" : "#cfcade",
        boxShadow: on === key ? "0 0 14px rgba(255,210,74,.35)" : undefined,
      }}>{label}</Link>
  );
  return (
    <div className="space-y-1.5" style={{ maxWidth: 520, margin: "0 auto 14px" }}>
      <div className="flex gap-1 p-1 rounded-2xl" style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)" }}>
        {tab("cabinet", "Cabinet", "/achievements")}
        {tab("classics", "Classics", "/achievements/classics")}
      </div>
      {on === "classics" && gs?.total ? (
        <div className="text-center text-[11px]" style={{ color: "#8b86a0" }}>Your classic score: <b style={{ color: "#ffe9a3" }}>{gs.total.toLocaleString("en-GB")}G</b>, kept as it was.</div>
      ) : null}
    </div>
  );
}
