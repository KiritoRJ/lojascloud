import { ServiceOrder } from '../types';
import {
  OsCatalogDevice,
  OsCatalogHistoryItem,
  OsCatalogServiceGroup,
  QuickQuoteWarrantyConfig,
} from '../types/quickQuote';
import { OnlineDB, supabase } from './api';
import { db } from './localDb';

export const DEFAULT_QUICK_QUOTE_WARRANTY: QuickQuoteWarrantyConfig = {
  warrantyDays: 90,
  headline: 'Garantia de 90 Dias',
  description:
    'Garantimos o serviço por 90 dias contra defeitos de instalação ou mau funcionamento da peça fornecida.',
  coveredItems: [
    'Defeitos de instalação',
    'Falhas de funcionamento da peça',
    'Problemas no toque',
    'Falhas na exibição da imagem',
  ],
  excludedItems: [
    'Quedas, impactos ou trincas',
    'Contato com líquidos',
    'Oxidação (suor/umidade)',
    'Riscos na tela',
    'Uso inadequado do aparelho',
  ],
  headerTagline: 'Seu celular em boas mãos!',
  headerServices: [
    'Troca de Telas',
    'Baterias',
    'Reparos em Placas',
    'CFTV e Segurança',
  ],
  footerSignature: 'Sempre com você!',
};

const WARRANTY_STORAGE_PREFIX = 'lc_quick_quote_warranty_v1_';

export function loadTenantWarrantyConfig(tenantId: string): QuickQuoteWarrantyConfig {
  if (!tenantId) return DEFAULT_QUICK_QUOTE_WARRANTY;
  try {
    const raw = localStorage.getItem(`${WARRANTY_STORAGE_PREFIX}${tenantId}`);
    if (!raw) return DEFAULT_QUICK_QUOTE_WARRANTY;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_QUICK_QUOTE_WARRANTY,
      ...parsed,
      coveredItems: Array.isArray(parsed?.coveredItems) && parsed.coveredItems.length > 0
        ? parsed.coveredItems
        : DEFAULT_QUICK_QUOTE_WARRANTY.coveredItems,
      excludedItems: Array.isArray(parsed?.excludedItems) && parsed.excludedItems.length > 0
        ? parsed.excludedItems
        : DEFAULT_QUICK_QUOTE_WARRANTY.excludedItems,
      headerServices: Array.isArray(parsed?.headerServices) && parsed.headerServices.length > 0
        ? parsed.headerServices
        : DEFAULT_QUICK_QUOTE_WARRANTY.headerServices,
    };
  } catch {
    return DEFAULT_QUICK_QUOTE_WARRANTY;
  }
}

export function saveTenantWarrantyConfig(
  tenantId: string,
  config: QuickQuoteWarrantyConfig
): void {
  if (!tenantId) return;
  try {
    localStorage.setItem(`${WARRANTY_STORAGE_PREFIX}${tenantId}`, JSON.stringify(config));
  } catch {
    // Silencioso caso storage esteja cheio
  }
}

