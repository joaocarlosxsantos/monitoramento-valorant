import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const query = { region: 'br', name: 'Real Player', tag: 'BR1', timezone: 'America/Sao_Paulo', limit: 20 } as const;

async function setup() {
  vi.resetModules();
  const { MockValorantProvider } = await import('@/providers/mock/provider');
  const { ProviderError } = await import('@/providers/types');
  const provider = new MockValorantProvider();
  vi.doMock('@/providers/factory', () => ({
    selectValorantProvider: () => provider,
  }));
  const dashboard = await import('@/services/player-dashboard.service');
  const circuit = await import('@/services/circuit-breaker.service');
  const failMmr = () =>
    vi
      .spyOn(provider, 'getCurrentMmr')
      .mockRejectedValue(new ProviderError('RATE_LIMITED', '429', { statusCode: 429, retryAfterSec: 30 }));
  const get = (allowRevalidate = false) =>
    dashboard.getPlayerDashboard({ ...query, queue: 'competitive', allowRevalidate });
  return { provider, dashboard, circuit, failMmr, get };
}

describe('429 only on the MMR call', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-07-22T18:00:00Z') }));
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock('@/providers/factory');
  });

  it('keeps the previous rank as stale cache and opens the circuit', async () => {
    const { get, failMmr, circuit, provider, dashboard } = await setup();
    const good = (await get()).dto;
    expect(good.rank.currentRr).toBeGreaterThan(0);

    vi.advanceTimersByTime(10 * 60_000);
    failMmr();
    const staleRes = await get(true);
    await staleRes.revalidate?.();

    expect(staleRes.dto.meta.syncStatus).toBe('stale');
    expect(staleRes.dto.rank).toEqual(good.rank);
    expect((await circuit.getCircuitStatus(provider.name)).isOpen).toBe(true);

    const forced = await dashboard.forceSyncPlayerDashboard(query);
    expect(forced.status === 'ok' && forced.dto.meta.dataSource).toBe('cache-fallback');
    expect(forced.status === 'ok' && forced.dto.rank).toEqual(good.rank);
  });

  it('returns a friendly 429 instead of Unranked when there is no cache', async () => {
    const { get, failMmr } = await setup();
    failMmr();
    await expect(get()).rejects.toMatchObject({ code: 'RATE_LIMITED', statusCode: 429 });
  });
});
