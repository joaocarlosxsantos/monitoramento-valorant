'use client';

import { CheckCircle2, Pencil, Shield, Target, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { KiboBadge } from '@/components/ui/kibo-primitives';
import { AnimatedProgressBar } from '@/components/ui/motion-primitives';
import { RankIcon } from '@/components/ui/rank-icon';
import {
  computeRankGoalProgress,
  getEffectiveCurrentElo,
  getSuggestedTargetTierId,
  SELECTABLE_GOAL_TIERS,
  type RankGoal,
} from '@/domain/rank-goal';
import { getTierMeta } from '@/domain/ranks';
import type { RankSummary, RrHistoryPoint } from '@/domain/types';
import { loadRankGoal, removeRankGoal, saveRankGoal } from './rank-goal-storage';

export function RankGoalSection({
  puuid,
  rank,
  rrHistory,
}: {
  puuid: string;
  rank: RankSummary;
  rrHistory: RrHistoryPoint[];
}) {
  const [goal, setGoal] = useState<RankGoal | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedTierId, setSelectedTierId] = useState<number>(() =>
    getSuggestedTargetTierId(rank.currentTierId),
  );

  useEffect(() => {
    const stored = loadRankGoal(puuid);
    setGoal(stored);
    setIsEditing(false);
    setSelectedTierId(stored ? stored.targetTierId : getSuggestedTargetTierId(rank.currentTierId));
    setHydrated(true);
  }, [puuid, rank.currentTierId]);

  const progress = useMemo(() => {
    if (!goal) return null;
    return computeRankGoalProgress({ rank, rrHistory, goal });
  }, [goal, rank, rrHistory]);

  const previewTier = useMemo(() => getTierMeta(selectedTierId), [selectedTierId]);

  function handleOpenEditor() {
    setSelectedTierId(goal ? goal.targetTierId : getSuggestedTargetTierId(rank.currentTierId));
    setIsEditing(true);
  }

  function handleCancelEditor() {
    setIsEditing(false);
  }

  function handleSaveGoal() {
    const nextGoal: RankGoal = {
      targetTierId: selectedTierId,
      startElo: getEffectiveCurrentElo(rank),
      setAt: new Date().toISOString(),
    };
    saveRankGoal(puuid, nextGoal);
    setGoal(nextGoal);
    setIsEditing(false);
  }

  function handleRemoveGoal() {
    removeRankGoal(puuid);
    setGoal(null);
    setIsEditing(false);
  }

  if (!hydrated) {
    return (
      <div className="mt-4 border-t border-white/[0.07] pt-4">
        <div className="h-11 w-full rounded-lg bg-white/[0.03]" aria-hidden="true" />
      </div>
    );
  }

  if (isEditing) {
    return (
      <div
        className="mt-4 space-y-3 border-t border-white/[0.07] pt-4"
        data-testid="rank-goal-editor"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-slate-400">
            <Target className="h-3.5 w-3.5 text-[#FF4655]" />
            {goal ? 'Alterar Meta de Elo' : 'Definir Meta de Elo'}
          </span>
          <button
            type="button"
            onClick={handleCancelEditor}
            aria-label="Fechar seletor de meta"
            className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0F141D]"
            style={{ boxShadow: `0 0 14px ${previewTier.accentHex}24` }}
          >
            <RankIcon
              tierId={selectedTierId}
              tierName={previewTier.name}
              size={28}
              variant="small"
              className="h-7 w-7"
              fallback={<Shield className="h-5 w-5" style={{ color: previewTier.accentHex }} />}
            />
          </div>
          <label className="sr-only" htmlFor="rank-goal-select">
            Selecione o elo alvo
          </label>
          <select
            id="rank-goal-select"
            value={selectedTierId}
            onChange={(e) => setSelectedTierId(Number(e.target.value))}
            className="min-h-11 min-w-0 flex-1 cursor-pointer rounded-lg border border-white/10 bg-[#0F141D] px-3 py-2 text-sm font-semibold text-slate-100 outline-none transition-colors focus:border-[#FF4655]/60"
          >
            {SELECTABLE_GOAL_TIERS.map((tier) => (
              <option key={tier.id} value={tier.id} className="bg-[#121721] text-slate-100">
                {tier.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSaveGoal}
            className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#FF4655] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#ff5a68]"
          >
            Salvar meta
          </button>
          <button
            type="button"
            onClick={handleCancelEditor}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  if (!goal || !progress) {
    return (
      <div className="mt-4 border-t border-white/[0.07] pt-4">
        <button
          type="button"
          onClick={handleOpenEditor}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 bg-[#0F141D]/70 px-3 py-2 text-xs font-semibold text-slate-300 transition-colors hover:border-[#FF4655]/50 hover:bg-[#0F141D] hover:text-white"
        >
          <Target className="h-3.5 w-3.5 text-[#FF4655]" />
          Definir meta de elo
        </button>
      </div>
    );
  }

  const barColorClass =
    progress.status === 'achieved' ? 'bg-emerald-500' : 'bg-cyan-400';

  return (
    <div
      className="mt-4 space-y-3 border-t border-white/[0.07] pt-4"
      data-testid="rank-goal-active"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-slate-400">
          <Target className="h-3.5 w-3.5 text-[#FF4655]" />
          Meta de Elo
        </span>
        {progress.status === 'achieved' ? (
          <KiboBadge variant="emerald">
            <CheckCircle2 className="h-3 w-3" />
            Meta atingida!
          </KiboBadge>
        ) : progress.status === 'dynamic-cutoff' ? (
          <KiboBadge variant="amber">Corte dinâmico</KiboBadge>
        ) : progress.status === 'unranked' ? (
          <KiboBadge variant="neutral">Sem classificação</KiboBadge>
        ) : (
          <KiboBadge variant="cyan" className="font-mono tabular-nums">
            {progress.progressPct}%
          </KiboBadge>
        )}
      </div>

      <div className="rounded-lg bg-[#0F141D] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <RankIcon
              tierId={progress.targetTier.id}
              tierName={progress.targetTier.name}
              size={28}
              variant="small"
              className="h-7 w-7"
              fallback={
                <Shield
                  className="h-5 w-5 shrink-0"
                  style={{ color: progress.targetTier.accentHex }}
                />
              }
            />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">
                {progress.targetTier.name}
              </div>
              {progress.status === 'in-progress' && progress.rrRemaining !== null && (
                <div className="font-mono text-xs text-slate-300 tabular-nums">
                  {progress.rrRemaining} RR restantes
                </div>
              )}
              {progress.status === 'achieved' && (
                <div className="text-xs font-medium text-emerald-400">Meta atingida!</div>
              )}
              {progress.status === 'dynamic-cutoff' && (
                <div className="text-xs text-amber-300">
                  Corte de RR varia por região/ato ({progress.tiersRemaining}{' '}
                  {progress.tiersRemaining === 1 ? 'degrau' : 'degraus'})
                </div>
              )}
              {progress.status === 'unranked' && (
                <div className="text-xs text-slate-400">
                  Conclua a classificação para calcular o RR
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenEditor}
              aria-label="Alterar meta de elo"
              title="Alterar meta"
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRemoveGoal}
              aria-label="Remover meta de elo"
              title="Remover meta"
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-slate-400 transition-colors hover:border-[#FF4655]/40 hover:bg-[#FF4655]/15 hover:text-[#FF7B86]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {(progress.status === 'in-progress' || progress.status === 'achieved') && (
          <div className="mt-3 space-y-1.5">
            <AnimatedProgressBar pct={progress.progressPct} colorClass={barColorClass} />
            {progress.status === 'in-progress' && progress.estimate && (
              <p className="text-[11px] text-slate-400 tabular-nums">
                ~{progress.estimate.estimatedNetWins}{' '}
                {progress.estimate.estimatedNetWins === 1
                  ? 'vitória líquida'
                  : 'vitórias líquidas'}{' '}
                (
                {progress.estimate.source === 'player-avg'
                  ? `média ${progress.estimate.avgWinRr} RR/vitória`
                  : '~20 RR/vitória'}
                )
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
