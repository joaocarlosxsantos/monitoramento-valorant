export type AgentRole = 'duelist' | 'initiator' | 'controller' | 'sentinel' | 'unknown';

const AGENT_ROLE_MAP: Readonly<Record<string, Exclude<AgentRole, 'unknown'>>> = {
  // Duelists
  jett: 'duelist',
  phoenix: 'duelist',
  reyna: 'duelist',
  raze: 'duelist',
  yoru: 'duelist',
  neon: 'duelist',
  iso: 'duelist',
  waylay: 'duelist',
  hush: 'duelist',

  // Initiators
  sova: 'initiator',
  breach: 'initiator',
  skye: 'initiator',
  'kay/o': 'initiator',
  kayo: 'initiator',
  fade: 'initiator',
  gekko: 'initiator',
  tejo: 'initiator',

  // Controllers
  brimstone: 'controller',
  viper: 'controller',
  omen: 'controller',
  astra: 'controller',
  harbor: 'controller',
  clove: 'controller',
  miks: 'controller',

  // Sentinels
  sage: 'sentinel',
  cypher: 'sentinel',
  killjoy: 'sentinel',
  chamber: 'sentinel',
  deadlock: 'sentinel',
  vyse: 'sentinel',
  veto: 'sentinel',
};

export const AGENT_ROLE_LABELS_PT_BR: Readonly<Record<AgentRole | 'flex', string>> = {
  duelist: 'Duelista',
  initiator: 'Iniciador',
  controller: 'Controlador',
  sentinel: 'Sentinela',
  flex: 'Flex',
  unknown: 'Desconhecido',
};

/**
 * Resolves the official Valorant agent role (case-insensitive).
 * Unknown or newly released Riot agents safely fall back to `'unknown'`.
 */
export function getAgentRole(agentName: string | null | undefined): AgentRole {
  if (!agentName) return 'unknown';
  const normalized = agentName.trim().toLowerCase();
  if (!normalized) return 'unknown';
  return AGENT_ROLE_MAP[normalized] ?? 'unknown';
}
