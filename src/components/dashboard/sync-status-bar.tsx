'use client';

import { Award, Clock, Globe, RefreshCw } from 'lucide-react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import { PlayerCardAvatar, PlayerCardBanner } from '@/components/ui/player-card-media';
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
    <KiboCard className="relative overflow-hidden p-4 sm:p-5">
      <PlayerCardBanner cardWideUrl={account.cardWideUrl} />

      <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Player identity */}
        <div className="flex min-w-0 items-center gap-3.5">
          <PlayerCardAvatar
            cardSmallUrl={account.cardSmallUrl}
            gameName={account.gameName}
          />

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-extrabold tracking-tight text-white drop-shadow-sm sm:text-2xl">
                {account.gameName}
                <span className="font-mono font-semibold text-slate-300">#{account.tagLine}</span>
              </h1>
              <KiboBadge variant="neutral" className="bg-[#0E131C]/65 uppercase backdrop-blur-[2px]">
                {account.region}
              </KiboBadge>
              {account.accountLevel !== null && (
                <KiboBadge
                  variant="neutral"
                  className="bg-[#0E131C]/65 font-mono tabular-nums backdrop-blur-[2px]"
                >
                  Nv. {account.accountLevel}
                </KiboBadge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
              {rank.peakTierName && (
                <span className="inline-flex items-center gap-1 text-slate-200">
                  <Award className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  Peak: <strong className="text-white">{rank.peakTierName}</strong>
                  {rank.peakSeasonShort ? ` (${rank.peakSeasonShort.toUpperCase()})` : ''}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                Fuso: <span className="font-mono text-slate-200">{meta.timezone}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                Atualizado {formatRelativeTimePtBr(meta.lastSyncedAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Refresh button with cooldown */}
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={onSync}
            className={cn(
              'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-all tabular-nums',
              disabled
                ? 'cursor-not-allowed border-white/15 bg-[#0E131C]/70 text-slate-300 backdrop-blur-[2px]'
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
