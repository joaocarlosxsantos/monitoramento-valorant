import { Activity, ShieldCheck, TrendingUp } from 'lucide-react';
import { DemoAccountCard } from '@/components/search/demo-account-card';
import { RecentAccountsList } from '@/components/search/recent-accounts-list';
import { RiotIdSearchForm } from '@/components/search/riot-id-search-form';
import { KiboBadge, KiboCard } from '@/components/ui/kibo-primitives';

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-16">
      {/* Hero */}
      <section className="space-y-6">
        <div className="space-y-4">
          <KiboBadge variant="crimson">Monitoramento Público · Sem Login</KiboBadge>
          <h1 className="max-w-3xl text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            Quanto de <span className="text-emerald-400">RR você ganhou</span> ou{' '}
            <span className="text-[#FF4655]">perdeu hoje</span> no Valorant?
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-slate-400 sm:text-lg">
            Digite qualquer <span className="font-mono text-slate-200">Nome#TAG</span> público para ver o{' '}
            <strong className="text-slate-200">Resumo de Hoje</strong> no seu fuso horário, progresso de elo,
            gráfico de evolução de RR e estatísticas detalhadas estilo Tracker.gg.
          </p>
        </div>

        <KiboCard className="p-4 sm:p-6">
          <RiotIdSearchForm />
        </KiboCard>
      </section>

      {/* Recent accounts from localStorage */}
      <RecentAccountsList />

      {/* 1-click Demo CTA */}
      <DemoAccountCard />

      {/* Value highlights */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <KiboCard className="p-5">
          <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            <TrendingUp className="h-5 w-5" />
          </div>
          <h3 className="text-base font-bold text-white">Resumo de Hoje Exato</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            Corte diário preciso pelo seu fuso horário IANA, separando RR ganho, RR perdido, saldo líquido, W/L e streak do dia.
          </p>
        </KiboCard>

        <KiboCard className="p-5">
          <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-[#FF4655]/15 text-[#FF4655]">
            <Activity className="h-5 w-5" />
          </div>
          <h3 className="text-base font-bold text-white">Métricas Estilo Tracker.gg</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            K/D, ACS, HS%, ADR, Damage Delta, Peak Rank e tabelas ordenáveis por Agente, Mapa e histórico partida a partida.
          </p>
        </KiboCard>

        <KiboCard className="p-5">
          <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h3 className="text-base font-bold text-white">Cache Inteligente & Privado</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            Sem cadastro obrigatório. Contas recentes ficam apenas no seu navegador e o cache SWR garante carregamento rápido.
          </p>
        </KiboCard>
      </section>
    </div>
  );
}
