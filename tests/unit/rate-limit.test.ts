import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockValorantProvider } from '@/providers/mock/provider';
import {
  forceSyncPlayerDashboard,
  getPlayerDashboard,
  resetDashboardCachesForTests,
} from '@/services/player-dashboard.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import {
  consumeHenrikGlobalQuota,
  extractClientIp,
  hashIp,
  HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE,
  normalizeIpForRateLimit,
  resetRateLimitBucketsForTests,
} from '@/services/rate-limit.service';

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

describe('IPv6 /64 grouping for rate limit', () => {
  beforeEach(() => {
    resetRateLimitBucketsForTests();
  });
  afterEach(() => {
    resetRateLimitBucketsForTests();
  });

  it('normalizes IPv6 addresses to their /64 prefix and maps IPv4-mapped IPv6 to IPv4', () => {
    expect(normalizeIpForRateLimit('2001:db8:abcd:12::1')).toBe('2001:0db8:abcd:0012::/64');
    expect(normalizeIpForRateLimit('2001:0db8:abcd:0012:ffff:ffff:ffff:9999')).toBe(
      '2001:0db8:abcd:0012::/64',
    );
    expect(normalizeIpForRateLimit('[2001:db8:abcd:12::42]:443')).toBe('2001:0db8:abcd:0012::/64');
    expect(normalizeIpForRateLimit('2001:db8:abcd:13::1')).toBe('2001:0db8:abcd:0013::/64');
    expect(normalizeIpForRateLimit('::ffff:192.0.2.10')).toBe('192.0.2.10');
    expect(normalizeIpForRateLimit('192.0.2.10:51234')).toBe('192.0.2.10');
  });

  it('hashes different hosts in the same IPv6 /64 identically and shares the per-IP quota bucket', async () => {
    expect(hashIp('2001:db8:abcd:12::1')).toBe(hashIp('2001:db8:abcd:12:cafe:babe:1234:5678'));
    expect(hashIp('2001:db8:abcd:12::1')).not.toBe(hashIp('2001:db8:abcd:13::1'));
    expect(hashIp('::ffff:203.0.113.5')).toBe(hashIp('203.0.113.5'));

    const nowMs = new Date('2026-12-23T12:00:05.000Z').getTime();
    for (let i = 0; i < HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE; i++) {
      const rotatingIpv6 = `2001:db8:abcd:12::${(i + 1).toString(16)}`;
      const res = await consumeHenrikGlobalQuota({
        nowMs,
        clientIp: rotatingIpv6,
        category: 'profile',
      });
      expect(res).toEqual({ allowed: true });
    }

    // Próximo host distinto dentro do mesmo /64 é barrado pelo teto por IP
    const blocked = await consumeHenrikGlobalQuota({
      nowMs,
      clientIp: '2001:db8:abcd:12:dead:beef::1',
      category: 'profile',
    });
    expect(blocked).toMatchObject({ allowed: false, scope: 'ip' });

    // Outro /64 continua liberado
    const otherSubnet = await consumeHenrikGlobalQuota({
      nowMs,
      clientIp: '2001:db8:abcd:13::1',
      category: 'profile',
    });
    expect(otherSubnet).toEqual({ allowed: true });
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
