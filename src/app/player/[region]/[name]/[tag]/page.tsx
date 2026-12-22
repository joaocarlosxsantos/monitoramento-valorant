import type { Metadata } from 'next';
import { PlayerDashboardClient } from '@/components/dashboard/player-dashboard-client';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ region: string; name: string; tag: string }>;
}): Promise<Metadata> {
  const raw = await params;
  const name = safeDecode(raw.name);
  const tag = safeDecode(raw.tag);

  return {
    title: `${name}#${tag} — Resumo de Hoje`,
    description: `Acompanhe o saldo de RR hoje, elo atual e estatísticas competitivas de ${name}#${tag} no Valorant.`,
  };
}

export default async function PlayerPage({
  params,
}: {
  params: Promise<{ region: string; name: string; tag: string }>;
}) {
  const raw = await params;
  return (
    <PlayerDashboardClient
      region={safeDecode(raw.region)}
      name={safeDecode(raw.name)}
      tag={safeDecode(raw.tag)}
    />
  );
}
