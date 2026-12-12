import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Cake,
  Clock,
  CreditCard,
  DollarSign,
  Edit,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
  KeyRound,
} from 'lucide-react';
import {
  AppSettings,
  Customer,
  Sale,
  ServiceOrder,
  Transaction,
  User,
} from '../types';
import { formatCurrency, getWhatsAppDirectUrl } from '../utils';
import { OnlineDB } from '../utils/api';
import {
  calculateCustomerCreditScore,
  CustomerCreditScoreResult,
  CustomerMetrics,
  digitsOnly,
  formatStructuredAddress,
  getCustomerMetrics,
  normalizeText,
} from '../utils/customerCredit';
import { CustomerBroadcastModal } from './CustomerBroadcastModal';
import { CustomerAdvancedModal } from './customers/CustomerAdvancedModal';
import { CustomerFormModal } from './customers/CustomerFormModal';
import { CustomerProfileModal } from './customers/CustomerProfileModal';
import { CustomerScoreInline, getScoreBandPalette } from './customers/CustomerScoreGauge';

interface Props {
  customers: Customer[];
  onSaveCustomer: (customer: Customer) => Promise<void>;
  onSaveCustomers: (customers: Customer[]) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onUpdateSettings?: (settings: AppSettings) => Promise<void>;
  orders: ServiceOrder[];
  sales?: Sale[];
  transactions?: Transaction[];
  onAddTransaction?: (tx: Transaction) => Promise<void>;
  settings: AppSettings;
  currentUser: User | null;
  tenantId: string;
  onNavigateToNewOS: (customer: Customer) => void;
  onViewOrder?: (order: ServiceOrder) => void;
}

type FilterMode =
  | 'all'
  | 'high_score'
  | 'risk'
  | 'credit_open'
  | 'pending_os'
  | 'recurring'
  | 'birthdays';

type SortMode =
  | 'recent'
  | 'score_desc'
  | 'score_asc'
  | 'alphabetical'
  | 'revenue'
  | 'debt_desc'
  | 'orders_count';

