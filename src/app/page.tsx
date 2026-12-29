import { Activity, Info, ShieldCheck, TrendingUp } from 'lucide-react';
import { RecentAccountsList } from '@/components/search/recent-accounts-list';
import { RiotIdSearchForm } from '@/components/search/riot-id-search-form';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';

export default function HomePage() {
  return (
    <div className="mx-auto max-w-[1640px] px-4 py-8 sm:px-6 sm:py-12 2xl:px-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Coluna Esquerda: Hero + Busca + Proposta de valor */}
        <div className="space-y-6 lg:col-span-7 xl:col-span-7">
          <section className="space-y-6">
            <div className="space-y-4">
              <KiboBadge variant="crimson">Monitoramento Público · Sem Login</KiboBadge>
              <h1 className="max-w-2xl text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                Quanto de <span className="text-emerald-400">RR você ganhou</span> ou{' '}
                <span className="text-[#FF4655]">perdeu hoje</span> no Valorant?
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-slate-400 sm:text-lg">
                Digite qualquer <span className="font-mono text-slate-200">Nome#TAG</span> público para ver o{' '}
                <strong className="text-slate-200">Resumo de Hoje</strong> no seu fuso horário, progresso de elo,
                gráfico de evolução de RR e estatísticas detalhadas estilo Tracker.gg.
              </p>
            </div>

            <KiboCard className="p-4 sm:p-6">
              <RiotIdSearchForm />
            </KiboCard>
          </section>

          {/* Value highlights */}
          <section className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3">
            <KiboCard className="p-5">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <TrendingUp className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-bold text-white">Resumo de Hoje Exato</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                Corte diário preciso pelo seu fuso horário IANA, separando RR ganho, RR perdido, saldo líquido, W/L e streak do dia.
              </p>
            </KiboCard>

            <KiboCard className="p-5">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-[#FF4655]/15 text-[#FF4655]">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-bold text-white">Métricas Estilo Tracker.gg</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                K/D, ACS, HS%, ADR, Damage Delta, Peak Rank e tabelas ordenáveis por Agente, Mapa e histórico partida a partida.
              </p>
            </KiboCard>

            <KiboCard className="p-5">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-bold text-white">Cache Inteligente & Privado</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                Sem cadastro obrigatório. Contas recentes ficam apenas no seu navegador e o cache SWR garante carregamento rápido.
              </p>
            </KiboCard>
          </section>
        </div>

        {/* Coluna Direita: Contas Recentes / Acesso Rápido + Privacidade & Dica */}
        <aside
          aria-label="Acesso rápido e contas recentes"
          className="space-y-4 lg:sticky lg:top-24 lg:col-span-5 xl:col-span-5"
        >
          <RecentAccountsList variant="sidebar" />

          <KiboCard className="border-white/[0.08] bg-[#0F141D]/90 p-4">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
              <div className="space-y-1 text-xs leading-relaxed text-slate-300">
                <p className="font-semibold text-white">Privacidade & Dica de busca</p>
                <p className="text-slate-400">
                  Use o formato <span className="font-mono text-slate-200">Jogador#BR1</span> com a região da conta.
                  Suas contas recentes ficam salvas apenas neste navegador e o cache SWR evita esperas em consultas repetidas.
                </p>
              </div>
            </div>
          </KiboCard>
        </aside>
      </div>
    </div>
  );
}
