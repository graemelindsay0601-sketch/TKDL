import test from "node:test";
import assert from "node:assert/strict";
import {
  assessTournamentFormat,
  listTournamentFormats,
  type TournamentFormatEvidence,
} from "../tournament-format-registry.ts";

const verified: TournamentFormatEvidence = {
  key: "x01",
  name: "501",
  engine: "X01",
  category: "competitive",
  enabled: true,
  scorerResult: true,
  winnerResolution: true,
  officialPersistence: true,
  spectatorProjection: true,
};

test("admits a format only when every competitive integration is verified", () => {
  assert.deepEqual(assessTournamentFormat(verified), { eligible: true, reasons: [] });
});

test("fails closed when any integration is missing", () => {
  for (const field of ["scorerResult", "winnerResolution", "officialPersistence", "spectatorProjection"] as const) {
    const result = assessTournamentFormat({ ...verified, [field]: false }, { requireSpectator: true });
    assert.equal(result.eligible, false, field);
    assert.ok(result.reasons.length > 0, field);
  }
});

test("rejects disabled, practice, and party game types", () => {
  assert.equal(assessTournamentFormat({ ...verified, enabled: false }).eligible, false);
  assert.equal(assessTournamentFormat({ ...verified, category: "practice" }).eligible, false);
  assert.equal(assessTournamentFormat({ ...verified, category: "party" }).eligible, false);
});

test("lists only fully verified formats and preserves their order", () => {
  const formats = listTournamentFormats([
    verified,
    { ...verified, key: "party", category: "party" },
    { ...verified, key: "cricket", engine: "Cricket" },
  ]);
  assert.deepEqual(formats.map(format => format.key), ["x01", "cricket"]);
  assert.ok(formats.every(format => format.tournamentEligible));
});

test("without spectator mode, a spectator projection isn't required; certified engines only", async () => {
  const { tournamentEvidenceFor } = await import("../tournament-format-registry.ts");
  assert.equal(assessTournamentFormat({ ...verified, spectatorProjection: false }).eligible, true);
  const g = (engine: string, category = "competitive") => tournamentEvidenceFor({ key: engine, name: engine, engine, category, enabled: true });
  assert.deepEqual(["X01", "Cricket", "Gauntlet", "Killer"].map(e => assessTournamentFormat(g(e)).eligible), [true, true, true, false]);
  assert.equal(assessTournamentFormat(g("X01", "practice")).eligible, false);
});
