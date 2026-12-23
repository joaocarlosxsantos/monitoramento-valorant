import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HenrikDevProvider } from '@/providers/henrikdev/provider';

describe('Stored MMR History v2 backfill & HenrikDevProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-23T18:00:00.000Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('chama /valorant/v2/by-puuid/stored-mmr-history com mesmo matchId e valida com Zod', async () => {
    vi.stubEnv('HENRIK_API_KEY', 'secret-key-do-not-log');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 200,
          data: [
            {
              match_id: 'match-shared-01',
              tier: { id: 18, name: 'Diamond 1' },
              map: { id: 'map-1', name: 'Ascent' },
              season: { id: 'act-3', short: 'e9a3' },
              rr: 54,
              last_change: 19,
              elo: 1554,
              refunded_rr: 0,
              was_derank_protected: false,
              date: '2026-12-19T16:00:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const provider = new HenrikDevProvider();
    const events = await provider.getStoredMmrHistory({
      region: 'br',
      platform: 'pc',
      puuid: 'puuid-123',
      size: 100,
      page: 1,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.henrikdev.xyz/valorant/v2/by-puuid/stored-mmr-history/br/pc/puuid-123?size=100&page=1',
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.matchId).toBe('match-shared-01');
    expect(events[0]?.eloAfter).toBe(1554);
    expect(events[0]?.rrDelta).toBe(19);
  });

  it('falha do endpoint stored não falha o sync nem aciona o circuit breaker', async () => {
    vi.resetModules();
    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const { ProviderError } = await import('@/providers/types');
    const circuitService = await import('@/services/circuit-breaker.service');
    const failureSpy = vi.spyOn(circuitService, 'recordProviderFailure');
    const { syncPlayerAccount } = await import('@/services/player-sync.service');

    const provider = new MockValorantProvider(() => new Date('2026-12-23T18:00:00.000Z'));

    // Current endpoint returns only today's event (does NOT cover 7-day window)
    vi.spyOn(provider, 'getMmrHistory').mockResolvedValue([
      {
        matchId: 'today-1',
        playedAt: '2026-12-23T15:00:00.000Z',
        seasonId: 'act-3',
        seasonShort: 'e9a3',
        mapId: null,
        mapName: 'Ascent',
        tierId: 22,
        tierName: 'Ascendant 2',
        rrAfter: 68,
        eloAfter: 1968,
        rrDelta: 20,
        refundedRr: 0,
      },
    ]);

    const storedSpy = vi
      .spyOn(provider, 'getStoredMmrHistory')
      .mockRejectedValue(
        new ProviderError('RATE_LIMITED', '429', { statusCode: 429, retryAfterSec: 60 }),
      );

    const result = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'ValPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(result.status).toBe('synced');
    expect(result.mmrEvents).toHaveLength(1);
    expect(storedSpy).toHaveBeenCalledTimes(1);
    expect(failureSpy).not.toHaveBeenCalled();

    const circuit = await circuitService.getCircuitStatus(provider.name);
    expect(circuit.isOpen).toBe(false);
  });

  it('não chama stored-mmr-history quando o histórico atual já cobre a janela de 7 dias', async () => {
    vi.resetModules();
    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const { syncPlayerAccount } = await import('@/services/player-sync.service');

    const provider = new MockValorantProvider(() => new Date('2026-12-23T18:00:00.000Z'));
    // MockValorantProvider fixture spans 9 days (> 7 days)
    const storedSpy = vi.spyOn(provider, 'getStoredMmrHistory');

    const result = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'Covered',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(result.status).toBe('synced');
    expect(storedSpy).not.toHaveBeenCalled();
  });

  it('deduplica matchId entre mmr-history atual e stored-mmr-history sem contar RR em dobro', async () => {
    vi.resetModules();
    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const { syncPlayerAccount } = await import('@/services/player-sync.service');
    const { computeDailyRrTimeline } = await import('@/domain/rr-timeline');
    const { computeTodaySummary } = await import('@/domain/today-summary');

    const provider = new MockValorantProvider(() => new Date('2026-12-23T18:00:00.000Z'));

    vi.spyOn(provider, 'getMmrHistory').mockResolvedValue([
      {
        matchId: 'dup-match-1',
        playedAt: '2026-12-23T15:00:00.000Z',
        seasonId: 'act-3',
        seasonShort: 'e9a3',
        mapId: null,
        mapName: 'Ascent',
        tierId: 22,
        tierName: 'Ascendant 2',
        rrAfter: 68,
        eloAfter: 1968,
        rrDelta: 22,
        refundedRr: 0,
      },
    ]);

    vi.spyOn(provider, 'getStoredMmrHistory').mockResolvedValue([
      {
        matchId: 'dup-match-1',
        playedAt: '2026-12-23T15:00:00.000Z',
        seasonId: 'act-3',
        seasonShort: 'e9a3',
        mapId: null,
        mapName: 'Ascent',
        tierId: 22,
        tierName: 'Ascendant 2',
        rrAfter: 68,
        eloAfter: 1968,
        rrDelta: 22,
        refundedRr: 0,
      },
      {
        matchId: 'old-match-2',
        playedAt: '2026-12-19T18:00:00.000Z',
        seasonId: 'act-3',
        seasonShort: 'e9a3',
        mapId: null,
        mapName: 'Bind',
        tierId: 22,
        tierName: 'Ascendant 2',
        rrAfter: 46,
        eloAfter: 1946,
        rrDelta: -18,
        refundedRr: 0,
      },
    ]);

    const synced = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'DedupUser',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    const events = synced.timelineMmrEvents ?? [];
    expect(events).toHaveLength(2);

    const now = new Date('2026-12-23T18:00:00.000Z');
    const todaySummary = computeTodaySummary({
      mmrEvents: events,
      matches: [],
      currentElo: 1968,
      timezone: 'America/Sao_Paulo',
      now,
    });
    const timeline = computeDailyRrTimeline({
      mmrEvents: events,
      todaySummary,
      timezone: 'America/Sao_Paulo',
      now,
    });

    expect(timeline.days.find((d) => d.localDate === '2026-12-23')?.rrNet).toBe(22);
    expect(timeline.days.find((d) => d.localDate === '2026-12-19')?.rrNet).toBe(-18);
    expect(timeline.totalRrNet).toBe(4);
    expect(timeline.totalMatchesCount).toBe(2);
  });
});
