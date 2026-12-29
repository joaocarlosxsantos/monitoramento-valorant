import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  forceSyncPlayerDashboard,
  getPlayerDashboard,
  resetDashboardCachesForTests,
} from '@/services/player-dashboard.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';

describe('sem HENRIK_API_KEY', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetDashboardCachesForTests();
    resetSyncStateForTests();
  });

  it('falha com erro de configuração, sem dados falsos', async () => {
    vi.stubEnv('HENRIK_API_KEY', '');
    vi.stubEnv('DATABASE_URL', '');
    resetDashboardCachesForTests();
    resetSyncStateForTests();
    const input = { region: 'br' as const, name: 'Sem Chave', tag: 'T01', timezone: 'America/Sao_Paulo', queue: 'competitive' as const, limit: 20 };
    const expected = { code: 'UPSTREAM_UNAVAILABLE', statusCode: 503, message: expect.stringContaining('HENRIK_API_KEY') };

    await expect(getPlayerDashboard(input)).rejects.toMatchObject(expected);
    await expect(forceSyncPlayerDashboard(input)).rejects.toMatchObject(expected);
  });
});
