'use client';

import { AlertTriangle, Shield, TrendingUp } from 'lucide-react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import { AnimatedProgressBar } from '@/components/ui/motion-primitives';
import { RankIcon } from '@/components/ui/rank-icon';
import { getTierMeta } from '@/domain/ranks';
import type { RankSummary, RrHistoryPoint, TodaySummary } from '@/domain/types';
import { cn, formatSignedRr } from '@/lib/format';
import { RankGoalSection } from './rank-goal-section';

export function RankProgressCard({
  puuid,
  rank,
  today,
  rrHistory,
  className,
}: {
  puuid: string;
  rank: RankSummary;
  today: TodaySummary;
  rrHistory: RrHistoryPoint[];
  className?: string;
}) {
  const tierMeta = getTierMeta(rank.currentTierId, rank.currentTierName);

  return (
    <KiboCard className={cn('flex flex-col justify-between p-5 sm:p-6', className)}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-widest text-slate-400">
            Elo Atual
          </span>
          {rank.atDemotionRisk ? (
            <KiboBadge variant="amber">
              <AlertTriangle className="h-3 w-3" />
              Risco de rebaixamento
            </KiboBadge>
          ) : rank.isTopTier ? (
            <KiboBadge variant="crimson">Top Tier</KiboBadge>
          ) : null}
        </div>

        <div className="flex items-center gap-4">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#181F2C]"
            style={{ boxShadow: `0 0 24px ${tierMeta.accentHex}26` }}
          >
            <RankIcon
              tierId={rank.currentTierId}
              tierName={rank.currentTierName}
              size={44}
              variant="large"
              className="h-11 w-11"
              fallback={<Shield className="h-7 w-7" style={{ color: tierMeta.accentHex }} />}
            />
          </div>
          <div>
            <div className="text-2xl font-extrabold tracking-tight text-white">
              {rank.currentTierName}
            </div>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-sm tabular-nums">
              <span className="font-bold text-slate-200">
                {rank.isTopTier ? `${rank.currentRr} RR` : `${rank.currentRr} / 100 RR`}
              </span>
              {rank.lastRrChange !== 0 && (
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-xs font-semibold',
                    rank.lastRrChange > 0
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-[#FF4655]/15 text-[#FF4655]',
                  )}
                >
                  Última: {formatSignedRr(rank.lastRrChange)} RR
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Animated progress bar */}
        <div className="space-y-2">
          <AnimatedProgressBar
            pct={rank.rrProgressPct}
            colorClass={
              rank.atDemotionRisk
                ? 'bg-amber-500'
                : rank.isTopTier
                  ? 'bg-[#FF4655]'
                  : 'bg-emerald-500'
            }
          />
          <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
            <span>
              {rank.rrToPromote !== null
                ? `${rank.rrToPromote} RR para promoção`
                : rank.isTopTier
                  ? 'Classificação de topo (sem teto de 100 RR)'
                  : 'Sem classificação ativa'}
            </span>
            <span className="font-mono text-slate-300">Elo {rank.currentElo}</span>
          </div>
        </div>
      </div>

      {/* Elo delta today + Peak Rank */}
      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-4">
        <div className="rounded-lg bg-[#0F141D] p-3">
          <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <TrendingUp className="h-3 w-3 text-emerald-400" />
            Elo Hoje
          </div>
          <div className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
            {today.eloStartOfDay !== null && today.eloEndOfDay !== null
              ? `${today.eloStartOfDay} → ${today.eloEndOfDay}`
              : `${rank.currentElo}`}
          </div>
        </div>

        <div className="rounded-lg bg-[#0F141D] p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Peak Rank
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            {rank.peakTierId !== null && (
              <RankIcon
                tierId={rank.peakTierId}
                tierName={rank.peakTierName}
                size={20}
                variant="small"
                className="h-5 w-5"
              />
            )}
            <span className="truncate text-sm font-bold text-amber-300">
              {rank.peakTierName ?? '—'}
            </span>
          </div>
        </div>
      </div>

      <RankGoalSection puuid={puuid} rank={rank} rrHistory={rrHistory} />
    </KiboCard>
  );
}
