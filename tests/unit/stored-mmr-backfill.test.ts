import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/domain/rr-timeline';
import '@/domain/today-summary';
import '@/providers/mock/provider';
import type { MmrEvent } from '@/domain/types';
import { HenrikDevProvider } from '@/providers/henrikdev/provider';
import { resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import { resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

const mmrRepoState = vi.hoisted(() => ({
  current: null as {
    upsertMmrEvents: (puuid: string, events: MmrEvent[], rawSource?: string) => Promise<void>;
    getMmrEventsSince: (puuid: string, since: Date) => Promise<MmrEvent[]>;
    getRecentMmrEvents: (puuid: string, limit?: number) => Promise<MmrEvent[]>;
  } | null,
}));

vi.mock('@/db/repositories/mmr.repo', () => ({
  upsertMmrEvents: (puuid: string, events: MmrEvent[], rawSource?: string) =>
    mmrRepoState.current ? mmrRepoState.current.upsertMmrEvents(puuid, events, rawSource) : Promise.resolve(),
  getMmrEventsSince: (puuid: string, since: Date) =>
    mmrRepoState.current ? mmrRepoState.current.getMmrEventsSince(puuid, since) : Promise.resolve([]),
  getRecentMmrEvents: (puuid: string, limit?: number) =>
    mmrRepoState.current ? mmrRepoState.current.getRecentMmrEvents(puuid, limit) : Promise.resolve([]),
  getMmrEventsByMatchIds: async () => [],
}));

function buildDailyEvents(dates: string[], gamesPerDay: number, deltaPerGame: number): MmrEvent[] {
  const events: MmrEvent[] = [];
  let elo = 1200;
  for (const date of dates) {
    for (let g = 0; g < gamesPerDay; g++) {
      elo += deltaPerGame;
      const hour = 14 + g;
      events.push({
        matchId: `m-${date}-${g}`,
        playedAt: `${date}T${String(hour).padStart(2, '0')}:00:00.000Z`,
        seasonId: 'act-3',
        seasonShort: 'e9a3',
        mapId: 'map-1',
        mapName: 'Ascent',
        tierId: 18,
        tierName: 'Diamond 1',
        rrAfter: elo % 100,
        eloAfter: elo,
        rrDelta: deltaPerGame,
        refundedRr: 0,
      });
    }
  }
  return events.sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime());
}

function createInMemoryMmrRepo() {
  const store = new Map<string, MmrEvent>();
  const upsertLog: Array<{ count: number; matchIds: string[] }> = [];

  return {
    store,
    upsertLog,
    mock: {
      upsertMmrEvents: vi.fn(async (puuid: string, events: MmrEvent[]) => {
        upsertLog.push({ count: events.length, matchIds: events.map((e) => e.matchId) });
        for (const ev of events) {
          const key = `${puuid}:${ev.matchId}`;
          if (!store.has(key)) {
            store.set(key, ev);
          }
        }
      }),
      getMmrEventsSince: vi.fn(async (puuid: string, since: Date) => {
        const prefix = `${puuid}:`;
        const sinceMs = since.getTime();
        return Array.from(store.entries())
          .filter(([k, ev]) => k.startsWith(prefix) && new Date(ev.playedAt).getTime() >= sinceMs)
          .map(([, ev]) => ev)
          .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime());
      }),
      getRecentMmrEvents: vi.fn(async (puuid: string, limit = 30) => {
        const prefix = `${puuid}:`;
        return Array.from(store.entries())
          .filter(([k]) => k.startsWith(prefix))
          .map(([, ev]) => ev)
          .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime())
          .slice(0, limit);
      }),
    },
  };
}

