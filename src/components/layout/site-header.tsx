import { Crosshair, Play } from 'lucide-react';
import Link from 'next/link';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#0B0E13]/85 backdrop-blur-md">
      <div className="mx-auto flex h-15 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="group flex min-h-11 items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF4655] text-white shadow-md shadow-[#FF4655]/25 transition-transform group-hover:scale-105">
            <Crosshair className="h-4.5 w-4.5" />
          </span>
          <div className="flex flex-col leading-none">
            <span className="text-sm font-bold tracking-wider uppercase text-white">
              Val<span className="text-[#FF4655]">Pulse</span>
            </span>
            <span className="text-[10px] font-medium tracking-widest uppercase text-slate-400">
              Valorant RR Tracker
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-2 sm:gap-4">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.05] hover:text-white sm:text-sm"
          >
            Buscar conta
          </Link>
          <Link
            href="/player/br/Demo/VAL"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[#FF4655]/40 bg-[#FF4655]/15 px-3 py-1.5 text-xs font-semibold text-[#FF8A94] transition-colors hover:bg-[#FF4655]/25 hover:text-white sm:text-sm"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Conta Demo
          </Link>
        </nav>
      </div>
    </header>
  );
}
