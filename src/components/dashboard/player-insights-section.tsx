'use client';

import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Flame,
  Gauge,
  Scale,
  Target,
  Timer,
} from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import { AGENT_ROLE_LABELS_PT_BR } from '@/domain/agent-roles';
import type {
  AcsConsistencyLabel,
  ConsistencyImpactInsight,
  PlayerInsightsSummary,
  PlaystyleDiagnosisInsight,
  SessionBucketRange,
  SessionFatigueInsight,
} from '@/domain/types';
import { cn, formatDecimal, formatPercent, formatSignedRr } from '@/lib/format';

export type InsightsTabId = 'coach' | 'session' | 'consistency';

const PILLAR_META: Array<{
  key: keyof PlaystyleDiagnosisInsight['pillars'];
  label: string;
}> = [
  { key: 'opening', label: 'Abertura (Duelos)' },
  { key: 'combatImpact', label: 'Impacto & Dano' },
  { key: 'kastDiscipline', label: 'Participação (KAST)' },
  { key: 'clutchClosing', label: 'Fechamento & Clutch' },
  { key: 'consistency', label: 'Consistência' },
];

const BUCKET_LABELS: Record<SessionBucketRange, string> = {
  '1-2': '1ª–2ª partida',
  '3-4': '3ª–4ª partida',
  '5+': '5ª+ partida',
};

const CONSISTENCY_LABELS: Record<
  AcsConsistencyLabel,
  { label: string; variant: 'emerald' | 'cyan' | 'amber' }
> = {
  muito_consistente: { label: 'Muito consistente', variant: 'emerald' },
  regular: { label: 'Regular', variant: 'cyan' },
  oscilante: { label: 'Oscilante', variant: 'amber' },
};

function getPillarBarTone(score: number): { bar: string; text: string } {
  if (score >= 70) return { bar: 'bg-emerald-500', text: 'text-emerald-300' };
  if (score >= 45) return { bar: 'bg-amber-400', text: 'text-amber-300' };
  return { bar: 'bg-[#FF4655]', text: 'text-[#FF8A94]' };
}

function getRrTextTone(rr: number | null): string {
  if (rr === null) return 'text-slate-400';
  if (rr > 0) return 'text-emerald-400';
  if (rr < 0) return 'text-[#FF7B86]';
  return 'text-slate-200';
}

