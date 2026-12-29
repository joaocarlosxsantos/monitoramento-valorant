'use client';

import { KiboKpiTile } from '@/components/ui/kibo-primitives';
import type { OverviewSummary, RankSummary } from '@/domain/types';
import { formatDecimal, formatPercent, formatSignedDecimal } from '@/lib/format';

export function OverviewKpiGrid({
  overview,
  rank,
}: {
  overview: OverviewSummary;
  rank: RankSummary;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">
          Visão Geral Competitiva (Últimas {overview.matchesCount} partidas)
        </h3>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {overview.wins}V - {overview.losses}D{overview.draws > 0 ? ` - ${overview.draws}E` : ''}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-7">
        <KiboKpiTile
          label="Peak Rank"
          value={rank.peakTierName ?? '—'}
          sublabel={rank.peakSeasonShort ? rank.peakSeasonShort.toUpperCase() : 'Histórico'}
          accent="amber"
        />
        <KiboKpiTile
          label="Winrate"
          value={formatPercent(overview.winRate)}
          sublabel={`${overview.wins}V / ${overview.losses}D`}
          accent={
            overview.winRate !== null && overview.winRate >= 50
              ? 'emerald'
              : overview.winRate !== null
                ? 'crimson'
                : 'default'
          }
        />
        <KiboKpiTile
          label="K/D"
          value={formatDecimal(overview.kd, 2)}
          sublabel={`KDA ${formatDecimal(overview.kda, 2)}`}
        />
        <KiboKpiTile
          label="ACS"
          value={formatDecimal(overview.acs, 1)}
          sublabel="Média ponderada"
        />
        <KiboKpiTile
          label="HS%"
          value={formatPercent(overview.hsPct)}
          sublabel="Precisão"
        />
        <KiboKpiTile
          label="ADR"
          value={formatDecimal(overview.adr, 1)}
          sublabel="Dano / Round"
        />
        <KiboKpiTile
          label="DDΔ / Round"
          value={formatSignedDecimal(overview.damageDeltaPerRound, 1)}
          sublabel="Saldo de dano"
          accent={
            overview.damageDeltaPerRound !== null && overview.damageDeltaPerRound > 0
              ? 'emerald'
              : overview.damageDeltaPerRound !== null && overview.damageDeltaPerRound < 0
                ? 'crimson'
                : 'default'
          }
        />
      </div>
    </section>
  );
}
