import * as React from 'react';
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const hookState = vi.hoisted(() => ({
  active: false,
  initialized: false,
  value: undefined as unknown,
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  const useStateOverride: typeof actual.useState = ((initial?: unknown) => {
    if (!hookState.active) {
      return actual.useState(initial as never);
    }
    if (!hookState.initialized) {
      hookState.value = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      hookState.initialized = true;
    }
    const setState = (next: unknown) => {
      hookState.value =
        typeof next === 'function' ? (next as (prev: unknown) => unknown)(hookState.value) : next;
    };
    return [hookState.value, setState];
  }) as typeof actual.useState;

  return {
    ...actual,
    default: { ...actual, useState: useStateOverride },
    useState: useStateOverride,
  };
});

import { SyncStatusBar } from '@/components/dashboard/sync-status-bar';
import { PlayerCardAvatar, PlayerCardBanner } from '@/components/ui/player-card-media';
import type { AccountProfile, DashboardMeta, RankSummary } from '@/domain/types';

// Vitest runs without @vitejs/plugin-react, so esbuild compiles TSX using classic JSX.
(globalThis as { React?: typeof React }).React = React;
import { getPlayerInitials, resolvePlayerCardUrl } from '@/domain/player-card';

const VALID_SMALL =
  'https://media.valorant-api.com/playercards/9fb348bc-41a0-91ad-8a3e-818035c4e561/smallart.png';
const VALID_WIDE =
  'https://media.valorant-api.com/playercards/9fb348bc-41a0-91ad-8a3e-818035c4e561/wideart.png';
const OTHER_SMALL =
  'https://media.valorant-api.com/playercards/12345678-1111-2222-3333-444444444444/smallart.png';
const OTHER_WIDE =
  'https://media.valorant-api.com/playercards/12345678-1111-2222-3333-444444444444/wideart.png';

function findElementWithProp(
  node: ReactNode,
  predicate: (props: Record<string, unknown>) => boolean,
): ReactElement<Record<string, unknown>> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElementWithProp(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  if (predicate(node.props)) return node;
  return findElementWithProp(node.props.children as ReactNode, predicate);
}

describe('player card helpers and fallback logic', () => {
  it('returns valid valorant-api.com URLs when not marked as failed', () => {
    expect(resolvePlayerCardUrl(VALID_SMALL)).toBe(VALID_SMALL);
    expect(resolvePlayerCardUrl(VALID_WIDE, null)).toBe(VALID_WIDE);
  });

  it('falls back to null when URL is null, undefined, empty, or outside allowlist', () => {
    const invalidInputs = [
      null,
      undefined,
      '',
      '   ',
      'http://media.valorant-api.com/playercards/abc/smallart.png',
      'https://evil.example/playercards/abc/smallart.png',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
    ];

    for (const input of invalidInputs) {
      expect(resolvePlayerCardUrl(input)).toBeNull();
    }
  });

  it('falls back to null when the current URL failed and recovers when a new URL arrives', () => {
    expect(resolvePlayerCardUrl(VALID_SMALL, VALID_SMALL)).toBeNull();
    expect(resolvePlayerCardUrl(OTHER_SMALL, VALID_SMALL)).toBe(OTHER_SMALL);
  });

  it('extracts uppercase initials with safe fallback for empty names', () => {
    expect(getPlayerInitials('Minerva')).toBe('MI');
    expect(getPlayerInitials('  ab  ')).toBe('AB');
    expect(getPlayerInitials('   ')).toBe('??');
  });
});

describe('player card media SSR rendering', () => {
  it('renders avatar image when cardSmallUrl is valid and initials when null or disallowed', () => {
    const withImage = renderToStaticMarkup(
      createElement(PlayerCardAvatar, { cardSmallUrl: VALID_SMALL, gameName: 'Minerva' }),
    );
    expect(withImage).toContain('<img');
    expect(withImage).toContain(VALID_SMALL);
    expect(withImage).toContain('alt="Card de Minerva"');

    const withNull = renderToStaticMarkup(
      createElement(PlayerCardAvatar, { cardSmallUrl: null, gameName: 'Minerva' }),
    );
    expect(withNull).not.toContain('<img');
    expect(withNull).toContain('MI');

    const withDisallowed = renderToStaticMarkup(
      createElement(PlayerCardAvatar, {
        cardSmallUrl: 'https://evil.example/avatar.png',
        gameName: 'Minerva',
      }),
    );
    expect(withDisallowed).not.toContain('<img');
    expect(withDisallowed).toContain('MI');
  });

  it('renders banner image when cardWideUrl is valid and nothing when null or disallowed', () => {
    const withBanner = renderToStaticMarkup(
      createElement(PlayerCardBanner, { cardWideUrl: VALID_WIDE }),
    );
    expect(withBanner).toContain('<img');
    expect(withBanner).toContain(VALID_WIDE);
    expect(withBanner).toContain('aria-hidden="true"');

    const withNull = renderToStaticMarkup(
      createElement(PlayerCardBanner, { cardWideUrl: null }),
    );
    expect(withNull).toBe('');

    const withDisallowed = renderToStaticMarkup(
      createElement(PlayerCardBanner, { cardWideUrl: 'https://evil.example/banner.png' }),
    );
    expect(withDisallowed).toBe('');
  });

  it('renders SyncStatusBar with both avatar and banner URLs', () => {
    const account: AccountProfile = {
      puuid: 'puuid-1',
      region: 'br',
      platform: 'pc',
      gameName: 'Minerva',
      tagLine: 'BR1',
      accountLevel: 142,
      cardSmallUrl: VALID_SMALL,
      cardWideUrl: VALID_WIDE,
    };
    const rank: RankSummary = {
      currentTierId: 21,
      currentTierName: 'Ascendente 1',
      currentRr: 45,
      currentElo: 1845,
      lastRrChange: 18,
      rrProgressPct: 45,
      rrToPromote: 55,
      atDemotionRisk: false,
      isTopTier: false,
      peakTierId: 24,
      peakTierName: 'Imortal 1',
      peakSeasonShort: 'e9a3',
    };
    const meta: DashboardMeta = {
      dataSource: 'synced',
      syncStatus: 'fresh',
      lastSyncedAt: '2026-12-23T12:00:00.000Z',
      nextManualSyncAt: null,
      timezone: 'America/Sao_Paulo',
      canonicalRegion: 'br',
      staleReason: null,
    };

    const html = renderToStaticMarkup(
      createElement(SyncStatusBar, {
        account,
        rank,
        meta,
        isSyncing: false,
        cooldownSec: 0,
        onSync: () => {},
      }),
    );

    expect(html).toContain(VALID_SMALL);
    expect(html).toContain('alt="Card de Minerva"');
    expect(html).toContain(VALID_WIDE);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('Minerva');
    expect(html).toContain('#BR1');
  });

  it('falls back when image onError fires and recovers on a new URL', () => {
    const runWithSingleState = <T,>(fn: () => T) => {
      hookState.active = true;
      hookState.initialized = false;
      hookState.value = undefined;
      try {
        return fn();
      } finally {
        hookState.active = false;
        hookState.initialized = false;
        hookState.value = undefined;
      }
    };

    runWithSingleState(() => {
      const initial = PlayerCardAvatar({ cardSmallUrl: VALID_SMALL, gameName: 'Minerva' });
      const img = findElementWithProp(initial, (props) => props.src === VALID_SMALL);
      expect(img).not.toBeNull();
      expect(typeof img?.props.onError).toBe('function');

      (img?.props.onError as () => void)();

      const afterError = PlayerCardAvatar({ cardSmallUrl: VALID_SMALL, gameName: 'Minerva' });
      expect(findElementWithProp(afterError, (props) => props.src === VALID_SMALL)).toBeNull();
      expect(renderToStaticMarkup(afterError)).toContain('MI');

      const recovered = PlayerCardAvatar({ cardSmallUrl: OTHER_SMALL, gameName: 'Minerva' });
      expect(findElementWithProp(recovered, (props) => props.src === OTHER_SMALL)).not.toBeNull();
    });

    runWithSingleState(() => {
      const initial = PlayerCardBanner({ cardWideUrl: VALID_WIDE });
      const img = findElementWithProp(initial, (props) => props.src === VALID_WIDE);
      expect(img).not.toBeNull();
      expect(typeof img?.props.onError).toBe('function');

      (img?.props.onError as () => void)();

      const afterError = PlayerCardBanner({ cardWideUrl: VALID_WIDE });
      expect(afterError).toBeNull();

      const recovered = PlayerCardBanner({ cardWideUrl: OTHER_WIDE });
      expect(findElementWithProp(recovered, (props) => props.src === OTHER_WIDE)).not.toBeNull();
    });
  });
});
