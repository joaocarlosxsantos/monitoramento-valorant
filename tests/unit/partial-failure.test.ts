import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockValorantProvider } from '@/providers/mock/provider';
import { ProviderError } from '@/providers/types';
import { getCircuitStatus, resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
import {
  forceSyncPlayerDashboard,
  getPlayerDashboard,
  resetDashboardCachesForTests,
} from '@/services/player-dashboard.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import { resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

const providerState = vi.hoisted(() => ({ current: null as MockValorantProvider | null }));

vi.mock('@/providers/factory', () => ({
  selectValorantProvider: () => providerState.current!,
}));

const query = { region: 'br', name: 'Real Player', tag: 'BR1', timezone: 'America/Sao_Paulo', limit: 20 } as const;

function setup() {
  resetCircuitBreakerForTests();
  resetDashboardCachesForTests();
  resetSyncStateForTests();
  resetRateLimitBucketsForTests();
  const provider = new MockValorantProvider();
  providerState.current = provider;
  const failMmr = () =>
    vi
      .spyOn(provider, 'getCurrentMmr')
      .mockRejectedValue(new ProviderError('RATE_LIMITED', '429', { statusCode: 429, retryAfterSec: 30 }));
  const get = (allowRevalidate = false) =>
    getPlayerDashboard({ ...query, queue: 'competitive', allowRevalidate });
  return { provider, failMmr, get };
}

describe('429 only on the MMR call', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-07-22T18:00:00Z') }));
  afterEach(() => {
    vi.useRealTimers();
    resetCircuitBreakerForTests();
    resetDashboardCachesForTests();
    resetSyncStateForTests();
    resetRateLimitBucketsForTests();
  });

  it('keeps the previous rank as stale cache and opens the circuit', async () => {
    const { get, failMmr, provider } = setup();
    const good = (await get()).dto;
    expect(good.rank.currentRr).toBeGreaterThan(0);

    vi.advanceTimersByTime(10 * 60_000);
    failMmr();
    const staleRes = await get(true);
    await staleRes.revalidate?.();

    expect(staleRes.dto.meta.syncStatus).toBe('stale');
    expect(staleRes.dto.rank).toEqual(good.rank);
    expect((await getCircuitStatus(provider.name)).isOpen).toBe(true);

    const forced = await forceSyncPlayerDashboard(query);
    expect(forced.status === 'ok' && forced.dto.meta.dataSource).toBe('cache-fallback');
    expect(forced.status === 'ok' && forced.dto.rank).toEqual(good.rank);
  });

  it('returns a friendly 429 instead of Unranked when there is no cache', async () => {
    const { get, failMmr } = setup();
    failMmr();
    await expect(get()).rejects.toMatchObject({ code: 'RATE_LIMITED', statusCode: 429 });
  });
});
