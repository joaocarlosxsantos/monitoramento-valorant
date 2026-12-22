import { Play, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';

export function DemoAccountCard() {
  return (
    <KiboCard className="relative overflow-hidden border-emerald-500/25 bg-gradient-to-br from-[#121923] via-[#121721] to-[#111b1d] p-5 sm:p-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <KiboBadge variant="emerald">
              <Sparkles className="h-3 w-3" />
              Modo Demo Interativo
            </KiboBadge>
            <span className="font-mono text-xs text-slate-400">Demo#VAL · BR</span>
          </div>
          <h2 className="text-lg font-bold text-white">
            Veja o Resumo de Hoje em ação sem precisar de chave externa
          </h2>
          <p className="max-w-xl text-sm text-slate-400">
            Explore uma conta competitiva Ascendant 2 com 4 partidas registradas hoje (+65 RR ganhos, -17 RR perdidos, saldo +48 RR), gráfico de evolução e estatísticas por agente e mapa.
          </p>
        </div>

        <Link
          href="/player/br/Demo/VAL"
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-5 py-3 text-sm font-semibold text-emerald-300 transition-all hover:bg-emerald-500/25 hover:text-white"
        >
          <Play className="h-4 w-4 fill-current" />
          Explorar Conta Demo
        </Link>
      </div>
    </KiboCard>
  );
}
