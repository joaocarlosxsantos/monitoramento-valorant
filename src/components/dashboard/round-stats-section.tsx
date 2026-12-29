'use client';

import { AlertTriangle, Crosshair, Info, Swords } from 'lucide-react';
import { KiboCard, KiboKpiTile } from '@/components/ui/kibo-primitives';
import { AnimatedProgressBar } from '@/components/ui/motion-primitives';
import type { RoundStatsSummary } from '@/domain/types';
import { cn, formatDecimal, formatPercent } from '@/lib/format';

export function RoundStatsSection({
  roundStats,
  analyticsFallback = false,
  variant = 'default',
}: {
  roundStats: RoundStatsSummary;
  analyticsFallback?: boolean;
  variant?: 'default' | 'sidebar';
}) {
  const maxWeaponKills = roundStats.topWeapons[0]?.kills ?? 0;

  return (
    <KiboCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <Crosshair className="h-4 w-4 shrink-0 text-[#FF7B86]" aria-hidden="true" />
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-300">
            Estatísticas por Round
          </h2>
        </div>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {roundStats.analyzedMatchesCount}{' '}
          {roundStats.analyzedMatchesCount === 1
            ? 'partida competitiva'
            : 'partidas competitivas'}{' '}
          · {roundStats.totalRounds}{' '}
          {roundStats.totalRounds === 1 ? 'round' : 'rounds'}
        </span>
      </div>

      {analyticsFallback && (
        <div
          role="status"
          className="flex items-center gap-2 border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-200 sm:px-5"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          <span>Histórico completo indisponível agora; exibindo apenas as partidas da tela.</span>
        </div>
      )}

      {roundStats.analyzedMatchesCount === 0 ? (
        <div className="space-y-1 p-8 text-center">
          <p className="text-sm font-semibold text-slate-200">
            Ainda sem estatísticas por round
          </p>
          <p className="text-xs text-slate-400">
            Clique em &ldquo;Atualizar agora&rdquo; para preencher KAST%, First Bloods, clutches e armas das partidas recentes.
          </p>
        </div>
      ) : (
        <div className="space-y-4 p-4 sm:p-5">
          <div
            className={cn(
              'grid grid-cols-1 gap-3 sm:grid-cols-2',
              variant === 'sidebar' ? 'xl:grid-cols-2' : 'lg:grid-cols-4',
            )}
          >
            <KiboKpiTile
              label="KAST%"
              value={formatPercent(roundStats.kastPct)}
              sublabel={`${roundStats.totalRounds} rounds analisados`}
              accent={
                roundStats.kastPct !== null && roundStats.kastPct >= 70
                  ? 'emerald'
                  : roundStats.kastPct !== null && roundStats.kastPct < 60
                    ? 'crimson'
                    : 'default'
              }
            />
            <KiboKpiTile
              label="First Bloods (FK / FD)"
              value={`${roundStats.firstBloods} / ${roundStats.firstDeaths}`}
              sublabel={`Ratio ${formatDecimal(roundStats.fkFdRatio, 2)} · FB ${formatPercent(roundStats.firstBloodRatePct)}`}
              accent={
                roundStats.fkFdRatio !== null && roundStats.fkFdRatio >= 1.1
                  ? 'emerald'
                  : roundStats.fkFdRatio !== null && roundStats.fkFdRatio < 0.9
                    ? 'crimson'
                    : 'default'
              }
            />
            <KiboKpiTile
              label="Clutches (V/T)"
              value={`${roundStats.clutchesWon} / ${roundStats.clutchesAttempted}`}
              sublabel={
                roundStats.clutchesAttempted > 0
                  ? `Aproveitamento ${formatPercent(roundStats.clutchWinRatePct)}`
                  : 'Sem situações 1vN'
              }
              accent={
                roundStats.clutchWinRatePct !== null && roundStats.clutchWinRatePct >= 30
                  ? 'emerald'
                  : 'default'
              }
            />
            <KiboKpiTile
              label="Plants / Defuses"
              value={`${roundStats.plants} / ${roundStats.defuses}`}
              sublabel={`${roundStats.plants} ${roundStats.plants === 1 ? 'plant' : 'plants'} · ${roundStats.defuses} ${roundStats.defuses === 1 ? 'defuse' : 'defuses'}`}
              accent="amber"
            />
          </div>

          <div className="min-w-0 space-y-3 rounded-lg border border-white/[0.07] bg-[#161C28]/80 p-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Swords className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <h3 className="truncate text-xs font-bold uppercase tracking-wider text-slate-200">
                  Top 5 Armas
                </h3>
              </div>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                Abates registrados
              </span>
            </div>

            {roundStats.topWeapons.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                Sem abates por arma registrados nas partidas analisadas.
              </p>
            ) : (
              <div className="space-y-2.5">
                {roundStats.topWeapons.map((weapon, index) => {
                  const barPct =
                    maxWeaponKills > 0 ? Math.round((weapon.kills / maxWeaponKills) * 100) : 0;

                  return (
                    <div
                      key={weapon.weaponName}
                      className="space-y-1.5 rounded-lg border border-white/[0.06] bg-[#0F141D]/70 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-white/[0.06] font-mono text-[11px] font-bold text-slate-300 tabular-nums">
                            {index + 1}
                          </span>
                          <span className="truncate text-xs font-semibold text-white">
                            {weapon.weaponName}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5 font-mono text-xs tabular-nums">
                          <span className="font-bold text-slate-100">
                            {weapon.kills} {weapon.kills === 1 ? 'kill' : 'kills'}
                          </span>
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-slate-300">
                            {formatPercent(weapon.sharePct)}
                          </span>
                        </div>
                      </div>

                      <AnimatedProgressBar
                        pct={barPct}
                        colorClass={index === 0 ? 'bg-[#FF4655]' : 'bg-cyan-400/80'}
                        className="h-1.5"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            <span>
              Metodologia: janela de trade de 5 s para KAST; revives durante o round podem afetar a contagem de clutches (1vN).
            </span>
          </p>
        </div>
      )}
    </KiboCard>
  );
}
