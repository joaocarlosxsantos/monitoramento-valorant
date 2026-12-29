'use client';

import { AlertTriangle, CalendarDays, Clock } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import { AnimatedProgressBar } from '@/components/ui/motion-primitives';
import type { TimeBucketStat, TimePerformanceSummary } from '@/domain/types';
import { cn, formatDecimal, formatPercent } from '@/lib/format';

export type TimePerformanceView = 'period' | 'weekday';

function BucketColumn({
  title,
  icon,
  buckets,
  bestId,
  worstId,
}: {
  title: string;
  icon: React.ReactNode;
  buckets: TimeBucketStat[];
  bestId: string | null;
  worstId: string | null;
}) {
  return (
    <div className="min-w-0 space-y-3 rounded-lg border border-white/[0.07] bg-[#161C28]/80 p-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          <h3 className="truncate text-xs font-bold uppercase tracking-wider text-slate-200">
            {title}
          </h3>
        </div>
      </div>

      <div className="space-y-2.5">
        {buckets.map((bucket) => {
          const isEmpty = bucket.matchesCount === 0;
          const isBest = bestId !== null && bucket.id === bestId;
          const isWorst = worstId !== null && bucket.id === worstId;
          const goodWinrate = bucket.winRate !== null && bucket.winRate >= 50;

          return (
            <div
              key={bucket.id}
              className={cn(
                'space-y-2 rounded-lg border p-3 transition-colors',
                isEmpty
                  ? 'border-white/[0.04] bg-[#0F141D]/45 opacity-75'
                  : isBest
                    ? 'border-emerald-500/25 bg-[#0F141D]/80 hover:border-emerald-500/40'
                    : isWorst
                      ? 'border-[#FF4655]/25 bg-[#0F141D]/80 hover:border-[#FF4655]/40'
                      : 'border-white/[0.06] bg-[#0F141D]/70 hover:border-white/[0.12]',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-white">{bucket.label}</span>
                    {bucket.sublabel && (
                      <span className="font-mono text-[11px] text-slate-400">
                        {bucket.sublabel}
                      </span>
                    )}
                    {isBest && (
                      <KiboBadge variant="emerald" className="px-1.5 py-0 text-[10px]">
                        Melhor
                      </KiboBadge>
                    )}
                    {isWorst && (
                      <KiboBadge variant="crimson" className="px-1.5 py-0 text-[10px]">
                        Pior
                      </KiboBadge>
                    )}
                    {bucket.isSmallSample && (
                      <KiboBadge variant="amber" className="px-1.5 py-0 text-[10px]">
                        Amostra pequena
                      </KiboBadge>
                    )}
                  </div>
                </div>

                <span
                  className={cn(
                    'shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-bold tabular-nums',
                    isEmpty || bucket.winRate === null
                      ? 'bg-white/[0.05] text-slate-400'
                      : goodWinrate
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-[#FF4655]/15 text-[#FF4655]',
                  )}
                >
                  {formatPercent(bucket.winRate)}
                </span>
              </div>

              <AnimatedProgressBar
                pct={bucket.winRate ?? 0}
                colorClass={
                  isEmpty || bucket.winRate === null
                    ? 'bg-slate-600'
                    : goodWinrate
                      ? 'bg-emerald-500'
                      : 'bg-[#FF4655]'
                }
                className="h-1.5"
              />

              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] text-slate-400 tabular-nums">
                {isEmpty ? (
                  <span className="text-slate-400">Sem partidas</span>
                ) : (
                  <>
                    <span>
                      {bucket.wins}V - {bucket.losses}D
                      {bucket.draws > 0 ? ` - ${bucket.draws}E` : ''}
                    </span>
                    <div className="flex items-center gap-3">
                      <span>K/D {formatDecimal(bucket.kd)}</span>
                      <span>
                        {bucket.matchesCount}{' '}
                        {bucket.matchesCount === 1 ? 'partida' : 'partidas'}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TimePerformanceSection({
  timePerformance,
  analyticsFallback = false,
  variant = 'default',
}: {
  timePerformance: TimePerformanceSummary;
  analyticsFallback?: boolean;
  variant?: 'default' | 'sidebar';
}) {
  const [activeView, setActiveView] = useState<TimePerformanceView>('period');
  const periodTabRef = useRef<HTMLButtonElement | null>(null);
  const weekdayTabRef = useRef<HTMLButtonElement | null>(null);
  const hasHighlights = Boolean(timePerformance.bestPeriod || timePerformance.bestWeekday);

  function handleViewTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      let nextView: TimePerformanceView;
      if (event.key === 'Home') {
        nextView = 'period';
      } else if (event.key === 'End') {
        nextView = 'weekday';
      } else {
        nextView = activeView === 'period' ? 'weekday' : 'period';
      }
      setActiveView(nextView);
      if (nextView === 'period') {
        periodTabRef.current?.focus();
      } else {
        weekdayTabRef.current?.focus();
      }
    }
  }

  return (
    <KiboCard className="overflow-hidden">
      <div className="space-y-2.5 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-[#FF7B86]" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-widest text-slate-300">
              Desempenho por Horário e Dia
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {timePerformance.analyzedMatchesCount}{' '}
            {timePerformance.analyzedMatchesCount === 1
              ? 'partida competitiva'
              : 'partidas competitivas'}{' '}
            · {timePerformance.timezone}
          </span>
        </div>

        {hasHighlights && (
          <div className="flex flex-wrap items-center gap-2">
            {timePerformance.bestPeriod && (
              <KiboBadge variant="emerald">
                Melhor período: {timePerformance.bestPeriod.label} (
                {formatPercent(timePerformance.bestPeriod.winRate)})
              </KiboBadge>
            )}
            {timePerformance.bestWeekday && (
              <KiboBadge variant="cyan">
                Melhor dia: {timePerformance.bestWeekday.sublabel ?? timePerformance.bestWeekday.label}{' '}
                ({formatPercent(timePerformance.bestWeekday.winRate)})
              </KiboBadge>
            )}
          </div>
        )}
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

      {timePerformance.analyzedMatchesCount === 0 ? (
        <div className="space-y-1 p-8 text-center">
          <p className="text-sm font-semibold text-slate-200">
            Ainda sem dados por horário e dia
          </p>
          <p className="text-xs text-slate-400">
            Sincronize partidas competitivas para visualizar seu desempenho por período do dia e dia da semana.
          </p>
        </div>
      ) : variant === 'sidebar' ? (
        <>
          {/* Layout 1-coluna (<1280px): mantém lado a lado em md+ */}
          <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 md:grid-cols-2 xl:hidden">
            <BucketColumn
              title="Por Período do Dia"
              icon={<Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
              buckets={timePerformance.periods}
              bestId={timePerformance.bestPeriod?.id ?? null}
              worstId={timePerformance.worstPeriod?.id ?? null}
            />
            <BucketColumn
              title="Por Dia da Semana"
              icon={<CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
              buckets={timePerformance.weekdays}
              bestId={timePerformance.bestWeekday?.id ?? null}
              worstId={timePerformance.worstWeekday?.id ?? null}
            />
          </div>

          {/* Lateral direita (>=1280px): toggle compacto Período / Dia */}
          <div className="hidden space-y-3 p-4 xl:block">
            <div
              role="tablist"
              aria-label="Visualização por horário ou dia"
              className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#0F141D] p-1"
            >
              <button
                ref={periodTabRef}
                id="time-perf-tab-period"
                type="button"
                role="tab"
                tabIndex={activeView === 'period' ? 0 : -1}
                aria-selected={activeView === 'period'}
                aria-controls="time-perf-panel-period"
                onClick={() => setActiveView('period')}
                onKeyDown={handleViewTabKeyDown}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4655]',
                  activeView === 'period'
                    ? 'bg-[#D62839] text-white shadow-sm shadow-[#D62839]/30'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
                )}
              >
                Período do Dia
              </button>
              <button
                ref={weekdayTabRef}
                id="time-perf-tab-weekday"
                type="button"
                role="tab"
                tabIndex={activeView === 'weekday' ? 0 : -1}
                aria-selected={activeView === 'weekday'}
                aria-controls="time-perf-panel-weekday"
                onClick={() => setActiveView('weekday')}
                onKeyDown={handleViewTabKeyDown}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4655]',
                  activeView === 'weekday'
                    ? 'bg-[#D62839] text-white shadow-sm shadow-[#D62839]/30'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
                )}
              >
                Dia da Semana
              </button>
            </div>

            {activeView === 'period' ? (
              <div
                id="time-perf-panel-period"
                role="tabpanel"
                aria-labelledby="time-perf-tab-period"
              >
                <BucketColumn
                  title="Por Período do Dia"
                  icon={<Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
                  buckets={timePerformance.periods}
                  bestId={timePerformance.bestPeriod?.id ?? null}
                  worstId={timePerformance.worstPeriod?.id ?? null}
                />
              </div>
            ) : (
              <div
                id="time-perf-panel-weekday"
                role="tabpanel"
                aria-labelledby="time-perf-tab-weekday"
              >
                <BucketColumn
                  title="Por Dia da Semana"
                  icon={<CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
                  buckets={timePerformance.weekdays}
                  bestId={timePerformance.bestWeekday?.id ?? null}
                  worstId={timePerformance.worstWeekday?.id ?? null}
                />
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 lg:grid-cols-2">
          <BucketColumn
            title="Por Período do Dia"
            icon={<Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
            buckets={timePerformance.periods}
            bestId={timePerformance.bestPeriod?.id ?? null}
            worstId={timePerformance.worstPeriod?.id ?? null}
          />
          <BucketColumn
            title="Por Dia da Semana"
            icon={<CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
            buckets={timePerformance.weekdays}
            bestId={timePerformance.bestWeekday?.id ?? null}
            worstId={timePerformance.worstWeekday?.id ?? null}
          />
        </div>
      )}
    </KiboCard>
  );
}
