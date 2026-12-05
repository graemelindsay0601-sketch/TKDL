/**
 * Path to live, stage 2 (pure, unit-tested): promotion readiness for one player's experimental X01 Shadow.
 *
 * Every validation gate in docs/shadow-bot/SB2.1B-X01-player-dna-plan.md is checked by actually testing
 * the profile builder against this player's own evidence, not by reading a flag:
 *   - deterministic: built twice from the same evidence in a different order, the profiles are identical;
 *   - only eligible human X01 evidence: copies of every game as BOT/NPC/SIMULATION/UNVERIFIED/Cricket
 *     are added and the profile must not change at all;
 *   - corrections and retractions: superseding each game removes exactly its darts and its watermark,
 *     and a corrected revision replaces the old one;
 *   - disputed/excluded/paused Practice sessions never appear in the evidence;
 *   - every coach finding carries its denominator and confidence, and everything else is withheld with a reason;
 *   - the fixed, documented corpus (PROMOTION_CORPUS) replays identically and is compared with today's Shadow.
 *     It plays the Shadow exactly as it would go live (live-switch.ts): measured scoring, the player's own finishing.
 * CI and Graeme's approval can't be checked per player: they're listed as MANUAL. Nothing here writes anything.
 */
import { isDeepStrictEqual } from "node:util";
import { buildX01PlayerProfile, type X01PlayerProfile } from "./x01-player-profile.ts";
import { adaptX01ProfileForShadowReplay, MIN_X01_REPLAY_ACTIVITIES, MIN_X01_REPLAY_DARTS } from "./x01-shadow-replay-adapter.ts";
import { buildCoachReport } from "./x01-coach-insights.ts";
import { runX01TestingComparison, X01_TESTING_TIERS, type X01TestingTier } from "./x01-testing-simulation.ts";
import type { ActivitySnapshot, Provenance } from "./observation-types.ts";
import type { ShadowDarts } from "../shared/darts-rules/shadow.ts";
import { liveProfile } from "./live-switch.ts";

/** The fixed test corpus. Changing it is a new version, so reports stay comparable. */
export const PROMOTION_CORPUS_VERSION = "v1";
export const PROMOTION_CORPUS: readonly { tier: X01TestingTier; matches: number; seed: string }[] = (["amateur", "club", "county", "pro"] as const)
  .map(tier => ({ tier, matches: 25, seed: `tkdl-promotion-corpus-${PROMOTION_CORPUS_VERSION}:${tier}` }));
/** Supersede checks are capped so a long history doesn't make the report slow; the newest games are used. */
export const MAX_CORRECTION_CHECKS = 20;

export type GateStatus = "PASS" | "FAIL" | "NOT_RUN" | "MANUAL";
export type Gate = { key: GateKey; label: string; status: GateStatus; detail: string };
export type GateKey = "EVIDENCE" | "DETERMINISTIC" | "ELIGIBLE_ONLY" | "CORRECTIONS" | "EXCLUSIONS" | "DENOMINATORS" | "CORPUS" | "CI" | "APPROVAL";
export type CorpusRow = { tier: X01TestingTier; matches: number;
  baseline: { winRate: number; threeDartAverage: number; dartsPerLeg: number };
  experimental: { winRate: number; threeDartAverage: number; dartsPerLeg: number } };
export type Readiness = { corpusVersion: string; overall: "READY_FOR_REVIEW" | "NOT_READY"; gates: Gate[]; corpus: CorpusRow[];
  profile: { dartCount: number; activityCount: number; replayDarts: number; replayActivities: number } };

const BAD_PROVENANCE: Provenance[] = ["BOT", "NPC", "SIMULATION", "REPLAY_GENERATED", "UNKNOWN"];
const owned = (s: readonly ActivitySnapshot[], playerId: number) => s.filter(a => a.ownerPlayerId === playerId);
const watermarkHas = (p: X01PlayerProfile, a: ActivitySnapshot) => p.evidence.sourceWatermark.some(w => w.namespace === a.namespace && w.sourceId === a.sourceId);

