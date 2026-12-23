import { getRankIconUrl, getTierMeta } from './ranks';
import type { AccountProfile, RankSummary, TodaySummary } from './types';
import { formatDecimal, formatLocalDatePtBr, formatPercent, formatSignedRr } from '@/lib/format';

export interface ShareTodayCardInput {
  account: Pick<AccountProfile, 'gameName' | 'tagLine' | 'region'>;
  rank: Pick<RankSummary, 'currentTierId' | 'currentTierName' | 'currentRr' | 'currentElo'>;
  today: TodaySummary;
}

export type ShareTodayAccentTone = 'positive' | 'negative' | 'neutral';

export interface ShareTodayAccent {
  tone: ShareTodayAccentTone;
  hex: string;
  softBgHex: string;
  borderHex: string;
}

export interface ShareTodayKpiItem {
  id: 'winRate' | 'kd' | 'acs' | 'hsPct' | 'adr';
  label: string;
  value: string;
}

export interface ShareTodayCardModel {
  headerTitle: string;
  dateLabel: string;
  timezone: string;
  dateMetaLabel: string;
  playerName: string;
  regionLabel: string;
  rankTierId: number;
  rankName: string;
  rankRrLabel: string;
  rankLabel: string;
  tierAccentHex: string;
  rankIconUrl: string | null;
  isEmptyDay: boolean;
  matchesCount: number;
  matchesLabel: string;
  rrNet: number;
  rrNetLabel: string;
  rrGained: number;
  rrGainedLabel: string;
  rrLost: number;
  rrLostLabel: string;
  gainedShare: number;
  lostShare: number;
  accent: ShareTodayAccent;
  recordLabel: string;
  streakType: 'win' | 'loss' | 'none';
  streakLabel: string | null;
  eloRangeLabel: string | null;
  kpis: ShareTodayKpiItem[];
  emptyStateTitle: string;
  emptyStateSubtitle: string;
}

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]+/g;

function sanitizeDisplayText(value: string): string {
  return value.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim();
}

