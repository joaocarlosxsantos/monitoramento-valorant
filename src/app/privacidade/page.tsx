import type { Metadata } from 'next';
import Link from 'next/link';
import { KiboCard } from '@/components/ui/kibo-primitives';

export const metadata: Metadata = {
  title: 'Política de Privacidade',
};

export default function PrivacidadePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-12 sm:px-6">
      <div className="space-y-2">
        <Link href="/" className="text-xs font-medium text-[#FF7B86] hover:underline">
          ← Voltar para o início
        </Link>
        <h1 className="text-3xl font-bold text-white">Política de Privacidade</h1>
        <p className="text-sm text-slate-400">Última atualização: 23 de dezembro de 2026</p>
      </div>

      <KiboCard className="space-y-4 p-6 text-sm leading-relaxed text-slate-300">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-white">1. Dados públicos consultados</h2>
          <p>
            O ValPulse exibe exclusivamente estatísticas competitivas públicas de contas de Valorant consultadas sob demanda por meio do Riot ID (Nome#TAG) e região informados pelo usuário.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-white">2. Armazenamento local e cache</h2>
          <p>
            Suas contas recentes são salvas somente no <code className="font-mono text-slate-200">localStorage</code> do seu navegador e podem ser removidas a qualquer momento. No servidor, dados de partidas — incluindo o identificador (<code className="font-mono text-slate-200">puuid</code>) e o Riot ID (Nome#TAG) de companheiros de grupo nas partidas competitivas — podem ser armazenados no banco de dados para reduzir latência, proteger limites da API e calcular o desempenho em grupo (duos, trios e squads), exibindo apenas o Riot ID na interface.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-white">3. Segurança e proteção contra abuso</h2>
          <p>
            Para fins exclusivos de prevenção a abuso (rate limiting), utilizamos um hash criptográfico unidirecional (SHA-256 com salt) do endereço IP, nunca armazenando endereços IP em texto puro nem compartilhando dados com terceiros para fins publicitários.
          </p>
        </section>
      </KiboCard>
    </div>
  );
}
