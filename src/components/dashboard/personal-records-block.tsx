'use client';

import { AlertTriangle, Crosshair, Flame, Skull, Trophy, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { KiboCard } from '@/components/ui/kibo-primitives';
import type { PersonalRecordItem, PersonalRecordsSummary } from '@/domain/types';
import { cn, formatDecimal, formatFullLocalDatePtBr, formatPercent } from '@/lib/format';

function RecordTile({
  label,
  icon,
  valueText,
  record,
  emptyHint,
  accentClass,
}: {
  label: string;
  icon: ReactNode;
  valueText: string;
  record: PersonalRecordItem | null;
  emptyHint: string;
  accentClass: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-white/[0.07] bg-[#161C28]/90 p-3 transition-colors hover:border-white/[0.14]">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {label}
        </span>
        <span className="shrink-0 text-slate-400" aria-hidden="true">
          {icon}
        </span>
      </div>

      <div
        className={cn(
          'mt-1.5 font-mono text-xl font-bold tracking-tight tabular-nums',
          record ? accentClass : 'text-slate-500',
        )}
      >
        {valueText}
      </div>

      {record ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400">
          <span className="font-medium text-slate-200">{record.mapName}</span>
          <span aria-hidden="true">·</span>
          <span>{record.agentName}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {formatFullLocalDatePtBr(record.localDate)}
          </span>
        </div>
      ) : (
        <div className="mt-1 text-[11px] text-slate-500">{emptyHint}</div>
      )}
    </div>
  );
}

export function PersonalRecordsBlock({
  personalRecords,
  analyticsFallback = false,
  variant = 'default',
}: {
  personalRecords: PersonalRecordsSummary;
  analyticsFallback?: boolean;
  variant?: 'default' | 'sidebar';
}) {
  const count = personalRecords.analyzedMatchesCount;

  return (
    <KiboCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <Trophy className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-widest text-slate-300">
            Recordes Pessoais
          </h3>
        </div>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          em {count} {count === 1 ? 'partida' : 'partidas'}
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

      {count === 0 ? (
        <div className="p-5 text-center text-xs text-slate-400">
          Sem partidas competitivas suficientes para calcular recordes pessoais.
        </div>
      ) : (
        <div
          className={cn(
            'grid grid-cols-1 gap-2.5 p-3.5 sm:grid-cols-2 sm:p-4',
            variant === 'sidebar' ? 'xl:grid-cols-2' : 'lg:grid-cols-4',
          )}
        >
          <RecordTile
            label="Maior nº de abates"
            icon={<Skull className="h-3.5 w-3.5 text-[#FF7B86]" />}
            valueText={
              personalRecords.mostKills ? `${personalRecords.mostKills.value}` : '—'
            }
            record={personalRecords.mostKills}
            emptyHint="Sem dados"
            accentClass="text-white"
          />

          <RecordTile
            label="Maior ACS"
            icon={<Zap className="h-3.5 w-3.5 text-amber-400" />}
            valueText={
              personalRecords.highestAcs
                ? formatDecimal(personalRecords.highestAcs.value, 1)
                : '—'
            }
            record={personalRecords.highestAcs}
            emptyHint="Sem dados"
            accentClass="text-amber-300"
          />

          <RecordTile
            label="Maior HS%"
            icon={<Crosshair className="h-3.5 w-3.5 text-cyan-400" />}
            valueText={
              personalRecords.highestHsPct
                ? formatPercent(personalRecords.highestHsPct.value, 1)
                : '—'
            }
            record={personalRecords.highestHsPct}
            emptyHint="Mín. 10 rounds"
            accentClass="text-cyan-300"
          />

          <RecordTile
            label="Maior sequência"
            icon={<Flame className="h-3.5 w-3.5 text-emerald-400" />}
            valueText={
              personalRecords.longestWinStreak
                ? `${personalRecords.longestWinStreak.value} ${
                    personalRecords.longestWinStreak.value === 1 ? 'vitória' : 'vitórias'
                  }`
                : '—'
            }
            record={personalRecords.longestWinStreak}
            emptyHint="Sem vitórias"
            accentClass="text-emerald-400"
          />
        </div>
      )}
    </KiboCard>
  );
}
