'use client';

import { ChevronDown, History, Loader2 } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import type { MatchDetail, MatchHistoryItem, Region } from '@/domain/types';
import type { ApiErrorResponse } from '@/lib/errors';
import {
  cn,
  formatDecimal,
  formatLocalDatePtBr,
  formatPercent,
  formatSignedRr,
} from '@/lib/format';
import { MatchDetailPanel, type MatchDetailState } from './match-detail-panel';

export function MatchHistoryTable({
  matches,
  region = 'br',
  ownerPuuid,
  ownerName,
  ownerTag,
  hasMore = false,
  maxLimit = 100,
  isLoadingMore = false,
  loadMoreError = null,
  onLoadMore,
  isBackfilling = false,
  backfillCooldownSec = 0,
  backfillReachedEnd = false,
  backfillMessage = null,
  backfillError = null,
  onBackfillOlder,
}: {
  matches: MatchHistoryItem[];
  region?: Region;
  ownerPuuid?: string;
  ownerName?: string;
  ownerTag?: string;
  hasMore?: boolean;
  maxLimit?: number;
  isLoadingMore?: boolean;
  loadMoreError?: string | null;
  onLoadMore?: () => void;
  isBackfilling?: boolean;
  backfillCooldownSec?: number;
  backfillReachedEnd?: boolean;
  backfillMessage?: string | null;
  backfillError?: string | null;
  onBackfillOlder?: () => void;
}) {
  const [onlyToday, setOnlyToday] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [detailByMatchId, setDetailByMatchId] = useState<Record<string, MatchDetailState>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function fetchMatchDetail(matchId: string) {
    setDetailByMatchId((prev) => ({
      ...prev,
      [matchId]: { status: 'loading' },
    }));

    try {
      const url = `/api/match/${encodeURIComponent(region)}/${encodeURIComponent(matchId)}`;
      const res = await fetch(url);
      const json = await res.json().catch(() => null);
      if (!mountedRef.current) return;

      if (!res.ok) {
        const apiErr = json as ApiErrorResponse | null;
        setDetailByMatchId((prev) => ({
          ...prev,
          [matchId]: {
            status: 'error',
            message:
              apiErr?.error?.message ??
              'Não foi possível carregar o detalhe desta partida.',
            retryAfterSec: apiErr?.error?.retryAfterSec,
          },
        }));
        return;
      }

      const detail = json as MatchDetail;
      setDetailByMatchId((prev) => ({
        ...prev,
        [matchId]: { status: 'loaded', detail },
      }));
    } catch {
      if (!mountedRef.current) return;
      setDetailByMatchId((prev) => ({
        ...prev,
        [matchId]: {
          status: 'error',
          message: 'Falha de conexão ao carregar o detalhe da partida. Tente novamente.',
        },
      }));
    }
  }

  function handleToggleRow(matchId: string) {
    const nextExpanded = !expandedIds[matchId];
    setExpandedIds((prev) => ({ ...prev, [matchId]: nextExpanded }));

    if (nextExpanded) {
      const existing = detailByMatchId[matchId];
      if (!existing || existing.status === 'error') {
        void fetchMatchDetail(matchId);
      }
    }
  }

  const visible = onlyToday ? matches.filter((m) => m.isToday) : matches;

  return (
    <KiboCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
        <span className="text-xs font-bold uppercase tracking-widest text-slate-300">
          Histórico Partida a Partida
        </span>
        <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0F141D] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setOnlyToday(false)}
            className={cn(
              'min-h-11 cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors',
              !onlyToday ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200',
            )}
          >
            Todas ({matches.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyToday(true)}
            className={cn(
              'min-h-11 cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors',
              onlyToday ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200',
            )}
          >
            Somente Hoje ({matches.filter((m) => m.isToday).length})
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-400">
          Nenhuma partida encontrada para este filtro.
        </div>
      ) : (
        <>
          <p className="px-4 pt-2 text-right text-xs text-slate-400 md:hidden">Deslize a tabela para o lado →</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.06] bg-[#0F141D]/70 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-3 pl-4">Partida</th>
                <th className="px-3 py-2.5">Placar</th>
                <th className="px-3 py-2.5">Delta RR</th>
                <th className="px-3 py-2.5">K / D / A</th>
                <th className="px-3 py-2.5 text-right">K/D</th>
                <th className="px-3 py-2.5 text-right">ACS</th>
                <th className="px-3 py-2.5 text-right">HS%</th>
                <th className="px-3 py-2.5 text-right">ADR</th>
                <th className="py-2.5 pr-4 pl-3 text-right">Data</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {visible.map((m) => {
                const isExpanded = Boolean(expandedIds[m.matchId]);
                const panelId = `match-detail-${m.matchId}`;
                const detailState = detailByMatchId[m.matchId] ?? { status: 'loading' as const };
                const borderAccent = m.isRemake
                  ? 'border-l-slate-500'
                  : m.isDraw
                    ? 'border-l-amber-400'
                    : m.won
                      ? 'border-l-emerald-500'
                      : 'border-l-[#FF4655]';

                return (
                  <Fragment key={m.matchId}>
                    <tr
                      tabIndex={0}
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      onClick={() => handleToggleRow(m.matchId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleToggleRow(m.matchId);
                        }
                      }}
                      className={cn(
                        'cursor-pointer border-l-4 transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#FF4655]',
                        borderAccent,
                        isExpanded && 'bg-white/[0.03]',
                      )}
                    >
                      <td className="py-3 pr-3 pl-3.5">
                        <div className="flex items-center gap-2.5">
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200',
                              isExpanded && 'rotate-180 text-white',
                            )}
                            aria-hidden="true"
                          />
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#181F2C] font-mono text-xs font-bold text-slate-200">
                            {m.agentName.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold text-white">
                              <span>{m.mapName}</span>
                              {m.isToday && (
                                <KiboBadge variant="cyan" className="px-1.5 py-0 text-[10px]">
                                  HOJE
                                </KiboBadge>
                              )}
                              {m.isRemake && (
                                <KiboBadge variant="neutral" className="px-1.5 py-0 text-[10px]">
                                  Remake
                                </KiboBadge>
                              )}
                            </div>
                            <div className="text-xs text-slate-400">{m.agentName}</div>
                          </div>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 font-mono font-bold tabular-nums">
                        <span
                          className={cn(
                            m.isDraw
                              ? 'text-amber-300'
                              : m.won
                                ? 'text-emerald-400'
                                : 'text-[#FF4655]',
                          )}
                        >
                          {m.scoreLine}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 font-mono tabular-nums">
                        {m.rrDelta !== null ? (
                          <span
                            className={cn(
                              'inline-flex rounded px-2 py-0.5 text-xs font-bold',
                              m.rrDelta > 0
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : m.rrDelta < 0
                                  ? 'bg-[#FF4655]/15 text-[#FF4655]'
                                  : 'bg-white/[0.06] text-slate-300',
                            )}
                          >
                            {formatSignedRr(m.rrDelta)} RR
                          </span>
                        ) : (
                          <span
                            className="text-xs text-slate-500"
                            title="Sem evento de RR registrado na API para esta partida"
                          >
                            Indisponível
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 font-mono text-slate-200 tabular-nums">
                        {m.kills} / <span className="text-slate-400">{m.deaths}</span> / {m.assists}
                      </td>

                      <td
                        className={cn(
                          'px-3 py-3 text-right font-mono font-semibold tabular-nums',
                          m.kd !== null && m.kd >= 1.2
                            ? 'text-emerald-400'
                            : m.kd !== null && m.kd < 0.9
                              ? 'text-[#FF7B86]'
                              : 'text-slate-200',
                        )}
                      >
                        {formatDecimal(m.kd, 2)}
                      </td>

                      <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                        {formatDecimal(m.acs, 0)}
                      </td>

                      <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                        {formatPercent(m.hsPct)}
                      </td>

                      <td className="px-3 py-3 text-right font-mono text-slate-200 tabular-nums">
                        {formatDecimal(m.adr, 0)}
                      </td>

                      <td className="py-3 pr-4 pl-3 text-right font-mono text-xs text-slate-400 tabular-nums">
                        <div>{formatLocalDatePtBr(m.localDate)}</div>
                        <div className="text-[11px] text-slate-500">{m.localTimeLabel}</div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr id={panelId} className={cn('border-l-4', borderAccent)}>
                        <td colSpan={9} className="p-0">
                          <MatchDetailPanel
                            state={detailState}
                            ownerPuuid={ownerPuuid}
                            ownerName={ownerName}
                            ownerTag={ownerTag}
                            onRetry={() => void fetchMatchDetail(m.matchId)}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {!onlyToday && hasMore && onLoadMore ? (
          <div className="flex flex-col items-center gap-2 border-t border-white/[0.07] px-4 py-4 sm:px-5">
            {loadMoreError && (
              <p className="text-xs text-[#FF7B86]" role="alert">
                {loadMoreError}
              </p>
            )}
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={onLoadMore}
              className={cn(
                'inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors',
                isLoadingMore
                  ? 'cursor-not-allowed border-white/10 bg-white/[0.03] text-slate-400'
                  : 'cursor-pointer border-white/15 bg-white/[0.05] text-slate-100 hover:bg-white/[0.1]',
              )}
            >
              {isLoadingMore ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Carregando...
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Carregar mais partidas
                </>
              )}
            </button>
          </div>
        ) : !onlyToday && !hasMore && matches.length < maxLimit && (onBackfillOlder || backfillReachedEnd || backfillMessage || backfillError) ? (
          <div className="flex flex-col items-center gap-2 border-t border-white/[0.07] px-4 py-4 text-center sm:px-5">
            {backfillError && (
              <p className="text-xs text-[#FF7B86]" role="alert">
                {backfillError}
              </p>
            )}
            {backfillMessage && (
              <p className="text-xs text-slate-300" role="status">
                {backfillMessage}
              </p>
            )}
            {backfillReachedEnd ? (
              <p className="text-xs text-slate-400">
                Não há mais partidas competitivas anteriores disponíveis.
              </p>
            ) : onBackfillOlder ? (
              <button
                type="button"
                disabled={isBackfilling || backfillCooldownSec > 0}
                onClick={onBackfillOlder}
                className={cn(
                  'inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors',
                  isBackfilling || backfillCooldownSec > 0
                    ? 'cursor-not-allowed border-white/10 bg-white/[0.03] text-slate-400'
                    : 'cursor-pointer border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.09]',
                )}
              >
                {isBackfilling ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Buscando partidas antigas...
                  </>
                ) : backfillCooldownSec > 0 ? (
                  <>
                    <History className="h-3.5 w-3.5" />
                    Aguarde {backfillCooldownSec}s para buscar mais
                  </>
                ) : (
                  <>
                    <History className="h-3.5 w-3.5" />
                    Buscar partidas mais antigas
                  </>
                )}
              </button>
            ) : null}
          </div>
        ) : !onlyToday && !hasMore && matches.length >= maxLimit ? (
          <div className="flex flex-col items-center gap-1 border-t border-white/[0.07] px-4 py-3 text-center text-xs text-slate-400 sm:px-5">
            {backfillMessage && (
              <p className="text-xs text-slate-300" role="status">
                {backfillMessage}
              </p>
            )}
            <span>Limite máximo de {maxLimit} partidas exibido.</span>
          </div>
        ) : null}
        </>
      )}
    </KiboCard>
  );
}
