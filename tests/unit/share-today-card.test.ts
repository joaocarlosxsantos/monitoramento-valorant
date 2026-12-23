import { describe, expect, it } from 'vitest';
import {
  buildShareTodayCardModel,
  buildShareTodayFilename,
  buildShareTodayText,
} from '@/domain/share-today-card';
import type { AccountProfile, RankSummary, TodaySummary } from '@/domain/types';

const baseAccount: Pick<AccountProfile, 'gameName' | 'tagLine' | 'region'> = {
  gameName: 'Cam Nagato',
  tagLine: '031',
  region: 'br',
};

const baseRank: Pick<RankSummary, 'currentTierId' | 'currentTierName' | 'currentRr' | 'currentElo'> = {
  currentTierId: 19,
  currentTierName: 'Diamond 2',
  currentRr: 64,
  currentElo: 1664,
};

function makeToday(overrides: Partial<TodaySummary> = {}): TodaySummary {
  return {
    localDate: '2026-12-23',
    timezone: 'America/Sao_Paulo',
    matchesCount: 4,
    wins: 3,
    losses: 1,
    draws: 0,
    winRate: 75,
    kd: 1.38,
    kda: 1.75,
    acs: 245.4,
    hsPct: 28.4,
    adr: 158.2,
    damageDeltaPerRound: 22.1,
    rrGained: 62,
    rrLost: 20,
    rrNet: 42,
    eloStartOfDay: 1622,
    eloEndOfDay: 1664,
    streak: { type: 'win', count: 3 },
    partialStats: false,
    matches: [],
    ...overrides,
  };
}

describe('buildShareTodayCardModel', () => {
  it('builds positive day model with emerald accent, shares, streak >= 2, and KPIs', () => {
    const model = buildShareTodayCardModel({
      account: baseAccount,
      rank: baseRank,
      today: makeToday(),
    });

    expect(model.isEmptyDay).toBe(false);
    expect(model.accent.tone).toBe('positive');
    expect(model.accent.hex).toBe('#10B981');
    expect(model.rrNetLabel).toBe('+42 RR');
    expect(model.rrGainedLabel).toBe('+62 RR');
    expect(model.rrLostLabel).toBe('-20 RR');
    expect(model.gainedShare).toBe(76);
    expect(model.lostShare).toBe(24);
    expect(model.recordLabel).toBe('3V - 1D');
    expect(model.streakType).toBe('win');
    expect(model.streakLabel).toBe('3 vitórias seguidas');
    expect(model.eloRangeLabel).toBe('Elo 1622 → 1664');
    expect(model.rankLabel).toBe('Diamond 2 · 64 RR');
    expect(model.playerName).toBe('Cam Nagato#031');
    expect(model.regionLabel).toBe('BR');
    expect(model.kpis).toEqual([
      { id: 'winRate', label: 'Win%', value: '75.0%' },
      { id: 'kd', label: 'K/D', value: '1.38' },
      { id: 'acs', label: 'ACS', value: '245' },
      { id: 'hsPct', label: 'HS%', value: '28.4%' },
      { id: 'adr', label: 'ADR', value: '158.2' },
    ]);
  });

  it('builds negative day model with crimson accent and loss streak', () => {
    const model = buildShareTodayCardModel({
      account: baseAccount,
      rank: baseRank,
      today: makeToday({
        matchesCount: 3,
        wins: 1,
        losses: 2,
        winRate: 33.3,
        rrGained: 18,
        rrLost: 42,
        rrNet: -24,
        eloStartOfDay: 1688,
        eloEndOfDay: 1664,
        streak: { type: 'loss', count: 2 },
      }),
    });

    expect(model.isEmptyDay).toBe(false);
    expect(model.accent.tone).toBe('negative');
    expect(model.accent.hex).toBe('#FF4655');
    expect(model.rrNetLabel).toBe('-24 RR');
    expect(model.gainedShare).toBe(30);
    expect(model.lostShare).toBe(70);
    expect(model.recordLabel).toBe('1V - 2D');
    expect(model.streakType).toBe('loss');
    expect(model.streakLabel).toBe('2 derrotas seguidas');
  });

  it('builds flat day model (rrNet = 0 with matches) with slate accent and omits streak < 2', () => {
    const model = buildShareTodayCardModel({
      account: baseAccount,
      rank: baseRank,
      today: makeToday({
        matchesCount: 2,
        wins: 1,
        losses: 1,
        draws: 0,
        winRate: 50,
        rrGained: 20,
        rrLost: 20,
        rrNet: 0,
        eloStartOfDay: 1664,
        eloEndOfDay: 1664,
        streak: { type: 'win', count: 1 },
      }),
    });

    expect(model.isEmptyDay).toBe(false);
    expect(model.accent.tone).toBe('neutral');
    expect(model.accent.hex).toBe('#94A3B8');
    expect(model.rrNetLabel).toBe('0 RR');
    expect(model.gainedShare).toBe(50);
    expect(model.lostShare).toBe(50);
    expect(model.streakType).toBe('none');
    expect(model.streakLabel).toBeNull();
  });

  it('builds empty day model when matchesCount === 0', () => {
    const model = buildShareTodayCardModel({
      account: baseAccount,
      rank: baseRank,
      today: makeToday({
        matchesCount: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        winRate: null,
        kd: null,
        kda: null,
        acs: null,
        hsPct: null,
        adr: null,
        rrGained: 0,
        rrLost: 0,
        rrNet: 0,
        eloStartOfDay: null,
        eloEndOfDay: null,
        streak: { type: 'none', count: 0 },
      }),
    });

    expect(model.isEmptyDay).toBe(true);
    expect(model.accent.tone).toBe('neutral');
    expect(model.matchesLabel).toBe('0 partidas');
    expect(model.eloRangeLabel).toBe('Elo 1664');
    expect(model.kpis.every((kpi) => kpi.value === '—')).toBe(true);
    expect(model.emptyStateSubtitle).toContain('Diamond 2 · 64 RR');
  });
});

