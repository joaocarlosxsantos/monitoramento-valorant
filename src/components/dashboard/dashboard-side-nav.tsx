'use client';

import {
  Activity,
  Brain,
  CalendarDays,
  Clock,
  Crosshair,
  Flame,
  History,
  RefreshCw,
  Trophy,
  Users,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type MouseEvent,
} from 'react';
import { KiboBadge } from '@/components/ui/kibo-primitives';
import { RankIcon } from '@/components/ui/rank-icon';
import type { AccountProfile, RankSummary, TodaySummary } from '@/domain/types';
import { cn, formatSignedRr } from '@/lib/format';

export interface DashboardNavItem {
  id: string;
  label: string;
  shortLabel: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

export const LEFT_RAIL_NAV_ITEMS: readonly DashboardNavItem[] = [
  { id: 'resumo-hoje', label: 'Resumo de Hoje', shortLabel: 'Resumo', icon: Flame },
  { id: 'timeline-7d', label: 'Últimos 7 Dias', shortLabel: '7 Dias', icon: CalendarDays },
  { id: 'evolucao-rr', label: 'Evolução de RR', shortLabel: 'Evolução', icon: Activity },
  { id: 'insights', label: 'Coach & Insights', shortLabel: 'Insights', icon: Brain },
  { id: 'historico', label: 'Histórico / Abas', shortLabel: 'Histórico', icon: History },
  { id: 'recordes', label: 'Recordes', shortLabel: 'Recordes', icon: Trophy },
  { id: 'rounds', label: 'Rounds & Armas', shortLabel: 'Rounds', icon: Crosshair },
  { id: 'duos', label: 'Duos & Horários', shortLabel: 'Duos', icon: Users },
] as const;

export const QUICK_NAV_ITEMS: readonly DashboardNavItem[] = [
  { id: 'resumo-hoje', label: 'Resumo de Hoje', shortLabel: 'Resumo', icon: Flame },
  { id: 'timeline-7d', label: 'Últimos 7 Dias', shortLabel: '7 Dias', icon: CalendarDays },
  { id: 'evolucao-rr', label: 'Evolução de RR', shortLabel: 'Evolução', icon: Activity },
  { id: 'insights', label: 'Coach & Insights', shortLabel: 'Insights', icon: Brain },
  { id: 'historico', label: 'Histórico', shortLabel: 'Histórico', icon: History },
  { id: 'recordes', label: 'Recordes', shortLabel: 'Recordes', icon: Trophy },
  { id: 'rounds', label: 'Rounds', shortLabel: 'Rounds', icon: Crosshair },
  { id: 'duos', label: 'Duos', shortLabel: 'Duos', icon: Users },
  { id: 'horarios', label: 'Horários', shortLabel: 'Horários', icon: Clock },
] as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function scrollToDashboardSection(sectionId: string): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(sectionId);
  if (!el) return;
  el.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start',
  });
}

export interface SectionCandidate {
  id: string;
  top: number;
}

export function pickClosestSectionId(
  candidates: readonly SectionCandidate[],
  stickyOffset: number,
  preferredId?: string | null,
): string | null {
  if (candidates.length === 0) return null;

  let best = candidates[0]!;
  let bestDistance = Math.abs(best.top - stickyOffset);

  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i]!;
    const distance = Math.abs(candidate.top - stickyOffset);
    if (distance < bestDistance - 1) {
      best = candidate;
      bestDistance = distance;
    } else if (
      Math.abs(distance - bestDistance) <= 1 &&
      preferredId &&
      candidate.id === preferredId
    ) {
      best = candidate;
      bestDistance = distance;
    }
  }

  return best.id;
}

const CLICK_LOCK_DURATION_MS = 750;

