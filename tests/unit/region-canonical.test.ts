import { afterEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

afterEach(() => {
  vi.doUnmock('@/providers/factory');
  vi.doUnmock('@/db/index');
  vi.resetModules();
});

describe('a região pedida não muda a identidade da conta', () => {
  it('cooldown e cache valem em /br/ e /na/ quando a conta é canônica em na', async () => {
    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const mock = new MockValorantProvider();
    const original = mock.getAccountByRiotId.bind(mock);
    const getAccount = vi.fn(async (input: Parameters<typeof original>[0]) => ({
      ...(await original(input)),
      region: 'na' as const,
    }));
    const provider = Object.assign(mock, { getAccountByRiotId: getAccount });
    vi.doMock('@/providers/factory', () => ({
      selectValorantProvider: () => provider,
    }));
    const { getPlayerDashboard, forceSyncPlayerDashboard } = await import('@/services/player-dashboard.service');
    const base = { name: 'Region Test', tag: 'T01', timezone: 'America/Sao_Paulo', queue: 'competitive' as const, limit: 20 };

    await forceSyncPlayerDashboard({ ...base, region: 'br' });
    await expect(forceSyncPlayerDashboard({ ...base, region: 'br' })).rejects.toMatchObject({ code: 'SYNC_COOLDOWN' });
    await expect(forceSyncPlayerDashboard({ ...base, region: 'na' })).rejects.toMatchObject({ code: 'SYNC_COOLDOWN' });

    const { dto } = await getPlayerDashboard({ ...base, region: 'na', queue: 'competitive' });
    expect(dto.meta.canonicalRegion).toBe('na');
    expect(getAccount).toHaveBeenCalledTimes(1);
  });

  it('a busca no banco não filtra por região', async () => {
    let where: SQL | undefined;
    const chain = {
      select: () => chain,
      from: () => chain,
      where: (condition: SQL) => ((where = condition), chain),
      orderBy: () => chain,
      limit: async () => [],
    };
    vi.doMock('@/db/index', () => ({ getDb: () => chain }));
    const { findAccountByLookup } = await import('@/db/repositories/accounts.repo');

    await findAccountByLookup({ platform: 'pc', name: 'Region Test', tag: 'T01', region: 'br' } as never);

    const query = new PgDialect().sqlToQuery(where!);
    expect(query.sql).not.toContain('"region"');
    expect(query.sql).toContain('"normalized_name"');
  });
});