export function PlaystyleDiagnosisPanel({
  diagnosis,
}: {
  diagnosis: PlaystyleDiagnosisInsight;
}) {
  const roleLabel = AGENT_ROLE_LABELS_PT_BR[diagnosis.primaryRole] ?? 'Flex';
  const hasAnyPillar = Object.values(diagnosis.pillars).some((v) => v !== null);

  if (diagnosis.analyzedMatchesCount < 10 || !hasAnyPillar) {
    return (
      <div className="space-y-3 rounded-lg border border-dashed border-white/10 bg-[#0F141D]/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-[#FF4655]" aria-hidden="true" />
            <h4 className="text-sm font-bold text-white">Diagnóstico do Coach</h4>
          </div>
          {diagnosis.analyzedMatchesCount > 0 && (
            <KiboBadge variant="neutral">
              Função parcial: {roleLabel}
            </KiboBadge>
          )}
        </div>
        <p className="text-xs leading-relaxed text-slate-300">
          Amostra insuficiente para o diagnóstico completo por função. São necessárias pelo menos{' '}
          <span className="font-mono font-semibold text-white tabular-nums">10</span> partidas
          competitivas válidas (atual:{' '}
          <span className="font-mono font-semibold text-white tabular-nums">
            {diagnosis.analyzedMatchesCount}
          </span>
          ).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <KiboBadge variant="crimson" className="font-semibold">
            Função: {roleLabel}
          </KiboBadge>
          {diagnosis.roleSharePct > 0 && (
            <span className="font-mono text-xs text-slate-300 tabular-nums">
              {formatPercent(diagnosis.roleSharePct, 0)} das partidas
            </span>
          )}
        </div>
        <span className="text-xs text-slate-400 tabular-nums">
          Diagnóstico automático · {diagnosis.analyzedMatchesCount} partidas (
          {diagnosis.roundStatsMatchesCount} com dados de round)
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 5 Pilares 0-100 */}
        <div className="space-y-3 rounded-lg border border-white/[0.07] bg-[#161C28]/85 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              5 Pilares de Jogo
            </h4>
            <span className="font-mono text-[11px] text-slate-400">Escala 0–100</span>
          </div>

          <div className="space-y-3">
            {PILLAR_META.map((pillar) => {
              const value = diagnosis.pillars[pillar.key];
              const isAvailable = value !== null && !Number.isNaN(value);
              const clamped = isAvailable ? Math.min(100, Math.max(0, Math.round(value))) : 0;
              const tone = isAvailable ? getPillarBarTone(clamped) : null;

              return (
                <div key={pillar.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-200">{pillar.label}</span>
                    {isAvailable && tone ? (
                      <span className={cn('font-mono font-bold tabular-nums', tone.text)}>
                        {clamped}/100
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">Amostra insuficiente</span>
                    )}
                  </div>

                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]"
                    role="progressbar"
                    aria-label={pillar.label}
                    aria-valuenow={isAvailable ? clamped : undefined}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuetext={isAvailable ? `${clamped} de 100` : 'Amostra insuficiente'}
                  >
                    {isAvailable && tone ? (
                      <div
                        style={{ width: `${clamped}%` }}
                        className={cn('h-full rounded-full transition-all', tone.bar)}
                      />
                    ) : (
                      <div className="h-full w-full bg-white/[0.03]" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Pontos Fortes e Onde Focar Agora */}
        <div className="space-y-3">
          <div className="space-y-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] p-3.5">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Pontos Fortes
              </h4>
            </div>

            {diagnosis.strengths.length === 0 ? (
              <p className="text-xs text-slate-300">
                Nenhum destaque extremo identificado nesta janela de partidas.
              </p>
            ) : (
              <ul className="space-y-2">
                {diagnosis.strengths.map((item) => (
                  <li
                    key={item.code}
                    className="rounded-md border border-white/[0.06] bg-[#0F141D]/80 p-2.5"
                  >
                    <div className="text-xs font-bold text-white">{item.title}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                      {item.evidence}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-3.5">
            <div className="flex items-center gap-1.5">
              <Target className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Onde Focar Agora
              </h4>
            </div>

            {diagnosis.focusAreas.length === 0 ? (
              <p className="text-xs text-slate-300">
                Sem gargalos críticos detectados para sua função atual.
              </p>
            ) : (
              <ul className="space-y-2">
                {diagnosis.focusAreas.map((item) => (
                  <li
                    key={item.code}
                    className="space-y-1 rounded-md border border-white/[0.06] bg-[#0F141D]/80 p-2.5"
                  >
                    <div className="text-xs font-bold text-white">{item.title}</div>
                    <p className="text-xs leading-relaxed text-slate-300">{item.evidence}</p>
                    <p className="rounded bg-amber-500/10 px-2 py-1 text-xs leading-relaxed text-amber-200">
                      <span className="font-semibold">Ação:</span> {item.actionTip}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function SessionFatiguePanel({ fatigue }: { fatigue: SessionFatigueInsight }) {
  const activeSession = fatigue.currentSessionMatchesCount > 0;
  const overRecommendedCap =
    activeSession &&
    fatigue.recommendedMaxMatchesPerSession !== null &&
    fatigue.currentSessionMatchesCount >= fatigue.recommendedMaxMatchesPerSession;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {activeSession && (
            <KiboBadge variant={overRecommendedCap ? 'crimson' : 'cyan'}>
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Sessão ativa: {fatigue.currentSessionMatchesCount}{' '}
                {fatigue.currentSessionMatchesCount === 1 ? 'partida' : 'partidas'}
              </span>
            </KiboBadge>
          )}
          {fatigue.recommendedMaxMatchesPerSession !== null && (
            <KiboBadge variant="amber" className="tabular-nums">
              Teto sugerido: até {fatigue.recommendedMaxMatchesPerSession} jogos
            </KiboBadge>
          )}
          {fatigue.estimatedRrSavedIfStopped !== null &&
            fatigue.recommendedMaxMatchesPerSession !== null && (
              <KiboBadge variant="emerald" className="font-mono tabular-nums">
                +{fatigue.estimatedRrSavedIfStopped} RR preserváveis
              </KiboBadge>
            )}
        </div>

        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {fatigue.analyzedMatchesCount} partidas · {fatigue.sessionsCount} sessões · RR em{' '}
          {fatigue.rrCoverageCount}/{fatigue.analyzedMatchesCount}
        </span>
      </div>

      {fatigue.verdict ? (
        <div className="rounded-lg border border-white/[0.08] bg-[#161C28]/90 px-3.5 py-3 text-xs leading-relaxed text-slate-200">
          {fatigue.verdict}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-dashed border-white/10 bg-[#0F141D]/70 px-3.5 py-3 text-xs text-slate-300">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <span>
            Amostra insuficiente para detectar fadiga de sessão (mínimo de 15 partidas e 4 sessões;
            atual: {fatigue.analyzedMatchesCount} partidas em {fatigue.sessionsCount} sessões).
          </span>
        </div>
      )}

      {/* Comparativo 3 faixas: 1-2 | 3-4 | 5+ */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {fatigue.buckets.map((bucket) => {
          const wrPct = bucket.winRate ?? 0;
          const goodWr = bucket.winRate !== null && bucket.winRate >= 50;
          const rrText =
            bucket.rrNet !== null ? `${formatSignedRr(bucket.rrNet)} RR` : 'Sem RR';

          return (
            <div
              key={bucket.range}
              className="min-w-0 space-y-2.5 rounded-lg border border-white/[0.07] bg-[#161C28]/90 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  {BUCKET_LABELS[bucket.range]}
                </span>
                {bucket.isSmallSample && (
                  <KiboBadge variant="amber" className="px-1.5 py-0 text-[10px]">
                    amostra pequena
                  </KiboBadge>
                )}
              </div>

              {bucket.matchesCount === 0 ? (
                <p className="py-2 text-xs text-slate-400">Sem jogos nesta faixa.</p>
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <span
                      className={cn(
                        'text-lg font-bold',
                        goodWr ? 'text-emerald-400' : 'text-[#FF7B86]',
                      )}
                    >
                      {formatPercent(bucket.winRate, 0)}
                    </span>
                    <span className={cn('text-xs font-bold', getRrTextTone(bucket.rrNet))}>
                      {rrText}
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      style={{ width: `${Math.min(100, Math.max(0, wrPct))}%` }}
                      className={cn(
                        'h-full rounded-full',
                        goodWr ? 'bg-emerald-500' : 'bg-[#FF4655]',
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 border-t border-white/[0.06] pt-2 text-center font-mono tabular-nums">
                    <div>
                      <div className="text-[10px] text-slate-400">Jogos</div>
                      <div className="text-xs font-semibold text-white">{bucket.matchesCount}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">ACS</div>
                      <div className="text-xs font-semibold text-white">
                        {formatDecimal(bucket.acs, 0)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">K/D</div>
                      <div className="text-xs font-semibold text-white">
                        {formatDecimal(bucket.kd, 2)}
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-400 tabular-nums">
                    Cobertura RR: {bucket.rrKnownMatchesCount}/{bucket.matchesCount}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Bloco Fila no Tilt */}
      <div className="rounded-lg border border-white/[0.07] bg-[#0F141D]/85 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Timer className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Fila no Tilt (&lt; 20 min após derrota)
            </h4>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {fatigue.tiltQueue.afterLossQuickCount}{' '}
            {fatigue.tiltQueue.afterLossQuickCount === 1 ? 'jogo' : 'jogos'}
          </span>
        </div>

        {fatigue.tiltQueue.afterLossQuickCount === 0 ? (
          <p className="mt-2 text-xs text-slate-400">
            Nenhuma partida puxada em menos de 20 minutos após derrota nesta base.
          </p>
        ) : (
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3 font-mono tabular-nums">
            <div className="rounded-md border border-white/[0.06] bg-[#161C28]/80 px-3 py-2">
              <div className="text-[10px] uppercase text-slate-400">WR no Tilt</div>
              <div
                className={cn(
                  'mt-0.5 text-sm font-bold',
                  fatigue.tiltQueue.winRateAfterLossQuick !== null &&
                    fatigue.tiltQueue.winRateAfterLossQuick >= 50
                    ? 'text-emerald-400'
                    : 'text-[#FF7B86]',
                )}
              >
                {formatPercent(fatigue.tiltQueue.winRateAfterLossQuick, 1)}
              </div>
            </div>

            <div className="rounded-md border border-white/[0.06] bg-[#161C28]/80 px-3 py-2">
              <div className="text-[10px] uppercase text-slate-400">WR Descansado (Base)</div>
              <div className="mt-0.5 text-sm font-bold text-slate-100">
                {formatPercent(fatigue.tiltQueue.baselineWinRate, 1)}
              </div>
            </div>

            <div className="rounded-md border border-white/[0.06] bg-[#161C28]/80 px-3 py-2">
              <div className="text-[10px] uppercase text-slate-400">Saldo RR no Tilt</div>
              <div
                className={cn(
                  'mt-0.5 text-sm font-bold',
                  getRrTextTone(fatigue.tiltQueue.rrNetAfterLossQuick),
                )}
              >
                {fatigue.tiltQueue.rrNetAfterLossQuick !== null
                  ? `${formatSignedRr(fatigue.tiltQueue.rrNetAfterLossQuick)} RR`
                  : 'Sem RR'}
              </div>
              <div className="text-[10px] text-slate-400">
                RR em {fatigue.tiltQueue.rrKnownAfterLossQuickCount}/
                {fatigue.tiltQueue.afterLossQuickCount}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ConsistencyImpactPanel({
  consistency,
}: {
  consistency: ConsistencyImpactInsight;
}) {
  const { acsDistribution, winVsLoss, closeMatches } = consistency;
  const hasDistribution =
    acsDistribution.p20 !== null &&
    acsDistribution.p50 !== null &&
    acsDistribution.p80 !== null;

  if (consistency.analyzedMatchesCount < 10 && !hasDistribution) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-white/10 bg-[#0F141D]/70 p-4 text-xs text-slate-300">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
        <span>
          Amostra insuficiente para análise de consistência e fechamento (mínimo de 10 partidas;
          atual: {consistency.analyzedMatchesCount}).
        </span>
      </div>
    );
  }

  const labelMeta = acsDistribution.label
    ? CONSISTENCY_LABELS[acsDistribution.label]
    : null;

  const maxScale = Math.max(360, (acsDistribution.p80 ?? 300) + 40);
  const p20Pct = hasDistribution ? Math.min(100, (acsDistribution.p20! / maxScale) * 100) : 0;
  const p50Pct = hasDistribution ? Math.min(100, (acsDistribution.p50! / maxScale) * 100) : 0;
  const p80Pct = hasDistribution ? Math.min(100, (acsDistribution.p80! / maxScale) * 100) : 0;
  const bandWidth = Math.max(2, p80Pct - p20Pct);

  const closeWrPct = closeMatches.winRate ?? 0;
  const closeGoodWr = closeMatches.winRate !== null && closeMatches.winRate >= 50;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Piso-Mediana-Teto ACS */}
      <div className="space-y-3 rounded-lg border border-white/[0.07] bg-[#161C28]/90 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Gauge className="h-4 w-4 shrink-0 text-[#FF4655]" aria-hidden="true" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Piso · Mediana · Teto (ACS)
            </h4>
          </div>
          {labelMeta && <KiboBadge variant={labelMeta.variant}>{labelMeta.label}</KiboBadge>}
        </div>

        {hasDistribution ? (
          <div className="space-y-3">
            <div className="relative h-3 w-full rounded-full bg-white/[0.07]">
              <div
                style={{ left: `${p20Pct}%`, width: `${bandWidth}%` }}
                className="absolute top-0.5 bottom-0.5 rounded-full bg-gradient-to-r from-[#FF4655]/80 via-amber-400/80 to-emerald-400/85"
              />
              <div
                style={{ left: `${p50Pct}%` }}
                title={`Mediana: ${formatDecimal(acsDistribution.p50, 0)} ACS`}
                className="absolute -top-0.5 h-4 w-1 -translate-x-1/2 rounded-full bg-white shadow"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
              <div className="rounded-md bg-[#0F141D]/80 px-2 py-1.5">
                <div className="text-[10px] uppercase text-slate-400">Piso (P20)</div>
                <div className="text-sm font-bold text-slate-200">
                  {formatDecimal(acsDistribution.p20, 0)}
                </div>
              </div>
              <div className="rounded-md border border-white/10 bg-[#0F141D] px-2 py-1.5">
                <div className="text-[10px] uppercase text-slate-300">Mediana (P50)</div>
                <div className="text-sm font-bold text-white">
                  {formatDecimal(acsDistribution.p50, 0)}
                </div>
              </div>
              <div className="rounded-md bg-[#0F141D]/80 px-2 py-1.5">
                <div className="text-[10px] uppercase text-slate-400">Teto (P80)</div>
                <div className="text-sm font-bold text-emerald-300">
                  {formatDecimal(acsDistribution.p80, 0)}
                </div>
              </div>
            </div>

            {acsDistribution.stdDev !== null && (
              <p className="text-[11px] text-slate-400 tabular-nums">
                Desvio padrão de ACS: ±{formatDecimal(acsDistribution.stdDev, 1)} em{' '}
                {consistency.analyzedMatchesCount} partidas.
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-400">Distribuição de ACS indisponível nesta amostra.</p>
        )}
      </div>

      {/* Jogos Apertados */}
      <div className="space-y-3 rounded-lg border border-white/[0.07] bg-[#161C28]/90 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Scale className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Jogos Apertados (13-10 / 13-11 / OT)
            </h4>
          </div>
          {closeMatches.isSmallSample && closeMatches.matchesCount > 0 && (
            <KiboBadge variant="amber" className="px-1.5 py-0 text-[10px]">
              amostra pequena
            </KiboBadge>
          )}
        </div>

        {closeMatches.matchesCount === 0 ? (
          <p className="text-xs text-slate-400">
            Nenhum jogo decidido por até 3 rounds ou prorrogação nesta base.
          </p>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span
                className={cn(
                  'text-2xl font-bold',
                  closeGoodWr ? 'text-emerald-400' : 'text-[#FF7B86]',
                )}
              >
                {formatPercent(closeMatches.winRate, 0)}
              </span>
              <span className="text-xs text-slate-300">
                {closeMatches.wins}V - {closeMatches.losses}D
                {closeMatches.draws > 0 ? ` - ${closeMatches.draws}E` : ''} (
                {closeMatches.matchesCount} jogos)
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
              <div
                style={{ width: `${Math.min(100, Math.max(0, closeWrPct))}%` }}
                className={cn(
                  'h-full rounded-full',
                  closeGoodWr ? 'bg-emerald-500' : 'bg-[#FF4655]',
                )}
              />
            </div>

            <p className="text-xs leading-relaxed text-slate-300">
              Partidas decididas nos detalhes (diferença de até 3 rounds ou OT).
            </p>
          </div>
        )}
      </div>

      {/* Vitórias vs Derrotas */}
      <div className="space-y-3 rounded-lg border border-white/[0.07] bg-[#161C28]/90 p-3.5 sm:p-4 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Activity className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Vitórias vs. Derrotas
            </h4>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {winVsLoss.winsCount}V vs {winVsLoss.lossesCount}D
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 font-mono tabular-nums">
          <div className="rounded-md border border-white/[0.06] bg-[#0F141D]/85 p-3">
            <div className="text-[10px] uppercase text-slate-400">ACS Médio</div>
            <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-bold text-emerald-400">
                V: {formatDecimal(winVsLoss.acsInWins, 0)}
              </span>
              <span className="font-bold text-[#FF7B86]">
                D: {formatDecimal(winVsLoss.acsInLosses, 0)}
              </span>
            </div>
          </div>

          <div className="rounded-md border border-white/[0.06] bg-[#0F141D]/85 p-3">
            <div className="text-[10px] uppercase text-slate-400">K/D Médio</div>
            <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-bold text-emerald-400">
                V: {formatDecimal(winVsLoss.kdInWins, 2)}
              </span>
              <span className="font-bold text-[#FF7B86]">
                D: {formatDecimal(winVsLoss.kdInLosses, 2)}
              </span>
            </div>
          </div>

          <div className="rounded-md border border-white/[0.06] bg-[#0F141D]/85 p-3">
            <div className="text-[10px] uppercase text-slate-400">KAST%</div>
            <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-bold text-emerald-400">
                V: {formatPercent(winVsLoss.kastInWins, 1)}
              </span>
              <span className="font-bold text-[#FF7B86]">
                D: {formatPercent(winVsLoss.kastInLosses, 1)}
              </span>
            </div>
          </div>
        </div>

        {winVsLoss.diagnosisPtBr ? (
          <p className="rounded-md border border-white/[0.06] bg-[#0F141D]/70 px-3 py-2 text-xs leading-relaxed text-slate-200">
            {winVsLoss.diagnosisPtBr}
          </p>
        ) : (
          <p className="text-xs text-slate-400">
            Necessário pelo menos 4 vitórias e 4 derrotas para comparar queda de rendimento.
          </p>
        )}
      </div>
    </div>
  );
}

export function PlayerInsightsSection({
  insights,
  initialTab = 'coach',
}: {
  insights: PlayerInsightsSummary;
  initialTab?: InsightsTabId;
}) {
  const [activeTab, setActiveTab] = useState<InsightsTabId>(initialTab);
  const tabRefs = useRef<Partial<Record<InsightsTabId, HTMLButtonElement | null>>>({});

  const tabs: Array<{ id: InsightsTabId; label: string; shortLabel: string }> = [
    { id: 'coach', label: 'Coach', shortLabel: 'Coach' },
    { id: 'session', label: 'Sessão & Fadiga', shortLabel: 'Sessão' },
    { id: 'consistency', label: 'Consistência', shortLabel: 'Consistência' },
  ];

  const activeSessionCount = insights.sessionFatigue.currentSessionMatchesCount;

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex]!;
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  return (
    <KiboCard className="border-white/[0.08] p-4 sm:p-5">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-2">
            <Brain className="h-4 w-4 shrink-0 text-[#FF4655]" aria-hidden="true" />
            <h3 className="truncate text-xs font-bold uppercase tracking-widest text-slate-200">
              Coach &amp; Insights Acionáveis
            </h3>
            {activeSessionCount > 0 && (
              <KiboBadge variant="cyan" className="hidden shrink-0 sm:inline-flex font-mono text-[11px]">
                Sessão: {activeSessionCount}
              </KiboBadge>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Visões de insights acionáveis"
            className="inline-flex shrink-0 flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0F141D] p-1 sm:flex-nowrap"
          >
            {tabs.map((tab, index) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`insights-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  tabIndex={isActive ? 0 : -1}
                  aria-selected={isActive}
                  aria-controls={isActive ? `insights-panel-${tab.id}` : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={cn(
                    'min-h-11 shrink-0 cursor-pointer whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4655] sm:px-3',
                    isActive
                      ? 'bg-[#D62839] text-white'
                      : 'text-slate-300 hover:bg-white/[0.05] hover:text-white',
                  )}
                >
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          id={`insights-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`insights-tab-${activeTab}`}
        >
          {activeTab === 'coach' && (
            <PlaystyleDiagnosisPanel diagnosis={insights.playstyleDiagnosis} />
          )}
          {activeTab === 'session' && (
            <SessionFatiguePanel fatigue={insights.sessionFatigue} />
          )}
          {activeTab === 'consistency' && (
            <ConsistencyImpactPanel consistency={insights.consistencyImpact} />
          )}
        </div>
      </div>
    </KiboCard>
  );
}
