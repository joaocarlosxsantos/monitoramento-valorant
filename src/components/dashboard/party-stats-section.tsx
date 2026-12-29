'use client';

import { Users } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import type { PartyGroupStat, PartyStatsSummary } from '@/domain/types';
import { cn, formatPercent } from '@/lib/format';

export type PartyTabId = 'duos' | 'trios' | 'squads';

export function getInitialPartyTab(partyStats: PartyStatsSummary): PartyTabId {
  if (partyStats.duos.length > 0) return 'duos';
  if (partyStats.trios.length > 0) return 'trios';
  if (partyStats.squads.length > 0) return 'squads';
  return 'duos';
}

function formatRiotId(name: string, tag: string): string {
  return tag ? `${name}#${tag}` : name;
}

function PartyCategoryColumn({
  title,
  emptyLabel,
  groups,
}: {
  title: string;
  emptyLabel: string;
  groups: PartyGroupStat[];
}) {
  return (
    <div className="min-w-0 space-y-3 rounded-lg border border-white/[0.07] bg-[#161C28]/80 p-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">{title}</h3>
        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
          {groups.length}
        </span>
      </div>

      {groups.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400">{emptyLabel}</p>
      ) : (
        <div className="space-y-2.5">
          {groups.map((group, idx) => {
            const winPct = group.winRate ?? 0;
            const goodWinrate = group.winRate !== null && group.winRate >= 50;
            const groupKey = `${group.category}-${idx}-${group.members.map((m) => `${m.name}#${m.tag}`).join('|')}`;

            return (
              <div
                key={groupKey}
                className="space-y-2 rounded-lg border border-white/[0.06] bg-[#0F141D]/70 p-3 transition-colors hover:border-white/[0.12]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {group.members.map((member, mIdx) => (
                        <span
                          key={`${mIdx}-${member.name}#${member.tag}`}
                          className="max-w-full break-words rounded bg-white/[0.05] px-1.5 py-0.5 text-xs font-semibold text-white"
                        >
                          {formatRiotId(member.name, member.tag)}
                        </span>
                      ))}
                    </div>
                    {group.isSmallSample && (
                      <div>
                        <KiboBadge variant="amber" className="px-1.5 py-0 text-[10px]">
                          Amostra pequena
                        </KiboBadge>
                      </div>
                    )}
                  </div>

                  <span
                    className={cn(
                      'shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-bold tabular-nums',
                      group.winRate === null
                        ? 'bg-white/[0.06] text-slate-300'
                        : goodWinrate
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-[#FF4655]/15 text-[#FF4655]',
                    )}
                  >
                    {formatPercent(group.winRate)}
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    style={{ width: `${Math.min(100, Math.max(0, winPct))}%` }}
                    className={cn(
                      'h-full rounded-full',
                      group.winRate === null
                        ? 'bg-slate-500'
                        : goodWinrate
                          ? 'bg-emerald-500'
                          : 'bg-[#FF4655]',
                    )}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
                  <span>
                    {group.matchesCount} {group.matchesCount === 1 ? 'partida' : 'partidas'}
                  </span>
                  <span>
                    {group.wins}V - {group.losses}D
                    {group.draws > 0 ? ` - ${group.draws}E` : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PartyStatsSection({
  partyStats,
  variant = 'default',
}: {
  partyStats: PartyStatsSummary;
  variant?: 'default' | 'sidebar';
}) {
  const [activeCategory, setActiveCategory] = useState<PartyTabId>(() =>
    getInitialPartyTab(partyStats),
  );
  const tabRefs = useRef<Partial<Record<PartyTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const activeCount =
      activeCategory === 'duos'
        ? partyStats.duos.length
        : activeCategory === 'trios'
          ? partyStats.trios.length
          : partyStats.squads.length;
    if (activeCount === 0) {
      const fallback = getInitialPartyTab(partyStats);
      if (fallback !== activeCategory) {
        setActiveCategory(fallback);
      }
    }
  }, [activeCategory, partyStats]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % categories.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + categories.length) % categories.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = categories.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = categories[nextIndex];
    if (nextTab) {
      setActiveCategory(nextTab.id);
      tabRefs.current[nextTab.id]?.focus();
    }
  }
  const hasAnyGroup =
    partyStats.duos.length > 0 ||
    partyStats.trios.length > 0 ||
    partyStats.squads.length > 0;

  const duosCategory = {
    id: 'duos' as const,
    label: 'Duos',
    title: 'Duos',
    emptyLabel: 'Nenhuma partida em duo.',
    groups: partyStats.duos,
  };
  const categories: Array<{
    id: PartyTabId;
    label: string;
    title: string;
    emptyLabel: string;
    groups: PartyGroupStat[];
  }> = [
    duosCategory,
    {
      id: 'trios',
      label: 'Trios',
      title: 'Trios',
      emptyLabel: 'Nenhuma partida em trio.',
      groups: partyStats.trios,
    },
    {
      id: 'squads',
      label: 'Squads',
      title: 'Squads (4+)',
      emptyLabel: 'Nenhuma partida em squad.',
      groups: partyStats.squads,
    },
  ];

  const activeCategoryData =
    categories.find((cat) => cat.id === activeCategory) ?? duosCategory;

  return (
    <KiboCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#FF7B86]" aria-hidden="true" />
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-300">
            Melhores Duos, Trios e Squads
          </h2>
        </div>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {partyStats.analyzedMatchesCount}{' '}
          {partyStats.analyzedMatchesCount === 1
            ? 'partida competitiva analisada'
            : 'partidas competitivas analisadas'}
        </span>
      </div>

      {partyStats.analyzedMatchesCount === 0 ? (
        <div className="space-y-1 p-8 text-center">
          <p className="text-sm font-semibold text-slate-200">Ainda sem dados de grupo</p>
          <p className="text-xs text-slate-400">
            As partidas salvas ainda não possuem dados de grupo. Sincronize novas partidas competitivas para preencher esta seção.
          </p>
        </div>
      ) : !hasAnyGroup ? (
        <div className="space-y-1 p-8 text-center">
          <p className="text-sm font-semibold text-slate-200">Só partidas solo</p>
          <p className="text-xs text-slate-400">
            Todas as {partyStats.analyzedMatchesCount}{' '}
            {partyStats.analyzedMatchesCount === 1
              ? 'partida analisada foi jogada'
              : 'partidas analisadas foram jogadas'}{' '}
            solo.
          </p>
        </div>
      ) : variant === 'sidebar' ? (
        <>
          {/* Layout 1-coluna (<1280px): mantém 3 colunas em md+ */}
          <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 md:grid-cols-3 xl:hidden">
            {categories.map((cat) => (
              <PartyCategoryColumn
                key={cat.id}
                title={cat.title}
                emptyLabel={cat.emptyLabel}
                groups={cat.groups}
              />
            ))}
          </div>

          {/* Lateral direita (>=1280px): abas compactas com largura cheia */}
          <div className="hidden space-y-3 p-4 xl:block">
            <div
              role="tablist"
              aria-label="Categorias de grupo"
              className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[#0F141D] p-1"
            >
              {categories.map((cat, idx) => {
                const isActive = cat.id === activeCategoryData.id;
                const tabId = `party-tab-${cat.id}`;
                const panelId = `party-panel-${cat.id}`;
                return (
                  <button
                    key={cat.id}
                    ref={(el) => {
                      tabRefs.current[cat.id] = el;
                    }}
                    id={tabId}
                    type="button"
                    role="tab"
                    tabIndex={isActive ? 0 : -1}
                    aria-selected={isActive}
                    aria-controls={panelId}
                    onClick={() => setActiveCategory(cat.id)}
                    onKeyDown={(event) => handleTabKeyDown(event, idx)}
                    className={cn(
                      'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4655]',
                      isActive
                        ? 'bg-[#D62839] text-white shadow-sm shadow-[#D62839]/30'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
                    )}
                  >
                    <span>{cat.label}</span>
                    <span
                      className={cn(
                        'font-mono text-[11px] tabular-nums',
                        isActive ? 'text-white/95' : 'text-slate-400',
                      )}
                    >
                      ({cat.groups.length})
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              id={`party-panel-${activeCategoryData.id}`}
              role="tabpanel"
              aria-labelledby={`party-tab-${activeCategoryData.id}`}
            >
              <PartyCategoryColumn
                title={activeCategoryData.title}
                emptyLabel={activeCategoryData.emptyLabel}
                groups={activeCategoryData.groups}
              />
            </div>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 lg:grid-cols-3">
          {categories.map((cat) => (
            <PartyCategoryColumn
              key={cat.id}
              title={cat.title}
              emptyLabel={cat.emptyLabel}
              groups={cat.groups}
            />
          ))}
        </div>
      )}
    </KiboCard>
  );
}
