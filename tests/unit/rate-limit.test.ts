import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('extractClientIp', () => {
  it('prefers platform headers and never trusts the client-controlled left side of x-forwarded-for', async () => {
    const { extractClientIp } = await import('@/services/rate-limit.service');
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
    vi.resetModules();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock('@/providers/factory');
  });

  it('allows 10 cold misses per minute per IP; cached hits do not consume', async () => {
    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const provider = Object.assign(new MockValorantProvider(), { isDemoData: false });
    vi.doMock('@/providers/factory', () => ({
      selectValorantProvider: () => ({ provider, isDemoData: false, demoReason: null }),
    }));
    const { getPlayerDashboard, forceSyncPlayerDashboard } = await import('@/services/player-dashboard.service');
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
