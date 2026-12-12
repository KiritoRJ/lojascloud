import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  DollarSign,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Printer,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AppSettings,
  Customer,
  CustomerAddressDetails,
  CustomerCreditEntry,
  CustomerCreditStatus,
  CustomerNote,
  Sale,
  ServiceOrder,
  Transaction,
  User,
} from '../../types';
import { formatCurrency, formatDate, formatDateTime, getWhatsAppDirectUrl } from '../../utils';
import {
  calculateCustomerCreditScore,
  digitsOnly,
  fetchAddressByCep,
  formatCep,
  formatCpfCnpj,
  formatPhoneBR,
  formatStructuredAddress,
  getCustomerMetrics,
  getGoogleMapsUrl,
  isValidCpfCnpj,
  printHtmlDocument,
} from '../../utils/customerCredit';
import { CustomerScoreGauge, getScoreBandPalette } from './CustomerScoreGauge';

interface CustomerProfileModalProps {
  customer: Customer | null;
  orders: ServiceOrder[];
  sales: Sale[];
  transactions: Transaction[];
  settings: AppSettings;
  currentUser: User | null;
  hideValues: boolean;
  onClose: () => void;
  onSaveCustomer: (customer: Customer) => Promise<void>;
  onAddTransaction?: (tx: Transaction) => Promise<void>;
  onNavigateToNewOS: (customer: Customer) => void;
  onViewOrder?: (order: ServiceOrder) => void;
  onOpenBroadcast: (customer: Customer, order?: ServiceOrder) => void;
  onOpenEditModal: (customer: Customer) => void;
}

