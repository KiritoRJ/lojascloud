import { BusinessSegment, CollaboratorTabId, CollaboratorTabsMap, EnabledFeatures } from '../types';
import { getSegmentConfig } from './storeSegments';

export interface CollaboratorTabOption {
  id: CollaboratorTabId;
  defaultLabel: string;
  description: string;
  featureKey?: keyof EnabledFeatures;
  defaultEnabled: boolean;
}

export const COLLABORATOR_TAB_OPTIONS: CollaboratorTabOption[] = [
  {
    id: 'os',
    defaultLabel: 'Ordens de Serviço',
    description: 'Abrir, editar e acompanhar ordens de serviço',
    featureKey: 'osTab',
    defaultEnabled: true,
  },
  {
    id: 'clientes',
    defaultLabel: 'Clientes',
    description: 'Cadastro e histórico de clientes',
    featureKey: 'customersTab',
    defaultEnabled: true,
  },
  {
    id: 'vendas',
    defaultLabel: 'Vendas / PDV',
    description: 'Frente de caixa e registro de vendas',
    featureKey: 'salesTab',
    defaultEnabled: true,
  },
  {
    id: 'estoque',
    defaultLabel: 'Estoque',
    description: 'Visualizar e gerenciar produtos e preços',
    featureKey: 'stockTab',
    defaultEnabled: false,
  },
  {
    id: 'fiscal',
    defaultLabel: 'Fiscal',
    description: 'Emissão e consulta de NFC-e, NF-e e NFS-e',
    featureKey: 'fiscalTab',
    defaultEnabled: true,
  },
  {
    id: 'financeiro',
    defaultLabel: 'Finanças',
    description: 'Fluxo de caixa, despesas e relatórios',
    featureKey: 'financeTab',
    defaultEnabled: false,
  },
  {
    id: 'team',
    defaultLabel: 'Equipe',
    description: 'Gestão de equipe e comissões',
    featureKey: 'financeTab',
    defaultEnabled: false,
  },
  {
    id: 'ferramentas',
    defaultLabel: 'Ferramentas',
    description: 'Utilitários e testes do sistema',
    featureKey: 'toolsTab',
    defaultEnabled: true,
  },
  {
    id: 'config',
    defaultLabel: 'Ajustes',
    description: 'Configurações do perfil e aparência',
    defaultEnabled: true,
  },
];

export const DEFAULT_COLLABORATOR_TABS: Record<CollaboratorTabId, boolean> = {
  os: true,
  clientes: true,
  estoque: false,
  vendas: true,
  fiscal: true,
  financeiro: false,
  team: false,
  ferramentas: true,
  config: true,
};

export function resolveCollaboratorTabs(
  savedTabs?: CollaboratorTabsMap | null
): Record<CollaboratorTabId, boolean> {
  return {
    os: typeof savedTabs?.os === 'boolean' ? savedTabs.os : DEFAULT_COLLABORATOR_TABS.os,
    clientes: typeof savedTabs?.clientes === 'boolean' ? savedTabs.clientes : DEFAULT_COLLABORATOR_TABS.clientes,
    estoque: typeof savedTabs?.estoque === 'boolean' ? savedTabs.estoque : DEFAULT_COLLABORATOR_TABS.estoque,
    vendas: typeof savedTabs?.vendas === 'boolean' ? savedTabs.vendas : DEFAULT_COLLABORATOR_TABS.vendas,
    fiscal: typeof savedTabs?.fiscal === 'boolean' ? savedTabs.fiscal : DEFAULT_COLLABORATOR_TABS.fiscal,
    financeiro: typeof savedTabs?.financeiro === 'boolean' ? savedTabs.financeiro : DEFAULT_COLLABORATOR_TABS.financeiro,
    team: typeof savedTabs?.team === 'boolean' ? savedTabs.team : DEFAULT_COLLABORATOR_TABS.team,
    ferramentas: typeof savedTabs?.ferramentas === 'boolean' ? savedTabs.ferramentas : DEFAULT_COLLABORATOR_TABS.ferramentas,
    config: typeof savedTabs?.config === 'boolean' ? savedTabs.config : DEFAULT_COLLABORATOR_TABS.config,
  };
}

export function getCollaboratorTabOptionsForStore(
  enabledFeatures?: EnabledFeatures | Record<string, any> | null,
  businessSegment?: BusinessSegment
): Array<CollaboratorTabOption & { label: string }> {
  const segmentConfig = getSegmentConfig(businessSegment || 'assistencia_tecnica');
  const labels = segmentConfig?.navLabels || ({} as Record<string, string>);
  const isFiscalEnabled = !!(enabledFeatures?.fiscalMode || (enabledFeatures as any)?.fiscalModeEnabled);

  return COLLABORATOR_TAB_OPTIONS.filter(opt => {
    if (opt.id === 'fiscal') {
      return isFiscalEnabled && enabledFeatures?.fiscalTab !== false;
    }
    if (opt.featureKey && enabledFeatures) {
      return (enabledFeatures as any)[opt.featureKey] !== false;
    }
    return true;
  }).map(opt => ({
    ...opt,
    label: (businessSegment && businessSegment !== 'assistencia_tecnica' && labels[opt.id])
      ? labels[opt.id]
      : opt.defaultLabel,
  }));
}

export function isTabAllowedForUser(
  tabId: CollaboratorTabId,
  userRole: string | undefined,
  allowedTabs: CollaboratorTabsMap | undefined | null,
  defaultRoles: string[]
): boolean {
  if (!userRole) return false;
  if (userRole !== 'colaborador') {
    return defaultRoles.includes(userRole);
  }
  if (allowedTabs && typeof allowedTabs[tabId] === 'boolean') {
    return allowedTabs[tabId] as boolean;
  }
  return defaultRoles.includes('colaborador');
}
