'use client';

import { Award, Clock, Globe, RefreshCw } from 'lucide-react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import type { AccountProfile, DashboardMeta, RankSummary } from '@/domain/types';
import { cn, formatRelativeTimePtBr } from '@/lib/format';

export function SyncStatusBar({
  account,
  rank,
  meta,
  isSyncing,
  cooldownSec,
  onSync,
}: {
  account: AccountProfile;
  rank: RankSummary;
  meta: DashboardMeta;
  isSyncing: boolean;
  cooldownSec: number;
  onSync: () => void;
}) {
  const disabled = isSyncing || cooldownSec > 0;

  return (
    <KiboCard className="p-4 sm:p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Player identity */}
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#FF4655]/30 bg-gradient-to-br from-[#FF4655]/25 to-[#181F2C] font-mono text-lg font-extrabold text-white">
            {account.gameName.slice(0, 2).toUpperCase()}
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                {account.gameName}
                <span className="font-mono font-semibold text-slate-400">#{account.tagLine}</span>
              </h1>
              <KiboBadge variant="neutral" className="uppercase">
                {account.region}
              </KiboBadge>
              {account.accountLevel !== null && (
                <KiboBadge variant="neutral" className="font-mono tabular-nums">
                  Nv. {account.accountLevel}
                </KiboBadge>
              )}
              {meta.isDemoData && <KiboBadge variant="amber">DEMO</KiboBadge>}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              {rank.peakTierName && (
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <Award className="h-3.5 w-3.5 text-amber-400" />
                  Peak: <strong className="text-white">{rank.peakTierName}</strong>
                  {rank.peakSeasonShort ? ` (${rank.peakSeasonShort.toUpperCase()})` : ''}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3.5 w-3.5 text-slate-500" />
                Fuso: <span className="font-mono text-slate-300">{meta.timezone}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                Atualizado {formatRelativeTimePtBr(meta.lastSyncedAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Refresh button with cooldown */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={onSync}
            className={cn(
              'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-all tabular-nums',
              disabled
                ? 'cursor-not-allowed border-white/10 bg-white/[0.04] text-slate-400'
                : 'border-[#FF4655]/50 bg-[#FF4655] text-white shadow-md shadow-[#FF4655]/25 hover:bg-[#ff5a68]',
            )}
          >
            <RefreshCw className={cn('h-4 w-4', isSyncing && 'animate-spin')} />
            {isSyncing
              ? 'Atualizando...'
              : cooldownSec > 0
                ? `Aguarde ${cooldownSec}s`
                : 'Atualizar agora'}
          </button>
        </div>
      </div>
    </KiboCard>
  );
}
