/**
 * Wrapped beyond singles (Graeme, 30 Dec 2026): Doubles, Shift Wars, tournaments, Practice, Master-501 and Showdown. Pure.
 * The results come from the achievements loader, which already knows every kind of team match (head to head, combined
 * and multi-team), so the two can't disagree. Every other mode comes
 * from the game log (game-log.ts).
 */
import type { DoublesResult, DoublesTeam, PracticeSession, M501Run, ShiftResult, ShowdownMonth } from "./achievements-v2/areas.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Matches together before a pair can be the best one. */
export const MIN_PAIR = 5;
type Season = { league: "doubles" | "shift_wars"; start: Date; champion: string | null; active: boolean; id: number };
export type MoreInput = {
  year: number; names: Map<number, string>; departments: Map<number, number | null>;
  teams: DoublesTeam[]; teamNames: Map<number, string>; doubles: DoublesResult[];
  shiftNames: Map<number, string>; shift: Map<number, ShiftResult[]>; seasons: Season[];
  tournaments: { name: string; champion: string | null; championPlayers: number[]; at: Date }[];
  practice: Map<number, PracticeSession[]>; m501: Map<number, M501Run[]>; showdown: Map<number, ShowdownMonth[]>;
  /** This year's games in the other modes: who, which mode, how many, how many won. */
  modes?: { playerId: number; source: string; played: number; won: number }[];
};
export type Record2 = { won: number; lost: number };
export type MineMore = { doubles: (Record2 & { titles: number; partner: string | null }) | null; shift: (Record2 & { team: string; titles: number }) | null; tournaments: number; m501Wins: number; practiceGames: number; showdownWins: number };

/** Months won, in order, with anyone level at the top sharing it. */
const tally = (l: { name: string }[]) => { const m = new Map<string, number>(); for (const x of l) m.set(x.name, (m.get(x.name) ?? 0) + 1); return [...m].map(([name, titles]) => ({ name, titles })).sort((a, b) => b.titles - a.titles || a.name.localeCompare(b.name)); };