export const CustomersTab: React.FC<Props> = ({
  customers,
  onSaveCustomer,
  onSaveCustomers,
  onDeleteCustomer,
  onUpdateSettings,
  orders,
  sales = [],
  transactions = [],
  onAddTransaction,
  settings,
  currentUser,
  tenantId,
  onNavigateToNewOS,
  onViewOrder,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('');
  const [sortMode, setSortMode] = useState<SortMode>('recent');

  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    const saved = settings.customersLayout || localStorage.getItem('customers_layout') || 'list';
    return saved === 'list' ? 'list' : 'grid';
  });

  const [hideValues, setHideValues] = useState<boolean>(
    () => settings.hideCustomerValues ?? localStorage.getItem('hide_customer_values') === 'true'
  );

  // Modais
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null);
  const [deleteAuthPassword, setDeleteAuthPassword] = useState('');
  const [deleteAuthError, setDeleteAuthError] = useState(false);
  const [isVerifyingDelete, setIsVerifyingDelete] = useState(false);
  const [isAdvancedModalOpen, setIsAdvancedModalOpen] = useState(false);
  const [broadcastCustomer, setBroadcastCustomer] = useState<{
    customer: Customer;
    order?: ServiceOrder;
  } | null>(null);

  const handleToggleHideValues = async () => {
    const next = !hideValues;
    setHideValues(next);
    try {
      localStorage.setItem('hide_customer_values', String(next));
    } catch {}
    if (onUpdateSettings) {
      try {
        await onUpdateSettings({ ...settings, hideCustomerValues: next });
      } catch {}
    }
  };

  const handleChangeViewMode = async (mode: 'list' | 'grid') => {
    setViewMode(mode);
    const mappedLayout = mode === 'list' ? 'list' : 'medium';
    try {
      localStorage.setItem('customers_layout', mappedLayout);
    } catch {}
    if (onUpdateSettings) {
      try {
        await onUpdateSettings({ ...settings, customersLayout: mappedLayout });
      } catch {}
    }
  };

  const renderMoney = (val: number) => (hideValues ? 'R$ •••••' : formatCurrency(val));

  // Auto-backfill de clientes encontrados nas Ordens de Serviço
  const unimportedCustomersFromOrders = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; address: string; count: number }>();

    orders.forEach((o) => {
      if (o.isDeleted || !o.customerName?.trim()) return;
      const cleanName = o.customerName.trim();
      const cleanPhone = o.phoneNumber?.trim() || '';
      const key = digitsOnly(cleanPhone) || cleanName.toLowerCase();

      const alreadyRegistered = customers.some((c) => {
        if (c.isDeleted) return false;
        if (normalizeText(c.name) === normalizeText(cleanName)) return true;
        if (digitsOnly(c.phoneNumber) && digitsOnly(c.phoneNumber) === digitsOnly(cleanPhone)) return true;
        return false;
      });

      if (!alreadyRegistered) {
        if (!map.has(key)) {
          map.set(key, { name: cleanName, phone: cleanPhone, address: o.address || '', count: 1 });
        } else {
          map.get(key)!.count += 1;
        }
      }
    });

    return Array.from(map.values());
  }, [orders, customers]);

  const autoSyncedRef = useRef(false);
  useEffect(() => {
    if (unimportedCustomersFromOrders.length > 0 && !autoSyncedRef.current) {
      autoSyncedRef.current = true;
      const newCusts: Customer[] = unimportedCustomersFromOrders.map((item, idx) => ({
        id: 'C_' + (Date.now() + idx) + '_' + Math.random().toString(36).substring(2, 6).toUpperCase(),
        tenantId,
        name: item.name,
        phoneNumber: item.phone,
        address: item.address,
        origin: 'Ordem de Serviço',
        notes: `Cliente sincronizado automaticamente via histórico de ${item.count} O.S.`,
        notesHistory: [],
        creditLedger: [],
        createdAt: new Date().toISOString(),
      }));
      onSaveCustomers([...newCusts, ...customers]);
    }
  }, [unimportedCustomersFromOrders.length, tenantId]);

  const handleManualSyncOrders = async () => {
    if (unimportedCustomersFromOrders.length === 0) return;
    const newCusts: Customer[] = unimportedCustomersFromOrders.map((item, idx) => ({
      id: 'C_' + (Date.now() + idx) + '_' + Math.random().toString(36).substring(2, 6).toUpperCase(),
      tenantId,
      name: item.name,
      phoneNumber: item.phone,
      address: item.address,
      origin: 'Ordem de Serviço',
      notes: `Cliente sincronizado via histórico de ${item.count} O.S.`,
      notesHistory: [],
      creditLedger: [],
      createdAt: new Date().toISOString(),
    }));
    await onSaveCustomers([...newCusts, ...customers]);
  };

  // Enriquecimento com métricas + Score estilo Serasa
  const enrichedCustomers = useMemo(() => {
    return customers
      .filter((c) => !c.isDeleted)
      .map((customer) => {
        const metrics = getCustomerMetrics(customer, orders, sales, transactions);
        const score = calculateCustomerCreditScore(customer, metrics);
        return { customer, metrics, score };
      });
  }, [customers, orders, sales, transactions]);

  const allAvailableTags = useMemo(() => {
    const set = new Set<string>();
    enrichedCustomers.forEach(({ customer }) => {
      (customer.tags || []).forEach((t) => set.add(t));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [enrichedCustomers]);

  const currentMonth = new Date().getMonth() + 1;

  // KPIs globais
  const globalKpis = useMemo(() => {
    const count = enrichedCustomers.length;
    let totalScore = 0;
    let highScoreCount = 0;
    let openCreditTotal = 0;
    let overdueClientsCount = 0;
    let totalRevenue = 0;
    let activeOsCount = 0;
    let recurringCount = 0;

    enrichedCustomers.forEach(({ metrics, score }) => {
      totalScore += score.score;
      if (score.score >= 600 && score.band !== 'bloqueado') highScoreCount++;
      openCreditTotal += metrics.openDebtAmount;
      if (metrics.overdueCount > 0) overdueClientsCount++;
      totalRevenue += metrics.totalPaid;
      if (metrics.hasActiveOS) activeOsCount++;
      if (metrics.totalOrders + metrics.totalSalesCount > 1) recurringCount++;
    });

    return {
      count,
      avgScore: count > 0 ? Math.round(totalScore / count) : 0,
      highScoreCount,
      openCreditTotal,
      overdueClientsCount,
      totalRevenue,
      activeOsCount,
      recurringCount,
    };
  }, [enrichedCustomers]);

  // Filtragem e ordenação
  const filteredRows = useMemo(() => {
    return enrichedCustomers
      .filter(({ customer, metrics, score }) => {
        if (selectedTagFilter && !(customer.tags || []).includes(selectedTagFilter)) {
          return false;
        }

        if (filterMode === 'high_score' && (score.score < 600 || score.band === 'bloqueado')) return false;
        if (filterMode === 'risk' && score.score >= 600 && score.band !== 'bloqueado' && metrics.overdueCount === 0) return false;
        if (filterMode === 'credit_open' && metrics.openDebtAmount <= 0) return false;
        if (filterMode === 'pending_os' && !metrics.hasActiveOS) return false;
        if (filterMode === 'recurring' && metrics.totalOrders + metrics.totalSalesCount <= 1) return false;
        if (filterMode === 'birthdays') {
          if (!customer.birthDate) return false;
          const parts = customer.birthDate.split('-');
          if (parts.length !== 3 || parseInt(parts[1], 10) !== currentMonth) return false;
        }

        if (searchTerm.trim()) {
          const raw = searchTerm.trim();
          const norm = normalizeText(raw);
          const digits = digitsOnly(raw);
          const fullAddr = formatStructuredAddress(customer.addressDetails, customer.address);

          const haystacks = [
            customer.name,
            customer.phoneNumber,
            customer.secondaryPhone,
            customer.document,
            customer.email,
            fullAddr,
            customer.addressDetails?.cep,
            customer.addressDetails?.city,
            customer.addressDetails?.neighborhood,
            customer.notes,
            ...(customer.tags || []),
          ]
            .filter(Boolean)
            .map((v) => normalizeText(String(v)));

          const ordersHit = metrics.custOrders.some((o) =>
            [o.id, o.deviceBrand, o.deviceModel, o.defect].some((v) =>
              normalizeText(v).includes(norm)
            )
          );

          const digitsHit =
            digits.length > 0 &&
            [customer.phoneNumber, customer.secondaryPhone, customer.document, customer.addressDetails?.cep]
              .some((v) => digitsOnly(v).includes(digits));

          const tokens = norm.split(/\s+/).filter(Boolean);
          const textHit = tokens.every(
            (tk) => haystacks.some((h) => h.includes(tk)) || (digitsOnly(tk).length > 0 && digitsHit)
          );

          if (!textHit && !ordersHit && !digitsHit) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortMode === 'score_desc') return b.score.score - a.score.score;
        if (sortMode === 'score_asc') return a.score.score - b.score.score;
        if (sortMode === 'alphabetical') return a.customer.name.localeCompare(b.customer.name, 'pt-BR');
        if (sortMode === 'revenue') return b.metrics.totalPaid - a.metrics.totalPaid;
        if (sortMode === 'debt_desc') return b.metrics.openDebtAmount - a.metrics.openDebtAmount;
        if (sortMode === 'orders_count') {
          return (
            b.metrics.totalOrders +
            b.metrics.totalSalesCount -
            (a.metrics.totalOrders + a.metrics.totalSalesCount)
          );
        }
        return (
          new Date(b.customer.createdAt || 0).getTime() -
          new Date(a.customer.createdAt || 0).getTime()
        );
      });
  }, [enrichedCustomers, searchTerm, filterMode, selectedTagFilter, sortMode, currentMonth]);

  const selectedProfileCustomer = useMemo(
    () => (selectedProfileId ? customers.find((c) => c.id === selectedProfileId) || null : null),
    [selectedProfileId, customers]
  );

  const getInitials = (name: string) => {
    const parts = (name || 'CL').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Cabeçalho da Área de Trabalho */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
            Clientes e Crédito na Loja
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Ficha cadastral completa, endereço com CEP, crediário próprio e score de confiança
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
          {unimportedCustomersFromOrders.length > 0 && (
            <button
              type="button"
              onClick={handleManualSyncOrders}
              className="px-3.5 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap min-h-[42px]"
            >
              <RefreshCw size={15} />
              <span>Sincronizar O.S. ({unimportedCustomersFromOrders.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsAdvancedModalOpen(true)}
            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap min-h-[42px]"
          >
            <SlidersHorizontal size={15} />
            <span>Opções Avançadas</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingCustomer(null);
              setIsFormModalOpen(true);
            }}
            className="flex-1 sm:flex-none px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs transition-colors whitespace-nowrap min-h-[42px]"
          >
            <UserPlus size={16} />
            <span>Novo Cliente</span>
          </button>
        </div>
      </div>

      {/* Faixa de Métricas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Base de Clientes</p>
          <p className="text-2xl font-semibold text-slate-900 tabular-nums mt-1">
            {globalKpis.count}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {globalKpis.recurringCount} recorrente(s) · {globalKpis.activeOsCount} com O.S. aberta
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Score Médio da Loja</p>
            <ShieldCheck size={15} className="text-blue-600" />
          </div>
          <p className="text-2xl font-semibold text-slate-900 tabular-nums mt-1">
            {globalKpis.avgScore}
            <span className="text-xs font-normal text-slate-400"> / 1000</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {globalKpis.highScoreCount} cliente(s) com crédito Bom/VIP
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Crediário a Receber</p>
            <CreditCard size={15} className="text-amber-600" />
          </div>
          <p
            className={`text-2xl font-semibold tabular-nums mt-1 ${
              globalKpis.overdueClientsCount > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {renderMoney(globalKpis.openCreditTotal)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {globalKpis.overdueClientsCount > 0
              ? `${globalKpis.overdueClientsCount} cliente(s) com parcela vencida`
              : 'Sem parcelas em atraso'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Faturamento Vinculado</p>
            <button
              type="button"
              onClick={handleToggleHideValues}
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              title={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
            >
              {hideValues ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          <p className="text-2xl font-semibold text-emerald-700 tabular-nums mt-1">
            {renderMoney(globalKpis.totalRevenue)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Soma de O.S. concluídas e vendas PDV
          </p>
        </div>
      </div>

      {/* Barra de Busca, Ordenação e Filtros */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between">
          <div className="relative flex-1">
            <Search
              size={17}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nome, telefone, CPF/CNPJ, CEP, cidade, tag ou aparelho..."
              className="w-full pl-10 pr-20 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 outline-none min-h-[42px]"
            />
            {searchTerm && (
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                <span className="text-xs font-medium text-blue-700 tabular-nums">
                  {filteredRows.length}
                </span>
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                  aria-label="Limpar busca"
                >
                  <X size={15} />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="flex-1 sm:flex-none px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 outline-none focus:border-blue-500 min-h-[42px]"
              aria-label="Ordenação"
            >
              <option value="recent">Ordenar: Mais Recentes</option>
              <option value="score_desc">Ordenar: Maior Score (Serasa)</option>
              <option value="score_asc">Ordenar: Menor Score</option>
              <option value="debt_desc">Ordenar: Maior Saldo em Aberto</option>
              <option value="revenue">Ordenar: Maior Faturamento</option>
              <option value="orders_count">Ordenar: Mais Atendimentos</option>
              <option value="alphabetical">Ordenar: Nome (A–Z)</option>
            </select>

            <div className="flex items-center p-1 bg-slate-100 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => handleChangeViewMode('list')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List size={14} />
                <span>Lista</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeViewMode('grid')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  viewMode === 'grid'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid size={14} />
                <span>Grade</span>
              </button>
            </div>
          </div>
        </div>

        {/* Segmentadores de Status */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[
            { id: 'all', label: `Todos (${enrichedCustomers.length})`, icon: Users },
            { id: 'high_score', label: 'Score Bom / VIP (600+)', icon: ShieldCheck },
            { id: 'risk', label: 'Atenção / Restrito', icon: AlertCircle },
            { id: 'credit_open', label: 'Crediário Aberto', icon: CreditCard },
            { id: 'pending_os', label: 'O.S. na Bancada', icon: Clock },
            { id: 'recurring', label: 'Recorrentes', icon: Sparkles },
            { id: 'birthdays', label: 'Aniversariantes do Mês', icon: Cake },
          ].map((item) => {
            const Icon = item.icon;
            const active = filterMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterMode(item.id as FilterMode)}
                className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors min-h-[38px] ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon size={13} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {allAvailableTags.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-100">
            <span className="text-[11px] font-medium text-slate-400">Etiquetas:</span>
            {selectedTagFilter && (
              <button
                type="button"
                onClick={() => setSelectedTagFilter('')}
                className="text-[11px] font-medium text-blue-600 hover:underline"
              >
                Todas
              </button>
            )}
            {allAvailableTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTagFilter(selectedTagFilter === tag ? '' : tag)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  selectedTagFilter === tag
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Listagem Principal */}
      {filteredRows.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 sm:p-14 text-center">
          <Users size={36} className="mx-auto text-slate-300 mb-3" />
          <h3 className="text-base font-semibold text-slate-900">Nenhum cliente encontrado</h3>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto mt-1 mb-5">
            {searchTerm || filterMode !== 'all' || selectedTagFilter
              ? 'Ajuste os termos da busca ou limpe os filtros ativos.'
              : 'Cadastre clientes para acompanhar endereço, crediário próprio e score interno na loja.'}
          </p>
          {searchTerm || filterMode !== 'all' || selectedTagFilter ? (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setFilterMode('all');
                setSelectedTagFilter('');
              }}
              className="px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-semibold"
            >
              Limpar Filtros
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setIsFormModalOpen(true);
              }}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <UserPlus size={15} />
              <span>Cadastrar Primeiro Cliente</span>
            </button>
          )}
        </div>
      ) : viewMode === 'list' ? (
        /* ==================== VISUALIZAÇÃO TABELA / LISTA RESPONSIVA ==================== */
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Cabeçalho da tabela no Desktop */}
          <div className="hidden lg:grid lg:grid-cols-12 gap-4 px-5 py-3 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            <div className="col-span-3">Cliente</div>
            <div className="col-span-3">Contato & Endereço</div>
            <div className="col-span-2">Score Crédito</div>
            <div className="col-span-2">Crediário / Gasto</div>
            <div className="col-span-2 text-right">Ações</div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredRows.map(({ customer, metrics, score }) => {
              const fullAddress = formatStructuredAddress(customer.addressDetails, customer.address);
              const palette = getScoreBandPalette(score.band);

              return (
                <div
                  key={customer.id}
                  className="p-4 sm:px-5 sm:py-3.5 hover:bg-slate-50/80 transition-colors grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-start lg:items-center"
                >
                  {/* Coluna 1: Identidade */}
                  <div className="lg:col-span-3 flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedProfileId(customer.id)}
                      className="w-10 h-10 rounded-xl bg-slate-900 text-white font-semibold text-xs flex items-center justify-center shrink-0 hover:bg-blue-600 transition-colors"
                    >
                      {getInitials(customer.name)}
                    </button>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setSelectedProfileId(customer.id)}
                        className="text-sm font-semibold text-slate-900 hover:text-blue-600 truncate block text-left w-full"
                      >
                        {customer.name}
                      </button>
                      <div className="text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                        {customer.document || 'Sem CPF/CNPJ'}
                        {customer.tags && customer.tags.length > 0 && ` · ${customer.tags.slice(0, 2).join(', ')}`}
                        {metrics.hasActiveOS && ` · O.S. #${metrics.activeOS?.id}`}
                      </div>
                    </div>
                  </div>

                  {/* Coluna 2: Contato & Endereço */}
                  <div className="lg:col-span-3 min-w-0 space-y-0.5 text-xs">
                    <div className="font-medium text-slate-800 tabular-nums truncate">
                      {customer.phoneNumber || 'Sem telefone'}
                      {customer.secondaryPhone ? ` · ${customer.secondaryPhone}` : ''}
                    </div>
                    <div className="text-slate-500 truncate flex items-center gap-1">
                      <MapPin size={12} className="shrink-0 text-slate-400" />
                      <span className="truncate">{fullAddress || 'Endereço não cadastrado'}</span>
                    </div>
                  </div>

                  {/* Coluna 3: Score Serasa */}
                  <div className="lg:col-span-2">
                    <CustomerScoreInline result={score} compact />
                  </div>

                  {/* Coluna 4: Crediário & Histórico */}
                  <div className="lg:col-span-2 flex lg:flex-col justify-between gap-1 text-xs tabular-nums">
                    <div>
                      <span className="text-slate-500">Aberto: </span>
                      <span
                        className={`font-semibold ${
                          metrics.overdueAmount > 0
                            ? 'text-red-600'
                            : metrics.openDebtAmount > 0
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {renderMoney(metrics.openDebtAmount)}
                      </span>
                      {score.creditLimit > 0 && (
                        <span className="text-slate-400"> / {renderMoney(score.creditLimit)}</span>
                      )}
                    </div>
                    <div className="text-slate-500">
                      {metrics.totalOrders} O.S. · Pago{' '}
                      <span className="font-semibold text-emerald-700">
                        {renderMoney(metrics.totalPaid)}
                      </span>
                    </div>
                  </div>

                  {/* Coluna 5: Ações */}
                  <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-1.5 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                    <div className="flex items-center gap-1">
                      {customer.phoneNumber && (
                        <button
                          type="button"
                          onClick={() =>
                            setBroadcastCustomer({
                              customer,
                              order: metrics.activeOS || metrics.custOrders[0],
                            })
                          }
                          className="w-9 h-9 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 flex items-center justify-center transition-colors"
                          title="Enviar WhatsApp"
                        >
                          <MessageSquare size={15} />
                        </button>
                      )}
                      {customer.phoneNumber && (
                        <a
                          href={`tel:${digitsOnly(customer.phoneNumber)}`}
                          className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors"
                          title="Ligar"
                        >
                          <Phone size={15} />
                        </a>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedProfileId(customer.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px] ${palette.softBg} ${palette.text} hover:opacity-90`}
                      >
                        Ver Ficha
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCustomer(customer);
                          setIsFormModalOpen(true);
                        }}
                        className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
                        title="Editar"
                      >
                        <Edit size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomerToDelete(customer)}
                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                        title="Excluir"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ==================== VISUALIZAÇÃO GRADE RESPONSIVA ==================== */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredRows.map(({ customer, metrics, score }) => {
            const fullAddress = formatStructuredAddress(customer.addressDetails, customer.address);
            const palette = getScoreBandPalette(score.band);

            return (
              <div
                key={customer.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedProfileId(customer.id)}
                        className="w-11 h-11 rounded-xl bg-slate-900 text-white font-semibold text-sm flex items-center justify-center shrink-0 hover:bg-blue-600 transition-colors"
                      >
                        {getInitials(customer.name)}
                      </button>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedProfileId(customer.id)}
                          className="text-sm font-semibold text-slate-900 hover:text-blue-600 truncate block text-left w-full"
                        >
                          {customer.name}
                        </button>
                        <p className="text-xs text-slate-500 truncate tabular-nums">
                          {customer.phoneNumber || 'Sem telefone'}
                          {customer.document ? ` · ${customer.document}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {customer.phoneNumber && (
                        <button
                          type="button"
                          onClick={() =>
                            setBroadcastCustomer({
                              customer,
                              order: metrics.activeOS || metrics.custOrders[0],
                            })
                          }
                          className="w-8 h-8 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 flex items-center justify-center"
                          title="WhatsApp"
                        >
                          <MessageSquare size={14} />
                        </button>
                      )}
                      {customer.phoneNumber && (
                        <a
                          href={`tel:${digitsOnly(customer.phoneNumber)}`}
                          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center"
                          title="Ligar"
                        >
                          <Phone size={14} />
                        </a>
                      )}
                    </div>
                  </div>

                  {fullAddress && (
                    <p className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                      <MapPin size={13} className="shrink-0 text-slate-400" />
                      <span className="truncate">{fullAddress}</span>
                    </p>
                  )}

                  {/* Score Serasa Inline */}
                  <div className="pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span>Score de Crédito na Loja</span>
                      {score.creditLimit > 0 && (
                        <span className="tabular-nums">Limite {renderMoney(score.creditLimit)}</span>
                      )}
                    </div>
                    <CustomerScoreInline result={score} />
                  </div>

                  {/* Métricas Limpas */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs tabular-nums">
                    <div>
                      <p className="text-[11px] text-slate-400">O.S. / Vendas</p>
                      <p className="font-semibold text-slate-800">
                        {metrics.totalOrders + metrics.totalSalesCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">Em Aberto</p>
                      <p
                        className={`font-semibold ${
                          metrics.overdueAmount > 0
                            ? 'text-red-600'
                            : metrics.openDebtAmount > 0
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {renderMoney(metrics.openDebtAmount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">Total Pago</p>
                      <p className="font-semibold text-emerald-700">
                        {renderMoney(metrics.totalPaid)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Ações do Card */}
                <div className="pt-3 border-t border-slate-100 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedProfileId(customer.id)}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors min-h-[40px] ${palette.softBg} ${palette.text}`}
                  >
                    <ShieldCheck size={14} />
                    <span>Perfil & Score</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateToNewOS(customer)}
                    className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold flex items-center gap-1 min-h-[40px] whitespace-nowrap"
                  >
                    <Plus size={14} />
                    <span>O.S.</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCustomer(customer);
                      setIsFormModalOpen(true);
                    }}
                    className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl min-h-[40px] min-w-[40px] flex items-center justify-center"
                    title="Editar"
                  >
                    <Edit size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerToDelete(customer)}
                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl min-h-[40px] min-w-[40px] flex items-center justify-center"
                    title="Excluir"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Perfil Completo + Score Serasa */}
      <CustomerProfileModal
        customer={selectedProfileCustomer}
        orders={orders}
        sales={sales}
        transactions={transactions}
        settings={settings}
        currentUser={currentUser}
        hideValues={hideValues}
        onClose={() => setSelectedProfileId(null)}
        onSaveCustomer={onSaveCustomer}
        onAddTransaction={onAddTransaction}
        onNavigateToNewOS={onNavigateToNewOS}
        onViewOrder={onViewOrder}
        onOpenBroadcast={(cust, order) =>
          setBroadcastCustomer({ customer: cust, order })
        }
        onOpenEditModal={(cust) => {
          setEditingCustomer(cust);
          setIsFormModalOpen(true);
        }}
      />

      {/* Modal Criar / Editar Cliente */}
      <CustomerFormModal
        isOpen={isFormModalOpen}
        editingCustomer={editingCustomer}
        tenantId={tenantId}
        onClose={() => setIsFormModalOpen(false)}
        onSave={onSaveCustomer}
      />

      {/* Modal Ferramentas Avançadas */}
      <CustomerAdvancedModal
        isOpen={isAdvancedModalOpen}
        onClose={() => setIsAdvancedModalOpen(false)}
        customers={customers}
        enrichedRows={filteredRows}
        tenantId={tenantId}
        settings={settings}
        onSaveCustomers={onSaveCustomers}
        onDeleteCustomer={onDeleteCustomer}
      />

      {/* Modal de Confirmação de Exclusão com Senha (ADM ou Fiscal de Vendas) */}
      {customerToDelete && (
        <div className="fixed inset-0 bg-slate-950/75 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-xl flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Excluir Cliente?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Tem certeza que deseja remover <strong>{customerToDelete.name}</strong>? As Ordens
                de Serviço existentes permanecerão salvas. Digite a senha do ADM ou Fiscal de Vendas.
              </p>
            </div>
            <div className={`flex items-center gap-2 bg-slate-50 border rounded-xl px-3 py-2.5 ${deleteAuthError ? 'border-red-500 bg-red-50' : 'border-slate-200'}`}>
              <KeyRound size={15} className="text-slate-400 shrink-0" />
              <input
                type="password"
                autoFocus
                value={deleteAuthPassword}
                onChange={(e) => setDeleteAuthPassword(e.target.value)}
                placeholder="Senha do ADM ou Fiscal"
                className="bg-transparent w-full text-xs font-semibold text-slate-800 outline-none text-center"
              />
            </div>
            {deleteAuthError && (
              <p className="text-[11px] font-semibold text-red-600">Senha do ADM ou Fiscal incorreta!</p>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setCustomerToDelete(null);
                  setDeleteAuthPassword('');
                  setDeleteAuthError(false);
                }}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isVerifyingDelete || !deleteAuthPassword.trim()}
                onClick={async () => {
                  if (!deleteAuthPassword.trim()) return;
                  setIsVerifyingDelete(true);
                  setDeleteAuthError(false);
                  try {
                    const auth = await OnlineDB.verifySupervisorOrAdminPassword(tenantId, deleteAuthPassword, settings);
                    if (auth.success) {
                      const id = customerToDelete.id;
                      await onDeleteCustomer(id);
                      setCustomerToDelete(null);
                      setDeleteAuthPassword('');
                      if (selectedProfileId === id) setSelectedProfileId(null);
                    } else {
                      setDeleteAuthError(true);
                      setTimeout(() => setDeleteAuthError(false), 2000);
                    }
                  } catch {
                    setDeleteAuthError(true);
                    setTimeout(() => setDeleteAuthError(false), 2000);
                  } finally {
                    setIsVerifyingDelete(false);
                  }
                }}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isVerifyingDelete ? <Loader2 className="animate-spin" size={14} /> : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal WhatsApp 1-Clique */}
      {broadcastCustomer && (
        <CustomerBroadcastModal
          isOpen={!!broadcastCustomer}
          onClose={() => setBroadcastCustomer(null)}
          customer={broadcastCustomer.customer}
          order={broadcastCustomer.order}
          settings={settings}
        />
      )}
    </div>
  );
};

export default CustomersTab;
