import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/player/[region]/[name]/[tag]/route';
import { parseRiotIdInput, PlayerPathParamsSchema, PlayerQuerySchema } from '@/domain/validators';
import { HenrikDevProvider } from '@/providers/henrikdev/provider';

vi.mock('@/providers/factory', async () => {
  const { MockValorantProvider } = await import('@/providers/mock/provider');
  return { selectValorantProvider: () => new MockValorantProvider() };
});

describe('Riot ID with a space: CAM Nagato#031', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('parses the search input and keeps the leading zero in the tag', () => {
    expect(parseRiotIdInput('CAM Nagato#031')).toEqual({ name: 'CAM Nagato', tag: '031' });
    expect(parseRiotIdInput('semtag')).toBeNull();
    expect(PlayerPathParamsSchema.parse({ region: 'br', name: 'CAM Nagato', tag: '031' })).toEqual({
      region: 'br',
      name: 'CAM Nagato',
      tag: '031',
    });
  });

  it.each(['CAM%20Nagato', 'CAM Nagato'])('GET /api/player/br/%s/031 returns the player', async (name) => {
    const response = await GET(new Request('http://localhost/api/player/br/CAM%20Nagato/031'), {
      params: Promise.resolve({ region: 'br', name, tag: '031' }),
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.account).toMatchObject({ gameName: 'CAM Nagato', tagLine: '031' });
  });

  it('encodes the space exactly once in the HenrikDev URL', async () => {
    vi.stubEnv('HENRIK_API_KEY', 'test-key');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      new HenrikDevProvider().getAccountByRiotId({ name: 'CAM Nagato', tag: '031' }),
    ).rejects.toThrow();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.henrikdev.xyz/valorant/v1/account/CAM%20Nagato/031',
    );
  });

  it('keeps the zod 4 region message and timezone default', () => {
    const region = PlayerPathParamsSchema.safeParse({ region: 'mars', name: 'CAM Nagato', tag: '031' });
    expect(region.error?.issues[0]?.message).toBe('Região inválida. Use: br, na, eu, ap, kr ou latam.');
    expect(PlayerQuerySchema.parse({}).tz).toBe('America/Sao_Paulo');
  });
});
