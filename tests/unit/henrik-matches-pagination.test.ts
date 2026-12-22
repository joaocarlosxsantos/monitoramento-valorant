import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HenrikDevProvider } from '@/providers/henrikdev/provider';
import * as mappers from '@/providers/henrikdev/mappers';
import { HenrikMatchesV4ResponseSchema } from '@/providers/henrikdev/schemas';

vi.mock('@/providers/henrikdev/mappers', async (orig) => ({
  ...(await orig<typeof mappers>()),
  mapHenrikMatches: vi.fn((res: { data: Array<{ metadata: { match_id: string } }> }) =>
    res.data.map((m) => ({ matchId: m.metadata.match_id })),
  ),
}));
vi.spyOn(HenrikMatchesV4ResponseSchema, 'safeParse').mockImplementation(
  (raw) => ({ success: true, data: raw }) as never,
);

const page = (from: number, n: number) =>
  new Response(
    JSON.stringify({ data: Array.from({ length: n }, (_, i) => ({ metadata: { match_id: `m${from + i}` } })) }),
    { status: 200 },
  );
const fetchMock = vi.fn();
const get = () =>
  new HenrikDevProvider().getRecentMatches({ region: 'br', platform: 'pc', puuid: 'abc', size: 20 });
const starts = () => fetchMock.mock.calls.map((c) => new URL(String(c[0])).searchParams.get('start'));

beforeEach(() => {
  vi.stubEnv('HENRIK_API_KEY', 'test-key');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('HenrikDev matches pagination', () => {
  it('pede a segunda página com start=10 até completar o size', async () => {
    fetchMock.mockResolvedValueOnce(page(0, 10)).mockResolvedValueOnce(page(10, 10));
    expect(await get()).toHaveLength(20);
    expect(starts()).toEqual([null, '10']);
  });

  it('para quando a página vem incompleta', async () => {
    fetchMock.mockResolvedValueOnce(page(0, 7));
    expect(await get()).toHaveLength(7);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('mantém a primeira página se a segunda bater no limite', async () => {
    fetchMock.mockResolvedValueOnce(page(0, 10)).mockResolvedValueOnce(new Response('', { status: 429 }));
    expect(await get()).toHaveLength(10);
  });

  it('não repete partida que mudou de página entre as chamadas', async () => {
    fetchMock.mockResolvedValueOnce(page(0, 10)).mockResolvedValueOnce(page(9, 10));
    expect(await get()).toHaveLength(19);
  });
});