/** Copies of a game that must never count: the player re-labelled as not human, unverified, not X01. */
export function ineligibleCopies(a: ActivitySnapshot, playerId: number): ActivitySnapshot[] {
  const copy = (tag: string, change: (c: ActivitySnapshot) => void): ActivitySnapshot => {
    const c = structuredClone(a) as ActivitySnapshot;
    c.sourceId = `${a.sourceId}#readiness-${tag}`; c.aliases = [];
    change(c); return c;
  };
  return [
    ...BAD_PROVENANCE.map(p => copy(p.toLowerCase(), c => { for (const x of c.participants) if (x.playerId === playerId) x.provenance = p; })),
    copy("unverified", c => { c.verification = "UNVERIFIED"; }),
    copy("cricket", c => { c.gameFamily = "CRICKET"; }),
    copy("superseded", c => { c.status = "SUPERSEDED"; }),
  ];
}

export function readinessReport(input: {
  playerId: number;
  snapshots: readonly ActivitySnapshot[];
  /** Practice sessions that must not count (disputed, excluded, paused, not confirmed...), as evidence source ids. */
  withheldSourceIds: readonly string[];
  baselineProfile: ShadowDarts;
  generatedAt?: Date;
}): Readiness {
  const at = input.generatedAt ?? new Date(0);
  const build = (s: readonly ActivitySnapshot[]) => buildX01PlayerProfile(s, input.playerId, at);
  const mine = owned(input.snapshots, input.playerId);
  const profile = build(input.snapshots);
  const adapted = adaptX01ProfileForShadowReplay(profile);
  const gates: Gate[] = [];
  const gate = (key: GateKey, label: string, ok: boolean, detail: string) => gates.push({ key, label, status: ok ? "PASS" : "FAIL", detail });
  // A check with nothing to test isn't a pass.
  const notRun = (key: GateKey, label: string, detail: string) => gates.push({ key, label, status: "NOT_RUN", detail });
  const none = mine.length === 0;

  // 1. Enough independent, replay-safe evidence.
  const replayDarts = adapted.status === "READY" ? adapted.replayDarts : adapted.availableDarts;
  gate("EVIDENCE", "Enough replay-safe evidence", adapted.status === "READY",
    `${replayDarts} replay-safe darts across ${profile.scoring.replayActivityCount} game${profile.scoring.replayActivityCount === 1 ? "" : "s"} (needs ${MIN_X01_REPLAY_DARTS} across ${MIN_X01_REPLAY_ACTIVITIES}).`);

  // 2. Deterministic: same evidence, different order, identical profile.
  const reordered = build([...input.snapshots].reverse());
  if (none) notRun("DETERMINISTIC", "Same evidence gives the same profile", "Not run: no games to build from yet.");
  else gate("DETERMINISTIC", "Same evidence gives the same profile", isDeepStrictEqual(profile, reordered),
    isDeepStrictEqual(profile, reordered) ? `Built twice from ${mine.length} games in a different order: identical.` : "Building twice from the same evidence gave different profiles.");

  // 3. Only eligible human X01 darts: adding never-count copies of every game changes nothing.
  const copies = mine.flatMap(a => ineligibleCopies(a, input.playerId));
  const contaminated = build([...input.snapshots, ...copies]);
  const clean = isDeepStrictEqual(profile, contaminated);
  if (none) notRun("ELIGIBLE_ONLY", "Only eligible human X01 darts count", "Not run: no games to test with yet.");
  else gate("ELIGIBLE_ONLY", "Only eligible human X01 darts count", clean,
    clean ? `Added ${copies.length} copies of the player's games as bot, NPC, simulated, generated, unknown, unverified, Cricket and superseded: the profile didn't change.`
      : `Adding bot/NPC/unverified/non-X01 copies changed the profile (${profile.evidence.dartCount} → ${contaminated.evidence.dartCount} darts).`);

  // 4. Corrections and retractions: superseding a game removes exactly its darts; a corrected revision replaces the old one.
  const checks = [...mine].sort((a, b) => String(b.completedAt ?? b.occurredAt ?? "").localeCompare(String(a.completedAt ?? a.occurredAt ?? ""))).slice(0, MAX_CORRECTION_CHECKS);
  const failures: string[] = [];
  for (const a of checks) {
    const alone = build([a]).evidence.dartCount;
    const retracted = { ...structuredClone(a), sourceRevision: a.sourceRevision + 1, status: "SUPERSEDED" as const };
    const after = build([...input.snapshots, retracted]);
    if (after.evidence.dartCount !== profile.evidence.dartCount - alone || watermarkHas(after, a)) failures.push(`${a.sourceId} (retracted)`);
    if (a.observations.length > 1) {
      const corrected = { ...structuredClone(a), sourceRevision: a.sourceRevision + 1, observations: a.observations.slice(0, -1) };
      const fixed = build([...input.snapshots, corrected]);
      const stale = fixed.evidence.sourceWatermark.some(w => w.namespace === a.namespace && w.sourceId === a.sourceId && w.revision === a.sourceRevision);
      if (stale || fixed.evidence.dartCount > profile.evidence.dartCount) failures.push(`${a.sourceId} (corrected)`);
    }
  }
  if (none) notRun("CORRECTIONS", "Corrections and retractions remove stale evidence", "Not run: no games to retract yet.");
  else gate("CORRECTIONS", "Corrections and retractions remove stale evidence", failures.length === 0,
    failures.length ? `Stale evidence stayed in: ${failures.slice(0, 3).join(", ")}${failures.length > 3 ? ` and ${failures.length - 3} more` : ""}.`
      : `Retracted and corrected each of the ${checks.length} most recent games: old darts and revisions dropped out every time.`);

  // 5. Disputed, excluded, paused or unconfirmed Practice sessions never reach the evidence.
  const withheld = new Set(input.withheldSourceIds);
  const leaked = mine.filter(a => withheld.has(a.sourceId)).map(a => a.sourceId);
  gate("EXCLUSIONS", "Disputed and excluded games stay out", leaked.length === 0,
    leaked.length ? `${leaked.length} withheld session${leaked.length === 1 ? "" : "s"} reached the evidence: ${leaked.slice(0, 3).join(", ")}.`
      : `${withheld.size} Practice session${withheld.size === 1 ? "" : "s"} withheld (disputed, excluded, paused or unconfirmed); none reached the evidence.`);

  // 6. Every finding shows its denominator; everything else is withheld with a reason.
  const coach = buildCoachReport(profile);
  const bad = coach.insights.filter(i => !(i.sampleSize > 0 && i.activities > 0 && i.confidence && i.basis === "MEASURED")).length
    + coach.withheld.filter(w => !w.reason).length;
  gate("DENOMINATORS", "Every rate shows its sample size", bad === 0,
    bad ? `${bad} finding${bad === 1 ? "" : "s"} without a sample size or reason.`
      : `${coach.insights.length} finding${coach.insights.length === 1 ? "" : "s"} with sample size and confidence; ${coach.withheld.length} withheld with a reason.`);

  // 7. The fixed corpus replays identically, compared with today's Shadow.
  const corpus: CorpusRow[] = [];
  if (adapted.status === "READY") {
    let repeatable = true;
    for (const c of PROMOTION_CORPUS) {
      const asLive = liveProfile(input.baselineProfile, adapted.profile);
      const run = () => runX01TestingComparison({ baselineProfile: input.baselineProfile, experimentalProfile: asLive, skill: X01_TESTING_TIERS[c.tier], seed: c.seed, matches: c.matches });
      const first = run(), second = run();
      if (!isDeepStrictEqual(first, second)) repeatable = false;
      const pick = (r: typeof first.baseline) => ({ winRate: r.winRate, threeDartAverage: r.threeDartAverage, dartsPerLeg: r.dartsPerLeg });
      corpus.push({ tier: c.tier, matches: c.matches, baseline: pick(first.baseline), experimental: pick(first.experimental) });
    }
    gate("CORPUS", `Fixed test corpus (${PROMOTION_CORPUS_VERSION}) replays identically`, repeatable,
      repeatable ? `${PROMOTION_CORPUS.reduce((n, c) => n + c.matches, 0)} seeded matches against 4 opponent levels, run twice: identical. Compared with today's Shadow below.`
        : "Running the same seeded corpus twice gave different results.");
  } else {
    notRun("CORPUS", `Fixed test corpus (${PROMOTION_CORPUS_VERSION}) replays identically`, "Not run: needs enough replay-safe evidence first.");
  }

  gates.push({ key: "CI", label: "Typecheck, focused tests and full CI", status: "MANUAL", detail: "Run on every change to the code, not per player. Check main is green before switching anyone on." });
  gates.push({ key: "APPROVAL", label: "Your review and approval", status: "MANUAL", detail: "Look at the comparison, then switch this player on yourself (stage 3)." });

  const overall = gates.every(g => g.status === "PASS" || g.status === "MANUAL") ? "READY_FOR_REVIEW" : "NOT_READY";
  return { corpusVersion: PROMOTION_CORPUS_VERSION, overall, gates, corpus,
    profile: { dartCount: profile.evidence.dartCount, activityCount: profile.evidence.activityCount, replayDarts, replayActivities: profile.scoring.replayActivityCount } };
}
