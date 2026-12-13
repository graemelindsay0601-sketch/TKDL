/**
 * Game types are stored as codes (team_ffa_round_the_clock, multi_killer, x01_handicap, 301_double_out).
 * This turns one into words for cards and posters. Pure, shared by the server (poster text) and the app.
 */
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const words = (s: string) => s.replace(/_/g, " ").replace(/\bx01\b/gi, "X01").trim();

export function readableGameType(code: string | null | undefined): string {
  const raw = String(code ?? "").trim();
  if (!raw) return "";
  if (!/[_]/.test(raw) && /[A-Z]/.test(raw)) return raw; // already written for people ("Round the clock")
  const c = raw.toLowerCase();
  if (c === "multi_killer") return "Killer free-for-all";
  let m = /^killer_(\d+)player$/.exec(c);
  if (m) return `Killer (${m[1]} players)`;
  if (c === "x01_handicap") return "Handicap X01";
  m = /^team_ffa_(.+)$/.exec(c);
  if (m) return `${cap(words(m[1]))} free-for-all`;
  m = /^team_(.+?)(?:_doubles)?$/.exec(c);
  if (m) return `${cap(words(m[1]))}${c.endsWith("_doubles") ? " doubles" : ""} team match`;
  return cap(words(c));
}
