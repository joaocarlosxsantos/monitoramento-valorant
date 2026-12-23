import {
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import type { MatchRoundStats, PartyMember } from '@/domain/types';

export const accounts = pgTable(
  'accounts',
  {
    puuid: text('puuid').primaryKey(),
    region: varchar('region', { length: 8 }).notNull(),
    platform: varchar('platform', { length: 16 }).notNull().default('pc'),
    gameName: varchar('game_name', { length: 32 }).notNull(),
    tagLine: varchar('tag_line', { length: 16 }).notNull(),
    normalizedName: varchar('normalized_name', { length: 32 }).notNull(),
    normalizedTag: varchar('normalized_tag', { length: 16 }).notNull(),
    accountLevel: integer('account_level'),
    cardSmallUrl: text('card_small_url'),
    cardWideUrl: text('card_wide_url'),
    currentTierId: integer('current_tier_id'),
    currentTierName: varchar('current_tier_name', { length: 32 }),
    currentRr: integer('current_rr'),
    currentElo: integer('current_elo'),
    lastRrChange: integer('last_rr_change'),
    peakTierId: integer('peak_tier_id'),
    peakTierName: varchar('peak_tier_name', { length: 32 }),
    peakSeasonShort: varchar('peak_season_short', { length: 16 }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastManualSyncAt: timestamp('last_manual_sync_at', { withTimezone: true }),
    lastSyncStatus: varchar('last_sync_status', { length: 16 }).notNull().default('idle'),
    lastSyncError: varchar('last_sync_error', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_accounts_lookup').on(
      table.region,
      table.platform,
      table.normalizedName,
      table.normalizedTag,
      table.updatedAt,
    ),
  ],
);

export const mmrEvents = pgTable(
  'mmr_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    puuid: text('puuid')
      .notNull()
      .references(() => accounts.puuid, { onDelete: 'cascade' }),
    matchId: text('match_id').notNull(),
    playedAt: timestamp('played_at', { withTimezone: true }).notNull(),
    seasonId: varchar('season_id', { length: 64 }),
    seasonShort: varchar('season_short', { length: 16 }),
    mapId: varchar('map_id', { length: 64 }),
    mapName: varchar('map_name', { length: 32 }),
    tierId: integer('tier_id').notNull(),
    tierName: varchar('tier_name', { length: 32 }).notNull(),
    rrAfter: integer('rr_after').notNull(),
    eloAfter: integer('elo_after').notNull(),
    rrDelta: integer('rr_delta').notNull(),
    refundedRr: integer('refunded_rr').notNull().default(0),
    rawSource: varchar('raw_source', { length: 16 }).notNull().default('henrikdev'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uk_mmr_events_puuid_match').on(table.puuid, table.matchId),
    index('idx_mmr_events_puuid_played_at').on(table.puuid, table.playedAt),
  ],
);

export const matches = pgTable(
  'matches',
  {
    matchId: text('match_id').primaryKey(),
    region: varchar('region', { length: 8 }).notNull(),
    platform: varchar('platform', { length: 16 }).notNull().default('pc'),
    queueId: varchar('queue_id', { length: 32 }).notNull(),
    queueName: varchar('queue_name', { length: 48 }),
    seasonId: varchar('season_id', { length: 64 }),
    mapId: varchar('map_id', { length: 64 }),
    mapName: varchar('map_name', { length: 32 }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    durationMs: integer('duration_ms').notNull(),
    roundsPlayed: smallint('rounds_played').notNull(),
    teamRedRounds: smallint('team_red_rounds').notNull(),
    teamBlueRounds: smallint('team_blue_rounds').notNull(),
    winningTeam: varchar('winning_team', { length: 8 }),
    isCompleted: boolean('is_completed').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_matches_started_at').on(table.startedAt),
    index('idx_matches_queue_started').on(table.queueId, table.startedAt),
  ],
);

export const matchPlayerStats = pgTable(
  'match_player_stats',
  {
    matchId: text('match_id')
      .notNull()
      .references(() => matches.matchId, { onDelete: 'cascade' }),
    puuid: text('puuid')
      .notNull()
      .references(() => accounts.puuid, { onDelete: 'cascade' }),
    team: varchar('team', { length: 8 }).notNull(),
    won: boolean('won').notNull(),
    isDraw: boolean('is_draw').notNull().default(false),
    isRemake: boolean('is_remake').notNull().default(false),
    agentId: varchar('agent_id', { length: 64 }),
    agentName: varchar('agent_name', { length: 32 }).notNull(),
    agentIconUrl: text('agent_icon_url'),
    tierIdAtMatch: integer('tier_id_at_match'),
    kills: smallint('kills').notNull(),
    deaths: smallint('deaths').notNull(),
    assists: smallint('assists').notNull(),
    score: integer('score').notNull(),
    headshots: smallint('headshots').notNull(),
    bodyshots: smallint('bodyshots').notNull(),
    legshots: smallint('legshots').notNull(),
    damageDealt: integer('damage_dealt').notNull(),
    damageReceived: integer('damage_received').notNull().default(0),
    roundsPlayed: smallint('rounds_played').notNull(),
    roundsWon: smallint('rounds_won').notNull(),
    roundsLost: smallint('rounds_lost').notNull(),
    playedAt: timestamp('played_at', { withTimezone: true }).notNull(),
    queueId: varchar('queue_id', { length: 32 }).notNull(),
    mapName: varchar('map_name', { length: 32 }).notNull(),
    partyMembers: jsonb('party_members').$type<PartyMember[] | null>(),
    roundStats: jsonb('round_stats').$type<MatchRoundStats | null>(),
  },
  (table) => [
    primaryKey({ columns: [table.matchId, table.puuid] }),
    index('idx_mps_puuid_queue_played_at').on(table.puuid, table.queueId, table.playedAt),
    index('idx_mps_puuid_queue_agent').on(table.puuid, table.queueId, table.agentName),
    index('idx_mps_puuid_queue_map').on(table.puuid, table.queueId, table.mapName),
  ],
);

export const dailySnapshots = pgTable(
  'daily_snapshots',
  {
    puuid: text('puuid')
      .notNull()
      .references(() => accounts.puuid, { onDelete: 'cascade' }),
    timezone: varchar('timezone', { length: 64 }).notNull(),
    localDate: date('local_date').notNull(),
    matchesCount: smallint('matches_count').notNull().default(0),
    wins: smallint('wins').notNull().default(0),
    losses: smallint('losses').notNull().default(0),
    draws: smallint('draws').notNull().default(0),
    rrGained: integer('rr_gained').notNull().default(0),
    rrLost: integer('rr_lost').notNull().default(0),
    rrNet: integer('rr_net').notNull().default(0),
    eloStart: integer('elo_start'),
    eloEnd: integer('elo_end'),
    tierEndId: integer('tier_end_id'),
    rrEnd: integer('rr_end'),
    kills: integer('kills').notNull().default(0),
    deaths: integer('deaths').notNull().default(0),
    assists: integer('assists').notNull().default(0),
    scoreTotal: integer('score_total').notNull().default(0),
    damageDealtTotal: integer('damage_dealt_total').notNull().default(0),
    roundsTotal: integer('rounds_total').notNull().default(0),
    headshots: integer('headshots').notNull().default(0),
    bodyshots: integer('bodyshots').notNull().default(0),
    legshots: integer('legshots').notNull().default(0),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.puuid, table.timezone, table.localDate] }),
    index('idx_daily_snapshots_puuid_tz_date').on(table.puuid, table.timezone, table.localDate),
  ],
);

export const syncLocks = pgTable('sync_locks', {
  lockKey: text('lock_key').primaryKey(),
  ownerToken: text('owner_token').notNull(),
  acquiredAt: timestamp('acquired_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    bucketKey: text('bucket_key').primaryKey(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    requestCount: integer('request_count').notNull().default(1),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('idx_rate_limit_expires').on(table.expiresAt)],
);

export const providerHealthState = pgTable('provider_health_state', {
  providerName: varchar('provider_name', { length: 32 }).primaryKey(),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  openUntil: timestamp('open_until', { withTimezone: true }),
  lastStatusCode: smallint('last_status_code'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type AccountRow = typeof accounts.$inferSelect;
export type MmrEventRow = typeof mmrEvents.$inferSelect;
export type MatchRow = typeof matches.$inferSelect;
export type MatchPlayerStatsRow = typeof matchPlayerStats.$inferSelect;
export type ProviderHealthRow = typeof providerHealthState.$inferSelect;
