// Career achievements: read the save's own record and work the achievements out (rules.ts). Read-only.
import { sql } from "drizzle-orm";
import type { CareerDatabase } from "../database.ts";
import { lockRoot, type CareerActor } from "../world/service.ts";
import { careerAchievements, type AchInput } from "./rules.ts";

export function createCareerAchievementsService(database: CareerDatabase) {
  return {
    async read(actor: CareerActor, saveId: string) {
      return database.transaction(async tx => {
        const root = await lockRoot(tx, actor, saveId, false) as { id: string; current_season: number };
        const rows = async (q: ReturnType<typeof sql>) => (await tx.execute(q)).rows as Record<string, unknown>[];
        const home = String((await rows(sql`SELECT home_locality FROM career_profiles WHERE career_save_id = ${saveId}`))[0]?.home_locality ?? "");
        const results = (await rows(sql`SELECT r.season, r.definition_key, r.finishing_position, r.stage_reached, r.is_champion, r.wins, r.legs_for,
            r.legs_against, i.circuit, i.classification, i.country, i.locality_key,
            COALESCE(i.snapshot->'presentation'->>'tier', 'STANDARD') AS tier
          FROM career_event_results r JOIN career_event_instances i ON i.career_save_id = r.career_save_id AND i.id = r.event_id
          WHERE r.career_save_id = ${saveId} AND r.participant_key = 'HUMAN'`)).map(x => ({
            season: Number(x.season), definitionKey: String(x.definition_key), circuit: String(x.circuit), classification: String(x.classification), tier: String(x.tier),
            position: Number(x.finishing_position), stage: String(x.stage_reached ?? ""), champion: x.is_champion === true, wins: Number(x.wins ?? 0),
            legsFor: Number(x.legs_for ?? 0), legsAgainst: Number(x.legs_against ?? 0), country: x.country ? String(x.country) : null,
            home: !!home && String(x.locality_key ?? "") === home }));
        const milestones = (await rows(sql`SELECT kind, season FROM career_sporting_milestones WHERE career_save_id = ${saveId} AND participant_key = 'HUMAN'`))
          .map(x => ({ kind: String(x.kind), season: Number(x.season) }));
        const best = (await rows(sql`SELECT MIN(career_high_position)::int AS p FROM career_ranking_participants
          WHERE career_save_id = ${saveId} AND participant_key = 'HUMAN' AND list_key = 'pro-world'`))[0]?.p;
        const prize = Number((await rows(sql`SELECT COALESCE(SUM(amount_pence), 0)::bigint AS p FROM career_finance_entries
          WHERE career_save_id = ${saveId} AND category = 'PRIZE' AND amount_pence > 0`))[0]?.p ?? 0);
        const matches = (await rows(sql`SELECT i.season, m.best_of, m.winner_key, m.a_key, m.legs_a, m.legs_b FROM career_tournament_matches m
          JOIN career_event_instances i ON i.career_save_id = m.career_save_id AND i.id = m.event_id
          WHERE m.career_save_id = ${saveId} AND m.status = 'COMPLETED' AND (m.a_key = 'HUMAN' OR m.b_key = 'HUMAN')`)).map(x => {
            const a = x.a_key === "HUMAN", la = Number(x.legs_a ?? 0), lb = Number(x.legs_b ?? 0);
            return { season: Number(x.season), won: x.winner_key === "HUMAN", legsFor: a ? la : lb, legsAgainst: a ? lb : la, bestOf: Number(x.best_of ?? 1) };
          });
        const input: AchInput = { results, milestones, bestRank: best == null ? null : Number(best), prizePence: prize,
          seasonsPlayed: new Set(results.map(x => x.season)).size, matches };
        const groups = careerAchievements(input);
        const all = groups.flatMap(g => g.items);
        return { groups, earned: all.filter(i => i.earned).length, total: all.length };
      });
    },
  };
}
