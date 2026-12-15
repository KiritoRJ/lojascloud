
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Search, Trash2, Camera, X, PackageOpen, TrendingUp, PiggyBank, Edit3, Loader2, AlertTriangle, ScanBarcode, AlertCircle, LayoutGrid, Grid, List, Maximize2, Rows, Sparkles, ChevronDown, ChevronUp, CheckCircle2, Tag, FileText, Sliders, Image as ImageIcon, Pill, KeyRound, Lock, Eye, EyeOff } from 'lucide-react';
import { Product, AppSettings, FiscalMatchResult, User } from '../types';
import { formatCurrency, parseCurrencyString, playBeepSound } from '../utils';
import { Html5QrcodeScanner, Html5Qrcode } from 'html5-qrcode';
import { analyzeProductImage } from '../utils/productAi';
import { OnlineDB } from '../utils/api';
import { AICreditsModal } from './AICreditsModal';
import { findMatchingFiscalData } from '../utils/fiscalDatabase';
import { 
  getStoredTaxProfiles, 
  applyTaxProfileToProduct,
  applyTaxProfileToAllProducts,
  CRT_OPTIONS,
  ORIGIN_OPTIONS, 
  CSOSN_SIMPLES_OPTIONS, 
  CST_ICMS_NORMAL_OPTIONS, 
  CST_PIS_COFINS_OPTIONS 
} from '../utils/taxProfiles';

interface Props {
  products: Product[];
  setProducts: (products: Product[]) => void;
  onDeleteProduct: (id: string) => void;
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => Promise<void>;
  maxProducts?: number;
  tenantId?: string;
  aiEnabled?: boolean;
  enabledFeatures?: any;
  currentUser?: User | null;
}

