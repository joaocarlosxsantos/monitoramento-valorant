'use client';

import { AlertCircle, AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { saveRecentAccount } from '@/components/search/recent-storage';
import { KiboCard, KiboSkeleton, KiboTabs } from '@/components/ui/kibo-primitives';
import type { HistoryBackfillResponse, PlayerDashboardResponse } from '@/domain/types';
import {
  BACKFILL_PAGE_SIZE,
  DEFAULT_BACKFILL_START,
  DEFAULT_MATCHES_LIMIT,
  MATCHES_PAGE_STEP,
} from '@/domain/validators';
import type { ApiErrorResponse } from '@/lib/errors';
import { AgentsPerformanceTable } from './agents-performance-table';
import {
  DashboardLeftRail,
  DashboardQuickNavBar,
  prefersReducedMotion,
} from './dashboard-side-nav';
import { MapsPerformanceGrid } from './maps-performance-grid';
import { MatchHistoryTable } from './match-history-table';
import { OverviewKpiGrid } from './overview-kpi-grid';
import { PartyStatsSection } from './party-stats-section';
import { PersonalRecordsBlock } from './personal-records-block';
import { PlayerInsightsSection } from './player-insights-section';
import { PoolPlanBanner } from './pool-plan-banner';
import { RankProgressCard } from './rank-progress-card';
import { RoundStatsSection } from './round-stats-section';
import { RrDailyTimelineCard } from './rr-daily-timeline';
import { RrEvolutionChart } from './rr-evolution-chart';
import {
  buildSessionEntryKey,
  hasSessionEntered,
  markSessionEntered,
} from './session-entry';
import { StaleDataBanner } from './stale-data-banner';
import {
  buildPlayerPollUrl,
  ENTRY_REVALIDATE_DELAYS_MS,
  MANUAL_SYNC_POLL_DELAYS_MS,
  pollForSyncedDashboard,
  runSyncConfirmationRead,
  shouldApplyDashboardUpdate,
  SYNC_CONFIRM_DELAY_MS,
  SYNC_IN_PROGRESS_MESSAGE,
  SYNC_STILL_RUNNING_MESSAGE,
  SYNC_SUCCESS_MESSAGE,
  type DashboardUpdateSource,
} from './sync-polling';
import { SyncStatusBar } from './sync-status-bar';
import { TimePerformanceSection } from './time-performance-section';
import { TodaySummaryHero } from './today-summary-hero';

type TabId = 'matches' | 'agents' | 'maps';

export function PlayerDashboardClient({
  region,
  name,
  tag,
}: {
  region: string;
  name: string;
  tag: string;
}) {
  const [data, setData] = useState<PlayerDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code: string; message: string; retryAfterSec?: number } | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [currentLimit, setCurrentLimit] = useState(DEFAULT_MATCHES_LIMIT);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [isBackfilling, setIsBackfilling] = useState(false);
  const [backfillCooldownSec, setBackfillCooldownSec] = useState(0);
  const [nextBackfillStart, setNextBackfillStart] = useState(DEFAULT_BACKFILL_START);
  const [backfillReachedEnd, setBackfillReachedEnd] = useState(false);
  const [backfillMessage, setBackfillMessage] = useState<string | null>(null);
  const [backfillError, setBackfillError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('matches');
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const manualSyncAbortRef = useRef<AbortController | null>(null);
  const entryPollAbortRef = useRef<AbortController | null>(null);
  const confirmPollAbortRef = useRef<AbortController | null>(null);
  const currentLimitRef = useRef(currentLimit);
  const dataRef = useRef<PlayerDashboardResponse | null>(null);

  useEffect(() => {
    currentLimitRef.current = currentLimit;
  }, [currentLimit]);

  const cancelActivePolls = useCallback(() => {
    entryPollAbortRef.current?.abort();
    entryPollAbortRef.current = null;
    manualSyncAbortRef.current?.abort();
    manualSyncAbortRef.current = null;
    confirmPollAbortRef.current?.abort();
    confirmPollAbortRef.current = null;
  }, []);

  const getClientTimezone = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
    } catch {
      return 'America/Sao_Paulo';
    }
  };

  const applyCooldownFromMeta = useCallback((nextManualSyncAt: string | null) => {
    if (!nextManualSyncAt) {
      setCooldownSec(0);
      return;
    }
    const diff = Math.ceil((new Date(nextManualSyncAt).getTime() - Date.now()) / 1000);
    setCooldownSec(diff > 0 ? diff : 0);
  }, []);

  const applyDashboardUpdate = useCallback(
    (
      dto: PlayerDashboardResponse,
      options: { resetBackfillStart?: boolean; source: DashboardUpdateSource },
    ): boolean => {
      if (
        !shouldApplyDashboardUpdate({
          current: dataRef.current,
          incoming: dto,
          currentLimit: currentLimitRef.current,
          source: options.source,
        })
      ) {
        return false;
      }

      dataRef.current = dto;
      setData(dto);
      setNextBackfillStart((prev) =>
        options.resetBackfillStart
          ? Math.max(DEFAULT_BACKFILL_START, dto.recentMatches.length)
          : Math.max(prev, dto.recentMatches.length),
      );
      applyCooldownFromMeta(dto.meta.nextManualSyncAt);
      saveRecentAccount({
        region: dto.account.region,
        name: dto.account.gameName,
        tag: dto.account.tagLine,
        lastTierId: dto.rank.currentTierId,
        lastTierName: dto.rank.currentTierName,
        lastRr: dto.rank.currentRr,
        viewedAt: new Date().toISOString(),
      });
      return true;
    },
    [applyCooldownFromMeta],
  );

  const fetchPollSnapshot = useCallback(
    async (
      tz: string,
      limit: number,
      signal: AbortSignal,
    ): Promise<PlayerDashboardResponse | null> => {
      const url = buildPlayerPollUrl({ region, name, tag, tz, limit });
      const res = await fetch(url, { cache: 'no-store', signal });
      if (signal.aborted || !res.ok) return null;
      const json = (await res.json()) as PlayerDashboardResponse;
      if (signal.aborted) return null;
      return json;
    },
    [region, name, tag],
  );

  const scheduleConfirmationRead = useCallback(
    (tz: string, controller: AbortController) => {
      if (confirmPollAbortRef.current && confirmPollAbortRef.current !== controller) {
        confirmPollAbortRef.current.abort();
      }
      confirmPollAbortRef.current = controller;
      void runSyncConfirmationRead({
        delayMs: SYNC_CONFIRM_DELAY_MS,
        signal: controller.signal,
        fetchSnapshot: (confirmSignal) =>
          fetchPollSnapshot(tz, currentLimitRef.current, confirmSignal),
      }).then((confirmedDto) => {
        if (confirmPollAbortRef.current === controller) {
          confirmPollAbortRef.current = null;
        }
        if (confirmedDto && !controller.signal.aborted) {
          applyDashboardUpdate(confirmedDto, { source: 'poll' });
        }
      });
    },
    [applyDashboardUpdate, fetchPollSnapshot],
  );

  const fetchDashboard = useCallback(async (signal?: AbortSignal) => {
    cancelActivePolls();

    setLoading(true);
    setError(null);
    setIsSyncing(false);
    setSyncMessage(null);
    setLoadMoreError(null);
    setBackfillMessage(null);
    setBackfillError(null);
    setBackfillReachedEnd(false);
    setBackfillCooldownSec(0);
    setNextBackfillStart(DEFAULT_BACKFILL_START);
    setCurrentLimit(DEFAULT_MATCHES_LIMIT);
    currentLimitRef.current = DEFAULT_MATCHES_LIMIT;
    const tz = getClientTimezone();
    const entryKey = buildSessionEntryKey(region, name, tag);
    const isFirstSessionEntry = !hasSessionEntered(entryKey);

    try {
      const params = new URLSearchParams({ tz });
      if (isFirstSessionEntry) {
        params.set('entry', '1');
      }
      const url = `/api/player/${encodeURIComponent(region)}/${encodeURIComponent(name)}/${encodeURIComponent(tag)}?${params.toString()}`;
      const res = await fetch(url, { cache: 'no-store', signal });
      if (signal?.aborted) return;
      const json = await res.json();
      if (signal?.aborted) return;

      if (!res.ok) {
        const apiErr = json as ApiErrorResponse;
        setError({
          code: apiErr.error?.code ?? 'INTERNAL_ERROR',
          message: apiErr.error?.message ?? 'Não foi possível carregar os dados desta conta.',
          retryAfterSec: apiErr.error?.retryAfterSec,
        });
        dataRef.current = null;
        setData(null);
        return;
      }

      const dto = json as PlayerDashboardResponse;
      // Mark after a successful load so React StrictMode cleanup/remount never drops the first-entry sync.
      markSessionEntered(entryKey);
      applyDashboardUpdate(dto, { resetBackfillStart: true, source: 'initial' });

      // When entry=1 returns stale without an error reason, the server started an after() sync.
      // Silently poll DB/cache (without entry=1) so the UI reflects fresh data without F5.
      if (isFirstSessionEntry && dto.meta.syncStatus === 'stale' && !dto.meta.staleReason) {
        const pollController = new AbortController();
        entryPollAbortRef.current = pollController;
        void pollForSyncedDashboard({
          previousLastSyncedAt: dto.meta.lastSyncedAt,
          previousSyncStatus: dto.meta.syncStatus,
          delaysMs: ENTRY_REVALIDATE_DELAYS_MS,
          signal: pollController.signal,
          fetchSnapshot: (pollSignal) =>
            fetchPollSnapshot(tz, currentLimitRef.current, pollSignal),
        }).then((result) => {
          if (entryPollAbortRef.current === pollController) {
            entryPollAbortRef.current = null;
          }
          if (result.status === 'updated' && !pollController.signal.aborted) {
            applyDashboardUpdate(result.dto, { source: 'poll' });
            // Follow-up confirmation read ensures matches/RR written right after lastSyncedAt are reflected.
            scheduleConfirmationRead(tz, pollController);
          }
        });
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setError({
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Falha de conexão com o servidor. Verifique sua internet e tente novamente.',
      });
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [region, name, tag, applyDashboardUpdate, cancelActivePolls, fetchPollSnapshot, scheduleConfirmationRead]);

  // Server metadata has no region: only the loaded account knows the canonical one.
  useEffect(() => {
    if (!data) return;
    const { gameName, tagLine, region: canonical } = data.account;
    document.title = `${gameName}#${tagLine} (${canonical.toUpperCase()}) — Resumo de Hoje · ValPulse Valorant`;
  }, [data]);

  useEffect(() => {
    const controller = new AbortController();
    fetchDashboard(controller.signal);
    return () => {
      controller.abort();
      cancelActivePolls();
    };
  }, [fetchDashboard, cancelActivePolls]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  useEffect(() => {
    if (backfillCooldownSec <= 0) return;
    const timer = setInterval(() => {
      setBackfillCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [backfillCooldownSec]);

  async function handleManualSync() {
    if (isSyncing || cooldownSec > 0) return;

    // Cancel any background entry=1 or confirmation poll so manual sync owns the update flow.
    cancelActivePolls();
    const controller = new AbortController();
    manualSyncAbortRef.current = controller;

    const previousLastSyncedAt = dataRef.current?.meta.lastSyncedAt ?? data?.meta.lastSyncedAt ?? null;
    const previousSyncStatus = dataRef.current?.meta.syncStatus ?? data?.meta.syncStatus ?? null;

    setIsSyncing(true);
    setSyncMessage(null);
    const tz = getClientTimezone();

    try {
      const url = `/api/player/${encodeURIComponent(region)}/${encodeURIComponent(name)}/${encodeURIComponent(tag)}/sync`;
      const res = await fetch(url, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz, limit: currentLimitRef.current }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const json = await res.json();
      if (controller.signal.aborted) return;

      if (res.status === 429) {
        const apiErr = json as ApiErrorResponse;
        if (apiErr.error?.retryAfterSec) {
          setCooldownSec(apiErr.error.retryAfterSec);
        }
        setSyncMessage(apiErr.error?.message ?? 'Aguarde antes de atualizar novamente.');
        return;
      }

      if (res.status === 202) {
        setSyncMessage(SYNC_IN_PROGRESS_MESSAGE);
        const pollResult = await pollForSyncedDashboard({
          previousLastSyncedAt,
          previousSyncStatus,
          delaysMs: MANUAL_SYNC_POLL_DELAYS_MS,
          signal: controller.signal,
          fetchSnapshot: (pollSignal) =>
            fetchPollSnapshot(tz, currentLimitRef.current, pollSignal),
        });

        if (pollResult.status === 'aborted' || controller.signal.aborted) {
          return;
        }

        if (pollResult.status === 'updated') {
          applyDashboardUpdate(pollResult.dto, { source: 'poll' });
          setSyncMessage(pollResult.dto.meta.staleReason ?? SYNC_SUCCESS_MESSAGE);
          // Follow-up confirmation read using the same AbortController so newly written matches/RR appear.
          scheduleConfirmationRead(tz, controller);
          return;
        }

        if (pollResult.lastDto) {
          applyCooldownFromMeta(pollResult.lastDto.meta.nextManualSyncAt);
        }
        setSyncMessage(SYNC_STILL_RUNNING_MESSAGE);
        return;
      }

      if (!res.ok) {
        const apiErr = json as ApiErrorResponse;
        if (apiErr.error?.retryAfterSec) {
          setCooldownSec(apiErr.error.retryAfterSec);
        }
        setSyncMessage(apiErr.error?.message ?? 'Não foi possível atualizar agora.');
        return;
      }

      const dto = json as PlayerDashboardResponse;
      applyDashboardUpdate(dto, { source: 'manual-sync' });
      setSyncMessage(
        dto.meta.dataSource === 'cache-fallback'
          ? (dto.meta.staleReason ?? 'Não foi possível atualizar agora. Mantendo os últimos dados salvos.')
          : (dto.meta.staleReason ?? SYNC_SUCCESS_MESSAGE),
      );
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setSyncMessage('Erro de rede ao sincronizar. Mantendo dados atuais.');
    } finally {
      if (manualSyncAbortRef.current === controller) {
        manualSyncAbortRef.current = null;
        if (!controller.signal.aborted) {
          setIsSyncing(false);
        }
      }
    }
  }

  async function handleLoadMore() {
    if (isLoadingMore || !data || !data.matchesPagination.hasMore) return;
    cancelActivePolls();
    setIsSyncing(false);
    setIsLoadingMore(true);
    setLoadMoreError(null);
    const tz = getClientTimezone();
    const nextLimit = Math.min(
      data.matchesPagination.limit + MATCHES_PAGE_STEP,
      data.matchesPagination.maxLimit,
    );

    try {
      const params = new URLSearchParams({ tz, limit: String(nextLimit) });
      const url = `/api/player/${encodeURIComponent(region)}/${encodeURIComponent(name)}/${encodeURIComponent(tag)}?${params.toString()}`;
      const res = await fetch(url, { cache: 'no-store' });
      const json = await res.json();

      if (!res.ok) {
        const apiErr = json as ApiErrorResponse;
        setLoadMoreError(apiErr.error?.message ?? 'Não foi possível carregar mais partidas.');
        return;
      }

      const dto = json as PlayerDashboardResponse;
      if (applyDashboardUpdate(dto, { source: 'load-more' })) {
        currentLimitRef.current = dto.matchesPagination.limit;
        setCurrentLimit(dto.matchesPagination.limit);
      }
    } catch {
      setLoadMoreError('Falha de conexão ao carregar mais partidas. Tente novamente.');
    } finally {
      setIsLoadingMore(false);
    }
  }

  async function handleBackfillOlder() {
    if (isBackfilling || backfillCooldownSec > 0 || backfillReachedEnd || !data) return;
    cancelActivePolls();
    setIsSyncing(false);
    setIsBackfilling(true);
    setBackfillError(null);
    setBackfillMessage(null);
    const tz = getClientTimezone();
    const requestedLimit = Math.min(
      data.recentMatches.length + BACKFILL_PAGE_SIZE,
      data.matchesPagination.maxLimit,
    );

    try {
      const url = `/api/player/${encodeURIComponent(region)}/${encodeURIComponent(name)}/${encodeURIComponent(tag)}/history`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tz,
          start: nextBackfillStart,
          limit: requestedLimit,
        }),
      });
      const json = await res.json();

      if (res.status === 429) {
        const apiErr = json as ApiErrorResponse;
        if (apiErr.error?.retryAfterSec) {
          setBackfillCooldownSec(apiErr.error.retryAfterSec);
        }
        setBackfillError(
          apiErr.error?.message ?? 'Aguarde antes de buscar mais partidas antigas.',
        );
        return;
      }

      if (res.status === 202) {
        setBackfillMessage(
          'Busca de partidas antigas já está em andamento. Aguarde alguns segundos.',
        );
        return;
      }

      if (!res.ok) {
        const apiErr = json as ApiErrorResponse;
        setBackfillError(
          apiErr.error?.message ?? 'Não foi possível buscar partidas mais antigas agora.',
        );
        return;
      }

      const payload = json as HistoryBackfillResponse;
      if (applyDashboardUpdate(payload.dashboard, { source: 'backfill' })) {
        currentLimitRef.current = payload.dashboard.matchesPagination.limit;
        setCurrentLimit(payload.dashboard.matchesPagination.limit);
      }
      setNextBackfillStart(payload.backfill.nextStart);
      setBackfillReachedEnd(payload.backfill.reachedEnd);

      if (payload.backfill.fetchedCount > 0) {
        setBackfillMessage(
          payload.backfill.fetchedCount === 1
            ? '1 partida antiga carregada.'
            : `${payload.backfill.fetchedCount} partidas antigas carregadas.`,
        );
      } else {
        setBackfillMessage('Nenhuma partida competitiva mais antiga encontrada.');
      }
    } catch {
      setBackfillError('Falha de conexão ao buscar partidas antigas. Tente novamente.');
    } finally {
      setIsBackfilling(false);
    }
  }

  function handleJumpToHistory() {
    setActiveTab('matches');
    tabsRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-[1640px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 2xl:px-8">
        <KiboSkeleton className="h-24 w-full" />
        <KiboSkeleton className="hidden h-12 w-full lg:block wide:hidden" />
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px] wide:grid-cols-[208px_minmax(0,1fr)_340px] 2xl:grid-cols-[228px_minmax(0,1fr)_380px] 2xl:gap-6">
          <KiboSkeleton className="hidden h-96 wide:col-start-1 wide:row-start-1 wide:row-span-2 wide:block" />
          <KiboSkeleton className="h-80 xl:col-start-1 xl:row-start-1 wide:col-start-2" />
          <KiboSkeleton className="h-80 xl:col-start-2 xl:row-start-1 wide:col-start-3" />
          <div className="space-y-5 xl:col-start-1 xl:row-start-2 wide:col-start-2">
            <KiboSkeleton className="h-28 w-full" />
            <KiboSkeleton className="h-72 w-full" />
            <KiboSkeleton className="h-96 w-full" />
          </div>
          <div className="space-y-5 xl:col-start-2 xl:row-start-2 wide:col-start-3">
            <KiboSkeleton className="h-56 w-full" />
            <KiboSkeleton className="h-72 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <KiboCard className="space-y-5 p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FF4655]/15 text-[#FF4655]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-white">
              {error?.code === 'PLAYER_NOT_FOUND'
                ? 'Conta não encontrada'
                : 'Não foi possível carregar o perfil'}
            </h1>
            <p className="text-sm text-slate-400">
              {error?.message ?? 'Verifique o Nome#TAG e a região e tente novamente.'}
            </p>
            {error?.retryAfterSec && (
              <p className="font-mono text-xs text-amber-300">
                Tempo estimado de espera: {error.retryAfterSec}s
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fetchDashboard()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#FF4655] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#ff5a68]"
            >
              <RefreshCw className="h-4 w-4" />
              Tentar novamente
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-white/[0.08]"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar à busca
            </Link>
          </div>
        </KiboCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1640px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 2xl:px-8">
      {/* Faixa 0: Avisos e Identidade (Full-Width) */}
      <StaleDataBanner meta={data.meta} />

      <div>
        <SyncStatusBar
          account={data.account}
          rank={data.rank}
          meta={data.meta}
          isSyncing={isSyncing}
          cooldownSec={cooldownSec}
          onSync={handleManualSync}
        />
        {syncMessage && (
          <p className="mt-2 px-1 text-xs text-slate-300" role="status">
            {syncMessage}
          </p>
        )}
      </div>

      {/* Barra Horizontal Sticky de Âncoras (1024px–1439px) */}
      <DashboardQuickNavBar
        today={data.todaySummary}
        className="hidden lg:flex wide:hidden"
      />

      {/* Shell Widescreen (1 col <1280px | 2 cols 1280–1439px | 3 zonas >=1440px) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px] wide:grid-cols-[208px_minmax(0,1fr)_340px] 2xl:grid-cols-[228px_minmax(0,1fr)_380px] 2xl:gap-6">
        {/* ZONA 1 — Rail Esquerdo FIXO (>= 1440px) */}
        <aside
          aria-label="Navegação rápida e resumo do perfil"
          className="hidden wide:col-start-1 wide:row-start-1 wide:row-span-2 wide:block"
        >
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] space-y-3 overflow-y-auto">
            <DashboardLeftRail
              account={data.account}
              rank={data.rank}
              today={data.todaySummary}
              isSyncing={isSyncing}
              cooldownSec={cooldownSec}
              syncMessage={syncMessage}
              onSync={handleManualSync}
            />
          </div>
        </aside>

        {/* ZONA 2A — Row 1 Centro: Hero de Hoje (Protagonista) */}
        <section
          id="resumo-hoje"
          className="min-w-0 scroll-mt-24 lg:scroll-mt-32 xl:col-start-1 xl:row-start-1 wide:col-start-2 wide:row-start-1 wide:scroll-mt-20"
        >
          <TodaySummaryHero
            account={data.account}
            rank={data.rank}
            today={data.todaySummary}
            overview={data.overview}
            isSyncing={isSyncing}
            cooldownSec={cooldownSec}
            onSync={handleManualSync}
            onJumpToHistory={handleJumpToHistory}
          />
        </section>

        {/* ZONA 3A — Row 1 Direita: Elo Atual + Meta (instância única no DOM) */}
        <section
          id="elo-meta"
          className="min-w-0 scroll-mt-24 lg:scroll-mt-32 xl:col-start-2 xl:row-start-1 wide:col-start-3 wide:row-start-1 wide:scroll-mt-20"
        >
          <RankProgressCard
            puuid={data.account.puuid}
            rank={data.rank}
            today={data.todaySummary}
            rrHistory={data.rrHistory}
            className="h-full"
          />
        </section>

        {/* ZONA 2B — Row 2 Centro: Fluxo Principal Rolante */}
        <div className="min-w-0 space-y-5 xl:col-start-1 xl:row-start-2 wide:col-start-2 wide:row-start-2">
          <section
            id="timeline-7d"
            className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <RrDailyTimelineCard
              timeline={data.rrTimeline}
              recentDrivers={data.insights?.recentDrivers}
            />
          </section>

          <section
            id="visao-geral"
            className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <OverviewKpiGrid overview={data.overview} rank={data.rank} />
          </section>

          <section
            id="evolucao-rr"
            className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <RrEvolutionChart history={data.rrHistory} />
          </section>

          {data.insights && (
            <section
              id="insights"
              className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
            >
              <PlayerInsightsSection insights={data.insights} />
            </section>
          )}

          <section
            id="historico"
            ref={tabsRef}
            className="scroll-mt-24 space-y-4 pt-1 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <KiboTabs<TabId>
              activeTab={activeTab}
              onChange={setActiveTab}
              tabs={[
                { id: 'matches', label: 'Histórico de Partidas', count: data.recentMatches.length },
                { id: 'agents', label: 'Agentes', count: data.agents.length },
                { id: 'maps', label: 'Mapas', count: data.maps.length },
              ]}
            />

            {activeTab === 'matches' && (
              <div className="space-y-3">
                {data.meta.analyticsFallback && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                    <span>
                      Histórico completo indisponível agora; horários, rounds, mapas e recordes exibem apenas as partidas da tela.
                    </span>
                  </div>
                )}
                <MatchHistoryTable
                  matches={data.recentMatches}
                  region={data.account.region}
                  ownerPuuid={data.account.puuid}
                  ownerName={data.account.gameName}
                  ownerTag={data.account.tagLine}
                  hasMore={data.matchesPagination.hasMore}
                  maxLimit={data.matchesPagination.maxLimit}
                  isLoadingMore={isLoadingMore}
                  loadMoreError={loadMoreError}
                  onLoadMore={handleLoadMore}
                  isBackfilling={isBackfilling}
                  backfillCooldownSec={backfillCooldownSec}
                  backfillReachedEnd={backfillReachedEnd}
                  backfillMessage={backfillMessage}
                  backfillError={backfillError}
                  onBackfillOlder={handleBackfillOlder}
                />
              </div>
            )}
            {activeTab === 'agents' && (
              <div className="space-y-4">
                {data.insights && (
                  <PoolPlanBanner poolPlan={data.insights.poolPlan} scope="agents" />
                )}
                <AgentsPerformanceTable agents={data.agents} />
              </div>
            )}
            {activeTab === 'maps' && (
              <div className="space-y-4">
                {data.insights && (
                  <PoolPlanBanner poolPlan={data.insights.poolPlan} scope="maps" />
                )}
                <MapsPerformanceGrid
                  maps={data.maps}
                  bestAgentByMap={data.bestAgentByMap}
                  analyticsFallback={data.meta.analyticsFallback}
                />
              </div>
            )}
          </section>
        </div>

        {/* ZONA 3B — Row 2 Direita: Lateral Analítica ROLANTE */}
        <aside
          aria-label="Análises complementares"
          className="min-w-0 space-y-5 xl:col-start-2 xl:row-start-2 wide:col-start-3 wide:row-start-2"
        >
          <section
            id="recordes"
            className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <PersonalRecordsBlock
              personalRecords={data.personalRecords}
              analyticsFallback={data.meta.analyticsFallback}
              variant="sidebar"
            />
          </section>

          <section
            id="rounds"
            className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <RoundStatsSection
              roundStats={data.roundStats}
              analyticsFallback={data.meta.analyticsFallback}
              variant="sidebar"
            />
          </section>

          <section
            id="duos"
            className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <PartyStatsSection partyStats={data.partyStats} variant="sidebar" />
          </section>

          <section
            id="horarios"
            className="scroll-mt-24 lg:scroll-mt-32 wide:scroll-mt-20"
          >
            <TimePerformanceSection
              timePerformance={data.timePerformance}
              analyticsFallback={data.meta.analyticsFallback}
              variant="sidebar"
            />
          </section>
        </aside>
      </div>
    </div>
  );
}
