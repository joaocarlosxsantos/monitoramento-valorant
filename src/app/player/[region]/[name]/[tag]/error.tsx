'use client';

import { AlertCircle, ArrowLeft, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { KiboCard } from '@/components/ui/kibo-primitives';

export default function PlayerError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
      <KiboCard className="space-y-4 p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FF4655]/15 text-[#FF4655]">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-white">Erro ao exibir o dashboard</h1>
        <p className="text-sm text-slate-400">
          Ocorreu uma falha inesperada ao renderizar esta página. Você pode tentar novamente ou voltar para a busca.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#FF4655] px-4 py-2 text-sm font-semibold text-white hover:bg-[#ff5a68]"
          >
            <RefreshCw className="h-4 w-4" />
            Recarregar
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-white/[0.08]"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </Link>
        </div>
      </KiboCard>
    </div>
  );
}
