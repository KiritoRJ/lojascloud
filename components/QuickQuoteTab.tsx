import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  History,
  Image as ImageIcon,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import { AppSettings, Customer, ServiceOrder, User } from '../types';
import {
  OsCatalogDevice,
  OsCatalogHistoryItem,
  OsCatalogServiceGroup,
  QuickQuoteClientPayload,
  QuickQuoteWarrantyConfig,
} from '../types/quickQuote';
import { formatCurrency } from '../utils';
import {
  DEFAULT_QUICK_QUOTE_WARRANTY,
  buildQuickQuoteCatalogFromOrders,
  loadTenantWarrantyConfig,
  readOnlyCanViewInternalPartCost,
  readOnlyFetchTenantOrders,
  saveTenantWarrantyConfig,
} from '../utils/quickQuoteCatalog';
import {
  GeneratedQuickQuotePng,
  generateQuickQuotePng,
  shareQuickQuotePng,
  triggerQuickQuoteDownload,
} from '../utils/quickQuoteImageGenerator';

interface QuickQuoteTabProps {
  orders: ServiceOrder[];
  customers?: Customer[];
  settings: AppSettings;
  currentUser: User | null;
  tenantId: string;
  enabledFeatures?: Record<string, any>;
  onBack?: () => void;
}

const COMMON_SERVICE_CHIPS = [
  'Troca de Tela',
  'Troca de Bateria',
  'Troca de Conector',
  'Reparo de Placa',
  'Limpeza e Desoxidação',
];

const PART_TYPE_CHIPS = [
  'Tela Não Original Samsung',
  'Original Nacional',
  'OLED / AMOLED',
  'Incell',
  'Original Retirada',
  'Primeira Linha',
];

const PAYMENT_CHIPS = ['À vista', 'PIX', 'Cartão até 3x', 'Dinheiro'];

