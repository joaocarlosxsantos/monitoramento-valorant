'use client';

import { Clock, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { KiboBadge } from '@/components/ui/kibo-primitives';
import { RankIcon } from '@/components/ui/rank-icon';
import {
  loadRecentAccounts,
  removeRecentAccount,
  type RecentAccountItem,
} from './recent-storage';

export function RecentAccountsList() {
  const [accounts, setAccounts] = useState<RecentAccountItem[]>([]);

  useEffect(() => {
    setAccounts(loadRecentAccounts());
  }, []);

  if (accounts.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
        <Clock className="h-3.5 w-3.5" />
        <span>Contas recentes (neste navegador)</span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {accounts.map((acc) => {
          const href = `/player/${encodeURIComponent(acc.region)}/${encodeURIComponent(acc.name)}/${encodeURIComponent(acc.tag)}`;
          return (
            <div
              key={`${acc.region}:${acc.name}:${acc.tag}`}
              className="group flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#121721]/90 px-3.5 py-2.5 transition-colors hover:border-white/20"
            >
              <Link href={href} className="flex min-w-0 flex-1 items-center gap-2.5">
                {acc.lastTierId !== undefined && (
                  <RankIcon
                    tierId={acc.lastTierId}
                    tierName={acc.lastTierName}
                    size={28}
                    variant="small"
                    className="h-7 w-7"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-white">
                      {acc.name}
                      <span className="font-mono text-slate-400">#{acc.tag}</span>
                    </span>
                    <KiboBadge variant="neutral" className="uppercase text-[10px]">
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
                className="cursor-pointer rounded p-1 text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