describe('Stored MMR History v2 backfill & HenrikDevProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-23T18:00:00.000Z') });
    mmrRepoState.current = null;
    resetCircuitBreakerForTests();
    resetSyncStateForTests();
    resetRateLimitBucketsForTests();
  });

  afterEach(() => {
    mmrRepoState.current = null;
    resetCircuitBreakerForTests();
    resetSyncStateForTests();
    resetRateLimitBucketsForTests();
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
    resetCircuitBreakerForTests();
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

  it('chama stored-mmr-history exatamente 1 vez em todo sync, sempre após gravar o endpoint atual', async () => {
    resetCircuitBreakerForTests();
    const repo = createInMemoryMmrRepo();
    mmrRepoState.current = repo.mock;

    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const { syncPlayerAccount } = await import('@/services/player-sync.service');

    const callOrder: string[] = [];
    repo.mock.upsertMmrEvents.mockImplementation(async (puuid: string, events: MmrEvent[]) => {
      callOrder.push(`upsert:${events.length}`);
      for (const ev of events) {
        const key = `${puuid}:${ev.matchId}`;
        if (!repo.store.has(key)) {
          repo.store.set(key, ev);
        }
      }
    });

    const provider = new MockValorantProvider(() => new Date('2026-12-23T18:00:00.000Z'));
    // Even though MockValorantProvider fixture spans 9 days (> 7 days), stored must still run once.
    const storedSpy = vi.spyOn(provider, 'getStoredMmrHistory').mockImplementation(async () => {
      callOrder.push('stored');
      return [];
    });

    const result = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'Covered',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(result.status).toBe('synced');
    expect(storedSpy).toHaveBeenCalledTimes(1);
    expect(callOrder[0]?.startsWith('upsert:')).toBe(true);
    expect(callOrder[1]).toBe('stored');

    mmrRepoState.current = null;
  });

  it('dois syncs separados por dias não deixam buraco no total da linha do tempo', async () => {
    resetCircuitBreakerForTests();
    const repo = createInMemoryMmrRepo();
    mmrRepoState.current = repo.mock;

    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const { syncPlayerAccount } = await import('@/services/player-sync.service');
    const { computeDailyRrTimeline } = await import('@/domain/rr-timeline');
    const { computeTodaySummary } = await import('@/domain/today-summary');

    const allEvents = buildDailyEvents(
      [
        '2026-12-17',
        '2026-12-18',
        '2026-12-19',
        '2026-12-20',
        '2026-12-21',
        '2026-12-22',
        '2026-12-23',
        '2026-12-24',
        '2026-12-25',
        '2026-12-26',
        '2026-12-27',
      ],
      5,
      10,
    );

    const provider = new MockValorantProvider(() => new Date());
    const eventsUntil = (cutoffIso: string) =>
      allEvents.filter((ev) => ev.playedAt <= cutoffIso);

    // Current endpoint returns only the last 10 events (2 days); stored returns up to 100.
    const currentSpy = vi.spyOn(provider, 'getMmrHistory');
    const storedSpy = vi.spyOn(provider, 'getStoredMmrHistory');

    // Sync 1: 2026-12-23
    const day1 = new Date('2026-12-23T20:00:00.000Z');
    vi.setSystemTime(day1);
    const availableDay1 = eventsUntil('2026-12-23T23:59:59.000Z');
    currentSpy.mockResolvedValue(availableDay1.slice(0, 10));
    storedSpy.mockResolvedValue(availableDay1);

    const sync1 = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'GapPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(sync1.status).toBe('synced');
    expect(storedSpy).toHaveBeenCalledTimes(1);
    const tl1 = computeDailyRrTimeline({
      mmrEvents: sync1.timelineMmrEvents ?? [],
      todaySummary: computeTodaySummary({
        mmrEvents: sync1.timelineMmrEvents ?? [],
        matches: [],
        currentElo: availableDay1[0]!.eloAfter,
        timezone: 'America/Sao_Paulo',
        now: day1,
      }),
      timezone: 'America/Sao_Paulo',
      now: day1,
    });
    expect(tl1.totalRrNet).toBe(350);
    expect(tl1.totalMatchesCount).toBe(35);

    // Sync 2: 2026-12-27 (4 days later; 24/12 and 25/12 would be a gap without stored backfill)
    const day2 = new Date('2026-12-27T20:00:00.000Z');
    vi.setSystemTime(day2);
    const availableDay2 = eventsUntil('2026-12-27T23:59:59.000Z');
    currentSpy.mockResolvedValue(availableDay2.slice(0, 10));
    storedSpy.mockResolvedValue(availableDay2);

    const sync2 = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'GapPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(sync2.status).toBe('synced');
    expect(storedSpy).toHaveBeenCalledTimes(2);

    const tl2 = computeDailyRrTimeline({
      mmrEvents: sync2.timelineMmrEvents ?? [],
      todaySummary: computeTodaySummary({
        mmrEvents: sync2.timelineMmrEvents ?? [],
        matches: [],
        currentElo: availableDay2[0]!.eloAfter,
        timezone: 'America/Sao_Paulo',
        now: day2,
      }),
      timezone: 'America/Sao_Paulo',
      now: day2,
    });

    expect(tl2.days.find((d) => d.localDate === '2026-12-24')?.rrNet).toBe(50);
    expect(tl2.days.find((d) => d.localDate === '2026-12-25')?.rrNet).toBe(50);
    expect(tl2.totalRrNet).toBe(350);
    expect(tl2.totalMatchesCount).toBe(35);

    mmrRepoState.current = null;
  });

  it('falha do stored no segundo sync não derruba nem abre circuit breaker, e terceiro sync cura o buraco', async () => {
    resetCircuitBreakerForTests();
    const repo = createInMemoryMmrRepo();
    mmrRepoState.current = repo.mock;

    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const { ProviderError } = await import('@/providers/types');
    const circuitService = await import('@/services/circuit-breaker.service');
    const failureSpy = vi.spyOn(circuitService, 'recordProviderFailure');
    const { syncPlayerAccount } = await import('@/services/player-sync.service');
    const { computeDailyRrTimeline } = await import('@/domain/rr-timeline');
    const { computeTodaySummary } = await import('@/domain/today-summary');

    const allEvents = buildDailyEvents(
      [
        '2026-12-17',
        '2026-12-18',
        '2026-12-19',
        '2026-12-20',
        '2026-12-21',
        '2026-12-22',
        '2026-12-23',
        '2026-12-24',
        '2026-12-25',
        '2026-12-26',
        '2026-12-27',
      ],
      5,
      10,
    );

    const provider = new MockValorantProvider(() => new Date());
    const eventsUntil = (cutoffIso: string) =>
      allEvents.filter((ev) => ev.playedAt <= cutoffIso);

    const currentSpy = vi.spyOn(provider, 'getMmrHistory');
    const storedSpy = vi.spyOn(provider, 'getStoredMmrHistory');

    // Sync 1: 2026-12-23 (ok)
    const day1 = new Date('2026-12-23T20:00:00.000Z');
    vi.setSystemTime(day1);
    const availableDay1 = eventsUntil('2026-12-23T23:59:59.000Z');
    currentSpy.mockResolvedValue(availableDay1.slice(0, 10));
    storedSpy.mockResolvedValue(availableDay1);

    const sync1 = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'HealPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });
    expect(sync1.status).toBe('synced');
    expect(storedSpy).toHaveBeenCalledTimes(1);

    // Sync 2: 2026-12-27 (stored fails; current rows are written; gap remains temporarily)
    const day2 = new Date('2026-12-27T20:00:00.000Z');
    vi.setSystemTime(day2);
    const availableDay2 = eventsUntil('2026-12-27T23:59:59.000Z');
    currentSpy.mockResolvedValue(availableDay2.slice(0, 10));
    storedSpy.mockRejectedValueOnce(
      new ProviderError('UPSTREAM_UNAVAILABLE', '503', { statusCode: 503 }),
    );

    const sync2 = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'HealPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(sync2.status).toBe('synced');
    expect(storedSpy).toHaveBeenCalledTimes(2);
    expect(failureSpy).not.toHaveBeenCalled();
    expect((await circuitService.getCircuitStatus(provider.name)).isOpen).toBe(false);

    const tl2 = computeDailyRrTimeline({
      mmrEvents: sync2.timelineMmrEvents ?? [],
      todaySummary: computeTodaySummary({
        mmrEvents: sync2.timelineMmrEvents ?? [],
        matches: [],
        currentElo: availableDay2[0]!.eloAfter,
        timezone: 'America/Sao_Paulo',
        now: day2,
      }),
      timezone: 'America/Sao_Paulo',
      now: day2,
    });
    expect(tl2.days.find((d) => d.localDate === '2026-12-24')?.rrNet).toBeNull();
    expect(tl2.days.find((d) => d.localDate === '2026-12-25')?.rrNet).toBeNull();
    expect(tl2.totalRrNet).toBe(250);

    // Sync 3: 2026-12-27 later (stored succeeds and heals the gap)
    const day2Later = new Date('2026-12-27T20:10:00.000Z');
    vi.setSystemTime(day2Later);
    storedSpy.mockResolvedValueOnce(availableDay2);

    const sync3 = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'HealPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(sync3.status).toBe('synced');
    expect(storedSpy).toHaveBeenCalledTimes(3);

    const tl3 = computeDailyRrTimeline({
      mmrEvents: sync3.timelineMmrEvents ?? [],
      todaySummary: computeTodaySummary({
        mmrEvents: sync3.timelineMmrEvents ?? [],
        matches: [],
        currentElo: availableDay2[0]!.eloAfter,
        timezone: 'America/Sao_Paulo',
        now: day2Later,
      }),
      timezone: 'America/Sao_Paulo',
      now: day2Later,
    });

    expect(tl3.days.find((d) => d.localDate === '2026-12-24')?.rrNet).toBe(50);
    expect(tl3.days.find((d) => d.localDate === '2026-12-25')?.rrNet).toBe(50);
    expect(tl3.totalRrNet).toBe(350);
    expect(tl3.totalMatchesCount).toBe(35);

    mmrRepoState.current = null;
  });

  it('deduplica matchId entre mmr-history atual e stored-mmr-history sem contar RR em dobro', async () => {
    resetCircuitBreakerForTests();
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

  it('usa timeout curto (4 s) e não faz retry em 503 ou erro de rede no stored-mmr-history', async () => {
    vi.stubEnv('HENRIK_API_KEY', 'secret-key-do-not-log');
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new HenrikDevProvider();

    await expect(
      provider.getStoredMmrHistory({
        region: 'br',
        platform: 'pc',
        puuid: 'puuid-123',
      }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', statusCode: 503 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(timeoutSpy).toHaveBeenLastCalledWith(4000);

    await expect(
      provider.getStoredMmrHistory({
        region: 'br',
        platform: 'pc',
        puuid: 'puuid-123',
      }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(timeoutSpy).toHaveBeenLastCalledWith(4000);
  });

  it('mantém timeout padrão (8 s) e 1 retry em 503 nas demais chamadas da HenrikDev', async () => {
    vi.useRealTimers();
    vi.stubEnv('HENRIK_API_KEY', 'secret-key-do-not-log');
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    const provider = new HenrikDevProvider();

    await expect(
      provider.getCurrentMmr({
        region: 'br',
        platform: 'pc',
        puuid: 'puuid-123',
      }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', statusCode: 503 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(timeoutSpy).toHaveBeenCalledWith(8000);
  });

  it('timeout no stored-mmr-history não quebra o sync nem aciona o circuit breaker', async () => {
    resetCircuitBreakerForTests();
    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const { ProviderError } = await import('@/providers/types');
    const circuitService = await import('@/services/circuit-breaker.service');
    const failureSpy = vi.spyOn(circuitService, 'recordProviderFailure');
    const { syncPlayerAccount } = await import('@/services/player-sync.service');

    const provider = new MockValorantProvider(() => new Date('2026-12-23T18:00:00.000Z'));
    const storedSpy = vi
      .spyOn(provider, 'getStoredMmrHistory')
      .mockRejectedValue(new ProviderError('TIMEOUT', 'Tempo limite excedido ao consultar a HenrikDev API.'));

    const result = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'TimeoutUser',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
    });

    expect(result.status).toBe('synced');
    expect(storedSpy).toHaveBeenCalledTimes(1);
    expect(failureSpy).not.toHaveBeenCalled();
    expect((await circuitService.getCircuitStatus(provider.name)).isOpen).toBe(false);
  });
});
