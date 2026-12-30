import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DashboardLeftRail } from '@/components/dashboard/dashboard-side-nav';
import {
  abortableSleep,
  buildPlayerPollUrl,
  ENTRY_REVALIDATE_DELAYS_MS,
  hasSyncCompleted,
  MANUAL_SYNC_POLL_DELAYS_MS,
  pollForSyncedDashboard,
  runSyncConfirmationRead,
  shouldApplyDashboardUpdate,
  SYNC_CONFIRM_DELAY_MS,
  SYNC_IN_PROGRESS_MESSAGE,
} from '@/components/dashboard/sync-polling';
import type {
  AccountProfile,
  DashboardMeta,
  PlayerDashboardResponse,
  RankSummary,
  TodaySummary,
} from '@/domain/types';

(globalThis as unknown as { React: typeof React }).React = React;

function makeMockDto(
  metaOverrides: Partial<DashboardMeta> = {},
  extras: { puuid?: string; limit?: number } = {},
): PlayerDashboardResponse {
  return {
    account: {
      puuid: extras.puuid ?? 'puuid-sync-test',
    },
    matchesPagination: {
      limit: extras.limit ?? 20,
      maxLimit: 100,
      hasMore: false,
    },
    meta: {
      dataSource: 'db',
      syncStatus: 'stale',
      lastSyncedAt: '2026-12-30T14:00:00.000Z',
      nextManualSyncAt: null,
      timezone: 'America/Sao_Paulo',
      canonicalRegion: 'br',
      staleReason: null,
      ...metaOverrides,
    },
  } as unknown as PlayerDashboardResponse;
}

const sampleAccount: AccountProfile = {
  puuid: 'puuid-sync-test',
  gameName: 'CAM Nagato',
  tagLine: '031',
  region: 'br',
  platform: 'pc',
  accountLevel: 210,
  cardSmallUrl: null,
  cardWideUrl: null,
};

const sampleRank: RankSummary = {
  currentTierId: 18,
  currentTierName: 'Diamante 1',
  currentRr: 52,
  currentElo: 1552,
  lastRrChange: 18,
  rrProgressPct: 52,
  rrToPromote: 48,
  atDemotionRisk: false,
  isTopTier: false,
  peakTierId: 21,
  peakTierName: 'Ascendente 1',
  peakSeasonShort: 'e9a2',
};

const sampleToday: TodaySummary = {
  timezone: 'America/Sao_Paulo',
  localDate: '2026-12-30',
  matchesCount: 1,
  wins: 1,
  losses: 0,
  draws: 0,
  rrGained: 18,
  rrLost: 0,
  rrNet: 18,
  eloStartOfDay: 1534,
  eloEndOfDay: 1552,
  winRate: 100,
  kd: 1.4,
  kda: 1.8,
  acs: 240,
  hsPct: 26.5,
  adr: 160,
  damageDeltaPerRound: 20,
  streak: { type: 'win', count: 1 },
  partialStats: false,
  matches: [],
};

describe('buildPlayerPollUrl', () => {
  it('builds a DB/cache-only URL with tz and limit and never includes entry=1', () => {
    const url = buildPlayerPollUrl({
      region: 'br',
      name: 'CAM Nagato',
      tag: '031',
      tz: 'America/Sao_Paulo',
      limit: 40,
    });

    expect(url).toBe('/api/player/br/CAM%20Nagato/031?tz=America%2FSao_Paulo&limit=40');
    expect(url).not.toContain('entry=');
  });
});