const PRESET_TAGS = ['VIP', 'Recorrente', 'Crediário', 'Empresa', 'Atacado', 'Indicação'];
const UF_LIST = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  customer,
  orders,
  sales,
  transactions,
  settings,
  currentUser,
  hideValues,
  onClose,
  onSaveCustomer,
  onAddTransaction,
  onNavigateToNewOS,
  onViewOrder,
  onOpenBroadcast,
  onOpenEditModal,
}) => {
  const [activeTab, setActiveTab] = useState<'credit' | 'history' | 'financial' | 'details' | 'notes'>('credit');

  // Notas
  const [mainNoteDraft, setMainNoteDraft] = useState('');
  const [newNoteText, setNewNoteText] = useState('');
  const [noteSavedOk, setNoteSavedOk] = useState(false);

  // Crediário & Score
  const [isCreditConfigOpen, setIsCreditConfigOpen] = useState(false);
  const [limitInput, setLimitInput] = useState('0');
  const [statusInput, setStatusInput] = useState<CustomerCreditStatus>('aprovado');
  const [manualAdjInput, setManualAdjInput] = useState('0');
  const [creditNotesInput, setCreditNotesInput] = useState('');

  // Novo lançamento fiado/crediário
  const [isNewDebtOpen, setIsNewDebtOpen] = useState(false);
  const [debtDesc, setDebtDesc] = useState('');
  const [debtAmount, setDebtAmount] = useState('');
  const [debtInstallments, setDebtInstallments] = useState('1');
  const [debtFirstDue, setDebtFirstDue] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });

  // Simulador rápido de crédito
  const [simAmount, setSimAmount] = useState('');

  // Modal de baixa de parcela
  const [payingEntry, setPayingEntry] = useState<(CustomerCreditEntry & { remainingAmount: number }) | null>(null);
  const [payValue, setPayValue] = useState('');
  const [payMethod, setPayMethod] = useState('PIX');
  const [syncToFinance, setSyncToFinance] = useState(true);

  // Edição inline de dados completos
  const [detailName, setDetailName] = useState('');
  const [detailPhone, setDetailPhone] = useState('');
  const [detailSecondaryPhone, setDetailSecondaryPhone] = useState('');
  const [detailDoc, setDetailDoc] = useState('');
  const [detailRgIe, setDetailRgIe] = useState('');
  const [detailEmail, setDetailEmail] = useState('');
  const [detailBirthDate, setDetailBirthDate] = useState('');
  const [detailOrigin, setDetailOrigin] = useState('Balcão');
  const [detailAddr, setDetailAddr] = useState<CustomerAddressDetails>({});
  const [cepLoading, setCepLoading] = useState(false);
  const [detailsSavedMsg, setDetailsSavedMsg] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!customer) return;
    setActiveTab('credit');
    setMainNoteDraft(customer.notes || '');
    setNewNoteText('');
    setLimitInput(String(customer.creditLimit || 0));
    setStatusInput(customer.creditStatus || 'aprovado');
    setManualAdjInput(String(customer.manualScoreAdjustment || 0));
    setCreditNotesInput(customer.creditNotes || '');
    setIsCreditConfigOpen(false);
    setIsNewDebtOpen(false);
    setPayingEntry(null);
    setSimAmount('');

    setDetailName(customer.name || '');
    setDetailPhone(customer.phoneNumber || customer.phone || '');
    setDetailSecondaryPhone(customer.secondaryPhone || '');
    setDetailDoc(customer.document || customer.cpf || customer.cnpj || '');
    setDetailRgIe(customer.rgOrIe || '');
    setDetailEmail(customer.email || '');
    setDetailBirthDate(customer.birthDate || '');
    setDetailOrigin(customer.origin || 'Balcão');
    setDetailAddr({
      cep: customer.addressDetails?.cep || '',
      street: customer.addressDetails?.street || '',
      number: customer.addressDetails?.number || '',
      complement: customer.addressDetails?.complement || '',
      neighborhood: customer.addressDetails?.neighborhood || '',
      city: customer.addressDetails?.city || '',
      state: customer.addressDetails?.state || '',
      reference: customer.addressDetails?.reference || '',
    });
    setDetailsSavedMsg(null);
  }, [customer?.id]);

  if (!customer) return null;

  const metrics = getCustomerMetrics(customer, orders, sales, transactions);
  const scoreData = calculateCustomerCreditScore(customer, metrics);
  const palette = getScoreBandPalette(scoreData.band);
  const fullAddress = formatStructuredAddress(customer.addressDetails, customer.address);
  const mapsUrl = getGoogleMapsUrl(customer);
  const docValidation = isValidCpfCnpj(customer.document || customer.cpf || customer.cnpj);

  const renderMoney = (val: number) => (hideValues ? 'R$ •••••' : formatCurrency(val));

  const getInitials = (name: string) => {
    const parts = (name || 'CL').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const handleSaveCreditConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    try {
      const parsedLimit = Math.max(0, parseFloat(limitInput.replace(',', '.')) || 0);
      const parsedAdj = Math.max(-300, Math.min(300, parseInt(manualAdjInput, 10) || 0));
      await onSaveCustomer({
        ...customer,
        creditLimit: parsedLimit,
        creditStatus: statusInput,
        manualScoreAdjustment: parsedAdj,
        creditNotes: creditNotesInput.trim(),
        updatedAt: new Date().toISOString(),
      });
      setIsCreditConfigOpen(false);
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalVal = parseFloat(debtAmount.replace(',', '.'));
    const count = Math.max(1, Math.min(24, parseInt(debtInstallments, 10) || 1));
    if (!debtDesc.trim() || Number.isNaN(totalVal) || totalVal <= 0) {
      alert('Informe uma descrição e valor válido.');
      return;
    }

    setIsBusy(true);
    try {
      const perInstallment = Math.round((totalVal / count) * 100) / 100;
      const baseDate = new Date(`${debtFirstDue}T12:00:00`);
      const newEntries: CustomerCreditEntry[] = [];

      for (let i = 0; i < count; i++) {
        const due = new Date(baseDate);
        due.setMonth(due.getMonth() + i);
        const amount =
          i === count - 1
            ? Math.round((totalVal - perInstallment * (count - 1)) * 100) / 100
            : perInstallment;
        newEntries.push({
          id: `CRED_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
          type: 'debt',
          description: count > 1 ? `${debtDesc.trim()} (${i + 1}/${count})` : debtDesc.trim(),
          amount,
          paidAmount: 0,
          dueDate: due.toISOString().slice(0, 10),
          status: 'open',
          createdAt: new Date().toISOString(),
          authorName: currentUser?.name || 'Operador',
        });
      }

      await onSaveCustomer({
        ...customer,
        creditLedger: [...newEntries, ...(customer.creditLedger || [])],
        updatedAt: new Date().toISOString(),
      });

      setDebtDesc('');
      setDebtAmount('');
      setDebtInstallments('1');
      setIsNewDebtOpen(false);
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingEntry) return;
    const paidNow = parseFloat(payValue.replace(',', '.'));
    if (Number.isNaN(paidNow) || paidNow <= 0) {
      alert('Informe um valor pago válido.');
      return;
    }

    setIsBusy(true);
    try {
      const updatedLedger = (customer.creditLedger || []).map((item) => {
        if (item.id !== payingEntry.id) return item;
        const prevPaid = Number(item.paidAmount || 0);
        const newPaid = Math.min(item.amount, prevPaid + paidNow);
        const isFullyPaid = newPaid >= item.amount - 0.009;
        return {
          ...item,
          paidAmount: newPaid,
          status: (isFullyPaid ? 'paid' : 'open') as CustomerCreditEntry['status'],
          paidAt: isFullyPaid ? new Date().toISOString() : item.paidAt,
          paymentMethod: payMethod,
        };
      });

      const receiptEntry: CustomerCreditEntry = {
        id: `PAY_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        type: 'payment',
        description: `Recebimento: ${payingEntry.description}`,
        amount: paidNow,
        paidAt: new Date().toISOString(),
        status: 'paid',
        paymentMethod: payMethod,
        createdAt: new Date().toISOString(),
        authorName: currentUser?.name || 'Operador',
      };

      await onSaveCustomer({
        ...customer,
        creditLedger: [receiptEntry, ...updatedLedger],
        updatedAt: new Date().toISOString(),
      });

      if (syncToFinance && onAddTransaction) {
        await onAddTransaction({
          id: `TX_CRED_${Date.now()}`,
          type: 'entrada',
          description: `Crediário ${customer.name}: ${payingEntry.description}`,
          amount: paidNow,
          date: new Date().toISOString(),
          category: 'Recebimento Crediário',
          paymentMethod: payMethod,
          status: 'paid',
        });
      }

      setPayingEntry(null);
      setPayValue('');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteCreditEntry = async (entryId: string) => {
    await onSaveCustomer({
      ...customer,
      creditLedger: (customer.creditLedger || []).filter((e) => e.id !== entryId),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleTag = async (tag: string) => {
    const current = customer.tags || [];
    const next = current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag];
    await onSaveCustomer({
      ...customer,
      tags: next,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveDetailsInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailName.trim()) {
      alert('O nome do cliente é obrigatório.');
      return;
    }
    setIsBusy(true);
    try {
      const cleanAddr: CustomerAddressDetails = {
        cep: formatCep(detailAddr.cep),
        street: (detailAddr.street || '').trim(),
        number: (detailAddr.number || '').trim(),
        complement: (detailAddr.complement || '').trim(),
        neighborhood: (detailAddr.neighborhood || '').trim(),
        city: (detailAddr.city || '').trim(),
        state: (detailAddr.state || '').trim().toUpperCase(),
        reference: (detailAddr.reference || '').trim(),
      };
      await onSaveCustomer({
        ...customer,
        name: detailName.trim(),
        phoneNumber: detailPhone.trim(),
        secondaryPhone: detailSecondaryPhone.trim(),
        document: detailDoc.trim(),
        rgOrIe: detailRgIe.trim(),
        email: detailEmail.trim(),
        birthDate: detailBirthDate.trim(),
        origin: detailOrigin,
        addressDetails: cleanAddr,
        address: formatStructuredAddress(cleanAddr, customer.address),
        updatedAt: new Date().toISOString(),
      });
      setDetailsSavedMsg('Dados atualizados.');
      setTimeout(() => setDetailsSavedMsg(null), 2500);
    } finally {
      setIsBusy(false);
    }
  };

  const handlePrintDossier = () => {
    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Ficha Cadastral e Crédito - ${customer.name}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 28px; font-size: 12px; line-height: 1.5; }
  .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
  h1 { font-size: 18px; margin: 0; }
  .muted { color: #64748b; font-size: 11px; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px 24px; margin-bottom: 18px; }
  .score-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: center; }
  .score-num { font-size: 28px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 6px; text-align: left; }
  th { font-size: 11px; color: #475569; text-transform: uppercase; }
  .right { text-align: right; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${settings.storeName || 'Lojas Cloud'} — Ficha de Cliente e Crédito</h1>
      <div class="muted">Emitido em ${new Date().toLocaleString('pt-BR')}</div>
    </div>
    <div class="right">
      <strong>Cliente: ${customer.name}</strong><br />
      <span class="muted">Cadastro: ${formatDate(customer.createdAt)}</span>
    </div>
  </div>

  <div class="grid">
    <div><strong>Telefone Principal:</strong> ${customer.phoneNumber || 'Não informado'}</div>
    <div><strong>Telefone Secundário:</strong> ${customer.secondaryPhone || 'Não informado'}</div>
    <div><strong>CPF / CNPJ:</strong> ${customer.document || 'Não informado'}</div>
    <div><strong>E-mail:</strong> ${customer.email || 'Não informado'}</div>
    <div style="grid-column: span 2;"><strong>Endereço:</strong> ${fullAddress || 'Não informado'}</div>
  </div>

  <div class="score-box">
    <div>
      <div class="muted">SCORE INTERNO DA LOJA</div>
      <div class="score-num">${scoreData.score} / 1000 — ${scoreData.label}</div>
      <div class="muted">${scoreData.recommendation}</div>
    </div>
    <div class="right">
      <div><strong>Limite Aprovado:</strong> ${formatCurrency(scoreData.creditLimit)}</div>
      <div><strong>Saldo em Aberto:</strong> ${formatCurrency(metrics.openDebtAmount)}</div>
      <div><strong>Limite Disponível:</strong> ${formatCurrency(scoreData.availableCredit)}</div>
    </div>
  </div>

  <h3>Movimentações de Crediário (${metrics.creditEntries.length})</h3>
  <table>
    <thead>
      <tr><th>Data</th><th>Descrição</th><th>Vencimento</th><th>Status</th><th class="right">Valor</th></tr>
    </thead>
    <tbody>
      ${
        metrics.creditEntries.length === 0
          ? '<tr><td colspan="5" class="muted">Nenhum lançamento de crediário registrado.</td></tr>'
          : metrics.creditEntries
              .map(
                (e) =>
                  `<tr><td>${formatDate(e.createdAt)}</td><td>${e.description}</td><td>${
                    e.dueDate ? formatDate(`${e.dueDate}T12:00:00`) : '-'
                  }</td><td>${e.status}</td><td class="right">${formatCurrency(e.amount)}</td></tr>`
              )
              .join('')
      }
    </tbody>
  </table>
</body>
</html>`;
    printHtmlDocument(html);
  };

  const whatsappBillingUrl = (() => {
    const msg =
      metrics.openDebtAmount > 0
        ? `Olá ${customer.name}, tudo bem? Passando para lembrar do seu extrato na ${
            settings.storeName || 'nossa loja'
          }. Saldo em aberto: ${formatCurrency(metrics.openDebtAmount)}${
            metrics.overdueAmount > 0 ? ` (sendo ${formatCurrency(metrics.overdueAmount)} vencido)` : ''
          }. Qualquer dúvida estamos à disposição!`
        : `Olá ${customer.name}, tudo bem? Aqui é da ${settings.storeName || 'loja'}.`;
    return getWhatsAppDirectUrl(customer.phoneNumber, msg);
  })();

  const simVal = parseFloat(simAmount.replace(',', '.')) || 0;
  const simAllowed =
    scoreData.effectiveStatus !== 'bloqueado' &&
    scoreData.creditLimit > 0 &&
    simVal > 0 &&
    simVal <= scoreData.availableCredit &&
    metrics.overdueCount === 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="bg-white w-full max-w-5xl rounded-t-3xl md:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[95vh] overflow-hidden">
        {/* Header do Perfil */}
        <div className="bg-slate-900 text-white px-5 sm:px-6 py-5 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-blue-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
                {getInitials(customer.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-lg sm:text-xl font-semibold text-white truncate">
                    {customer.name}
                  </h3>
                  <span className="text-xs font-medium text-slate-300 tabular-nums">
                    Score {scoreData.score}/1000 · {scoreData.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 mt-1 tabular-nums">
                  {customer.phoneNumber && <span>{customer.phoneNumber}</span>}
                  {customer.document && (
                    <>
                      <span className="text-slate-600">·</span>
                      <span>{customer.document}</span>
                    </>
                  )}
                  {fullAddress && (
                    <>
                      <span className="text-slate-600">·</span>
                      <span className="truncate max-w-md">{fullAddress}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                onClick={handlePrintDossier}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap min-h-[40px]"
                title="Imprimir Ficha Completa e Score"
              >
                <Printer size={15} />
                <span className="hidden sm:inline">Imprimir Ficha</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenBroadcast(customer, metrics.activeOS || metrics.custOrders[0])}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap min-h-[40px]"
              >
                <MessageSquare size={15} />
                <span>WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToNewOS(customer);
                }}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap min-h-[40px]"
              >
                <Plus size={15} />
                <span>Nova O.S.</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white rounded-xl transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* KPI Strip do Cliente */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-white/10">
            <div>
              <p className="text-[11px] text-slate-400">Limite na Loja</p>
              <p className="text-base font-semibold text-white tabular-nums mt-0.5">
                {renderMoney(scoreData.creditLimit)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Crediário em Aberto</p>
              <p
                className={`text-base font-semibold tabular-nums mt-0.5 ${
                  metrics.overdueAmount > 0
                    ? 'text-red-400'
                    : metrics.openDebtAmount > 0
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              >
                {renderMoney(metrics.openDebtAmount)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">O.S. / Compras PDV</p>
              <p className="text-base font-semibold text-white tabular-nums mt-0.5">
                {metrics.totalOrders} O.S. · {metrics.totalSalesCount} vendas
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Total Gasto na Loja</p>
              <p className="text-base font-semibold text-emerald-400 tabular-nums mt-0.5">
                {renderMoney(metrics.totalPaid)}
              </p>
            </div>
          </div>
        </div>

        {/* Navegação de Abas */}
        <div className="border-b border-slate-200 bg-white px-4 sm:px-6 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: 'credit', label: 'Score & Crédito', icon: ShieldCheck },
            { id: 'history', label: `Serviços & Vendas (${metrics.totalOrders + metrics.totalSalesCount})`, icon: Wrench },
            { id: 'financial', label: 'Financeiro', icon: DollarSign },
            { id: 'details', label: 'Dados & Endereço', icon: MapPin },
            { id: 'notes', label: 'Notas & CRM', icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`py-3.5 px-3 sm:px-4 text-xs font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon size={15} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Conteúdo das Abas */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 bg-slate-50/50 space-y-6">
          {/* ==================== TAB 1: SCORE & CRÉDITO ==================== */}
          {activeTab === 'credit' && (
            <div className="space-y-6">
              {/* Painel Principal: Gauge + Resumo e Simulador */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col items-center justify-between">
                  <div className="w-full flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-700">Score Interno da Loja</span>
                    <button
                      type="button"
                      onClick={() => setIsCreditConfigOpen((v) => !v)}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1"
                    >
                      <Sliders size={13} />
                      <span>Ajustar Limite / Status</span>
                    </button>
                  </div>

                  <CustomerScoreGauge result={scoreData} />

                  <div className={`w-full mt-4 p-3 rounded-xl border text-xs ${palette.softBg} ${palette.border} ${palette.text}`}>
                    <p className="font-semibold">Parecer de Crédito</p>
                    <p className="mt-0.5 opacity-90">{scoreData.recommendation}</p>
                  </div>
                </div>

                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between space-y-5">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-sm font-semibold text-slate-900">
                        Composição do Score e Limite
                      </h4>
                      {scoreData.suggestedLimit > 0 && scoreData.creditLimit === 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setLimitInput(String(scoreData.suggestedLimit));
                            setIsCreditConfigOpen(true);
                          }}
                          className="text-xs font-medium text-blue-600 hover:underline tabular-nums"
                        >
                          Sugestão de limite: {formatCurrency(scoreData.suggestedLimit)}
                        </button>
                      )}
                    </div>

                    {/* Barra de Uso do Limite */}
                    <div className="pb-4 mb-4 border-b border-slate-100">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs mb-1.5 tabular-nums">
                        <span className="text-slate-600">
                          Utilizado: <strong className="text-slate-900">{renderMoney(scoreData.usedCredit)}</strong> de{' '}
                          <strong className="text-slate-900">{renderMoney(scoreData.creditLimit)}</strong>
                        </span>
                        <span className="font-semibold text-emerald-700">
                          Disponível: {renderMoney(scoreData.availableCredit)}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            scoreData.utilizationPct > 85
                              ? 'bg-red-600'
                              : scoreData.utilizationPct > 60
                              ? 'bg-amber-500'
                              : 'bg-blue-600'
                          }`}
                          style={{ width: `${Math.min(100, scoreData.utilizationPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* Fatores */}
                    <div className="space-y-3">
                      {scoreData.factors.map((f) => (
                        <div key={f.id} className="flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800">{f.label}</p>
                            <p className="text-[11px] text-slate-500">{f.detail}</p>
                          </div>
                          <span
                            className={`font-semibold tabular-nums shrink-0 ${
                              f.status === 'positive'
                                ? 'text-emerald-700'
                                : f.status === 'negative'
                                ? 'text-red-600'
                                : 'text-slate-600'
                            }`}
                          >
                            {f.points >= 0 ? `+${f.points}` : f.points} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Simulador rápido de aprovação na loja */}
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 flex-1">
                      <CreditCard size={15} className="text-slate-400 shrink-0" />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={simAmount}
                        onChange={(e) => setSimAmount(e.target.value)}
                        placeholder="Simular valor a prazo (R$)..."
                        className="w-full sm:max-w-[210px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                      />
                    </div>
                    {simVal > 0 && (
                      <div
                        className={`text-xs font-medium flex items-center gap-1.5 ${
                          simAllowed ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {simAllowed ? (
                          <>
                            <CheckCircle2 size={14} /> Aprovado no limite disponível
                          </>
                        ) : scoreData.effectiveStatus === 'bloqueado' ? (
                          <>
                            <ShieldAlert size={14} /> Crédito bloqueado na loja
                          </>
                        ) : metrics.overdueCount > 0 ? (
                          <>
                            <AlertTriangle size={14} /> Há {metrics.overdueCount} parcela(s) vencida(s)
                          </>
                        ) : scoreData.creditLimit === 0 ? (
                          <>
                            <AlertTriangle size={14} /> Defina um limite de crédito primeiro
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={14} /> Excede o limite disponível
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Painel de Configuração de Limite / Status / Ajuste Manual */}
              {isCreditConfigOpen && (
                <form
                  onSubmit={handleSaveCreditConfig}
                  className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900">
                      Configurar Limite, Situação e Ajuste de Score
                    </h4>
                    <button
                      type="button"
                      onClick={() => setIsCreditConfigOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-800"
                    >
                      Fechar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Limite Aprovado (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={limitInput}
                        onChange={(e) => setLimitInput(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Situação na Loja
                      </label>
                      <select
                        value={statusInput}
                        onChange={(e) => setStatusInput(e.target.value as CustomerCreditStatus)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                      >
                        <option value="aprovado">Aprovado</option>
                        <option value="atencao">Em Atenção</option>
                        <option value="restrito">Restrito</option>
                        <option value="bloqueado">Bloqueado (Somente à vista)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Ajuste Manual (-300 a +300 pts)
                      </label>
                      <input
                        type="number"
                        min="-300"
                        max="300"
                        value={manualAdjInput}
                        onChange={(e) => setManualAdjInput(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Justificativa / Referências de Crédito
                    </label>
                    <input
                      type="text"
                      value={creditNotesInput}
                      onChange={(e) => setCreditNotesInput(e.target.value)}
                      placeholder="Ex: Comprovante de renda verificado, cliente antigo..."
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsCreditConfigOpen(false)}
                      className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold"
                    >
                      Salvar Política de Crédito
                    </button>
                  </div>
                </form>
              )}

              {/* Gestão do Crediário / Parcelas */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      Crediário / Contas na Loja
                    </h4>
                    <p className="text-xs text-slate-500">
                      Controle compras a prazo, parcelas, vencimentos e recebimentos
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {metrics.openDebtAmount > 0 && customer.phoneNumber && (
                      <a
                        href={whatsappBillingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <MessageSquare size={14} />
                        <span>Enviar Lembrete WhatsApp</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsNewDebtOpen((v) => !v)}
                      className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Plus size={14} />
                      <span>Lançar Crediário / Fiado</span>
                    </button>
                  </div>
                </div>

                {/* Formulário de Novo Lançamento no Crediário */}
                {isNewDebtOpen && (
                  <form
                    onSubmit={handleAddDebt}
                    className="p-5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                  >
                    <div className="sm:col-span-5">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Descrição da Compra / Serviço *
                      </label>
                      <input
                        type="text"
                        required
                        value={debtDesc}
                        onChange={(e) => setDebtDesc(e.target.value)}
                        placeholder="Ex: Troca de tela iPhone 13 (Fiado)"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Valor Total (R$) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={debtAmount}
                        onChange={(e) => setDebtAmount(e.target.value)}
                        placeholder="0,00"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm tabular-nums outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Parcelas
                      </label>
                      <select
                        value={debtInstallments}
                        onChange={(e) => setDebtInstallments(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-blue-500"
                      >
                        {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                          <option key={n} value={n}>
                            {n}x
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3 flex gap-2">
                      <div className="flex-1">
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          1º Vencimento
                        </label>
                        <input
                          type="date"
                          value={debtFirstDue}
                          onChange={(e) => setDebtFirstDue(e.target.value)}
                          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs tabular-nums outline-none focus:border-blue-500"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold h-[38px] self-end shrink-0"
                      >
                        Lançar
                      </button>
                    </div>
                  </form>
                )}

                {/* Modal Inline de Baixa / Pagamento */}
                {payingEntry && (
                  <form
                    onSubmit={handleConfirmPayment}
                    className="p-5 bg-emerald-50/60 border-b border-emerald-200 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-emerald-900">
                        Registrar Pagamento — {payingEntry.description} (Restante: {formatCurrency(payingEntry.remainingAmount)})
                      </p>
                      <button
                        type="button"
                        onClick={() => setPayingEntry(null)}
                        className="text-xs text-slate-500 hover:text-slate-800"
                      >
                        Cancelar
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Valor Recebido (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={payingEntry.remainingAmount}
                          required
                          value={payValue}
                          onChange={(e) => setPayValue(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-sm tabular-nums outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Forma de Pagamento
                        </label>
                        <select
                          value={payMethod}
                          onChange={(e) => setPayMethod(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-sm outline-none"
                        >
                          <option value="PIX">PIX</option>
                          <option value="Dinheiro">Dinheiro</option>
                          <option value="Cartão Débito">Cartão Débito</option>
                          <option value="Cartão Crédito">Cartão Crédito</option>
                        </select>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        {onAddTransaction && (
                          <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={syncToFinance}
                              onChange={(e) => setSyncToFinance(e.target.checked)}
                              className="rounded border-slate-300 text-emerald-600"
                            />
                            <span>Lançar no Caixa</span>
                          </label>
                        )}
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shrink-0"
                        >
                          Confirmar Baixa
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* Lista de Lançamentos */}
                {metrics.creditEntries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Nenhuma compra a prazo ou pagamento registrado no crediário deste cliente.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {metrics.creditEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-slate-900">{entry.description}</span>
                            <span
                              className={`text-[11px] font-semibold ${
                                entry.type === 'payment' || entry.status === 'paid'
                                  ? 'text-emerald-700'
                                  : entry.isOverdue
                                  ? 'text-red-600'
                                  : 'text-amber-700'
                              }`}
                            >
                              {entry.type === 'payment'
                                ? 'Recibo de Pagamento'
                                : entry.status === 'paid'
                                ? 'Quitado'
                                : entry.isOverdue
                                ? `Vencido (${entry.overdueDays}d)`
                                : 'Em aberto'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            <span>Lançado em {formatDate(entry.createdAt)}</span>
                            {entry.dueDate && (
                              <>
                                <span>·</span>
                                <span>Vencimento: {formatDate(`${entry.dueDate}T12:00:00`)}</span>
                              </>
                            )}
                            {entry.paymentMethod && (
                              <>
                                <span>·</span>
                                <span>{entry.paymentMethod}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-left sm:text-right tabular-nums">
                            <p
                              className={`text-sm font-semibold ${
                                entry.type === 'payment' ? 'text-emerald-700' : 'text-slate-900'
                              }`}
                            >
                              {entry.type === 'payment' ? '+' : ''}
                              {renderMoney(entry.amount)}
                            </p>
                            {entry.type === 'debt' && entry.remainingAmount > 0 && entry.remainingAmount < entry.amount && (
                              <p className="text-[11px] text-slate-500">
                                Resta {renderMoney(entry.remainingAmount)}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            {entry.type === 'debt' && entry.remainingAmount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayingEntry(entry);
                                  setPayValue(String(entry.remainingAmount));
                                }}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium whitespace-nowrap"
                              >
                                Dar Baixa
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteCreditEntry(entry.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg transition-colors"
                              title="Remover lançamento"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 2: SERVIÇOS & VENDAS ==================== */}
          {activeTab === 'history' && (
            <div className="space-y-6">
              {/* Ordens de Serviço */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Wrench size={15} className="text-blue-600" />
                    Ordens de Serviço ({metrics.custOrders.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToNewOS(customer);
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
                  >
                    <Plus size={13} /> Nova O.S.
                  </button>
                </div>

                {metrics.custOrders.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Nenhuma Ordem de Serviço vinculada a este cliente ainda.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {metrics.custOrders.map((order) => (
                      <div
                        key={order.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-slate-900 tabular-nums">O.S. #{order.id}</span>
                            <span className="text-slate-300">·</span>
                            <span
                              className={`font-medium ${
                                order.status === 'Entregue' || order.status === 'Concluído'
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {order.status}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-500 tabular-nums">
                              {order.entryDate || formatDate(order.date)}
                            </span>
                          </div>
                          <p className="text-sm font-medium text-slate-800 truncate">
                            {order.deviceBrand} {order.deviceModel}
                          </p>
                          {order.defect && (
                            <p className="text-xs text-slate-500 truncate">Defeito: {order.defect}</p>
                          )}
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span className="text-sm font-semibold text-slate-900 tabular-nums">
                            {renderMoney(order.total || 0)}
                          </span>
                          {onViewOrder && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onViewOrder(order);
                              }}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium"
                            >
                              Abrir O.S.
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Compras no PDV */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <ShoppingBag size={15} className="text-emerald-600" />
                    Compras no Balcão / PDV ({metrics.custSales.length})
                  </h4>
                </div>
                {metrics.custSales.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Nenhuma venda no PDV identificada com o nome ou telefone deste cliente.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {metrics.custSales.map((sale) => (
                      <div
                        key={sale.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">{sale.productName}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {formatDateTime(sale.date)} · Qtd: {sale.quantity} · {sale.paymentMethod || 'PDV'}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-emerald-700 tabular-nums shrink-0">
                          {renderMoney(sale.total ?? sale.finalPrice ?? 0)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 3: FINANCEIRO ==================== */}
          {activeTab === 'financial' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Pago em O.S.</p>
                  <p className="text-lg font-semibold text-slate-900 tabular-nums mt-1">
                    {renderMoney(metrics.totalPaidOrders)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Compras no PDV</p>
                  <p className="text-lg font-semibold text-slate-900 tabular-nums mt-1">
                    {renderMoney(metrics.totalPaidSales)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">O.S. na Bancada</p>
                  <p className="text-lg font-semibold text-amber-700 tabular-nums mt-1">
                    {renderMoney(metrics.totalPendingOS)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Crediário Vencido</p>
                  <p className="text-lg font-semibold text-red-600 tabular-nums mt-1">
                    {renderMoney(metrics.overdueAmount)}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <h4 className="text-sm font-semibold text-slate-900">Extrato Consolidado</h4>
                </div>
                {metrics.custOrders.length === 0 && metrics.custSales.length === 0 && metrics.creditEntries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Nenhuma movimentação financeira registrada.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {metrics.custOrders.map((o) => (
                      <div key={`fin-os-${o.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">
                            O.S. #{o.id} — {o.deviceBrand} {o.deviceModel}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {o.exitDate || o.entryDate || formatDate(o.date)} · {o.status}
                            {o.paymentMethod ? ` · ${o.paymentMethod}` : ''}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                          {renderMoney(o.total || 0)}
                        </span>
                      </div>
                    ))}
                    {metrics.custSales.map((s) => (
                      <div key={`fin-sale-${s.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">Venda PDV — {s.productName}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {formatDate(s.date)} · {s.paymentMethod || 'Balcão'}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-emerald-700 tabular-nums shrink-0">
                          {renderMoney(s.total ?? s.finalPrice ?? 0)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 4: DADOS & ENDEREÇO ==================== */}
          {activeTab === 'details' && (
            <form onSubmit={handleSaveDetailsInline} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">Dados Cadastrais e Endereço</h4>
                  <p className="text-xs text-slate-500">Atualize contato, documento e endereço completo com CEP</p>
                </div>
                <div className="flex items-center gap-2">
                  {fullAddress && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(fullAddress);
                        setCopiedAddr(true);
                        setTimeout(() => setCopiedAddr(false), 2000);
                      }}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center gap-1"
                    >
                      {copiedAddr ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedAddr ? 'Copiado' : 'Copiar Endereço'}</span>
                    </button>
                  )}
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-medium flex items-center gap-1"
                    >
                      <ExternalLink size={13} />
                      <span>Ver no Mapa</span>
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div className="lg:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Nome Completo *</label>
                  <input
                    type="text"
                    required
                    value={detailName}
                    onChange={(e) => setDetailName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Origem</label>
                  <input
                    type="text"
                    value={detailOrigin}
                    onChange={(e) => setDetailOrigin(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Telefone / WhatsApp</label>
                  <input
                    type="text"
                    value={detailPhone}
                    onChange={(e) => setDetailPhone(formatPhoneBR(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Telefone Secundário</label>
                  <input
                    type="text"
                    value={detailSecondaryPhone}
                    onChange={(e) => setDetailSecondaryPhone(formatPhoneBR(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Data de Nascimento</label>
                  <input
                    type="date"
                    value={detailBirthDate}
                    onChange={(e) => setDetailBirthDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-600">CPF / CNPJ</label>
                    {digitsOnly(detailDoc).length >= 11 && (
                      <span className={`text-[11px] font-medium ${docValidation.valid ? 'text-emerald-600' : 'text-red-600'}`}>
                        {isValidCpfCnpj(detailDoc).valid ? 'Válido' : 'Dígito inválido'}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={detailDoc}
                    onChange={(e) => setDetailDoc(formatCpfCnpj(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">RG / IE</label>
                  <input
                    type="text"
                    value={detailRgIe}
                    onChange={(e) => setDetailRgIe(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={detailEmail}
                    onChange={(e) => setDetailEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>

                {/* CEP & Endereço */}
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">CEP</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={detailAddr.cep || ''}
                      onChange={(e) => setDetailAddr((p) => ({ ...p, cep: formatCep(e.target.value) }))}
                      placeholder="00000-000"
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                    />
                    <button
                      type="button"
                      disabled={cepLoading}
                      onClick={async () => {
                        setCepLoading(true);
                        const res = await fetchAddressByCep(detailAddr.cep || '');
                        setCepLoading(false);
                        if (res.ok) {
                          setDetailAddr((p) => ({
                            ...p,
                            street: res.street || p.street,
                            neighborhood: res.neighborhood || p.neighborhood,
                            city: res.city || p.city,
                            state: res.state || p.state,
                          }));
                        } else if (res.error) {
                          alert(res.error);
                        }
                      }}
                      className="px-3 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700"
                      title="Consultar CEP"
                    >
                      {cepLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Logradouro / Rua</label>
                  <input
                    type="text"
                    value={detailAddr.street || ''}
                    onChange={(e) => setDetailAddr((p) => ({ ...p, street: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Número</label>
                    <input
                      type="text"
                      value={detailAddr.number || ''}
                      onChange={(e) => setDetailAddr((p) => ({ ...p, number: e.target.value }))}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Compl.</label>
                    <input
                      type="text"
                      value={detailAddr.complement || ''}
                      onChange={(e) => setDetailAddr((p) => ({ ...p, complement: e.target.value }))}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Bairro</label>
                  <input
                    type="text"
                    value={detailAddr.neighborhood || ''}
                    onChange={(e) => setDetailAddr((p) => ({ ...p, neighborhood: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Cidade</label>
                  <input
                    type="text"
                    value={detailAddr.city || ''}
                    onChange={(e) => setDetailAddr((p) => ({ ...p, city: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Estado (UF)</label>
                  <select
                    value={detailAddr.state || ''}
                    onChange={(e) => setDetailAddr((p) => ({ ...p, state: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:border-blue-500 outline-none"
                  >
                    <option value="">--</option>
                    {UF_LIST.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="text-xs font-medium text-emerald-700">
                  {detailsSavedMsg || ''}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenEditModal(customer)}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium"
                  >
                    Abrir Editor Completo
                  </button>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Save size={14} />
                    <span>Salvar Dados</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* ==================== TAB 5: NOTAS & CRM ==================== */}
          {activeTab === 'notes' && (
            <div className="space-y-5">
              {/* Tags rápidas */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h4 className="text-sm font-semibold text-slate-900 mb-2">Etiquetas de Segmentação</h4>
                <div className="flex flex-wrap gap-2">
                  {PRESET_TAGS.map((tag) => {
                    const active = (customer.tags || []).includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleToggleTag(tag)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Nota principal */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">Observação Fixa do Cliente</h4>
                  {noteSavedOk && (
                    <span className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                      <Check size={14} /> Salvo
                    </span>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={mainNoteDraft}
                  onChange={(e) => setMainNoteDraft(e.target.value)}
                  placeholder="Preferências, acordos, detalhes de garantia ou referências..."
                  className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 resize-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      setIsBusy(true);
                      await onSaveCustomer({
                        ...customer,
                        notes: mainNoteDraft.trim(),
                        updatedAt: new Date().toISOString(),
                      });
                      setIsBusy(false);
                      setNoteSavedOk(true);
                      setTimeout(() => setNoteSavedOk(false), 2000);
                    }}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Save size={14} /> Salvar Nota
                  </button>
                </div>
              </div>

              {/* Diário Cronológico */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <h4 className="text-sm font-semibold text-slate-900">Diário de Contatos e Ocorrências</h4>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter' && newNoteText.trim()) {
                        const entry: CustomerNote = {
                          id: `N_${Date.now()}`,
                          text: newNoteText.trim(),
                          createdAt: new Date().toISOString(),
                          authorName: currentUser?.name || 'Operador',
                        };
                        await onSaveCustomer({
                          ...customer,
                          notesHistory: [entry, ...(customer.notesHistory || [])],
                          updatedAt: new Date().toISOString(),
                        });
                        setNewNoteText('');
                      }
                    }}
                    placeholder="Registrar ligação, acordo ou atendimento..."
                    className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={!newNoteText.trim()}
                    onClick={async () => {
                      if (!newNoteText.trim()) return;
                      const entry: CustomerNote = {
                        id: `N_${Date.now()}`,
                        text: newNoteText.trim(),
                        createdAt: new Date().toISOString(),
                        authorName: currentUser?.name || 'Operador',
                      };
                      await onSaveCustomer({
                        ...customer,
                        notesHistory: [entry, ...(customer.notesHistory || [])],
                        updatedAt: new Date().toISOString(),
                      });
                      setNewNoteText('');
                    }}
                    className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                  >
                    Adicionar
                  </button>
                </div>

                {(!customer.notesHistory || customer.notesHistory.length === 0) ? (
                  <p className="text-xs text-slate-500 text-center py-4">Nenhum registro no diário ainda.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {customer.notesHistory.map((note) => (
                      <div key={note.id} className="py-3 flex items-start justify-between gap-3">
                        <div>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {formatDateTime(note.createdAt)}
                            {note.authorName ? ` · ${note.authorName}` : ''}
                          </p>
                          <p className="text-sm text-slate-800 mt-0.5 whitespace-pre-wrap">{note.text}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await onSaveCustomer({
                              ...customer,
                              notesHistory: (customer.notesHistory || []).filter((n) => n.id !== note.id),
                              updatedAt: new Date().toISOString(),
                            });
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                          title="Excluir nota"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
