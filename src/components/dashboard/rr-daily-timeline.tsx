'use client';

import { ArrowDownRight, ArrowUpRight, CalendarDays, Sparkles } from 'lucide-react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import type { RecentDriversSummary, RrDailyTimeline } from '@/domain/types';
import {
  cn,
  formatLocalDatePtBr,
  formatSignedRr,
  formatWeekdayShortPtBr,
} from '@/lib/format';

function getRrToneClass(value: number | null): string {
  if (value === null) return 'text-slate-500';
  if (value > 0) return 'text-emerald-400';
  if (value < 0) return 'text-[#FF4655]';
  return 'text-slate-200';
}

export function RrDailyTimelineCard({
  timeline,
  recentDrivers,
}: {
  timeline: RrDailyTimeline;
  recentDrivers?: RecentDriversSummary;
}) {
  return (
    <KiboCard className="overflow-hidden border-white/[0.08] p-4 sm:p-5">
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <CalendarDays className="h-4 w-4 shrink-0 text-[#FF4655]" />
            <h3 className="text-xs font-bold uppercase tracking-widest text-slate-200">
              Saldo de RR · Últimos 7 Dias
            </h3>
          </div>
          <KiboBadge variant="neutral" className="font-mono tabular-nums">
            {timeline.totalMatchesCount}{' '}
            {timeline.totalMatchesCount === 1 ? 'partida' : 'partidas'}
          </KiboBadge>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 2xl:grid-cols-8">
          {timeline.days.map((day) => {
            const weekdayLabel = day.isToday
              ? 'Hoje'
              : formatWeekdayShortPtBr(day.localDate);
            const hasMatchesWithoutRr = day.rrNet === null && day.matchesCount > 0;
            const valueText =
              day.rrNet === null
                ? hasMatchesWithoutRr
                  ? 'Sem RR'
                  : '—'
                : formatSignedRr(day.rrNet);

            return (
              <div
                key={day.localDate}
                className={cn(
                  'min-w-0 rounded-lg border p-2.5 transition-colors sm:p-3',
                  day.isToday
                    ? 'border-[#FF4655]/35 bg-[#FF4655]/[0.07]'
                    : 'border-white/[0.07] bg-[#161C28]/90 hover:border-white/[0.14]',
                )}
              >
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span
                    className={cn(
                      'truncate font-semibold uppercase tracking-wider',
                      day.isToday ? 'text-[#FF8A94]' : 'text-slate-400',
                    )}
                  >
                    {weekdayLabel}
                  </span>
                  <span className="shrink-0 font-mono text-slate-500 tabular-nums">
                    {formatLocalDatePtBr(day.localDate)}
                  </span>
                </div>

                <div
                  title={
                    hasMatchesWithoutRr
                      ? 'Partidas registradas sem evento de RR na API'
                      : undefined
                  }
                  className={cn(
                    'mt-1.5 font-mono font-bold tracking-tight tabular-nums',
                    hasMatchesWithoutRr
                      ? 'text-sm text-slate-300 sm:text-base'
                      : cn('text-lg sm:text-xl', getRrToneClass(day.rrNet)),
                  )}
                >
                  {valueText}
                </div>

                <div className="mt-0.5 truncate text-[11px] text-slate-400 tabular-nums">
                  {day.rrNet === null && day.matchesCount === 0
                    ? 'Sem jogos'
                    : `${day.matchesCount} ${day.matchesCount === 1 ? 'jogo' : 'jogos'}`}
                </div>
              </div>
            );
          })}

          {(() => {
            const totalHasMatchesWithoutRr =
              timeline.totalRrNet === null && timeline.totalMatchesCount > 0;
            const totalValueText =
              timeline.totalRrNet === null
                ? totalHasMatchesWithoutRr
                  ? 'Sem RR'
                  : '—'
                : formatSignedRr(timeline.totalRrNet);

            return (
              <div
                className={cn(
                  'min-w-0 rounded-lg border p-2.5 sm:p-3',
                  timeline.totalRrNet !== null && timeline.totalRrNet > 0
                    ? 'border-emerald-500/30 bg-emerald-500/[0.08]'
                    : timeline.totalRrNet !== null && timeline.totalRrNet < 0
                      ? 'border-[#FF4655]/35 bg-[#FF4655]/[0.08]'
                      : 'border-white/[0.14] bg-[#1A2232]/95',
                )}
              >
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="truncate font-bold uppercase tracking-wider text-slate-200">
                    Total
                  </span>
                  <span className="shrink-0 font-mono text-slate-400">7d</span>
                </div>

                <div
                  title={
                    totalHasMatchesWithoutRr
                      ? 'Partidas registradas sem evento de RR na API'
                      : undefined
                  }
                  className={cn(
                    'mt-1.5 font-mono font-extrabold tracking-tight tabular-nums',
                    totalHasMatchesWithoutRr
                      ? 'text-sm text-slate-300 sm:text-base'
                      : cn('text-lg sm:text-xl', getRrToneClass(timeline.totalRrNet)),
                  )}
                >
                  {totalValueText}
                </div>

                <div className="mt-0.5 truncate text-[11px] text-slate-300 tabular-nums">
                  {timeline.totalRrNet === null && timeline.totalMatchesCount === 0
                    ? 'Sem jogos'
                    : `${timeline.totalMatchesCount} ${timeline.totalMatchesCount === 1 ? 'jogo' : 'jogos'}`}
                </div>
              </div>
            );
          })()}
        </div>

        {recentDrivers && (
          <div className="space-y-2 border-t border-white/[0.07] pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FF4655]" aria-hidden="true" />
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  O que moveu seus últimos 7 dias
                </h4>
              </div>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {recentDrivers.windowLabel}
              </span>
            </div>

            {recentDrivers.matchesCount < 3 ? (
              <p className="text-xs text-slate-400">
                Poucas partidas nos últimos 7 dias para identificar fatores consistentes.
              </p>
            ) : recentDrivers.positiveDrivers.length === 0 &&
              recentDrivers.negativeDrivers.length === 0 ? (
              <p className="text-xs text-slate-400">
                Sem desvios marcantes nos últimos 7 dias — rendimento dentro do seu padrão.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {recentDrivers.positiveDrivers.map((driver, idx) => (
                  <span
                    key={`pos-${driver.category}-${idx}`}
                    className="inline-flex max-w-full items-start gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs leading-snug text-emerald-200"
                  >
                    <ArrowUpRight
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 break-words">{driver.summaryPtBr}</span>
                  </span>
                ))}

                {recentDrivers.negativeDrivers.map((driver, idx) => {
                  const isAmber = driver.category === 'combat' && (driver.impactRr === null || driver.impactRr >= 0);
                  return (
                    <span
                      key={`neg-${driver.category}-${idx}`}
                      className={cn(
                        'inline-flex max-w-full items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs leading-snug',
                        isAmber
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                          : 'border-[#FF4655]/35 bg-[#FF4655]/12 text-[#FFB4BC]',
                      )}
                    >
                      <ArrowDownRight
                        className={cn(
                          'mt-0.5 h-3.5 w-3.5 shrink-0',
                          isAmber ? 'text-amber-400' : 'text-[#FF7B86]',
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 break-words">{driver.summaryPtBr}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </KiboCard>
  );
}