describe('hasSyncCompleted', () => {
  it('returns true when lastSyncedAt advances to a newer timestamp', () => {
    const next = makeMockDto({
      syncStatus: 'stale',
      lastSyncedAt: '2026-12-30T14:05:00.000Z',
    });
    expect(hasSyncCompleted('2026-12-30T14:00:00.000Z', next, 'stale')).toBe(true);
    expect(hasSyncCompleted('2026-12-30T14:00:00.000Z', next, 'fresh')).toBe(true);
  });

  it('returns true when previousLastSyncedAt was null and next has a timestamp', () => {
    const next = makeMockDto({
      syncStatus: 'stale',
      lastSyncedAt: '2026-12-30T14:05:00.000Z',
    });
    expect(hasSyncCompleted(null, next, 'stale')).toBe(true);
  });

  it('returns true when syncStatus transitions from stale to fresh', () => {
    const next = makeMockDto({
      syncStatus: 'fresh',
      lastSyncedAt: '2026-12-30T14:00:00.000Z',
    });
    expect(hasSyncCompleted('2026-12-30T14:00:00.000Z', next, 'stale')).toBe(true);
  });

  it('returns false when already fresh and lastSyncedAt did not change', () => {
    const next = makeMockDto({
      syncStatus: 'fresh',
      lastSyncedAt: '2026-12-30T14:00:00.000Z',
    });
    expect(hasSyncCompleted('2026-12-30T14:00:00.000Z', next, 'fresh')).toBe(false);
  });

  it('returns false when still stale with same or older lastSyncedAt', () => {
    const same = makeMockDto({
      syncStatus: 'stale',
      lastSyncedAt: '2026-12-30T14:00:00.000Z',
    });
    const older = makeMockDto({
      syncStatus: 'stale',
      lastSyncedAt: '2026-12-30T13:55:00.000Z',
    });
    expect(hasSyncCompleted('2026-12-30T14:00:00.000Z', same, 'stale')).toBe(false);
    expect(hasSyncCompleted('2026-12-30T14:00:00.000Z', older, 'stale')).toBe(false);
  });
});

describe('pollForSyncedDashboard', () => {
  it('resolves updated as soon as a subsequent poll returns a newer lastSyncedAt', async () => {
    const controller = new AbortController();
    const staleDto = makeMockDto({
      syncStatus: 'stale',
      lastSyncedAt: '2026-12-30T14:00:00.000Z',
    });
    const freshDto = makeMockDto({
      syncStatus: 'fresh',
      lastSyncedAt: '2026-12-30T14:00:06.000Z',
    });

    const fetchSnapshot = vi
      .fn<() => Promise<PlayerDashboardResponse | null>>()
      .mockResolvedValueOnce(staleDto)
      .mockResolvedValueOnce(freshDto);
    const sleep = vi.fn(async () => true);

    const result = await pollForSyncedDashboard({
      previousLastSyncedAt: '2026-12-30T14:00:00.000Z',
      previousSyncStatus: 'stale',
      delaysMs: MANUAL_SYNC_POLL_DELAYS_MS,
      signal: controller.signal,
      fetchSnapshot,
      sleep,
    });

    expect(result).toEqual({
      status: 'updated',
      dto: freshDto,
      attempts: 2,
    });
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenNthCalledWith(1, 2500, controller.signal);
    expect(sleep).toHaveBeenNthCalledWith(2, 2500, controller.signal);
  });

  it('returns timeout after exhausting all 6 manual sync attempts without new data', async () => {
    const controller = new AbortController();
    const staleDto = makeMockDto({
      syncStatus: 'stale',
      lastSyncedAt: '2026-12-30T14:00:00.000Z',
    });

    const fetchSnapshot = vi.fn(async () => staleDto);
    const sleep = vi.fn(async () => true);

    const result = await pollForSyncedDashboard({
      previousLastSyncedAt: '2026-12-30T14:00:00.000Z',
      previousSyncStatus: 'stale',
      delaysMs: MANUAL_SYNC_POLL_DELAYS_MS,
      signal: controller.signal,
      fetchSnapshot,
      sleep,
    });

    expect(result).toEqual({
      status: 'timeout',
      lastDto: staleDto,
      attempts: 6,
    });
    expect(fetchSnapshot).toHaveBeenCalledTimes(6);
  });

  it('aborts cleanly when signal aborts during sleep or fetch', async () => {
    const controller = new AbortController();
    const fetchSnapshot = vi.fn(async () => makeMockDto());
    const sleep = vi.fn(async (_ms: number, signal: AbortSignal) => {
      controller.abort();
      return !signal.aborted;
    });

    const result = await pollForSyncedDashboard({
      previousLastSyncedAt: '2026-12-30T14:00:00.000Z',
      previousSyncStatus: 'stale',
      delaysMs: MANUAL_SYNC_POLL_DELAYS_MS,
      signal: controller.signal,
      fetchSnapshot,
      sleep,
    });

    expect(result).toEqual({
      status: 'aborted',
      attempts: 0,
    });
    expect(fetchSnapshot).not.toHaveBeenCalled();
  });

  it('ignores transient network errors and succeeds on a later attempt', async () => {
    const controller = new AbortController();
    const freshDto = makeMockDto({
      syncStatus: 'fresh',
      lastSyncedAt: '2026-12-30T14:00:10.000Z',
    });
    const fetchSnapshot = vi
      .fn<() => Promise<PlayerDashboardResponse | null>>()
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce(freshDto);
    const sleep = vi.fn(async () => true);

    const result = await pollForSyncedDashboard({
      previousLastSyncedAt: '2026-12-30T14:00:00.000Z',
      previousSyncStatus: 'stale',
      delaysMs: ENTRY_REVALIDATE_DELAYS_MS,
      signal: controller.signal,
      fetchSnapshot,
      sleep,
    });

    expect(result).toEqual({
      status: 'updated',
      dto: freshDto,
      attempts: 2,
    });
    expect(ENTRY_REVALIDATE_DELAYS_MS).toEqual([3000, 4000, 5000]);
  });

  it('abortableSleep resolves false immediately when aborted', async () => {
    const controller = new AbortController();
    const promise = abortableSleep(10_000, controller.signal);
    controller.abort();
    await expect(promise).resolves.toBe(false);
  });
});

