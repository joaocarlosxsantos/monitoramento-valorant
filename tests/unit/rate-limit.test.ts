import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockValorantProvider } from '@/providers/mock/provider';
import {
  forceSyncPlayerDashboard,
  getPlayerDashboard,
  resetDashboardCachesForTests,
} from '@/services/player-dashboard.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import { extractClientIp, resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

const providerState = vi.hoisted(() => ({ current: null as MockValorantProvider | null }));

vi.mock('@/providers/factory', () => ({
  selectValorantProvider: () => providerState.current!,
}));

describe('extractClientIp', () => {
  it('prefers platform headers and never trusts the client-controlled left side of x-forwarded-for', () => {
    const spoofed = { 'x-forwarded-for': '6.6.6.6, 2.2.2.2' };
    expect(extractClientIp(new Headers({ ...spoofed, 'x-vercel-forwarded-for': '1.1.1.1', 'x-real-ip': '3.3.3.3' }))).toBe('1.1.1.1');
    expect(extractClientIp(new Headers({ ...spoofed, 'x-real-ip': '3.3.3.3' }))).toBe('3.3.3.3');
    expect(extractClientIp(new Headers(spoofed))).toBe('2.2.2.2');
    expect(extractClientIp(new Headers())).toBe('127.0.0.1');
  });
});

describe('cold miss limit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T15:00:05Z'));
    providerState.current = new MockValorantProvider();
    resetRateLimitBucketsForTests();
    resetDashboardCachesForTests();
    resetSyncStateForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetRateLimitBucketsForTests();
    resetDashboardCachesForTests();
    resetSyncStateForTests();
  });

  it('allows 10 cold misses per minute per IP; cached hits do not consume', async () => {
    const get = (name: string, clientIp = '9.9.9.9') =>
      getPlayerDashboard({ region: 'br', name, tag: 'BR1', timezone: 'America/Sao_Paulo', queue: 'competitive', limit: 20, clientIp });

    for (let i = 0; i < 10; i++) await get('Player ' + i);
    await expect(get('Player 0')).resolves.toBeDefined();
    await expect(get('Player 10')).rejects.toMatchObject({ code: 'RATE_LIMITED', statusCode: 429 });
    await expect(
      forceSyncPlayerDashboard({ region: 'br', name: 'Player 11', tag: 'BR1', timezone: 'America/Sao_Paulo', limit: 20, clientIp: '9.9.9.9' }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(get('Player 10', '8.8.8.8')).resolves.toBeDefined();
  });
});
