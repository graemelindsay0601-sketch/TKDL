// Tournaments (first release): types and requests. Admin-created, singles, knockout or groups then
// knockout; results kept in the tournament only. Behind the tournament_creator switch.

export type Format = "single_elimination" | "groups_then_knockout";
export type Settings = {
  groups?: number; qualifiersPerGroup?: number; legs?: number; bullUp?: boolean; seeding?: "elo" | "random" | "manual";
  nightsPerTie?: number; finalNights?: number; pairing?: "seeded" | "own"; trophyName?: string;
};
export type Night = { kind: "night" | "decider"; number: number; winner: string; legsA: number | null; legsB: number | null; bestOf: number | null; source: string; playedAt: string; gameKey?: string | null; gameName?: string | null;
  /** Sets play: legsA / legsB are sets won. */
  setsBestOf?: number | null; legsPerSet?: number | null };
export type Tournament = {
  id: string; name: string; description: string; format: Format; lifecycle: "draft" | "in_progress" | "completed" | "cancelled";
  gameTypeKey: string; gameName: string; engine: string | null; settings: Settings; championEntryId: string | null;
  /** The two players agree the game before each match or night. */
  playersChoice?: boolean;
  startsAt: string | null; endsAt: string | null; createdAt: string; entryCount?: number; championName?: string | null;
};
export type Entry = { id: string; playerId: number; name: string; seed: number | null; elo: number | null };
export type Fixture = {
  id: string; number: number; stage: "group" | "knockout"; groupKey: string | null; round: number | null;
  sideA: string | null; sideB: string | null; winner: string | null; status: "pending" | "ready" | "completed" | "bye" | "in_progress" | "cancelled";
  legsA: number | null; legsB: number | null; detail: string | null; source: "scorer" | "admin" | "players" | null; playedAt: string | null;
  next: { number: number; slot: "a" | "b" } | null;
  gameKey?: string | null; gameName?: string | null;
  setsBestOf?: number | null; legsPerSet?: number | null;
  /** Nights in this tie (1 = a single match). */
  nights: number;
  /** Ties over several nights: what's next and the nights played so far. legsA/legsB then count nights won. */
  /** deadRubber: the tie is decided but nights are left; they can be played for the stats only. */
  tie?: { next: "night" | "decider" | null; nextNight: number; played: Night[]; deadRubber?: boolean };
};
export type Trophy = { tournamentId: string; tournament: string; trophy: string; wonAt: string | null; runnerUp: string | null };
export type Standing = { entryId: string; played: number; won: number; lost: number; legsFor: number; legsAgainst: number; points: number };
export type ChoiceGame = { key: string; name: string; engine: string };
export type TournamentDetail = { tournament: Tournament; entries: Entry[]; fixtures: Fixture[]; groups: { key: string; standings: Standing[] }[]; canManage?: boolean; choiceGames?: ChoiceGame[] };
export const PLAYERS_CHOICE = "players_choice";
export type FormatOption = { key: string; name: string; engine: string; category: string; eligible: boolean; reasons: string[] };

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, credentials: "include", headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined, cache: "no-cache" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${r.status})`);
  return data as T;
}

/** A result typed in by hand. expectNight: the night on the form, so two people entering the same night can't fill two. */
type TypedResult = { detail?: string; setScores?: [number, number][]; setsBestOf?: number; legsPerSet?: number; winner: "a" | "b"; legsA?: number | null; legsB?: number | null; bestOf?: number; key: string; gameKey?: string | null;
  expectNight?: { kind: "night" | "decider"; number: number } | null };

export const api = {
  list: () => req<{ tournaments: Tournament[]; canManage?: boolean }>("GET", "/api/tournaments"),
  get: (id: string) => req<TournamentDetail>("GET", `/api/tournaments/${id}`),
  formats: () => req<{ formats: FormatOption[] }>("GET", "/api/admin/tournament-formats"),
  create: (body: { name: string; description?: string; gameTypeKey: string; format: Format; settings: Settings; playerIds: number[]; seedOrder?: number[] }) =>
    req<{ id: string }>("POST", "/api/admin/tournaments", body),
  setEntries: (id: string, playerIds: number[], seedOrder?: number[]) => req("PUT", `/api/admin/tournaments/${id}/entries`, { playerIds, seedOrder }),
  start: (id: string) => req("POST", `/api/admin/tournaments/${id}/start`),
  remove: (id: string) => req("DELETE", `/api/admin/tournaments/${id}`),
  trophies: (playerId: number) => req<{ trophies: Trophy[] }>("GET", `/api/players/${playerId}/tournament-trophies`),
  setGame: (id: string, gameTypeKey: string) => req("PUT", `/api/admin/tournaments/${id}/game`, { gameTypeKey }),
  result: (id: string, fixtureId: string, body: { winner: "a" | "b"; legsA?: number | null; legsB?: number | null; detail?: string; stats?: Record<string, unknown>; bestOf?: number; key: string; gameKey?: string | null; setsBestOf?: number; legsPerSet?: number }) =>
    req("POST", `/api/tournaments/${id}/fixtures/${fixtureId}/result`, body),
  adminResult: (id: string, fixtureId: string, body: TypedResult) =>
    req("POST", `/api/admin/tournaments/${id}/fixtures/${fixtureId}/result`, body),
  /** The same, from one of the two players in the match. */
  playerResult: (id: string, fixtureId: string, body: TypedResult) =>
    req("POST", `/api/tournaments/${id}/fixtures/${fixtureId}/player-result`, body),
  reset: (id: string, fixtureId: string) => req("POST", `/api/admin/tournaments/${id}/fixtures/${fixtureId}/reset`),
};

/** Is this player on either side of the match? */
export const isInMatch = (d: Pick<TournamentDetail, "entries">, f: Pick<Fixture, "sideA" | "sideB">, playerId: number | null | undefined) =>
  playerId != null && d.entries.some(e => e.playerId === playerId && (e.id === f.sideA || e.id === f.sideB));

/** "Night 2 of 4", "Deciding leg", or nothing for a single-night match. */
export function nightLabel(f: Pick<Fixture, "nights" | "tie">): string | null {
  if (f.nights <= 1 || !f.tie?.next) return null;
  return f.tie.next === "decider" ? "Deciding leg" : `Night ${f.tie.nextNight} of ${f.nights}`;
}
export const lengthLabel = (bestOf: number | null | undefined) => (!bestOf ? "" : bestOf === 1 ? "1 leg" : `first to ${(bestOf + 1) / 2}`);

export const newKey = () => `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const formatLabel = (t: Pick<Tournament, "format" | "settings">) =>
  t.format === "single_elimination" ? "Knockout"
    : `${t.settings.groups} group${t.settings.groups === 1 ? "" : "s"}, top ${t.settings.qualifiersPerGroup} through to a knockout`;

export function roundName(round: number, totalRounds: number): string {
  const left = totalRounds - round;
  if (left === 0) return "Final";
  if (left === 1) return "Semi-finals";
  if (left === 2) return "Quarter-finals";
  return `Last ${2 ** (left + 1)}`;
}

/** "3–1 legs", "2–1 in games · …" or nothing (one leg): legs for side a and b. */
/** "First to 3 sets, first to 3 legs per set" (both given as best of). */
export function setsLabel(setsBestOf: number, legsPerSet: number): string {
  const s = Math.ceil(setsBestOf / 2), l = Math.ceil(legsPerSet / 2);
  return `${s === 1 ? "One set" : `First to ${s} sets`}, ${l === 1 ? "1 leg" : `first to ${l} legs`} per set`;
}

export function legsFromDetail(detail: string | undefined, winnerIdx: 0 | 1): { legsA: number; legsB: number } {
  const m = detail ? /^(\d+)\s*[–-]\s*(\d+)/.exec(detail) : null;
  const w = m ? Number(m[1]) : 1, l = m ? Number(m[2]) : 0;
  return winnerIdx === 0 ? { legsA: w, legsB: l } : { legsA: l, legsB: w };
}