export function useActiveDashboardSection(
  sectionIds: readonly string[],
  stickyOffset = 80,
): {
  activeId: string;
  selectSection: (id: string) => void;
} {
  const [activeId, setActiveId] = useState<string>(sectionIds[0] ?? 'resumo-hoje');
  const lockUntilRef = useRef<number>(0);
  const preferredIdRef = useRef<string | null>(null);

  const selectSection = useCallback((id: string) => {
    preferredIdRef.current = id;
    lockUntilRef.current = Date.now() + CLICK_LOCK_DURATION_MS;
    setActiveId(id);
  }, []);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }

    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const visibleIds = new Set<string>();

    const clearLockOnManualInput = () => {
      lockUntilRef.current = 0;
    };

    window.addEventListener('wheel', clearLockOnManualInput, { passive: true });
    window.addEventListener('touchstart', clearLockOnManualInput, { passive: true });

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visibleIds.add(entry.target.id);
          } else {
            visibleIds.delete(entry.target.id);
          }
        }

        if (Date.now() < lockUntilRef.current) {
          return;
        }

        if (visibleIds.size > 0) {
          const candidates: SectionCandidate[] = [];
          for (const el of elements) {
            if (visibleIds.has(el.id)) {
              candidates.push({ id: el.id, top: el.getBoundingClientRect().top });
            }
          }
          const closest = pickClosestSectionId(
            candidates,
            stickyOffset,
            preferredIdRef.current,
          );
          if (closest) {
            setActiveId(closest);
          }
        }
      },
      {
        rootMargin: '-18% 0px -65% 0px',
        threshold: 0,
      },
    );

    for (const el of elements) {
      observer.observe(el);
    }

    return () => {
      observer.disconnect();
      window.removeEventListener('wheel', clearLockOnManualInput);
      window.removeEventListener('touchstart', clearLockOnManualInput);
    };
  }, [sectionIds, stickyOffset]);

  return { activeId, selectSection };
}

function getTodayRrToneClass(rrNet: number, matchesCount: number): string {
  if (matchesCount === 0 || rrNet === 0) return 'text-slate-200';
  return rrNet > 0 ? 'text-emerald-400' : 'text-[#FF4655]';
}

function formatTodayRrShort(today: TodaySummary): string {
  if (today.matchesCount === 0) return '0 RR';
  return `${formatSignedRr(today.rrNet)} RR`;
}

const LEFT_RAIL_IDS = LEFT_RAIL_NAV_ITEMS.map((item) => item.id);
const QUICK_NAV_IDS = QUICK_NAV_ITEMS.map((item) => item.id);

