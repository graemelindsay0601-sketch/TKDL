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

The current Shadow replay adapter requires **at least 100 replay-safe scoring darts across at least 3 distinct activities**. Both conditions must be met; a single long match cannot unlock replay by itself. The activity count is computed from the same replay-safe dart subset after excluding every dart in a bust visit, every dart in a checkout visit (including setup darts before the finishing double), and unopened darts. This is a conservative initial gate, not a claim that 100 darts or 3 activities guarantees a statistically representative lifetime profile. The threshold must be reviewed against source coverage and confidence before any live promotion. Replay eligibility also requires an explicit visit-closing outcome: an unfinished visit in an `IN_PROGRESS` Career session is withheld because a later dart can bust and roll back its earlier darts. A normal `VISIT_END` or X01 `ROUND_LIMIT` closes a scoring visit; the round-limit terminal dart remains part of the scoring sample only when the authoritative post-state confirms the player's side has opened. This prevents the third dart of a still-unopened visit from entering replay merely because it carries a terminal visit label. Bust and checkout visits remain excluded in full.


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


## Participant confirmation checkpoint (2026-12-03, PR #241)

Stage 2: each of the two selected players can answer "That was me" or "Not me" for a replay-valid Practice X01 session, from their own signed-in account only.

- Trust per player: `NONE`, `REPLAY_VALID` (1), `ACCOUNT_LINKED` (2, saved from their own account), `PARTICIPANT_CONFIRMED` (3, they confirmed it). Board verification (4) is not built.
- The first answer stands (409 on a second). A "Not me" from either player drops both players to `NONE` and stops asking the other.
- Answers from anyone who isn't one of the two selected players are rejected.
- Table: `shadow_practice_x01_confirmations`. Never read for Shadow training.

## Confirmed evidence in the Testing Grounds (2026-12-03, PR #243)

Stage 3: the Testing Grounds builds a player's profile three ways in memory: live canonical evidence, confirmed Practice only, and both combined. The simulation can optionally run on combined evidence (default stays live).

- Practice snapshots use namespace `PRACTICE_X01_CONFIRMED_EXPERIMENTAL`, are built per request and never written. The live profile store never reads that namespace.
- Each confirmed session is re-assessed at read time and must still be `REPLAY_VALID` with the same candidate hash that was confirmed, otherwise it shows "Changed since validation".
- Only the confirmed player's own darts count. Bull-up and throw-for-choice darts are left out, as in Career.

## Coach insights and player controls (2026-12-03, Stage 4)

- `shadow/x01-coach-insights.ts` turns a profile into findings only above explicit thresholds: scoring average (100 replay-safe darts, 3 games), trebles (150 darts, 3 games), spread around the 20 (100 darts in 20/1/5, 3 games), off the board (100 eligible darts, 3 games). Each finding shows its denominator and confidence. Anything short of its threshold is listed as withheld with what's missing.
- Finishing/doubles, consistency and pressure are always withheld, with the reason. Score proximity is not used to guess double attempts, and nothing claims what the player aimed at.
- Players (while the preview is available to them) get "Your Shadow evidence" on the Practice page: which of their games count and why others don't, insights from their own confirmed Practice games only, and two controls:
  - **Pause:** their Practice games stop counting anywhere and stop being offered for confirmation, straight away. Nothing is deleted; turning it back on restores what they'd confirmed. Saying "That was me" is refused while paused; "Not me" is still accepted.
  - **Reset:** forgets every "That was me" they've given, then pauses. Their "Not me" answers are kept, because a dispute protects the other player.
- Table: `shadow_evidence_preferences(player_id, practice_paused, updated_at)`.

### Retention and deletion (current experimental stage)

- Practice sessions themselves are unchanged: they're kept as Practice has always kept them.
- Quarantine results (`shadow_practice_x01_quarantine`) are derived data. They can be deleted and rebuilt from the sessions at any time by re-running validation, and are re-assessed when `QUARANTINE_RULES_VERSION` changes.
- Confirmations are the player's own statements. A player can remove all their confirmations with Reset. Disputes stay until an admin removes them.
- No profile built from Practice evidence is stored anywhere. It's rebuilt per request, so a pause or reset takes effect on the next view with nothing left over.
- Before any of this feeds the live Shadow: decide a retention period for confirmations and quarantine rows, add an admin tool to clear a disputed session, and get Graeme's explicit approval (see Validation gates).

