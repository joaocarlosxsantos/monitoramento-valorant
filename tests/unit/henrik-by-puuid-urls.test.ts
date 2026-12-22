import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HenrikDevProvider } from '@/providers/henrikdev/provider';

const BASE = 'https://api.henrikdev.xyz';
const player = { region: 'br', platform: 'pc', puuid: 'abc-123' } as const;

describe('HenrikDev by-puuid URLs', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('HENRIK_API_KEY', 'test-key');
    // 404 fails fast (no retry); only the requested URL matters here.
    fetchMock.mockReset().mockResolvedValue(new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const requestedUrl = async (call: Promise<unknown>) => {
    await expect(call).rejects.toThrow();
    return fetchMock.mock.calls.at(-1)?.[0];
  };

  it('puts by-puuid before the resource for MMR', async () => {
    expect(await requestedUrl(new HenrikDevProvider().getCurrentMmr(player))).toBe(
      `${BASE}/valorant/v3/by-puuid/mmr/br/pc/abc-123`,
    );
  });

  it('puts by-puuid before the resource for MMR history', async () => {
    expect(await requestedUrl(new HenrikDevProvider().getMmrHistory(player))).toBe(
      `${BASE}/valorant/v2/by-puuid/mmr-history/br/pc/abc-123`,
    );
  });

  it.each([
    [undefined, 10],
    [20, 10],
    [5, 5],
  ])('requests matches with size %s as %s', async (size, sent) => {
    expect(await requestedUrl(new HenrikDevProvider().getRecentMatches({ ...player, size }))).toBe(
      `${BASE}/valorant/v4/by-puuid/matches/br/pc/abc-123?size=${sent}`,
    );
  });
});
