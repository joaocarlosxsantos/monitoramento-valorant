'use client';

import {
  AlertTriangle,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
  TrendingDown,
} from 'lucide-react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import type {
  PoolConcentrationVerdict,
  PoolGroupRecommendations,
  PoolPlanInsight,
  PoolRecommendationItem,
} from '@/domain/types';
import { cn, formatDecimal, formatPercent, formatSignedRr } from '@/lib/format';

const CONCENTRATION_CONFIG: Record<
  PoolConcentrationVerdict,
  { label: string; variant: 'emerald' | 'cyan' | 'amber' }
> = {
  focado: { label: 'Pool focado', variant: 'emerald' },
  equilibrado: { label: 'Pool equilibrado', variant: 'cyan' },
  disperso: { label: 'Pool disperso', variant: 'amber' },
};

interface PoolColumnProps {
  title: string;
  subtitle: string;
  tone: 'emerald' | 'amber' | 'crimson';
  items: PoolRecommendationItem[];
}

function PoolCategoryColumn({ title, subtitle, tone, items }: PoolColumnProps) {
  const Icon =
    tone === 'emerald'
      ? ShieldCheck
      : tone === 'amber'
        ? SlidersHorizontal
        : TrendingDown;

  const toneStyles = {
    emerald: {
      container: 'border-emerald-500/25 bg-emerald-500/[0.05]',
      icon: 'text-emerald-400',
      heading: 'text-emerald-300',
      badge: 'emerald' as const,
    },
    amber: {
      container: 'border-amber-500/25 bg-amber-500/[0.05]',
      icon: 'text-amber-400',
      heading: 'text-amber-300',
      badge: 'amber' as const,
    },
    crimson: {
      container: 'border-[#FF4655]/30 bg-[#FF4655]/[0.06]',
      icon: 'text-[#FF7B86]',
      heading: 'text-[#FF8A94]',
      badge: 'crimson' as const,
    },
  }[tone];

  return (
    <div className={cn('min-w-0 space-y-2.5 rounded-lg border p-3', toneStyles.container)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon className={cn('h-4 w-4 shrink-0', toneStyles.icon)} aria-hidden="true" />
          <h4 className={cn('truncate text-xs font-bold uppercase tracking-wider', toneStyles.heading)}>
            {title}
          </h4>
        </div>
        <span className="shrink-0 text-[11px] text-slate-400">{subtitle}</span>
      </div>

      <div className="space-y-2">
        {items.map((item) => {
          const metricLabel =
            item.rrNet !== null
              ? `${formatSignedRr(item.rrNet)} RR`
              : `${formatPercent(item.winRate, 0)} WR`;
          const hasPartialRr =
            item.rrNet !== null && item.rrKnownMatchesCount < item.matchesCount;

          return (
            <div
              key={item.name}
              className="min-w-0 space-y-1.5 rounded-md border border-white/[0.07] bg-[#0F141D]/85 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-bold text-white">{item.name}</span>
                  {item.isSmallSample && (
                    <KiboBadge variant="amber" className="px-1.5 py-0 text-[10px]">
                      sinal inicial
                    </KiboBadge>
                  )}
                </div>

                <KiboBadge
                  variant={toneStyles.badge}
                  className="shrink-0 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums"
                >
                  {metricLabel}
                </KiboBadge>
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                <span>
                  {item.wins}V-{item.losses}D
                  {item.draws > 0 ? `-${item.draws}E` : ''}
                </span>
                <span>WR {formatPercent(item.winRate, 0)}</span>
                <span>ACS {formatDecimal(item.acs, 0)}</span>
                <span>K/D {formatDecimal(item.kd, 2)}</span>
                {hasPartialRr && (
                  <span className="text-slate-300">
                    RR em {item.rrKnownMatchesCount}/{item.matchesCount}
                  </span>
                )}
              </div>

              <p className="text-xs leading-relaxed text-slate-300">{item.reasonPtBr}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PoolPlanBanner({
  poolPlan,
  scope,
}: {
  poolPlan: PoolPlanInsight;
  scope: 'maps' | 'agents';
}) {
  const group: PoolGroupRecommendations =
    scope === 'maps' ? poolPlan.maps : poolPlan.agents;

  const columns: PoolColumnProps[] = [];
  if (group.pillars.length > 0) {
    columns.push({
      title: 'Pilares',
      subtitle: 'Mantenha',
      tone: 'emerald',
      items: group.pillars,
    });
  }
  if (group.needsAdjustment.length > 0) {
    columns.push({
      title: 'Em Ajuste',
      subtitle: 'Impacto alto',
      tone: 'amber',
      items: group.needsAdjustment,
    });
  }
  if (group.rrDrains.length > 0) {
    columns.push({
      title: 'Drenos de RR',
      subtitle: scope === 'maps' ? 'Revise plano' : 'Reduza uso',
      tone: 'crimson',
      items: group.rrDrains,
    });
  }

  const concentration = poolPlan.poolConcentration;
  const showConcentration = scope === 'agents' && concentration.verdict !== null;
  const concentrationMeta = concentration.verdict
    ? CONCENTRATION_CONFIG[concentration.verdict]
    : null;

  const entityPlural = scope === 'maps' ? 'Mapas' : 'Agentes';
  const entityPluralLower = scope === 'maps' ? 'mapas' : 'agentes';
  const entitySingular = scope === 'maps' ? 'mapa' : 'agente';
  const isInsufficientSample = poolPlan.analyzedMatchesCount < 3;

  return (
    <KiboCard className="border-white/[0.08] p-4 sm:p-5">
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="h-4 w-4 shrink-0 text-[#FF4655]" aria-hidden="true" />
              <h3 className="text-xs font-bold uppercase tracking-widest text-slate-200">
                Plano de Pool · {entityPlural}
              </h3>
              {showConcentration && concentrationMeta && (
                <KiboBadge variant={concentrationMeta.variant} className="text-[11px]">
                  {concentrationMeta.label}
                </KiboBadge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 tabular-nums">
              <span>
                Base: {poolPlan.analyzedMatchesCount}{' '}
                {poolPlan.analyzedMatchesCount === 1 ? 'partida' : 'partidas'}
              </span>
              <span>
                RR conhecido em {poolPlan.rrCoverageCount}/{poolPlan.analyzedMatchesCount}
              </span>
              {showConcentration && (
                <span className="text-slate-300">
                  {concentration.uniqueAgentsLast20} agentes nos últimos 20 jogos
                  {concentration.top2AgentsSharePct !== null
                    ? ` · Top 2 = ${formatPercent(concentration.top2AgentsSharePct, 0)}`
                    : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {columns.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-white/10 bg-[#0F141D]/60 px-3.5 py-3 text-xs text-slate-300">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              {isInsufficientSample
                ? `Amostra insuficiente para classificar pilares ou drenos de RR (mínimo de 3 partidas decididas por ${entitySingular}).`
                : `Sem destaques extremos na amostra atual (desempenho equilibrado entre os ${entityPluralLower}).`}
            </span>
          </div>
        ) : (
          <div
            className={cn(
              'grid grid-cols-1 gap-3',
              columns.length === 2 && 'md:grid-cols-2',
              columns.length >= 3 && 'lg:grid-cols-3',
            )}
          >
            {columns.map((col) => (
              <PoolCategoryColumn
                key={col.title}
                title={col.title}
                subtitle={col.subtitle}
                tone={col.tone}
                items={col.items}
              />
            ))}
          </div>
        )}
      </div>
    </KiboCard>
  );
}
