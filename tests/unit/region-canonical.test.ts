import { afterEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { findAccountByLookup } from '@/db/repositories/accounts.repo';
import { MockValorantProvider } from '@/providers/mock/provider';
import type { ValorantDataProvider } from '@/providers/types';
import {
  forceSyncPlayerDashboard,
  getPlayerDashboard,
  resetDashboardCachesForTests,
} from '@/services/player-dashboard.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import { resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

const testState = vi.hoisted(() => ({
  provider: null as ValorantDataProvider | null,
  db: null as unknown,
}));

vi.mock('@/providers/factory', () => ({
  selectValorantProvider: () => testState.provider!,
}));

vi.mock('@/db/index', () => ({
  getDb: () => testState.db,
}));

afterEach(() => {
  testState.provider = null;
  testState.db = null;
  resetDashboardCachesForTests();
  resetSyncStateForTests();
  resetRateLimitBucketsForTests();
});

describe('a região pedida não muda a identidade da conta', () => {
  it('cooldown e cache valem em /br/ e /na/ quando a conta é canônica em na', async () => {
    const mock = new MockValorantProvider();
    const original = mock.getAccountByRiotId.bind(mock);
    const getAccount = vi.fn(async (input: Parameters<typeof original>[0]) => ({
      ...(await original(input)),
      region: 'na' as const,
    }));
    testState.provider = Object.assign(mock, { getAccountByRiotId: getAccount });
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
    testState.db = chain;

    await findAccountByLookup({ platform: 'pc', name: 'Region Test', tag: 'T01', region: 'br' } as never);

    const query = new PgDialect().sqlToQuery(where!);
    expect(query.sql).not.toContain('"region"');
    expect(query.sql).toContain('"normalized_name"');
  });
});
