'use client';

import { Info, Terminal } from 'lucide-react';
import type { DashboardMeta } from '@/domain/types';

export function DemoDataBanner({ meta }: { meta: DashboardMeta }) {
  if (!meta.isDemoData) return null;

  const isMissingKey = meta.demoReason === 'missing-api-key';

  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 sm:flex-row sm:items-center sm:justify-between sm:text-sm"
    >
      <div className="flex items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div className="space-y-0.5">
          <p className="font-semibold text-amber-200">
            {isMissingKey
              ? 'Modo Demo ativo — variável HENRIK_API_KEY não configurada no servidor'
              : 'Modo Demo ativo — exibindo dados ilustrativos em tempo real'}
          </p>
          <p className="text-xs text-amber-200/80">
            {isMissingKey ? (
              <>
                Para consultar contas reais do Valorant, defina{' '}
                <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-amber-100">
                  HENRIK_API_KEY
                </code>{' '}
                em <code className="font-mono">.env.local</code> (ou nas Environment Variables da Vercel) e reinicie o servidor.
              </>
            ) : (
              'Esta conta usa dados simulados com partidas de hoje para demonstração sem consumir cota externa.'
            )}
          </p>
        </div>
      </div>

      {isMissingKey && (
        <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-amber-400/30 bg-black/25 px-2.5 py-1 font-mono text-[11px] text-amber-200 sm:self-center">
          <Terminal className="h-3.5 w-3.5" />
          docs.henrikdev.xyz
        </span>
      )}
    </div>
  );
}