function normalizeText(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function toTitleCase(value: string): string {
  const minor = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'em', 'para', 'com', 'ou']);
  return value
    .trim()
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && minor.has(lower)) return lower;
      if (/^(g|a|s|m|j|note|pro|max|plus|ultra|fe|se|lite|mini|5g|4g)$/i.test(word)) {
        return word.length <= 2 ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      }
      if (/^[a-z]\d+/i.test(word)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function formatDeviceDisplayName(brand?: string, model?: string): string {
  const cleanBrand = String(brand || '').replace(/\s+/g, ' ').trim();
  const cleanModel = String(model || '').replace(/\s+/g, ' ').trim();

  if (!cleanBrand && !cleanModel) return '';
  if (!cleanBrand) return toTitleCase(cleanModel);
  if (!cleanModel) return toTitleCase(cleanBrand);

  const normBrand = normalizeText(cleanBrand);
  const normModel = normalizeText(cleanModel);

  if (normModel.includes(normBrand)) {
    return toTitleCase(cleanModel);
  }
  return toTitleCase(`${cleanBrand} ${cleanModel}`);
}

export function parseOrderTimestamp(order: Pick<ServiceOrder, 'date' | 'entryDate'>): {
  timestamp: number;
  formattedDate: string;
} {
  if (order.date) {
    const parsed = new Date(order.date);
    if (!isNaN(parsed.getTime())) {
      const dd = String(parsed.getDate()).padStart(2, '0');
      const mm = String(parsed.getMonth() + 1).padStart(2, '0');
      const yyyy = parsed.getFullYear();
      return {
        timestamp: parsed.getTime(),
        formattedDate: order.entryDate && /^\d{2}\/\d{2}\/\d{4}$/.test(order.entryDate.trim())
          ? order.entryDate.trim()
          : `${dd}/${mm}/${yyyy}`,
      };
    }
  }

  if (order.entryDate && order.entryDate.includes('/')) {
    const parts = order.entryDate.trim().split('/');
    if (parts.length === 3) {
      const d = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
      if (!isNaN(d.getTime())) {
        return {
          timestamp: d.getTime(),
          formattedDate: order.entryDate.trim(),
        };
      }
    }
  }

  return { timestamp: 0, formattedDate: order.entryDate || 'Data não informada' };
}

const SERVICE_PATTERNS: Array<{ regex: RegExp; key: string; label: string }> = [
  {
    regex: /\b(troca|substituic[aã]o|reparo|colagem)?\s*(de|da|do)?\s*(tela|display|frontal|touch|lcd|oled|amoled|vidro\s+da\s+tela)\b|tela\s+quebrada|sem\s+imagem|touch\s+nao/i,
    key: 'troca_tela',
    label: 'Troca de Tela',
  },
  {
    regex: /\b(troca|substituic[aã]o|calibragem)?\s*(de|da|do)?\s*(bateria)\b|bateria\s+(viciada|inchada|ruim)/i,
    key: 'troca_bateria',
    label: 'Troca de Bateria',
  },
  {
    regex: /\b(conector|entrada\s+de\s+carga|subplaca|doc\s+de\s+carga|porta\s+usb|type-?c|n[aã]o\s+carrega|nao\s+carrega)\b/i,
    key: 'troca_conector',
    label: 'Troca de Conector',
  },
  {
    regex: /\b(placa|reparo\s+em\s+placa|curto|microsolda|reballing|pmic|ci\s+de\s+carga|n[aã]o\s+liga|nao\s+liga)\b/i,
    key: 'reparo_placa',
    label: 'Reparo de Placa',
  },
  {
    regex: /\b(c[aâ]mera|lente\s+da\s+c[aâ]mera)\b/i,
    key: 'troca_camera',
    label: 'Troca / Reparo de Câmera',
  },
  {
    regex: /\b(alto-?falante|auricular|microfone|campainha|som\s+baixo|sem\s+som|mudo)\b/i,
    key: 'reparo_audio',
    label: 'Reparo de Áudio / Microfone',
  },
  {
    regex: /\b(tampa\s+traseira|vidro\s+traseiro|carca[cç]a|aro)\b/i,
    key: 'troca_tampa',
    label: 'Troca de Tampa / Vidro Traseiro',
  },
  {
    regex: /\b(desoxida[cç][aã]o|oxida[cç][aã]o|molhou|banho\s+qu[ií]mico|limpeza\s+ultrass[oô]nica|limpeza)\b/i,
    key: 'desoxidacao_limpeza',
    label: 'Limpeza e Desoxidação',
  },
  {
    regex: /\b(software|formata[cç][aã]o|sistema|conta\s+google|frp|atualiza[cç][aã]o|rom|travando|v[ií]rus)\b/i,
    key: 'software_sistema',
    label: 'Serviço de Software',
  },
  {
    regex: /\b(bot[aã]o|flex|power|volume|biometria|digital|face\s*id)\b/i,
    key: 'troca_flex_botao',
    label: 'Troca de Botão / Flex',
  },
];

export function extractServiceFromOrder(order: ServiceOrder): {
  serviceKey: string;
  serviceLabel: string;
} {
  const repair = String(order.repairDetails || '').trim();
  const defect = String(order.defect || '').trim();
  const combined = `${repair} ${defect}`.trim();

  if (!combined) {
    return { serviceKey: 'servico_tecnico', serviceLabel: 'Serviço Técnico' };
  }

  for (const entry of SERVICE_PATTERNS) {
    if (entry.regex.test(repair) || entry.regex.test(defect)) {
      return { serviceKey: entry.key, serviceLabel: entry.label };
    }
  }

  const rawBest = repair || defect;
  const firstSegment = rawBest.split('|')[0].split(',')[0].trim();
  const shortened = firstSegment.length > 48 ? `${firstSegment.slice(0, 45).trim()}...` : firstSegment;
  return {
    serviceKey: normalizeText(shortened).replace(/[^a-z0-9]+/g, '_') || 'servico_tecnico',
    serviceLabel: toTitleCase(shortened),
  };
}

export function extractPartTypeSuggestion(order: ServiceOrder): string {
  const text = `${order.repairDetails || ''} ${order.defect || ''} ${order.publicNotes || ''}`.trim();
  if (!text) return '';

  const patterns: Array<[RegExp, string]> = [
    [/tela\s+n[aã]o\s+original\s+samsung/i, 'Tela Não Original Samsung'],
    [/n[aã]o\s+original\s+samsung/i, 'Não Original Samsung'],
    [/original\s+nacional/i, 'Original Nacional'],
    [/original\s+retirada/i, 'Original Retirada'],
    [/original\s+china/i, 'Original China'],
    [/amoled\s+original/i, 'AMOLED Original'],
    [/super\s*amoled/i, 'Super AMOLED'],
    [/oled/i, 'Tela OLED'],
    [/amoled/i, 'Tela AMOLED'],
    [/incell/i, 'Tela Incell'],
    [/n[aã]o\s+original/i, 'Peça Não Original'],
    [/primeira\s+linha|1[ªa]\s+linha/i, 'Primeira Linha'],
    [/paralela/i, 'Peça Paralela'],
    [/compat[ií]vel/i, 'Peça Compatível'],
    [/original/i, 'Peça Original'],
  ];

  for (const [regex, label] of patterns) {
    if (regex.test(text)) return label;
  }

  return '';
}

/**
 * Constrói dinamicamente o catálogo de aparelhos, serviços e históricos de preços
 * em modo 100% somente leitura a partir das Ordens de Serviço da empresa.
 */
export function buildQuickQuoteCatalogFromOrders(
  orders: ServiceOrder[]
): OsCatalogDevice[] {
  const deviceMap = new Map<
    string,
    {
      deviceKey: string;
      displayName: string;
      brand: string;
      model: string;
      totalOrders: number;
      latestTimestamp: number;
      latestFormattedDate: string;
      servicesMap: Map<string, OsCatalogServiceGroup>;
    }
  >();

  for (const order of orders) {
    if (!order || order.isDeleted) continue;

    const displayName = formatDeviceDisplayName(order.deviceBrand, order.deviceModel);
    if (!displayName) continue;

    const deviceKey = normalizeText(displayName).replace(/[^a-z0-9]+/g, ' ').trim();
    if (!deviceKey) continue;

    const { timestamp, formattedDate } = parseOrderTimestamp(order);
    const { serviceKey, serviceLabel } = extractServiceFromOrder(order);

    const partsCost = Number(order.partsCost || 0);
    const serviceCost = Number(order.serviceCost || 0);
    const finalPrice = Number(order.total || 0) > 0
      ? Number(order.total || 0)
      : partsCost + serviceCost;

    const historyItem: OsCatalogHistoryItem = {
      orderId: order.id,
      date: order.date || '',
      entryDate: order.entryDate || '',
      formattedDate,
      timestamp,
      deviceBrand: String(order.deviceBrand || '').trim(),
      deviceModel: String(order.deviceModel || '').trim(),
      deviceDisplayName: displayName,
      serviceCategory: serviceLabel,
      rawRepairDetails: String(order.repairDetails || '').trim(),
      rawDefect: String(order.defect || '').trim(),
      partTypeSuggestion: extractPartTypeSuggestion(order),
      paymentMethod: order.paymentMethod ? String(order.paymentMethod) : 'À vista',
      finalPrice,
      internalPartsCost: partsCost,
      internalServiceCost: serviceCost,
    };

    let deviceEntry = deviceMap.get(deviceKey);
    if (!deviceEntry) {
      deviceEntry = {
        deviceKey,
        displayName,
        brand: String(order.deviceBrand || '').trim(),
        model: String(order.deviceModel || '').trim(),
        totalOrders: 0,
        latestTimestamp: timestamp,
        latestFormattedDate: formattedDate,
        servicesMap: new Map(),
      };
      deviceMap.set(deviceKey, deviceEntry);
    }

    deviceEntry.totalOrders += 1;
    if (timestamp >= deviceEntry.latestTimestamp) {
      deviceEntry.latestTimestamp = timestamp;
      deviceEntry.latestFormattedDate = formattedDate;
      // Prefere o nome mais completo quando existir
      if (displayName.length >= deviceEntry.displayName.length) {
        deviceEntry.displayName = displayName;
      }
    }

    let serviceGroup = deviceEntry.servicesMap.get(serviceKey);
    if (!serviceGroup) {
      serviceGroup = {
        serviceKey,
        serviceLabel,
        recordsCount: 0,
        latestDate: formattedDate,
        latestTimestamp: timestamp,
        minPrice: finalPrice > 0 ? finalPrice : 0,
        maxPrice: finalPrice > 0 ? finalPrice : 0,
        latestPrice: finalPrice,
        records: [],
      };
      deviceEntry.servicesMap.set(serviceKey, serviceGroup);
    }

    serviceGroup.records.push(historyItem);
    serviceGroup.recordsCount += 1;

    if (timestamp >= serviceGroup.latestTimestamp) {
      serviceGroup.latestTimestamp = timestamp;
      serviceGroup.latestDate = formattedDate;
      if (finalPrice > 0) serviceGroup.latestPrice = finalPrice;
    }

    if (finalPrice > 0) {
      serviceGroup.minPrice =
        serviceGroup.minPrice === 0 ? finalPrice : Math.min(serviceGroup.minPrice, finalPrice);
      serviceGroup.maxPrice = Math.max(serviceGroup.maxPrice, finalPrice);
    }
  }

  const catalog: OsCatalogDevice[] = [];
  for (const device of deviceMap.values()) {
    const services: OsCatalogServiceGroup[] = [];
    for (const svc of device.servicesMap.values()) {
      const sortedRecords = [...svc.records].sort((a, b) => b.timestamp - a.timestamp);
      services.push({
        ...svc,
        records: sortedRecords,
      });
    }
    services.sort((a, b) => b.recordsCount - a.recordsCount || b.latestTimestamp - a.latestTimestamp);

    catalog.push({
      deviceKey: device.deviceKey,
      displayName: device.displayName,
      brand: device.brand,
      model: device.model,
      totalOrders: device.totalOrders,
      latestTimestamp: device.latestTimestamp,
      latestFormattedDate: device.latestFormattedDate,
      services,
    });
  }

  return catalog.sort(
    (a, b) => b.latestTimestamp - a.latestTimestamp || b.totalOrders - a.totalOrders
  );
}

/**
 * Consulta somente leitura das Ordens de Serviço da empresa (nunca escreve nem altera registros).
 * Prioriza cache local IndexedDB (instantâneo) e permite atualização enxuta via Supabase (somente colunas necessárias).
 */
export async function readOnlyFetchTenantOrders(
  tenantId: string,
  preferCloud = false
): Promise<ServiceOrder[]> {
  if (!tenantId) return [];

  if (!preferCloud) {
    try {
      const localOrders = await db.orders
        .where('tenantId')
        .equals(tenantId)
        .filter((o) => !o.isDeleted)
        .toArray();
      if (localOrders.length > 0) {
        return localOrders;
      }
    } catch {
      // Fallback para nuvem abaixo
    }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    try {
      return await db.orders
        .where('tenantId')
        .equals(tenantId)
        .filter((o) => !o.isDeleted)
        .toArray();
    } catch {
      return [];
    }
  }

  try {
    const { data, error } = await supabase
      .from('service_orders')
      .select(
        'id, created_at, entry_date, exit_date, device_brand, device_model, defect, repair_details, parts_cost, service_cost, total, status, payment_method, part_supplier_warranty, public_notes, is_deleted'
      )
      .eq('tenant_id', tenantId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(600);

    if (error || !Array.isArray(data)) return [];

    return data.map((row: any) => ({
      id: row.id,
      date: row.created_at || '',
      entryDate: row.entry_date || '',
      exitDate: row.exit_date || '',
      customerName: '',
      phoneNumber: '',
      address: '',
      deviceBrand: row.device_brand || '',
      deviceModel: row.device_model || '',
      defect: row.defect || '',
      repairDetails: row.repair_details || '',
      partsCost: Number(row.parts_cost || 0),
      serviceCost: Number(row.service_cost || 0),
      total: Number(row.total || 0),
      status: row.status || 'Recebido',
      photos: [],
      isDeleted: Boolean(row.is_deleted),
      paymentMethod: row.payment_method || undefined,
      partSupplierWarranty: row.part_supplier_warranty || '',
      publicNotes: row.public_notes || '',
    }));
  } catch {
    return [];
  }
}

/**
 * Consulta somente leitura das permissões financeiras internas do usuário logado.
 */
export async function readOnlyCanViewInternalPartCost(
  tenantId: string,
  userRole?: string,
  userId?: string,
  userName?: string
): Promise<boolean> {
  if (!userRole) return false;
  if (userRole === 'admin' || userRole === 'super') return true;

  try {
    const employees = await OnlineDB.fetchEmployees(tenantId);
    if (!Array.isArray(employees)) return false;

    const normName = (userName || '').trim().toLowerCase();
    const match = employees.find(
      (e: any) =>
        (userId && (e.userId === userId || e.id === userId)) ||
        (normName && String(e.name || '').trim().toLowerCase() === normName)
    );
    if (!match) return false;
    if (match.role === 'administrador' || match.role === 'gerente') return true;
    return Boolean(match.permissions?.view_finance);
  } catch {
    return false;
  }
}
