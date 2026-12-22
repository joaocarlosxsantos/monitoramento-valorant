'use client';

import { KiboCard } from '@/components/ui/kibo-primitives';
import type { MapPerformance } from '@/domain/types';
import { cn, formatDecimal, formatPercent } from '@/lib/format';

export function MapsPerformanceGrid({ maps }: { maps: MapPerformance[] }) {
  if (maps.length === 0) {
    return (
      <KiboCard className="p-8 text-center text-sm text-slate-400">
        Sem dados de mapas disponíveis.
      </KiboCard>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
      {maps.map((m) => {
        const winPct = m.winRate ?? 0;
        const goodWinrate = m.winRate !== null && m.winRate >= 50;

        return (
          <KiboCard key={m.mapName} className="space-y-3.5 p-4 transition-colors hover:border-white/15">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-base font-bold text-white">{m.mapName}</h4>
                <p className="font-mono text-xs text-slate-400 tabular-nums">
                  {m.matchesCount} {m.matchesCount === 1 ? 'partida' : 'partidas'} · {m.wins}V -{' '}
                  {m.losses}D
                </p>
              </div>
              <span
                className={cn(
                  'rounded-md px-2 py-1 font-mono text-sm font-bold tabular-nums',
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
                className={cn('h-full rounded-full', goodWinrate ? 'bg-emerald-500' : 'bg-[#FF4655]')}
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
          </KiboCard>
        );
      })}
    </div>
  );
}
