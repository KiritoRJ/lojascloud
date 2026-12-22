
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ShoppingBag, Search, X, History, ShoppingCart, Package, ArrowLeft, CheckCircle2, Eye, Loader2, Plus, Minus, Trash2, ChevronUp, ChevronDown, Receipt, Share2, Download, ScanBarcode, Lock, KeyRound, Printer, LayoutGrid, Grid, List, Rows, CreditCard, Camera, Image as ImageIcon, AlertTriangle, Sparkles, TrendingUp, ShieldAlert, ShieldCheck, MessageCircle, FileText, Send, QrCode, User as UserIcon, Banknote, Zap, RotateCcw, RotateCw, Tag, Keyboard } from 'lucide-react';
import html2pdf from 'html2pdf.js';
import html2canvas from 'html2canvas';
import { Product, Sale, AppSettings, User, NfceNfeItem, NfceNfeProductItem } from '../types';
import NfceDanfeModal from './nfce/NfceDanfeModal';
import { FiscalEmissionService } from '../utils/fiscalEmissionService';
import { formatCurrency, parseCurrencyString, formatDate, formatDateTime, playBeepSound, generateRandomNumericCode, getProductEffectivePrice } from '../utils';
import { OnlineDB } from '../utils/api';
import { Html5Qrcode } from 'html5-qrcode';
import { PosHeader } from './pos/PosHeader';
import { PosTicket } from './pos/PosTicket';
import { PosScannerCatalog } from './pos/PosScannerCatalog';
import { PosCheckoutModal } from './pos/PosCheckoutModal';
import { PosTerminalsModal } from './pos/PosTerminalsModal';
import { usePosTerminals } from '../utils/usePosTerminals';
import {
  buildSaleWhatsAppText,
  downloadSaveAndShareSaleReceipt,
  formatBrazilianPhoneMask,
  generateSaleReceiptWebP,
  normalizeSaleWhatsAppNumber,
  SaleReceiptPayload,
  saveSaleReceiptToStorage,
  shareSaleReceiptNativeFile,
  triggerReceiptDownload
} from '../utils/saleReceiptGenerator';
import { ThermalPrinterModal } from './ThermalPrinterModal';
import { SaleEscPosMode } from '../utils/escPosBuilder';
import {
  loadThermalPrinterConfig,
  printSaleDocumentThermal,
  saveThermalPrinterConfig,
  subscribePrinterStatus,
  ThermalPrinterStatus
} from '../utils/thermalPrinterService';

interface Props {
  products: Product[];
  setProducts: (products: Product[]) => void;
  sales: Sale[];
  setSales: (sales: Sale[]) => void;
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => Promise<void>;
  currentUser: User | null;
  onDeleteSale: (sale: Sale | Sale[]) => Promise<void>;
  onRefreshSales?: () => Promise<void>;
  tenantId: string;
  enabledFeatures?: any;
  onSwitchProfile?: (user: User) => void;
}

interface CartItem {
  product: Product;
  quantity: number;
}

interface PaymentEntry {
  method: 'Dinheiro' | 'Cartão' | 'PIX';
  amount: number;
  installments?: number;
}

