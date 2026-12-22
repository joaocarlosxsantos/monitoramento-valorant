'use client';

import { AlertTriangle } from 'lucide-react';
import type { DashboardMeta } from '@/domain/types';
import { formatRelativeTimePtBr } from '@/lib/format';

export function StaleDataBanner({ meta }: { meta: DashboardMeta }) {
  if (meta.dataSource !== 'cache-fallback' && !meta.staleReason) return null;

  return (
    <div
      role="status"
      className="flex items-center gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 sm:text-sm"
    >
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
      <span>
        {meta.staleReason ?? 'API externa temporariamente limitada.'}{' '}
        <strong className="text-amber-100">
          Último sync: {formatRelativeTimePtBr(meta.lastSyncedAt)}.
        </strong>
      </span>
    </div>
  );
}
