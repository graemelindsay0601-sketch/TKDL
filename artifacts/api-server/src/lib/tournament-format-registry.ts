/**
 * Tournament eligibility is deliberately evidence-driven rather than inferred
 * from a game's label or the fact that GameScorer can render it.
 *
 * A game is selectable for a real tournament only when the scorer, winner
 * resolution, official result persistence, and spectator projection all have
 * verified adapters. New game engines therefore remain unavailable to
 * tournament creation until each integration is explicitly certified.
 */
export type TournamentFormatEvidence = {
  key: string;
  name: string;
  engine: string;
  category: string;
  enabled: boolean;
  /** The scorer emits a stable, validated result payload for this engine. */
  scorerResult: boolean;
  /** The result payload deterministically identifies one winning side. */
  winnerResolution: boolean;
  /** An existing official result writer can persist the result without a shadow ledger. */
  officialPersistence: boolean;
  /** A safe, read-only spectator projection can represent live and final state. */
  spectatorProjection: boolean;
};

export type TournamentFormatDecision = {
  eligible: boolean;
  reasons: string[];
};

export function assessTournamentFormat(
  evidence: TournamentFormatEvidence,
): TournamentFormatDecision {
  const reasons: string[] = [];
  if (!evidence.enabled) reasons.push("Game type is disabled");
  if (evidence.category !== "competitive") reasons.push("Only competitive game types can enter tournaments");
  if (!evidence.scorerResult) reasons.push("A verified scorer result contract is missing");
  if (!evidence.winnerResolution) reasons.push("A deterministic winner resolver is missing");
  if (!evidence.officialPersistence) reasons.push("An official result persistence adapter is missing");
  if (!evidence.spectatorProjection) reasons.push("A safe spectator projection is missing");

  return { eligible: reasons.length === 0, reasons };
}

/**
 * Preserve the configured game-type order while exposing only formats that
 * have passed every integration gate. Callers should retain the rejection
 * reasons for admin diagnostics rather than silently dropping unsupported
 * formats from the system's capability report.
 */
export function listTournamentFormats<T extends TournamentFormatEvidence>(
  gameTypes: readonly T[],
): Array<T & { tournamentEligible: true }> {
  return gameTypes
    .filter((gameType): gameType is T & { tournamentEligible?: never } =>
      assessTournamentFormat(gameType).eligible,
    )
    .map(gameType => ({ ...gameType, tournamentEligible: true as const }));
}