describe('shouldApplyDashboardUpdate', () => {
  it('ignores polling DTO with smaller limit than currentLimit', () => {
    const current = makeMockDto(
      { lastSyncedAt: '2026-12-30T14:00:00.000Z', syncStatus: 'stale' },
      { limit: 40 },
    );
    const incoming = makeMockDto(
      { lastSyncedAt: '2026-12-30T14:05:00.000Z', syncStatus: 'fresh' },
      { limit: 20 },
    );

    expect(
      shouldApplyDashboardUpdate({
        current,
        incoming,
        currentLimit: 40,
        source: 'poll',
      }),
    ).toBe(false);
  });

  it('ignores DTO with older lastSyncedAt for the same account', () => {
    const current = makeMockDto(
      { lastSyncedAt: '2026-12-30T14:05:00.000Z', syncStatus: 'fresh' },
      { limit: 20 },
    );
    const older = makeMockDto(
      { lastSyncedAt: '2026-12-30T14:00:00.000Z', syncStatus: 'stale' },
      { limit: 40 },
    );
    const nullSynced = makeMockDto(
      { lastSyncedAt: null, syncStatus: 'stale' },
      { limit: 40 },
    );

    expect(
      shouldApplyDashboardUpdate({
        current,
        incoming: older,
        currentLimit: 20,
        source: 'load-more',
      }),
    ).toBe(false);
    expect(
      shouldApplyDashboardUpdate({
        current,
        incoming: older,
        currentLimit: 20,
        source: 'backfill',
      }),
    ).toBe(false);
    expect(
      shouldApplyDashboardUpdate({
        current,
        incoming: nullSynced,
        currentLimit: 20,
        source: 'poll',
      }),
    ).toBe(false);
  });

  it('accepts newer or equal lastSyncedAt with matching limit, and always accepts initial or different account', () => {
    const current = makeMockDto(
      { lastSyncedAt: '2026-12-30T14:05:00.000Z', syncStatus: 'fresh' },
      { puuid: 'puuid-1', limit: 40 },
    );
    const confirmedSameTs = makeMockDto(
      { lastSyncedAt: '2026-12-30T14:05:00.000Z', syncStatus: 'fresh' },
      { puuid: 'puuid-1', limit: 40 },
    );
    const otherAccountOlder = makeMockDto(
      { lastSyncedAt: '2026-12-30T12:00:00.000Z', syncStatus: 'stale' },
      { puuid: 'puuid-2', limit: 20 },
    );

    expect(
      shouldApplyDashboardUpdate({
        current,
        incoming: confirmedSameTs,
        currentLimit: 40,
        source: 'poll',
      }),
    ).toBe(true);
    expect(
      shouldApplyDashboardUpdate({
        current,
        incoming: otherAccountOlder,
        currentLimit: 40,
        source: 'poll',
      }),
    ).toBe(true);
    expect(
      shouldApplyDashboardUpdate({
        current,
        incoming: otherAccountOlder,
        currentLimit: 40,
        source: 'initial',
      }),
    ).toBe(true);
  });
});

