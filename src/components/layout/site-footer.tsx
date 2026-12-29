import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-white/[0.07] bg-[#090C10]">
      <div className="mx-auto max-w-[1640px] px-4 py-8 sm:px-6 2xl:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-xs leading-relaxed text-slate-400">
            ValPulse é um projeto independente e <strong className="text-slate-300">não é afiliado, endossado ou patrocinado pela Riot Games</strong>.
            Valorant e todas as propriedades associadas são marcas registradas da Riot Games, Inc.
          </p>
          <div className="flex items-center gap-4 text-xs text-slate-400">
            <Link href="/privacidade" className="inline-flex min-h-11 min-w-11 items-center transition-colors hover:text-white">
              Privacidade
            </Link>
            <Link href="/termos" className="inline-flex min-h-11 min-w-11 items-center transition-colors hover:text-white">
              Termos de Uso
            </Link>
            <Link href="/api/health" className="inline-flex min-h-11 min-w-11 items-center font-mono transition-colors hover:text-white">
              Status
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