function formatPhoneMask(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function formatPriceInputString(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return value.toFixed(2).replace('.', ',');
}

function parsePriceInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export const QuickQuoteTab: React.FC<QuickQuoteTabProps> = ({
  orders,
  customers = [],
  settings,
  currentUser,
  tenantId,
  enabledFeatures,
  onBack,
}) => {
  // Dados somente leitura carregados sob demanda
  const [extraCloudOrders, setExtraCloudOrders] = useState<ServiceOrder[] | null>(null);
  const [isSyncingHistory, setIsSyncingHistory] = useState(false);

  // Permissão estritamente interna para visualização de custo de peça (nunca vai ao cliente)
  const [canViewInternalCost, setCanViewInternalCost] = useState<boolean>(
    currentUser?.role === 'admin' || currentUser?.role === 'super'
  );

  // Seleção rápida de modelo & serviço do catálogo de O.S.
  const [selectedDeviceKey, setSelectedDeviceKey] = useState<string | null>(null);
  const [selectedServiceKey, setSelectedServiceKey] = useState<string | null>(null);
  const [selectedHistoryOrderId, setSelectedHistoryOrderId] = useState<string | null>(null);
  const [showDeviceDropdown, setShowDeviceDropdown] = useState(false);
  const [showAllHistoryRows, setShowAllHistoryRows] = useState(false);

  // Campos comerciais diretos (tudo editável em uma única tela)
  const [deviceModel, setDeviceModel] = useState('');
  const [serviceTitle, setServiceTitle] = useState('Troca de Tela');
  const [partType, setPartType] = useState('');
  const [finalPriceText, setFinalPriceText] = useState('');
  const [paymentCondition, setPaymentCondition] = useState('À vista');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [useStoreLogo, setUseStoreLogo] = useState(false);

  // Personalização rápida de garantia (drawer discreto, fechado por padrão)
  const [warrantyConfig, setWarrantyConfig] = useState<QuickQuoteWarrantyConfig>(() =>
    loadTenantWarrantyConfig(tenantId)
  );
  const [isWarrantyModalOpen, setIsWarrantyModalOpen] = useState(false);
  const [coveredDraft, setCoveredDraft] = useState('');
  const [excludedDraft, setExcludedDraft] = useState('');
  const [headerServicesDraft, setHeaderServicesDraft] = useState('');

  // Arte PNG gerada localmente + feedback de compartilhamento
  const [generatedPng, setGeneratedPng] = useState<GeneratedQuickQuotePng | null>(null);
  const [isGeneratingPng, setIsGeneratingPng] = useState(false);
  const [pngError, setPngError] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
    waUrl?: string;
  } | null>(null);

  const previewSectionRef = useRef<HTMLDivElement | null>(null);
  const generationRequestIdRef = useRef(0);

  useEffect(() => {
    const loaded = loadTenantWarrantyConfig(tenantId);
    setWarrantyConfig(loaded);
    setCoveredDraft(loaded.coveredItems.join('\n'));
    setExcludedDraft(loaded.excludedItems.join('\n'));
    setHeaderServicesDraft(loaded.headerServices.join('\n'));
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    const hideFinancialReports = Boolean(enabledFeatures?.hideFinancialReports);
    if (hideFinancialReports && currentUser?.role !== 'admin' && currentUser?.role !== 'super') {
      setCanViewInternalCost(false);
      return;
    }

    readOnlyCanViewInternalPartCost(
      tenantId,
      currentUser?.role,
      currentUser?.id,
      currentUser?.name
    ).then((allowed) => {
      if (active) setCanViewInternalCost(allowed);
    });

    return () => {
      active = false;
    };
  }, [tenantId, currentUser?.role, currentUser?.id, currentUser?.name, enabledFeatures?.hideFinancialReports]);

  useEffect(() => {
    let active = true;
    if (orders.length === 0 && tenantId) {
      readOnlyFetchTenantOrders(tenantId, false).then((fetched) => {
        if (active && fetched.length > 0) {
          setExtraCloudOrders(fetched);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [orders.length, tenantId]);

  const handleRefreshReadOnlyHistory = async () => {
    if (!tenantId || isSyncingHistory) return;
    setIsSyncingHistory(true);
    try {
      const fetched = await readOnlyFetchTenantOrders(tenantId, true);
      if (fetched.length > 0) {
        setExtraCloudOrders(fetched);
      }
    } finally {
      setIsSyncingHistory(false);
    }
  };

  // Consolidação em modo 100% somente leitura
  const effectiveReadOnlyOrders = useMemo(() => {
    if (!extraCloudOrders || extraCloudOrders.length === 0) return orders;
    const seen = new Set<string>();
    const combined: ServiceOrder[] = [];
    for (const o of orders) {
      if (o?.id && !seen.has(o.id)) {
        seen.add(o.id);
        combined.push(o);
      }
    }
    for (const o of extraCloudOrders) {
      if (o?.id && !seen.has(o.id)) {
        seen.add(o.id);
        combined.push(o);
      }
    }
    return combined;
  }, [orders, extraCloudOrders]);

  const catalogDevices: OsCatalogDevice[] = useMemo(
    () => buildQuickQuoteCatalogFromOrders(effectiveReadOnlyOrders),
    [effectiveReadOnlyOrders]
  );

  // Top 6 modelos mais recentes/frequentes para 1 clique imediato
  const quickDevices = useMemo(() => catalogDevices.slice(0, 6), [catalogDevices]);

  // Busca instantânea no campo único do aparelho
  const matchingDevices = useMemo(() => {
    const q = deviceModel.trim().toLowerCase();
    if (!q) return catalogDevices.slice(0, 8);
    const terms = q.split(/\s+/).filter(Boolean);
    return catalogDevices
      .filter((dev) => {
        const hay = `${dev.displayName} ${dev.brand} ${dev.model}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 8);
  }, [catalogDevices, deviceModel]);

  const selectedDevice: OsCatalogDevice | null = useMemo(
    () => catalogDevices.find((d) => d.deviceKey === selectedDeviceKey) || null,
    [catalogDevices, selectedDeviceKey]
  );

  const selectedServiceGroup: OsCatalogServiceGroup | null = useMemo(
    () => selectedDevice?.services.find((s) => s.serviceKey === selectedServiceKey) || null,
    [selectedDevice, selectedServiceKey]
  );

  // Busca auxiliar somente leitura nos clientes
  const matchingCustomers = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q || q.length < 2 || customers.length === 0) return [];
    return customers
      .filter((c) => !c.isDeleted && (c.name || '').toLowerCase().includes(q))
      .slice(0, 5);
  }, [customers, customerName]);

  const numericFinalPrice = useMemo(() => parsePriceInput(finalPriceText), [finalPriceText]);

  // Payload estritamente comercial enviado para a arte PNG e compartilhamento
  const clientPayload: QuickQuoteClientPayload = useMemo(
    () => ({
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim() || undefined,
      deviceModel: deviceModel.trim() || 'Samsung Galaxy A52',
      serviceTitle: serviceTitle.trim() || 'Troca de Tela',
      partType: partType.trim(),
      finalPrice: numericFinalPrice,
      paymentCondition: paymentCondition.trim() || 'À vista',
      useStoreLogo: Boolean(useStoreLogo && settings.logoUrl),
      storeName: settings.storeName || 'Ticcell',
      storeTradeName: settings.storeTradeName || settings.storeName || 'Ticcell',
      storePhone: settings.storePhone || '',
      storeLogoUrl: settings.logoUrl || null,
      warranty: warrantyConfig,
    }),
    [
      customerName,
      customerPhone,
      deviceModel,
      serviceTitle,
      partType,
      numericFinalPrice,
      paymentCondition,
      useStoreLogo,
      settings.logoUrl,
      settings.storeName,
      settings.storeTradeName,
      settings.storePhone,
      warrantyConfig,
    ]
  );

  // Atualiza a prévia PNG automaticamente ao vivo conforme o usuário digita ou escolhe opções
  useEffect(() => {
    const reqId = ++generationRequestIdRef.current;
    const timer = setTimeout(async () => {
      setIsGeneratingPng(true);
      setPngError(null);
      try {
        const result = await generateQuickQuotePng(clientPayload);
        if (generationRequestIdRef.current === reqId) {
          setGeneratedPng(result);
        }
      } catch (err: any) {
        if (generationRequestIdRef.current === reqId) {
          setPngError(err?.message || 'Não foi possível renderizar a arte do orçamento.');
        }
      } finally {
        if (generationRequestIdRef.current === reqId) {
          setIsGeneratingPng(false);
        }
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [clientPayload]);

  // Selecionar aparelho já pré-seleciona o serviço principal e o preço mais recente em 1 clique
  const handlePickDevice = (dev: OsCatalogDevice) => {
    setSelectedDeviceKey(dev.deviceKey);
    setDeviceModel(dev.displayName);
    setShowDeviceDropdown(false);
    setShowAllHistoryRows(false);
    setShareFeedback(null);

    const firstSvc = dev.services[0];
    if (firstSvc) {
      handlePickServiceGroup(firstSvc);
    } else {
      setSelectedServiceKey(null);
      setSelectedHistoryOrderId(null);
    }
  };

  // Selecionar serviço preenche imediatamente o último preço e sugestão de peça do histórico
  const handlePickServiceGroup = (svc: OsCatalogServiceGroup) => {
    setSelectedServiceKey(svc.serviceKey);
    setServiceTitle(svc.serviceLabel);
    setShowAllHistoryRows(false);
    setShareFeedback(null);

    const latest = svc.records[0];
    if (latest) {
      setSelectedHistoryOrderId(latest.orderId);
      if (latest.finalPrice > 0) {
        setFinalPriceText(formatPriceInputString(latest.finalPrice));
      }
      setPartType(latest.partTypeSuggestion || '');
      if (latest.paymentMethod && latest.paymentMethod !== 'Não informado') {
        setPaymentCondition(latest.paymentMethod);
      }
    }
  };

  const handlePickHistoryRecord = (rec: OsCatalogHistoryItem) => {
    setSelectedHistoryOrderId(rec.orderId);
    if (rec.finalPrice > 0) {
      setFinalPriceText(formatPriceInputString(rec.finalPrice));
    }
    if (rec.partTypeSuggestion) {
      setPartType(rec.partTypeSuggestion);
    }
    if (rec.paymentMethod && rec.paymentMethod !== 'Não informado') {
      setPaymentCondition(rec.paymentMethod);
    }
    setShareFeedback(null);
  };

  const handleShareWhatsApp = async () => {
    setShareFeedback(null);
    let imageToShare = generatedPng;
    if (!imageToShare) {
      setIsGeneratingPng(true);
      try {
        imageToShare = await generateQuickQuotePng(clientPayload);
        setGeneratedPng(imageToShare);
      } catch (err: any) {
        setShareFeedback({
          type: 'error',
          message: err?.message || 'Não foi possível gerar o PNG para envio.',
        });
        setIsGeneratingPng(false);
        return;
      } finally {
        setIsGeneratingPng(false);
      }
    }

    const res = await shareQuickQuotePng(clientPayload, imageToShare);
    if (res.mode === 'android_bridge') {
      setShareFeedback({
        type: 'success',
        message: 'Imagem PNG enviada para o compartilhamento do dispositivo.',
        waUrl: res.waUrl,
      });
    } else if (res.mode === 'web_share') {
      setShareFeedback({
        type: 'success',
        message: 'Compartilhamento aberto com o PNG pronto para o WhatsApp.',
        waUrl: res.waUrl,
      });
    } else {
      setShareFeedback({
        type: 'info',
        message: res.copiedToClipboard
          ? 'PNG baixado e copiado! Cole (Ctrl+V) ou anexe a imagem no WhatsApp.'
          : 'PNG baixado! Anexe o arquivo salvo na conversa do WhatsApp.',
        waUrl: res.waUrl,
      });
    }
  };

  const handleDownloadPng = async () => {
    let imageToSave = generatedPng;
    if (!imageToSave) {
      setIsGeneratingPng(true);
      try {
        imageToSave = await generateQuickQuotePng(clientPayload);
        setGeneratedPng(imageToSave);
      } finally {
        setIsGeneratingPng(false);
      }
    }
    if (imageToSave) {
      triggerQuickQuoteDownload(imageToSave);
      setShareFeedback({
        type: 'success',
        message: `Imagem salva: ${imageToSave.fileName}`,
      });
    }
  };

  const handleResetAll = () => {
    setSelectedDeviceKey(null);
    setSelectedServiceKey(null);
    setSelectedHistoryOrderId(null);
    setDeviceModel('');
    setServiceTitle('Troca de Tela');
    setPartType('');
    setFinalPriceText('');
    setPaymentCondition('À vista');
    setCustomerName('');
    setCustomerPhone('');
    setShareFeedback(null);
    setShowAllHistoryRows(false);
  };

  const handleSaveWarrantyConfig = () => {
    const parseLines = (raw: string, fallback: string[]) => {
      const items = raw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);
      return items.length > 0 ? items : fallback;
    };

    const days = Math.max(1, Number(warrantyConfig.warrantyDays) || 90);
    const nextConfig: QuickQuoteWarrantyConfig = {
      ...warrantyConfig,
      warrantyDays: days,
      headline: `Garantia de ${days} Dias`,
      coveredItems: parseLines(coveredDraft, DEFAULT_QUICK_QUOTE_WARRANTY.coveredItems),
      excludedItems: parseLines(excludedDraft, DEFAULT_QUICK_QUOTE_WARRANTY.excludedItems),
      headerServices: parseLines(headerServicesDraft, DEFAULT_QUICK_QUOTE_WARRANTY.headerServices).slice(0, 4),
    };
    setWarrantyConfig(nextConfig);
    saveTenantWarrantyConfig(tenantId, nextConfig);
    setIsWarrantyModalOpen(false);
  };

  const handleResetDefaultWarranty = () => {
    setWarrantyConfig(DEFAULT_QUICK_QUOTE_WARRANTY);
    setCoveredDraft(DEFAULT_QUICK_QUOTE_WARRANTY.coveredItems.join('\n'));
    setExcludedDraft(DEFAULT_QUICK_QUOTE_WARRANTY.excludedItems.join('\n'));
    setHeaderServicesDraft(DEFAULT_QUICK_QUOTE_WARRANTY.headerServices.join('\n'));
    saveTenantWarrantyConfig(tenantId, DEFAULT_QUICK_QUOTE_WARRANTY);
  };

  const canExport = Boolean(deviceModel.trim() && serviceTitle.trim() && numericFinalPrice > 0);
  const historyRecords = selectedServiceGroup?.records || [];
  const visibleHistoryRows = showAllHistoryRows ? historyRecords : historyRecords.slice(0, 3);

  return (
    <div className="max-w-6xl mx-auto space-y-4 pb-10">
      {/* Topo limpo e direto — 1 linha em desktop */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar para Ajustes"
              className="mt-0.5 p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              Orçamento Rápido
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Escolha aparelho, confirme o valor e envie a arte pronta no WhatsApp em segundos.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefreshReadOnlyHistory}
            disabled={isSyncingHistory}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingHistory ? 'animate-spin' : ''}`} />
            {isSyncingHistory ? 'Sincronizando...' : 'Atualizar O.S.'}
          </button>

          <button
            type="button"
            onClick={() => setIsWarrantyModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-orange-600" />
            Garantia ({warrantyConfig.warrantyDays}d)
          </button>

          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Limpar
          </button>
        </div>
      </div>

      {/* Layout Express em 1 Tela: Formulário Inteligente à Esquerda + Arte Pronta à Direita */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* COLUNA ESQUERDA — TUDO EM UM ÚNICO FLUXO RÁPIDO */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {/* BLOCO 1: APARELHO */}
          <div className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-orange-600" />
                Aparelho
              </label>
              <span className="text-xs text-slate-500 tabular-nums">
                {catalogDevices.length > 0
                  ? `${catalogDevices.length} modelos no histórico`
                  : 'Digite qualquer modelo'}
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={deviceModel}
                onFocus={() => setShowDeviceDropdown(true)}
                onBlur={() => setTimeout(() => setShowDeviceDropdown(false), 180)}
                onChange={(e) => {
                  setDeviceModel(e.target.value);
                  setSelectedDeviceKey(null);
                  setSelectedServiceKey(null);
                  setSelectedHistoryOrderId(null);
                  setShowDeviceDropdown(true);
                }}
                placeholder="Buscar no histórico ou digitar (ex: Samsung Galaxy A52, iPhone 11...)"
                className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:border-orange-500"
              />
              {deviceModel && (
                <button
                  type="button"
                  onClick={() => {
                    setDeviceModel('');
                    setSelectedDeviceKey(null);
                    setSelectedServiceKey(null);
                    setSelectedHistoryOrderId(null);
                    setShowDeviceDropdown(true);
                  }}
                  aria-label="Limpar aparelho"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              {/* Lista instantânea de modelos reais das O.S. */}
              {showDeviceDropdown && matchingDevices.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg z-30 max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {matchingDevices.map((dev) => (
                    <button
                      key={dev.deviceKey}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handlePickDevice(dev);
                      }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-orange-50 transition-colors flex items-center justify-between gap-3"
                    >
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {dev.displayName}
                      </span>
                      <span className="text-xs text-slate-500 shrink-0 tabular-nums">
                        {dev.services.length} {dev.services.length === 1 ? 'serviço' : 'serviços'} · {dev.totalOrders} O.S.
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Atalhos de 1 clique para os modelos mais recentes do histórico */}
            {quickDevices.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {quickDevices.map((dev) => {
                  const active = selectedDeviceKey === dev.deviceKey;
                  return (
                    <button
                      key={dev.deviceKey}
                      type="button"
                      onClick={() => handlePickDevice(dev)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-orange-300 hover:bg-orange-50/60'
                      }`}
                    >
                      {dev.displayName}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* BLOCO 2: SERVIÇO & HISTÓRICO DE PREÇOS */}
          <div className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-bold text-slate-900">
                Serviço
              </label>
              {selectedDevice && (
                <span className="text-xs text-slate-500">
                  Serviços encontrados para {selectedDevice.displayName}
                </span>
              )}
            </div>

            {/* Se o aparelho tem histórico de serviços, mostra botões com o último preço ao lado */}
            {selectedDevice && selectedDevice.services.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selectedDevice.services.map((svc) => {
                  const active = selectedServiceKey === svc.serviceKey;
                  return (
                    <button
                      key={svc.serviceKey}
                      type="button"
                      onClick={() => handlePickServiceGroup(svc)}
                      className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                        active
                          ? 'border-orange-500 bg-orange-50 text-slate-900'
                          : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{svc.serviceLabel}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {svc.recordsCount} O.S. · {svc.latestDate}
                        </div>
                      </div>
                      {svc.latestPrice > 0 && (
                        <span className="text-xs font-extrabold text-slate-900 tabular-nums shrink-0">
                          {formatCurrency(svc.latestPrice)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Campo direto + chips de serviços comuns */}
            <input
              type="text"
              value={serviceTitle}
              onChange={(e) => {
                setServiceTitle(e.target.value);
                setSelectedServiceKey(null);
                setSelectedHistoryOrderId(null);
              }}
              placeholder="Ex: Troca de Tela, Troca de Conector, Troca de Bateria..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
            />

            <div className="flex flex-wrap gap-1.5">
              {COMMON_SERVICE_CHIPS.map((label) => {
                const active = serviceTitle.trim().toLowerCase() === label.toLowerCase();
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      const matchedGroup = selectedDevice?.services.find(
                        (s) => s.serviceLabel.toLowerCase() === label.toLowerCase()
                      );
                      if (matchedGroup) {
                        handlePickServiceGroup(matchedGroup);
                      } else {
                        setServiceTitle(label);
                        setSelectedServiceKey(null);
                        setSelectedHistoryOrderId(null);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Histórico de preços da O.S. (compacto inline, com proteção estrita de custo interno) */}
            {historyRecords.length > 0 && (
              <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-orange-600" />
                    Histórico de preços ({historyRecords.length}) — clique para aplicar
                  </span>
                  {canViewInternalCost && (
                    <span className="text-[11px] text-amber-800 flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      Custo peça visível só aqui
                    </span>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                  {visibleHistoryRows.map((rec) => {
                    const active = selectedHistoryOrderId === rec.orderId;
                    return (
                      <button
                        key={rec.orderId}
                        type="button"
                        onClick={() => handlePickHistoryRecord(rec)}
                        className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 transition-colors ${
                          active ? 'bg-orange-50' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-800 truncate">
                            {rec.rawRepairDetails || rec.rawDefect || rec.serviceCategory}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 tabular-nums truncate">
                            <span>{rec.formattedDate}</span>
                            {rec.partTypeSuggestion && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{rec.partTypeSuggestion}</span>
                              </>
                            )}
                            {canViewInternalCost && rec.internalPartsCost > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-700 font-medium">
                                  Custo peça: {formatCurrency(rec.internalPartsCost)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                            {formatCurrency(rec.finalPrice)}
                          </span>
                          {active && <Check className="w-4 h-4 text-orange-600" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {historyRecords.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllHistoryRows((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                  >
                    {showAllHistoryRows ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" /> Mostrar menos
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" /> Ver todos os {historyRecords.length} registros
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* BLOCO 3: VALOR FINAL, PEÇA & CLIENTE */}
          <div className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Valor Final do Orçamento *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-extrabold text-orange-600">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={finalPriceText}
                    onChange={(e) => setFinalPriceText(e.target.value)}
                    placeholder="250,00"
                    className="w-full pl-11 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-base font-extrabold text-slate-900 tabular-nums focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Pagamento
                </label>
                <input
                  type="text"
                  value={paymentCondition}
                  onChange={(e) => setPaymentCondition(e.target.value)}
                  placeholder="À vista"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {PAYMENT_CHIPS.map((cond) => (
                    <button
                      key={cond}
                      type="button"
                      onClick={() => setPaymentCondition(cond)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                        paymentCondition === cond
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {cond}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Tipo de peça */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700">
                  Tipo de Peça <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                {partType && (
                  <button
                    type="button"
                    onClick={() => setPartType('')}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600"
                  >
                    Remover
                  </button>
                )}
              </div>
              <input
                type="text"
                value={partType}
                onChange={(e) => setPartType(e.target.value)}
                placeholder="Ex: Tela Não Original Samsung, Original Nacional..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-orange-500"
              />
              <div className="flex flex-wrap gap-1.5">
                {PART_TYPE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setPartType(chip)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                      partType === chip
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Cliente + WhatsApp na mesma linha compacta */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
              <div className="relative">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nome do Cliente <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  type="text"
                  value={customerName}
                  onFocus={() => setShowCustomerDropdown(true)}
                  onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 180)}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    setShowCustomerDropdown(true);
                  }}
                  placeholder="Ex: João da Silva"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-orange-500"
                />
                {showCustomerDropdown && matchingCustomers.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 overflow-hidden divide-y divide-slate-100">
                    {matchingCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setCustomerName(c.name || '');
                          if (c.phone) setCustomerPhone(formatPhoneMask(c.phone));
                          setShowCustomerDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-orange-50 text-xs flex items-center justify-between gap-2"
                      >
                        <span className="font-semibold text-slate-800 truncate">{c.name}</span>
                        {c.phone && <span className="text-slate-500 tabular-nums shrink-0">{c.phone}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  WhatsApp <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(formatPhoneMask(e.target.value))}
                  placeholder="(00) 90000-0000"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 tabular-nums focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            {settings.logoUrl && (
              <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer select-none">
                <span className="text-xs font-medium text-slate-600 flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-slate-400" />
                  Usar logotipo da loja no topo da arte
                </span>
                <input
                  type="checkbox"
                  checked={useStoreLogo}
                  onChange={(e) => setUseStoreLogo(e.target.checked)}
                  className="w-4 h-4 accent-orange-600 rounded"
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="lg:hidden w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              Ver Arte PNG e Enviar
            </button>
          </div>
        </div>

        {/* COLUNA DIREITA — ARTE AO VIVO + BOTÕES DE ENVIO EM 1 CLIQUE */}
        <div ref={previewSectionRef} className="lg:col-span-5 space-y-3.5 lg:sticky lg:top-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3.5">
            {/* Botões principais logo no topo da prévia para envio imediato */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleShareWhatsApp}
                disabled={!canExport || isGeneratingPng}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-40 whitespace-nowrap"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                Enviar WhatsApp
              </button>

              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={!canExport || isGeneratingPng}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                Baixar PNG
              </button>
            </div>

            {!canExport && (
              <p className="text-xs text-slate-500 text-center">
                Informe o <strong>aparelho</strong>, o <strong>serviço</strong> e o <strong>valor final</strong> para liberar o envio.
              </p>
            )}

            {pngError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{pngError}</span>
              </div>
            )}

            {shareFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                  shareFeedback.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : shareFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-sky-50 border-sky-200 text-sky-900'
                }`}
              >
                <p className="font-semibold leading-relaxed">{shareFeedback.message}</p>
                {shareFeedback.waUrl && (
                  <a
                    href={shareFeedback.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold underline"
                  >
                    Abrir WhatsApp novamente
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}

            {/* Prévia visual instantânea */}
            <div className="relative rounded-xl border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center min-h-[340px]">
              {generatedPng ? (
                <img
                  src={generatedPng.dataUrl}
                  alt={`Orçamento Rápido - ${clientPayload.deviceModel}`}
                  className="w-full h-auto block"
                />
              ) : (
                <div className="p-8 text-center text-xs text-slate-500">
                  Gerando prévia do orçamento...
                </div>
              )}
              {isGeneratingPng && (
                <div className="absolute top-2.5 right-2.5 bg-white/90 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 shadow-sm">
                  <RefreshCw className="w-3 h-3 animate-spin text-orange-600" />
                  Atualizando...
                </div>
              )}
            </div>

            {generatedPng && (
              <div className="text-[11px] text-slate-400 text-center tabular-nums">
                Arte PNG pronta · {generatedPng.width}×{generatedPng.height}px · Apenas dados comerciais
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal Discreto de Personalização de Garantia e Textos */}
      {isWarrantyModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-orange-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Personalizar Garantia e Textos da Arte
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsWarrantyModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Prazo (dias)
                </label>
                <input
                  type="number"
                  min={1}
                  value={warrantyConfig.warrantyDays}
                  onChange={(e) =>
                    setWarrantyConfig((prev) => ({
                      ...prev,
                      warrantyDays: Math.max(1, Number(e.target.value) || 90),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Slogan do Topo
                </label>
                <input
                  type="text"
                  value={warrantyConfig.headerTagline}
                  onChange={(e) =>
                    setWarrantyConfig((prev) => ({ ...prev, headerTagline: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Assinatura do Rodapé
                </label>
                <input
                  type="text"
                  value={warrantyConfig.footerSignature}
                  onChange={(e) =>
                    setWarrantyConfig((prev) => ({ ...prev, footerSignature: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Texto Principal da Garantia
              </label>
              <textarea
                rows={2}
                value={warrantyConfig.description}
                onChange={(e) =>
                  setWarrantyConfig((prev) => ({ ...prev, description: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-orange-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-emerald-700 mb-1">
                  O que cobre? (1 por linha)
                </label>
                <textarea
                  rows={4}
                  value={coveredDraft}
                  onChange={(e) => setCoveredDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-rose-700 mb-1">
                  O que não cobre? (1 por linha)
                </label>
                <textarea
                  rows={4}
                  value={excludedDraft}
                  onChange={(e) => setExcludedDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  4 Serviços do Topo (1 por linha)
                </label>
                <textarea
                  rows={4}
                  value={headerServicesDraft}
                  onChange={(e) => setHeaderServicesDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleResetDefaultWarranty}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline"
              >
                Restaurar padrão
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsWarrantyModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveWarrantyConfig}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  Salvar Alterações
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuickQuoteTab;
