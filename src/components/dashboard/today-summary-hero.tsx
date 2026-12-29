'use client';

import { ArrowDownRight, ArrowUpRight, Flame, RefreshCw, Share2 } from 'lucide-react';
import { useState } from 'react';
import { KiboBadge, KiboCard, KiboKpiTile } from '@/components/ui/kibo-primitives';
import { AnimatedNumber } from '@/components/ui/motion-primitives';
import type { AccountProfile, OverviewSummary, RankSummary, TodaySummary } from '@/domain/types';
import { cn, formatDecimal, formatLocalDatePtBr, formatPercent } from '@/lib/format';
import { ShareTodayModal } from './share-today-modal';

function computeDelta(todayVal: number | null, avgVal: number | null, suffix = '', digits = 1) {
  if (todayVal === null || avgVal === null) return { text: null, positive: null };
  const diff = todayVal - avgVal;
  if (Math.abs(diff) < 0.05) return { text: null, positive: null };
  const sign = diff > 0 ? '+' : '';
  return {
    text: `${sign}${diff.toFixed(digits)}${suffix} vs média`,
    positive: diff > 0,
  };
}

export function TodaySummaryHero({
  account,
  rank,
  today,
  overview,
  isSyncing = false,
  cooldownSec = 0,
  onSync,
  onJumpToHistory,
}: {
  account: AccountProfile;
  rank: RankSummary;
  today: TodaySummary;
  overview: OverviewSummary;
  isSyncing?: boolean;
  cooldownSec?: number;
  onSync: () => void;
  onJumpToHistory: () => void;
}) {
  const [shareOpen, setShareOpen] = useState(false);
  const syncDisabled = isSyncing || cooldownSec > 0;
  const totalVolume = today.rrGained + today.rrLost;
  const gainedShare = totalVolume > 0 ? Math.round((today.rrGained / totalVolume) * 100) : 50;
  const lostShare = totalVolume > 0 ? 100 - gainedShare : 50;

  const netPositive = today.rrNet > 0;
  const netNegative = today.rrNet < 0;

  const kdDelta = computeDelta(today.kd, overview.kd, '', 2);
  const acsDelta = computeDelta(today.acs, overview.acs, '', 0);
  const hsDelta = computeDelta(today.hsPct, overview.hsPct, '%', 1);
  const adrDelta = computeDelta(today.adr, overview.adr, '', 0);

  return (
    <>
    <KiboCard className="relative h-full overflow-hidden border-white/[0.1] p-5 sm:p-6">
      {/* Subtle tactical glow */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full blur-3xl opacity-20',
          netPositive ? 'bg-emerald-500' : netNegative ? 'bg-[#FF4655]' : 'bg-slate-500',
        )}
      />

      <div className="relative space-y-5">
        {/* Header row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#FF4655] shadow-sm shadow-[#FF4655]" />
            <h2 className="text-sm font-bold uppercase tracking-widest text-slate-200">
              Resumo de Hoje
            </h2>
            <span className="font-mono text-xs text-slate-400">
              ({formatLocalDatePtBr(today.localDate)} · {today.timezone})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {today.streak.count >= 2 && (
              <KiboBadge variant={today.streak.type === 'win' ? 'emerald' : 'crimson'}>
                <Flame className="h-3 w-3" />
                {today.streak.count} {today.streak.type === 'win' ? 'vitórias seguidas' : 'derrotas seguidas'}
              </KiboBadge>
            )}
            <KiboBadge variant="neutral" className="font-mono tabular-nums">
              {today.matchesCount} {today.matchesCount === 1 ? 'partida' : 'partidas'}
            </KiboBadge>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-white/20 hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#FF4655] sm:min-h-9"
            >
              <Share2 className="h-3.5 w-3.5" />
              Compartilhar
            </button>
          </div>
        </div>

        {today.matchesCount === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#0F141D]/80 p-6 text-center">
            <p className="text-base font-semibold text-white">
              Nenhuma partida competitiva registrada hoje ({formatLocalDatePtBr(today.localDate)})
            </p>
            <p className="mt-1 text-sm text-slate-400">
              Assim que você terminar uma partida ranqueada hoje em{' '}
              <span className="font-mono text-slate-300">{today.timezone}</span>, seu saldo de RR aparecerá aqui.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={syncDisabled}
                onClick={onSync}
                className={cn(
                  'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors tabular-nums sm:min-h-9',
                  syncDisabled
                    ? 'cursor-not-allowed border border-white/15 bg-white/[0.04] text-slate-300'
                    : 'cursor-pointer bg-[#D62839] text-white hover:bg-[#e03243]',
                )}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', isSyncing && 'animate-spin')} />
                {isSyncing
                  ? 'Atualizando...'
                  : cooldownSec > 0
                    ? `Aguarde ${cooldownSec}s`
                    : 'Verificar novas partidas'}
              </button>
              <button
                type="button"
                onClick={onJumpToHistory}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/[0.08] sm:min-h-9"
              >
                Ver histórico recente
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Protagonist RR Net + Gain/Loss split */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-12 md:items-center">
              <div className="md:col-span-5">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Saldo Líquido de RR Hoje
                </span>
                <div className="mt-1 flex items-baseline gap-2.5">
                  <AnimatedNumber
                    value={today.rrNet}
                    prefix="+"
                    suffix=" RR"
                    className={cn(
                      'font-mono text-5xl font-black tracking-tight sm:text-6xl',
                      netPositive
                        ? 'text-emerald-400'
                        : netNegative
                          ? 'text-[#FF4655]'
                          : 'text-slate-200',
                    )}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300 tabular-nums">
                  <span className="font-semibold text-emerald-400">{today.wins}V</span>
                  <span className="text-slate-600">-</span>
                  <span className="font-semibold text-[#FF4655]">{today.losses}D</span>
                  {today.draws > 0 && (
                    <>
                      <span className="text-slate-600">-</span>
                      <span className="font-semibold text-slate-300">{today.draws}E</span>
                    </>
                  )}
                  <span className="text-slate-600">·</span>
                  <span>
                    Winrate <strong className="text-white">{formatPercent(today.winRate)}</strong>
                  </span>
                </div>
              </div>

              {/* RR Gained vs RR Lost visual bar */}
              <div className="space-y-3 rounded-xl border border-white/[0.07] bg-[#0F141D]/90 p-4 md:col-span-7">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.07] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300/90">
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      RR Ganho Hoje
                    </div>
                    <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-400 tabular-nums">
                      +{today.rrGained} RR
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#FF4655]/25 bg-[#FF4655]/[0.07] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#FF8A94]">
                      <ArrowDownRight className="h-3.5 w-3.5" />
                      RR Perdido Hoje
                    </div>
                    <div className="mt-1 font-mono text-2xl font-extrabold text-[#FF4655] tabular-nums">
                      -{today.rrLost} RR
                    </div>
                  </div>
                </div>

                {/* Proportional gain/loss bar */}
                <div className="space-y-1.5">
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      style={{ width: `${gainedShare}%` }}
                      className="h-full bg-emerald-500 transition-all duration-500"
                    />
                    <div
                      style={{ width: `${lostShare}%` }}
                      className="h-full bg-[#FF4655] transition-all duration-500"
                    />
                  </div>
                  <div className="flex justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                    <span>Ganho {gainedShare}%</span>
                    <span>Perda {lostShare}%</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Today combat KPIs */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <KiboKpiTile
                label="Win% Hoje"
                value={formatPercent(today.winRate)}
                sublabel={`${today.wins}V - ${today.losses}D`}
                accent={
                  today.winRate !== null && today.winRate >= 50
                    ? 'emerald'
                    : today.winRate !== null
                      ? 'crimson'
                      : 'default'
                }
              />
              <KiboKpiTile
                label="K/D Hoje"
                value={formatDecimal(today.kd, 2)}
                sublabel={`KDA ${formatDecimal(today.kda, 2)}`}
                deltaText={kdDelta.text}
                deltaPositive={kdDelta.positive}
              />
              <KiboKpiTile
                label="ACS Hoje"
                value={formatDecimal(today.acs, 0)}
                sublabel="Combat Score"
                deltaText={acsDelta.text}
                deltaPositive={acsDelta.positive}
              />
              <KiboKpiTile
                label="HS% Hoje"
                value={formatPercent(today.hsPct)}
                sublabel="Headshot"
                deltaText={hsDelta.text}
                deltaPositive={hsDelta.positive}
              />
              <KiboKpiTile
                label="ADR Hoje"
                value={formatDecimal(today.adr, 1)}
                sublabel="Dano / Round"
                deltaText={adrDelta.text}
                deltaPositive={adrDelta.positive}
              />
            </div>

            {today.partialStats && (
              <p className="text-xs text-amber-300/90">
                Algumas partidas de hoje já atualizaram o saldo de RR, mas ainda estão sincronizando as estatísticas detalhadas de combate.
              </p>
            )}
          </>
        )}
      </div>
    </KiboCard>
    <ShareTodayModal
      open={shareOpen}
      onClose={() => setShareOpen(false)}
      account={account}
      rank={rank}
      today={today}
    />
    </>
  );
}
