import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'ValPulse — Monitoramento de Contas Valorant & Resumo de Hoje',
    template: '%s · ValPulse Valorant',
  },
  description:
    'Acompanhe o saldo de RR ganho x perdido hoje, elo atual, evolução competitiva e estatísticas detalhadas estilo Tracker.gg para qualquer conta pública de Valorant.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="flex min-h-screen flex-col font-sans text-slate-100 selection:bg-[#FF4655]/30 selection:text-white">
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
