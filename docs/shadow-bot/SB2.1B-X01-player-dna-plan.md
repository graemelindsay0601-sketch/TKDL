# SB2.1B — X01 Shadow Player foundation plan

**Status:** experimental design checkpoint on `experiment/shadow-player-x01-foundation`.
**Production status:** no deployment, migration, profile replacement, or live-user change.
**Baseline:** existing Shadow Bot remains the reference implementation until the experimental model passes validation and is explicitly approved.

## Decision

Build X01 first. Cricket and every other game mode remain out of the model until that mode has its own reliable, attributable, correction-aware event capture. A game-mode label or final result is not evidence of individual darts.

## What exists today

SB2.1A provides an internal canonical evidence ledger and a Career live X01 adapter. Its strengths are stable source identity, source revisions, append-only correction audit, active projections, participant provenance, and explicit training eligibility. Career live darts are server-validated, self-reported human hits; generated NPC darts are retained for match context but excluded from human training.

The ledger is not yet a complete X01 player history. In particular, ordinary Practice, League, Tour and Master 501 data have different capture fidelity and identity/correction constraints. Existing Shadow profile endpoints still use their legacy data paths. The new model must not silently combine those sources or claim full coverage.

## Model boundaries

The experimental X01 Player DNA read model will be a versioned, reproducible projection over eligible canonical observations, not a second source of truth.

Each profile must carry:
- player ID and model/schema version;
- generation timestamp and source coverage by source family;
- eligible dart count and distinct activity count;
- evidence quality and provenance summary;
- separate measured values, estimates, and unavailable/unknown values;
- explicit sample sizes beside rates;
- a deterministic evidence watermark / revision set so a profile can be reproduced.

Never infer:
- intended target from the physical segment hit;
- aim accuracy from hit distribution;
- pressure behaviour from ordinary scoring without a validated pressure context;
- checkout attempts from an aggregate visit/result;
- a player's real skill from generated Shadow/NPC darts;
- Cricket or other game knowledge from X01 evidence.

## Initial X01 dimensions

1. **Scoring outcomes:** physical segment/multiplier distribution, scoring average only where the source provides sufficient sequential state to derive it safely, and observed miss frequency.
2. **Finishing outcomes:** attempted-double counts and hits only when the source phase/state establishes a genuine double attempt. Preserve measured zero rates. Show uncertainty/sample count; do not label a lightly sampled double as a weakness.
3. **Consistency:** variation across comparable, independently identified activities, only after session boundaries and scoring semantics are verified.
4. **Pressure:** withheld until the source explicitly establishes the opponent's checkout/pressure state for each relevant dart. Career evidence will be checked for this before exposing a pressure metric.
5. **Preferred routes / target tendencies:** withheld unless explicit target-selection input is captured. Physical hits alone cannot establish preference.

Skill fallback is permitted only for simulation when no measured checkout sample exists. It must be labelled as an estimate, use the measured player skill band/average, and never be written back as player evidence.

## Delivery sequence

### B — source and eligibility audit
- Verify the exact X01 observation shape, migration/schema, source revision and active-row semantics.
- Inventory each candidate source (Career live, Practice X01, League, Tour, Master 501).
- For each source, record attribution, event ordering, rules/format, undo/correction semantics, opponent provenance and whether a legal sequential replay can be reconstructed.
- Mark each source as eligible, aggregate-only, pending adapter, or excluded. Do not backfill until a source-specific identity and correction contract is proven.

### C — pure profile projection
- Implement a pure, deterministic X01 profile builder from canonical eligible observations.
- Keep database loading separate from calculation.
- Include evidence counts, confidence/sample metadata, source coverage and unknown fields in the output contract.
- Add fixtures for real-world edge cases: zero hits, sparse doubles, bust rollback, multiple legs/sets, corrections/retractions, two-human attribution, NPC exclusion, and missing/ambiguous context.

### D — Shadow simulation adapter
- Adapt the existing Shadow simulator to consume the experimental profile behind a feature flag in test-only paths.
- Preserve the existing Shadow profile and simulator as the baseline.
- Keep all random behaviour seedable for repeatable comparisons.
- Never let generated simulation output re-enter the evidence ledger.

### E — coach and learning controls
- Add coach insights only when a profile dimension meets explicit evidence thresholds.
- Provide user-facing visibility into source coverage, measured vs estimated values, and opt-out/reset controls before enabling long-term learning.
- Define retention/deletion behaviour before exposing raw activity evidence or Replay.

## Validation gates

No promotion to live use until all of the following are true:
- profile output is deterministic for the same active evidence/revisions;
- corrections and retractions remove stale evidence from the active profile without erasing audit history;
- only eligible human X01 observations contribute;
- generated/NPC/BOT/unverified/aggregate-only and unsupported-mode evidence contributes zero player darts;
- all displayed rates include denominators and suppress unsupported conclusions;
- seeded simulations are repeatable and compared against baseline across a fixed, documented test corpus;
- typecheck and focused tests pass, followed by the full relevant CI suite;
- the user has reviewed the test deployment and explicitly approved promotion.