const StockTab: React.FC<Props> = ({ products, setProducts, onDeleteProduct, settings, onUpdateSettings, maxProducts, tenantId, aiEnabled = true, enabledFeatures, currentUser }) => {
  const isFiscalModeActive = !!(enabledFeatures?.fiscalMode || (settings as any)?.fiscalModeEnabled);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productToDelete, setProductToDelete] = useState<string | null>(null);
  const [pendingStockEditList, setPendingStockEditList] = useState<Product[] | null>(null);
  const [stockAuthPassword, setStockAuthPassword] = useState('');
  const [stockAuthError, setStockAuthError] = useState(false);
  const [isVerifyingStockAuth, setIsVerifyingStockAuth] = useState(false);
  const [showDeleteAuthSecret, setShowDeleteAuthSecret] = useState(false);
  const [isCardScannerOpen, setIsCardScannerOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [layoutMode, setLayoutMode] = useState<'small' | 'medium' | 'list'>(settings.stockLayout || 'small');
  
  const productCount = products.length;
  const limitReached = maxProducts !== undefined && productCount >= maxProducts;
  
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cardScannerRef = useRef<Html5Qrcode | null>(null);

  const availableTaxProfiles = getStoredTaxProfiles(tenantId);
  const defaultProfile = availableTaxProfiles.find(p => p.isDefault) || availableTaxProfiles[0];

  const [formData, setFormData] = useState<Partial<Product>>(() => {
    const base: Partial<Product> = {
      name: '', costPrice: 0, salePrice: 0, quantity: 0, photo: null, barcode: '',
      description: '', category: '', brand: '', model: '', ncm: '', cest: '', 
      promotionalPrice: 0, discount: 0, isPromotion: false
    };
    return defaultProfile ? applyTaxProfileToProduct(base as any, defaultProfile) : base;
  });

  const [stockSyncBadge, setStockSyncBadge] = useState<string | null>(null);
  const [isPhotoChoiceOpen, setIsPhotoChoiceOpen] = useState(false);
  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [aiProgressMessage, setAiProgressMessage] = useState('');
  const [aiSuccessBadge, setAiSuccessBadge] = useState<string | null>(null);
  const [aiErrorBadge, setAiErrorBadge] = useState<string | null>(null);
  const [showFiscalFields, setShowFiscalFields] = useState(false);
  const [showDiscountFields, setShowDiscountFields] = useState(false);
  const [showAdvancedProductTaxes, setShowAdvancedProductTaxes] = useState(false);

  // Sincronização Fiscal Inteligente por Sugestão (NCM, CEST, CFOP) - O usuário escolhe usar ou não
  const [fiscalMatchSuggestion, setFiscalMatchSuggestion] = useState<FiscalMatchResult | null>(null);
  const [isSyncingFiscal, setIsSyncingFiscal] = useState(false);
  const [isSuggestionDismissed, setIsSuggestionDismissed] = useState(false);
  const fiscalDebounceRef = useRef<any>(null);

  const syncFiscalByName = async (name: string, category?: string) => {
    if (!name || name.trim().length < 2) {
      setFiscalMatchSuggestion(null);
      return;
    }
    setIsSyncingFiscal(true);
    try {
      const match = await findMatchingFiscalData(name, category);
      if (match && match.ncm) {
        setFiscalMatchSuggestion(match);
        setIsSuggestionDismissed(false);
      } else {
        setFiscalMatchSuggestion(null);
      }
    } catch (e) {
      console.warn('Erro ao buscar sugestão fiscal:', e);
    } finally {
      setIsSyncingFiscal(false);
    }
  };

  const handleNameChange = (val: string) => {
    setFormData(f => ({ ...f, name: val }));
    if (fiscalDebounceRef.current) clearTimeout(fiscalDebounceRef.current);
    if (val.trim().length >= 3) {
      fiscalDebounceRef.current = setTimeout(() => {
        syncFiscalByName(val, formData.category);
      }, 400);
    } else {
      setFiscalMatchSuggestion(null);
    }
  };

  // Créditos de IA no Estoque
  const [aiCredits, setAiCredits] = useState<number>(0);
  const [isAICreditsModalOpen, setIsAICreditsModalOpen] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  // Helper para verificar se há alterações pendentes não salvas
  const hasUnsavedChanges = () => {
    if (editingProduct) {
      return (
        formData.name !== editingProduct.name ||
        formData.salePrice !== editingProduct.salePrice ||
        formData.costPrice !== editingProduct.costPrice ||
        formData.quantity !== editingProduct.quantity ||
        formData.barcode !== (editingProduct.barcode || '') ||
        formData.photo !== editingProduct.photo
      );
    }
    return !!(
      formData.name?.trim() ||
      (formData.salePrice || 0) > 0 ||
      (formData.costPrice || 0) > 0 ||
      (formData.quantity || 0) > 0 ||
      formData.barcode?.trim() ||
      formData.photo
    );
  };

  const handleRequestClose = () => {
    if (hasUnsavedChanges()) {
      setShowDiscardConfirm(true);
    } else {
      forceCloseAndDiscard();
    }
  };

  const forceCloseAndDiscard = () => {
    clearStockDraft();
    resetForm();
    setIsModalOpen(false);
    setShowDiscardConfirm(false);
  };

  // Garante que se o usuário mudar de aba enquanto o modal estiver fechado, o rascunho seja limpo
  useEffect(() => {
    return () => {
      clearStockDraft();
    };
  }, []);

  const fetchAICredits = async () => {
    if (tenantId) {
      const credits = await OnlineDB.getAICredits(tenantId);
      setAiCredits(credits);
    }
  };

  useEffect(() => {
    fetchAICredits();
  }, [tenantId]);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Limpa rascunho de produto
  const clearStockDraft = () => {
    try {
      localStorage.removeItem('lojascloud_stock_draft');
    } catch (e) {}
  };

  // Salva temporariamente rascunho enquanto o modal estiver aberto, apenas para evitar perdas acidentais de reload
  useEffect(() => {
    if (isModalOpen && (formData.name || formData.barcode || (formData.salePrice || 0) > 0 || (formData.quantity || 0) > 0)) {
      try {
        localStorage.setItem('lojascloud_stock_draft', JSON.stringify({
          formData: { ...formData, photo: null },
          editingProduct,
          savedAt: Date.now()
        }));
      } catch (e) {}
    } else if (!isModalOpen) {
      clearStockDraft();
    }
  }, [formData, isModalOpen, editingProduct]);

  // Função para comprimir imagem antes de salvar no banco
  const compressImage = (base64Str: string): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.src = base64Str;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 600; 
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > MAX_DIM) { height *= MAX_DIM / width; width = MAX_DIM; }
        } else {
          if (height > MAX_DIM) { width *= MAX_DIM / height; height = MAX_DIM; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', 0.7));
      };
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Validação: Apenas imagens
      if (!file.type.startsWith('image/')) {
        alert(`O arquivo "${file.name}" não é uma imagem e foi ignorado.`);
        e.target.value = '';
        return;
      }

      setIsCompressing(true);
      const reader = new FileReader();
      reader.onloadend = async () => {
        const compressed = await compressImage(reader.result as string);
        setFormData(prev => ({ ...prev, photo: compressed }));
        setIsCompressing(false);
        e.target.value = ''; 
      };
      reader.readAsDataURL(file);
    }
  };

  const runAIAnalysisOnBase64 = async (compressed: string) => {
    setIsAnalyzingAI(true);
    setAiProgressMessage('Identificando produto, embalagem e rótulo com IA...');
    setAiErrorBadge(null);

    const intervalMsg = setTimeout(() => {
      setAiProgressMessage('Lendo códigos de barras, preços e especificações na caixa...');
    }, 2400);

    try {
      const result = await analyzeProductImage(compressed, tenantId);
      clearTimeout(intervalMsg);

      if (typeof result.creditsRemaining === 'number') {
        setAiCredits(result.creditsRemaining);
      } else if (tenantId) {
        fetchAICredits();
      }

      const hasDiscount = (result.discount && result.discount > 0) || (result.promotionalPrice && result.promotionalPrice > 0) || !!result.isPromotion;
      if (hasDiscount) {
        setShowDiscountFields(true);
      }

      // Se a IA identificou códigos fiscais, disponibiliza como SUGESTÃO para o usuário escolher usar ou não
      if (result.ncm || result.cest || result.cfop) {
        setFiscalMatchSuggestion({
          ncm: result.ncm || '',
          cest: result.cest || '',
          cfop: result.cfop || '5102',
          ncmDescription: result.name || 'Identificado na foto por IA',
          confidence: 'high',
          source: 'ai'
        });
        setIsSuggestionDismissed(false);
      }

      setFormData(prev => ({
        ...prev,
        name: result.name || prev.name || '',
        brand: result.brand || prev.brand || '',
        model: result.model || prev.model || '',
        category: result.category || prev.category || '',
        barcode: result.barcode || prev.barcode || '',
        costPrice: (result.costPrice !== undefined && result.costPrice > 0) ? result.costPrice : (prev.costPrice || 0),
        salePrice: (result.salePrice !== undefined && result.salePrice > 0) ? result.salePrice : (prev.salePrice || 0),
        promotionalPrice: result.promotionalPrice || (prev.promotionalPrice || 0),
        discount: result.discount || (prev.discount || 0),
        isPromotion: !!hasDiscount,
        description: result.description || prev.description || '',
        ncm: prev.ncm || '',
        cest: prev.cest || '',
        cfop: prev.cfop || '5102',
        quantity: (result.quantity !== undefined && result.quantity > 0) ? result.quantity : (prev.quantity && prev.quantity > 0 ? prev.quantity : 1),
        photo: compressed,
      }));

      setAiErrorBadge(null);
      setAiSuccessBadge('✨ Informações extraídas da foto com sucesso! Você pode revisar ou complementar manualmente antes de salvar.');
    } catch (err: any) {
      clearTimeout(intervalMsg);
      console.warn('Erro na análise da foto por IA:', err);
      const userMessage = err?.message || 'Os servidores de IA estão temporariamente ocupados. A foto do produto foi salva com sucesso no formulário.';
      setAiErrorBadge(userMessage);
    } finally {
      setIsAnalyzingAI(false);
      setAiProgressMessage('');
    }
  };

  const handlePhotoCaptureForAI = async (file: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert(`O arquivo selecionado não é uma imagem válida.`);
      return;
    }

    setIsPhotoChoiceOpen(false);
    setIsAnalyzingAI(true);
    setAiProgressMessage('Otimizando imagem para leitura...');

    try {
      const reader = new FileReader();
      const rawBase64 = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const compressed = await compressImage(rawBase64);
      setFormData(prev => ({ ...prev, photo: compressed }));
      setIsModalOpen(true);

      await runAIAnalysisOnBase64(compressed);
    } catch (err: any) {
      console.error('Erro ao processar imagem:', err);
      setAiErrorBadge('Não foi possível carregar a imagem. Tente novamente.');
      setIsAnalyzingAI(false);
      setAiProgressMessage('');
    }
  };

  const handleRetryAIAnalysis = async () => {
    if (!formData.photo) return;
    await runAIAnalysisOnBase64(formData.photo);
  };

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

  const startScanner = async (mode: 'form' | 'search' = 'form') => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      alert("A câmera não está disponível neste navegador ou dispositivo.");
      return;
    }

    setIsScannerOpen(true);
    setTimeout(async () => {
      const regionEl = document.getElementById("scanner-region");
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

        const html5QrCode = new Html5Qrcode("scanner-region");
        const scanConfig = {
          fps: 20,
          qrbox: { width: 280, height: 180 },
          aspectRatio: 1.777778
        };
        const onScanSuccess = (decodedText: string) => {
          playBeepSound();
          if (mode === 'form') {
            setFormData(prev => ({ ...prev, barcode: decodedText }));
          } else {
            setSearchTerm(decodedText);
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
          const videoElement = document.querySelector("#scanner-region video") as HTMLVideoElement;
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

  const stopCardScanner = async () => {
    const active = cardScannerRef.current;
    cardScannerRef.current = null;
    await safeStopScannerInstance(active);
    setIsCardScannerOpen(false);
  };

  const startCardScanner = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      alert("A câmera não está disponível neste navegador ou dispositivo.");
      return;
    }

    setIsCardScannerOpen(true);
    setTimeout(async () => {
      const regionEl = document.getElementById("auth-card-scanner-region");
      if (!regionEl) return;

      await safeStopScannerInstance(cardScannerRef.current);
      cardScannerRef.current = null;

      try {
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (!cameras || cameras.length === 0) {
          alert("Nenhuma câmera encontrada neste dispositivo.");
          setIsCardScannerOpen(false);
          return;
        }

        const html5QrCode = new Html5Qrcode("auth-card-scanner-region");
        const scanConfig = {
          fps: 20,
          qrbox: { width: 280, height: 150 },
          aspectRatio: 1.777778
        };

        const onScanSuccess = async (decodedText: string) => {
          playBeepSound();
          const scanned = (decodedText || '').trim();
          setStockAuthPassword(scanned);
          await stopCardScanner();
          if (scanned) {
            await confirmDelete(scanned);
          }
        };

        try {
          await html5QrCode.start({ facingMode: "environment" }, scanConfig, onScanSuccess, () => {});
        } catch {
          await html5QrCode.start(cameras[0].id, scanConfig, onScanSuccess, () => {});
        }

        cardScannerRef.current = html5QrCode;
      } catch (err: any) {
        cardScannerRef.current = null;
        alert("Não foi possível acessar a câmera para ler o cartão.");
        setIsCardScannerOpen(false);
      }
    }, 250);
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
      const activeCard = cardScannerRef.current;
      cardScannerRef.current = null;
      if (activeCard) {
        try {
          if (activeCard.isScanning) {
            activeCard.stop().catch(() => {});
          }
        } catch (_) {}
      }
    };
  }, []);

  const handleSave = async () => {
    if (limitReached && !editingProduct) {
      alert(`Limite de ${maxProducts} produtos atingido. Para cadastrar mais, atualize seu plano.`);
      return;
    }

    if (!formData.name) return alert('Nome é obrigatório.');

    // Bloqueio de Divergência CRT vs CST/CSOSN (Motor de Amortecimento de Erros)
    const currentCrt = formData.crtCode || '1';
    const isSimplesOrMei = currentCrt === '1' || currentCrt === '4';
    const isCst = (formData.csosnCst || '').length <= 2;

    if (isSimplesOrMei && isCst) {
      alert('Bloqueio de Divergência: Empresas do Simples Nacional ou MEI (CRT 1 ou 4) não podem usar CST de ICMS normal. Escolha um CSOSN (ex: 102, 500).');
      return;
    }
    if (!isSimplesOrMei && !isCst) {
      alert('Bloqueio de Divergência: Empresas de Regime Normal ou Simples com Excesso (CRT 3 ou 2) devem usar CST de ICMS (ex: 00, 60). Escolha um CST.');
      return;
    }

    setIsSaving(true);
    
    try {
      let newList: Product[];
      if (editingProduct) {
        newList = products.map(p => p.id === editingProduct.id ? { ...p, ...formData } as Product : p);
      } else {
        const newProd = { 
          ...formData, 
          id: 'PROD_' + Math.random().toString(36).substr(2, 6).toUpperCase(),
          quantity: formData.quantity || 0,
          costPrice: formData.costPrice || 0,
          salePrice: formData.salePrice || 0,
          barcode: formData.barcode || ''
        } as Product;
        newList = [newProd, ...products];
      }

      if (editingProduct && currentUser && currentUser.role !== 'admin') {
        setPendingStockEditList(newList);
        setStockAuthPassword('');
        setStockAuthError(false);
        setIsSaving(false);
        return;
      }
      
      await setProducts(newList);
      setIsModalOpen(false);
      resetForm();
    } catch (err) {
      alert("Erro ao salvar produto.");
    } finally {
      setIsSaving(false);
    }
  };

  const resetForm = () => {
    clearStockDraft();
    setEditingProduct(null);
    setFiscalMatchSuggestion(null);
    setIsSuggestionDismissed(false);
    const defProf = availableTaxProfiles.find(p => p.isDefault) || availableTaxProfiles[0];
    const baseNew: Partial<Product> = {
      name: '',
      costPrice: 0,
      salePrice: 0,
      quantity: 0,
      photo: null,
      barcode: '',
      description: '',
      category: '',
      brand: '',
      model: '',
      ncm: '',
      cest: '',
      promotionalPrice: 0,
      discount: 0,
      isPromotion: false,
    };
    setFormData(defProf ? applyTaxProfileToProduct(baseNew as any, defProf) : baseNew);
    setAiSuccessBadge(null);
    setAiErrorBadge(null);
    setShowFiscalFields(false);
    setShowDiscountFields(false);
  };

  const handleStartEditProduct = (product: Product) => {
    setEditingProduct(product);
    setFormData(product);
    setIsSuggestionDismissed(false);
    if (product.name) {
      syncFiscalByName(product.name, product.category);
    }
    setIsModalOpen(true);
  };

  const filtered = products.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (p.barcode && p.barcode.includes(searchTerm))
  );

  const paginatedProducts = filtered.slice(0, settings.itemsPerPage * currentPage);

  const loadMore = () => {
    setCurrentPage(prev => prev + 1);
  };

  const toggleLayout = () => {
    const modes: ('small' | 'medium' | 'list')[] = ['small', 'medium', 'list'];
    const nextIndex = (modes.indexOf(layoutMode) + 1) % modes.length;
    const newMode = modes[nextIndex];
    setLayoutMode(newMode);
    onUpdateSettings({ ...settings, stockLayout: newMode });
  };

  const requestDeleteProduct = (id: string) => {
    setStockAuthPassword('');
    setStockAuthError(false);
    setShowDeleteAuthSecret(false);
    setProductToDelete(id);
  };

  const confirmDelete = async (secretOverride?: string) => {
    const secret = (typeof secretOverride === 'string' ? secretOverride : stockAuthPassword).trim();
    if (!productToDelete || !secret) return;
    setIsVerifyingStockAuth(true);
    setStockAuthError(false);
    try {
      const auth = await OnlineDB.verifySupervisorOrAdminPassword(tenantId || '', secret, settings);
      if (auth.success) {
        onDeleteProduct(productToDelete);
        setProductToDelete(null);
        setStockAuthPassword('');
        setShowDeleteAuthSecret(false);
      } else {
        setStockAuthError(true);
        setTimeout(() => setStockAuthError(false), 2500);
      }
    } catch {
      setStockAuthError(true);
      setTimeout(() => setStockAuthError(false), 2500);
    } finally {
      setIsVerifyingStockAuth(false);
    }
  };

  const confirmStockEditAuth = async () => {
    if (!pendingStockEditList || !stockAuthPassword.trim()) return;
    setIsVerifyingStockAuth(true);
    setStockAuthError(false);
    try {
      const auth = await OnlineDB.verifySupervisorOrAdminPassword(tenantId || '', stockAuthPassword, settings);
      if (auth.success) {
        await setProducts(pendingStockEditList);
        setPendingStockEditList(null);
        setStockAuthPassword('');
        setIsModalOpen(false);
        resetForm();
      } else {
        setStockAuthError(true);
        setTimeout(() => setStockAuthError(false), 2000);
      }
    } catch {
      setStockAuthError(true);
      setTimeout(() => setStockAuthError(false), 2000);
    } finally {
      setIsVerifyingStockAuth(false);
    }
  };

  const handleSyncStockWithDefaultProfile = () => {
    if (!defaultProfile || products.length === 0) return;
    const updated = applyTaxProfileToAllProducts(products, defaultProfile);
    setProducts(updated);
    setStockSyncBadge(`Todos os ${updated.length} produtos foram sincronizados com a regra "${defaultProfile.name}"!`);
    setTimeout(() => setStockSyncBadge(null), 4500);
  };

  return (
    <div className="space-y-4 pb-4">
      {/* CABEÇALHO */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-800 tracking-tight uppercase flex items-center gap-2">
            {settings.businessSegment === 'farmacia' && (
              <span className="p-1.5 rounded-xl bg-teal-500/10 text-teal-700 border border-teal-300">
                <Pill size={18} />
              </span>
            )}
            <span>{settings.businessSegment === 'farmacia' ? 'Medicamentos & Lotes' : 'Estoque Pro'}</span>
          </h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
            {settings.businessSegment === 'farmacia'
              ? 'Controle Sanitário, Lotes, Validades e Dispensação Rápida'
              : `Gestão e Cadastro Inteligente ${defaultProfile ? `• Fiscal Padrão: ${defaultProfile.name.split('(')[0].trim()}` : ''}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {defaultProfile && products.length > 0 && (
            <button
              type="button"
              onClick={handleSyncStockWithDefaultProfile}
              className="hidden sm:flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200/80 rounded-2xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-xs active:scale-95"
              title={`Perfil padrão atual: ${defaultProfile.name}. Clique para aplicar esta regra a todos os produtos do estoque.`}
            >
              <CheckCircle2 size={13} className="text-emerald-600" />
              <span>Sincronizar Fiscal</span>
            </button>
          )}
          {aiEnabled && tenantId && (
            <button
              type="button"
              onClick={() => setIsAICreditsModalOpen(true)}
              className="px-2.5 py-2 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 rounded-2xl flex items-center gap-1.5 text-blue-700 hover:bg-blue-100/70 active:scale-95 transition-all"
              title="Seus créditos de IA para reconhecimento prioritário de produtos por foto"
            >
              <Sparkles size={14} className="text-blue-600 animate-pulse" />
              <span className="text-[11px] font-black">{aiCredits}</span>
              <span className="text-[9px] font-bold text-blue-500 uppercase hidden sm:inline">créditos</span>
            </button>
          )}
          {aiEnabled && (
            <button 
              onClick={() => { resetForm(); setIsPhotoChoiceOpen(true); }} 
              disabled={limitReached} 
              className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:to-indigo-800 text-white px-3.5 py-2.5 rounded-2xl shadow-lg shadow-blue-500/20 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 font-black text-xs uppercase tracking-wider transition-all"
              title="Cadastrar produto por foto com Inteligência Artificial"
            >
              <Sparkles size={16} className="text-amber-300 animate-pulse" />
              <span className="hidden sm:inline">Cadastro por Foto</span>
              <Camera size={16} className="sm:hidden" />
            </button>
          )}
          <button 
            onClick={() => { resetForm(); setIsModalOpen(true); }} 
            disabled={limitReached} 
            className="bg-slate-900 text-white p-2.5 rounded-2xl shadow-lg active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-800 transition-colors"
            title="Novo Item Manual"
          >
            <Plus size={20} />
          </button>
        </div>
      </div>

      {/* Banner Especial de Farmácia & Medicina */}
      {settings.businessSegment === 'farmacia' && (
        <div className="bg-gradient-to-r from-teal-900 via-teal-950 to-slate-900 text-white rounded-3xl p-4 sm:p-5 border border-teal-500/30 shadow-sm relative overflow-hidden flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in">
          <div 
            className="absolute inset-0 opacity-15 bg-cover bg-center pointer-events-none"
            style={{ backgroundImage: `url('https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=1200&q=80')` }}
          />
          <div className="relative z-10 flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-teal-500/20 border border-teal-400/40 flex items-center justify-center text-teal-300 shrink-0 shadow-inner">
              <Pill size={24} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-400/40">
                  Farmácia & Medicina
                </span>
                <span className="text-[9px] text-teal-200/80 font-mono">
                  Rastreabilidade Sanitária EAN / Lote
                </span>
              </div>
              <h3 className="text-sm sm:text-base font-black uppercase tracking-tight text-white mt-0.5">
                Medicamentos de Referência, Genéricos e Dermocosméticos
              </h3>
              <p className="text-[11px] text-teal-100/70">
                Organize por dosagem, princípio ativo, laboratório e data de validade com bipe rápido.
              </p>
            </div>
          </div>
          <div className="relative z-10 flex items-center gap-2 shrink-0">
            <img 
              src="https://images.unsplash.com/photo-1628771065518-0d82f1938462?auto=format&fit=crop&w=240&q=80" 
              alt="Medicamentos Organizados" 
              className="w-20 h-14 rounded-xl object-cover border border-teal-400/40 shadow-md hidden sm:block" 
            />
          </div>
        </div>
      )}

      {stockSyncBadge && (
        <div className="bg-emerald-600 text-white p-3 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-between shadow-lg shadow-emerald-600/20 animate-in fade-in slide-in-from-top-1">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-200 shrink-0" />
            <span>{stockSyncBadge}</span>
          </div>
          <button 
            type="button" 
            onClick={() => setStockSyncBadge(null)}
            className="text-white/80 hover:text-white text-xs font-bold px-2 py-0.5"
          >
            ✕
          </button>
        </div>
      )}

      {limitReached && (
        <div className="bg-amber-50 border border-amber-200 p-3 rounded-2xl text-amber-700 text-xs font-bold flex items-center gap-3">
          <AlertTriangle size={16} />
          <span>Você atingiu o limite de {maxProducts} produtos. Para cadastrar mais, atualize seu plano.</span>
        </div>
      )}

      {/* CARDS DE RESUMO FINANCEIRO */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-3xl border border-slate-50 shadow-sm flex items-center gap-3">
           <div className="w-10 h-10 bg-orange-50 text-orange-500 rounded-xl flex items-center justify-center shrink-0"><PiggyBank size={20}/></div>
           <div className="min-w-0"><p className="text-[8px] font-black text-slate-400 uppercase tracking-widest truncate">Custo Total</p><p className="font-black text-slate-800 text-xs truncate">{formatCurrency(products.reduce((a,p)=>a+(p.costPrice*p.quantity),0))}</p></div>
        </div>
        <div className="bg-white p-4 rounded-3xl border border-slate-50 shadow-sm flex items-center gap-3">
           <div className="w-10 h-10 bg-emerald-50 text-emerald-500 rounded-xl flex items-center justify-center shrink-0"><TrendingUp size={20}/></div>
           <div className="min-w-0"><p className="text-[8px] font-black text-slate-400 uppercase tracking-widest truncate">Retorno Previsto</p><p className="font-black text-emerald-600 text-xs truncate">{formatCurrency(products.reduce((a,p)=>a+(p.salePrice*p.quantity),0))}</p></div>
        </div>
      </div>

      {/* BARRA DE PESQUISA E LAYOUT */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300" size={18} />
          <input type="text" placeholder="Buscar..." className="w-full pl-11 pr-4 py-3.5 bg-white border-none rounded-2xl shadow-sm text-sm font-medium focus:ring-2 focus:ring-slate-900 outline-none" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
        </div>
        <button onClick={() => startScanner('search')} className="p-3.5 bg-white text-slate-600 rounded-2xl shadow-sm active:scale-95 shrink-0">
          <ScanBarcode size={20} />
        </button>
        <button onClick={toggleLayout} className="p-3.5 bg-white text-slate-400 hover:text-slate-600 transition-colors rounded-2xl shadow-sm active:scale-95 shrink-0">
           {layoutMode === 'small' && <Grid size={20} />}
           {layoutMode === 'medium' && <LayoutGrid size={20} />}
           {layoutMode === 'list' && <Rows size={20} />}
        </button>
      </div>

      {/* --- GRID DE PRODUTOS --- */}
      <div className={`grid gap-3 ${
        layoutMode === 'small' ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10' :
        layoutMode === 'medium' ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8' :
        'grid-cols-1'
      }`}>
        {paginatedProducts.length > 0 ? paginatedProducts.map(product => (
          <div key={product.id} className={`bg-white border border-slate-50 rounded-[2rem] overflow-hidden shadow-sm flex group animate-in fade-in duration-300 ${layoutMode === 'list' ? 'flex-row items-center p-2 gap-3' : 'flex-col'}`}>
            {/* Imagem */}
            <div className={`bg-slate-50 relative shrink-0 ${
              layoutMode === 'list' ? 'w-14 h-14 rounded-2xl' : 
              layoutMode === 'small' ? 'h-20' : 
              'h-28 md:h-24'
            }`}>
              {product.photo ? <img src={product.photo} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-slate-200"><PackageOpen size={layoutMode === 'small' || layoutMode === 'list' ? 16 : 24} /></div>}
              
              {layoutMode !== 'list' && (
                <>
                  <div className="absolute top-2 right-2 flex flex-col gap-1 z-10">
                    <button 
                      onClick={(e) => { e.stopPropagation(); handleStartEditProduct(product); }} 
                      className="p-1.5 bg-white/90 rounded-lg text-slate-600 shadow-sm active:scale-90 transition-all"
                    >
                      <Edit3 size={12} />
                    </button>
                    <button 
                      onClick={(e) => { e.stopPropagation(); requestDeleteProduct(product.id); }} 
                      className="p-1.5 bg-white/90 rounded-lg text-red-500 shadow-sm active:scale-90 transition-all"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className={`absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md text-[7px] font-black uppercase tracking-widest ${product.quantity <= 2 ? 'bg-red-500 text-white' : 'bg-slate-900 text-white'}`}>Qtd: {product.quantity}</div>
                </>
              )}
            </div>

            {/* Conteúdo */}
            <div className={`${layoutMode === 'list' ? 'flex-1 flex items-center justify-between pr-2 min-w-0' : 'p-2'}`}>
              <div className="min-w-0 flex-1 mr-2">
                <h3 className={`font-bold text-slate-800 uppercase truncate mb-0.5 ${layoutMode === 'small' ? 'text-[8px]' : 'text-[9px] sm:text-[10px]'}`}>{product.name}</h3>
                {layoutMode === 'list' && (
                   <div className="flex items-center gap-2 mt-0.5">
                      <span className={`px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest ${product.quantity <= 2 ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-600'}`}>Estoque: {product.quantity}</span>
                   </div>
                )}
                {layoutMode !== 'list' && (
                  <div className="flex items-center justify-between">
                    <p className="font-black text-blue-600 text-[10px]">{formatCurrency(product.salePrice)}</p>
                    {product.barcode && <ScanBarcode size={10} className="text-slate-300" />}
                  </div>
                )}
              </div>

              {layoutMode === 'list' && (
                <div className="flex items-center gap-3 shrink-0">
                   <p className="font-black text-blue-600 text-xs sm:text-sm">{formatCurrency(product.salePrice)}</p>
                   <div className="flex gap-1.5">
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleStartEditProduct(product); }} 
                        className="p-2 bg-slate-100 rounded-xl text-slate-600 active:scale-90 transition-all hover:bg-slate-200"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); requestDeleteProduct(product.id); }} 
                        className="p-2 bg-red-50 rounded-xl text-red-500 active:scale-90 transition-all hover:bg-red-100"
                      >
                        <Trash2 size={14} />
                      </button>
                   </div>
                </div>
              )}
            </div>
          </div>
        )) : (
          <div className="col-span-full text-center py-20 bg-white rounded-[2.5rem] border-2 border-dashed border-slate-100">
             <p className="text-slate-300 font-black uppercase text-[10px] tracking-widest">Nenhum item em estoque</p>
          </div>
        )}
      </div>

      {filtered.length > paginatedProducts.length && (
        <button 
          onClick={loadMore}
          className="w-full py-4 bg-slate-100 text-slate-500 rounded-2xl font-black uppercase text-xs tracking-widest mt-4 active:scale-95 transition-transform">
          Carregar Mais
        </button>
      )}

      {/* MODAL DE EXCLUSÃO ACIMA DE TUDO NO SISTEMA (SENHA ADM/FISCAL OU CARTÃO DE ACESSO) */}
      {productToDelete && typeof document !== 'undefined' && createPortal(
        (() => {
          const deletingProduct = products.find(p => p.id === productToDelete);
          return (
            <div
              data-topmost-modal="true"
              style={{ zIndex: 999999 }}
              className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
            >
              <div className="bg-white w-full max-w-sm rounded-[2rem] overflow-hidden shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-200">
                <div className="p-6 text-center space-y-4">
                  <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto">
                    <AlertTriangle size={32} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-black text-slate-900 uppercase text-base tracking-tight">Excluir Produto do Estoque?</h3>
                    <p className="text-[11px] text-slate-500 font-bold leading-relaxed">
                      Informe a <span className="text-slate-800 font-black">senha do ADM / Fiscal</span> ou bipe o <span className="text-emerald-700 font-black">código de barras do cartão do Fiscal de Vendas</span> para confirmar.
                    </p>
                  </div>

                  {deletingProduct && (
                    <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-left">
                      <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                        {deletingProduct.photo ? (
                          <img src={deletingProduct.photo} alt={deletingProduct.name} className="w-full h-full object-cover" />
                        ) : (
                          <PackageOpen size={18} className="text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-black text-slate-800 uppercase truncate">{deletingProduct.name}</p>
                        <p className="text-[10px] font-bold text-slate-500">
                          Qtd: {deletingProduct.quantity} • {formatCurrency(deletingProduct.salePrice)}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className={`relative flex items-center bg-slate-100 border-2 rounded-2xl px-3 py-2.5 transition-colors ${stockAuthError ? 'border-red-500 bg-red-50' : 'border-slate-200 focus-within:border-emerald-500'}`}>
                    <KeyRound size={16} className="text-slate-400 mr-2 shrink-0" />
                    <input
                      type={showDeleteAuthSecret ? 'text' : 'password'}
                      autoFocus
                      value={stockAuthPassword}
                      onChange={(e) => {
                        setStockAuthPassword(e.target.value);
                        if (stockAuthError) setStockAuthError(false);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && confirmDelete()}
                      placeholder="Senha ADM/Fiscal ou código do cartão"
                      className="bg-transparent w-full text-xs font-bold text-slate-900 outline-none text-center"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDeleteAuthSecret(prev => !prev)}
                      className="text-slate-400 hover:text-slate-600 ml-2 shrink-0 p-1"
                      title={showDeleteAuthSecret ? 'Ocultar' : 'Mostrar'}
                    >
                      {showDeleteAuthSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={startCardScanner}
                    disabled={isVerifyingStockAuth}
                    className="w-full py-2.5 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <ScanBarcode size={15} />
                    Ler Cartão do Fiscal pela Câmera
                  </button>

                  {stockAuthError && (
                    <p className="text-[10px] font-black text-red-600 uppercase">
                      Senha ou código do cartão de acesso incorreto!
                    </p>
                  )}

                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        stopCardScanner();
                        setProductToDelete(null);
                        setStockAuthPassword('');
                        setStockAuthError(false);
                        setShowDeleteAuthSecret(false);
                      }}
                      className="flex-1 py-3.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-black text-[10px] uppercase tracking-widest transition-colors"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => confirmDelete()}
                      disabled={isVerifyingStockAuth || !stockAuthPassword.trim()}
                      className="flex-1 py-3.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-red-600/25 flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                    >
                      {isVerifyingStockAuth ? <Loader2 className="animate-spin" size={15} /> : 'Confirmar Exclusão'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })(),
        document.body
      )}

      {/* SCANNER DE CARTÃO DO FISCAL ACIMA DE TUDO */}
      {isCardScannerOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-topmost-modal="true"
          style={{ zIndex: 1000000 }}
          className="fixed inset-0 bg-slate-950 flex flex-col animate-in fade-in"
        >
          <div className="p-5 flex items-center justify-between border-b border-white/10">
            <div className="flex items-center gap-2 text-white">
              <ScanBarcode size={18} className="text-emerald-400" />
              <h3 className="font-black uppercase text-xs tracking-widest">Ler Cartão do Fiscal de Vendas</h3>
            </div>
            <button
              type="button"
              onClick={stopCardScanner}
              className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-full transition-colors"
            >
              <X size={20} />
            </button>
          </div>
          <div className="flex-1 relative flex items-center justify-center p-4">
            <div id="auth-card-scanner-region" className="w-full max-w-md h-full max-h-[60vh]"></div>
            <div className="absolute bottom-10 left-0 right-0 text-center px-6 pointer-events-none">
              <p className="text-white/80 text-[10px] font-bold uppercase tracking-widest bg-black/60 py-2.5 px-4 rounded-full inline-block">
                Aponte a câmera para o código de barras do cartão de acesso
              </p>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL DE AUTORIZAÇÃO PARA ALTERAR PRODUTO DO ESTOQUE */}
      {pendingStockEditList && (
        <div className="fixed inset-0 bg-slate-950/75 z-[120] flex items-center justify-center p-6 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white w-full max-w-xs rounded-[2rem] overflow-hidden shadow-2xl animate-in zoom-in-95">
            <div className="p-6 text-center space-y-4">
              <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto">
                <Lock size={28} />
              </div>
              <h3 className="font-black text-slate-800 uppercase text-sm">Alterar Produto do Estoque</h3>
              <p className="text-[10px] text-slate-500 font-bold uppercase leading-relaxed">
                Digite a senha do ADM ou Fiscal de Vendas para salvar alterações no produto.
              </p>
              <div className={`relative flex items-center bg-slate-100 border-2 rounded-xl px-3 py-2.5 ${stockAuthError ? 'border-red-500 bg-red-50' : 'border-slate-200'}`}>
                <KeyRound size={15} className="text-slate-400 mr-2 shrink-0" />
                <input
                  type="password"
                  autoFocus
                  value={stockAuthPassword}
                  onChange={(e) => setStockAuthPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && confirmStockEditAuth()}
                  placeholder="Senha do ADM ou Fiscal"
                  className="bg-transparent w-full text-xs font-bold text-slate-800 outline-none text-center"
                />
              </div>
              {stockAuthError && (
                <p className="text-[10px] font-black text-red-500 uppercase">Senha incorreta!</p>
              )}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPendingStockEditList(null);
                    setStockAuthPassword('');
                    setStockAuthError(false);
                  }}
                  className="flex-1 py-3 bg-slate-100 text-slate-500 rounded-xl font-black text-[9px] uppercase tracking-widest"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmStockEditAuth}
                  disabled={isVerifyingStockAuth || !stockAuthPassword.trim()}
                  className="flex-1 py-3 bg-blue-600 text-white rounded-xl font-black text-[9px] uppercase tracking-widest shadow-lg flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  {isVerifyingStockAuth ? <Loader2 className="animate-spin" size={14} /> : 'Autorizar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CADASTRO / EDIÇÃO */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 z-50 flex flex-col justify-end p-2 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-lg mx-auto rounded-[2.5rem] overflow-hidden shadow-2xl animate-in slide-in-from-bottom-10 flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-white shrink-0">
              <div className="flex items-center gap-2">
                <h3 className="font-black text-slate-800 text-base uppercase tracking-tight">{editingProduct ? 'Editar Item' : 'Novo Produto'}</h3>
                {!editingProduct && (
                  <span className="bg-blue-50 text-blue-600 text-[9px] font-black uppercase px-2 py-0.5 rounded-full">Inteligente</span>
                )}
              </div>
              <button 
                type="button" 
                onClick={handleRequestClose} 
                className="p-2 text-slate-400 hover:text-slate-600 bg-slate-50 hover:bg-slate-100 rounded-full transition-colors active:scale-95"
                title="Fechar cadastro"
              >
                <X size={18} />
              </button>
            </div>
            
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* Opção Inteligente de Foto com IA */}
              {aiEnabled && (
                <button
                  type="button"
                  onClick={() => setIsPhotoChoiceOpen(true)}
                  className="w-full py-3 px-4 bg-gradient-to-r from-blue-50 to-indigo-50 hover:from-blue-100/80 border border-blue-200/80 rounded-2xl flex items-center justify-between gap-3 text-blue-700 font-black text-xs uppercase tracking-wider shadow-sm active:scale-98 transition-all group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 bg-blue-600 text-white rounded-xl shadow-sm group-hover:scale-105 transition-transform">
                      <Sparkles size={14} className="animate-pulse" />
                    </div>
                    <div className="text-left">
                      <p className="font-black text-slate-800 text-xs">Preencher por Foto com IA</p>
                      <p className="text-[9px] text-blue-600 font-bold lowercase tracking-normal">extrai foto, nome, código, valores, descontos e fiscais</p>
                    </div>
                  </div>
                  <Camera size={18} className="text-blue-600 shrink-0" />
                </button>
              )}

              {/* Alerta de Sucesso da IA */}
              {aiSuccessBadge && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-2xl text-xs font-semibold flex items-start gap-2.5 animate-in fade-in">
                  <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-bold text-xs">{aiSuccessBadge}</p>
                  </div>
                  <button onClick={() => setAiSuccessBadge(null)} className="text-emerald-500 hover:text-emerald-700">
                    <X size={14} />
                  </button>
                </div>
              )}

              {/* Alerta de Informação / Demanda da IA */}
              {aiErrorBadge && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3.5 rounded-2xl text-xs flex flex-col gap-2.5 animate-in fade-in">
                  <div className="flex items-start gap-2.5">
                    <Sparkles size={18} className="text-amber-600 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="font-bold text-xs">{aiErrorBadge}</p>
                    </div>
                    <button onClick={() => setAiErrorBadge(null)} className="text-amber-500 hover:text-amber-700">
                      <X size={14} />
                    </button>
                  </div>
                  {formData.photo && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {tenantId && (
                        <button
                          type="button"
                          onClick={() => setIsAICreditsModalOpen(true)}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
                        >
                          <Sparkles size={12} />
                          <span>Adicionar Créditos Prioritários</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleRetryAIAnalysis}
                        disabled={isAnalyzingAI}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
                      >
                        <Sparkles size={12} />
                        <span>Tentar Reconhecimento Novamente</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Área de Foto do Produto */}
              <div className="flex flex-col items-center gap-2">
                <label className="relative active:scale-95 transition-all cursor-pointer group">
                  <div className="w-24 h-24 bg-slate-50 rounded-3xl border-2 border-dashed border-slate-200 group-hover:border-blue-400 flex items-center justify-center overflow-hidden transition-colors shadow-inner">
                    {isCompressing ? (
                      <Loader2 className="animate-spin text-blue-500" />
                    ) : formData.photo ? (
                      <img src={formData.photo} className="w-full h-full object-cover" alt="Produto" />
                    ) : (
                      <PackageOpen className="text-slate-200" size={32} />
                    )}
                  </div>
                  <div className="absolute -bottom-2 -right-2 bg-blue-600 text-white p-2 rounded-full border-4 border-white shadow-lg group-hover:bg-blue-700 transition-colors">
                    <Camera size={14} />
                  </div>
                  <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                </label>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <span className="text-[10px] text-slate-400 font-black uppercase tracking-widest">Foto do produto</span>
                  {formData.photo && (
                    <>
                      <button
                        type="button"
                        onClick={handleRetryAIAnalysis}
                        disabled={isAnalyzingAI}
                        className="text-[9px] text-blue-600 font-bold uppercase hover:underline flex items-center gap-1"
                      >
                        <Sparkles size={11} />
                        Reanalisar com IA
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData(f => ({ ...f, photo: null }))}
                        className="text-[9px] text-red-500 font-bold uppercase hover:underline"
                      >
                        Remover foto
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Campos do Formulário */}
              <div className="space-y-4">
                {/* Nome do Produto com Sincronização Fiscal Inteligente */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between ml-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      Nome do Produto <span className="text-red-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => syncFiscalByName(formData.name || '', formData.category)}
                      disabled={isSyncingFiscal || !formData.name?.trim()}
                      className="text-[9px] font-black uppercase text-emerald-600 hover:text-emerald-700 flex items-center gap-1 transition-all disabled:opacity-40 cursor-pointer"
                      title="Buscar Sugestão Fiscal (NCM, CEST, CFOP) com base no nome"
                    >
                      {isSyncingFiscal ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                      <span>Sugerir Fiscal</span>
                    </button>
                  </div>
                  <input 
                    value={formData.name || ''} 
                    onChange={(e) => handleNameChange(e.target.value)} 
                    onBlur={(e) => {
                      if (e.target.value.trim().length >= 2) {
                        syncFiscalByName(e.target.value, formData.category);
                      }
                    }}
                    placeholder="Ex: Arroz Branco Tipo 1 5kg, Feijão Carioca, Coca-Cola 2L..." 
                    className="w-full p-3.5 bg-slate-50 rounded-2xl outline-none font-bold text-sm focus:ring-2 focus:ring-blue-600 border border-slate-100" 
                  />

                  {/* Card de Sugestão Fiscal (100% Opcional - O usuário escolhe usar ou não) */}
                  {fiscalMatchSuggestion && fiscalMatchSuggestion.ncm && !isSuggestionDismissed && (
                    <div className="bg-emerald-50/90 border border-emerald-200 p-3 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs animate-in fade-in shadow-xs">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-emerald-600/10 flex items-center justify-center shrink-0 mt-0.5">
                          <Sparkles size={16} className="text-emerald-700" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-200/60 text-emerald-900">
                              Sugestão Fiscal Opcional
                            </span>
                            <span className="font-mono font-black text-xs text-emerald-900">
                              NCM {fiscalMatchSuggestion.ncm}
                            </span>
                          </div>
                          <p className="text-[11px] text-emerald-950 font-medium truncate">
                            {fiscalMatchSuggestion.ncmDescription || 'Classificação Fiscal Sugerida'}
                          </p>
                          <p className="text-[10px] text-emerald-700 font-bold">
                            CFOP sugerido: <strong>{fiscalMatchSuggestion.cfop || '5102'}</strong>
                            {fiscalMatchSuggestion.cest ? ` • CEST: ${fiscalMatchSuggestion.cest}` : ' • Sem CEST (Tributação normal)'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => {
                            setFormData(prev => ({
                              ...prev,
                              ncm: fiscalMatchSuggestion.ncm,
                              cest: fiscalMatchSuggestion.cest || '',
                              cfop: fiscalMatchSuggestion.cfop || '5102'
                            }));
                            setShowFiscalFields(true);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shadow-xs cursor-pointer flex items-center gap-1.5 ${
                            formData.ncm === fiscalMatchSuggestion.ncm
                              ? 'bg-emerald-700 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95'
                          }`}
                        >
                          <CheckCircle2 size={13} />
                          <span>{formData.ncm === fiscalMatchSuggestion.ncm ? 'Sugestão em Uso' : 'Usar Sugestão'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsSuggestionDismissed(true)}
                          className="px-2.5 py-1.5 text-slate-400 hover:text-slate-600 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all hover:bg-slate-100 cursor-pointer"
                          title="Dispensar sugestão e preencher manualmente"
                        >
                          Dispensar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Marca e Modelo */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Marca</label>
                    <input 
                      value={formData.brand || ''} 
                      onChange={(e)=>setFormData(f=>({...f,brand:e.target.value}))} 
                      placeholder="Ex: JBL, Apple, Samsung" 
                      className="w-full p-3 bg-slate-50 rounded-2xl outline-none font-bold text-xs focus:ring-2 focus:ring-blue-600 border border-slate-100" 
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Modelo / Versão</label>
                    <input 
                      value={formData.model || ''} 
                      onChange={(e)=>setFormData(f=>({...f,model:e.target.value}))} 
                      placeholder="Ex: Tune 510BT / 128GB" 
                      className="w-full p-3 bg-slate-50 rounded-2xl outline-none font-bold text-xs focus:ring-2 focus:ring-blue-600 border border-slate-100" 
                    />
                  </div>
                </div>

                {/* Categoria */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Categoria</label>
                  <input 
                    value={formData.category || ''} 
                    onChange={(e)=>setFormData(f=>({...f,category:e.target.value}))} 
                    placeholder="Ex: Áudio, Acessórios, Cabos, Capinhas" 
                    className="w-full p-3 bg-slate-50 rounded-2xl outline-none font-bold text-xs focus:ring-2 focus:ring-blue-600 border border-slate-100" 
                  />
                </div>

                {/* Código de Barras */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Código de Barras (EAN / UPC)</label>
                  <div className="flex gap-2">
                    <input 
                      value={formData.barcode || ''} 
                      onChange={(e)=>setFormData(f=>({...f,barcode:e.target.value}))} 
                      placeholder="Código de barras da embalagem" 
                      className="flex-1 p-3.5 bg-slate-50 rounded-2xl outline-none font-black text-xs text-blue-600 focus:ring-2 focus:ring-blue-600 border border-slate-100" 
                    />
                    <button 
                      type="button"
                      onClick={() => startScanner('form')} 
                      className="p-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl shadow-md active:scale-90 transition-all shrink-0"
                      title="Escanear com leitor"
                    >
                      <ScanBarcode size={20} />
                    </button>
                  </div>
                </div>

                {/* Valores: Custo e Venda */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                    <p className="text-[8px] font-black text-slate-400 uppercase mb-1">Custo Unitário</p>
                    <input 
                      value={formatCurrency(formData.costPrice||0).replace('R$','').trim()} 
                      onChange={(e)=>setFormData(f=>({...f,costPrice:parseCurrencyString(e.target.value)}))} 
                      className="w-full bg-transparent font-black text-slate-800 outline-none text-xs" 
                    />
                  </div>
                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                    <p className="text-[8px] font-black text-slate-400 uppercase mb-1">Venda Unitária</p>
                    <input 
                      value={formatCurrency(formData.salePrice||0).replace('R$','').trim()} 
                      onChange={(e)=>setFormData(f=>({...f,salePrice:parseCurrencyString(e.target.value)}))} 
                      className="w-full bg-transparent font-black text-blue-600 outline-none text-xs" 
                    />
                  </div>
                </div>

                {/* Seção de Desconto / Promoção */}
                <div className="bg-slate-50/70 p-3 rounded-2xl border border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowDiscountFields(!showDiscountFields)}
                      className="flex items-center gap-1.5 text-[9px] font-black text-slate-600 uppercase tracking-wider"
                    >
                      <Tag size={13} className="text-amber-500" />
                      <span>Desconto e Promoção na Caixa</span>
                      {showDiscountFields ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {(formData.promotionalPrice || (formData.discount || 0) > 0) && (
                      <span className="text-[8px] font-black bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md">Ativo</span>
                    )}
                  </div>

                  {showDiscountFields && (
                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <div>
                        <p className="text-[8px] font-black text-slate-400 uppercase mb-1">Preço Promocional (R$)</p>
                        <input 
                          value={formatCurrency(formData.promotionalPrice||0).replace('R$','').trim()} 
                          onChange={(e)=>{
                            const val = parseCurrencyString(e.target.value);
                            setFormData(f=>({ ...f, promotionalPrice: val, isPromotion: val > 0 }));
                          }} 
                          placeholder="0,00"
                          className="w-full p-2.5 bg-white rounded-xl font-black text-amber-600 outline-none text-xs border border-slate-200" 
                        />
                      </div>
                      <div>
                        <p className="text-[8px] font-black text-slate-400 uppercase mb-1">Desconto (%)</p>
                        <input 
                          type="number"
                          value={formData.discount || ''} 
                          onChange={(e)=>setFormData(f=>({...f,discount:parseFloat(e.target.value)||0}))} 
                          placeholder="Ex: 15"
                          className="w-full p-2.5 bg-white rounded-xl font-black text-slate-700 outline-none text-xs border border-slate-200" 
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Quantidade em Estoque */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Quantidade em Estoque</label>
                  <input 
                    type="number" 
                    value={formData.quantity ?? 1} 
                    onChange={(e)=>setFormData(f=>({...f,quantity:parseInt(e.target.value)||0}))} 
                    className="w-full p-3.5 bg-slate-50 rounded-2xl outline-none font-black text-sm border border-slate-100" 
                  />
                </div>

                {/* Descrição do Produto */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Descrição e Especificações</label>
                  <textarea 
                    rows={3}
                    value={formData.description || ''} 
                    onChange={(e)=>setFormData(f=>({...f,description:e.target.value}))} 
                    placeholder="Características contidas na caixa ou especificações manuais..." 
                    className="w-full p-3.5 bg-slate-50 rounded-2xl outline-none font-medium text-xs text-slate-700 focus:ring-2 focus:ring-blue-600 border border-slate-100 resize-none" 
                  />
                </div>

                {/* Acordeão de Informações Fiscais Obrigatórias (SEFAZ / ERP) */}
                <div className="bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200/80 space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowFiscalFields(!showFiscalFields)}
                    className="w-full flex items-center justify-between text-[9px] font-black text-slate-700 uppercase tracking-wider cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <FileText size={14} className="text-emerald-600" />
                      <span>Parâmetros Fiscais (SEFAZ / NF-e / NFC-e)</span>
                      {formData.csosnCst && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono text-[8px] font-bold">
                          {formData.csosnCst.length > 2 ? `CSOSN ${formData.csosnCst}` : `CST ${formData.csosnCst}`}
                        </span>
                      )}
                      {formData.cfop && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-mono text-[8px] font-bold">
                          CFOP {formData.cfop}
                        </span>
                      )}
                    </div>
                    {showFiscalFields ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {showFiscalFields && (
                    <div className="space-y-3.5 pt-2 animate-in fade-in border-t border-slate-200/60">
                      
                      {/* 💡 Dica de Ouro: Perfil Tributário / Regras Fiscais */}
                      <div className="p-3 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl border border-blue-200/80 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-black text-blue-900 uppercase tracking-wider flex items-center gap-1">
                            <Sparkles size={12} className="text-blue-600" />
                            <span>Perfil Tributário (Regra Fiscal Automática)</span>
                          </label>
                          <span className="text-[8px] font-bold bg-blue-600 text-white px-1.5 py-0.2 rounded-full uppercase">
                            Dica de Ouro
                          </span>
                        </div>

                        <select
                          value={formData.taxProfileId || ''}
                          onChange={(e) => {
                            const selectedId = e.target.value;
                            if (!selectedId) {
                              setFormData(f => ({ ...f, taxProfileId: '', taxProfileName: '' }));
                              return;
                            }
                            const prof = availableTaxProfiles.find(p => p.id === selectedId);
                            if (prof) {
                              setFormData(f => applyTaxProfileToProduct(f as any, prof));
                            }
                          }}
                          className="w-full p-2.5 bg-white rounded-xl font-black text-xs text-slate-800 outline-none border border-blue-200 focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="">-- Selecionar Perfil Tributário (Ou Preencher Manualmente) --</option>
                          {availableTaxProfiles.map(p => (
                            <option key={p.id} value={p.id}>{p.name} {p.isDefault ? '★ (Padrão)' : ''}</option>
                          ))}
                        </select>

                        {formData.taxProfileName && (
                          <p className="text-[9px] font-bold text-emerald-700 bg-emerald-50 p-1.5 rounded-lg border border-emerald-200 flex items-center gap-1">
                            <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                            <span>Regra aplicada: <strong>{formData.taxProfileName}</strong></span>
                          </p>
                        )}
                      </div>

                      {/* Código de Regime Tributário (CRT) */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
                          Código de Regime Tributário (CRT) <span className="text-red-500">*</span>
                        </label>
                        <select
                          value={formData.crtCode || '1'}
                          onChange={(e) => {
                            const code = e.target.value;
                            setFormData(f => ({ ...f, crtCode: code }));
                          }}
                          className="w-full p-2.5 bg-white rounded-xl font-bold text-xs text-slate-800 outline-none border border-slate-200 focus:ring-2 focus:ring-blue-600"
                        >
                          {CRT_OPTIONS.map(opt => (
                            <option key={opt.code} value={opt.code}>{opt.label}</option>
                          ))}
                        </select>
                      </div>

                      {/* 4. CSOSN ou CST (Regime ICMS) */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
                          4. CSOSN / CST (Regime de Tributação ICMS) <span className="text-red-500">*</span>
                        </label>
                        <select
                          value={formData.csosnCst || '0102'}
                          onChange={(e) => setFormData(f => ({ ...f, csosnCst: e.target.value }))}
                          className="w-full p-2.5 bg-white rounded-xl font-bold text-xs text-slate-800 outline-none border border-slate-200 focus:ring-2 focus:ring-blue-600"
                        >
                          <optgroup label="Simples Nacional (CSOSN)">
                            {CSOSN_SIMPLES_OPTIONS.map(opt => (
                              <option key={opt.code} value={opt.code}>{opt.label}</option>
                            ))}
                          </optgroup>
                          <optgroup label="Regime Normal (CST ICMS)">
                            {CST_ICMS_NORMAL_OPTIONS.map(opt => (
                              <option key={opt.code} value={opt.code}>{opt.label}</option>
                            ))}
                          </optgroup>
                        </select>
                      </div>

                      {/* 5. Origem da Mercadoria (0 a 8) */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
                          5. Origem da Mercadoria (0 a 8)
                        </label>
                        <select
                          value={formData.origin || '0'}
                          onChange={(e) => setFormData(f => ({ ...f, origin: e.target.value }))}
                          className="w-full p-2.5 bg-white rounded-xl font-bold text-xs text-slate-800 outline-none border border-slate-200 focus:ring-2 focus:ring-blue-600"
                        >
                          {ORIGIN_OPTIONS.map(opt => (
                            <option key={opt.code} value={opt.code}>{opt.label}</option>
                          ))}
                        </select>
                      </div>

                      {/* 6. CST de PIS e CST de COFINS */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">CST de PIS (2 dígitos)</label>
                          <select
                            value={formData.cstPis || '49'}
                            onChange={(e) => setFormData(f => ({ ...f, cstPis: e.target.value }))}
                            className="w-full p-2.5 bg-white rounded-xl font-bold text-xs text-slate-800 outline-none border border-slate-200 focus:ring-2 focus:ring-blue-600"
                          >
                            {CST_PIS_COFINS_OPTIONS.map(opt => (
                              <option key={opt.code} value={opt.code}>{opt.label}</option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">CST de COFINS (2 dígitos)</label>
                          <select
                            value={formData.cstCofins || '49'}
                            onChange={(e) => setFormData(f => ({ ...f, cstCofins: e.target.value }))}
                            className="w-full p-2.5 bg-white rounded-xl font-bold text-xs text-slate-800 outline-none border border-slate-200 focus:ring-2 focus:ring-blue-600"
                          >
                            {CST_PIS_COFINS_OPTIONS.map(opt => (
                              <option key={opt.code} value={opt.code}>{opt.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Banner de Recomendação Fiscal dentro da seção tributária */}
                      {fiscalMatchSuggestion && fiscalMatchSuggestion.ncm && (
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <Sparkles size={14} className="text-blue-600 shrink-0" />
                              <span className="text-[10px] font-black uppercase text-slate-700 tracking-wider">
                                Sugestão Fiscal do Sistema (Opcional):
                              </span>
                            </div>
                            {formData.ncm === fiscalMatchSuggestion.ncm ? (
                              <span className="text-[9px] font-black uppercase text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">
                                ✓ Sugestão Aplicada
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({
                                  ...prev,
                                  ncm: fiscalMatchSuggestion.ncm,
                                  cest: fiscalMatchSuggestion.cest || '',
                                  cfop: fiscalMatchSuggestion.cfop || '5102'
                                }))}
                                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[9px] font-black uppercase tracking-wider transition-all shadow-xs cursor-pointer"
                              >
                                Preencher com Sugestão
                              </button>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 font-medium">
                            <span className="font-mono font-bold text-slate-900">NCM {fiscalMatchSuggestion.ncm}</span> ({fiscalMatchSuggestion.ncmDescription}) • CFOP: <strong>{fiscalMatchSuggestion.cfop || '5102'}</strong> {fiscalMatchSuggestion.cest ? `• CEST: ${fiscalMatchSuggestion.cest}` : ''}
                          </div>
                        </div>
                      )}

                      {/* NCM, CEST e CFOP Padrão */}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <p className="text-[8px] font-black text-slate-500 uppercase mb-1">NCM (8 dígitos)</p>
                          <input 
                            value={formData.ncm || ''} 
                            onChange={(e)=>setFormData(f=>({...f,ncm:e.target.value}))} 
                            placeholder="Ex: 1006.30.21"
                            className="w-full p-2.5 bg-white rounded-xl font-bold font-mono text-slate-700 outline-none text-xs border border-slate-200 focus:border-blue-500" 
                          />
                        </div>
                        <div>
                          <p className="text-[8px] font-black text-slate-500 uppercase mb-1">CEST (Opcional)</p>
                          <input 
                            value={formData.cest || ''} 
                            onChange={(e)=>setFormData(f=>({...f,cest:e.target.value}))} 
                            placeholder="Código CEST"
                            className="w-full p-2.5 bg-white rounded-xl font-bold font-mono text-slate-700 outline-none text-xs border border-slate-200 focus:border-blue-500" 
                          />
                        </div>
                        <div>
                          <p className="text-[8px] font-black text-slate-500 uppercase mb-1">CFOP Interno</p>
                          <input 
                            value={formData.cfop || '5102'} 
                            onChange={(e)=>setFormData(f=>({...f,cfop:e.target.value}))} 
                            placeholder="5102"
                            className="w-full p-2.5 bg-white rounded-xl font-bold font-mono text-blue-700 outline-none text-xs border border-blue-200 focus:border-blue-500" 
                          />
                        </div>
                      </div>

                      {/* Aviso de Conversão Automática de CFOP Interestadual */}
                      <div className="bg-purple-50 border border-purple-200 p-2.5 rounded-xl text-[10px] font-bold text-purple-900 space-y-0.5">
                        <p className="flex items-center gap-1 font-black text-purple-950">
                          <Tag size={12} className="text-purple-600" />
                          <span>Conversão Automática de CFOP Interestadual:</span>
                        </p>
                        <p className="text-purple-800 leading-normal font-medium">
                          Ao realizar uma venda para outro estado, o ERP altera o 1º dígito do CFOP automaticamente (ex: <strong>{(formData.cfop || '5102')}</strong> ➔ <strong>{(formData.cfop?.startsWith('5') ? '6' + formData.cfop.slice(1) : '6102')}</strong>).
                        </p>
                      </div>

                      {/* Sub-acordeão de Parâmetros Fiscais Avançados */}
                      <div className="border border-slate-200 rounded-xl overflow-hidden mt-3 bg-white">
                        <button
                          type="button"
                          onClick={() => setShowAdvancedProductTaxes(!showAdvancedProductTaxes)}
                          className="w-full flex items-center justify-between p-3 text-[9px] font-black uppercase text-slate-600 hover:text-blue-600 tracking-wider bg-slate-50 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <Sliders size={13} className="text-blue-500" />
                            <span>Configurações Fiscais Avançadas (IPI / ST / ISS / PIS)</span>
                          </div>
                          <span>{showAdvancedProductTaxes ? 'Ocultar ▲' : 'Ver Detalhes ▼'}</span>
                        </button>

                        {showAdvancedProductTaxes && (
                          <div className="p-3.5 space-y-4 text-xs animate-in slide-in-from-top-1 duration-150 border-t border-slate-150">
                            {/* Operação e Destinatário */}
                            <div className="grid grid-cols-2 gap-2.5">
                              <div className="space-y-1">
                                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tipo de Operação</label>
                                <select
                                  value={formData.tipoOperacao || 'saida'}
                                  onChange={(e) => setFormData(f => ({ ...f, tipoOperacao: e.target.value as any }))}
                                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                >
                                  <option value="saida">Saída (Venda / Prestação)</option>
                                  <option value="entrada">Entrada (Compra / Devolução)</option>
                                </select>
                              </div>
                              <div className="space-y-1">
                                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Destino da Operação</label>
                                <select
                                  value={formData.destinoOperacao || 'interna'}
                                  onChange={(e) => setFormData(f => ({ ...f, destinoOperacao: e.target.value as any }))}
                                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                >
                                  <option value="interna">Interna (Dentro do Estado)</option>
                                  <option value="interestadual">Interestadual (Fora do Estado)</option>
                                  <option value="exterior">Exterior (Exportação)</option>
                                </select>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Tipo do Destinatário</label>
                              <select
                                  value={formData.tipoDestinatario || 'nao_contribuinte'}
                                  onChange={(e) => setFormData(f => ({ ...f, tipoDestinatario: e.target.value as any }))}
                                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                              >
                                  <option value="contribuinte">Contribuinte de ICMS</option>
                                  <option value="nao_contribuinte">Não Contribuinte</option>
                                  <option value="produtor_rural">Produtor Rural</option>
                              </select>
                            </div>

                            {/* ICMS e ST */}
                            <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-100 space-y-3">
                              <span className="text-[9px] font-black text-emerald-800 uppercase tracking-wider block">Regras de ICMS & Substituição Tributária (ST)</span>
                              <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-emerald-700 uppercase">Det. BC ICMS</label>
                                  <select
                                    value={formData.modalidadeBc || 'op'}
                                    onChange={(e) => setFormData(f => ({ ...f, modalidadeBc: e.target.value as any }))}
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-bold text-slate-800"
                                  >
                                    <option value="op">Valor da Operação</option>
                                    <option value="pauta">Pauta</option>
                                    <option value="tabelado">Preço Tabelado</option>
                                    <option value="mva">MVA %</option>
                                  </select>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-emerald-700 uppercase">Percentual MVA (%)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={formData.mvaPercentual || 0}
                                    onChange={(e) => setFormData(f => ({ ...f, mvaPercentual: parseFloat(e.target.value) || 0 }))}
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                  />
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-emerald-700 uppercase">Alíquota ST Dest. (%)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={formData.icmsStAliquotaDestino || 0}
                                    onChange={(e) => setFormData(f => ({ ...f, icmsStAliquotaDestino: parseFloat(e.target.value) || 0 }))}
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-emerald-700 uppercase">FCP Alíquota (%)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={formData.fcpAliquota || 0}
                                    onChange={(e) => setFormData(f => ({ ...f, fcpAliquota: parseFloat(e.target.value) || 0 }))}
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* PIS & COFINS Tipo de Cálculo */}
                            <div className="grid grid-cols-2 gap-2.5">
                              <div className="space-y-1">
                                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Cálculo PIS</label>
                                <select
                                  value={formData.pisTipoCalculo || 'percentual'}
                                  onChange={(e) => setFormData(f => ({ ...f, pisTipoCalculo: e.target.value as any }))}
                                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                >
                                  <option value="percentual">Percentual (%)</option>
                                  <option value="valor">Em Valor (R$)</option>
                                </select>
                              </div>
                              <div className="space-y-1">
                                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Cálculo COFINS</label>
                                <select
                                  value={formData.cofinsTipoCalculo || 'percentual'}
                                  onChange={(e) => setFormData(f => ({ ...f, cofinsTipoCalculo: e.target.value as any }))}
                                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                >
                                  <option value="percentual">Percentual (%)</option>
                                  <option value="valor">Em Valor (R$)</option>
                                </select>
                              </div>
                            </div>

                            {/* IPI */}
                            <div className="p-3 bg-amber-50/50 rounded-xl border border-amber-100 space-y-3">
                              <span className="text-[9px] font-black text-amber-800 uppercase tracking-wider block">Regras de IPI (Indústria / Importação)</span>
                              <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-amber-700 uppercase">CST de IPI</label>
                                  <input
                                    type="text"
                                    maxLength={2}
                                    value={formData.cstIpi || '99'}
                                    onChange={(e) => setFormData(f => ({ ...f, cstIpi: e.target.value }))}
                                    placeholder="Ex: 99"
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-amber-700 uppercase">cEnq IPI (3 dígitos)</label>
                                  <input
                                    type="text"
                                    maxLength={3}
                                    value={formData.cEnqIpi || '999'}
                                    onChange={(e) => setFormData(f => ({ ...f, cEnqIpi: e.target.value.replace(/\D/g, '') }))}
                                    placeholder="Ex: 999"
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* ISS / NFS-e */}
                            <div className="p-3 bg-purple-50/50 rounded-xl border border-purple-100 space-y-3">
                              <span className="text-[9px] font-black text-purple-800 uppercase tracking-wider block">Configurações de ISS / NFS-e (Serviços)</span>
                              <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-purple-700 uppercase">Exigibilidade</label>
                                  <select
                                    value={formData.issExigibilidade || 'exigivel'}
                                    onChange={(e) => setFormData(f => ({ ...f, issExigibilidade: e.target.value as any }))}
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-bold text-slate-800"
                                  >
                                    <option value="exigivel">Exigível</option>
                                    <option value="nao_incidencia">Não Incidência</option>
                                    <option value="isencao">Isenção</option>
                                    <option value="exportacao">Exportação</option>
                                    <option value="suspenso">Suspenso</option>
                                  </select>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-purple-700 uppercase">Aliq. ISS (%)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={formData.issAliquota || 0}
                                    onChange={(e) => setFormData(f => ({ ...f, issAliquota: parseFloat(e.target.value) || 0 }))}
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-purple-700 uppercase">Item LC 116/03</label>
                                  <input
                                    type="text"
                                    value={formData.itemLc116 || ''}
                                    onChange={(e) => setFormData(f => ({ ...f, itemLc116: e.target.value }))}
                                    placeholder="Ex: 07.02"
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[9px] font-bold text-purple-700 uppercase">CTN (6 dígitos)</label>
                                  <input
                                    type="text"
                                    maxLength={6}
                                    value={formData.codigoTributacaoNacional || ''}
                                    onChange={(e) => setFormData(f => ({ ...f, codigoTributacaoNacional: e.target.value.replace(/\D/g, '') }))}
                                    placeholder="Ex: 010101"
                                    className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800"
                                  />
                                </div>
                              </div>

                              <div className="border-t border-purple-200/50 pt-2.5">
                                {(formData.crtCode || '1') === '4' ? (
                                  <div className="text-[10px] font-bold text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200 leading-normal">
                                    ⚠️ <strong>Retenção de ISS Bloqueada (MEI):</strong> O ISS do MEI nunca pode ser retido na fonte pelo tomador. ERP força retido como <strong>Não</strong>.
                                  </div>
                                ) : (
                                  <div className="space-y-2.5">
                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={!!formData.issRetencao}
                                        onChange={(e) => setFormData(f => ({ ...f, issRetencao: e.target.checked }))}
                                        className="w-3.5 h-3.5 rounded text-purple-600 border-slate-300"
                                      />
                                      <span className="text-[10px] font-black text-purple-950 uppercase">Retenção de ISS</span>
                                    </label>

                                    {formData.issRetencao && (
                                      <div className="space-y-1 animate-in fade-in">
                                        <label className="text-[9px] font-bold text-purple-700 uppercase">Responsável</label>
                                        <select
                                          value={formData.issResponsavelRetencao || 'prestador'}
                                          onChange={(e) => setFormData(f => ({ ...f, issResponsavelRetencao: e.target.value as any }))}
                                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-bold text-slate-800"
                                        >
                                          <option value="prestador">Prestador (Sua Empresa)</option>
                                          <option value="tomador">Tomador (Cliente)</option>
                                        </select>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="p-5 bg-slate-50 border-t border-slate-100 flex gap-3 shrink-0">
              <button 
                type="button" 
                onClick={handleRequestClose} 
                className="flex-1 py-3.5 font-black text-slate-500 hover:text-slate-800 uppercase text-[10px] tracking-widest transition-colors rounded-2xl hover:bg-slate-200/60 active:scale-95"
              >
                Sair
              </button>
              <button onClick={handleSave} disabled={isSaving || isCompressing} className="flex-[2] py-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-xl active:scale-95 transition-all">
                {isSaving ? <Loader2 className="animate-spin mx-auto" size={16} /> : 'Confirmar e Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL COMPACTO E ELEGANTE DE CONFIRMAÇÃO DE DESCARTE */}
      {showDiscardConfirm && (
        <div className="fixed inset-0 bg-slate-950/80 z-[200] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] overflow-hidden shadow-2xl p-6 space-y-5 animate-in zoom-in-95">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center shrink-0">
                <AlertTriangle size={24} />
              </div>
              <div>
                <h4 className="font-black text-slate-800 text-sm uppercase tracking-tight">Descartar Cadastro?</h4>
                <p className="text-[11px] text-slate-400 font-bold uppercase tracking-wider">Aviso de Segurança</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 font-medium leading-relaxed bg-slate-50 p-4 rounded-2xl border border-slate-100">
              Ao sair agora, os dados digitados <strong className="text-slate-900 font-bold">não serão salvos no sistema</strong> e o produto será cancelado.
            </p>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowDiscardConfirm(false)}
                className="py-3.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-black text-xs uppercase tracking-wider transition-all active:scale-95"
              >
                Continuar Editando
              </button>
              <button
                type="button"
                onClick={forceCloseAndDiscard}
                className="py-3.5 px-4 bg-red-600 hover:bg-red-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg shadow-red-500/25 transition-all active:scale-95"
              >
                Sim, Descartar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE ESCOLHA: CÂMERA OU GALERIA PARA CADASTRO POR FOTO */}
      {isPhotoChoiceOpen && (
        <div className="fixed inset-0 bg-slate-950/80 z-[120] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] overflow-hidden shadow-2xl animate-in zoom-in-95 p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-sm uppercase">Cadastro por Foto</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Inteligência Artificial</p>
                </div>
              </div>
              <button onClick={() => setIsPhotoChoiceOpen(false)} className="p-2 text-slate-400 bg-slate-50 hover:bg-slate-100 rounded-full">
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-slate-500 font-medium leading-relaxed">
              Tire uma foto nítida da embalagem, rótulo ou caixa do produto. A IA preencherá automaticamente foto, nome, código de barras, valores, descontos, descrição e dados fiscais. O que não estiver na caixa pode ser escrito manualmente!
            </p>

            <div className="grid grid-cols-1 gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  cameraInputRef.current?.click();
                }}
                className="w-full py-4 px-5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-3 shadow-lg shadow-blue-500/25 active:scale-95 transition-all"
              >
                <Camera size={18} />
                <span>Tirar Foto com a Câmera</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  galleryInputRef.current?.click();
                }}
                className="w-full py-3.5 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-3 active:scale-95 transition-all"
              >
                <ImageIcon size={18} />
                <span>Escolher da Galeria / Arquivos</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OVERLAY DE ANÁLISE COM IA */}
      {isAnalyzingAI && (
        <div className="fixed inset-0 bg-slate-950/90 z-[150] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-8 text-center space-y-5 shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="relative w-24 h-24 mx-auto">
              <div className="w-full h-full bg-blue-50 rounded-3xl flex items-center justify-center border-2 border-dashed border-blue-300 overflow-hidden shadow-inner">
                {formData.photo ? (
                  <img src={formData.photo} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <Camera size={36} className="text-blue-500 animate-pulse" />
                )}
              </div>
              <div className="absolute -inset-1 rounded-3xl border-2 border-blue-500 animate-ping opacity-25 pointer-events-none" />
              <div className="absolute -bottom-2 -right-2 bg-blue-600 text-white p-2 rounded-full shadow-lg">
                <Sparkles size={16} className="animate-spin" />
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-black text-slate-800 text-base uppercase tracking-tight">Analisando Produto</h3>
              <p className="text-xs text-blue-600 font-bold min-h-[2.5rem] flex items-center justify-center">
                {aiProgressMessage || 'Identificando informações da caixa...'}
              </p>
            </div>

            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div className="bg-gradient-to-r from-blue-500 to-indigo-600 h-full w-2/3 animate-pulse" />
            </div>

            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
              Identificando foto, nome, código de barras, valores e dados fiscais
            </p>
          </div>
        </div>
      )}

      {/* INPUTS INVISÍVEIS PARA CÂMERA E GALERIA */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handlePhotoCaptureForAI(file);
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handlePhotoCaptureForAI(file);
          e.target.value = '';
        }}
      />

      {/* MODAL SCANNER */}
      {isScannerOpen && (
        <div className="fixed inset-0 bg-slate-950 z-[200] flex flex-col animate-in fade-in">
           <div className="p-6 flex items-center justify-between border-b border-white/10">
              <h3 className="font-black text-white uppercase text-xs tracking-widest">Scanner de Código</h3>
              <button onClick={stopScanner} className="p-2 bg-white/10 text-white rounded-full"><X size={20} /></button>
           </div>
           <div className="flex-1 relative flex items-center justify-center">
              <div id="scanner-region" className="w-full h-full max-h-[60vh]"></div>
              <div className="absolute bottom-10 left-0 right-0 text-center px-6 pointer-events-none">
                <p className="text-white/60 text-[10px] font-bold uppercase tracking-widest bg-black/40 py-2 px-4 rounded-full inline-block">Aproxime o código lentamente para focar</p>
              </div>
           </div>
        </div>
      )}

      {/* MODAL DE COMPRA DE CRÉDITOS DE IA */}
      <AICreditsModal
        isOpen={isAICreditsModalOpen}
        onClose={() => setIsAICreditsModalOpen(false)}
        tenantId={tenantId || ''}
        storeName={settings?.storeName || 'Minha Loja'}
        currentCredits={aiCredits}
        onCreditsUpdated={(newCredits) => setAiCredits(newCredits)}
      />
    </div>
  );
};

export default StockTab;
