import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadRecentAccounts } from '@/components/search/recent-storage';

const STORAGE_KEY = 'mv:recent-accounts:v1';

function createWindowWithStorage(rawValue: string | null) {
  const store = new Map<string, string>();
  if (rawValue !== null) {
    store.set(STORAGE_KEY, rawValue);
  }

  return {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
}

describe('loadRecentAccounts', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: createWindowWithStorage(null),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('strips invalid optional fields while keeping the account (including non-string lastTierName)', () => {
    const raw = JSON.stringify([
      {
        region: 'br',
        name: 'PlayerOne',
        tag: 'BR1',
        lastTierId: 16,
        lastTierName: 5,
        lastRr: 42,
        viewedAt: '2026-12-23T10:00:00.000Z',
      },
      {
        region: 'na',
        name: 'PlayerTwo',
        tag: 'NA1',
        lastTierId: 16.5,
        lastTierName: ['Gold 2'],
        lastRr: '80',
        viewedAt: '2026-12-23T10:01:00.000Z',
      },
      {
        region: 'eu',
        name: 'PlayerThree',
        tag: 'EU1',
        lastTierId: '16',
        lastTierName: true,
        lastRr: null,
        viewedAt: '2026-12-23T10:02:00.000Z',
      },
    ]);

    Object.defineProperty(globalThis, 'window', {
      value: createWindowWithStorage(raw),
      configurable: true,
      writable: true,
    });

    const accounts = loadRecentAccounts();

    expect(accounts).toEqual([
      {
        region: 'br',
        name: 'PlayerOne',
        tag: 'BR1',
        lastTierId: 16,
        lastRr: 42,
        viewedAt: '2026-12-23T10:00:00.000Z',
      },
      {
        region: 'na',
        name: 'PlayerTwo',
        tag: 'NA1',
        viewedAt: '2026-12-23T10:01:00.000Z',
      },
      {
        region: 'eu',
        name: 'PlayerThree',
        tag: 'EU1',
        viewedAt: '2026-12-23T10:02:00.000Z',
      },
    ]);
  });

  it('discards null, non-object, and items with non-string required fields', () => {
    const raw = JSON.stringify([
      null,
      'invalid',
      42,
      ['br', 'a', 'b'],
      { region: 123, name: 'BadRegion', tag: '001', viewedAt: '2026-12-23T10:00:00.000Z' },
      { region: 'br', name: null, tag: '001', viewedAt: '2026-12-23T10:00:00.000Z' },
      { region: 'br', name: 'BadTag', tag: { v: '1' }, viewedAt: '2026-12-23T10:00:00.000Z' },
      { region: 'br', name: 'LegacyAccount', tag: 'OLD', viewedAt: '2026-12-20T10:00:00.000Z' },
    ]);

    Object.defineProperty(globalThis, 'window', {
      value: createWindowWithStorage(raw),
      configurable: true,
      writable: true,
    });

    const accounts = loadRecentAccounts();

    expect(accounts).toEqual([
      {
        region: 'br',
        name: 'LegacyAccount',
        tag: 'OLD',
        viewedAt: '2026-12-20T10:00:00.000Z',
      },
    ]);
  });

  it('returns at most 6 valid accounts and handles invalid JSON or non-array payloads', () => {
    const many = [
      null,
      ...Array.from({ length: 8 }, (_, index) => ({
        region: 'br',
        name: `Acc${index}`,
        tag: `T${index}`,
        lastTierId: 10 + index,
        lastTierName: `Tier ${index}`,
        lastRr: index * 10,
        viewedAt: '2026-12-23T10:00:00.000Z',
      })),
    ];

    Object.defineProperty(globalThis, 'window', {
      value: createWindowWithStorage(JSON.stringify(many)),
      configurable: true,
      writable: true,
    });

    const accounts = loadRecentAccounts();
    expect(accounts).toHaveLength(6);
    expect(accounts[0]?.name).toBe('Acc0');
    expect(accounts[5]?.name).toBe('Acc5');

    Object.defineProperty(globalThis, 'window', {
      value: createWindowWithStorage('{broken-json'),
      configurable: true,
      writable: true,
    });
    expect(loadRecentAccounts()).toEqual([]);

    Object.defineProperty(globalThis, 'window', {
      value: createWindowWithStorage(JSON.stringify({ region: 'br' })),
      configurable: true,
      writable: true,
    });
    expect(loadRecentAccounts()).toEqual([]);
  });
});