export function DashboardLeftRail({
  account,
  rank,
  today,
  isSyncing = false,
  cooldownSec = 0,
  syncMessage = null,
  onSync,
}: {
  account: AccountProfile;
  rank: RankSummary;
  today: TodaySummary;
  isSyncing?: boolean;
  cooldownSec?: number;
  syncMessage?: string | null;
  onSync: () => void;
}) {
  const { activeId, selectSection } = useActiveDashboardSection(LEFT_RAIL_IDS, 80);
  const syncDisabled = isSyncing || cooldownSec > 0;

  function handleNavClick(event: MouseEvent<HTMLAnchorElement>, sectionId: string) {
    event.preventDefault();
    selectSection(sectionId);
    scrollToDashboardSection(sectionId);
  }

  return (
    <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#0F141D]/90 p-2.5 shadow-lg shadow-black/20">
      {/* Mini-status tático */}
      <div className="space-y-1.5 border-b border-white/[0.07] pb-2">
        <div className="flex items-center justify-between gap-1.5">
          <span
            title={`${account.gameName}#${account.tagLine}`}
            className="min-w-0 truncate text-xs font-bold text-white"
          >
            {account.gameName}
            <span className="font-mono font-normal text-slate-400">#{account.tagLine}</span>
          </span>
          <KiboBadge variant="neutral" className="shrink-0 px-1.5 py-0 text-[10px] uppercase">
            {account.region}
          </KiboBadge>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 items-center gap-1.5">
            <RankIcon
              tierId={rank.currentTierId}
              tierName={rank.currentTierName}
              size={20}
              variant="small"
              className="h-5 w-5 shrink-0"
            />
            <span className="truncate font-medium text-slate-200">{rank.currentTierName}</span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-slate-300 tabular-nums">
            {rank.currentRr} RR
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-md bg-white/[0.04] px-2 py-1 text-xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Hoje
          </span>
          <div className="flex items-center gap-1.5 font-mono tabular-nums">
            <span className={cn('font-bold', getTodayRrToneClass(today.rrNet, today.matchesCount))}>
              {formatTodayRrShort(today)}
            </span>
            <span className="text-[11px] text-slate-400">
              {today.wins}V-{today.losses}D
            </span>
          </div>
        </div>
      </div>

      {/* Navegação por âncoras */}
      <nav aria-label="Seções do painel" className="space-y-0">
        {LEFT_RAIL_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeId === item.id;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={isActive ? 'location' : undefined}
              onClick={(event) => handleNavClick(event, item.id)}
              className={cn(
                'flex min-h-8 items-center gap-2 rounded-lg border-l-2 px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4655]',
                isActive
                  ? 'border-[#FF4655] bg-white/[0.06] text-white'
                  : 'border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
              )}
            >
              <Icon
                className={cn('h-4 w-4 shrink-0', isActive ? 'text-[#FF4655]' : 'text-slate-400')}
                aria-hidden={true}
              />
              <span className="truncate">{item.label}</span>
            </a>
          );
        })}
      </nav>

      {/* Ação rápida de sync */}
      <div className="border-t border-white/[0.07] pt-2">
        <button
          type="button"
          disabled={syncDisabled}
          onClick={onSync}
          className={cn(
            'inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4655] tabular-nums',
            syncDisabled
              ? 'cursor-not-allowed border border-white/12 bg-white/[0.04] text-slate-300'
              : 'cursor-pointer bg-[#D62839] text-white hover:bg-[#e03243]',
          )}
        >
          <RefreshCw className={cn('h-3.5 w-3.5 shrink-0', isSyncing && 'animate-spin')} aria-hidden="true" />
          <span>
            {isSyncing
              ? 'Atualizando...'
              : cooldownSec > 0
                ? `Aguarde ${cooldownSec}s`
                : 'Atualizar agora'}
          </span>
        </button>
        {syncMessage && (
          <p role="status" className="mt-1.5 text-[11px] leading-snug text-slate-300">
            {syncMessage}
          </p>
        )}
      </div>
    </div>
  );
}

export function DashboardQuickNavBar({
  today,
  className,
}: {
  today: TodaySummary;
  className?: string;
}) {
  const { activeId, selectSection } = useActiveDashboardSection(QUICK_NAV_IDS, 128);

  function handleNavClick(event: MouseEvent<HTMLAnchorElement>, sectionId: string) {
    event.preventDefault();
    selectSection(sectionId);
    scrollToDashboardSection(sectionId);
  }

  return (
    <div
      className={cn(
        'sticky top-[60px] z-30 items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0F141D]/92 px-3 py-1.5 shadow-md shadow-black/25 backdrop-blur-md',
        className,
      )}
    >
      <nav aria-label="Atalhos das seções do painel" className="flex min-w-0 items-center gap-1 overflow-x-auto">
        {QUICK_NAV_ITEMS.map((item) => {
          const isActive = activeId === item.id;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={isActive ? 'location' : undefined}
              onClick={(event) => handleNavClick(event, item.id)}
              className={cn(
                'inline-flex min-h-11 shrink-0 items-center rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4655]',
                isActive
                  ? 'bg-white/[0.08] text-white'
                  : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
              )}
            >
              {item.shortLabel}
            </a>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5 font-mono text-xs tabular-nums">
        <span className="text-slate-400">Hoje:</span>
        <span className={cn('font-bold', getTodayRrToneClass(today.rrNet, today.matchesCount))}>
          {formatTodayRrShort(today)}
        </span>
      </div>
    </div>
  );
}
