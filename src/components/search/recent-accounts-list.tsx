'use client';

import { CalendarDays, Clock, Compass, Crosshair, Target, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';
import { RankIcon } from '@/components/ui/rank-icon';
import {
  loadRecentAccounts,
  removeRecentAccount,
  type RecentAccountItem,
} from './recent-storage';

export type RecentAccountsVariant = 'grid' | 'sidebar';

const FIRST_ACCESS_HIGHLIGHTS = [
  {
    icon: CalendarDays,
    accentClass: 'bg-emerald-500/15 text-emerald-400',
    title: 'Saldo líquido de RR no seu fuso IANA',
    description: 'Separando RR ganho, RR perdido, vitórias/derrotas e sequência exata do dia.',
  },
  {
    icon: Target,
    accentClass: 'bg-amber-500/15 text-amber-300',
    title: 'Elo atual, meta local e histórico de 7 dias',
    description: 'Progresso até o próximo elo, meta salva no navegador e linha do tempo diária.',
  },
  {
    icon: Crosshair,
    accentClass: 'bg-[#FF4655]/15 text-[#FF7B86]',
    title: 'KAST%, First Bloods, melhores duos e placar dos 10 jogadores',
    description: 'Análise por round, top armas, desempenho por horário e detalhe completo da partida.',
  },
] as const;

export function RecentAccountsList({
  variant = 'grid',
  initialAccounts,
}: {
  variant?: RecentAccountsVariant;
  initialAccounts?: RecentAccountItem[];
}) {
  const [accounts, setAccounts] = useState<RecentAccountItem[]>(initialAccounts ?? []);

  useEffect(() => {
    if (initialAccounts !== undefined) return;
    setAccounts(loadRecentAccounts());
  }, [initialAccounts]);

  if (accounts.length === 0) {
    if (variant !== 'sidebar') return null;

    return (
      <KiboCard className="p-5">
        <div className="flex items-center gap-2 border-b border-white/[0.07] pb-3">
          <Compass className="h-4 w-4 shrink-0 text-[#FF4655]" aria-hidden="true" />
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-200">
            Acesso Rápido & O que você vê
          </h2>
        </div>

        <ul className="mt-4 space-y-3">
          {FIRST_ACCESS_HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.title}
                className="flex items-start gap-3 rounded-lg border border-white/[0.06] bg-[#0F141D]/80 p-3"
              >
                <span
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.accentClass}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-white">{item.title}</p>
                  <p className="text-xs leading-relaxed text-slate-400">{item.description}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </KiboCard>
    );
  }

  const listItems = accounts.map((acc) => {
    const href = `/player/${encodeURIComponent(acc.region)}/${encodeURIComponent(acc.name)}/${encodeURIComponent(acc.tag)}`;
    return (
      <div
        key={`${acc.region}:${acc.name}:${acc.tag}`}
        className="group flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#121721]/90 px-3.5 py-2.5 transition-colors hover:border-white/20"
      >
        <Link
          href={href}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-[#FF4655]"
        >
          {acc.lastTierId !== undefined && (
            <RankIcon
              tierId={acc.lastTierId}
              tierName={acc.lastTierName}
              size={28}
              variant="small"
              className="h-7 w-7 shrink-0"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-white">
                {acc.name}
                <span className="font-mono text-slate-400">#{acc.tag}</span>
              </span>
              <KiboBadge variant="neutral" className="shrink-0 uppercase text-[10px]">
                {acc.region}
              </KiboBadge>
            </div>
            {acc.lastTierName && (
              <p className="mt-0.5 truncate text-xs text-slate-400 tabular-nums">
                {acc.lastTierName}
                {acc.lastRr !== undefined ? ` · ${acc.lastRr} RR` : ''}
              </p>
            )}
          </div>
        </Link>
        <button
          type="button"
          aria-label={`Remover ${acc.name}#${acc.tag} das contas recentes`}
          onClick={() => setAccounts(removeRecentAccount(acc.region, acc.name, acc.tag))}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#FF4655] lg:h-9 lg:w-9 lg:min-h-0 lg:min-w-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    );
  });

  if (variant === 'sidebar') {
    return (
      <KiboCard className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Clock className="h-3.5 w-3.5 text-[#FF4655]" aria-hidden="true" />
            <span>Contas recentes (neste navegador)</span>
          </div>
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            {accounts.length}
          </span>
        </div>
        <div className="mt-3 space-y-2">{listItems}</div>
      </KiboCard>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Contas recentes (neste navegador)</span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {listItems}
      </div>
    </section>
  );
}
