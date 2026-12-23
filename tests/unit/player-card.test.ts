import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PlayerCardAvatar, PlayerCardBanner } from '@/components/ui/player-card-media';

// Vitest runs without @vitejs/plugin-react, so esbuild compiles TSX using classic JSX.
(globalThis as { React?: typeof React }).React = React;
import {
  getPlayerInitials,
  resolvePlayerCardUrl,
  resolvePlayerCardVisuals,
} from '@/domain/player-card';

const VALID_SMALL =
  'https://media.valorant-api.com/playercards/9fb348bc-41a0-91ad-8a3e-818035c4e561/smallart.png';
const VALID_WIDE =
  'https://media.valorant-api.com/playercards/9fb348bc-41a0-91ad-8a3e-818035c4e561/wideart.png';
const OTHER_SMALL =
  'https://media.valorant-api.com/playercards/12345678-1111-2222-3333-444444444444/smallart.png';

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

  it('resolves avatar and banner independently on partial failure', () => {
    expect(
      resolvePlayerCardVisuals(
        { cardSmallUrl: VALID_SMALL, cardWideUrl: VALID_WIDE },
        { wide: VALID_WIDE },
      ),
    ).toEqual({ avatarUrl: VALID_SMALL, bannerUrl: null });

    expect(
      resolvePlayerCardVisuals(
        { cardSmallUrl: VALID_SMALL, cardWideUrl: VALID_WIDE },
        { small: VALID_SMALL },
      ),
    ).toEqual({ avatarUrl: null, bannerUrl: VALID_WIDE });

    expect(
      resolvePlayerCardVisuals(
        { cardSmallUrl: null, cardWideUrl: null },
        {},
      ),
    ).toEqual({ avatarUrl: null, bannerUrl: null });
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
});
