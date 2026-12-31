import { test } from "node:test";
import assert from "node:assert/strict";
import { wrappedMore, type MoreInput } from "../wrapped-more.ts";

const at = (m: number, d = 5, y = 2026) => new Date(y, m, d, 12), S = (key: string, m: number, s180 = 0) => ({ gameTypeKey: key, darts: 30, score: 500, s180, checkoutAttempts: 0, checkoutHits: 0, won: null, createdAt: at(m) });
const base = (): MoreInput => ({ year: 2026, names: new Map([[1, "Graeme"], [2, "Sean"], [3, "Ryan"], [4, "Cavan"]]), departments: new Map([[1, 7], [2, 8]]), teams: [], teamNames: new Map(), doubles: [], shiftNames: new Map([[7, "Fresh"], [8, "Bakery"]]), shift: new Map(), seasons: [], tournaments: [], practice: new Map(), m501: new Map(), showdown: new Map() });
const T = (id: number, seasonId: number, players: number[]) => ({ id, seasonId, players, points: 0, wins: 0, losses: 0, isEliminated: false });

test("a year with nothing beyond singles gives no extra screens", () => { const r = wrappedMore(base()); assert.deepEqual(r.more, { doubles: null, shiftWars: null, tournaments: [], beyond: [] }); assert.equal(r.mine(1).doubles, null); });
test("doubles: people counted across partners, titles once a season closes, other years left out", () => {
  const d = base(); d.teams = [T(1, 10, [1, 2]), T(2, 10, [3, 4]), T(3, 11, [1, 3]), T(4, 11, [2, 4])]; d.teamNames = new Map([[1, "Graeme & Sean"], [2, "Ryan & Cavan"], [3, "Graeme & Ryan"], [4, "Sean & Cavan"]]);
  const m = (w: number, l: number, when: Date) => [{ teamId: w, opponentTeamIds: [l], won: true, stake: 1, playedAt: when, kind: "MATCH" as const, seasonId: 1 }, { teamId: l, opponentTeamIds: [w], won: false, stake: 1, playedAt: when, kind: "MATCH" as const, seasonId: 1 }];
  d.doubles = [...m(1, 2, at(9, 1)), ...m(1, 2, at(9, 2)), ...m(2, 1, at(9, 3)), ...m(3, 4, at(10, 1)), ...m(1, 2, at(9, 4)), ...m(1, 2, at(9, 6)), ...m(1, 2, at(9, 1, 2025))];
  d.seasons = [{ id: 10, league: "doubles", start: at(9), champion: "Graeme & Sean", active: false }, { id: 11, league: "doubles", start: at(10), champion: "Graeme & Ryan", active: true }];
  const r = wrappedMore(d), x = r.more.doubles!; assert.equal(x.matches, 6); assert.deepEqual(x.champions, [{ month: "October", name: "Graeme & Sean" }]);
  assert.deepEqual(x.top[0], { name: "Graeme", won: 5, lost: 1, titles: 1 }); assert.deepEqual(x.bestPair, { name: "Graeme & Sean", won: 4, lost: 1 }); assert.deepEqual(r.mine(1).doubles, { won: 5, lost: 1, titles: 1, partner: "Sean" });
});
test("shift wars, tournaments and the rest", () => {
  const d = base(), s = (won: boolean, m: number) => ({ won, stake: 1, playedAt: at(m), opponentTeamIds: [], kind: "MATCH" as const });
  d.shift = new Map([[7, [s(true, 1), s(false, 2)]], [8, [s(true, 2), s(true, 3), s(false, 1)]]]); d.seasons = [{ id: 1, league: "shift_wars", start: at(1), champion: "Fresh", active: false }];
  d.tournaments = [{ name: "Christmas Cup", champion: "Sean", championPlayers: [2], at: at(11) }, { name: "Old", champion: "Ryan", championPlayers: [3], at: at(1, 1, 2025) }];
  d.practice = new Map([[1, [S("a", 1, 1), S("b", 2), S("c", 3), S("d", 4)]], [2, [S("a", 1, 1), S("a", 2), S("a", 3), S("a", 4)]]]);
  const r = wrappedMore(d); assert.equal(r.more.shiftWars!.matches, 3); assert.deepEqual(r.more.shiftWars!.teams.map(t => [t.name, t.won, t.lost, t.titles]), [["Fresh", 1, 1, 1], ["Bakery", 2, 1, 0]]);
  assert.deepEqual(r.more.tournaments, [{ name: "Christmas Cup", champion: "Sean", month: "December" }]); assert.deepEqual(r.more.beyond.map(b => [b.key, b.name, b.detail]), [["practice", "Graeme & Sean", "4 games"], ["practice-180", "Graeme & Sean", "1 × 180"], ["variety", "Graeme", "4 different games"]]);
  assert.equal(r.mine(2).tournaments, 1); assert.deepEqual(r.mine(1).shift, { team: "Fresh", won: 1, lost: 1, titles: 1 });
});