describe('runSyncConfirmationRead', () => {
  it('waits confirmation delay and returns the follow-up snapshot', async () => {
    const controller = new AbortController();
    const confirmedDto = makeMockDto({
      lastSyncedAt: '2026-12-30T14:05:00.000Z',
      syncStatus: 'fresh',
    });
    const sleep = vi.fn(async () => true);
    const fetchSnapshot = vi.fn(async () => confirmedDto);

    const result = await runSyncConfirmationRead({
      signal: controller.signal,
      fetchSnapshot,
      sleep,
    });

    expect(result).toBe(confirmedDto);
    expect(sleep).toHaveBeenCalledWith(SYNC_CONFIRM_DELAY_MS, controller.signal);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
  });

  it('cancels confirmation read without fetching when aborted during wait', async () => {
    const controller = new AbortController();
    const sleep = vi.fn(async (_ms: number, signal: AbortSignal) => {
      controller.abort();
      return !signal.aborted;
    });
    const fetchSnapshot = vi.fn(async () => makeMockDto());

    const result = await runSyncConfirmationRead({
      signal: controller.signal,
      fetchSnapshot,
      sleep,
    });

    expect(result).toBeNull();
    expect(fetchSnapshot).not.toHaveBeenCalled();
  });

  it('swallows transient errors and returns null', async () => {
    const controller = new AbortController();
    const sleep = vi.fn(async () => true);
    const fetchSnapshot = vi.fn(async () => {
      throw new Error('transient');
    });

    const result = await runSyncConfirmationRead({
      signal: controller.signal,
      fetchSnapshot,
      sleep,
    });

    expect(result).toBeNull();
  });
});

describe('DashboardLeftRail sync feedback', () => {
  it('omits status paragraph when syncMessage is empty (keeps compact rail height)', () => {
    const html = renderToStaticMarkup(
      React.createElement(DashboardLeftRail, {
        account: sampleAccount,
        rank: sampleRank,
        today: sampleToday,
        onSync: () => {},
      }),
    );

    expect(html).not.toContain(SYNC_IN_PROGRESS_MESSAGE);
    expect(html).not.toContain('role="status"');
  });

  it('renders discrete visual feedback below the sync button without duplicating role="status"', () => {
    const html = renderToStaticMarkup(
      React.createElement(DashboardLeftRail, {
        account: sampleAccount,
        rank: sampleRank,
        today: sampleToday,
        isSyncing: true,
        syncMessage: SYNC_IN_PROGRESS_MESSAGE,
        onSync: () => {},
      }),
    );

    expect(html).not.toContain('role="status"');
    expect(html).toContain(SYNC_IN_PROGRESS_MESSAGE);
    expect(html).toContain('Atualizando...');
  });
});