function slugifySegment(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function resolveAccent(rrNet: number): ShareTodayAccent {
  if (rrNet > 0) {
    return {
      tone: 'positive',
      hex: '#10B981',
      softBgHex: 'rgba(16, 185, 129, 0.14)',
      borderHex: 'rgba(16, 185, 129, 0.35)',
    };
  }
  if (rrNet < 0) {
    return {
      tone: 'negative',
      hex: '#FF4655',
      softBgHex: 'rgba(255, 70, 85, 0.14)',
      borderHex: 'rgba(255, 70, 85, 0.35)',
    };
  }
  return {
    tone: 'neutral',
    hex: '#94A3B8',
    softBgHex: 'rgba(148, 163, 184, 0.14)',
    borderHex: 'rgba(148, 163, 184, 0.3)',
  };
}

export function buildShareTodayCardModel(input: ShareTodayCardInput): ShareTodayCardModel {
  const { account, rank, today } = input;

  const safeGameName = sanitizeDisplayText(account.gameName) || 'Jogador';
  const safeTagLine = sanitizeDisplayText(account.tagLine) || 'TAG';
  const safeRegion = sanitizeDisplayText(account.region).toUpperCase() || 'BR';
  const safeTimezone = sanitizeDisplayText(today.timezone) || 'UTC';
  const dateLabel = formatLocalDatePtBr(sanitizeDisplayText(today.localDate));

  const tierMeta = getTierMeta(rank.currentTierId, rank.currentTierName);
  const rankName = sanitizeDisplayText(rank.currentTierName) || tierMeta.name;
  const safeCurrentRr = Math.max(0, Math.round(rank.currentRr));
  const rankRrLabel = `${safeCurrentRr} RR`;
  const rankLabel =
    rank.currentTierId === 0 && safeCurrentRr === 0
      ? rankName
      : `${rankName} · ${rankRrLabel}`;

  const isEmptyDay = today.matchesCount === 0;
  const totalVolume = today.rrGained + today.rrLost;
  const gainedShare = totalVolume > 0 ? Math.round((today.rrGained / totalVolume) * 100) : 50;
  const lostShare = totalVolume > 0 ? 100 - gainedShare : 50;

  const accent = resolveAccent(today.rrNet);

  const recordParts = [`${today.wins}V - ${today.losses}D`];
  if (today.draws > 0) {
    recordParts.push(`${today.draws}E`);
  }
  const recordLabel = recordParts.join(' - ');

  const hasStreak =
    today.streak.count >= 2 && (today.streak.type === 'win' || today.streak.type === 'loss');
  const streakType = hasStreak ? today.streak.type : 'none';
  const streakLabel = hasStreak
    ? `${today.streak.count} ${today.streak.type === 'win' ? 'vitórias seguidas' : 'derrotas seguidas'}`
    : null;

  let eloRangeLabel: string | null = null;
  if (!isEmptyDay && today.eloStartOfDay !== null && today.eloEndOfDay !== null) {
    eloRangeLabel = `Elo ${today.eloStartOfDay} → ${today.eloEndOfDay}`;
  } else if (rank.currentElo > 0) {
    eloRangeLabel = `Elo ${rank.currentElo}`;
  }

  const kpis: ShareTodayKpiItem[] = [
    { id: 'winRate', label: 'Win%', value: formatPercent(today.winRate) },
    { id: 'kd', label: 'K/D', value: formatDecimal(today.kd, 2) },
    { id: 'acs', label: 'ACS', value: formatDecimal(today.acs, 0) },
    { id: 'hsPct', label: 'HS%', value: formatPercent(today.hsPct) },
    { id: 'adr', label: 'ADR', value: formatDecimal(today.adr, 1) },
  ];

  return {
    headerTitle: 'ValPulse · Resumo de Hoje',
    dateLabel,
    timezone: safeTimezone,
    dateMetaLabel: `${dateLabel} · ${safeTimezone}`,
    playerName: `${safeGameName}#${safeTagLine}`,
    regionLabel: safeRegion,
    rankTierId: rank.currentTierId,
    rankName,
    rankRrLabel,
    rankLabel,
    tierAccentHex: tierMeta.accentHex,
    rankIconUrl: getRankIconUrl(rank.currentTierId, 'large'),
    isEmptyDay,
    matchesCount: today.matchesCount,
    matchesLabel: `${today.matchesCount} ${today.matchesCount === 1 ? 'partida' : 'partidas'}`,
    rrNet: today.rrNet,
    rrNetLabel: `${formatSignedRr(today.rrNet)} RR`,
    rrGained: today.rrGained,
    rrGainedLabel: `+${today.rrGained} RR`,
    rrLost: today.rrLost,
    rrLostLabel: `-${today.rrLost} RR`,
    gainedShare,
    lostShare,
    accent,
    recordLabel,
    streakType,
    streakLabel,
    eloRangeLabel,
    kpis,
    emptyStateTitle: 'Nenhuma partida competitiva registrada hoje',
    emptyStateSubtitle: `Elo atual: ${rankLabel}. Jogue uma ranqueada hoje para acompanhar seu saldo de RR.`,
  };
}

export function buildShareTodayText(input: ShareTodayCardInput): string {
  const model = buildShareTodayCardModel(input);
  const lines = [
    `${model.headerTitle} (${model.dateMetaLabel})`,
    `${model.playerName} (${model.regionLabel}) · ${model.rankLabel}`,
  ];

  if (model.isEmptyDay) {
    lines.push('Nenhuma partida competitiva registrada hoje.');
    return lines.join('\n');
  }

  const summarySegments = [
    `Saldo: ${model.rrNetLabel} (${model.rrGainedLabel} / ${model.rrLostLabel})`,
    `${model.recordLabel} (${model.matchesLabel})`,
  ];
  if (model.streakLabel) {
    summarySegments.push(model.streakLabel);
  }
  lines.push(summarySegments.join(' · '));

  const kpiLine = model.kpis.map((item) => `${item.label} ${item.value}`).join(' · ');
  lines.push(kpiLine);

  return lines.join('\n');
}

export function buildShareTodayFilename(
  account: Pick<AccountProfile, 'gameName' | 'tagLine'>,
  today: Pick<TodaySummary, 'localDate'>,
): string {
  const nameSlug = slugifySegment(account.gameName);
  const tagSlug = slugifySegment(account.tagLine);
  const playerSlug = [nameSlug, tagSlug].filter(Boolean).join('-').slice(0, 60) || 'jogador';
  const dateSlug = slugifySegment(today.localDate).slice(0, 20) || 'hoje';

  return `valpulse-${playerSlug}-${dateSlug}.png`;
}