## Practice Cricket evidence (2026-12-03, Stage 5)

The X01 pipeline now covers standard Practice Cricket, with the same safeguards.

- **Capture:** the Practice Cricket scorer sends `cricketEvidenceCandidate` (an ordered, post-undo dart log) only for plain Cricket: one leg, 15–20 and the bull, not cut-throat, two people on the device, not resumed from recovery, and not Card Clash or Chaos. Cut-throat, no-bull, Tactics, multi-leg, bot and solo games send nothing.
- **Replay** (`practice-cricket-candidate-replay.ts`): checked against the shared Cricket rules with 3-dart visits from `firstThrower`. The game must finish, and a dart after the winning dart rejects the candidate.
- **Quarantine** (`practice-cricket-quarantine.ts`):
  - Same table and the same reasons as X01.
  - Also rejects a session saved under any game type other than `cricket` (`GAME_TYPE_MISMATCH`).
  - Also rejects a session carrying both an X01 and a Cricket candidate (`AMBIGUOUS_CANDIDATE`).
  - The same confirmation, pause and reset apply.
- **Profile** (`cricket-player-profile.ts`, `CRICKET_PLAYER_DNA_V1`, pure):
  - Marks per round: only marks that closed a number or scored points count.
  - Rates for trebles (15–20), bull, darts off the cricket numbers, and dead hits (numbers both players had closed).
  - Each rate has a sample size and confidence.
  - Target choice, pressure and consistency stay `UNKNOWN`.
- **Coach:** each finding has a minimum.
  - Marks per round, off-numbers and dead hits: 90 darts across 3 games.
  - Trebles and bulls: 150 darts across 3 games.
  - "Which numbers you go for" and pressure are always withheld.
- **Where it shows:** the player's "Your Shadow evidence" card and the Testing Grounds (Practice only, since there's no live Cricket evidence). Nothing is written, and nothing reaches `shadow_activities` or `shadow_observations`.

### Not built, and why

A Cricket Shadow bot isn't built. Playing Cricket like a person needs what they hit *when aiming at* each number, and which number they choose. Practice only records where darts land, so building the bot now would mean guessing aim from results, which this plan rules out. The next step for Cricket is capturing explicit aim (for example, the scorer asking for the target on each visit, as an opt-in), then a seeded Cricket comparison in the Testing Grounds like X01's.

## Path to live, stage 1: disputes and retention (2026-12-04)

Graeme chose "path to live" as the next Shadow direction. Three stages, each its own PR, and nothing feeds the live Shadow until he switches a player on himself:
1. Disputes and retention (this checkpoint).
2. Promotion readiness: a fixed, documented corpus of seeded matches and a per-player report that checks each validation gate automatically.
3. The live switch: per player, off by default, admin-approved, instantly reversible.

What stage 1 adds (`shadow/practice-evidence-admin.ts`, admin Testing Grounds only, preview flag only):
- **Disputes:** sessions with a "Not me" are listed for review. `EXCLUDE` takes a session out for good (table `shadow_practice_x01_exclusions`); `REOPEN` clears both players' answers so each is asked again; `RESTORE` undoes an exclusion. Wrong-state actions are refused (409). An excluded session gives nobody any trust (`sessionTrust(...).excluded`), isn't offered for confirmation, can't be answered, and shows as `EXCLUDED` in the evidence lists.
- **Audit:** every decision and retention run is logged in `shadow_evidence_admin_actions` with the session's state before the change.
- **Retention:** `EVIDENCE_WINDOW_DAYS` (365) is now one shared constant. Games older than that never count, the validation run skips them, and retention removes their derived rows (check results, answers, exclusions) plus rows whose Practice session no longer exists. Practice sessions are never deleted. Admin sees a preview of the counts before running it.

Checked locally on labelled test data (removed afterwards): each action and the wrong-state refusals through the API, the player answer refused on an excluded session, retention removing only the 400-day-old session's rows, and the audit log.

## Path to live, stage 2: promotion readiness (2026-12-04)

A per-player report in the admin Testing Grounds ("Promotion readiness", `shadow/promotion-readiness.ts`, read-only) that checks each validation gate automatically against the player's own evidence (live only, or live plus confirmed Practice):