## Non-goals for this checkpoint

- No Cricket tactics or Cricket Shadow behaviour.
- No changes to the live Shadow UI, unlocks, leaderboards, achievements, or profile endpoint.
- No production database writes, historical backfill, user-facing data collection, or deployment.
- No automatic promotion/merge to `main`.


### Replay eligibility threshold (experimental)

The current Shadow replay adapter requires **at least 100 replay-safe scoring darts across at least 3 distinct activities**. Both conditions must be met; a single long match cannot unlock replay by itself. The activity count is computed from the same replay-safe dart subset after excluding every dart in a bust visit, every dart in a checkout visit (including setup darts before the finishing double), and unopened darts. This is a conservative initial gate, not a claim that 100 darts or 3 activities guarantees a statistically representative lifetime profile. The threshold must be reviewed against source coverage and confidence before any live promotion.


## Testing Grounds implementation checkpoint (2026-12-02)

The draft admin Testing Grounds now includes an isolated, read-only X01 comparison path:

- The baseline is built with the existing `shadow-profile` / `shadow-profile-db` loader and continues to use the existing `planShadowX01Visit` planner. Its thin-profile fallback mirrors the current player Shadow route.
- The experimental side uses only the canonical evidence profile and `adaptX01ProfileForShadowReplay`; it remains unavailable until at least 100 replay-safe scoring darts across at least 3 independent activities are present.
- Both sides play seeded 501 double-out best-of-seven matches against the same selected skill-tier bot opponent. The opponent random stream is paired across the A/B runs.
- Available tiers: beginner, amateur, club, county, pro and elite. Match batch is bounded to 1–100 by the API; the admin UI offers 5, 10, 25 or 50.
- The baseline deliberately uses the existing legacy Shadow profile loader unchanged. That source currently combines its legacy practice and league dart logs without the new canonical X01-only eligibility contract; the experimental side is X01-only. Treat results as a controlled profile/engine comparison, not as a perfectly matched evidence-source experiment. This limitation is surfaced in the admin UI.
- The endpoint is behind the existing admin-session middleware and the Testing Grounds preview flag. It returns `Cache-Control: no-store` and does not write simulated darts, match results, achievements or practice sessions.
- Simulation output is labelled as controlled test data. Experimental checkout behaviour remains the explicit skill-tier fallback because canonical checkout evidence is not yet measured.

This is not a promotion gate by itself. The comparison runner and UI still require repository typecheck, focused API tests, full CI, and an admin review before the draft PR can be considered ready.


## Practice X01 quarantine checkpoint (2026-12-03)

Stage 1 of the handover: a safe server-side validation workflow for Practice X01 candidates, kept apart from Shadow.

- **Where results go:** `shadow_practice_x01_quarantine` only (created on first use). Nothing writes to `shadow_activities`, `shadow_observations` or any live Shadow table, and nothing reads the quarantine for training or profiles.
- **What is checked** (`assessPracticeX01Session`, pure and unit tested):
  - the candidate exists and both Practice players are present and different (bot matches and same-player sessions are rejected before replay);
  - the full stream replays as a legal, completed match under the canonical X01 rules (`replayPracticeX01Candidate`);
  - the replay winner equals the winner saved on the session; a disagreement rejects the candidate.
  - Per-player dart counts that differ from the saved summary are kept as **warnings**, not rejections, because those counts come from the scorer's own stats.
- **Trust level recorded:** `REPLAY_VALID` (level 1) or `NONE`. No higher level is assigned.
- **Attribution (prep for Stage 2):** the Practice save route now records, server-side, which logged-in account submitted a candidate (`session_data.x01EvidenceSubmission.accountPlayerId`, `null` when signed out). Any client-supplied value is discarded. The quarantine records the client-selected players (`CLIENT_SELECTED`), the submitting account, and whether the submitter was one of the two players; an unlinked submission is flagged as a warning. Shared-device Practice is unchanged and still works signed out.
- **Admin only:** `POST /admin/shadow-testing-grounds/practice-x01/validate` (batch of 1–500, rate limited) and `GET /admin/shadow-testing-grounds/practice-x01/quarantine` (counts and recent results). Both need the admin session and the Testing Grounds preview flag (admin test mode on, not enabled for everyone), and return `no-store`.
- **Re-runs:** results carry `rules_version`; bumping `QUARANTINE_RULES_VERSION` re-assesses every candidate. The candidate hash uses canonical JSON so jsonb key reordering doesn't look like a new candidate.

Not done yet: participant confirmation (level 3), board verification (level 4), and any path from the quarantine into the experimental profile builder (Stage 3).
