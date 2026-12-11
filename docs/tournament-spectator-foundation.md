# Tournament Creator and Spectator Mode — implementation foundation

## Product decisions

- Tournament creation and management are admin-only.
- Each tournament chooses public or private spectator visibility.
- Public tournaments can be watched by anyone with the tournament link.
- Private tournaments require an authorised participant, invited spectator, or admin session.
- The long-term goal is every supported competitive game format, but availability is earned through verified integration rather than inferred from a scorer's presence.

## Existing TKDL systems to reuse

- `game_types` is the configured source of game names, engines, categories and enabled state.
- `GameScorer` is the existing scoring orchestrator. Tournament play must launch the same scorer and canonical rules.
- Existing match submission routes remain the official result writers. Tournament fixtures reference their official result; they do not create a second statistics, Elo, achievement or match-history ledger.
- The existing live-match route is a useful presentation precedent, but its current active match is held in process memory and is single-match. It is not the persistence or concurrency layer for tournament broadcasts.
- Career's tournament model is a simulated Career feature and is not the real-world tournament data model.

## Format certification gate

`artifacts/api-server/src/lib/tournament-format-registry.ts` introduces a fail-closed capability assessment. A game type is tournament eligible only when all of the following are explicitly verified:

1. Stable scorer result contract.
2. Deterministic winning-side resolution.
3. Official result persistence adapter.
4. Safe read-only spectator projection.

Disabled, practice and party game types are excluded. The registry does not claim that any currently configured game has passed certification; integration evidence must be supplied by the relevant adapters and tests.

## Planned domain model

- `tournaments`: owner/admin audit data, name, format, visibility, lifecycle, rules snapshot, registration and schedule settings.
- `tournament_entries`: player/team entries, approval and seed.
- `tournament_rounds`: ordered rounds or groups.
- `tournament_fixtures`: sides, schedule, state, linked official match result, and an advancement idempotency key.
- `tournament_spectators`: optional invitation/access records for private events.
- `live_match_snapshots` and `live_match_events`: durable, versioned spectator state and append-only events, scoped to tournament fixtures.

Use existing player/team identities and foreign keys where the underlying schema supports them. Avoid copied player profiles or duplicated official result data.

## Correctness and security requirements

- Fixture result linking and bracket advancement must be transactional and idempotent. Replaying the same completion event must never advance a fixture twice.
- A tournament correction must invalidate/rebuild downstream fixture state safely and leave the linked official result governed by existing correction workflows.
- Public endpoints return only public tournament fields and explicitly projected spectator data.
- Private visibility is enforced server-side on every read and event/poll endpoint; unguessable IDs are not an authorisation strategy.
- Live spectator state must survive process restarts and support more than one active match.
- Begin with versioned polling and conditional responses. Add websocket infrastructure only if measured usage requires it.
- Spectator feeds are read-only and cannot mutate the scorer or official match result.
- Reactions, predictions and commentary are separate spectator engagement records, never part of the match-result ledger.

## Safe delivery sequence

1. Capability registry and tests (this branch's first foundation).
2. Database migration and domain service with constraints and transaction/idempotency tests.
3. Admin-only API and Testing Grounds preview route, disabled for ordinary users.
4. Tournament admin UI and fixture/format setup previews using isolated seeded data.
5. Durable spectator snapshot/event service, access-control tests, and multi-match tests.
6. Spectator page and TV layout, then engagement features.
7. Full format-by-format certification and regression suite.

No deployment, merge, public exposure, or writes to real competitive records are part of this foundation step. Keep all preview data isolated from real match history, Elo, achievements, standings and player statistics.