| Gate | How it's checked |
|---|---|
| Enough evidence | The replay adapter's own rule: 100 replay-safe darts across 3 games. |
| Deterministic | The profile is built twice from the same evidence in a different order, and the two must be identical. |
| Only eligible human X01 | Every game is copied as BOT, NPC, SIMULATION, REPLAY_GENERATED, UNKNOWN, UNVERIFIED, Cricket and SUPERSEDED, and the profile must not change at all. |
| Corrections and retractions | Each of the 20 most recent games is superseded in turn: exactly its darts and its watermark must drop out. A corrected revision (one dart fewer) must replace the old revision. |
| Disputed and excluded games | No withheld Practice session (disputed, excluded, paused, unconfirmed or changed) may appear in the evidence. |
| Denominators | Every coach finding has a sample size, game count, confidence and a "measured" basis. Everything else is withheld with a reason. |
| Fixed corpus | `PROMOTION_CORPUS` v1: 25 seeded matches against each of amateur, club, county and pro bots (seeds `tkdl-promotion-corpus-v1:<tier>`). It's run twice and must be identical, and it's compared with today's Shadow. A change to the corpus is a new version. |
| CI | Manual: it runs on every code change, not per player. |
| Approval | Manual: Graeme switches a player on himself (stage 3). |

- **Not run:** a check with nothing to test (no games yet) shows as "not run", never "pass".
- **Ready for review:** shown only when every automatic gate passes.

**Finding for stage 3:** the experimental Shadow's scoring is measured, but its finishing borrows the opponent's skill level, because there's no measured finishing evidence yet. In the corpus it therefore finishes like an amateur against amateurs and like a pro against pros. On local test evidence it won 0% against every level while today's Shadow won 84% against amateurs. A finishing policy for experimental Shadows needs deciding before anyone is switched on. One option is the player's own league finishing rate from today's profile.

## Path to live, stage 3: the live switch (2026-12-05)

- **Gateway:** every live Shadow (Practice, Shadow Cup and everything built on it: Predictions, Mirror Season and Bounty targets, plus Ghost Run, Rehearsal, Bounty hunts and Haunts) goes through `shadowForPlay` (`shadow/live-switch-db.ts`). Past eras, Legends and month views are untouched.
- **Two switches:** a player gets the experimental Shadow only when the master switch (feature flag `shadow_x01_live`, off by default, never in admin preview) is on **and** they've been switched on in Testing Grounds.
- **Switching on:** the promotion readiness report is re-run at that moment and must pass. The report is stored with the approval.
- **Switching off:** instant, per player or everyone at once, and always allowed.
- **Log:** on, off, all-off, refusals and fallbacks are all logged.
- **Fallback:** if anything fails, or the evidence stops being replay-ready, the player gets their existing Shadow.
- **What plays:** scoring comes from the measured experimental darts. Finishing and the shown average stay the player's own, from their existing Shadow (`shadow/live-switch.ts`). This was decided 2026-12-05 (option 1: own finishing).
- **Simulations:** the Shadow under test now uses the skill level for its **own** average when it has no measured doubles, as live games do. Only the opponent uses the chosen tier. Before this, both Shadows borrowed the opponent's level, so the comparison didn't match real play.

**Finding (local test evidence), explained 2026-12-05:** the experimental Shadow scored higher than today's but won fewer corpus matches against club bots (20% against 52%). The experimental Shadow isn't the weak side. Today's Shadow, for a player without dart-level data ("thin"), uses the generic bot (`planBotX01Visit`). On 170 or less, that bot finishes in one visit with its full checkout chance **whatever the score**. Measured over 20,000 visits each at club level:

| Remaining | Generic bot (today's thin Shadow) | Experimental (dart by dart) |
|---|---|---|
| 32 / 40 | 33% | 34% |
| 61 / 81 / 100 | 34–35% | 11% |
| 121 / 141 / 170 | 35% | about 1% |

The experimental Shadow's finishing is the realistic one. Today's thin Shadows, and generic CPU bots, take out big finishes far too often.

Changing `planBotX01Visit` would change every CPU bot and thin Shadow's difficulty. It would also change the replay of existing seeded sessions, because the function keeps its exact random-number order for that reason. So it needs a decision of its own before anything changes.
