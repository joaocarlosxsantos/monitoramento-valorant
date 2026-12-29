'use client';

import { AlertTriangle, Award } from 'lucide-react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import type { BestAgentByMapSummary, MapPerformance } from '@/domain/types';
import { cn, formatDecimal, formatPercent } from '@/lib/format';

export function MapsPerformanceGrid({
  maps,
  bestAgentByMap,
  analyticsFallback = false,
}: {
  maps: MapPerformance[];
  bestAgentByMap: BestAgentByMapSummary;
  analyticsFallback?: boolean;
}) {
  const fallbackNotice = analyticsFallback ? (
    <div
      role="status"
      className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
      <span>Histórico completo indisponível agora; exibindo apenas as partidas da tela.</span>
    </div>
  ) : null;

  if (maps.length === 0) {
    return (
      <div className="space-y-3">
        {fallbackNotice}
        <KiboCard className="p-8 text-center text-sm text-slate-400">
          Sem dados de mapas disponíveis.
        </KiboCard>
      </div>
    );
  }

  const mapsTotal = maps.reduce((sum, m) => sum + m.matchesCount, 0);
  const baseCount =
    bestAgentByMap.analyzedMatchesCount > 0 ? bestAgentByMap.analyzedMatchesCount : mapsTotal;

  return (
    <div className="space-y-3">
      {fallbackNotice}

      {baseCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-400">
          <span>
            Desempenho por mapa e melhor agente{' '}
            <span className="font-mono text-slate-300 tabular-nums">
              em {baseCount} {baseCount === 1 ? 'partida' : 'partidas'}
            </span>{' '}
            competitivas
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            mín. {bestAgentByMap.minMatches} partidas por agente
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 2xl:grid-cols-3">
        {maps.map((m) => {
          const winPct = m.winRate ?? 0;
          const goodWinrate = m.winRate !== null && m.winRate >= 50;
          const mapBest = bestAgentByMap.byMap[m.mapName];
          const best = mapBest?.bestAgent ?? null;
          const bestGoodWinrate = best !== null && best.winRate !== null && best.winRate >= 50;

          return (
            <KiboCard
              key={m.mapName}
              className="min-w-0 space-y-3.5 p-4 transition-colors hover:border-white/15"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="truncate text-base font-bold text-white">{m.mapName}</h4>
                  <p className="font-mono text-xs text-slate-400 tabular-nums">
                    {m.matchesCount} {m.matchesCount === 1 ? 'partida' : 'partidas'} · {m.wins}V -{' '}
                    {m.losses}D
                  </p>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-md px-2 py-1 font-mono text-sm font-bold tabular-nums',
                    goodWinrate
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-[#FF4655]/15 text-[#FF4655]',
                  )}
                >
                  {formatPercent(m.winRate)}
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  style={{ width: `${Math.min(100, Math.max(0, winPct))}%` }}
                  className={cn(
                    'h-full rounded-full',
                    goodWinrate ? 'bg-emerald-500' : 'bg-[#FF4655]',
                  )}
                />
              </div>

              <div className="grid grid-cols-4 gap-2 border-t border-white/[0.06] pt-3 text-center font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">K/D</div>
                  <div className="text-xs font-bold text-white">{formatDecimal(m.kd, 2)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">ACS</div>
                  <div className="text-xs font-bold text-white">{formatDecimal(m.acs, 0)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">HS%</div>
                  <div className="text-xs font-bold text-white">{formatPercent(m.hsPct)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Rounds</div>
                  <div className="text-xs font-bold text-slate-200">
                    {formatDecimal(m.avgRoundsWon, 1)}-{formatDecimal(m.avgRoundsLost, 1)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Award
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      best ? 'text-amber-400' : 'text-slate-500',
                    )}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Melhor agente
                  </span>
                </div>

                {best ? (
                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-xs">
                    <span className="font-semibold text-white">{best.agentName}</span>
                    <span
                      className={cn(
                        'font-mono font-bold tabular-nums',
                        bestGoodWinrate ? 'text-emerald-400' : 'text-[#FF7B86]',
                      )}
                    >
                      {formatPercent(best.winRate)}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      · {formatDecimal(best.acs, 0)} ACS
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      em {best.matchesCount}{' '}
                      {best.matchesCount === 1 ? 'partida' : 'partidas'}
                    </span>
                  </div>
                ) : (
                  <KiboBadge variant="amber" className="px-2 py-0.5 text-[11px]">
                    amostra pequena
                  </KiboBadge>
                )}
              </div>
            </KiboCard>
          );
        })}
      </div>
    </div>
  );
}