const SalesTab: React.FC<Props> = ({ 
  products, 
  setProducts, 
  sales, 
  setSales, 
  settings, 
  onUpdateSettings, 
  currentUser, 
  onDeleteSale, 
  onRefreshSales,
  tenantId, 
  enabledFeatures,
  onSwitchProfile
}) => {
  const isFiscalModeActive = !!(
    enabledFeatures?.fiscalMode || 
    (settings as any)?.fiscalModeEnabled
  );
  const [showHistory, setShowHistory] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  const [lastSaleAmount, setLastSaleAmount] = useState(0);
  const [lastTransactionItems, setLastTransactionItems] = useState<CartItem[]>([]);
  const [lastPaymentMethod, setLastPaymentMethod] = useState('');
  const [lastTransactionId, setLastTransactionId] = useState('');
  const [lastSaleDate, setLastSaleDate] = useState('');
  const [lastSurcharge, setLastSurcharge] = useState(0);
  const [lastDiscount, setLastDiscount] = useState(0);
  const [lastChange, setLastChange] = useState(0);
  const [lastPaymentEntries, setLastPaymentEntries] = useState<PaymentEntry[]>([]);
  const [lastReceiptNotes, setLastReceiptNotes] = useState('');
  const [lastSellerName, setLastSellerName] = useState('');
  const [lastCustomerPhone, setLastCustomerPhone] = useState('');
  const [lastAddedProduct, setLastAddedProduct] = useState<Product | null>(null);
  const [layoutMode, setLayoutMode] = useState<'small' | 'medium' | 'list'>(settings.salesLayout || 'small');
  const [failedPhotoIds, setFailedPhotoIds] = useState<Record<string, boolean>>({});

  const [isCancelling, setIsCancelling] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authAction, setAuthAction] = useState<'cancel_sale' | 'remove_banner' | 'switch_user' | null>(null);
  const [pendingSwitchUser, setPendingSwitchUser] = useState<User | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [verifyingPassword, setVerifyingPassword] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [selectedSalesToCancel, setSelectedSalesToCancel] = useState<Sale[]>([]);
  const [isRefreshingHistory, setIsRefreshingHistory] = useState(false);
  const [isViewingHistoryReceipt, setIsViewingHistoryReceipt] = useState(false);

  // Alteração de preço direto no carrinho (requer Fiscal de Vendas ou Administrador)
  const [priceEditTarget, setPriceEditTarget] = useState<{ product: Product; currentPrice: number } | null>(null);
  const [priceEditInput, setPriceEditInput] = useState('');
  const [priceEditPassword, setPriceEditPassword] = useState('');
  const [priceEditAlsoStock, setPriceEditAlsoStock] = useState(false);
  const [priceEditError, setPriceEditError] = useState<string | null>(null);
  const [isVerifyingPriceEdit, setIsVerifyingPriceEdit] = useState(false);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [posTheme, setPosTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('pos_theme') as 'dark' | 'light') || 'dark';
  });

  const togglePosTheme = () => {
    setPosTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem('pos_theme', next);
      return next;
    });
  };

  const [showCartDrawer, setShowCartDrawer] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [showPrintConfirmModal, setShowPrintConfirmModal] = useState(false);
  const [showWhatsAppPanel, setShowWhatsAppPanel] = useState(false);
  const [whatsAppPhoneInput, setWhatsAppPhoneInput] = useState('');
  const [whatsAppPhoneError, setWhatsAppPhoneError] = useState<string | null>(null);
  const [isSharingWhatsApp, setIsSharingWhatsApp] = useState(false);
  const [whatsAppShareFeedback, setWhatsAppShareFeedback] = useState<{ text: string; directUrl?: string } | null>(null);
  const [autoSavedReceiptInfo, setAutoSavedReceiptInfo] = useState<{ fileName: string; sizeKb: string } | null>(null);
  const whatsAppInputRef = useRef<HTMLInputElement>(null);
  const [emittedFiscalNote, setEmittedFiscalNote] = useState<NfceNfeItem | null>(null);
  const [showFiscalDanfeModal, setShowFiscalDanfeModal] = useState(false);
  const [customerFiscalCpf, setCustomerFiscalCpf] = useState('');
  const [customerFiscalName, setCustomerFiscalName] = useState('');
  const [customerFiscalPhone, setCustomerFiscalPhone] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');
  const [isAutoEmitFiscalEnabled, setIsAutoEmitFiscalEnabled] = useState(true);
  const [totalDiscount, setTotalDiscount] = useState(0);
  const [totalSurcharge, setTotalSurcharge] = useState(0); // Acréscimo em %
  const [paymentEntries, setPaymentEntries] = useState<PaymentEntry[]>([{ method: 'Dinheiro', amount: 0 }]);
  const [isGeneratingReceipt, setIsGeneratingReceipt] = useState(false);
  const [isCompressingBanner, setIsCompressingBanner] = useState(false);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);
  const isSubmittingSaleRef = useRef(false);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [currentTime, setCurrentTime] = useState<Date>(new Date());
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [highlightedProductIndex, setHighlightedProductIndex] = useState(0);
  const [selectedCartIndex, setSelectedCartIndex] = useState(0);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState(false);
  const [printerStatus, setPrinterStatus] = useState<ThermalPrinterStatus>({ connected: false, transport: null });
  const [printDocMode, setPrintDocMode] = useState<SaleEscPosMode>('full');
  const [printCopyLabel, setPrintCopyLabel] = useState<string | undefined>(undefined);
  const [isPrintingThermal, setIsPrintingThermal] = useState(false);
  const [printerToast, setPrinterToast] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const unsub = subscribePrinterStatus((next) => setPrinterStatus(next));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!printerToast) return;
    const t = window.setTimeout(() => setPrinterToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [printerToast]);

  // Sincroniza estado com a API de Tela Cheia do Navegador
  useEffect(() => {
    const handleFsChange = () => {
      const isFs = !!document.fullscreenElement;
      setIsFullscreen(isFs);
      window.dispatchEvent(new CustomEvent('pos-fullscreen-change', { detail: isFs }));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Trava scroll da página ao entrar em tela cheia para nunca haver rolagem externa
  useEffect(() => {
    if (isFullscreen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    window.dispatchEvent(new CustomEvent('pos-fullscreen-change', { detail: isFullscreen }));
    return () => {
      document.body.style.overflow = '';
    };
  }, [isFullscreen]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement && !isFullscreen) {
      if (document.documentElement?.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setIsFullscreen(false);
    }
  };

  // Relógio digital em tempo real estilo Frente de Caixa
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Vendedores e Colaboradores da Equipe
  const [teamEmployees, setTeamEmployees] = useState<any[]>([]);
  const [selectedSellerId, setSelectedSellerId] = useState<string>(currentUser?.id || '');

  useEffect(() => {
    if (currentUser?.id) {
      setSelectedSellerId(currentUser.id);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (tenantId) {
      OnlineDB.fetchEmployees(tenantId).then((emps) => {
        if (Array.isArray(emps)) {
          setTeamEmployees(emps.filter((e: any) => e.status !== 'inactive'));
        }
      }).catch(() => {});
    }
  }, [tenantId]);

  // Identificação e Gerenciamento Inteligente de Terminais (PDVs em Rede do Mercado)
  const resolvedOperator = useMemo(() => {
    return teamEmployees.find((e: any) => e.id === selectedSellerId || e.userId === selectedSellerId) ||
      (selectedSellerId === currentUser?.id ? currentUser : null) || currentUser;
  }, [teamEmployees, selectedSellerId, currentUser]);

  const {
    terminalNumber,
    terminalName,
    totalActiveTerminals,
    activeTerminals,
    configuredTerminalNumber,
    setConfiguredTerminalNumber,
    isTerminalsModalOpen,
    setIsTerminalsModalOpen,
    refreshTerminals
  } = usePosTerminals(tenantId, resolvedOperator);

  // Recupera carrinho do PDV caso o app seja minimizado ou recarregado no celular
  useEffect(() => {
    try {
      const savedDraft = localStorage.getItem('lojascloud_pdv_draft');
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (parsed && Array.isArray(parsed.cart) && parsed.cart.length > 0) {
          setCart(parsed.cart);
          if (typeof parsed.totalDiscount === 'number') setTotalDiscount(parsed.totalDiscount);
          if (typeof parsed.totalSurcharge === 'number') setTotalSurcharge(parsed.totalSurcharge);
          if (Array.isArray(parsed.paymentEntries) && parsed.paymentEntries.length > 0) {
            setPaymentEntries(parsed.paymentEntries);
          }
          if (parsed.showCheckoutModal) {
            setShowCheckoutModal(true);
          }
          if (parsed.showCartDrawer) {
            setShowCartDrawer(true);
          }
        }
      }
    } catch (e) {
      console.warn('Erro ao restaurar carrinho PDV:', e);
    }
  }, []);

  // Salva automaticamente o carrinho e estado de finalização no storage
  useEffect(() => {
    try {
      if (cart.length > 0) {
        localStorage.setItem('lojascloud_pdv_draft', JSON.stringify({
          cart,
          totalDiscount,
          totalSurcharge,
          paymentEntries,
          showCheckoutModal,
          showCartDrawer,
          savedAt: Date.now()
        }));
      } else {
        localStorage.removeItem('lojascloud_pdv_draft');
      }
    } catch (e) {}
  }, [cart, totalDiscount, totalSurcharge, paymentEntries, showCheckoutModal, showCartDrawer]);

  const compressImage = (base64Str: string, size: number = 800): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.src = base64Str;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > size) { height *= size / width; width = size; }
        } else {
          if (height > size) { width *= size / height; height = size; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', 0.7));
      };
    });
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsCompressingBanner(true);
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64 = event.target?.result as string;
        const compressed = await compressImage(base64, 1200);
        await onUpdateSettings({ ...settings, salesBannerUrl: compressed });
        setIsCompressingBanner(false);
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error('Erro ao processar banner:', error);
      setIsCompressingBanner(false);
    }
  };

  const handleDownloadReceipt = () => {
    const element = document.getElementById('receipt-pdf-container');
    if (element) {
      const opt = {
        margin: 0,
        filename: `cupom_${lastTransactionId}.pdf`,
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 3, useCORS: true },
        jsPDF: { unit: 'mm' as const, format: 'a4' as const, orientation: 'portrait' as const }
      };
      html2pdf().set(opt).from(element).save();
    }
  };

  const handleShareWhatsApp = async () => {
    const element = document.getElementById('receipt-content');
    if (!element) return;

    try {
      setIsGeneratingReceipt(true);
      const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff'
      });
      
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.8));
      
      if (blob) {
        const file = new File([blob], `cupom_${lastTransactionId}.webp`, { type: 'image/webp' });
        
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'Cupom de Venda',
            text: `Cupom da venda #${lastTransactionId}`
          });
        } else {
          // Fallback: download and instructions
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `cupom_${lastTransactionId}.webp`;
          a.click();
          URL.revokeObjectURL(url);
          alert('O cupom foi baixado em formato WebP. Agora você pode compartilhá-lo manualmente no WhatsApp.');
        }
      }
    } catch (error) {
      console.error('Erro ao gerar imagem para WhatsApp:', error);
      alert('Erro ao gerar o cupom para compartilhamento.');
    } finally {
      setIsGeneratingReceipt(false);
    }
  };

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const safeStopScannerInstance = async (scanner: Html5Qrcode | null) => {
    if (!scanner) return;
    try {
      if (scanner.isScanning) {
        await scanner.stop();
      }
    } catch (_) {}
    try {
      scanner.clear();
    } catch (_) {}
  };

  const startScanner = async (_mode: 'search' = 'search') => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      alert("A câmera não está disponível neste navegador ou dispositivo.");
      return;
    }

    setIsScannerOpen(true);
    setTimeout(async () => {
      const regionEl = document.getElementById("scanner-region-sales");
      if (!regionEl) return;

      await safeStopScannerInstance(scannerRef.current);
      scannerRef.current = null;

      try {
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (!cameras || cameras.length === 0) {
          alert("Nenhuma câmera encontrada neste dispositivo.");
          setIsScannerOpen(false);
          return;
        }

        const html5QrCode = new Html5Qrcode("scanner-region-sales");
        const scanConfig = {
          fps: 20,
          qrbox: { width: 280, height: 180 },
          aspectRatio: 1.777778
        };
        const onScanSuccess = (decodedText: string) => {
          playBeepSound();
          const product = products.find(p => p.barcode === decodedText);
          if (product) {
            addToCart(product);
          } else {
            setProductSearch(decodedText);
          }
          stopScanner();
        };

        try {
          await html5QrCode.start({ facingMode: "environment" }, scanConfig, onScanSuccess, () => {});
        } catch (envErr: any) {
          // Fallback para primeira câmera disponível (ex: webcam de notebook/PC sem câmera traseira)
          await html5QrCode.start(cameras[0].id, scanConfig, onScanSuccess, () => {});
        }

        scannerRef.current = html5QrCode;

        // Tentar forçar o foco contínuo se o navegador suportar
        try {
          const videoElement = document.querySelector("#scanner-region-sales video") as HTMLVideoElement;
          const stream = videoElement?.srcObject as MediaStream;
          const track = stream?.getVideoTracks()[0];
          
          if (track) {
            const capabilities = track.getCapabilities() as any;
            const constraints: any = {};
            
            if (capabilities.focusMode && capabilities.focusMode.includes('continuous')) {
              constraints.focusMode = 'continuous';
            }
            
            if (capabilities.zoom) {
              const maxZoom = capabilities.zoom.max || 1;
              constraints.zoom = Math.min(2, maxZoom);
            }
            
            if (Object.keys(constraints).length > 0) {
              await track.applyConstraints({ advanced: [constraints] } as any);
            }
          }
        } catch (focusErr) {
          console.warn("Não foi possível ajustar o foco automaticamente:", focusErr);
        }
      } catch (err: any) {
        scannerRef.current = null;
        const msg = String(err?.message || err || '');
        if (msg.includes('NotFoundError') || msg.includes('Requested device not found')) {
          console.warn("Câmera não encontrada neste dispositivo:", err);
          alert("Nenhuma câmera foi encontrada neste dispositivo.");
        } else {
          console.warn("Erro ao iniciar scanner:", err);
          alert("Não foi possível acessar a câmera.");
        }
        setIsScannerOpen(false);
      }
    }, 300);
  };

  const stopScanner = async () => {
    const active = scannerRef.current;
    scannerRef.current = null;
    await safeStopScannerInstance(active);
    setIsScannerOpen(false);
  };

  const initiateCancelSale = (saleOrGroup: Sale | Sale[]) => {
    const items = Array.isArray(saleOrGroup) ? saleOrGroup : [saleOrGroup];
    if (items.length === 0) return;
    setSelectedSalesToCancel(items);
    setAuthAction('cancel_sale');
    setIsAuthModalOpen(true);
    setPasswordInput('');
    setAuthError(false);
  };

  const initiateRemoveBanner = () => {
    setAuthAction('remove_banner');
    setIsAuthModalOpen(true);
    setPasswordInput('');
    setAuthError(false);
  };

  // Troca inteligente de operador/usuário com regras de segurança de Administrador
  const handleRequestSwitchUser = (targetUser: User) => {
    if (!targetUser) return;
    if (targetUser.id === currentUser?.id) return;

    // 1. Se o usuário atual for Administrador e estiver selecionando um vendedor ou colaborador:
    // O sistema loga direto na conta dele!
    if (currentUser?.role === 'admin' && targetUser.role !== 'admin') {
      if (onSwitchProfile) {
        onSwitchProfile(targetUser);
      }
      setSelectedSellerId(targetUser.id);
      return;
    }

    // 2. Se o usuário atual for vendedor ou colaborador e tentar trocar para o login do adm ou outro:
    // Pede a senha do administrador para confirmar a mudança!
    setPendingSwitchUser(targetUser);
    setAuthAction('switch_user');
    setPasswordInput('');
    setAuthError(false);
    setIsAuthModalOpen(true);
  };

  const confirmAuth = async () => {
    if (!passwordInput || !tenantId) return;
    
    // Se for cancelamento de venda, precisa ter a venda selecionada
    if (authAction === 'cancel_sale' && selectedSalesToCancel.length === 0) return;
    if (authAction === 'switch_user' && !pendingSwitchUser) return;

    setVerifyingPassword(true);
    setAuthError(false);

    try {
      let isAuthorized = false;
      if (authAction === 'switch_user') {
        const authResult = await OnlineDB.verifyAdminPassword(tenantId, passwordInput);
        if (authResult.success) {
          isAuthorized = true;
        } else {
          // Fallback local caso offline ou cadastrado em settings
          const adminUser = settings?.users?.find(u => u.role === 'admin');
          if (adminUser?.password && adminUser.password === passwordInput) {
            isAuthorized = true;
          } else if ((settings as any)?.adminPassword && (settings as any).adminPassword === passwordInput) {
            isAuthorized = true;
          }
        }
      } else {
        const authResult = await OnlineDB.verifySupervisorOrAdminPassword(tenantId, passwordInput, settings);
        isAuthorized = authResult.success;
      }

      if (isAuthorized) {
        if (authAction === 'switch_user' && pendingSwitchUser) {
          if (onSwitchProfile) {
            onSwitchProfile(pendingSwitchUser);
          }
          setSelectedSellerId(pendingSwitchUser.id);
          setIsAuthModalOpen(false);
          setPendingSwitchUser(null);
          setAuthAction(null);
          setPasswordInput('');
        } else if (authAction === 'cancel_sale' && selectedSalesToCancel.length > 0) {
          const cancelKey = selectedSalesToCancel[0].transactionId || selectedSalesToCancel[0].id;
          setIsCancelling(cancelKey);
          setIsAuthModalOpen(false);
          try {
            await onDeleteSale(selectedSalesToCancel.length === 1 ? selectedSalesToCancel[0] : selectedSalesToCancel);
          } catch (e: any) {
            alert(`ERRO AO CANCELAR: ${e.message}`);
          } finally {
            setIsCancelling(null);
            setSelectedSalesToCancel([]);
            setAuthAction(null);
            setPasswordInput('');
          }
        } else if (authAction === 'remove_banner') {
          await onUpdateSettings({ ...settings, salesBannerUrl: null });
          setIsAuthModalOpen(false);
          setAuthAction(null);
          setPasswordInput('');
        }
      } else {
        setAuthError(true);
        setTimeout(() => setAuthError(false), 2000);
      }
    } catch (err) {
      setAuthError(true);
      setTimeout(() => setAuthError(false), 2000);
    } finally {
      setVerifyingPassword(false);
    }
  };

  const initiateEditCartItemPrice = (product: Product) => {
    const eff = getProductEffectivePrice(product);
    setPriceEditTarget({ product, currentPrice: eff });
    setPriceEditInput(eff.toFixed(2).replace('.', ','));
    setPriceEditPassword('');
    setPriceEditAlsoStock(false);
    setPriceEditError(null);
  };

  const confirmEditCartItemPrice = async () => {
    if (!priceEditTarget) return;
    const normalized = priceEditInput.replace(/[^\d.,]/g, '').replace(',', '.');
    const newPrice = parseFloat(normalized);
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      setPriceEditError('Informe um preço válido maior que zero.');
      return;
    }
    if (!priceEditPassword.trim()) {
      setPriceEditError('Digite a senha do Fiscal de Vendas ou Administrador.');
      return;
    }

    setIsVerifyingPriceEdit(true);
    setPriceEditError(null);
    try {
      const authResult = await OnlineDB.verifySupervisorOrAdminPassword(tenantId, priceEditPassword, settings);
      if (!authResult.success) {
        setPriceEditError('Senha do Fiscal de Vendas ou Administrador incorreta.');
        return;
      }

      const targetId = priceEditTarget.product.id;
      const updatedFields: Partial<Product> = {
        salePrice: newPrice,
        isPromotion: false,
        promotionalPrice: 0,
        discount: 0
      };

      setCart(prev =>
        prev.map(item =>
          item.product.id === targetId
            ? { ...item, product: { ...item.product, ...updatedFields } }
            : item
        )
      );

      setLastAddedProduct(prev =>
        prev && prev.id === targetId ? { ...prev, ...updatedFields } : prev
      );

      if (priceEditAlsoStock) {
        setProducts(
          products.map(p => (p.id === targetId ? { ...p, ...updatedFields } : p))
        );
      }

      setPriceEditTarget(null);
      setPriceEditPassword('');
      setPriceEditError(null);
    } catch {
      setPriceEditError('Não foi possível validar a senha. Tente novamente.');
    } finally {
      setIsVerifyingPriceEdit(false);
    }
  };

  useEffect(() => {
    return () => {
      const active = scannerRef.current;
      scannerRef.current = null;
      if (active) {
        try {
          if (active.isScanning) {
            active.stop().catch(() => {});
          }
        } catch (_) {}
      }
    };
  }, []);

  const cartTotal = useMemo(() => {
    return cart.reduce((acc, item) => {
      const effectivePrice = getProductEffectivePrice(item.product);
      return acc + (effectivePrice * item.quantity);
    }, 0);
  }, [cart]);

  const cartCost = useMemo(() => {
    return cart.reduce((acc, item) => acc + ((item.product.costPrice || 0) * item.quantity), 0);
  }, [cart]);

  const finalTotal = useMemo(() => {
    const discounted = Math.max(0, cartTotal - totalDiscount);
    const surchargeAmount = discounted * (totalSurcharge / 100);
    return discounted + surchargeAmount;
  }, [cartTotal, totalDiscount, totalSurcharge]);

  const cartProfit = useMemo(() => {
    return finalTotal - cartCost;
  }, [finalTotal, cartCost]);

  const profitMarginPercent = useMemo(() => {
    if (finalTotal <= 0) return 0;
    return (cartProfit / finalTotal) * 100;
  }, [cartProfit, finalTotal]);

  const isCartInLoss = useMemo(() => {
    return cart.length > 0 && cartCost > 0 && finalTotal < cartCost;
  }, [cart.length, cartCost, finalTotal]);

  // Sugestões inteligentes de Venda Casada (Cross-Selling)
  const crossSellSuggestions = useMemo(() => {
    if (!products || products.length === 0) return [];
    const cartProductIds = new Set(cart.map(item => item.product.id));
    const available = products.filter(p => p.quantity > 0 && !cartProductIds.has(p.id));
    
    // Palavras-chave de acessórios e itens complementares de alta conversão
    const highMarginKeywords = ['pelicula', 'película', 'capa', 'capinha', 'carregador', 'cabo', 'fone', 'suporte', 'adaptador', 'bateria'];
    
    const matched = available.filter(p => {
      const text = `${p.name} ${p.category || ''} ${p.description || ''}`.toLowerCase();
      return highMarginKeywords.some(k => text.includes(k));
    });

    return (matched.length > 0 ? matched : available).slice(0, 6);
  }, [products, cart]);

  const calculateFinalTotal = (discount: number, surcharge: number) => {
    const discounted = Math.max(0, cartTotal - discount);
    const surchargeAmount = discounted * (surcharge / 100);
    return discounted + surchargeAmount;
  };

  const addToCart = (product: Product) => {
    setLastAddedProduct(product);
    const existingItem = cart.find(item => item.product.id === product.id);
    const currentQtyInCart = existingItem ? existingItem.quantity : 0;
    if (currentQtyInCart + 1 > product.quantity) {
      alert(`Estoque insuficiente.`);
      return;
    }
    if (existingItem) {
      const idx = cart.findIndex(item => item.product.id === product.id);
      if (idx >= 0) setSelectedCartIndex(idx);
      setCart(cart.map(item => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item));
    } else {
      setSelectedCartIndex(cart.length);
      setCart([...cart, { product, quantity: 1 }]);
    }
  };

  const updateCartQuantity = (productId: string, delta: number) => {
    setCart(prevCart => prevCart.map(item => {
      if (item.product.id === productId) {
        const newQty = item.quantity + delta;
        if (newQty <= 0) return item; 
        if (newQty > item.product.quantity) return item;
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  };

  const removeFromCart = (productId: string) => {
    setCart(prevCart => prevCart.filter(item => item.product.id !== productId));
  };

  const addPaymentEntry = () => {
    if (paymentEntries.length < 2) {
      setPaymentEntries(prev => [...prev, { method: 'Dinheiro', amount: 0 }]);
    }
  };

  const removePaymentEntry = (index: number) => {
    setPaymentEntries(prev => prev.filter((_, i) => i !== index));
  };

  const updatePaymentEntry = (index: number, field: keyof PaymentEntry, value: any) => {
    setPaymentEntries(prev => prev.map((entry, i) => {
      if (i === index) {
        const updated = { ...entry, [field]: value };
        if (field === 'method' && value === 'Cartão' && !updated.installments) {
          updated.installments = 1;
        }
        return updated;
      }
      return entry;
    }));
  };

  const getStoredSaleNote = (tId?: string, txId?: string): string => {
    if (!txId) return '';
    try {
      const map = JSON.parse(localStorage.getItem(`sale_receipt_notes_${tId || 'global'}`) || '{}');
      return map[txId] || '';
    } catch {
      return '';
    }
  };

  const saveStoredSaleNote = (tId: string | undefined, txId: string, note: string) => {
    if (!txId) return;
    try {
      const key = `sale_receipt_notes_${tId || 'global'}`;
      const map = JSON.parse(localStorage.getItem(key) || '{}');
      if (note.trim()) {
        map[txId] = note.trim();
      } else {
        delete map[txId];
      }
      localStorage.setItem(key, JSON.stringify(map));
    } catch {}
  };

  const handleFinalizeSale = async (openWhatsAppDirectly = false) => {
    // Prevenção imediata de cliques rápidos duplicados (Debounce / Concurrency Lock)
    if (isSubmittingSaleRef.current || isSubmittingSale) return;
    if (cart.length === 0) return;

    // Trava de Margem de Lucro / Alerta de Prejuízo no PDV
    if (cartCost > 0 && finalTotal < cartCost) {
      const lossAmount = cartCost - finalTotal;
      const confirmed = window.confirm(
        `⚠️ ALERTA DE PREJUÍZO NO PDV!\n\nO valor final da venda (${formatCurrency(finalTotal)}) é MENOR que o custo dos produtos em estoque (${formatCurrency(cartCost)}).\n\n📉 Prejuízo estimado: -${formatCurrency(lossAmount)}\n\nDeseja realmente autorizar e finalizar esta venda com prejuízo?`
      );
      if (!confirmed) return;
    }

    // Ativa trava atômica e estado de carregamento
    isSubmittingSaleRef.current = true;
    setIsSubmittingSale(true);

    try {
      const uniqueTransactions = new Set(sales.map(s => s.transactionId).filter(Boolean));
      const nextTransactionNumber = uniqueTransactions.size + 1;
      const transactionId = generateRandomNumericCode();
      const date = new Date().toISOString();
      
      const totalPaid = paymentEntries.reduce((acc, curr) => acc + curr.amount, 0);
      const totalCash = paymentEntries.filter(p => p.method === 'Dinheiro').reduce((acc, curr) => acc + curr.amount, 0);
      const change = paymentEntries.length < 2 ? Math.min(Math.max(0, totalPaid - finalTotal), totalCash) : 0;

      const discountedTotal = Math.max(0, cartTotal - totalDiscount);
      const surchargeAmount = discountedTotal * (totalSurcharge / 100);

      const chosenEmp = teamEmployees.find((e: any) => e.id === selectedSellerId || e.userId === selectedSellerId) ||
        (selectedSellerId === currentUser?.id ? currentUser : null);

      const resolvedSellerName = chosenEmp?.name || currentUser?.name || 'Sistema';
      const resolvedSellerId = chosenEmp?.id || (chosenEmp as any)?.userId || currentUser?.id || 'admin';

      const trimmedNotes = receiptNotes.trim();
      const snapshotCustomerPhone = customerFiscalPhone.trim();
      const newSales: Sale[] = cart.map((item, index) => {
        const effectiveUnit = getProductEffectivePrice(item.product);
        const itemTotal = effectiveUnit * item.quantity;
        // Distribui o desconto proporcionalmente se houver mais de um item
        const itemDiscount = cartTotal > 0 ? (itemTotal / cartTotal) * totalDiscount : 0;
        const itemSurcharge = cartTotal > 0 ? (itemTotal / cartTotal) * surchargeAmount : 0;
        
        const formattedId = generateRandomNumericCode();

        const newSale: Sale = {
          id: formattedId,
          productId: item.product.id,
          productName: item.product.name,
          category: item.product.category,
          date,
          quantity: item.quantity,
          originalPrice: effectiveUnit,
          discount: itemDiscount,
          surcharge: itemSurcharge,
          finalPrice: itemTotal - itemDiscount + itemSurcharge,
          costAtSale: item.product.costPrice * item.quantity,
          costPerUnitAtSale: item.product.costPrice,
          salePricePerUnitAtSale: effectiveUnit,
          paymentMethod: paymentEntries.map(p => p.method === 'Cartão' && p.installments && p.installments > 1 ? `${p.method} (${p.installments}x)` : p.method).join(', '),
          paymentEntriesJson: JSON.stringify(paymentEntries),
          change: change,
          sellerName: resolvedSellerName,
          sellerId: resolvedSellerId,
          transactionId,
          terminalNumber,
          terminalName,
          customerPhone: snapshotCustomerPhone || undefined,
          notes: trimmedNotes || undefined
        };

        // Calcula comissão em background
        if (tenantId && resolvedSellerId) {
          OnlineDB.calculateAndLogCommission(tenantId, newSale, 'sale', resolvedSellerId);
        }

        return newSale;
      });

      if (trimmedNotes) {
        saveStoredSaleNote(tenantId, transactionId, trimmedNotes);
      }

      const updatedProducts = products.map(p => {
        const cartItem = cart.find(item => item.product.id === p.id);
        if (cartItem) return { ...p, quantity: p.quantity - cartItem.quantity };
        return p;
      });
      const snapshotCart = [...cart];
      const snapshotPaymentEntries = [...paymentEntries];

      setProducts(updatedProducts);
      setSales([...newSales, ...sales]);
      setLastSaleAmount(finalTotal); // Record the actual sale amount, not the received amount
      setLastSurcharge(surchargeAmount);
      setLastDiscount(totalDiscount);
      setLastChange(change);
      setLastPaymentEntries(snapshotPaymentEntries);
      setLastReceiptNotes(trimmedNotes);
      setLastSellerName(resolvedSellerName);
      setLastCustomerPhone(snapshotCustomerPhone);
      setLastTransactionItems(snapshotCart);
      setLastPaymentMethod(paymentEntries.map(p => p.method === 'Cartão' && p.installments && p.installments > 1 ? `${p.method} (${p.installments}x)` : p.method).join(', '));
      setLastTransactionId(transactionId);
      setLastSaleDate(date);
      setWhatsAppPhoneInput(snapshotCustomerPhone ? formatBrazilianPhoneMask(snapshotCustomerPhone) : '');
      setShowWhatsAppPanel(openWhatsAppDirectly);
      setWhatsAppPhoneError(null);
      setWhatsAppShareFeedback(null);
      setAutoSavedReceiptInfo(null);

      // EMISSÃO AUTOMÁTICA DE NOTA FISCAL (NFC-e / SEFAZ)
      let autoNote: NfceNfeItem | null = null;
      if (isFiscalModeActive) {
        try {
          const items: NfceNfeProductItem[] = cart.map((it, idx) => ({
            itemNumber: idx + 1,
            productId: it.product.id,
            description: it.product.name,
            ncm: it.product.ncm || settings.nfceNfeConfig?.ncmDefault || '8517.79.00',
            cfop: it.product.cfop || settings.nfceNfeConfig?.cfopDefault || '5102',
            csosn: it.product.csosnCst || settings.nfceNfeConfig?.csosnDefault || '102',
            origin: it.product.origin || '0',
            cstPis: it.product.cstPis || '49',
            cstCofins: it.product.cstCofins || '49',
            unitOfMeasure: 'UN',
            quantity: it.quantity,
            unitPrice: it.product.salePrice,
            totalPrice: it.quantity * it.product.salePrice,
            icmsRate: it.product.icmsAliquota ?? settings.nfceNfeConfig?.icmsDefaultRate ?? 0,
            icmsAmount: 0
          }));

          const primaryPayment = paymentEntries[0]?.method || 'Dinheiro';
          const methodMap: Record<string, string> = {
            'Dinheiro': 'dinheiro',
            'Cartão': 'cartao_credito',
            'PIX': 'pix'
          };

          const result = await FiscalEmissionService.emit({
            docType: 'nfce',
            settings,
            items,
            customer: {
              name: customerFiscalName.trim() || 'CONSUMIDOR FINAL',
              cpfCnpj: customerFiscalCpf.trim() || undefined,
              phone: customerFiscalPhone.trim() || undefined
            },
            payment: {
              method: methodMap[primaryPayment] || 'dinheiro',
              amountPaid: finalTotal,
              change: change || 0
            },
            totals: {
              productsAmount: finalTotal + totalDiscount - surchargeAmount,
              discountAmount: totalDiscount,
              totalAmount: finalTotal
            },
            tenantId
          }, { timeoutMs: 15000 });

          if (result.noteItem) {
            autoNote = {
              ...result.noteItem,
              terminalNumber,
              terminalName,
              notes: trimmedNotes || undefined
            };
            if (settings.nfceNfeConfig) {
              onUpdateSettings({
                ...settings,
                nfceNfeConfig: {
                  ...settings.nfceNfeConfig,
                  nfceNextNumber: (settings.nfceNfeConfig.nfceNextNumber || 100) + 1
                }
              });
            }
          }
        } catch (e) {
          console.error('Erro na emissão automática da NFC-e:', e);
        }
      }
      setEmittedFiscalNote(autoNote);

      // Salva automaticamente o comprovante leve (.webp) no armazenamento local do dispositivo
      const autoReceiptPayload: SaleReceiptPayload = {
        tenantId: tenantId || 'local',
        transactionId,
        saleDate: date,
        sellerName: resolvedSellerName,
        items: snapshotCart,
        totalAmount: finalTotal,
        discount: totalDiscount,
        surcharge: surchargeAmount,
        change,
        paymentEntries: snapshotPaymentEntries,
        notes: trimmedNotes || undefined,
        customerPhone: snapshotCustomerPhone || undefined,
        fiscalNote: autoNote
      };
      generateSaleReceiptWebP(autoReceiptPayload, settings)
        .then(async (img) => {
          await saveSaleReceiptToStorage(autoReceiptPayload, img);
          setAutoSavedReceiptInfo({
            fileName: img.fileName,
            sizeKb: `${Math.max(1, Math.round(img.sizeBytes / 1024))} KB`
          });
        })
        .catch(() => {});

      setCart([]);
      setLastAddedProduct(null);
      setTotalDiscount(0);
      setTotalSurcharge(0);
      setPaymentEntries([{ method: 'Dinheiro', amount: 0 }]);
      setCustomerFiscalCpf('');
      setCustomerFiscalName('');
      setCustomerFiscalPhone('');
      setReceiptNotes('');
      setShowCheckoutModal(false);
      setShowCartDrawer(false);
      
      // Abre popup de confirmação para impressão na impressora e envio da nota / WhatsApp
      setIsViewingHistoryReceipt(false);
      setShowPrintConfirmModal(true);

      if (openWhatsAppDirectly) {
        const digits = snapshotCustomerPhone.replace(/\D/g, '');
        if (digits.length >= 10) {
          try {
            const shareRes = await downloadSaveAndShareSaleReceipt(autoReceiptPayload, settings, snapshotCustomerPhone);
            const sizeKb = `${Math.max(1, Math.round(shareRes.image.sizeBytes / 1024))} KB`;
            const extLabel = shareRes.image.mimeType === 'image/webp' ? 'WEBP' : 'PNG';
            setAutoSavedReceiptInfo({ fileName: shareRes.image.fileName, sizeKb });
            setWhatsAppShareFeedback({
              text: shareRes.usedAndroidBridge
                ? `Comprovante ${extLabel} (${sizeKb}) salvo! Selecione o WhatsApp para enviar ou abra o chat direto abaixo.`
                : shareRes.copiedToClipboard
                  ? `Comprovante ${extLabel} (${sizeKb}) baixado e copiado! Cole (Ctrl+V) no WhatsApp da pessoa.`
                  : `Comprovante ${extLabel} (${sizeKb}) baixado! Se o WhatsApp não abriu automaticamente, clique no botão abaixo.`,
              directUrl: shareRes.waUrl
            });
          } catch {}
        } else {
          setTimeout(() => {
            whatsAppInputRef.current?.focus();
          }, 120);
        }
      }
    } finally {
      isSubmittingSaleRef.current = false;
      setIsSubmittingSale(false);
    }
  };

  const buildCurrentReceiptPayload = (phoneOverride?: string): SaleReceiptPayload => ({
    tenantId: tenantId || 'local',
    transactionId: lastTransactionId,
    saleDate: lastSaleDate || new Date().toISOString(),
    sellerName: lastSellerName || currentUser?.name || 'Sistema',
    items: lastTransactionItems,
    totalAmount: lastSaleAmount,
    discount: lastDiscount,
    surcharge: lastSurcharge,
    change: lastChange,
    paymentEntries: lastPaymentEntries,
    notes: lastReceiptNotes.trim() || undefined,
    customerPhone: (phoneOverride ?? lastCustomerPhone) || undefined,
    fiscalNote: emittedFiscalNote
  });

  const handleOpenWhatsAppPanel = () => {
    setWhatsAppPhoneError(null);
    setWhatsAppShareFeedback(null);
    if (!whatsAppPhoneInput && lastCustomerPhone) {
      setWhatsAppPhoneInput(formatBrazilianPhoneMask(lastCustomerPhone));
    }
    setShowWhatsAppPanel(true);
    setTimeout(() => {
      whatsAppInputRef.current?.focus();
    }, 80);
  };

  const handleConfirmWhatsAppShare = async () => {
    const digits = whatsAppPhoneInput.replace(/\D/g, '');
    if (digits.length < 10) {
      setWhatsAppPhoneError('Informe o WhatsApp do cliente com DDD (ex: 11 99999-8888).');
      whatsAppInputRef.current?.focus();
      return;
    }

    setWhatsAppPhoneError(null);
    setIsSharingWhatsApp(true);
    try {
      const payload = buildCurrentReceiptPayload(whatsAppPhoneInput);
      const res = await downloadSaveAndShareSaleReceipt(payload, settings, whatsAppPhoneInput);
      setLastCustomerPhone(whatsAppPhoneInput);
      const sizeKb = `${Math.max(1, Math.round(res.image.sizeBytes / 1024))} KB`;
      const extLabel = res.image.mimeType === 'image/webp' ? 'WEBP' : 'PNG';
      setAutoSavedReceiptInfo({ fileName: res.image.fileName, sizeKb });

      if (res.usedAndroidBridge) {
        setWhatsAppShareFeedback({
          text: `Comprovante ${extLabel} (${sizeKb}) salvo no armazenamento! Selecione o WhatsApp para enviar.`,
          directUrl: res.waUrl
        });
      } else {
        setWhatsAppShareFeedback({
          text: res.copiedToClipboard
            ? `Comprovante ${extLabel} (${sizeKb}) baixado, salvo no armazenamento e copiado! Cole (Ctrl+V) no WhatsApp.`
            : `Comprovante ${extLabel} (${sizeKb}) baixado no aparelho, salvo no armazenamento e WhatsApp pronto abaixo!`,
          directUrl: res.waUrl
        });
      }
    } catch (err) {
      console.error('Erro ao compartilhar comprovante no WhatsApp:', err);
      setWhatsAppPhoneError('Não foi possível gerar a imagem do comprovante.');
    } finally {
      setIsSharingWhatsApp(false);
    }
  };

  const handleQuickTextWhatsAppShare = () => {
    const digits = whatsAppPhoneInput.replace(/\D/g, '');
    if (digits.length < 10) {
      setWhatsAppPhoneError('Informe o WhatsApp do cliente com DDD (ex: 11 99999-8888).');
      whatsAppInputRef.current?.focus();
      return;
    }
    setWhatsAppPhoneError(null);
    const payload = buildCurrentReceiptPayload(whatsAppPhoneInput);
    const normalizedPhone = normalizeSaleWhatsAppNumber(whatsAppPhoneInput);
    const directText = buildSaleWhatsAppText(payload, settings);
    const waUrl = normalizedPhone
      ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(directText)}`
      : `https://wa.me/?text=${encodeURIComponent(directText)}`;
    setLastCustomerPhone(whatsAppPhoneInput);
    try {
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    } catch {}
    setWhatsAppShareFeedback({
      text: 'Conversa no WhatsApp aberta com o resumo completo da venda!',
      directUrl: waUrl
    });
  };

  const handleNativeShareWebP = async () => {
    setIsSharingWhatsApp(true);
    setWhatsAppPhoneError(null);
    try {
      const payload = buildCurrentReceiptPayload(whatsAppPhoneInput);
      const image = await generateSaleReceiptWebP(payload, settings);
      await saveSaleReceiptToStorage(payload, image);
      const text = buildSaleWhatsAppText(payload, settings);
      const shared = await shareSaleReceiptNativeFile(image, text);
      if (!shared) {
        const androidBridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
        if (androidBridge?.shareFile) {
          androidBridge.shareFile(image.dataUrl.split(',')[1] || '', image.fileName, image.mimeType);
        } else {
          triggerReceiptDownload(image);
        }
      }
      const sizeKb = `${Math.max(1, Math.round(image.sizeBytes / 1024))} KB`;
      setAutoSavedReceiptInfo({ fileName: image.fileName, sizeKb });
      setWhatsAppShareFeedback({
        text: shared
          ? `Comprovante (${sizeKb}) compartilhado!`
          : `Comprovante (${sizeKb}) baixado e salvo no armazenamento!`
      });
    } catch (err) {
      console.error('Erro ao compartilhar imagem do comprovante:', err);
      setWhatsAppPhoneError('Erro ao gerar o comprovante.');
    } finally {
      setIsSharingWhatsApp(false);
    }
  };

  const handleDownloadOnlyWebP = async () => {
    setIsSharingWhatsApp(true);
    setWhatsAppPhoneError(null);
    try {
      const payload = buildCurrentReceiptPayload(whatsAppPhoneInput);
      const image = await generateSaleReceiptWebP(payload, settings);
      await saveSaleReceiptToStorage(payload, image);
      const sizeKb = `${Math.max(1, Math.round(image.sizeBytes / 1024))} KB`;
      const extLabel = image.mimeType === 'image/webp' ? 'WEBP' : 'PNG';
      setAutoSavedReceiptInfo({ fileName: image.fileName, sizeKb });

      const androidBridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
      if (androidBridge?.shareFile) {
        androidBridge.shareFile(image.dataUrl.split(',')[1] || '', image.fileName, image.mimeType);
      } else {
        triggerReceiptDownload(image);
      }
      setWhatsAppShareFeedback({
        text: `Comprovante ${extLabel} (${sizeKb}) baixado e salvo no armazenamento!`
      });
    } catch (err) {
      console.error('Erro ao baixar comprovante:', err);
      setWhatsAppPhoneError('Erro ao baixar o comprovante.');
    } finally {
      setIsSharingWhatsApp(false);
    }
  };

  const buildPayloadFromSaleRecord = (sale: Sale): { payload: SaleReceiptPayload; items: CartItem[]; total: number; discount: number; surcharge: number; entries: PaymentEntry[]; note: string } => {
    const relatedSales = sale.transactionId
      ? sales.filter(s => !s.isDeleted && s.transactionId === sale.transactionId)
      : [sale];

    const items: CartItem[] = relatedSales.map(s => ({
      product: {
        id: s.productId,
        name: s.productName,
        salePrice: s.originalPrice,
        costPrice: s.costAtSale,
        quantity: 0,
        photo: null
      },
      quantity: s.quantity
    }));

    const total = relatedSales.reduce((acc, s) => acc + s.finalPrice, 0);
    const discount = relatedSales.reduce((acc, s) => acc + s.discount, 0);
    const surcharge = relatedSales.reduce((acc, s) => acc + (s.surcharge || 0), 0);

    let entries: PaymentEntry[] = [{ method: 'Dinheiro', amount: total }];
    if (sale.paymentEntriesJson) {
      try {
        entries = JSON.parse(sale.paymentEntriesJson);
      } catch {
        entries = [{ method: 'Dinheiro', amount: total }];
      }
    } else if (sale.paymentMethod) {
      const methods = sale.paymentMethod.split(',').map(m => m.trim()).filter(Boolean);
      if (methods.length === 1) {
        const m = methods[0];
        if (m.startsWith('Cartão')) {
          const match = m.match(/Cartão \((\d+)x\)/);
          const installments = match ? parseInt(match[1], 10) : 1;
          entries = [{ method: 'Cartão', amount: total, installments }];
        } else {
          entries = [{ method: m as any, amount: total }];
        }
      } else if (methods.length > 1) {
        const splitAmount = total / methods.length;
        entries = methods.map(m => {
          if (m.startsWith('Cartão')) {
            const match = m.match(/Cartão \((\d+)x\)/);
            const installments = match ? parseInt(match[1], 10) : 1;
            return { method: 'Cartão' as const, amount: splitAmount, installments };
          }
          return { method: m as any, amount: splitAmount };
        });
      }
    }

    const note = sale.notes || relatedSales.find(s => s.notes)?.notes || getStoredSaleNote(tenantId, sale.transactionId) || '';
    const payload: SaleReceiptPayload = {
      tenantId: tenantId || 'local',
      transactionId: sale.transactionId || sale.id || '',
      saleDate: sale.date,
      sellerName: sale.sellerName || currentUser?.name || 'Sistema',
      items,
      totalAmount: total,
      discount,
      surcharge,
      change: sale.change || 0,
      paymentEntries: entries,
      notes: note.trim() || undefined,
      customerPhone: sale.customerPhone || undefined,
      fiscalNote: null
    };

    return { payload, items, total, discount, surcharge, entries, note };
  };

  const handleConfirmPrint = async (
    modeOverride: SaleEscPosMode = 'full',
    copyLabelOverride?: string
  ) => {
    if (isPrintingThermal) return;
    const copyLabel = copyLabelOverride ?? (isViewingHistoryReceipt ? '2ª VIA' : undefined);
    setPrintDocMode(modeOverride);
    setPrintCopyLabel(copyLabel);
    setIsPrintingThermal(true);

    const browserFallback = () => {
      setShowPrintConfirmModal(false);
      window.setTimeout(() => {
        try {
          window.print();
        } catch {
          setPrinterToast({ type: 'error', text: 'Não foi possível abrir a janela de impressão.' });
        }
      }, 320);
    };

    try {
      const payload = buildCurrentReceiptPayload();
      const res = await printSaleDocumentThermal(
        payload,
        settings,
        { mode: modeOverride, copyLabel },
        browserFallback
      );
      if (res.message) {
        setPrinterToast({
          type: res.ok ? (res.method === 'browser_print' ? 'info' : 'success') : 'error',
          text: res.message,
        });
      }
    } catch (e: any) {
      browserFallback();
      setPrinterToast({
        type: 'info',
        text: e?.message ? `${e.message} — abrindo impressão 58mm.` : 'Abrindo impressão 58mm...',
      });
    } finally {
      setIsPrintingThermal(false);
    }
  };

  const handleQuickPrintSecondCopy = async (sale: Sale) => {
    if (isPrintingThermal) return;
    hydrateReceiptFromSale(sale);
    const { payload } = buildPayloadFromSaleRecord(sale);
    setPrintDocMode('full');
    setPrintCopyLabel('2ª VIA');
    setIsPrintingThermal(true);

    const browserFallback = () => {
      window.setTimeout(() => {
        try {
          window.print();
        } catch {
          setPrinterToast({ type: 'error', text: 'Erro ao acionar impressão 58mm.' });
        }
      }, 320);
    };

    try {
      const res = await printSaleDocumentThermal(
        payload,
        settings,
        { mode: 'full', copyLabel: '2ª VIA' },
        browserFallback
      );
      if (res.message) {
        setPrinterToast({
          type: res.ok ? (res.method === 'browser_print' ? 'info' : 'success') : 'error',
          text: res.message,
        });
      }
    } catch (e: any) {
      browserFallback();
      setPrinterToast({
        type: 'info',
        text: e?.message ? `${e.message} — abrindo 2ª via em 58mm.` : 'Abrindo 2ª via em 58mm...',
      });
    } finally {
      setIsPrintingThermal(false);
    }
  };

  const hydrateReceiptFromSale = (sale: Sale) => {
    const relatedSales = sale.transactionId
      ? sales.filter(s => !s.isDeleted && s.transactionId === sale.transactionId)
      : [sale];
    
    // Reconstruct cart items from sales
    const items: CartItem[] = relatedSales.map(s => ({
      product: {
        id: s.productId,
        name: s.productName,
        salePrice: s.originalPrice,
        costPrice: s.costAtSale,
        quantity: 0, // Not needed for receipt
        photo: null
      },
      quantity: s.quantity
    }));

    const total = relatedSales.reduce((acc, s) => acc + s.finalPrice, 0);
    const discount = relatedSales.reduce((acc, s) => acc + s.discount, 0);
    const surcharge = relatedSales.reduce((acc, s) => acc + (s.surcharge || 0), 0);
    
    setLastTransactionItems(items);
    setLastSaleAmount(total);
    setLastDiscount(discount);
    setLastSurcharge(surcharge);
    setLastTransactionId(sale.transactionId || sale.id || '');
    setLastSaleDate(sale.date);
    setLastPaymentMethod(sale.paymentMethod || '');
    setLastSellerName(sale.sellerName || currentUser?.name || 'Sistema');
    setLastCustomerPhone(sale.customerPhone || '');
    
    if (sale.paymentEntriesJson) {
      try {
        setLastPaymentEntries(JSON.parse(sale.paymentEntriesJson));
      } catch (e) {
        setLastPaymentEntries([{ method: 'Dinheiro', amount: total }]);
      }
    } else if (sale.paymentMethod) {
      const methods = sale.paymentMethod.split(',').map(m => m.trim());
      if (methods.length === 1) {
        const m = methods[0];
        if (m.startsWith('Cartão')) {
          const match = m.match(/Cartão \((\d+)x\)/);
          const installments = match ? parseInt(match[1], 10) : 1;
          setLastPaymentEntries([{ method: 'Cartão', amount: total, installments }]);
        } else {
          setLastPaymentEntries([{ method: m as any, amount: total }]);
        }
      } else {
        const splitAmount = total / methods.length;
        const entries = methods.map(m => {
          if (m.startsWith('Cartão')) {
            const match = m.match(/Cartão \((\d+)x\)/);
            const installments = match ? parseInt(match[1], 10) : 1;
            return { method: 'Cartão' as const, amount: splitAmount, installments };
          }
          return { method: m as any, amount: splitAmount };
        });
        setLastPaymentEntries(entries);
      }
    } else {
      setLastPaymentEntries([{ method: 'Dinheiro', amount: total }]);
    }
    
    setLastChange(sale.change || 0);
    const existingNote = sale.notes || relatedSales.find(s => s.notes)?.notes || getStoredSaleNote(tenantId, sale.transactionId) || '';
    setLastReceiptNotes(existingNote);
    setEmittedFiscalNote(null);
  };

  const openHistoryReceiptModal = (sale: Sale) => {
    hydrateReceiptFromSale(sale);
    setWhatsAppPhoneInput(sale.customerPhone ? formatBrazilianPhoneMask(sale.customerPhone) : '');
    setWhatsAppPhoneError(null);
    setWhatsAppShareFeedback(null);
    setAutoSavedReceiptInfo(null);
    setShowWhatsAppPanel(false);
    setIsViewingHistoryReceipt(true);
    setShowPrintConfirmModal(true);
  };

  const handleRefreshHistory = async () => {
    if (isRefreshingHistory) return;
    setIsRefreshingHistory(true);
    try {
      await onRefreshSales?.();
    } finally {
      setTimeout(() => setIsRefreshingHistory(false), 350);
    }
  };

  const categories = useMemo(() => {
    const cats = new Set<string>();
    products.forEach(p => {
      if (p.category && p.category.trim()) cats.add(p.category.trim());
    });
    return ['Todos', 'Mais Vendidos', ...Array.from(cats)];
  }, [products]);

  const { sortedProducts, topSellers } = useMemo(() => {
    const salesCount: Record<string, number> = {};
    sales.forEach(sale => {
      salesCount[sale.productId] = (salesCount[sale.productId] || 0) + sale.quantity;
    });

    let filtered = products.filter(p => p.quantity > 0);

    if (selectedCategory === 'Mais Vendidos') {
      filtered = filtered.filter(p => (salesCount[p.id] || 0) > 0);
    } else if (selectedCategory !== 'Todos') {
      filtered = filtered.filter(p => p.category?.toLowerCase() === selectedCategory.toLowerCase());
    }

    if (productSearch.trim()) {
      const q = productSearch.toLowerCase().trim();
      filtered = filtered.filter(p => 
        p.name.toLowerCase().includes(q) || 
        (p.barcode && p.barcode.includes(q)) ||
        (p.id && p.id.toLowerCase().includes(q))
      );
    }

    const sorted = [...filtered].sort((a, b) => (salesCount[b.id] || 0) - (salesCount[a.id] || 0));
    
    // Identifica os IDs dos top 3 mais vendidos
    const topIds = sorted
      .filter(p => (salesCount[p.id] || 0) > 0)
      .slice(0, 3)
      .map(p => p.id);

    return { sortedProducts: sorted, topSellers: topIds };
  }, [products, sales, productSearch, selectedCategory]);

  const totalVolumes = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.quantity, 0);
  }, [cart]);

  const formattedPosDate = useMemo(() => {
    const days = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
    const dayName = days[currentTime.getDay()];
    const dateStr = currentTime.toLocaleDateString('pt-BR');
    const timeStr = currentTime.toLocaleTimeString('pt-BR');
    return `${dayName} · ${dateStr} · ${timeStr}`;
  }, [currentTime]);

  const quickCashValues = useMemo(() => {
    if (finalTotal <= 0) return [];
    const vals = [Math.ceil(finalTotal)];
    [10, 20, 50, 100, 200].forEach(note => {
      if (note >= finalTotal && !vals.includes(note)) vals.push(note);
    });
    const round10 = Math.ceil(finalTotal / 10) * 10;
    if (round10 > finalTotal && !vals.includes(round10)) vals.push(round10);
    const round50 = Math.ceil(finalTotal / 50) * 50;
    if (round50 > finalTotal && !vals.includes(round50)) vals.push(round50);
    return vals.sort((a, b) => a - b).slice(0, 5);
  }, [finalTotal]);

  useEffect(() => {
    setHighlightedProductIndex(0);
  }, [productSearch, selectedCategory]);

  useEffect(() => {
    if (highlightedProductIndex >= sortedProducts.length && sortedProducts.length > 0) {
      setHighlightedProductIndex(sortedProducts.length - 1);
    }
  }, [sortedProducts.length, highlightedProductIndex]);

  useEffect(() => {
    if (cart.length === 0) {
      setSelectedCartIndex(0);
    } else if (selectedCartIndex >= cart.length) {
      setSelectedCartIndex(cart.length - 1);
    }
  }, [cart.length, selectedCartIndex]);

  const toggleLayout = () => {
    const modes: ('small' | 'medium' | 'list')[] = ['small', 'medium', 'list'];
    const nextIndex = (modes.indexOf(layoutMode) + 1) % modes.length;
    const newMode = modes[nextIndex];
    setLayoutMode(newMode);
    onUpdateSettings({ ...settings, salesLayout: newMode });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (sortedProducts.length > 0) {
        setHighlightedProductIndex(prev => (prev + 1) % sortedProducts.length);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (sortedProducts.length > 0) {
        setHighlightedProductIndex(prev => (prev - 1 + sortedProducts.length) % sortedProducts.length);
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const query = productSearch.trim();
      if (!query) {
        const selectedProd = sortedProducts[highlightedProductIndex];
        if (selectedProd && selectedProd.quantity > 0) {
          playBeepSound();
          addToCart(selectedProd);
        } else if (cart.length > 0 && !showCheckoutModal) {
          setPaymentEntries([{ method: 'Dinheiro', amount: finalTotal }]);
          setShowCheckoutModal(true);
        }
        return;
      }
      
      // 1. Tenta match exato por código de barras
      const matchBarcode = products.find(p => p.barcode && p.barcode.trim() === query);
      if (matchBarcode) {
        if (matchBarcode.quantity > 0) {
          playBeepSound();
          addToCart(matchBarcode);
          setProductSearch('');
        } else {
          alert(`Produto "${matchBarcode.name}" está sem estoque.`);
        }
        return;
      }

      // 2. Tenta match exato por nome
      const matchName = products.find(p => p.name.toLowerCase() === query.toLowerCase());
      if (matchName) {
        if (matchName.quantity > 0) {
          playBeepSound();
          addToCart(matchName);
          setProductSearch('');
        } else {
          alert(`Produto "${matchName.name}" está sem estoque.`);
        }
        return;
      }

      // 3. Adiciona o produto destacado na busca (ou o único/primeiro item filtrado)
      if (sortedProducts.length > 0) {
        const target = sortedProducts[highlightedProductIndex] || sortedProducts[0];
        if (target && target.quantity > 0) {
          playBeepSound();
          addToCart(target);
          setProductSearch('');
        }
      }
    }
  };

  // Atalhos de Teclado Globais de Frente de Caixa (100% operável por teclado)
  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (isAuthModalOpen || showCheckoutModal || isTerminalsModalOpen || showFiscalDanfeModal || priceEditTarget) return;

      if (showPrintConfirmModal) {
        const modalActiveTag = (document.activeElement?.tagName || '').toUpperCase();
        if (e.key === 'Escape') {
          e.preventDefault();
          if (showWhatsAppPanel) {
            setShowWhatsAppPanel(false);
          } else {
            setShowPrintConfirmModal(false);
            setEmittedFiscalNote(null);
          }
        } else if (e.key === 'Enter' && !showWhatsAppPanel && modalActiveTag !== 'TEXTAREA' && modalActiveTag !== 'INPUT') {
          e.preventDefault();
          handleConfirmPrint();
        }
        return;
      }

      if (showShortcutsHelp) {
        if (e.key === 'Escape' || e.key === 'F1') {
          e.preventDefault();
          setShowShortcutsHelp(false);
        }
        return;
      }

      const activeTag = (document.activeElement?.tagName || '').toUpperCase();
      const isTypingInInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      if (e.key === 'F1') {
        e.preventDefault();
        setShowShortcutsHelp(prev => !prev);
      } else if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F3') {
        e.preventDefault();
        if (cart.length > 0) {
          if (document.activeElement instanceof HTMLElement && isTypingInInput) {
            document.activeElement.blur();
          }
          const nextIdx = (selectedCartIndex + 1) % cart.length;
          setSelectedCartIndex(nextIdx);
          setLastAddedProduct(cart[nextIdx].product);
        }
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (cart.length > 0) {
          if (window.confirm('Deseja realmente cancelar este cupom e limpar todos os itens?')) {
            setCart([]);
            setLastAddedProduct(null);
          }
        }
      } else if (e.key === 'F6') {
        e.preventDefault();
        if (categories.length > 0) {
          const curIdx = categories.indexOf(selectedCategory);
          const nextCat = categories[(curIdx + 1) % categories.length];
          setSelectedCategory(nextCat);
        }
      } else if (e.key === 'F7') {
        e.preventDefault();
        setShowHistory(prev => !prev);
      } else if (e.key === 'F8') {
        e.preventDefault();
        toggleLayout();
      } else if (e.key === 'F9') {
        e.preventDefault();
        togglePosTheme();
      } else if (e.key === 'F10') {
        e.preventDefault();
        if (cart.length > 0 && !showCheckoutModal) {
          setPaymentEntries([{ method: 'Dinheiro', amount: finalTotal }]);
          setShowCheckoutModal(true);
        }
      } else if (e.key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.ctrlKey && e.key === 'ArrowDown' && cart.length > 0) {
        e.preventDefault();
        const nextIdx = (selectedCartIndex + 1) % cart.length;
        setSelectedCartIndex(nextIdx);
        setLastAddedProduct(cart[nextIdx].product);
      } else if (e.ctrlKey && e.key === 'ArrowUp' && cart.length > 0) {
        e.preventDefault();
        const prevIdx = (selectedCartIndex - 1 + cart.length) % cart.length;
        setSelectedCartIndex(prevIdx);
        setLastAddedProduct(cart[prevIdx].product);
      } else if (!isTypingInInput && !showHistory) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (sortedProducts.length > 0) {
            setHighlightedProductIndex(prev => (prev + 1) % sortedProducts.length);
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (sortedProducts.length > 0) {
            setHighlightedProductIndex(prev => (prev - 1 + sortedProducts.length) % sortedProducts.length);
          }
        } else if (e.key === 'Enter') {
          if (sortedProducts.length > 0) {
            e.preventDefault();
            const target = sortedProducts[highlightedProductIndex] || sortedProducts[0];
            if (target && target.quantity > 0) {
              playBeepSound();
              addToCart(target);
            }
          }
        } else if ((e.key === '+' || e.key === '=') && cart[selectedCartIndex]) {
          e.preventDefault();
          updateCartQuantity(cart[selectedCartIndex].product.id, 1);
        } else if (e.key === '-' && cart[selectedCartIndex]) {
          e.preventDefault();
          updateCartQuantity(cart[selectedCartIndex].product.id, -1);
        } else if (e.key === 'Delete' && cart[selectedCartIndex]) {
          e.preventDefault();
          removeFromCart(cart[selectedCartIndex].product.id);
        }
      }

      if (e.key === 'Escape') {
        if (isScannerOpen) {
          stopScanner();
        } else if (showHistory) {
          setShowHistory(false);
        } else if (productSearch) {
          setProductSearch('');
        } else if (isFullscreen) {
          toggleFullscreen();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeys);
    return () => window.removeEventListener('keydown', handleGlobalKeys);
  }, [
    cart,
    finalTotal,
    showCheckoutModal,
    showHistory,
    isScannerOpen,
    isAuthModalOpen,
    priceEditTarget,
    isTerminalsModalOpen,
    showFiscalDanfeModal,
    showPrintConfirmModal,
    showWhatsAppPanel,
    showShortcutsHelp,
    isFullscreen,
    productSearch,
    sortedProducts,
    highlightedProductIndex,
    selectedCartIndex,
    categories,
    selectedCategory,
    layoutMode
  ]);

  const formatHistoryDateTime = (dateStr: string) => {
    const parsed = new Date(dateStr);
    if (isNaN(parsed.getTime())) return dateStr;
    const dd = String(parsed.getDate()).padStart(2, '0');
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const yyyy = parsed.getFullYear();
    const hh = String(parsed.getHours()).padStart(2, '0');
    const min = String(parsed.getMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
  };

  // Filtra estritamente apenas as vendas realizadas pelo usuário atualmente logado
  const currentUserSales = useMemo(() => {
    const activeSales = sales.filter(s => !s.isDeleted);
    if (!currentUser) return [];

    const norm = (v?: string | null) => (v || '').trim().toLowerCase();
    const currentIds = new Set<string>();
    const currentNames = new Set<string>();
    const knownOtherIds = new Set<string>();

    const addId = (set: Set<string>, v?: string | null) => {
      const clean = (v || '').trim();
      if (clean) set.add(clean);
    };

    addId(currentIds, currentUser.id);
    addId(currentIds, (currentUser as any).userId);
    if (norm(currentUser.name)) currentNames.add(norm(currentUser.name));

    const linkedEmployeeIds = new Set<string>();
    teamEmployees.forEach((emp: any) => {
      const matchesCurrent =
        (emp.id && currentIds.has(String(emp.id).trim())) ||
        (emp.userId && currentIds.has(String(emp.userId).trim())) ||
        (norm(emp.name) && currentNames.has(norm(emp.name)));

      if (matchesCurrent) {
        addId(currentIds, emp.id);
        addId(currentIds, emp.userId);
        addId(linkedEmployeeIds, emp.id);
        addId(linkedEmployeeIds, emp.userId);
        if (norm(emp.name)) currentNames.add(norm(emp.name));
      } else {
        addId(knownOtherIds, emp.id);
        addId(knownOtherIds, emp.userId);
      }
    });

    if (currentUser.role === 'admin') {
      addId(currentIds, 'admin');
      addId(currentIds, 'admin_master');
      addId(currentIds, tenantId);
      settings?.users?.forEach((u) => {
        if (u.role === 'admin') {
          addId(currentIds, u.id);
          if (norm(u.name)) currentNames.add(norm(u.name));
        } else if (!currentIds.has(u.id) && !currentNames.has(norm(u.name))) {
          addId(knownOtherIds, u.id);
        }
      });
    } else {
      settings?.users?.forEach((u) => {
        if (u.id !== currentUser.id && !linkedEmployeeIds.has(u.id) && !currentNames.has(norm(u.name))) {
          addId(knownOtherIds, u.id);
        }
      });
    }

    return activeSales.filter((sale) => {
      const sid = (sale.sellerId || '').trim();
      const sname = norm(sale.sellerName);

      if (sid) {
        if (currentIds.has(sid)) return true;
        if (knownOtherIds.has(sid)) return false;
      }

      if (sname && currentNames.has(sname)) {
        return true;
      }

      return false;
    });
  }, [sales, currentUser, teamEmployees, settings?.users, tenantId]);

  const filteredHistoryGroups = useMemo(() => {
    const groupsMap = new Map<string, {
      key: string;
      cupomCode: string;
      date: string;
      items: Sale[];
      primarySale: Sale;
      itemTitle: string;
      paymentMethod: string;
      totalFinalPrice: number;
      formattedDate: string;
    }>();

    currentUserSales.forEach((sale) => {
      const key = (sale.transactionId && sale.transactionId.trim()) ? sale.transactionId.trim() : sale.id;
      const existing = groupsMap.get(key);
      if (existing) {
        existing.items.push(sale);
        existing.totalFinalPrice += sale.finalPrice || 0;
      } else {
        groupsMap.set(key, {
          key,
          cupomCode: (sale.transactionId && sale.transactionId.trim()) || sale.id,
          date: sale.date,
          items: [sale],
          primarySale: sale,
          itemTitle: sale.productName || 'Item sem nome',
          paymentMethod: sale.paymentMethod || 'Dinheiro',
          totalFinalPrice: sale.finalPrice || 0,
          formattedDate: formatHistoryDateTime(sale.date)
        });
      }
    });

    const groups = Array.from(groupsMap.values()).map((group) => {
      const firstItemName = group.items[0]?.productName || 'Item sem nome';
      const extraCount = group.items.length - 1;
      return {
        ...group,
        itemTitle: extraCount > 0 ? `${firstItemName} (+${extraCount} ${extraCount === 1 ? 'item' : 'itens'})` : firstItemName
      };
    });

    const q = historySearch.trim().toLowerCase();
    const filtered = q
      ? groups.filter((group) =>
          group.cupomCode.toLowerCase().includes(q) ||
          group.formattedDate.toLowerCase().includes(q) ||
          group.paymentMethod.toLowerCase().includes(q) ||
          group.items.some((item) => (item.productName || '').toLowerCase().includes(q))
        )
      : groups;

    return filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [currentUserSales, historySearch]);

  const totalHistoryRevenue = useMemo(() => {
    return filteredHistoryGroups.reduce((acc, g) => acc + g.totalFinalPrice, 0);
  }, [filteredHistoryGroups]);

  const storeDisplayLabel = useMemo(() => {
    return (settings.storeTradeName || settings.storeName || '').trim();
  }, [settings.storeTradeName, settings.storeName]);

  return (
    <div className={`w-full min-h-0 ${
      isFullscreen 
        ? `${posTheme === 'dark' ? 'bg-slate-950' : 'bg-slate-100'} fixed inset-0 z-[9990] p-2 sm:p-3 w-screen h-[100dvh] flex flex-col overflow-hidden select-none` 
        : 'flex-1 min-h-0 h-full flex flex-col overflow-hidden'
    }`}>
      {showHistory ? (
        <div className="flex-1 min-h-0 flex flex-col bg-[#F3F6FA] -m-3 sm:-m-5 overflow-hidden animate-in fade-in duration-200">
          {/* Header Superior Branco */}
          <header className="bg-white border-b border-slate-200/70 px-3 sm:px-6 h-14 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="p-2 -ml-1 text-slate-800 hover:bg-slate-100 rounded-full active:scale-95 transition-all cursor-pointer"
                title="Voltar para vendas"
              >
                <ArrowLeft size={21} strokeWidth={2.2} />
              </button>
              <h2 className="text-[19px] font-medium text-slate-900 tracking-tight truncate">
                Histórico de vendas
              </h2>
            </div>

            <button
              type="button"
              onClick={handleRefreshHistory}
              disabled={isRefreshingHistory}
              className="p-2 -mr-1 text-slate-800 hover:bg-slate-100 rounded-full active:scale-95 transition-all cursor-pointer disabled:opacity-60"
              title="Atualizar vendas"
            >
              <RotateCw size={20} strokeWidth={2.2} className={isRefreshingHistory ? 'animate-spin' : ''} />
            </button>
          </header>

          {/* Conteúdo Centralizado Responsivo (Mobile + Desktop) */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
            <div className="max-w-3xl w-full mx-auto px-3.5 sm:px-6 py-3.5 pb-24 space-y-3">
              {/* Barra de Busca */}
              <div className="bg-white rounded-2xl border border-slate-200/60 shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-3.5 py-2.5 flex items-center gap-2.5 focus-within:border-slate-300 focus-within:ring-2 focus-within:ring-slate-900/5 transition-all">
                <Search className="text-slate-400 shrink-0" size={18} strokeWidth={2} />
                <input
                  type="text"
                  placeholder="Buscar por data, nº do cupom ou item"
                  value={historySearch}
                  onChange={e => setHistorySearch(e.target.value)}
                  className="w-full bg-transparent border-none outline-none py-0.5 text-[14px] text-slate-800 placeholder:text-slate-400"
                />
                {historySearch && (
                  <button
                    type="button"
                    onClick={() => setHistorySearch('')}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              {/* Resumo de Quantidade & Valor Total */}
              <div className="bg-white rounded-2xl border border-slate-200/60 shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-slate-500">
                  {filteredHistoryGroups.length} venda(s)
                </span>
                <span className="text-[15px] font-bold text-slate-900 tabular-nums">
                  {formatCurrency(totalHistoryRevenue)}
                </span>
              </div>

              {/* Lista de Cards de Venda */}
              {filteredHistoryGroups.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/60 shadow-[0_1px_3px_rgba(15,23,42,0.04)] py-12 px-6 text-center flex flex-col items-center gap-2">
                  <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-1">
                    <Receipt size={20} />
                  </div>
                  <p className="text-sm font-semibold text-slate-700">
                    Nenhuma venda encontrada
                  </p>
                  <p className="text-xs text-slate-400 max-w-xs">
                    {historySearch.trim()
                      ? 'Nenhum cupom encontrado para essa busca.'
                      : `Ainda não há vendas registradas para ${currentUser?.name || 'este usuário'}.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredHistoryGroups.map((group) => (
                    <div
                      key={group.key}
                      onClick={() => openHistoryReceiptModal(group.primarySale)}
                      className="bg-white rounded-2xl border border-slate-200/60 shadow-[0_1px_4px_rgba(15,23,42,0.04)] px-4 py-3.5 cursor-pointer hover:border-slate-300/80 active:scale-[0.99] transition-all"
                    >
                      {/* Linha Superior: Badge CUPOM + Data/Hora */}
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#F1F5F9] text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                          CUPOM {group.cupomCode}
                        </span>
                        <span className="text-[12px] font-medium text-slate-400 tabular-nums shrink-0">
                          {group.formattedDate}
                        </span>
                      </div>

                      {/* Linha Principal: Info à esquerda + Lixeira vermelha à direita */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-[15px] font-bold text-slate-900 truncate leading-snug">
                            {group.itemTitle}
                          </p>
                          <p className="text-[12.5px] text-slate-500 truncate leading-snug">
                            {group.paymentMethod}
                            {storeDisplayLabel ? ` • ${storeDisplayLabel}` : ''}
                          </p>
                          <p className="text-[15px] font-extrabold text-[#16A34A] tabular-nums pt-0.5 leading-snug">
                            {formatCurrency(group.totalFinalPrice)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickPrintSecondCopy(group.primarySale);
                            }}
                            disabled={isPrintingThermal}
                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-xl active:scale-90 transition-all disabled:opacity-50 cursor-pointer"
                            title="Imprimir 2ª via"
                          >
                            <Printer size={18} strokeWidth={2} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              initiateCancelSale(group.items);
                            }}
                            disabled={isCancelling === group.key}
                            className="p-2 text-red-500 hover:bg-red-50 rounded-xl active:scale-90 transition-all disabled:opacity-50 cursor-pointer"
                            title="Cancelar venda"
                          >
                            {isCancelling === group.key ? (
                              <Loader2 className="animate-spin text-red-500" size={19} />
                            ) : (
                              <Trash2 size={19} strokeWidth={2} />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col h-full overflow-hidden">
          {/* --- LAYOUT DESKTOP (AJUSTADO À TELA VISÍVEL SEM SCROLL / TELA CHEIA) --- */}
          <div className="hidden lg:flex flex-col gap-2.5 h-full min-h-0 overflow-hidden w-full">
            <PosHeader
              cartLength={cart.length}
              totalVolumes={totalVolumes}
              formattedPosDate={formattedPosDate}
              currentUser={currentUser}
              selectedSellerId={selectedSellerId}
              setSelectedSellerId={setSelectedSellerId}
              teamEmployees={teamEmployees}
              settings={settings}
              isFiscalModeActive={isFiscalModeActive}
              onOpenHistory={() => setShowHistory(true)}
              isCompressingBanner={isCompressingBanner}
              bannerInputRef={bannerInputRef}
              onBannerUpload={handleBannerUpload}
              onInitiateRemoveBanner={initiateRemoveBanner}
              onFocusSearch={() => {
                searchInputRef.current?.focus();
                searchInputRef.current?.select();
              }}
              onClearCart={() => {
                if (cart.length > 0 && window.confirm('Deseja realmente cancelar este cupom e limpar todos os itens?')) {
                  setCart([]);
                  setLastAddedProduct(null);
                }
              }}
              onOpenCheckout={() => {
                if (cart.length > 0) {
                  setPaymentEntries([{ method: 'Dinheiro', amount: finalTotal }]);
                  setShowCheckoutModal(true);
                }
              }}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
              theme={posTheme}
              onToggleTheme={togglePosTheme}
              terminalNumber={terminalNumber}
              terminalName={terminalName}
              totalActiveTerminals={totalActiveTerminals}
              onOpenTerminalsModal={() => setIsTerminalsModalOpen(true)}
              onSwitchUserRequest={handleRequestSwitchUser}
              onOpenShortcutsHelp={() => setShowShortcutsHelp(true)}
              printerConnected={printerStatus.connected}
              onOpenPrinterModal={() => setIsPrinterModalOpen(true)}
            />

            {/* Banner Clean de Dispensação Médica para Farmácias */}
            {settings?.businessSegment === 'farmacia' && (
              <div className="flex items-center justify-between px-3.5 py-1.5 bg-gradient-to-r from-teal-500/10 via-emerald-500/10 to-teal-500/5 border border-teal-500/20 rounded-xl shrink-0">
                <div className="flex items-center gap-2.5">
                  <img 
                    src="https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=120&q=80" 
                    alt="Farmácia" 
                    className="w-6 h-6 rounded-lg object-cover border border-teal-300 shadow-2xs" 
                  />
                  <span className="text-[10px] font-black uppercase text-teal-900 tracking-wider">
                    Balcão Farmacêutico · Dispensação de Medicamentos & Prescrições
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[8px] font-mono font-bold uppercase text-teal-700">
                  <span className="px-2 py-0.5 rounded-md bg-teal-100/80 border border-teal-300">
                    Bipagem EAN Ativa
                  </span>
                </div>
              </div>
            )}

            {/* GRID PRINCIPAL DO PDV DE MERCADO (DESKTOP) */}
            <div className="grid grid-cols-12 gap-2.5 flex-1 min-h-0 overflow-hidden">
              {/* Coluna Esquerda: A Bobina / Cupom Fiscal Eletrônico (5 Colunas) */}
              <div className="col-span-5 h-full min-h-0 overflow-hidden">
                <PosTicket
                  cart={cart}
                  cartTotal={cartTotal}
                  totalDiscount={totalDiscount}
                  totalSurcharge={totalSurcharge}
                  finalTotal={finalTotal}
                  cartCost={cartCost}
                  cartProfit={cartProfit}
                  profitMarginPercent={profitMarginPercent}
                  isCartInLoss={isCartInLoss}
                  crossSellSuggestions={crossSellSuggestions}
                  totalVolumes={totalVolumes}
                  storeName={settings.storeName}
                  onUpdateQuantity={updateCartQuantity}
                  onRemoveFromCart={removeFromCart}
                  onClearCart={() => {
                    if (cart.length > 0 && window.confirm('Deseja realmente cancelar este cupom e limpar todos os itens?')) {
                      setCart([]);
                      setLastAddedProduct(null);
                    }
                  }}
                  onAddToCart={addToCart}
                  onSelectProduct={(p) => setLastAddedProduct(p)}
                  onOpenCheckout={() => {
                    if (cart.length > 0) {
                      setPaymentEntries([{ method: 'Dinheiro', amount: finalTotal }]);
                      setShowCheckoutModal(true);
                    }
                  }}
                  theme={posTheme}
                  terminalNumber={terminalNumber}
                  terminalName={terminalName}
                  selectedCartIndex={selectedCartIndex}
                  onSelectCartIndex={(idx) => setSelectedCartIndex(idx)}
                  onEditItemPrice={initiateEditCartItemPrice}
                />
              </div>

              {/* Coluna Direita: Display do Scanner + Bipagem + Catálogo Rápido PLU (7 Colunas) */}
              <div className="col-span-7 h-full min-h-0 overflow-hidden">
                <PosScannerCatalog
                  products={products}
                  sortedProducts={sortedProducts}
                  topSellers={topSellers}
                  lastAddedProduct={lastAddedProduct}
                  productSearch={productSearch}
                  setProductSearch={setProductSearch}
                  selectedCategory={selectedCategory}
                  setSelectedCategory={setSelectedCategory}
                  categories={categories}
                  layoutMode={layoutMode}
                  onToggleLayout={toggleLayout}
                  searchInputRef={searchInputRef}
                  onSearchKeyDown={handleSearchKeyDown}
                  onStartScanner={startScanner}
                  onAddToCart={(p) => {
                    playBeepSound();
                    addToCart(p);
                  }}
                  cartLength={cart.length}
                  theme={posTheme}
                  terminalNumber={terminalNumber}
                  terminalName={terminalName}
                  highlightedProductIndex={highlightedProductIndex}
                  onSelectHighlightIndex={(idx) => setHighlightedProductIndex(idx)}
                />
              </div>
            </div>

            {/* BARRA FIXA E VISÍVEL DE ATALHOS DO TECLADO (OPERAÇÃO 100% SEM MOUSE) */}
            <div className={`px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2 shrink-0 text-[9.5px] font-mono transition-colors ${
              posTheme === 'dark'
                ? 'bg-slate-900 border-slate-800 text-slate-300'
                : 'bg-white border-slate-200 text-slate-700 shadow-2xs'
            }`}>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowShortcutsHelp(true)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-bold border cursor-pointer transition-colors ${
                    posTheme === 'dark'
                      ? 'bg-blue-500/20 text-blue-300 border-blue-500/30 hover:bg-blue-500/30'
                      : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  <Keyboard size={11} />
                  <span>F1</span>
                  <span className="font-sans font-semibold">Ajuda</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    searchInputRef.current?.focus();
                    searchInputRef.current?.select();
                  }}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                    posTheme === 'dark' ? 'bg-slate-800 border-slate-700 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <strong className={posTheme === 'dark' ? 'text-emerald-400' : 'text-emerald-700'}>F2</strong>
                  <span className="font-sans">Buscar</span>
                </button>
                <span className="inline-flex items-center gap-1 px-1 py-0.5">
                  <kbd className={`px-1 rounded border ${posTheme === 'dark' ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>↑↓</kbd>
                  <span className="font-sans">Produto</span>
                  <kbd className={`px-1 rounded border ${posTheme === 'dark' ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>Enter</kbd>
                  <span className="font-sans">Add</span>
                </span>
                <span className="inline-flex items-center gap-1 px-1 py-0.5">
                  <kbd className={`px-1 rounded border ${posTheme === 'dark' ? 'bg-slate-800 border-slate-700 text-blue-300' : 'bg-blue-50 border-blue-200 text-blue-700'}`}>F3</kbd>
                  <span className="font-sans">Item</span>
                  <kbd className={`px-1 rounded border ${posTheme === 'dark' ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>+ / - / Del</kbd>
                  <span className="font-sans">Qtd/Rem</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (categories.length > 0) {
                      const curIdx = categories.indexOf(selectedCategory);
                      setSelectedCategory(categories[(curIdx + 1) % categories.length]);
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                    posTheme === 'dark' ? 'bg-slate-800 border-slate-700 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <strong>F6</strong>
                  <span className="font-sans">Categoria</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistory(true)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                    posTheme === 'dark' ? 'bg-slate-800 border-slate-700 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <strong>F7</strong>
                  <span className="font-sans">Histórico</span>
                </button>
                <button
                  type="button"
                  onClick={toggleLayout}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                    posTheme === 'dark' ? 'bg-slate-800 border-slate-700 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <strong>F8</strong>
                  <span className="font-sans">Layout</span>
                </button>
                <button
                  type="button"
                  onClick={togglePosTheme}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                    posTheme === 'dark' ? 'bg-slate-800 border-slate-700 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <strong>F9</strong>
                  <span className="font-sans">Tema</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (cart.length > 0 && window.confirm('Deseja realmente cancelar este cupom e limpar todos os itens?')) {
                      setCart([]);
                      setLastAddedProduct(null);
                    }
                  }}
                  disabled={cart.length === 0}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer disabled:opacity-40 transition-colors ${
                    posTheme === 'dark' ? 'bg-slate-800 border-slate-700 hover:bg-slate-700' : 'bg-slate-100 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <strong className="text-red-400">F4</strong>
                  <span className="font-sans">Limpar</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (cart.length > 0) {
                      setPaymentEntries([{ method: 'Dinheiro', amount: finalTotal }]);
                      setShowCheckoutModal(true);
                    }
                  }}
                  disabled={cart.length === 0}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-bold cursor-pointer disabled:opacity-40 transition-colors ${
                    posTheme === 'dark'
                      ? 'bg-emerald-950 text-emerald-300 border-emerald-700 hover:bg-emerald-900'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200'
                  }`}
                >
                  <span>F10</span>
                  <span className="font-sans">Receber</span>
                </button>
              </div>
              <div className="hidden xl:flex items-center gap-1.5 shrink-0 opacity-80">
                <kbd className={`px-1.5 py-0.5 rounded border ${posTheme === 'dark' ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>Alt+1..9</kbd>
                <span className="font-sans">Abas do Sistema</span>
              </div>
            </div>
          </div>

          {/* --- LAYOUT MOBILE (CARDS CORRIGIDOS PARA GRADE E LISTA) --- */}
          <div className="lg:hidden flex flex-col gap-2 flex-1 min-h-0 relative">
            <div className="flex items-center justify-between px-0.5 shrink-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-black text-slate-800 uppercase tracking-tighter flex items-center gap-1.5">
                  <ShoppingCart size={16} className="text-emerald-600" /> VENDAS
                </h2>
                <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                  ({sortedProducts.length})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsPrinterModalOpen(true)}
                  className={`px-2.5 h-8 rounded-xl border active:scale-90 transition-all shadow-xs flex items-center gap-1.5 text-[10px] font-black uppercase ${
                    printerStatus.connected
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                  title={printerStatus.connected ? 'Impressora conectada' : 'Conectar impressora 58mm'}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${printerStatus.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                  <Printer size={14} />
                  <span>{printerStatus.connected ? 'BT OK' : 'BT'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistory(true)}
                  className="p-2 text-slate-500 hover:text-slate-700 bg-white border border-slate-200 rounded-xl active:scale-90 transition-all shadow-xs"
                  title="Histórico de Vendas"
                >
                  <History size={15} />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative flex-1 min-w-0">
                <ScanBarcode className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                <input 
                  type="text" 
                  placeholder="BIPAR CÓDIGO OU NOME..." 
                  className="w-full h-9 pl-8 pr-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 shadow-xs outline-none focus:border-emerald-500 transition-all uppercase placeholder:text-slate-400 placeholder:text-[10px]" 
                  value={productSearch} 
                  onChange={(e) => setProductSearch(e.target.value)} 
                />
              </div>
              <button
                type="button"
                onClick={() => startScanner('search')}
                className="w-9 h-9 bg-slate-900 text-white rounded-xl shadow-xs active:scale-95 shrink-0 flex items-center justify-center"
                title="Ler código com câmera"
              >
                <Search size={15} />
              </button>
              <button
                type="button"
                onClick={toggleLayout}
                className="h-9 px-2.5 bg-white text-slate-600 hover:text-slate-900 transition-colors rounded-xl shadow-xs active:scale-95 shrink-0 border border-slate-200 flex items-center gap-1 text-[10px] font-bold uppercase"
                title="Alternar entre Grade Compacta, Grade Grande e Lista"
              >
                {layoutMode === 'small' && <Grid size={14} />}
                {layoutMode === 'medium' && <LayoutGrid size={14} />}
                {layoutMode === 'list' && <Rows size={14} />}
                <span>{layoutMode === 'list' ? 'Lista' : layoutMode === 'small' ? '3x' : '2x'}</span>
              </button>
            </div>

            {/* --- GRID / LISTA DE VENDAS MOBILE --- */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5 pb-40">
              {sortedProducts.length === 0 ? (
                <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-slate-400 gap-2 py-10 text-center">
                  <Package size={28} className="text-slate-300" />
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Nenhum produto encontrado</p>
                  <p className="text-[11px] text-slate-400">Tente outro nome ou código de barras</p>
                </div>
              ) : (
                <div className={`grid content-start auto-rows-max ${
                  layoutMode === 'small' ? 'grid-cols-3 gap-1.5' :
                  layoutMode === 'medium' ? 'grid-cols-2 gap-2.5' :
                  'grid-cols-1 gap-2'
                }`}>
                  {sortedProducts.map(product => {
                    const isTopSeller = topSellers.includes(product.id);
                    const eff = getProductEffectivePrice(product);
                    const thumbUrl = !failedPhotoIds[product.id]
                      ? ((product.photo && product.photo.trim()) || (product.additionalPhotos?.[0] && product.additionalPhotos[0].trim()) || '')
                      : '';
                    const stockBadgeClass =
                      product.quantity <= 0 ? 'bg-red-500 text-white' :
                      product.quantity <= 2 ? 'bg-amber-500 text-white' :
                      'bg-slate-100 text-slate-700';

                    if (layoutMode === 'list') {
                      return (
                        <button
                          type="button"
                          key={product.id}
                          onClick={() => addToCart(product)}
                          className={`w-full bg-white border rounded-xl p-2 flex items-center gap-2.5 text-left shadow-xs active:scale-[0.98] transition-all group ${
                            isTopSeller ? 'border-emerald-400 bg-emerald-50/30' : 'border-slate-200'
                          }`}
                        >
                          <div className="w-12 h-12 bg-slate-50 rounded-lg border border-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={product.name}
                                className="w-full h-full object-contain p-0.5"
                                referrerPolicy="no-referrer"
                                onError={() => setFailedPhotoIds(prev => (prev[product.id] ? prev : { ...prev, [product.id]: true }))}
                              />
                            ) : (
                              <Package size={18} className="text-slate-300" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <h3 className="text-xs font-bold text-slate-800 uppercase truncate leading-tight">
                              {product.name}
                            </h3>
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${stockBadgeClass}`}>
                                Est: {product.quantity}
                              </span>
                              {product.category && (
                                <span className="text-[10px] text-slate-400 truncate">
                                  {product.category}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center gap-2">
                            <div className="text-right">
                              <p className="text-sm font-black text-emerald-600 tabular-nums whitespace-nowrap leading-tight">
                                {formatCurrency(eff)}
                              </p>
                              {eff < product.salePrice && (
                                <p className="text-[10px] text-slate-400 line-through tabular-nums leading-tight">
                                  {formatCurrency(product.salePrice)}
                                </p>
                              )}
                            </div>
                            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                              <Plus size={14} />
                            </div>
                          </div>
                        </button>
                      );
                    }

                    return (
                      <button
                        type="button"
                        key={product.id}
                        onClick={() => addToCart(product)}
                        className={`w-full bg-white border rounded-xl text-left shadow-xs active:scale-95 transition-all flex flex-col justify-between overflow-hidden relative group ${
                          layoutMode === 'small' ? 'p-1.5' : 'p-2'
                        } ${
                          isTopSeller ? 'border-emerald-400 bg-emerald-50/30' : 'border-slate-200'
                        }`}
                      >
                        {isTopSeller && (
                          <span className="absolute top-1.5 left-1.5 z-10 bg-amber-500 text-slate-950 font-black text-[7px] uppercase px-1 py-0.5 rounded shadow-2xs">
                            Top
                          </span>
                        )}

                        <div className={`w-full bg-slate-50 rounded-lg border border-slate-100 relative overflow-hidden shrink-0 flex items-center justify-center ${
                          layoutMode === 'small' ? 'h-20 mb-1.5' : 'h-28 mb-2'
                        }`}>
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={product.name}
                              className="w-full h-full object-contain p-1 group-hover:scale-105 transition-transform duration-300"
                              referrerPolicy="no-referrer"
                              onError={() => setFailedPhotoIds(prev => (prev[product.id] ? prev : { ...prev, [product.id]: true }))}
                            />
                          ) : (
                            <Package size={layoutMode === 'small' ? 20 : 26} className="text-slate-300" />
                          )}
                        </div>

                        <div className="w-full min-w-0 flex flex-col gap-1">
                          <h3 className={`font-bold text-slate-800 uppercase line-clamp-2 leading-tight ${
                            layoutMode === 'small' ? 'text-[10px] min-h-[25px]' : 'text-xs min-h-[30px]'
                          }`}>
                            {product.name}
                          </h3>
                          <div className="flex items-center justify-between gap-1 pt-0.5">
                            <div className="min-w-0 flex flex-col">
                              <p className={`text-emerald-600 font-black tabular-nums whitespace-nowrap leading-none ${
                                layoutMode === 'small' ? 'text-[11px]' : 'text-sm'
                              }`}>
                                {formatCurrency(eff)}
                              </p>
                              {eff < product.salePrice && (
                                <span className="text-[9px] text-slate-400 line-through tabular-nums leading-tight">
                                  {formatCurrency(product.salePrice)}
                                </span>
                              )}
                            </div>
                            <span className={`font-bold uppercase rounded shrink-0 tabular-nums ${
                              layoutMode === 'small' ? 'text-[8px] px-1 py-0.5' : 'text-[9px] px-1.5 py-0.5'
                            } ${stockBadgeClass}`}>
                              Est: {product.quantity}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* PERSISTENT BOTTOM CART BAR (Mobile) */}
            <div className="fixed bottom-[80px] left-0 right-0 px-3 z-30 lg:hidden pointer-events-none">
              <button 
                type="button"
                onClick={() => setShowCartDrawer(true)}
                className={`w-full h-11 rounded-xl shadow-lg flex items-center justify-between px-4 transition-all active:scale-[0.98] pointer-events-auto ${
                  cart.length > 0 
                    ? 'bg-emerald-600 text-white' 
                    : 'bg-white text-slate-500 border border-slate-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="relative">
                    <ShoppingCart size={16} />
                    {cart.length > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[9px] font-black w-4 h-4 rounded-full flex items-center justify-center border border-white tabular-nums">
                        {cart.length}
                      </span>
                    )}
                  </div>
                  <div className="text-left">
                    <p className="text-[8px] font-black uppercase tracking-widest opacity-80 leading-none mb-0.5">Carrinho</p>
                    <p className="text-xs font-black leading-none tabular-nums">{cart.length} {cart.length === 1 ? 'item' : 'itens'}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[8px] font-black uppercase tracking-widest opacity-80 leading-none mb-0.5">Total</p>
                  <p className="text-sm font-black leading-none tabular-nums">{formatCurrency(finalTotal)}</p>
                </div>
              </button>
            </div>

            {/* MOBILE CART DRAWER */}
            {showCartDrawer && (
              <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 animate-in fade-in duration-300">
                <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-[20px] max-h-[75vh] flex flex-col animate-in slide-in-from-bottom duration-300 shadow-2xl">
                  <div className="px-4 py-3 flex items-center justify-between border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 bg-slate-900 text-white rounded-lg flex items-center justify-center">
                        <ShoppingCart size={16} />
                      </div>
                      <div>
                        <h3 className="font-black uppercase text-[10px] tracking-tighter">Carrinho</h3>
                        <p className="text-[8px] text-slate-400 font-bold uppercase">{cart.length} Itens Selecionados</p>
                      </div>
                    </div>
                    <button onClick={() => setShowCartDrawer(false)} className="p-2 bg-slate-100 text-slate-400 rounded-lg active:scale-90 transition-transform">
                      <X size={16} />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 custom-scrollbar">
                    {cart.map(item => {
                      const eff = getProductEffectivePrice(item.product);
                      return (
                        <div key={item.product.id} className="flex items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-9 h-9 bg-white rounded-lg flex items-center justify-center text-slate-300 shrink-0 overflow-hidden border border-slate-100 shadow-sm">
                              {item.product.photo ? <img src={item.product.photo} referrerPolicy="no-referrer" className="w-full h-full object-cover" /> : <Package size={14} />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <h4 className="text-[10px] font-black text-slate-800 uppercase truncate leading-tight">{item.product.name}</h4>
                              <p className="text-[9px] font-bold text-emerald-600 uppercase mt-0.5 tabular-nums">
                                {formatCurrency(eff)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => initiateEditCartItemPrice(item.product)}
                              className="px-2 h-7 flex items-center gap-1 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-lg text-[9px] font-black uppercase active:scale-90 transition-transform"
                              title="Alterar preço do produto (Fiscal de Vendas / ADM)"
                            >
                              <Tag size={11} />
                              <span>Preço</span>
                            </button>
                            <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200 shadow-sm">
                              <button type="button" onClick={() => updateCartQuantity(item.product.id, -1)} className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-900 active:scale-75 transition-transform"><Minus size={10} /></button>
                              <span className="text-[10px] font-black text-slate-900 w-3.5 text-center tabular-nums">{item.quantity}</span>
                              <button type="button" onClick={() => updateCartQuantity(item.product.id, 1)} className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-900 active:scale-75 transition-transform"><Plus size={10} /></button>
                            </div>
                            <button type="button" onClick={() => removeFromCart(item.product.id)} className="p-1.5 text-red-500 bg-red-50 rounded-lg active:scale-90 transition-transform">
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                        <span>Subtotal</span>
                        <span>{formatCurrency(cartTotal)}</span>
                      </div>
                      <div className="flex justify-between items-end pt-1 border-t border-slate-200">
                        <span className="text-[9px] font-black text-slate-900 uppercase tracking-widest">Total</span>
                        <span className="text-3xl font-black text-emerald-600 leading-none">{formatCurrency(finalTotal)}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button 
                        onClick={() => {
                          setCart([]);
                          setLastAddedProduct(null);
                        }}
                        className="py-2.5 bg-white border border-slate-200 text-slate-400 rounded-lg font-black uppercase text-[8px] tracking-widest active:scale-95 transition-all"
                      >
                        Limpar
                      </button>
                      <button 
                        onClick={() => {
                          setShowCartDrawer(false);
                          setPaymentEntries([{ method: 'Dinheiro', amount: finalTotal }]);
                          setShowCheckoutModal(true);
                        }}
                        className="py-2.5 bg-emerald-500 text-white rounded-lg font-black uppercase text-[8px] tracking-widest shadow-lg shadow-emerald-500/20 active:scale-95 transition-all"
                      >
                        Pagar Agora
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL DE CHECKOUT / FECHAMENTO DE CAIXA */}
      {showCheckoutModal && (
        <PosCheckoutModal
          finalTotal={finalTotal}
          cartTotal={cartTotal}
          cartCost={cartCost}
          cartProfit={cartProfit}
          profitMarginPercent={profitMarginPercent}
          isCartInLoss={isCartInLoss}
          totalDiscount={totalDiscount}
          setTotalDiscount={setTotalDiscount}
          totalSurcharge={totalSurcharge}
          setTotalSurcharge={setTotalSurcharge}
          paymentEntries={paymentEntries}
          setPaymentEntries={setPaymentEntries}
          addPaymentEntry={addPaymentEntry}
          removePaymentEntry={removePaymentEntry}
          updatePaymentEntry={updatePaymentEntry}
          calculateFinalTotal={calculateFinalTotal}
          quickCashValues={quickCashValues}
          selectedSellerId={selectedSellerId}
          setSelectedSellerId={setSelectedSellerId}
          teamEmployees={teamEmployees}
          currentUser={currentUser}
          isFiscalModeActive={isFiscalModeActive}
          customerFiscalCpf={customerFiscalCpf}
          setCustomerFiscalCpf={setCustomerFiscalCpf}
          customerFiscalPhone={customerFiscalPhone}
          setCustomerFiscalPhone={setCustomerFiscalPhone}
          receiptNotes={receiptNotes}
          setReceiptNotes={setReceiptNotes}
          isSubmittingSale={isSubmittingSale}
          onFinalizeSale={() => handleFinalizeSale(false)}
          onClose={() => setShowCheckoutModal(false)}
        />
      )}


      {/* CONTEÚDO DO RECIBO (OCULTO NA TELA, MAS USADO PARA IMPRESSÃO/PDF) */}
      <div style={{ position: 'absolute', left: '-9999px', top: '0' }}>
        <div id="receipt-pdf-container" style={{ width: '210mm', minHeight: '297mm', display: 'flex', flexDirection: 'column', alignItems: 'center', backgroundColor: 'white', padding: '20mm 0' }}>
          <div 
            id="receipt-content" 
            style={{ 
              width: settings.printerSize === 80 ? '80mm' : '58mm', 
              padding: settings.printerSize === 80 ? '8mm' : '4mm', 
              backgroundColor: 'white', 
              color: 'black', 
              fontFamily: 'monospace',
              fontSize: settings.printerSize === 80 ? '11px' : '10px',
              lineHeight: '1.4',
              border: '1px solid #eee'
            }}
          >
            <div style={{ textAlign: 'center', marginBottom: '6mm' }}>
              <p style={{ fontWeight: 'bold', fontSize: '16px', textTransform: 'uppercase', margin: '0 0 2mm 0' }}>{settings.storeName}</p>
              {settings.storeCnpj && (
                <p style={{ margin: '2px 0', fontSize: '10px' }}>CNPJ: {settings.storeCnpj}</p>
              )}
              {settings.storeStateRegistration && (
                <p style={{ margin: '2px 0', fontSize: '10px' }}>IE: {settings.storeStateRegistration}</p>
              )}
              <p style={{ margin: '2px 0', fontSize: '10px' }}>{settings.storeAddress}</p>
              <p style={{ margin: '2px 0', fontSize: '10px' }}>{settings.storePhone}</p>
              <div style={{ margin: '4mm 0', borderTop: '1px solid black', borderBottom: '1px solid black', padding: '1mm 0' }}>
                <p style={{ fontWeight: 'bold', margin: '0', fontSize: '12px' }}>CUPOM DE VENDA</p>
                <p style={{ margin: '0', fontSize: '9px' }}>NÃO É DOCUMENTO FISCAL</p>
              </div>
            </div>
            
            <div style={{ marginBottom: '4mm', fontSize: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>PEDIDO:</span>
                <span style={{ fontWeight: 'bold' }}>{lastTransactionId}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>DATA:</span>
                <span>{formatDateTime(lastSaleDate)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>VENDEDOR:</span>
                <span>{currentUser?.name?.toUpperCase() || 'SISTEMA'}</span>
              </div>
            </div>

            <div style={{ borderTop: '1px dashed black', borderBottom: '1px dashed black', padding: '3mm 0', marginBottom: '4mm' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', marginBottom: '2mm', fontSize: '10px' }}>
                <span>DESCRIÇÃO</span>
                <span>TOTAL</span>
              </div>
              {lastTransactionItems.map((item, index) => {
                const effPrice = getProductEffectivePrice(item.product);
                return (
                  <div key={index} style={{ marginBottom: '2mm' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ textTransform: 'uppercase' }}>{String(index + 1).padStart(3, '0')} - {item.product.name}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#666' }}>
                      <span>{item.quantity} UN x {formatCurrency(effPrice)}</span>
                      <span style={{ color: '#000' }}>{formatCurrency(effPrice * item.quantity)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ marginBottom: '4mm' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1mm' }}>
                <span>SUBTOTAL:</span>
                <span>{formatCurrency(lastTransactionItems.reduce((acc, item) => acc + (getProductEffectivePrice(item.product) * item.quantity), 0))}</span>
              </div>
              {lastDiscount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1mm', color: '#d32f2f' }}>
                  <span>DESCONTO:</span>
                  <span>-{formatCurrency(lastDiscount)}</span>
                </div>
              )}
              {lastSurcharge > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1mm', color: '#388e3c' }}>
                  <span>ACRÉSCIMO:</span>
                  <span>+{formatCurrency(lastSurcharge)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: '14px', marginTop: '2mm', borderTop: '1px solid black', paddingTop: '2mm' }}>
                <span>TOTAL:</span>
                <span>{formatCurrency(lastSaleAmount)}</span>
              </div>
            </div>

            <div style={{ borderTop: '1px dashed black', paddingTop: '3mm', marginBottom: '6mm' }}>
              <p style={{ fontWeight: 'bold', marginBottom: '2mm', fontSize: '10px' }}>FORMA DE PAGAMENTO:</p>
              {lastPaymentEntries.map((entry, idx) => (
                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1mm' }}>
                  <span>
                    {entry.method === 'Cartão' && entry.installments && entry.installments > 1 
                      ? `CARTÃO DE CRÉDITO (${entry.installments}x de ${formatCurrency(entry.amount / entry.installments)})` 
                      : entry.method.toUpperCase()}
                  </span>
                  <span>{formatCurrency(entry.amount)}</span>
                </div>
              ))}
              {lastChange > 0 && (
                <div style={{ marginTop: '2mm', borderTop: '1px dotted #ccc', paddingTop: '2mm' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}>
                    <span>VALOR RECEBIDO:</span>
                    <span>{formatCurrency(lastPaymentEntries.reduce((acc, curr) => acc + curr.amount, 0))}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: '12px' }}>
                    <span>TROCO:</span>
                    <span>{formatCurrency(lastChange)}</span>
                  </div>
                </div>
              )}
            </div>

            {lastReceiptNotes.trim() && (
              <div style={{ borderTop: '1px dashed black', paddingTop: '3mm', marginBottom: '4mm', fontSize: '10px' }}>
                <p style={{ fontWeight: 'bold', margin: '0 0 1mm 0', fontSize: '10px' }}>OBSERVAÇÕES / ANOTAÇÕES:</p>
                <p style={{ margin: '0', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{lastReceiptNotes.trim()}</p>
              </div>
            )}

            <div style={{ textAlign: 'center', fontSize: '10px', marginTop: '4mm' }}>
              <p style={{ margin: '0', fontWeight: 'bold' }}>OBRIGADO PELA PREFERÊNCIA!</p>
              <p style={{ margin: '2px 0' }}>VOLTE SEMPRE!</p>
            </div>
          </div>
        </div>
      </div>

      {/* PORTAL PARA IMPRESSÃO DIRETA */}
      {document.getElementById('print-section') && createPortal(
        <div 
          style={{ 
            width: Number(settings.printerSize) === 80 ? '80mm' : '58mm', 
            padding: Number(settings.printerSize) === 80 ? '4mm' : '2mm', 
            backgroundColor: 'white', 
            color: 'black', 
            fontFamily: 'monospace',
            fontSize: Number(settings.printerSize) === 80 ? '11px' : '10px',
            lineHeight: '1.2'
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '4mm' }}>
            <p style={{ fontWeight: 'bold', fontSize: '12px', textTransform: 'uppercase', margin: '0' }}>{settings.storeTradeName || settings.storeName}</p>
            {settings.storeCnpj && (
              <p style={{ margin: '1px 0' }}>CNPJ: {settings.storeCnpj}</p>
            )}
            {settings.storeStateRegistration && (
              <p style={{ margin: '1px 0' }}>IE: {settings.storeStateRegistration}</p>
            )}
            <p style={{ margin: '1px 0' }}>{settings.storeAddress}</p>
            <p style={{ margin: '1px 0' }}>{settings.storePhone}</p>
            <p style={{ fontWeight: 'bold', margin: '2mm 0 0 0', borderTop: '1px solid black', borderBottom: '1px solid black' }}>
              {printDocMode === 'payment'
                ? 'COMPROVANTE DE PAGAMENTO'
                : printDocMode === 'summary'
                ? 'RESUMO DA VENDA'
                : 'CUPOM DE VENDA'}
            </p>
            {printCopyLabel && (
              <p style={{ fontWeight: 'bold', margin: '1mm 0 0 0', fontSize: '9px' }}>*** {printCopyLabel} ***</p>
            )}
            <p style={{ margin: '0', fontSize: '8px' }}>NÃO É DOCUMENTO FISCAL</p>
          </div>
          
          <div style={{ marginBottom: '3mm' }}>
            <p style={{ margin: '1px 0' }}>ID: #{lastTransactionId}</p>
            <p style={{ margin: '1px 0' }}>DATA: {formatDateTime(lastSaleDate)}</p>
            <p style={{ margin: '1px 0' }}>VEND: {(lastSellerName || currentUser?.name || 'SISTEMA').toUpperCase()}</p>
          </div>

          {printDocMode === 'full' && (
            <div style={{ borderTop: '1px dashed black', borderBottom: '1px dashed black', padding: '2mm 0', marginBottom: '3mm' }}>
              {lastTransactionItems.map((item, index) => {
                const effPrice = getProductEffectivePrice(item.product);
                return (
                  <div key={index} style={{ marginBottom: '1mm' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{String(index + 1).padStart(3, '0')} - {item.product.name.substring(0, 22)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px' }}>
                      <span>{item.quantity}x {formatCurrency(effPrice)}</span>
                      <span>{formatCurrency(effPrice * item.quantity)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {printDocMode === 'summary' && (
            <div style={{ borderTop: '1px dashed black', borderBottom: '1px dashed black', padding: '2mm 0', marginBottom: '3mm' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', marginBottom: '1mm' }}>
                <span>ITENS ({lastTransactionItems.reduce((a, i) => a + i.quantity, 0)} un)</span>
                <span>VALOR</span>
              </div>
              {lastTransactionItems.map((item, index) => {
                const effPrice = getProductEffectivePrice(item.product);
                return (
                  <div key={index} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px' }}>
                    <span>{item.quantity}x {item.product.name.substring(0, 18)}</span>
                    <span>{formatCurrency(effPrice * item.quantity)}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div style={{ marginBottom: '3mm' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>SUBTOTAL:</span>
              <span>{formatCurrency(lastTransactionItems.reduce((acc, item) => acc + (getProductEffectivePrice(item.product) * item.quantity), 0))}</span>
            </div>
            {lastDiscount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>DESCONTO:</span>
                <span>-{formatCurrency(lastDiscount)}</span>
              </div>
            )}
            {lastSurcharge > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>ACRÉSCIMO:</span>
                <span>+{formatCurrency(lastSurcharge)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', marginTop: '1mm' }}>
              <span>{printDocMode === 'payment' ? 'VALOR PAGO:' : 'TOTAL:'}</span>
              <span>{formatCurrency(lastSaleAmount)}</span>
            </div>
          </div>

          <div style={{ borderTop: '1px dashed black', paddingTop: '2mm', marginBottom: '4mm' }}>
            {lastPaymentEntries.map((entry, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>
                  {entry.method === 'Cartão' && entry.installments && entry.installments > 1 
                    ? `CARTÃO (${entry.installments}X)` 
                    : entry.method.toUpperCase()}
                </span>
                <span>{formatCurrency(entry.amount)}</span>
              </div>
            ))}
            {lastChange > 0 && (
              <div style={{ marginTop: '1mm', borderTop: '1px dotted #ccc', paddingTop: '1mm' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>RECEBIDO:</span>
                  <span>{formatCurrency(lastPaymentEntries.reduce((acc, curr) => acc + curr.amount, 0))}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                  <span>TROCO:</span>
                  <span>{formatCurrency(lastChange)}</span>
                </div>
              </div>
            )}
          </div>

          {lastReceiptNotes.trim() && (
            <div style={{ borderTop: '1px dashed black', paddingTop: '2mm', marginBottom: '3mm', fontSize: '9px' }}>
              <p style={{ fontWeight: 'bold', margin: '0 0 1mm 0' }}>OBSERVAÇÕES:</p>
              <p style={{ margin: '0', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{lastReceiptNotes.trim()}</p>
            </div>
          )}

          <div style={{ textAlign: 'center', fontSize: '9px' }}>
            <p>OBRIGADO PELA PREFERÊNCIA!</p>
          </div>
        </div>,
        document.getElementById('print-section')!
      )}

      {/* MODAL SCANNER */}
      {isScannerOpen && (
        <div className="fixed inset-0 bg-slate-950 z-[10001] flex flex-col animate-in fade-in">
           <div className="p-6 flex items-center justify-between border-b border-white/10">
              <h3 className="font-black text-white uppercase text-xs tracking-widest">Scanner de Código</h3>
              <button onClick={stopScanner} className="p-2 bg-white/10 text-white rounded-full"><X size={20} /></button>
           </div>
           <div className="flex-1 relative flex items-center justify-center">
              <div id="scanner-region-sales" className="w-full h-full max-h-[60vh]"></div>
              <div className="absolute bottom-10 left-0 right-0 text-center px-6 pointer-events-none">
                <p className="text-white/60 text-[10px] font-bold uppercase tracking-widest bg-black/40 py-2 px-4 rounded-full inline-block">Aproxime o código lentamente para focar</p>
              </div>
           </div>
        </div>
      )}

      {/* MODAL DE AUTENTICAÇÃO PARA CANCELAMENTO OU TROCA DE USUÁRIO */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 bg-slate-950/90 z-[10002] flex items-center justify-center p-6 backdrop-blur-xl animate-in fade-in">
           <div className="bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl animate-in zoom-in-95 border border-slate-100">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-4 shadow-inner ${
                authAction === 'switch_user' ? 'bg-blue-50 text-blue-600' : 'bg-red-50 text-red-600'
              }`}>
                 {authAction === 'switch_user' ? <ShieldCheck size={24} /> : <Lock size={24} />}
              </div>
              <h3 className="text-center font-black text-slate-800 uppercase text-xs mb-1">
                {authAction === 'switch_user' ? 'Autorização de Operador' : 'Autorização Requerida'}
              </h3>
              <p className="text-center text-[9px] text-slate-500 font-bold uppercase tracking-wider mb-5 leading-relaxed">
                {authAction === 'switch_user' 
                  ? `Insira a senha do administrador para trocar o login de ${currentUser?.name || 'Colaborador'} para ${pendingSwitchUser?.name || 'novo usuário'}`
                  : authAction === 'cancel_sale' 
                    ? 'Insira a senha do administrador ou fiscal de vendas para cancelar esta venda' 
                    : 'Insira a senha do administrador ou fiscal de vendas para remover o banner'}
              </p>
              
              <div className={`flex items-center gap-2 bg-slate-50 border rounded-xl px-4 py-3 mb-3 transition-all ${authError ? 'border-red-500 bg-red-50 ring-2 ring-red-100' : 'border-slate-200 focus-within:border-blue-500'}`}>
                 <KeyRound size={16} className={authError ? 'text-red-500' : 'text-slate-400'} />
                 <input 
                   type="password" 
                   autoFocus
                   value={passwordInput}
                   onChange={(e) => setPasswordInput(e.target.value)}
                   onKeyDown={(e) => e.key === 'Enter' && confirmAuth()}
                   placeholder={authAction === 'switch_user' ? 'SENHA DO ADMINISTRADOR' : 'SENHA DO ADM OU FISCAL'}
                   className="bg-transparent w-full outline-none font-black text-[11px] uppercase placeholder:text-slate-300"
                 />
              </div>
              
              {authError && <p className="text-center text-[9px] font-black text-red-500 uppercase mb-3 animate-bounce">Senha Incorreta!</p>}

              <div className="flex flex-col gap-2">
                 <button 
                   onClick={confirmAuth} 
                   disabled={verifyingPassword || !passwordInput.trim()} 
                   className={`w-full py-3 text-white rounded-xl font-black uppercase text-[10px] tracking-wider shadow-lg active:scale-95 transition-all flex items-center justify-center disabled:opacity-50 cursor-pointer ${
                     authAction === 'switch_user' ? 'bg-blue-600 hover:bg-blue-500 shadow-blue-500/20' : 'bg-red-600 hover:bg-red-500 shadow-red-500/20'
                   }`}
                 >
                   {verifyingPassword ? (
                     <Loader2 size={16} className="animate-spin" />
                   ) : authAction === 'switch_user' ? (
                     'CONFIRMAR TROCA DE USUÁRIO'
                   ) : authAction === 'cancel_sale' ? (
                     'AUTORIZAR CANCELAMENTO'
                   ) : (
                     'AUTORIZAR REMOÇÃO'
                   )}
                 </button>
                 <button 
                   onClick={() => { 
                     setIsAuthModalOpen(false); 
                     setPasswordInput(''); 
                     setSelectedSalesToCancel([]); 
                     setPendingSwitchUser(null);
                     setAuthAction(null); 
                   }} 
                   className="w-full py-2 text-slate-400 hover:text-slate-600 font-black uppercase text-[9px] tracking-wider transition-colors cursor-pointer"
                 >
                   CANCELAR
                 </button>
              </div>
           </div>
        </div>
      )}

      {/* MODAL PARA ALTERAÇÃO DE PREÇO NO CARRINHO (FISCAL DE VENDAS OU ADM) */}
      {priceEditTarget && (
        <div className="fixed inset-0 bg-slate-950/85 z-[10005] flex items-center justify-center p-4 backdrop-blur-md animate-in fade-in">
          <div className="bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto mb-3">
              <Tag size={22} />
            </div>
            <h3 className="text-center font-black text-slate-900 uppercase text-xs tracking-wide mb-1">
              Alterar Preço no Carrinho
            </h3>
            <p className="text-center text-[10px] font-bold text-slate-600 uppercase truncate px-2 mb-1">
              {priceEditTarget.product.name}
            </p>
            <p className="text-center text-[9px] text-slate-400 font-bold uppercase mb-4">
              Preço atual: {formatCurrency(priceEditTarget.currentPrice)}
            </p>

            <div className="space-y-3 mb-4">
              <div className="space-y-1">
                <label className="text-[9px] font-black uppercase text-slate-500 tracking-wider ml-1">
                  Novo Preço Unitário (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  autoFocus
                  value={priceEditInput}
                  onChange={(e) => {
                    setPriceEditInput(e.target.value);
                    if (priceEditError) setPriceEditError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') confirmEditCartItemPrice();
                  }}
                  placeholder="0,00"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 focus:border-amber-500 rounded-xl font-mono font-black text-base text-slate-900 outline-none tabular-nums"
                />
              </div>

              <label className="flex items-center gap-2 px-1 py-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={priceEditAlsoStock}
                  onChange={(e) => setPriceEditAlsoStock(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span className="text-[10px] font-bold text-slate-600">
                  Salvar novo preço também no estoque
                </span>
              </label>

              <div className="space-y-1">
                <label className="text-[9px] font-black uppercase text-slate-500 tracking-wider ml-1">
                  Senha do Fiscal de Vendas ou ADM
                </label>
                <div className={`flex items-center gap-2 bg-slate-50 border rounded-xl px-3.5 py-2.5 transition-all ${
                  priceEditError ? 'border-red-400 bg-red-50/40' : 'border-slate-200 focus-within:border-amber-500'
                }`}>
                  <KeyRound size={15} className={priceEditError ? 'text-red-500' : 'text-slate-400'} />
                  <input
                    type="password"
                    value={priceEditPassword}
                    onChange={(e) => {
                      setPriceEditPassword(e.target.value);
                      if (priceEditError) setPriceEditError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') confirmEditCartItemPrice();
                    }}
                    placeholder="SENHA DO FISCAL OU ADM"
                    className="bg-transparent w-full outline-none font-black text-[11px] uppercase placeholder:text-slate-300"
                  />
                </div>
              </div>
            </div>

            {priceEditError && (
              <p className="text-center text-[10px] font-black text-red-600 bg-red-50 border border-red-200 rounded-xl py-2 px-3 mb-3">
                {priceEditError}
              </p>
            )}

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={confirmEditCartItemPrice}
                disabled={isVerifyingPriceEdit}
                className="w-full py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-black uppercase text-[10px] tracking-wider shadow-lg shadow-amber-500/20 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isVerifyingPriceEdit ? <Loader2 size={15} className="animate-spin" /> : 'CONFIRMAR NOVO PREÇO'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPriceEditTarget(null);
                  setPriceEditPassword('');
                  setPriceEditError(null);
                }}
                className="w-full py-2 text-slate-400 hover:text-slate-600 font-black uppercase text-[9px] tracking-wider cursor-pointer"
              >
                CANCELAR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP DE CONFIRMAÇÃO DE IMPRESSÃO DO COMPROVANTE & ENVIO DA NOTA FISCAL */}
      {showPrintConfirmModal && (
        <div className="fixed inset-0 bg-slate-950/80 z-[200] flex items-center justify-center p-4 backdrop-blur-md animate-in fade-in">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl animate-in zoom-in-95 border border-slate-100 flex flex-col items-center text-center max-h-[90vh] overflow-y-auto">
            <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mb-4 shadow-inner ring-8 ring-emerald-50/50">
              <CheckCircle2 size={32} />
            </div>

            <div className="inline-flex items-center gap-1.5 bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider mb-2">
              <CheckCircle2 size={12} />
              {isViewingHistoryReceipt ? 'Comprovante da Venda' : 'Venda Finalizada com Sucesso!'}
            </div>

            <h3 className="font-black text-slate-800 uppercase text-sm mb-1 tracking-tight">
              {emittedFiscalNote
                ? 'Nota Fiscal NFC-e Emitida!'
                : isViewingHistoryReceipt
                  ? 'Cupom Selecionado'
                  : 'Imprimir Comprovante?'}
            </h3>
            
            <p className="text-[10px] text-slate-500 font-medium leading-relaxed mb-4 max-w-[320px]">
              {emittedFiscalNote 
                ? `Nota fiscal NFC-e Nº ${emittedFiscalNote.number} autorizada pela SEFAZ. Você pode imprimir o DANFE ou enviar direto ao cliente.`
                : isViewingHistoryReceipt
                  ? 'Imprima na impressora térmica, baixe ou envie este comprovante pelo WhatsApp.'
                  : `Deseja imprimir o cupom de venda agora na impressora térmica (${settings.printerSize || 58}mm)?`}
            </p>

            {lastSaleAmount > 0 && (
              <div className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 mb-4 space-y-2 text-left">
                <div className="flex justify-between items-center text-[10px]">
                  <span className="font-bold text-slate-400 uppercase">Cupom Nº:</span>
                  <span className="font-black text-slate-700">#{lastTransactionId}</span>
                </div>
                {emittedFiscalNote && (
                  <div className="flex justify-between items-center text-[10px] bg-emerald-50/80 text-emerald-800 p-2 rounded-lg">
                    <span className="font-bold uppercase flex items-center gap-1">
                      <FileText size={12} /> NFC-e Autorizada:
                    </span>
                    <span className="font-mono font-black">Nº {emittedFiscalNote.number} (Série {emittedFiscalNote.series})</span>
                  </div>
                )}
                <div className="flex justify-between items-center text-[11px]">
                  <span className="font-bold text-slate-400 uppercase">Total da Venda:</span>
                  <span className="font-black text-emerald-600">{formatCurrency(lastSaleAmount)}</span>
                </div>
                {lastPaymentMethod && (
                  <div className="flex justify-between items-center text-[9px]">
                    <span className="font-bold text-slate-400 uppercase">Pagamento:</span>
                    <span className="font-bold text-slate-600">{lastPaymentMethod}</span>
                  </div>
                )}
                {emittedFiscalNote?.accessKey && (
                  <div className="pt-1 border-t border-slate-200">
                    <span className="text-[8px] font-bold text-slate-400 uppercase block mb-0.5">Chave de Acesso SEFAZ:</span>
                    <span className="font-mono text-[8px] text-slate-600 break-all select-all font-semibold">{emittedFiscalNote.accessKey}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  <label className="text-[8px] font-bold text-slate-500 uppercase flex items-center gap-1">
                    <FileText size={10} className="text-indigo-500" />
                    Anotações na Nota Impressa (opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={lastReceiptNotes}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLastReceiptNotes(val);
                      if (lastTransactionId) {
                        saveStoredSaleNote(tenantId, lastTransactionId, val);
                        setSales(sales.map(s => s.transactionId === lastTransactionId ? { ...s, notes: val.trim() || undefined } : s));
                      }
                      if (emittedFiscalNote) {
                        setEmittedFiscalNote({ ...emittedFiscalNote, notes: val.trim() || undefined });
                      }
                    }}
                    placeholder="Adicionar ou editar observação que sairá impressa no comprovante..."
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-700 outline-none focus:border-indigo-500 resize-none"
                  />
                </div>
              </div>
            )}

            <div className="w-full space-y-2">
              {autoSavedReceiptInfo && (
                <div className="w-full px-3 py-1.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-[10px] font-bold text-emerald-800 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 truncate">
                    <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
                    <span className="truncate">Comprovante salvo no armazenamento</span>
                  </span>
                  <span className="font-mono text-[9px] bg-white px-1.5 py-0.5 rounded border border-emerald-200 shrink-0">
                    {autoSavedReceiptInfo.sizeKb}
                  </span>
                </div>
              )}

              {/* STATUS DA IMPRESSORA TÉRMICA NO MODAL DO PDV */}
              <div className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      printerStatus.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                    }`}
                  />
                  <span className="text-[10px] font-bold text-slate-700 truncate">
                    {printerStatus.connected
                      ? `Conectada: ${printerStatus.deviceName || loadThermalPrinterConfig().deviceName}`
                      : `Térmica ${loadThermalPrinterConfig().paperWidthMm}mm (${loadThermalPrinterConfig().deviceName})`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPrinterModalOpen(true)}
                  className="text-[10px] font-black uppercase text-blue-600 hover:underline shrink-0 cursor-pointer"
                >
                  {printerStatus.connected ? 'Gerenciar' : 'Conectar BT'}
                </button>
              </div>

              <button
                type="button"
                disabled={isPrintingThermal}
                onClick={() => handleConfirmPrint('full')}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-black uppercase text-xs tracking-wider shadow-lg shadow-emerald-600/20 active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {isPrintingThermal ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
                <span>{isViewingHistoryReceipt ? 'IMPRIMIR 2ª VIA DO CUPOM' : 'IMPRIMIR CUPOM DE VENDA'}</span>
                <kbd className="font-mono text-[9px] bg-emerald-700 text-white px-1.5 py-0.5 rounded border border-emerald-400">Enter</kbd>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isPrintingThermal}
                  onClick={() => handleConfirmPrint('payment')}
                  className="py-2.5 px-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 rounded-xl font-black uppercase text-[10px] tracking-wider flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                >
                  <CreditCard size={13} />
                  <span>Comprov. Pagto</span>
                </button>
                <button
                  type="button"
                  disabled={isPrintingThermal}
                  onClick={() => handleConfirmPrint('summary')}
                  className="py-2.5 px-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 rounded-xl font-black uppercase text-[10px] tracking-wider flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                >
                  <Receipt size={13} />
                  <span>Resumo da Venda</span>
                </button>
              </div>

              {!showWhatsAppPanel ? (
                <button
                  type="button"
                  onClick={handleOpenWhatsAppPanel}
                  className="w-full py-3 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-xl font-black uppercase text-xs tracking-wider shadow-lg shadow-emerald-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                >
                  <MessageCircle size={16} />
                  <span>COMPARTILHAR NO WHATSAPP</span>
                </button>
              ) : (
                <div className="w-full bg-emerald-50/60 border border-emerald-200 rounded-2xl p-3.5 text-left space-y-2.5 animate-in fade-in slide-in-from-top-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-emerald-900 flex items-center gap-1.5">
                      <MessageCircle size={13} className="text-emerald-600" />
                      Enviar Comprovante no WhatsApp
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowWhatsAppPanel(false)}
                      className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-slate-600 block">
                      Número do WhatsApp da Pessoa (com DDD)
                    </label>
                    <input
                      ref={whatsAppInputRef}
                      type="tel"
                      inputMode="tel"
                      value={whatsAppPhoneInput}
                      onChange={(e) => {
                        setWhatsAppPhoneInput(formatBrazilianPhoneMask(e.target.value));
                        if (whatsAppPhoneError) setWhatsAppPhoneError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!isSharingWhatsApp) handleConfirmWhatsAppShare();
                        }
                      }}
                      placeholder="(11) 99999-8888"
                      className="w-full bg-white border border-emerald-300 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
                    />
                    <p className="text-[9px] text-slate-500 font-medium">
                      Baixa e copia o comprovante (.webp) e abre direto o WhatsApp da pessoa com o resumo da venda.
                    </p>
                  </div>

                  {whatsAppPhoneError && (
                    <p className="text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                      {whatsAppPhoneError}
                    </p>
                  )}

                  {whatsAppShareFeedback && (
                    <div className="space-y-1.5 bg-white border border-emerald-200 rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-emerald-700 leading-snug">
                        {whatsAppShareFeedback.text}
                      </p>
                      {whatsAppShareFeedback.directUrl && (
                        <a
                          href={whatsAppShareFeedback.directUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-2 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                        >
                          <MessageCircle size={13} />
                          <span>Abrir WhatsApp da Pessoa</span>
                        </a>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmWhatsAppShare}
                      disabled={isSharingWhatsApp}
                      className="col-span-2 py-2.5 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-xl font-black uppercase text-[10px] tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {isSharingWhatsApp ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                      <span>{isSharingWhatsApp ? 'Gerando...' : 'Enviar no WhatsApp'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadOnlyWebP}
                      disabled={isSharingWhatsApp}
                      className="py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl font-black uppercase text-[10px] tracking-wider flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                      title="Baixar somente a imagem .webp e salvar no armazenamento"
                    >
                      <Download size={13} />
                      <span>Baixar</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleQuickTextWhatsAppShare}
                      disabled={isSharingWhatsApp}
                      className="py-2 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl font-bold uppercase text-[9px] tracking-wider flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <MessageCircle size={12} />
                      <span>Só Texto (Rápido)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleNativeShareWebP}
                      disabled={isSharingWhatsApp}
                      className="py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl font-bold uppercase text-[9px] tracking-wider flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Share2 size={12} />
                      <span>Compartilhar Arquivo</span>
                    </button>
                  </div>
                </div>
              )}

              {emittedFiscalNote && (
                <button
                  type="button"
                  onClick={() => setShowFiscalDanfeModal(true)}
                  className="w-full py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-black uppercase text-[10px] tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText size={14} />
                  Ver DANFE NFC-e
                </button>
              )}
              
              <button
                onClick={() => {
                  setShowPrintConfirmModal(false);
                  setShowWhatsAppPanel(false);
                  setEmittedFiscalNote(null);
                }}
                className="w-full py-2.5 text-slate-400 hover:text-slate-600 font-black uppercase text-[9px] tracking-widest transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>CONCLUIR E FECHAR</span>
                <kbd className="font-mono text-[8.5px] bg-slate-100 text-slate-500 px-1.5 py-0.2 rounded border border-slate-200">Esc</kbd>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE VISUALIZAÇÃO DO DANFE NFC-E */}
      {showFiscalDanfeModal && emittedFiscalNote && (
        <NfceDanfeModal
          note={emittedFiscalNote}
          settings={settings}
          onClose={() => setShowFiscalDanfeModal(false)}
        />
      )}

      {/* MODAL DE GERENCIAMENTO DE TERMINAIS (PC / PDV DO MERCADO) */}
      <PosTerminalsModal
        isOpen={isTerminalsModalOpen}
        onClose={() => setIsTerminalsModalOpen(false)}
        terminalNumber={terminalNumber}
        terminalName={terminalName}
        totalActiveTerminals={totalActiveTerminals}
        activeTerminals={activeTerminals}
        configuredTerminalNumber={configuredTerminalNumber}
        onSelectTerminalNumber={setConfiguredTerminalNumber}
        onRefresh={refreshTerminals}
        theme={posTheme}
      />

      {/* MODAL GUIA DE ATALHOS DE TECLADO (F1) */}
      {showShortcutsHelp && (
        <div className="fixed inset-0 bg-slate-950/80 z-[10005] flex items-center justify-center p-4 backdrop-blur-md animate-in fade-in">
          <div className="bg-white w-full max-w-2xl rounded-3xl p-6 shadow-2xl border border-slate-200 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200">
                  <Keyboard size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                    Atalhos de Teclado do Sistema & PDV
                  </h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Opere 100% pelo teclado sem precisar do mouse
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsHelp(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
                <h4 className="text-[10px] font-black uppercase tracking-wider text-emerald-700 mb-2">
                  Frente de Caixa & Catálogo
                </h4>
                {[
                  ['F2', 'Focar barra de busca / código de barras'],
                  ['↑ / ↓', 'Navegar pelos produtos do catálogo'],
                  ['Enter', 'Adicionar produto selecionado (ou fechar se busca vazia)'],
                  ['F6', 'Alternar categoria de produtos'],
                  ['F8', 'Alternar visualização (Grade / Média / Lista)'],
                  ['F9', 'Alternar tema Escuro / Claro do PDV'],
                  ['F7', 'Abrir / fechar Histórico de Vendas'],
                  ['F11', 'Entrar / sair da Tela Cheia'],
                ].map(([key, desc]) => (
                  <div key={key} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 font-medium">{desc}</span>
                    <kbd className="font-mono font-black text-[10px] px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-800 shrink-0 shadow-2xs">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>

              <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
                <h4 className="text-[10px] font-black uppercase tracking-wider text-blue-700 mb-2">
                  Cupom, Pagamento & Sistema
                </h4>
                {[
                  ['F3', 'Selecionar / alternar item no cupom'],
                  ['Ctrl + ↑ / ↓', 'Mover seleção no cupom mesmo digitando'],
                  ['+ / -', 'Aumentar / diminuir quantidade do item'],
                  ['Delete', 'Remover item selecionado do cupom'],
                  ['F4', 'Cancelar cupom e limpar todos os itens'],
                  ['F10', 'Abrir tela de Finalizar Pagamento'],
                  ['Alt + 1..9', 'Trocar entre as abas do sistema (OS, Clientes, etc.)'],
                  ['Esc', 'Fechar modal, sair da busca ou Tela Cheia'],
                ].map(([key, desc]) => (
                  <div key={key} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 font-medium">{desc}</span>
                    <kbd className="font-mono font-black text-[10px] px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-800 shrink-0 shadow-2xs">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 text-[10.5px] text-emerald-900">
              <p className="font-black uppercase tracking-wider text-emerald-800 mb-1.5">
                Na tela de Pagamento (F10):
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono">
                <span><strong>F1</strong> Dinheiro</span>
                <span><strong>F2</strong> Cartão</span>
                <span><strong>F3</strong> PIX</span>
                <span><strong>1..5</strong> Notas rápidas</span>
                <span><strong>F4</strong> Valor</span>
                <span><strong>F5</strong> Desconto</span>
                <span><strong>F6</strong> Acréscimo</span>
                <span><strong>F7</strong> Anotações</span>
                <span><strong>F8</strong> Dividir</span>
                <span><strong>Enter / F10</strong> Confirmar Venda</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowShortcutsHelp(false)}
              className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-black uppercase text-xs tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Fechar Guia</span>
              <kbd className="font-mono text-[9px] bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded border border-slate-700">Esc / F1</kbd>
            </button>
          </div>
        </div>
      )}

      {/* MODAL DA IMPRESSORA TÉRMICA BLUETOOTH 58MM / 80MM */}
      <ThermalPrinterModal
        isOpen={isPrinterModalOpen}
        onClose={() => setIsPrinterModalOpen(false)}
        storeName={settings.storeTradeName || settings.storeName}
        onPaperSizeChange={(size) => {
          onUpdateSettings({ ...settings, printerSize: size });
          saveThermalPrinterConfig({ paperWidthMm: size });
        }}
      />

      {/* TOAST DE STATUS DA IMPRESSÃO TÉRMICA */}
      {printerToast && (
        <div
          className={`fixed bottom-5 right-5 z-[10060] max-w-sm px-4 py-3 rounded-2xl shadow-2xl border flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-3 ${
            printerToast.type === 'success'
              ? 'bg-emerald-950 text-emerald-50 border-emerald-700'
              : printerToast.type === 'error'
              ? 'bg-red-950 text-red-50 border-red-700'
              : 'bg-slate-900 text-slate-50 border-slate-700'
          }`}
        >
          <Printer size={16} className="shrink-0" />
          <span className="leading-snug flex-1">{printerToast.text}</span>
          <button
            type="button"
            onClick={() => setPrinterToast(null)}
            className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
};

export default SalesTab;
