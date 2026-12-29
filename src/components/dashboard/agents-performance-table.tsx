'use client';

import { ArrowUpDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { KiboCard } from '@/components/ui/kibo-primitives';
import type { AgentPerformance } from '@/domain/types';
import { cn, formatDecimal, formatPercent } from '@/lib/format';

type SortKey = 'matchesCount' | 'winRate' | 'kd' | 'acs' | 'hsPct' | 'adr';

export function AgentsPerformanceTable({
  agents,
}: {
  agents: AgentPerformance[];
}) {
  const [sortKey, setSortKey] = useState<SortKey>('matchesCount');
  const [sortDesc, setSortDesc] = useState(true);

  const totalMatches = useMemo(
    () => agents.reduce((sum, agent) => sum + agent.matchesCount, 0),
    [agents],
  );
  const baseLabel =
    totalMatches === 0
      ? '0 partidas na tela'
      : totalMatches === 1
        ? 'última 1 da tela'
        : `últimas ${totalMatches} da tela`;

  const sorted = useMemo(() => {
    return [...agents].sort((a, b) => {
      const av = a[sortKey] ?? -1;
      const bv = b[sortKey] ?? -1;
      return sortDesc ? bv - av : av - bv;
    });
  }, [agents, sortKey, sortDesc]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDesc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  }

  return (
    <KiboCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
        <span className="text-xs font-bold uppercase tracking-widest text-slate-300">
          Desempenho por Agente
        </span>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {baseLabel}
        </span>
      </div>

      {sorted.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-400">
          Sem dados de agentes disponíveis.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.06] bg-[#0F141D]/70 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-3 pl-4">Agente</th>
                {(
                  [
                    { key: 'matchesCount', label: 'Partidas' },
                    { key: 'winRate', label: 'Win%' },
                    { key: 'kd', label: 'K/D' },
                    { key: 'acs', label: 'ACS' },
                    { key: 'hsPct', label: 'HS%' },
                    { key: 'adr', label: 'ADR' },
                  ] as const
                ).map((col) => (
                  <th key={col.key} className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1 uppercase transition-colors hover:text-white',
                        sortKey === col.key ? 'text-white' : 'text-slate-400',
                      )}
                    >
                      {col.label}
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                ))}
                <th className="py-2.5 pr-4 pl-3 text-right">K / D / A Médio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {sorted.map((a) => (
                <tr key={a.agentName} className="transition-colors hover:bg-white/[0.03]">
                  <td className="py-3 pr-3 pl-4">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#181F2C] font-mono text-xs font-bold text-white">
                        {a.agentName.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-semibold text-white">{a.agentName}</div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {a.wins}V - {a.losses}D
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                    {a.matchesCount}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-3 text-right font-mono font-semibold tabular-nums',
                      a.winRate !== null && a.winRate >= 50
                        ? 'text-emerald-400'
                        : 'text-[#FF7B86]',
                    )}
                  >
                    {formatPercent(a.winRate)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono font-semibold text-slate-200 tabular-nums">
                    {formatDecimal(a.kd, 2)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                    {formatDecimal(a.acs, 1)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                    {formatPercent(a.hsPct)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                    {formatDecimal(a.adr, 1)}
                  </td>
                  <td className="py-3 pr-4 pl-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                    {formatDecimal(a.avgKills, 1)} / {formatDecimal(a.avgDeaths, 1)} /{' '}
                    {formatDecimal(a.avgAssists, 1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </KiboCard>
  );
}
