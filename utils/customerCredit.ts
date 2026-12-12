import {
  Customer,
  CustomerAddressDetails,
  CustomerCreditEntry,
  CustomerCreditStatus,
  Sale,
  ServiceOrder,
  Transaction,
} from '../types';

export const normalizeText = (str?: string): string =>
  (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export const digitsOnly = (str?: string): string => (str || '').replace(/\D/g, '');

export function formatPhoneBR(value?: string): string {
  const digits = digitsOnly(value).slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatCpfCnpj(value?: string): string {
  const digits = digitsOnly(value).slice(0, 14);
  if (!digits) return '';
  if (digits.length <= 11) {
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
    if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function isValidCpfCnpj(value?: string): { valid: boolean; type: 'CPF' | 'CNPJ' | null } {
  const digits = digitsOnly(value);
  if (!digits) return { valid: false, type: null };

  if (digits.length === 11) {
    if (/^(\d)\1{10}$/.test(digits)) return { valid: false, type: 'CPF' };
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += Number(digits[i]) * (10 - i);
    let rev = 11 - (sum % 11);
    if (rev >= 10) rev = 0;
    if (rev !== Number(digits[9])) return { valid: false, type: 'CPF' };

    sum = 0;
    for (let i = 0; i < 10; i++) sum += Number(digits[i]) * (11 - i);
    rev = 11 - (sum % 11);
    if (rev >= 10) rev = 0;
    return { valid: rev === Number(digits[10]), type: 'CPF' };
  }

  if (digits.length === 14) {
    if (/^(\d)\1{13}$/.test(digits)) return { valid: false, type: 'CNPJ' };
    const calcCheck = (base: string, weights: number[]) => {
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += Number(base[i]) * weights[i];
      const mod = sum % 11;
      return mod < 2 ? 0 : 11 - mod;
    };
    const d1 = calcCheck(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    if (d1 !== Number(digits[12])) return { valid: false, type: 'CNPJ' };
    const d2 = calcCheck(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return { valid: d2 === Number(digits[13]), type: 'CNPJ' };
  }

  return { valid: false, type: null };
}

export function formatCep(value?: string): string {
  const digits = digitsOnly(value).slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export async function fetchAddressByCep(cepValue: string): Promise<{
  ok: boolean;
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  error?: string;
}> {
  const cep = digitsOnly(cepValue);
  if (cep.length !== 8) {
    return { ok: false, error: 'Informe um CEP com 8 dígitos.' };
  }
  try {
    const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { ok: false, error: 'Falha ao consultar CEP.' };
    const data = await res.json();
    if (data?.erro) return { ok: false, error: 'CEP não encontrado.' };
    return {
      ok: true,
      street: data.logradouro || '',
      neighborhood: data.bairro || '',
      city: data.localidade || '',
      state: data.uf || '',
    };
  } catch {
    return { ok: false, error: 'Sem conexão para consultar o CEP.' };
  }
}

export function formatStructuredAddress(details?: CustomerAddressDetails, fallback?: string): string {
  if (!details) return (fallback || '').trim();
  const streetNum = [details.street?.trim(), details.number?.trim()].filter(Boolean).join(', ');
  const comp = details.complement?.trim() ? `(${details.complement.trim()})` : '';
  const line1 = [streetNum, comp].filter(Boolean).join(' ');
  const cityState = [details.city?.trim(), details.state?.trim()].filter(Boolean).join('/');
  const cepPart = details.cep?.trim() ? `CEP ${formatCep(details.cep)}` : '';
  const assembled = [line1, details.neighborhood?.trim(), cityState, cepPart].filter(Boolean).join(' - ');
  return assembled || (fallback || '').trim();
}

export function getGoogleMapsUrl(customer: Customer): string | null {
  const addr = formatStructuredAddress(customer.addressDetails, customer.address);
  if (!addr) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
}

export function getCustomerOrders(customer: Customer, orders: ServiceOrder[]): ServiceOrder[] {
  const custNameNorm = normalizeText(customer.name);
  const custPhoneDigits = digitsOnly(customer.phoneNumber || customer.phone);

  return orders.filter((o) => {
    if (o.isDeleted) return false;
    if (o.customerId && o.customerId === customer.id) return true;
    if (custNameNorm && normalizeText(o.customerName) === custNameNorm) return true;
    if (custPhoneDigits.length >= 8 && digitsOnly(o.phoneNumber) === custPhoneDigits) return true;
    return false;
  });
}

export function getCustomerSales(customer: Customer, sales: Sale[]): Sale[] {
  const custNameNorm = normalizeText(customer.name);
  const custPhoneDigits = digitsOnly(customer.phoneNumber || customer.phone);

  return sales.filter((s) => {
    if (s.isDeleted) return false;
    if (custPhoneDigits.length >= 8 && digitsOnly(s.customerPhone) === custPhoneDigits) return true;
    if (custNameNorm && s.customerName && normalizeText(s.customerName) === custNameNorm) return true;
    return false;
  });
}

export function getEffectiveCreditEntries(customer: Customer): Array<
  CustomerCreditEntry & {
    remainingAmount: number;
    isOverdue: boolean;
    overdueDays: number;
  }
> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (customer.creditLedger || []).map((entry) => {
    const paid = Number(entry.paidAmount || 0);
    const remainingAmount =
      entry.status === 'paid' || entry.status === 'renegotiated'
        ? 0
        : Math.max(0, Number(entry.amount || 0) - paid);

    let isOverdue = entry.status === 'overdue';
    let overdueDays = 0;

    if (entry.type === 'debt' && remainingAmount > 0 && entry.dueDate) {
      const due = new Date(`${entry.dueDate}T00:00:00`);
      if (!Number.isNaN(due.getTime()) && due.getTime() < today.getTime()) {
        isOverdue = true;
        overdueDays = Math.max(1, Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24)));
      }
    }

    return {
      ...entry,
      status: isOverdue && entry.status === 'open' ? 'overdue' : entry.status,
      remainingAmount,
      isOverdue,
      overdueDays,
    };
  });
}

export interface CustomerMetrics {
  custOrders: ServiceOrder[];
  custSales: Sale[];
  totalOrders: number;
  totalSalesCount: number;
  pendingOrdersCount: number;
  completedOrdersCount: number;
  totalPaidOrders: number;
  totalPaidSales: number;
  totalPaid: number;
  totalPendingOS: number;
  totalHistorical: number;
  hasActiveOS: boolean;
  activeOS: ServiceOrder | null;
  lastActivityAt: string | null;
  creditEntries: ReturnType<typeof getEffectiveCreditEntries>;
  openDebtAmount: number;
  overdueAmount: number;
  overdueCount: number;
  paidDebtCount: number;
  maxOverdueDays: number;
}

export function getCustomerMetrics(
  customer: Customer,
  orders: ServiceOrder[],
  sales: Sale[] = [],
  _transactions: Transaction[] = []
): CustomerMetrics {
  const custOrders = getCustomerOrders(customer, orders);
  const custSales = getCustomerSales(customer, sales);

  const totalOrders = custOrders.length;
  const totalSalesCount = custSales.length;
  const pendingOrders = custOrders.filter(
    (o) => o.status !== 'Concluído' && o.status !== 'Entregue'
  );
  const completedOrders = custOrders.filter(
    (o) => o.status === 'Concluído' || o.status === 'Entregue'
  );

  const totalPaidOrders = completedOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const totalPaidSales = custSales.reduce((sum, s) => sum + (s.total ?? s.finalPrice ?? 0), 0);
  const totalPaid = totalPaidOrders + totalPaidSales;
  const totalPendingOS = pendingOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const totalHistorical = custOrders.reduce((sum, o) => sum + (o.total || 0), 0) + totalPaidSales;

  const creditEntries = getEffectiveCreditEntries(customer);
  const openDebtAmount = creditEntries
    .filter((e) => e.type === 'debt' && (e.status === 'open' || e.status === 'overdue'))
    .reduce((sum, e) => sum + e.remainingAmount, 0);
  const overdueEntries = creditEntries.filter((e) => e.type === 'debt' && e.isOverdue && e.remainingAmount > 0);
  const overdueAmount = overdueEntries.reduce((sum, e) => sum + e.remainingAmount, 0);
  const overdueCount = overdueEntries.length;
  const maxOverdueDays = overdueEntries.reduce((max, e) => Math.max(max, e.overdueDays), 0);
  const paidDebtCount = creditEntries.filter((e) => e.type === 'debt' && e.status === 'paid').length;

  const activityDates = [
    ...custOrders.map((o) => o.date),
    ...custSales.map((s) => s.date),
    customer.updatedAt || customer.createdAt,
  ]
    .filter(Boolean)
    .map((d) => new Date(d).getTime())
    .filter((t) => !Number.isNaN(t));

  const lastActivityAt = activityDates.length > 0 ? new Date(Math.max(...activityDates)).toISOString() : null;

  return {
    custOrders,
    custSales,
    totalOrders,
    totalSalesCount,
    pendingOrdersCount: pendingOrders.length,
    completedOrdersCount: completedOrders.length,
    totalPaidOrders,
    totalPaidSales,
    totalPaid,
    totalPendingOS,
    totalHistorical,
    hasActiveOS: pendingOrders.length > 0,
    activeOS: pendingOrders[0] || null,
    lastActivityAt,
    creditEntries,
    openDebtAmount,
    overdueAmount,
    overdueCount,
    paidDebtCount,
    maxOverdueDays,
  };
}

export type ScoreBand = 'excelente' | 'bom' | 'regular' | 'restrito' | 'bloqueado';

export interface ScoreFactor {
  id: string;
  label: string;
  points: number;
  maxPoints: number;
  status: 'positive' | 'neutral' | 'negative';
  detail: string;
}

export interface CustomerCreditScoreResult {
  score: number;
  band: ScoreBand;
  label: string;
  riskLabel: string;
  recommendation: string;
  creditLimit: number;
  usedCredit: number;
  availableCredit: number;
  utilizationPct: number;
  suggestedLimit: number;
  factors: ScoreFactor[];
  effectiveStatus: CustomerCreditStatus;
}

export function calculateCustomerCreditScore(
  customer: Customer,
  metrics: CustomerMetrics
): CustomerCreditScoreResult {
  const basePoints = 350;

  // 1. Completude Cadastral (0..140)
  const phoneValid = digitsOnly(customer.phoneNumber || customer.phone).length >= 10;
  const docCheck = isValidCpfCnpj(customer.document || customer.cpf || customer.cnpj);
  const hasDoc = digitsOnly(customer.document || customer.cpf || customer.cnpj).length >= 11;
  const hasAddr = Boolean(formatStructuredAddress(customer.addressDetails, customer.address));
  const hasExtra = Boolean(customer.email?.trim() || customer.birthDate?.trim());

  const profilePoints =
    (customer.name?.trim().length >= 3 ? 20 : 0) +
    (phoneValid ? 30 : 0) +
    (docCheck.valid ? 50 : hasDoc ? 25 : 0) +
    (hasAddr ? 25 : 0) +
    (hasExtra ? 15 : 0);

  // 2. Histórico de Compras & O.S. (0..260)
  const completedInteractions = metrics.completedOrdersCount + metrics.totalSalesCount;
  const volumePoints = Math.min(110, completedInteractions * 22);
  const spendPoints = Math.min(70, Math.floor(metrics.totalPaid / 250) * 14);
  const ageDays = customer.createdAt
    ? Math.max(0, Math.floor((Date.now() - new Date(customer.createdAt).getTime()) / (1000 * 60 * 60 * 24)))
    : 0;
  const tenurePoints = ageDays >= 365 ? 50 : ageDays >= 180 ? 35 : ageDays >= 90 ? 22 : ageDays >= 30 ? 10 : 0;
  const recurrencePoints = completedInteractions >= 2 ? 30 : 0;
  const historyPoints = Math.min(260, volumePoints + spendPoints + tenurePoints + recurrencePoints);

  // 3. Pontualidade no Crediário & Comprometimento (-450..+250)
  let paymentPoints = 0;
  if (metrics.overdueCount > 0) {
    const overdueCountPenalty = Math.min(240, metrics.overdueCount * 95);
    const delayPenalty = Math.min(160, metrics.maxOverdueDays * 3);
    const amountPenalty = Math.min(100, Math.floor(metrics.overdueAmount / 100) * 15);
    paymentPoints -= overdueCountPenalty + delayPenalty + amountPenalty;
  } else {
    paymentPoints += Math.min(180, metrics.paidDebtCount * 45);
    if (completedInteractions > 0 && metrics.openDebtAmount === 0) {
      paymentPoints += 70;
    } else if (metrics.openDebtAmount > 0 && metrics.overdueCount === 0) {
      paymentPoints += 35;
    }
  }

  const creditLimit = Math.max(0, Number(customer.creditLimit || 0));
  const usedCredit = metrics.openDebtAmount;
  const availableCredit = Math.max(0, creditLimit - usedCredit);
  const utilizationPct = creditLimit > 0 ? Math.min(999, Math.round((usedCredit / creditLimit) * 100)) : usedCredit > 0 ? 100 : 0;

  let utilizationDelta = 0;
  if (creditLimit > 0 && utilizationPct > 90) {
    utilizationDelta = -45;
  } else if (creditLimit > 0 && utilizationPct > 70) {
    utilizationDelta = -20;
  } else if (creditLimit > 0 && usedCredit > 0 && utilizationPct <= 40 && metrics.overdueCount === 0) {
    utilizationDelta = 15;
  }

  const manualDelta = Number(customer.manualScoreAdjustment || 0);
  const rawScore = Math.max(
    0,
    Math.min(1000, Math.round(basePoints + profilePoints + historyPoints + paymentPoints + utilizationDelta + manualDelta))
  );

  const isBlocked = customer.creditStatus === 'bloqueado';
  const score = isBlocked ? Math.min(rawScore, 240) : rawScore;

  let band: ScoreBand = 'regular';
  let label = 'Regular';
  let riskLabel = 'Risco Moderado';
  let recommendation = 'Liberar crediário com entrada ou limite reduzido.';
  let effectiveStatus: CustomerCreditStatus = customer.creditStatus || 'aprovado';

  if (isBlocked) {
    band = 'bloqueado';
    label = 'Bloqueado na Loja';
    riskLabel = 'Crédito Suspenso';
    recommendation = 'Venda somente à vista (Pix, Dinheiro ou Cartão aprovado).';
    effectiveStatus = 'bloqueado';
  } else if (score >= 800) {
    band = 'excelente';
    label = 'Excelente';
    riskLabel = 'Risco Muito Baixo';
    recommendation = 'Cliente VIP na loja. Aprovado para parcelamento e limites maiores.';
    if (!customer.creditStatus) effectiveStatus = 'aprovado';
  } else if (score >= 600) {
    band = 'bom';
    label = 'Bom';
    riskLabel = 'Risco Baixo';
    recommendation = 'Bom pagador. Crediário liberado dentro do limite aprovado.';
    if (!customer.creditStatus) effectiveStatus = 'aprovado';
  } else if (score >= 400) {
    band = 'regular';
    label = 'Regular';
    riskLabel = 'Risco Moderado';
    recommendation = 'Solicite CPF/endereço atualizado ou entrada mínima de 30% a 50%.';
    if (!customer.creditStatus) effectiveStatus = 'atencao';
  } else {
    band = 'restrito';
    label = 'Baixo / Restrito';
    riskLabel = 'Alto Risco';
    recommendation =
      metrics.overdueCount > 0
        ? 'Regularizar parcelas vencidas antes de liberar novo crediário.'
        : 'Restringir vendas a prazo; priorizar pagamentos à vista.';
    if (!customer.creditStatus) effectiveStatus = 'restrito';
  }

  const suggestedLimit =
    isBlocked || metrics.overdueCount > 0
      ? 0
      : score >= 800
      ? Math.max(1500, Math.round(metrics.totalPaid * 0.6))
      : score >= 600
      ? Math.max(600, Math.round(metrics.totalPaid * 0.4))
      : score >= 450
      ? 300
      : 0;

  const factors: ScoreFactor[] = [
    {
      id: 'profile',
      label: 'Cadastro e Documentação',
      points: profilePoints,
      maxPoints: 140,
      status: profilePoints >= 100 ? 'positive' : profilePoints >= 60 ? 'neutral' : 'negative',
      detail: docCheck.valid
        ? `${docCheck.type} validado e dados de contato preenchidos`
        : hasDoc
        ? 'CPF/CNPJ informado com dígito inválido ou incompleto'
        : 'Complete CPF/CNPJ e endereço para elevar o score',
    },
    {
      id: 'history',
      label: 'Relacionamento e Compras',
      points: historyPoints,
      maxPoints: 260,
      status: historyPoints >= 140 ? 'positive' : historyPoints >= 50 ? 'neutral' : 'neutral',
      detail: `${completedInteractions} atendimento(s)/venda(s) concluído(s) · ${ageDays} dias de cadastro`,
    },
    {
      id: 'punctuality',
      label: 'Pontualidade no Crediário',
      points: paymentPoints,
      maxPoints: 250,
      status: metrics.overdueCount > 0 ? 'negative' : paymentPoints > 0 ? 'positive' : 'neutral',
      detail:
        metrics.overdueCount > 0
          ? `${metrics.overdueCount} parcela(s) vencida(s) · maior atraso de ${metrics.maxOverdueDays} dia(s)`
          : metrics.paidDebtCount > 0
          ? `${metrics.paidDebtCount} pagamento(s) quitado(s) sem atraso`
          : 'Sem atrasos registrados na loja',
    },
    {
      id: 'utilization',
      label: 'Comprometimento do Limite',
      points: utilizationDelta,
      maxPoints: 15,
      status: utilizationDelta < 0 ? 'negative' : utilizationDelta > 0 ? 'positive' : 'neutral',
      detail:
        creditLimit > 0
          ? `${utilizationPct}% do limite utilizado`
          : usedCredit > 0
          ? 'Possui saldo em aberto sem limite definido'
          : 'Sem comprometimento de limite',
    },
  ];

  if (manualDelta !== 0) {
    factors.push({
      id: 'manual',
      label: 'Ajuste do Lojista',
      points: manualDelta,
      maxPoints: 300,
      status: manualDelta > 0 ? 'positive' : 'negative',
      detail: customer.creditNotes || 'Ajuste manual aplicado pelo administrador',
    });
  }

  return {
    score,
    band,
    label,
    riskLabel,
    recommendation,
    creditLimit,
    usedCredit,
    availableCredit,
    utilizationPct,
    suggestedLimit,
    factors,
    effectiveStatus,
  };
}

export interface DuplicateGroup {
  key: string;
  reason: string;
  customers: Customer[];
}

export function findDuplicateCustomers(customers: Customer[]): DuplicateGroup[] {
  const active = customers.filter((c) => !c.isDeleted);
  const byPhone = new Map<string, Customer[]>();
  const byDoc = new Map<string, Customer[]>();
  const byName = new Map<string, Customer[]>();

  for (const c of active) {
    const phone = digitsOnly(c.phoneNumber || c.phone);
    if (phone.length >= 8) {
      const suffix = phone.slice(-8);
      byPhone.set(suffix, [...(byPhone.get(suffix) || []), c]);
    }
    const doc = digitsOnly(c.document || c.cpf || c.cnpj);
    if (doc.length >= 11) {
      byDoc.set(doc, [...(byDoc.get(doc) || []), c]);
    }
    const name = normalizeText(c.name);
    if (name.length >= 4) {
      byName.set(name, [...(byName.get(name) || []), c]);
    }
  }

  const seenPairIds = new Set<string>();
  const groups: DuplicateGroup[] = [];

  const pushGroup = (key: string, reason: string, list: Customer[]) => {
    if (list.length < 2) return;
    const signature = list
      .map((x) => x.id)
      .sort()
      .join('|');
    if (seenPairIds.has(signature)) return;
    seenPairIds.add(signature);
    groups.push({ key, reason, customers: list });
  };

  byDoc.forEach((list, k) => pushGroup(`doc-${k}`, 'Mesmo CPF/CNPJ', list));
  byPhone.forEach((list, k) => pushGroup(`phone-${k}`, 'Mesmo telefone', list));
  byName.forEach((list, k) => pushGroup(`name-${k}`, 'Mesmo nome', list));

  return groups;
}

export function mergeTwoCustomers(primary: Customer, secondary: Customer): Customer {
  const mergedTags = Array.from(new Set([...(primary.tags || []), ...(secondary.tags || [])]));
  const mergedNotesHistory = [...(primary.notesHistory || []), ...(secondary.notesHistory || [])].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  const mergedLedger = [...(primary.creditLedger || []), ...(secondary.creditLedger || [])].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  const mergedNotes = [primary.notes?.trim(), secondary.notes?.trim()].filter(Boolean).join('\n---\n');

  const mergedAddressDetails: CustomerAddressDetails = {
    cep: primary.addressDetails?.cep || secondary.addressDetails?.cep || '',
    street: primary.addressDetails?.street || secondary.addressDetails?.street || '',
    number: primary.addressDetails?.number || secondary.addressDetails?.number || '',
    complement: primary.addressDetails?.complement || secondary.addressDetails?.complement || '',
    neighborhood: primary.addressDetails?.neighborhood || secondary.addressDetails?.neighborhood || '',
    city: primary.addressDetails?.city || secondary.addressDetails?.city || '',
    state: primary.addressDetails?.state || secondary.addressDetails?.state || '',
    reference: primary.addressDetails?.reference || secondary.addressDetails?.reference || '',
  };

  return {
    ...primary,
    phoneNumber: primary.phoneNumber || secondary.phoneNumber || '',
    secondaryPhone: primary.secondaryPhone || secondary.secondaryPhone || '',
    document: primary.document || secondary.document || '',
    rgOrIe: primary.rgOrIe || secondary.rgOrIe || '',
    email: primary.email || secondary.email || '',
    birthDate: primary.birthDate || secondary.birthDate || '',
    origin: primary.origin || secondary.origin || '',
    addressDetails: mergedAddressDetails,
    address: formatStructuredAddress(mergedAddressDetails, primary.address || secondary.address),
    tags: mergedTags,
    notes: mergedNotes,
    notesHistory: mergedNotesHistory,
    creditLimit: Math.max(Number(primary.creditLimit || 0), Number(secondary.creditLimit || 0)),
    creditLedger: mergedLedger,
    updatedAt: new Date().toISOString(),
  };
}

export function exportCustomersCsv(
  rows: Array<{
    customer: Customer;
    metrics: CustomerMetrics;
    score: CustomerCreditScoreResult;
  }>
) {
  const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'Nome',
    'Telefone Principal',
    'Telefone Secundario',
    'CPF/CNPJ',
    'Email',
    'CEP',
    'Logradouro',
    'Numero',
    'Bairro',
    'Cidade',
    'UF',
    'Endereco Completo',
    'Tags',
    'Score Credito (0-1000)',
    'Classificacao',
    'Situacao Credito',
    'Limite Aprovado',
    'Saldo em Aberto',
    'Valor Vencido',
    'Total OS',
    'Total Vendas PDV',
    'Total Pago',
    'Data Cadastro',
  ];

  const lines = [
    headers.map(esc).join(';'),
    ...rows.map(({ customer, metrics, score }) =>
      [
        customer.name,
        customer.phoneNumber,
        customer.secondaryPhone || '',
        customer.document || '',
        customer.email || '',
        customer.addressDetails?.cep || '',
        customer.addressDetails?.street || '',
        customer.addressDetails?.number || '',
        customer.addressDetails?.neighborhood || '',
        customer.addressDetails?.city || '',
        customer.addressDetails?.state || '',
        formatStructuredAddress(customer.addressDetails, customer.address),
        (customer.tags || []).join(', '),
        score.score,
        score.label,
        score.effectiveStatus,
        score.creditLimit.toFixed(2).replace('.', ','),
        metrics.openDebtAmount.toFixed(2).replace('.', ','),
        metrics.overdueAmount.toFixed(2).replace('.', ','),
        metrics.totalOrders,
        metrics.totalSalesCount,
        metrics.totalPaid.toFixed(2).replace('.', ','),
        customer.createdAt ? new Date(customer.createdAt).toLocaleDateString('pt-BR') : '',
      ]
        .map(esc)
        .join(';')
    ),
  ];

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `clientes-lojascloud-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printHtmlDocument(html: string) {
  try {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {}
      setTimeout(() => {
        try {
          document.body.removeChild(iframe);
        } catch {}
      }, 1500);
    }, 250);
  } catch {}
}