export function wrappedMore(d: MoreInput) {
  const inYear = (x: Date | null | undefined) => !!x && x.getFullYear() === d.year, name = (id: number) => d.names.get(id) ?? "?";
  const champs = (league: Season["league"]) => d.seasons.filter(s => s.league === league && !s.active && s.champion && inYear(s.start)).sort((a, b) => a.start.getTime() - b.start.getTime()).map(s => ({ month: MONTHS[s.start.getMonth()], name: s.champion!, id: s.id }));

  // ── Doubles: a pair changes every month, so people are counted by name and pairs by who was in them ──
  const team = new Map(d.teams.map(t => [t.id, t])), dbl = d.doubles.filter(r => inYear(r.playedAt)), dChamps = champs("doubles");
  const person = new Map<number, Record2>(), pairs = new Map<string, Record2 & { players: number[] }>(), withWho = new Map<number, Map<number, number>>();
  for (const r of dbl) { const t = team.get(r.teamId); if (!t) continue; const k = r.won ? "won" : "lost" as const;
    for (const p of t.players) { const x = person.get(p) ?? { won: 0, lost: 0 }; x[k]++; person.set(p, x);
      if (r.won) for (const o of t.players) if (o !== p) { const w = withWho.get(p) ?? new Map<number, number>(); w.set(o, (w.get(o) ?? 0) + 1); withWho.set(p, w); } }
    const key = [...t.players].sort((a, b) => a - b).join("-"), pr = pairs.get(key) ?? { won: 0, lost: 0, players: t.players }; pr[k]++; pairs.set(key, pr); }
  const dTitles = new Map<number, number>();
  for (const c of dChamps) { const t = d.teams.find(x => x.seasonId === c.id && d.teamNames.get(x.id) === c.name); for (const p of t?.players ?? []) dTitles.set(p, (dTitles.get(p) ?? 0) + 1); }
  const rate = (r: Record2) => r.won / Math.max(1, r.won + r.lost), byWins = <T extends Record2>(a: T, b: T) => b.won - a.won || rate(b) - rate(a);
  const top = [...person].map(([id, r]) => ({ name: name(id), ...r, titles: dTitles.get(id) ?? 0 })).sort(byWins);
  const best = [...pairs.values()].filter(p => p.won + p.lost >= MIN_PAIR && p.won > 0).sort((a, b) => rate(b) - rate(a) || b.won - a.won)[0];
  // Every match is there once for each side in it: a head to head has two, a combined one has a solo side, a multi-team one a winner.
  const count = (l: { kind: string; won: boolean; opponentTeamIds: number[] }[]) => l.filter(r => (r.kind === "COMBINED_SOLO" || r.kind === "MULTI" || r.kind === "MATCH") && (r.kind === "COMBINED_SOLO" || r.won)).length;
  const doubles = dbl.length ? { matches: count(dbl), champions: dChamps.map(({ month, name }) => ({ month, name })), top: top.slice(0, 5), bestPair: best ? { name: best.players.map(name).join(" & "), won: best.won, lost: best.lost } : null } : null;

  // ── Shift Wars: departments ──
  const sChamps = champs("shift_wars"), sTitles = tally(sChamps);
  // Shift Wars marks both sides of a combined match the same way, so those are told apart by when they were played.
  const countShift = (l: ShiftResult[]) => count(l.filter(r => r.kind !== "COMBINED")) + new Set(l.filter(r => r.kind === "COMBINED").map(r => r.playedAt.getTime())).size;
  const depts = [...d.shift].map(([id, rs]) => { const l = rs.filter(r => inYear(r.playedAt)), n = d.shiftNames.get(id) ?? "?"; return { id, name: n, won: l.filter(r => r.won).length, lost: l.filter(r => !r.won).length, titles: sTitles.find(t => t.name === n)?.titles ?? 0 }; }).filter(t => t.won + t.lost > 0).sort((a, b) => b.titles - a.titles || byWins(a, b));
  const shiftWars = depts.length ? { matches: countShift([...d.shift.values()].flat().filter(r => inYear(r.playedAt))), champions: sChamps.map(({ month, name }) => ({ month, name })), teams: depts.map(({ name, won, lost, titles }) => ({ name, won, lost, titles })) } : null;

  // ── Everything else ──
  const cups = d.tournaments.filter(t => t.champion && inYear(t.at)).sort((a, b) => b.at.getTime() - a.at.getTime());
  const beyond: { key: string; label: string; name: string; detail: string }[] = [];
  const most = (key: string, label: string, l: { id: number; n: number }[], text: (n: number) => string, min = 1) => { const m = Math.max(0, ...l.map(x => x.n)); if (m < min) return; const who = l.filter(x => x.n === m); if (who.length <= 3) beyond.push({ key, label, name: who.map(x => name(x.id)).join(" & "), detail: text(m) }); };
  const practice = [...d.practice].map(([id, l]) => ({ id, l: l.filter(s => inYear(s.createdAt)) }));
  most("practice", "Most practice games", practice.map(p => ({ id: p.id, n: p.l.length })), n => `${n} games`, 3);
  most("practice-180", "Most practice 180s", practice.map(p => ({ id: p.id, n: p.l.reduce((a, s) => a + s.s180, 0) })), n => `${n} × 180`);
  most("variety", "Tried the most games", practice.map(p => ({ id: p.id, n: new Set(p.l.map(s => s.gameTypeKey)).size })), n => `${n} different games`, 4);
  const runs = [...d.m501].map(([id, l]) => ({ id, n: l.filter(r => r.result === "win" && inYear(r.completedAt)).length }));
  most("m501", "Master-501", runs, n => `${n} ${n === 1 ? "match" : "matches"} won`);
  const sd = [...d.showdown].map(([id, l]) => ({ id, n: l.filter(m => inYear(m.finishedAt ?? m.lastGameAt)).reduce((a, m) => a + m.myWins, 0) }));
  most("showdown", "Showdown", sd, n => `${n} ${n === 1 ? "game" : "games"} won`);
  const mode = (source: string, label: string, by: "won" | "played", text: (n: number) => string) => most(source, label, (d.modes ?? []).filter(m => m.source === source).map(m => ({ id: m.playerId, n: m[by] })), text);
  mode("boss_battle", "Boss Battle", "won", n => `${n} boss${n === 1 ? "" : "es"} beaten`);
  mode("board_curse", "Board Curse", "won", n => `${n} curse${n === 1 ? "" : "s"} beaten`);
  mode("card_clash", "Card Clash", "won", n => `${n} ${n === 1 ? "win" : "wins"}`);
  mode("career", "Career", "played", n => `${n} ${n === 1 ? "game" : "games"} played`);
  mode("online", "Online", "won", n => `${n} ${n === 1 ? "win" : "wins"}`);

  const mine = (id: number): MineMore => {
    const r = person.get(id), dept = d.departments.get(id) ?? null, dep = depts.find(x => x.id === dept), partner = [...(withWho.get(id) ?? [])].sort((a, b) => b[1] - a[1])[0];
    return { doubles: r ? { ...r, titles: dTitles.get(id) ?? 0, partner: partner ? name(partner[0]) : null } : null, shift: dep ? { team: dep.name, won: dep.won, lost: dep.lost, titles: dep.titles } : null,
      tournaments: cups.filter(c => c.championPlayers.includes(id)).length, m501Wins: runs.find(x => x.id === id)?.n ?? 0, practiceGames: practice.find(x => x.id === id)?.l.length ?? 0, showdownWins: sd.find(x => x.id === id)?.n ?? 0 };
  };
  return { more: { doubles, shiftWars, tournaments: cups.slice(0, 5).map(c => ({ name: c.name, champion: c.champion!, month: MONTHS[c.at.getMonth()] })), beyond }, mine };
}
