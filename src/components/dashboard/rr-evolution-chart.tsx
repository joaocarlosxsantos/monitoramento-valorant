'use client';

import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { KiboCard } from '@/components/ui/kibo-primitives';
import { RankIcon } from '@/components/ui/rank-icon';
import type { RrHistoryPoint } from '@/domain/types';
import { cn, formatDecimal, formatLocalDatePtBr, formatSignedRr } from '@/lib/format';

type ChartRange = 'today' | '15' | 'all';

interface ChartDatum extends RrHistoryPoint {
  xLabel: string;
}

function CustomTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  const isWin = item.rrDelta > 0;
  const isLoss = item.rrDelta < 0;

  return (
    <div className="min-w-48 rounded-lg border border-white/15 bg-[#0F141D]/95 p-3 text-xs shadow-xl backdrop-blur-md">
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold text-white">{item.mapName}</span>
        <span
          className={cn(
            'font-mono font-bold tabular-nums',
            isWin ? 'text-emerald-400' : isLoss ? 'text-[#FF4655]' : 'text-slate-300',
          )}
        >
          {formatSignedRr(item.rrDelta)} RR
        </span>
      </div>

      <div className="mt-1 flex items-center justify-between text-slate-400">
        <span>{item.agentName ?? 'Competitivo'}</span>
        {item.scoreLine && <span className="font-mono text-slate-200">{item.scoreLine}</span>}
      </div>

      <div className="mt-2 flex items-center gap-2 border-t border-white/[0.08] pt-2">
        <RankIcon
          tierId={item.tierId}
          tierName={item.tierName}
          size={20}
          variant="small"
          className="h-5 w-5"
        />
        <span className="truncate font-semibold text-slate-100">{item.tierName}</span>
        <span className="ml-auto font-mono text-[11px] text-slate-300 tabular-nums">
          {item.rrAfter} RR
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-2 font-mono text-[11px] tabular-nums">
        <div>
          <span className="text-slate-500">Elo: </span>
          <span className="text-slate-200">{item.eloAfter}</span>
        </div>
        {item.kd !== null && (
          <div>
            <span className="text-slate-500">K/D: </span>
            <span className="text-slate-200">{formatDecimal(item.kd, 2)}</span>
          </div>
        )}
        {item.acs !== null && (
          <div>
            <span className="text-slate-500">ACS: </span>
            <span className="text-slate-200">{formatDecimal(item.acs, 0)}</span>
          </div>
        )}
      </div>

      <div className="mt-1.5 font-mono text-[10px] text-slate-500">
        {formatLocalDatePtBr(item.localDate)} às {item.localTimeLabel}
      </div>
    </div>
  );
}

export function RrEvolutionChart({ history }: { history: RrHistoryPoint[] }) {
  const [range, setRange] = useState<ChartRange>('15');

  const data = useMemo<ChartDatum[]>(() => {
    let slice = history;
    if (range === 'today') {
      slice = history.filter((p) => p.isToday);
    } else if (range === '15') {
      slice = history.slice(-15);
    }
    return slice.map((p) => ({
      ...p,
      xLabel: p.isToday ? p.localTimeLabel : formatLocalDatePtBr(p.localDate),
    }));
  }, [history, range]);

  const yDomain = useMemo<[number, number]>(() => {
    if (data.length === 0) return [0, 100];
    const elos = data.map((d) => d.eloAfter);
    const min = Math.min(...elos);
    const max = Math.max(...elos);
    const pad = Math.max(20, Math.round((max - min) * 0.18));
    return [Math.max(0, min - pad), max + pad];
  }, [data]);

  return (
    <KiboCard className="p-5 sm:p-6">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-widest text-slate-200">
            Evolução de Elo / RR
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Passe o mouse ou toque nos pontos para inspecionar Mapa, Agente, Placar e delta de RR.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0F141D] p-1">
          {(
            [
              { id: 'today', label: 'Hoje' },
              { id: '15', label: 'Últimas 15' },
              { id: 'all', label: 'Todas' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={cn(
                'min-h-11 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors',
                range === opt.id
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-slate-200',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-white/10 bg-[#0F141D]/60 text-sm text-slate-400">
          Sem eventos de RR neste recorte.
        </div>
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="eloAreaGlow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity={0.35} />
                  <stop offset="75%" stopColor="#10B981" stopOpacity={0.04} />
                  <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="rgba(255,255,255,0.05)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="xLabel"
                stroke="#64748B"
                fontSize={11}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                domain={yDomain}
                stroke="#64748B"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                width={52}
              />
              <Tooltip content={<CustomTooltip />} />
              <Area
                type="monotone"
                dataKey="eloAfter"
                stroke="#10B981"
                strokeWidth={2.5}
                fill="url(#eloAreaGlow)"
                dot={(props) => {
                  const { cx, cy, payload } = props as {
                    cx?: number;
                    cy?: number;
                    payload?: ChartDatum;
                  };
                  if (cx === undefined || cy === undefined || !payload) return <g key="empty" />;
                  const fill =
                    payload.rrDelta > 0
                      ? '#10B981'
                      : payload.rrDelta < 0
                        ? '#FF4655'
                        : '#94A3B8';
                  return (
                    <circle
                      key={payload.matchId}
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill={fill}
                      stroke="#0B0E13"
                      strokeWidth={1.5}
                    />
                  );
                }}
                activeDot={{ r: 6, stroke: '#FFFFFF', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </KiboCard>
  );
}