describe('buildShareTodayText', () => {
  it('generates concise Portuguese summary with matches and strips control chars', () => {
    const text = buildShareTodayText({
      account: {
        gameName: 'Cam\nNagato\u0007',
        tagLine: '031\r\t',
        region: 'br',
      },
      rank: baseRank,
      today: makeToday(),
    });

    expect(text).toContain('ValPulse · Resumo de Hoje (23/12 · America/Sao_Paulo)');
    expect(text).toContain('Cam Nagato#031 (BR) · Diamond 2 · 64 RR');
    expect(text).toContain('Saldo: +42 RR (+62 RR / -20 RR)');
    expect(text).toContain('3V - 1D (4 partidas)');
    expect(text).toContain('3 vitórias seguidas');
    expect(text).toContain('Win% 75.0% · K/D 1.38 · ACS 245 · HS% 28.4% · ADR 158.2');
    expect(text).not.toMatch(/[\u0000-\u0009\u000B-\u001F\u007F]/);
  });

  it('generates clean empty-day text when matchesCount === 0', () => {
    const text = buildShareTodayText({
      account: baseAccount,
      rank: baseRank,
      today: makeToday({
        matchesCount: 0,
        wins: 0,
        losses: 0,
        rrGained: 0,
        rrLost: 0,
        rrNet: 0,
        streak: { type: 'none', count: 0 },
      }),
    });

    expect(text).toContain('Cam Nagato#031 (BR) · Diamond 2 · 64 RR');
    expect(text).toContain('Nenhuma partida competitiva registrada hoje.');
    expect(text).not.toContain('Saldo:');
  });
});

describe('buildShareTodayFilename', () => {
  it('sanitizes spaces, accents, special symbols, and unicode characters', () => {
    expect(
      buildShareTodayFilename(
        { gameName: 'Cam Nagato', tagLine: '031' },
        { localDate: '2026-12-23' },
      ),
    ).toBe('valpulse-cam-nagato-031-2026-12-23.png');

    expect(
      buildShareTodayFilename(
        { gameName: 'João Café!! /\\:*?"<>|', tagLine: 'BR#1 🚀' },
        { localDate: '2026-12-23' },
      ),
    ).toBe('valpulse-joao-cafe-br-1-2026-12-23.png');

    expect(
      buildShareTodayFilename(
        { gameName: '🔥🔥🔥', tagLine: '日本語' },
        { localDate: '2026-12-23' },
      ),
    ).toBe('valpulse-jogador-2026-12-23.png');
  });
});
