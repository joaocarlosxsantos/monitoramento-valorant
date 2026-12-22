import type { Metadata } from 'next';
import Link from 'next/link';
import { KiboCard } from '@/components/ui/kibo-primitives';

export const metadata: Metadata = {
  title: 'Termos de Uso',
};

export default function TermosPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-12 sm:px-6">
      <div className="space-y-2">
        <Link href="/" className="text-xs font-medium text-[#FF7B86] hover:underline">
          ← Voltar para o início
        </Link>
        <h1 className="text-3xl font-bold text-white">Termos de Uso</h1>
        <p className="text-sm text-slate-400">Última atualização: 22 de dezembro de 2026</p>
      </div>

      <KiboCard className="space-y-4 p-6 text-sm leading-relaxed text-slate-300">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-white">1. Aviso de não afiliação à Riot Games</h2>
          <p>
            O ValPulse não é endossado pela Riot Games e não reflete os pontos de vista ou opiniões da Riot Games ou de qualquer pessoa oficialmente envolvida na produção ou gerenciamento de propriedades da Riot Games. Riot Games e Valorant são marcas registradas da Riot Games, Inc.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-white">2. Disponibilidade dos dados</h2>
          <p>
            As estatísticas exibidas dependem de provedores de dados de terceiros e podem apresentar atrasos, indisponibilidade temporária ou dados em cache. No Modo Demo, os dados exibidos são ilustrativos e claramente sinalizados na interface.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-white">3. Uso aceitável</h2>
          <p>
            É proibido utilizar ferramentas automatizadas de raspagem ou sobrecarregar os endpoints públicos da aplicação. Limites de taxa por IP e intervalos mínimos de atualização são aplicados automaticamente.
          </p>
        </section>
      </KiboCard>
    </div>
  );
}
