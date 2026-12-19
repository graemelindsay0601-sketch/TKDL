import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

/**
 * Durable tournament and spectator storage. This migration is additive and
 * deliberately does not create or modify official match/statistics records.
 */
export async function addTournamentSpectatorFoundation(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tournaments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
      description TEXT NOT NULL DEFAULT '',
      owner_admin_id TEXT,
      competition_format TEXT NOT NULL CHECK (competition_format IN ('single_elimination','double_elimination','round_robin','groups_then_knockout','league','custom')),
      participant_type TEXT NOT NULL CHECK (participant_type IN ('singles','doubles','teams')),
      visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','private')),
      lifecycle TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle IN ('draft','registration','scheduled','in_progress','completed','cancelled')),
      game_type_key TEXT NOT NULL,
      rules_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      settings JSONB NOT NULL DEFAULT '{}'::jsonb,
      registration_opens_at TIMESTAMPTZ,
      registration_closes_at TIMESTAMPTZ,
      starts_at TIMESTAMPTZ,
      ends_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (registration_closes_at IS NULL OR registration_opens_at IS NULL OR registration_closes_at >= registration_opens_at),
      CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at)
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tournaments_lifecycle_start_idx ON tournaments(lifecycle, starts_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tournaments_public_start_idx ON tournaments(starts_at DESC) WHERE visibility='public'`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tournament_entries (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('player','team')),
      entry_ref TEXT NOT NULL,
      display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 160),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
      seed INTEGER CHECK (seed IS NULL OR seed > 0),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (tournament_id, entry_type, entry_ref)
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tournament_entries_order_idx ON tournament_entries(tournament_id, status, seed NULLS LAST, created_at)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tournament_rounds (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      round_number INTEGER NOT NULL CHECK (round_number > 0),
      name TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'main' CHECK (stage IN ('group','upper','lower','main','final')),
      group_key TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (tournament_id, round_number, stage, group_key)
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tournament_fixtures (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      round_id UUID REFERENCES tournament_rounds(id) ON DELETE SET NULL,
      fixture_number INTEGER NOT NULL CHECK (fixture_number > 0),
      side_a_entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
      side_b_entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
      winner_entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','in_progress','completed','bye','cancelled')),
      scheduled_at TIMESTAMPTZ,
      official_match_type TEXT,
      official_match_id TEXT,
      advancement_key TEXT,
      result_linked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (tournament_id, fixture_number),
      CHECK (side_a_entry_id IS NULL OR side_b_entry_id IS NULL OR side_a_entry_id <> side_b_entry_id),
      CHECK (winner_entry_id IS NULL OR winner_entry_id=side_a_entry_id OR winner_entry_id=side_b_entry_id)
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tournament_fixture_official_result_idx ON tournament_fixtures(official_match_type, official_match_id) WHERE official_match_id IS NOT NULL`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tournament_fixture_advancement_key_idx ON tournament_fixtures(advancement_key) WHERE advancement_key IS NOT NULL`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tournament_fixtures_schedule_idx ON tournament_fixtures(tournament_id, scheduled_at, fixture_number)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tournament_spectators (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      user_id TEXT,
      invite_token_hash TEXT,
      role TEXT NOT NULL DEFAULT 'spectator' CHECK (role IN ('spectator','commentator')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (user_id IS NOT NULL OR invite_token_hash IS NOT NULL)
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tournament_spectator_user_idx ON tournament_spectators(tournament_id,user_id) WHERE user_id IS NOT NULL`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tournament_spectator_invite_idx ON tournament_spectators(tournament_id,invite_token_hash) WHERE invite_token_hash IS NOT NULL`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS live_match_snapshots (
      fixture_id UUID PRIMARY KEY REFERENCES tournament_fixtures(id) ON DELETE CASCADE,
      version BIGINT NOT NULL CHECK (version > 0),
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS live_match_events (
      id BIGSERIAL PRIMARY KEY,
      fixture_id UUID NOT NULL REFERENCES tournament_fixtures(id) ON DELETE CASCADE,
      version BIGINT NOT NULL CHECK (version > 0),
      event_key TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (fixture_id, version)
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS live_match_events_event_key_idx ON live_match_events(fixture_id, event_key)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS live_match_events_fixture_idx ON live_match_events(fixture_id, version)`);

  // First release (Dec 2026): knockout and groups-then-knockout, singles, results kept in the
  // tournament only. Fixtures carry their stage, group, round and where the winner goes next.
  await db.execute(sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS champion_entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL`);
  await db.execute(sql`ALTER TABLE tournament_fixtures
    ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'knockout',
    ADD COLUMN IF NOT EXISTS group_key TEXT,
    ADD COLUMN IF NOT EXISTS round_number INTEGER,
    ADD COLUMN IF NOT EXISTS next_fixture_number INTEGER,
    ADD COLUMN IF NOT EXISTS next_slot TEXT,
    ADD COLUMN IF NOT EXISTS legs_a INTEGER,
    ADD COLUMN IF NOT EXISTS legs_b INTEGER,
    ADD COLUMN IF NOT EXISTS result_detail TEXT,
    ADD COLUMN IF NOT EXISTS result_stats JSONB,
    ADD COLUMN IF NOT EXISTS result_source TEXT,
    ADD COLUMN IF NOT EXISTS played_at TIMESTAMPTZ`);

}

/** Ties played over several nights (most nights won; a deciding leg if level). Its own step: the migration ledger runs each step once. */
export async function addTournamentNights() {
  await db.execute(sql`ALTER TABLE tournament_fixtures ADD COLUMN IF NOT EXISTS nights INTEGER NOT NULL DEFAULT 1`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tournament_nights (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      fixture_id UUID NOT NULL REFERENCES tournament_fixtures(id) ON DELETE CASCADE,
      night_number INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'night',
      winner_entry_id UUID NOT NULL REFERENCES tournament_entries(id) ON DELETE CASCADE,
      legs_a INTEGER,
      legs_b INTEGER,
      best_of INTEGER,
      detail TEXT,
      stats JSONB,
      source TEXT NOT NULL,
      idem_key TEXT NOT NULL,
      played_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (fixture_id, idem_key),
      UNIQUE (fixture_id, kind, night_number)
    )
  `);
}

/** Players' choice tournaments: which game each match / night was played as (agreed by the two players). */
export async function addTournamentGamePerNight() {
  await db.execute(sql`ALTER TABLE tournament_fixtures ADD COLUMN IF NOT EXISTS game_key TEXT`);
  await db.execute(sql`ALTER TABLE tournament_nights ADD COLUMN IF NOT EXISTS game_key TEXT`);
}

/** Sets play: a night (or single match) can be first to N sets, M legs a set. legs_a / legs_b then hold sets won. */
export async function addTournamentSets() {
  await db.execute(sql`ALTER TABLE tournament_fixtures ADD COLUMN IF NOT EXISTS sets_best_of INTEGER, ADD COLUMN IF NOT EXISTS legs_per_set INTEGER`);
  await db.execute(sql`ALTER TABLE tournament_nights ADD COLUMN IF NOT EXISTS sets_best_of INTEGER, ADD COLUMN IF NOT EXISTS legs_per_set INTEGER`);
}
