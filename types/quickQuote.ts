export interface OsCatalogHistoryItem {
  orderId: string;
  date: string;
  entryDate: string;
  formattedDate: string;
  timestamp: number;
  deviceBrand: string;
  deviceModel: string;
  deviceDisplayName: string;
  serviceCategory: string;
  rawRepairDetails: string;
  rawDefect: string;
  partTypeSuggestion: string;
  paymentMethod: string;
  finalPrice: number;
  /** Uso estritamente interno conforme permissão; nunca entra em payloads do cliente */
  internalPartsCost: number;
  /** Uso estritamente interno; nunca entra em payloads do cliente */
  internalServiceCost: number;
}

export interface OsCatalogServiceGroup {
  serviceKey: string;
  serviceLabel: string;
  recordsCount: number;
  latestDate: string;
  latestTimestamp: number;
  minPrice: number;
  maxPrice: number;
  latestPrice: number;
  records: OsCatalogHistoryItem[];
}

export interface OsCatalogDevice {
  deviceKey: string;
  displayName: string;
  brand: string;
  model: string;
  totalOrders: number;
  latestTimestamp: number;
  latestFormattedDate: string;
  services: OsCatalogServiceGroup[];
}

export interface QuickQuoteWarrantyConfig {
  warrantyDays: number;
  headline: string;
  description: string;
  coveredItems: string[];
  excludedItems: string[];
  headerTagline: string;
  headerServices: string[];
  footerSignature: string;
}

/**
 * Payload estritamente comercial destinado ao cliente e à geração da arte PNG.
 * Não contém campos de custo, margem, lucro ou identificadores internos de OS.
 */
export interface QuickQuoteClientPayload {
  customerName: string;
  customerPhone?: string;
  deviceModel: string;
  serviceTitle: string;
  partType: string;
  finalPrice: number;
  paymentCondition: string;
  useStoreLogo: boolean;
  storeName: string;
  storeTradeName?: string;
  storePhone?: string;
  storeLogoUrl?: string | null;
  warranty: QuickQuoteWarrantyConfig;
}
