
import React, { useState, useEffect, useMemo } from 'react';
import { Link2, Users, Plus, Store, ShieldCheck, LogOut, Key, Trash2, CheckCircle2, Globe, Server, Shield, Loader2, AlertCircle, X, Camera, Calendar, Clock, DollarSign, Settings2, Phone, Search, Copy, Check, KeySquare, CreditCard, Sparkles, Eye, EyeOff, Power, AlertTriangle, Cpu, FileText, Receipt, Upload, RefreshCw, Filter, Zap, TrendingUp, HelpCircle } from 'lucide-react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ptBR } from 'date-fns/locale/pt-BR';
import 'react-datepicker/dist/react-datepicker.css';

registerLocale('pt-BR', ptBR);
import { OnlineDB } from '../utils/api';
import { BusinessSegment } from '../types';
import { SegmentSelector } from './SegmentSelector';
import { SuperAdminFiscalModal } from './SuperAdminFiscalModal';
import { SuperAdminResellerModal } from './SuperAdminResellerModal';
import { SuperAdminFinancialDashboard } from './SuperAdminFinancialDashboard';
import { SuperAdminGatewaySettings } from './SuperAdminGatewaySettings';
import { Tooltip } from './reseller/Tooltip';

interface Props {
  onLogout: () => void;
  onLoginAs: (tenantId: string) => void;
}

const SuperAdminDashboard: React.FC<Props> = ({ onLogout, onLoginAs }) => {
  const [activeMainTab, setActiveMainTab] = useState<'tenants' | 'finance' | 'gateways'>('tenants');
  const [tenantStatusFilter, setTenantStatusFilter] = useState<'all' | 'paid' | 'warning' | 'expired' | 'trial'>('all');
  const [quickProcessingId, setQuickProcessingId] = useState<string | null>(null);
  const [tenants, setTenants] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [formData, setFormData] = useState<{
    storeName: string;
    username: string;
    password: string;
    logoUrl: string | null;
    phoneNumber: string;
    businessSegment: BusinessSegment;
  }>({ 
    storeName: '', 
    username: '', 
    password: '', 
    logoUrl: null, 
    phoneNumber: '',
    businessSegment: 'assistencia_tecnica'
  });
  const [tenantToDelete, setTenantToDelete] = useState<{ id: string, name: string } | null>(null);
  const [tenantToConfirmRenew, setTenantToConfirmRenew] = useState<{
    id: string;
    name: string;
    currentExpiryStr?: string;
    planType?: string;
    newExpiryStr: string;
    monthlyPrice?: number;
  } | null>(null);
  const [tenantToEditSub, setTenantToEditSub] = useState<{ id: string, name: string, expiresAt: string, status: string, planType?: string } | null>(null);
  const [tenantToEditPublicUrl, setTenantToEditPublicUrl] = useState<{ id: string, name: string, url: string } | null>(null);
  const [tenantToEditPrices, setTenantToEditPrices] = useState<{ id: string, name: string, monthly?: number, quarterly?: number, yearly?: number } | null>(null);
  const [tenantToEditFeatures, setTenantToEditFeatures] = useState<{ id: string; name: string; features: any; maxUsers: number; maxOS: number; maxProducts: number; printerSize: 58 | 80; retentionMonths: number; } | null>(null);
  const [globalPlans, setGlobalPlans] = useState<any>({});
  const [isEditingGlobal, setIsEditingGlobal] = useState(false);
  const [isAiConfigModalOpen, setIsAiConfigModalOpen] = useState(false);
  const [isFiscalConfigModalOpen, setIsFiscalConfigModalOpen] = useState(false);
  const [isResellerModalOpen, setIsResellerModalOpen] = useState(false);
  const [fiscalInitialTab, setFiscalInitialTab] = useState<'import' | 'records' | 'sync' | 'test'>('import');

  const openFiscalModal = (tab: 'import' | 'records' | 'sync' | 'test' = 'import') => {
    setFiscalInitialTab(tab);
    setIsFiscalConfigModalOpen(true);
  };
  const [showApiKey, setShowApiKey] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [testKeyResult, setTestKeyResult] = useState<{ success: boolean; message: string } | null>(null);
  const [systemAiStatus, setSystemAiStatus] = useState<any>(null);
  const [newSubDate, setNewSubDate] = useState('');
  const [newPlanType, setNewPlanType] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [isCompressing, setIsCompressing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const handleChangePassword = async () => {
    if (!oldPassword || !newPassword || !confirmPassword) {
      setPasswordError("Preencha todos os campos.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("As senhas não coincidem.");
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError("A nova senha deve ter pelo menos 6 caracteres.");
      return;
    }

    setIsChangingPassword(true);
    setPasswordError(null);

    try {
      const result = await OnlineDB.changeSuperPassword(oldPassword, newPassword);
      if (result.success) {
        setIsPasswordModalOpen(false);
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        alert("Senha do Super Admin alterada com sucesso!");
      } else {
        setPasswordError(result.message || "Erro ao alterar senha.");
      }
    } catch (err) {
      setPasswordError("Erro de conexão.");
    } finally {
      setIsChangingPassword(false);
    }
  };

  // Corrige o problema de fuso horário ao converter string YYYY-MM-DD para Date
  const parseDate = (dateString: string) => {
    if (!dateString) return new Date();
    const [year, month, day] = dateString.split('-').map(Number);
    return new Date(year, month - 1, day);
  };


  useEffect(() => {
    const initDashboard = async () => {
      const settings = await loadGlobalSettings();
      const loadedDays = Number(settings?.trial?.trialDays);
      const effectiveTrialDays = Number.isFinite(loadedDays) && loadedDays > 0 ? Math.floor(loadedDays) : 7;
      await loadTenants(effectiveTrialDays);
    };
    initDashboard();
  }, []);

  const globalTrialDays = useMemo(() => {
    const days = Number(globalPlans?.trial?.trialDays);
    return Number.isFinite(days) && days > 0 ? Math.floor(days) : 7;
  }, [globalPlans]);

  const globalMonthlyPrice = useMemo(() => {
    const price = Number(globalPlans?.monthly?.price);
    return Number.isFinite(price) && price > 0 ? price : 49.90;
  }, [globalPlans]);

  const formatDateBR = (dateStr: string | null | undefined) => {
    if (!dateStr) return 'N/A';
    try {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
        const [y, m, d] = dateStr.trim().split('-');
        return `${d}/${m}/${y}`;
      }
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      }).format(date);
    } catch (e) {
      return dateStr;
    }
  };

  const formatDateTimeBR = (dateStr: string | null | undefined) => {
    if (!dateStr) return 'N/A';
    try {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
        return formatDateBR(dateStr);
      }
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }).format(date).replace(', ', ' às ');
    } catch (e) {
      return dateStr;
    }
  };

  const getTenantSubInfo = (t: any) => {
    const now = new Date();
    const expiresAt = t.subscription_expires_at ? new Date(t.subscription_expires_at) : null;
    const isTrial = t.subscription_status === 'trial';
    const monthlyPrice = Number(t.custom_monthly_price) || globalMonthlyPrice;

    let paymentCategory: 'paid' | 'warning' | 'expired' | 'trial' = 'expired';
    let daysRemaining = 0;

    if (expiresAt && !isNaN(expiresAt.getTime())) {
      const diffMs = expiresAt.getTime() - now.getTime();
      const isEndOfDayManual =
        expiresAt.getHours() === 23 &&
        expiresAt.getMinutes() === 59 &&
        expiresAt.getSeconds() === 59;

      if (isEndOfDayManual) {
        const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const expMidnight = new Date(expiresAt.getFullYear(), expiresAt.getMonth(), expiresAt.getDate());
        daysRemaining = Math.round((expMidnight.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24));
        if (diffMs <= 0 || daysRemaining < 0 || t.subscription_status === 'expired') {
          paymentCategory = 'expired';
        } else if (isTrial) {
          paymentCategory = 'trial';
        } else if (daysRemaining > 7) {
          paymentCategory = 'paid';
        } else {
          paymentCategory = 'warning';
        }
      } else {
        if (diffMs <= 0 || t.subscription_status === 'expired') {
          paymentCategory = 'expired';
          daysRemaining = Math.min(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
        } else {
          daysRemaining = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
          if (isTrial) {
            paymentCategory = 'trial';
          } else if (daysRemaining > 7) {
            paymentCategory = 'paid';
          } else {
            paymentCategory = 'warning';
          }
        }
      }
    } else if (isTrial) {
      paymentCategory = 'trial';
      daysRemaining = globalTrialDays;
    } else {
      paymentCategory = 'expired';
    }

    return { paymentCategory, daysRemaining, monthlyPrice };
  };

  const loadGlobalSettings = async () => {
    const settings = await OnlineDB.getGlobalSettings();
    setGlobalPlans(settings);
    try {
      const status = await OnlineDB.getAISystemStatus();
      setSystemAiStatus(status);
    } catch (_) {}
    return settings;
  };

  const loadTenants = async (overrideTrialDays?: number) => {
    setIsLoading(true);
    try {
      const data = await OnlineDB.getTenants();
      // Filtra a loja de sistema para não aparecer no dashboard
      const filteredData = (data || []).filter(t => 
        t.id !== 'SYSTEM' && 
        t.id !== 'system-settings' && 
        !t.store_name?.toLowerCase().includes('system settings') &&
        !t.store_name?.toLowerCase().includes('sistem settings')
      );

      const effectiveTrialDays = overrideTrialDays || globalTrialDays;
      const normalizedData = await Promise.all(
        filteredData.map(async (t: any) => {
          if (t.subscription_status !== 'trial' || !t.created_at) return t;
          const created = new Date(t.created_at);
          if (isNaN(created.getTime())) return t;
          const exp = t.subscription_expires_at ? new Date(t.subscription_expires_at) : null;
          const exactExpiryMs = created.getTime() + effectiveTrialDays * 24 * 60 * 60 * 1000;
          const isLegacyUtcEndOfDay =
            !exp ||
            isNaN(exp.getTime()) ||
            (exp.getUTCMinutes() === 59 && exp.getUTCSeconds() === 59 && Math.abs(exp.getTime() - exactExpiryMs) > 60000);

          if (isLegacyUtcEndOfDay) {
            const exactExpiry = new Date(exactExpiryMs).toISOString();
            try {
              await OnlineDB.setSubscriptionDate(t.id, exactExpiry, 'trial');
            } catch (_) {}
            return { ...t, subscription_expires_at: exactExpiry };
          }
          return t;
        })
      );

      setTenants(normalizedData);
    } catch (e) {
      console.error("Erro ao carregar lojas", e);
    } finally {
      setIsLoading(false);
    }
  };

  const compressImage = (base64Str: string, size: number = 500): Promise<string> => {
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

  const handleLogoUpload = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (file) {
        setIsCompressing(true);
        const reader = new FileReader();
        reader.onloadend = async () => {
          const compressed = await compressImage(reader.result as string);
          setFormData(prev => ({ ...prev, logoUrl: compressed }));
          setIsCompressing(false);
        };
        reader.readAsDataURL(file);
      }
    };
    input.click();
  };

    const handlePlanChange = (planId: string, field: string, value: any) => {
    setGlobalPlans((prev: any) => ({
      ...prev,
      [planId]: {
        ...prev[planId],
        [field]: value
      }
    }));
  };

  const handleCreateTenant = async () => {
    setErrorMsg(null);
    if (!formData.storeName || !formData.username || !formData.password) {
      return alert('Preencha todos os campos.');
    }
    
    setIsSaving(true);
    try {
      const tenantId = 'LOJA_' + Math.random().toString(36).substr(2, 5).toUpperCase();
      const result = await OnlineDB.createTenant({
        id: tenantId,
        storeName: formData.storeName,
        adminUsername: formData.username,
        adminPasswordPlain: formData.password,
        logoUrl: formData.logoUrl,
        phoneNumber: formData.phoneNumber,
        businessSegment: formData.businessSegment,
        trialDays: globalTrialDays
      });

      if (result.success) {
        setFormData({ 
          storeName: '', 
          username: '', 
          password: '', 
          logoUrl: null, 
          phoneNumber: '', 
          businessSegment: 'assistencia_tecnica' 
        });
        setIsRegisterModalOpen(false);
        await loadTenants();
      } else {
        setErrorMsg(result.message);
      }
    } catch (e) {
      setErrorMsg("Erro na comunicação com o Supabase.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestApiKey = async (customKey?: string) => {
    setIsTestingKey(true);
    setTestKeyResult(null);
    try {
      const keyToUse = customKey !== undefined ? customKey : (globalPlans.aiApiKey || '');
      const res = await OnlineDB.testAIApiKey(keyToUse);
      if (res.success) {
        setTestKeyResult({ success: true, message: res.message || 'Chave validada com sucesso no Google Gemini!' });
      } else {
        setTestKeyResult({ success: false, message: res.error || 'Falha ao validar chave de API.' });
      }
    } catch (err: any) {
      setTestKeyResult({ success: false, message: 'Erro ao comunicar com o servidor de IA.' });
    } finally {
      setIsTestingKey(false);
    }
  };

  const handleSaveAiConfig = async () => {
    setIsSaving(true);
    try {
      const res = await OnlineDB.updateGlobalSettings(globalPlans);
      if (res.success) {
        const status = await OnlineDB.getAISystemStatus();
        setSystemAiStatus(status);
        setIsAiConfigModalOpen(false);
        alert('Configurações de Inteligência Artificial salvas com sucesso!');
      } else {
        setErrorMsg(res.message || 'Erro ao salvar configurações de IA.');
      }
    } catch (e: any) {
      setErrorMsg('Erro ao salvar configurações no banco de dados.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateGlobalPlans = async () => {
    setIsSaving(true);
    const res = await OnlineDB.updateGlobalSettings(globalPlans);
    if (res.success) {
      try {
        localStorage.setItem('lc_global_trial_days', String(globalTrialDays));
      } catch {}
      // Recalcula validade das lojas em período de teste com base no horário exato de criação + dias do plano global
      const trialTenants = tenants.filter(t => t.subscription_status === 'trial');
      if (trialTenants.length > 0) {
        await Promise.all(
          trialTenants.map(async (t) => {
            const created = t.created_at ? new Date(t.created_at) : new Date();
            if (isNaN(created.getTime())) return;
            const newExpiry = new Date(created.getTime() + globalTrialDays * 24 * 60 * 60 * 1000).toISOString();
            try {
              await OnlineDB.setSubscriptionDate(t.id, newExpiry, 'trial');
            } catch (_) {}
          })
        );
        await loadTenants();
      }
      const status = await OnlineDB.getAISystemStatus();
      setSystemAiStatus(status);
      setIsEditingGlobal(false);
    } else {
      setErrorMsg(res.message || "Erro ao salvar planos.");
    }
    setIsSaving(false);
  };

  const handleSaveGatewaySettings = async () => {
    setIsSaving(true);
    try {
      const res = await OnlineDB.updateGlobalSettings(globalPlans);
      if (res.success) {
        alert('Configurações de Gateways e APIs de Pagamento salvas com sucesso!');
      } else {
        setErrorMsg(res.message || 'Erro ao salvar configurações de gateway.');
      }
    } catch (e: any) {
      setErrorMsg('Erro ao salvar configurações no banco de dados.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdatePublicUrl = async () => {
    if (!tenantToEditPublicUrl) return;
    const url = tenantToEditPublicUrl.url.trim();
    if (url && !/^https?:\/\//i.test(url) && !/^[a-z0-9.-]+\.[a-z]{2,}/i.test(url)) {
      setErrorMsg('Informe um endereço válido, por exemplo https://seudominio.com.br');
      return;
    }
    setIsSaving(true);
    const res = await OnlineDB.updateTenantPublicUrl(tenantToEditPublicUrl.id, url);
    if (res.success) {
      setTenantToEditPublicUrl(null);
      await loadTenants();
    } else {
      setErrorMsg(res.message || 'Erro ao salvar o link público.');
    }
    setIsSaving(false);
  };

  const handleUpdateCustomPrices = async () => {
    if (!tenantToEditPrices) return;
    setIsSaving(true);
    const res = await OnlineDB.updateTenantCustomPrices(tenantToEditPrices.id, {
      monthly: tenantToEditPrices.monthly,
      quarterly: tenantToEditPrices.quarterly,
      yearly: tenantToEditPrices.yearly
    });
    if (res.success) {
      setTenantToEditPrices(null);
      await loadTenants();
    } else {
      setErrorMsg(res.message || "Erro ao salvar preços.");
    }
    setIsSaving(false);
  };

  const handleUpdateFeatures = async () => {
    if (!tenantToEditFeatures) return;
    setIsSaving(true);
    const res = await OnlineDB.updateTenantFeatures(
      tenantToEditFeatures.id, 
      tenantToEditFeatures.features, 
      tenantToEditFeatures.maxUsers,
      tenantToEditFeatures.maxOS,
      tenantToEditFeatures.maxProducts,
      tenantToEditFeatures.printerSize,
      tenantToEditFeatures.retentionMonths
    );
    if (res.success) {
      setTenantToEditFeatures(null);
      await loadTenants();
    } else {
      setErrorMsg(res.message || "Erro ao salvar permissões.");
    }
    setIsSaving(false);
  };

  const handleToggleFiscalMode = async (tenant: any) => {
    const current = !!tenant.enabled_features?.fiscalMode;
    const willBeEnabled = !current;
    const newFeatures = {
      ...tenant.enabled_features,
      fiscalMode: willBeEnabled,
      fiscalTab: willBeEnabled
    };
    setIsSaving(true);
    const res = await OnlineDB.updateTenantFeatures(
      tenant.id,
      newFeatures,
      tenant.max_users || 999,
      tenant.tenant_limits?.max_os || 999,
      tenant.tenant_limits?.max_products || 999,
      tenant.printer_size || 58,
      tenant.retention_months || 6
    );
    if (res.success) {
      await loadTenants();
    } else {
      alert(`Erro ao alterar Modo Fiscal: ${res.message}`);
    }
    setIsSaving(false);
  };

  const handleUpdateSubscription = async () => {
    if (!tenantToEditSub || !newSubDate) return;
    setIsSaving(true);
    try {
      // Ajusta para o final do dia selecionado para evitar expiração precoce
      const expirationDate = new Date(newSubDate + 'T23:59:59');
      const status = expirationDate < new Date() ? 'expired' : 'active';
      
      const result = await OnlineDB.setSubscriptionDate(tenantToEditSub.id, expirationDate.toISOString(), status, newPlanType);
      if (result.success) {
        setTenantToEditSub(null);
        // Pequeno delay para garantir que o Supabase processou antes de recarregar
        setTimeout(async () => {
          await loadTenants();
        }, 500);
      } else {
        setErrorMsg(result.message || "Erro ao atualizar assinatura.");
      }
    } catch (e) {
      setErrorMsg("Erro ao processar data.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTenant = async () => {
    if (!tenantToDelete) return;
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      const result = await OnlineDB.deleteTenant(tenantToDelete.id);
      if (result.success) {
        setTenantToDelete(null);
        await loadTenants();
      } else {
        setErrorMsg(result.message || "Erro ao excluir loja.");
        setTenantToDelete(null);
      }
    } catch (e: any) {
      setErrorMsg("Erro fatal ao tentar excluir.");
      setTenantToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenConfirmRenew = (tenant: any) => {
    const now = new Date();
    const currentExpiry = tenant.subscription_expires_at ? new Date(tenant.subscription_expires_at) : now;
    const baseDate = currentExpiry > now ? new Date(currentExpiry) : new Date(now);
    baseDate.setDate(baseDate.getDate() + 30);
    const newExpiry = baseDate.toISOString();

    const monthlyPrice = Number(tenant.custom_monthly_price ?? globalMonthlyPrice);

    setTenantToConfirmRenew({
      id: tenant.id,
      name: tenant.store_name,
      currentExpiryStr: tenant.subscription_expires_at,
      planType: tenant.last_plan_type,
      newExpiryStr: newExpiry,
      monthlyPrice
    });
  };

  const handleConfirmRenew = async () => {
    if (!tenantToConfirmRenew) return;
    const { id, planType, newExpiryStr } = tenantToConfirmRenew;
    setQuickProcessingId(id);
    try {
      const validPlan = (planType === 'quarterly' || planType === 'yearly') ? planType : 'monthly';
      const result = await OnlineDB.setSubscriptionDate(id, newExpiryStr, 'active', validPlan);
      if (result && result.success) {
        setTenantToConfirmRenew(null);
        await loadTenants();
      } else {
        alert(result?.message || 'Erro ao prorrogar assinatura.');
      }
    } catch (e: any) {
      alert(`Erro ao prorrogar assinatura: ${e?.message || 'Falha de conexão'}`);
    } finally {
      setQuickProcessingId(null);
    }
  };

  const handleQuickAdd30Days = async (tenantId: string, currentExpiryStr?: string, planType?: string) => {
    const t = tenants.find(item => item.id === tenantId);
    if (t) {
      handleOpenConfirmRenew(t);
      return;
    }
    setQuickProcessingId(tenantId);
    try {
      const now = new Date();
      const currentExpiry = currentExpiryStr ? new Date(currentExpiryStr) : now;
      const baseDate = currentExpiry > now ? currentExpiry : now;
      baseDate.setDate(baseDate.getDate() + 30);
      const newExpiry = baseDate.toISOString();

      const validPlan = (planType === 'quarterly' || planType === 'yearly') ? planType : 'monthly';
      await OnlineDB.setSubscriptionDate(tenantId, newExpiry, 'active', validPlan);
      await loadTenants();
    } catch (e: any) {
      alert(`Erro ao prorrogar assinatura: ${e?.message || 'Falha de conexão'}`);
    } finally {
      setQuickProcessingId(null);
    }
  };

  const filteredTenants = tenants.filter(t => {
    const term = searchTerm.toLowerCase();
    const matchesSearch = t.store_name?.toLowerCase().includes(term) || t.id?.toLowerCase().includes(term);
    if (!matchesSearch) return false;

    if (tenantStatusFilter === 'all') return true;

    const { paymentCategory } = getTenantSubInfo(t);
    return paymentCategory === tenantStatusFilter;
  });

  const handleCopyToClipboard = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const stats = useMemo(() => {
    let active = 0;
    let expired = 0;
    let warning = 0;
    let trial = 0;

    tenants.forEach(t => {
      const { paymentCategory } = getTenantSubInfo(t);
      if (paymentCategory === 'expired') expired++;
      else if (paymentCategory === 'trial') trial++;
      else if (paymentCategory === 'warning') warning++;
      else active++;
    });

    return { active, expired, warning, trial };
  }, [tenants, globalTrialDays, globalMonthlyPrice]);

  const activeGatewayLabel = useMemo(() => {
    const gw = globalPlans?.activePaymentGateway || 'mercadopago';
    if (gw === 'mercadopago') return 'Mercado Pago';
    if (gw === 'asaas') return 'Asaas';
    if (gw === 'efi') return 'Efí / Gerencianet';
    if (gw === 'iugu') return 'Iugu';
    if (gw === 'pix_manual') return 'Pix Manual';
    return gw;
  }, [globalPlans]);

  const totalMRRPotential = useMemo(() => {
    return tenants.reduce((acc, t) => acc + (Number(t.custom_monthly_price) || globalMonthlyPrice), 0);
  }, [tenants, globalMonthlyPrice]);

  return (
    <div className="min-h-screen bg-slate-950 text-white p-4 sm:p-8 font-sans">
      <header className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 mb-6 sm:mb-8">
        <div className="flex items-center gap-4 sm:gap-6">
          <div className="w-12 h-12 sm:w-16 sm:h-16 bg-blue-600 rounded-2xl sm:rounded-[2rem] flex items-center justify-center shadow-2xl shadow-blue-500/20 border border-white/10 shrink-0">
            <ShieldCheck size={24} className="sm:hidden" />
            <ShieldCheck size={32} className="hidden sm:block" />
          </div>
          <div>
            <h1 className="text-xl sm:text-3xl font-black uppercase tracking-tighter text-white leading-none">Wandev Global</h1>
            <p className="text-[8px] sm:text-[10px] font-black text-blue-400 uppercase tracking-widest flex items-center gap-2 mt-1">
               <Server size={10} className="sm:hidden" />
               <Server size={12} className="hidden sm:block" /> Cloud Supabase Ativa • Painel Super Administrador
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <Tooltip content="Cadastrar uma nova empresa com usuário e senha de administrador inicial.">
            <button 
              onClick={() => setIsRegisterModalOpen(true)}
              className="flex-1 sm:flex-none px-4 sm:px-6 py-3 sm:py-3.5 bg-blue-600 border border-blue-500 rounded-xl sm:rounded-2xl text-white hover:bg-blue-700 transition-all flex items-center justify-center gap-2 font-black text-[8px] sm:text-[10px] uppercase tracking-widest shadow-lg shadow-blue-600/20 cursor-pointer"
            >
              <Plus size={14} className="sm:hidden" />
              <Plus size={16} className="hidden sm:block" /> Nova Loja
            </button>
          </Tooltip>
          <Tooltip content="Alterar a senha mestra de acesso do Super Administrador do sistema.">
            <button 
              onClick={() => setIsPasswordModalOpen(true)}
              className="flex-1 sm:flex-none px-4 sm:px-6 py-3 sm:py-3.5 bg-white/5 border border-white/10 rounded-xl sm:rounded-2xl text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center gap-2 font-black text-[8px] sm:text-[10px] uppercase tracking-widest cursor-pointer"
            >
              <Key size={14} className="sm:hidden" />
              <Key size={16} className="hidden sm:block" /> Alterar Senha
            </button>
          </Tooltip>
          <Tooltip content="Encerrar a sessão do Super Administrador e voltar para a tela inicial de login.">
            <button onClick={onLogout} className="px-4 sm:px-6 py-3 sm:py-3.5 bg-white/5 border border-white/10 rounded-xl sm:rounded-2xl text-slate-400 hover:text-white hover:bg-white/10 transition-all flex items-center justify-center gap-2 font-black text-[8px] sm:text-[10px] uppercase tracking-widest cursor-pointer">
              Sair <LogOut size={14} className="sm:hidden" />
              <LogOut size={16} className="hidden sm:block" />
            </button>
          </Tooltip>
        </div>
      </header>

      {/* NAVEGAÇÃO PRINCIPAL MODERNA EM ABAS DO SUPER ADMIN */}
      <div className="max-w-6xl mx-auto mb-8 bg-slate-900/90 p-1.5 sm:p-2 rounded-2xl sm:rounded-3xl border border-slate-800 flex flex-wrap sm:flex-nowrap gap-1.5 sm:gap-2 shadow-2xl backdrop-blur-md">
        <Tooltip content="Controle total das empresas: ver mensalidades em dia vs atrasadas, renovação com 1 clique, permissões e emissão fiscal.">
          <button
            type="button"
            onClick={() => setActiveMainTab('tenants')}
            className={`flex-1 py-3 sm:py-3.5 px-3 sm:px-5 rounded-xl sm:rounded-2xl text-[11px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
              activeMainTab === 'tenants'
                ? 'bg-blue-600 text-white shadow-xl shadow-blue-600/30'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Store size={16} />
            <span>Lojas & Mensalidades</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
              activeMainTab === 'tenants' ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
            }`}>
              {tenants.length}
            </span>
            {stats.expired > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-red-500 text-white animate-pulse" title={`${stats.expired} lojas com mensalidade vencida`}>
                {stats.expired} atrasada{stats.expired > 1 ? 's' : ''}
              </span>
            )}
          </button>
        </Tooltip>

        <Tooltip content="Dashboard financeiro avançado: Receita recorrente mensal (MRR), total recebido no mês, previsão de faturamento e controle de inadimplência.">
          <button
            type="button"
            onClick={() => setActiveMainTab('finance')}
            className={`flex-1 py-3 sm:py-3.5 px-3 sm:px-5 rounded-xl sm:rounded-2xl text-[11px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
              activeMainTab === 'finance'
                ? 'bg-emerald-600 text-white shadow-xl shadow-emerald-600/30'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <DollarSign size={16} />
            <span>Dashboard Financeiro</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
              activeMainTab === 'finance' ? 'bg-white/20 text-white' : 'bg-emerald-500/20 text-emerald-300'
            }`}>
              R$ {totalMRRPotential.toFixed(0)} MRR
            </span>
          </button>
        </Tooltip>

        <Tooltip content="Configure a API de recebimento das assinaturas do sistema: Mercado Pago (nativo ou chave própria), Asaas, Efí Bank / Gerencianet, Iugu ou Pix direto.">
          <button
            type="button"
            onClick={() => setActiveMainTab('gateways')}
            className={`flex-1 py-3 sm:py-3.5 px-3 sm:px-5 rounded-xl sm:rounded-2xl text-[11px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
              activeMainTab === 'gateways'
                ? 'bg-purple-600 text-white shadow-xl shadow-purple-600/30'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <CreditCard size={16} />
            <span>APIs de Pagamento & Bancos</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
              activeMainTab === 'gateways' ? 'bg-white/20 text-white' : 'bg-purple-500/20 text-purple-300'
            }`}>
              {activeGatewayLabel}
            </span>
          </button>
        </Tooltip>
      </div>

      {/* ABA 2: DASHBOARD FINANCEIRO */}
      {activeMainTab === 'finance' && (
        <main className="max-w-6xl mx-auto space-y-6">
          <SuperAdminFinancialDashboard 
            tenants={tenants} 
            onRefresh={loadTenants} 
            onOpenEditPrices={setTenantToEditPrices} 
            onOpenEditSub={setTenantToEditSub} 
            formatDateBR={formatDateBR}
            formatDateTimeBR={formatDateTimeBR}
            globalPlans={globalPlans}
          />
        </main>
      )}

      {/* ABA 3: GATEWAYS DE PAGAMENTO */}
      {activeMainTab === 'gateways' && (
        <main className="max-w-6xl mx-auto space-y-6">
          <SuperAdminGatewaySettings 
            globalPlans={globalPlans} 
            setGlobalPlans={setGlobalPlans} 
            onSave={handleSaveGatewaySettings} 
            isSaving={isSaving} 
          />
        </main>
      )}

      {/* ABA 1: GESTÃO DE LOJAS & MENSALIDADES */}
      {activeMainTab === 'tenants' && (
        <main className="max-w-6xl mx-auto space-y-6">
          <div className="space-y-4 sm:space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between bg-white/5 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-white/10 gap-4">
              <div>
                 <div>
                   <h2 className="text-xs sm:text-sm font-black uppercase tracking-[0.2em] text-slate-400">Controle de Lojas & Mensalidades</h2>
                   <p className="text-[8px] sm:text-[10px] font-bold text-slate-600 uppercase tracking-wider mt-0.5">
                     Mostrando {filteredTenants.length} de {tenants.length} empresas cadastradas
                   </p>
                 </div>
              </div>
              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto">
                <Tooltip content="Configurar a chave de API do Google Gemini e habilitar ou pausar as funções de Inteligência Artificial para todos os lojistas.">
                  <button 
                    onClick={() => {
                      setTestKeyResult(null);
                      setIsAiConfigModalOpen(true);
                    }}
                    className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 border rounded-lg sm:rounded-xl text-[8px] sm:text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer ${
                      globalPlans.aiDisabledGlobally
                        ? 'bg-red-500/10 text-red-400 border-red-500/30 hover:bg-red-500 hover:text-white'
                        : 'bg-purple-600/10 text-purple-400 border-purple-600/30 hover:bg-purple-600 hover:text-white'
                    }`}
                  >
                    <Sparkles size={12} className="sm:hidden" />
                    <Sparkles size={14} className="hidden sm:block" />
                    <span>IA do Sistema {globalPlans.aiDisabledGlobally ? '(Desativada)' : '(Ativa)'}</span>
                  </button>
                </Tooltip>

                <Tooltip content="Importar planilhas e arquivos tributários (.xlsx, .csv, .json) com a tabela oficial de NCM, CEST e CFOP para sincronização com produtos.">
                  <button 
                    onClick={() => setIsFiscalConfigModalOpen(true)}
                    className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 bg-emerald-600/10 text-emerald-400 border border-emerald-600/30 rounded-lg sm:rounded-xl text-[8px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-emerald-600 hover:text-white transition-all cursor-pointer shadow-sm"
                  >
                    <Receipt size={12} className="sm:hidden" />
                    <Receipt size={14} className="hidden sm:block" />
                    <span>Base Fiscal (NCM/CEST/CFOP)</span>
                  </button>
                </Tooltip>

                <Tooltip content="Cadastrar revendedores parceiros, definir comissão percentual (%) e programar repasses de lucros sobre as mensalidades.">
                  <button 
                    onClick={() => setIsResellerModalOpen(true)}
                    className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 bg-indigo-600/10 text-indigo-400 border border-indigo-600/30 rounded-lg sm:rounded-xl text-[8px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-indigo-600 hover:text-white transition-all cursor-pointer shadow-sm"
                  >
                    <Users size={12} className="sm:hidden" />
                    <Users size={14} className="hidden sm:block" />
                    <span>Revendedores & Repasses</span>
                  </button>
                </Tooltip>

                <Tooltip content="Definir valores padrão dos planos (Start, Pro, Anual) e limites máximos padrão de usuários, produtos e ordens de serviço.">
                  <button 
                    onClick={() => setIsEditingGlobal(true)}
                    className="flex items-center gap-2 px-3 sm:px-4 py-2 bg-blue-600/10 text-blue-400 border border-blue-600/20 rounded-lg sm:rounded-xl text-[8px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-blue-600 hover:text-white transition-all cursor-pointer"
                  >
                    <Settings2 size={12} className="sm:hidden" />
                    <Settings2 size={14} className="hidden sm:block" /> Planos Globais
                  </button>
                </Tooltip>

                {isLoading ? <Loader2 className="animate-spin text-blue-500" /> : (
                  <>
                    <Globe className="text-blue-500 animate-pulse sm:hidden" size={24} />
                    <Globe className="text-blue-500 animate-pulse hidden sm:block" size={32} />
                  </>
                )}
              </div>
            </div>

            {globalPlans.aiDisabledGlobally && (
              <div className="bg-amber-500/10 border border-amber-500/30 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-400 text-xs font-bold animate-in fade-in">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle size={18} className="text-amber-400 shrink-0" />
                  <div>
                    <p className="font-black uppercase tracking-wider text-[11px] text-amber-300">Inteligência Artificial Desativada em Todo o Sistema</p>
                    <p className="text-[10px] text-amber-400/80 font-normal">Todas as funções de IA estão desabilitadas para os lojistas e colaboradores.</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setTestKeyResult(null);
                    setIsAiConfigModalOpen(true);
                  }}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[9px] uppercase tracking-wider rounded-lg transition-all shrink-0 cursor-pointer"
                >
                  Reativar / Gerenciar IA
                </button>
              </div>
            )}

            {/* CARDS DE RESUMO DE MENSALIDADES */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              <Tooltip content="Lojas que estão com a mensalidade paga e com mais de 7 dias de validade.">
                <div 
                  onClick={() => setTenantStatusFilter('paid')}
                  className={`border rounded-2xl sm:rounded-3xl p-4 sm:p-5 transition-all cursor-pointer ${
                    tenantStatusFilter === 'paid' ? 'bg-emerald-500/20 border-emerald-500 ring-2 ring-emerald-500/30' : 'bg-emerald-500/10 border-emerald-500/20 hover:bg-emerald-500/15'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-emerald-400">Em Dia</h3>
                    <CheckCircle2 size={16} className="text-emerald-400" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-black text-white mt-1 sm:mt-2">{stats.active}</p>
                  <p className="text-[10px] text-emerald-300/80 mt-1 font-bold">Mensalidades quitadas</p>
                </div>
              </Tooltip>

              <Tooltip content="Lojas cuja mensalidade irá expirar nos próximos 7 dias. Perfeito para enviar lembrete amigável no WhatsApp.">
                <div 
                  onClick={() => setTenantStatusFilter('warning')}
                  className={`border rounded-2xl sm:rounded-3xl p-4 sm:p-5 transition-all cursor-pointer ${
                    tenantStatusFilter === 'warning' ? 'bg-amber-500/20 border-amber-500 ring-2 ring-amber-500/30' : 'bg-amber-500/10 border-amber-500/20 hover:bg-amber-500/15'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-amber-400">A Vencer</h3>
                    <Clock size={16} className="text-amber-400" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-black text-white mt-1 sm:mt-2">{stats.warning}</p>
                  <p className="text-[10px] text-amber-300/80 mt-1 font-bold">Vencimento em até 7 dias</p>
                </div>
              </Tooltip>

              <Tooltip content="Lojas com mensalidade vencida. O lojista vê a tela de bloqueio com opção de pagamento.">
                <div 
                  onClick={() => setTenantStatusFilter('expired')}
                  className={`border rounded-2xl sm:rounded-3xl p-4 sm:p-5 transition-all cursor-pointer ${
                    tenantStatusFilter === 'expired' ? 'bg-red-500/20 border-red-500 ring-2 ring-red-500/30' : 'bg-red-500/10 border-red-500/20 hover:bg-red-500/15'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-red-400">Vencidas</h3>
                    <AlertTriangle size={16} className="text-red-400" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-black text-white mt-1 sm:mt-2">{stats.expired}</p>
                  <p className="text-[10px] text-red-300/80 mt-1 font-bold">Inadimplentes ou atrasadas</p>
                </div>
              </Tooltip>

              <Tooltip content="Lojas utilizando o período promocional de teste gratuito.">
                <div 
                  onClick={() => setTenantStatusFilter('trial')}
                  className={`border rounded-2xl sm:rounded-3xl p-4 sm:p-5 transition-all cursor-pointer ${
                    tenantStatusFilter === 'trial' ? 'bg-indigo-500/20 border-indigo-500 ring-2 ring-indigo-500/30' : 'bg-indigo-500/10 border-indigo-500/20 hover:bg-indigo-500/15'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-indigo-400">Em Teste</h3>
                    <Sparkles size={16} className="text-indigo-400" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-black text-white mt-1 sm:mt-2">{stats.trial}</p>
                  <p className="text-[10px] text-indigo-300/80 mt-1 font-bold">Teste grátis de {globalTrialDays} {globalTrialDays === 1 ? 'dia' : 'dias'}</p>
                </div>
              </Tooltip>
            </div>

            {errorMsg && (
              <div className="bg-red-500/10 border border-red-500/20 p-5 rounded-3xl flex items-center gap-3 text-red-500 text-xs font-bold uppercase animate-in slide-in-from-top-2">
                <AlertCircle size={18} />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* FILTROS RÁPIDOS DE MENSALIDADE */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white/5 p-3 sm:p-4 rounded-2xl border border-white/10">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-2 flex items-center gap-1.5">
                  <Filter size={13} className="text-blue-400" />
                  Filtrar Mensalidade:
                </span>
                <Tooltip content="Exibir todas as lojas sem distinção de status.">
                  <button
                    type="button"
                    onClick={() => setTenantStatusFilter('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      tenantStatusFilter === 'all'
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Todas ({tenants.length})
                  </button>
                </Tooltip>

                <Tooltip content="Filtrar apenas lojas que pagaram suas mensalidades e estão com o prazo regular.">
                  <button
                    type="button"
                    onClick={() => setTenantStatusFilter('paid')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      tenantStatusFilter === 'paid'
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                        : 'bg-slate-800 text-emerald-400 hover:bg-emerald-950/40'
                    }`}
                  >
                    <CheckCircle2 size={13} />
                    <span>Em Dia ({stats.active})</span>
                  </button>
                </Tooltip>

                <Tooltip content="Filtrar lojas cuja mensalidade expira nos próximos 7 dias.">
                  <button
                    type="button"
                    onClick={() => setTenantStatusFilter('warning')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      tenantStatusFilter === 'warning'
                        ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                        : 'bg-slate-800 text-amber-400 hover:bg-amber-950/40'
                    }`}
                  >
                    <Clock size={13} />
                    <span>A Vencer em 7d ({stats.warning})</span>
                  </button>
                </Tooltip>

                <Tooltip content="Filtrar lojas com mensalidade vencida para cobrança ou reativação.">
                  <button
                    type="button"
                    onClick={() => setTenantStatusFilter('expired')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      tenantStatusFilter === 'expired'
                        ? 'bg-red-600 text-white shadow-md shadow-red-600/30'
                        : 'bg-slate-800 text-red-400 hover:bg-red-950/40'
                    }`}
                  >
                    <AlertTriangle size={13} />
                    <span>Vencidas / Atrasadas ({stats.expired})</span>
                  </button>
                </Tooltip>

                <Tooltip content="Filtrar lojas que estão no período de avaliação gratuito.">
                  <button
                    type="button"
                    onClick={() => setTenantStatusFilter('trial')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      tenantStatusFilter === 'trial'
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                        : 'bg-slate-800 text-indigo-400 hover:bg-indigo-950/40'
                    }`}
                  >
                    <Sparkles size={13} />
                    <span>Em Teste ({stats.trial})</span>
                  </button>
                </Tooltip>
              </div>

              {tenantStatusFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setTenantStatusFilter('all')}
                  className="text-[10px] font-bold text-slate-400 hover:text-white uppercase tracking-wider underline cursor-pointer"
                >
                  Limpar Filtro
                </button>
              )}
            </div>

            {/* CAMPO DE BUSCA DE LOJAS */}
            <div className="relative">
              <Search size={18} className="absolute left-6 top-1/2 -translate-y-1/2 text-slate-500" />
              <input 
                type="text"
                placeholder="Buscar empresa por nome, ID ou WhatsApp..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-14 pr-6 text-sm font-bold text-white placeholder-slate-500 outline-none focus:border-blue-500 transition-colors"
              />
            </div>

            {/* LISTAGEM DE EMPRESAS COM CONTROLE DE MENSALIDADE */}
            <div className="grid gap-3 sm:gap-4">
              {filteredTenants.map((t, idx) => {
                const { paymentCategory, daysRemaining, monthlyPrice } = getTenantSubInfo(t);

                return (
                  <div 
                    key={`tenant-${t.id}-${idx}`} 
                    className={`bg-white/5 border p-4 sm:p-5 rounded-2xl sm:rounded-[2rem] flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 group transition-all ${
                      paymentCategory === 'expired' 
                        ? 'border-red-500/20 hover:border-red-500/40 bg-red-950/10' 
                        : paymentCategory === 'warning'
                        ? 'border-amber-500/20 hover:border-amber-500/40 bg-amber-950/10'
                        : 'border-white/5 hover:border-blue-500/30'
                    }`}
                  >
                    <div className="flex items-center gap-3 sm:gap-5 w-full lg:w-auto">
                      <div className="w-12 h-12 sm:w-14 sm:h-14 bg-slate-900 rounded-xl sm:rounded-2xl flex items-center justify-center text-blue-500 border border-white/5 overflow-hidden shrink-0 shadow-inner">
                        {t.logo_url ? <img src={t.logo_url} className="w-full h-full object-cover" /> : <Store size={22} />}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-black text-slate-100 uppercase text-xs sm:text-sm truncate">{t.store_name}</h3>
                          
                          {/* BADGE DE SITUAÇÃO DA MENSALIDADE */}
                          {paymentCategory === 'paid' && (
                            <Tooltip content={`Mensalidade quitada! Vencimento em ${formatDateTimeBR(t.subscription_expires_at)} (faltam ${daysRemaining} dias).`}>
                              <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                                <CheckCircle2 size={10} />
                                <span>Em Dia ({daysRemaining}d)</span>
                              </span>
                            </Tooltip>
                          )}

                          {paymentCategory === 'warning' && (
                            <Tooltip content={`Atenção: A mensalidade desta loja vence em ${daysRemaining} dia${daysRemaining !== 1 ? 's' : ''} (${formatDateTimeBR(t.subscription_expires_at)}).`}>
                              <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1 animate-pulse">
                                <Clock size={10} />
                                <span>Vence em {daysRemaining}d</span>
                              </span>
                            </Tooltip>
                          )}

                          {paymentCategory === 'expired' && (
                            <Tooltip content={`Mensalidade vencida! Expirou em ${formatDateTimeBR(t.subscription_expires_at)}. Clique no botão '+30 Dias' para registrar a quitação.`}>
                              <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-red-500/20 text-red-300 border border-red-500/30 flex items-center gap-1">
                                <AlertTriangle size={10} />
                                <span>Vencida há {Math.abs(daysRemaining)}d</span>
                              </span>
                            </Tooltip>
                          )}

                          {paymentCategory === 'trial' && (
                            <Tooltip content={`Esta loja está em período de avaliação gratuita de ${globalTrialDays} ${globalTrialDays === 1 ? 'dia' : 'dias'} (expira em ${formatDateTimeBR(t.subscription_expires_at)}).`}>
                              <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 flex items-center gap-1">
                                <Sparkles size={10} />
                                <span>Em Teste ({daysRemaining}d)</span>
                              </span>
                            </Tooltip>
                          )}

                          {/* TAG DE VALOR DA MENSALIDADE */}
                          <Tooltip content={`Valor da mensalidade cobrada desta loja: R$ ${monthlyPrice.toFixed(2)}/mês (${t.custom_monthly_price ? 'personalizado' : 'plano global'}). Clique no ícone de cifrão ($) para personalizar.`}>
                            <span className="px-2 py-0.5 rounded-lg text-[9px] font-black bg-slate-800 text-slate-300 border border-slate-700">
                              R$ {monthlyPrice.toFixed(2)}/mês
                            </span>
                          </Tooltip>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-1 mt-1 text-[8px] sm:text-[9px] font-black text-slate-500 uppercase">
                           <div className="flex items-center gap-1">
                             <span className="text-slate-400">ID: {t.id}</span>
                             <Tooltip content="Copiar ID da loja para a área de transferência">
                               <button onClick={() => handleCopyToClipboard(t.id)} className="text-slate-500 hover:text-white cursor-pointer">
                                 {copiedId === t.id ? <Check size={10} className="text-emerald-500" /> : <Copy size={10} />}
                               </button>
                             </Tooltip>
                           </div>
                           <span className="opacity-30">•</span>
                           <div className="flex items-center gap-1">
                             <Calendar size={10} className="text-blue-400" />
                             <span>Criada: {formatDateTimeBR(t.created_at)}</span>
                           </div>
                           <span className="opacity-30">•</span>
                           <div className="flex items-center gap-1">
                             <Clock size={10} className={paymentCategory === 'expired' ? "text-red-500" : paymentCategory === 'warning' ? "text-amber-400" : "text-emerald-400"} />
                             <span>Vencimento: {formatDateTimeBR(t.subscription_expires_at)}</span>
                           </div>
                        </div>
                      </div>
                    </div>

                    {/* BOTÕES DE AÇÃO COM TOOLTIPS EXPLICATIVOS */}
                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-1.5 sm:gap-2 w-full lg:w-auto pt-3 lg:pt-0 border-t lg:border-t-0 border-white/5">
                      
                      {/* BOTÃO RÁPIDO DE BAIXA / RENOVAÇÃO (+30 DIAS) */}
                      <Tooltip content={`Dar baixa manual no pagamento e estender a mensalidade de ${t.store_name} por mais 30 dias.`}>
                        <button
                          type="button"
                          onClick={() => handleOpenConfirmRenew(t)}
                          disabled={quickProcessingId === t.id}
                          className="px-2.5 sm:px-3 py-2 bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600 hover:text-white border border-emerald-500/30 rounded-xl text-[9px] sm:text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 shadow-sm"
                        >
                          {quickProcessingId === t.id ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Plus size={13} />
                          )}
                          <span>+30 Dias</span>
                        </button>
                      </Tooltip>

                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <Tooltip content="Acessar o sistema como Administrador desta loja sem necessidade de digitar a senha do lojista.">
                          <button 
                            onClick={() => onLoginAs(t.id)}
                            className="p-2 sm:p-2.5 bg-yellow-500/10 text-yellow-500 rounded-lg sm:rounded-xl hover:bg-yellow-500 hover:text-white transition-all active:scale-90 cursor-pointer"
                          >
                            <KeySquare size={15} />
                          </button>
                        </Tooltip>

                        <Tooltip content="Gerenciar permissões de módulos (Estoque, Vendas, OS, Ferramentas, IA) e limites de usuários/OS desta loja.">
                          <button 
                            onClick={() => setTenantToEditFeatures({ 
                              id: t.id, 
                              name: t.store_name, 
                              features: {
                                toolsTab: t.enabled_features?.toolsTab !== false,
                                customersTab: t.enabled_features?.customersTab !== false,
                                aiFeature: t.enabled_features?.aiFeature !== false,
                                ...t.enabled_features
                              },
                              maxUsers: t.max_users || 999,
                              maxOS: t.tenant_limits?.max_os || 999,
                              maxProducts: t.tenant_limits?.max_products || 999,
                              printerSize: t.printer_size || 58,
                              retentionMonths: t.retention_months || 6
                            })}
                            className="p-2 sm:p-2.5 bg-slate-800 text-slate-400 rounded-lg sm:rounded-xl hover:bg-slate-700 hover:text-white transition-all active:scale-90 cursor-pointer"
                          >
                            <Settings2 size={15} />
                          </button>
                        </Tooltip>

                        <Tooltip content={t.enabled_features?.fiscalMode ? "Modo Fiscal Ativado (Emissão Obrigatória de NFC-e/NF-e). Clique para desativar." : "Modo Fiscal Desativado. Clique para ativar a emissão de NFC-e/NF-e nesta loja."}>
                          <button 
                            onClick={() => handleToggleFiscalMode(t)}
                            className={`p-2 sm:p-2.5 rounded-lg sm:rounded-xl text-[8px] font-black uppercase tracking-widest border transition-all active:scale-90 flex items-center gap-1 cursor-pointer ${
                              t.enabled_features?.fiscalMode 
                                ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 hover:bg-purple-500/30' 
                                : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700 hover:text-slate-200'
                            }`}
                          >
                            <Receipt size={15} className={t.enabled_features?.fiscalMode ? 'text-purple-400' : ''} />
                            <span className="hidden xl:inline text-[9px] font-bold">{t.enabled_features?.fiscalMode ? 'Fiscal ON' : 'Fiscal OFF'}</span>
                          </button>
                        </Tooltip>

                        <Tooltip content="Definir o endereço público (domínio) desta loja. Usado nos links de acompanhamento de OS, cartão de visita e catálogo.">
                          <button
                            onClick={() => setTenantToEditPublicUrl({ id: t.id, name: t.store_name, url: t.public_url || '' })}
                            className="p-2 sm:p-2.5 bg-cyan-500/10 text-cyan-400 rounded-lg sm:rounded-xl hover:bg-cyan-500 hover:text-white transition-all active:scale-90 cursor-pointer"
                          >
                            <Link2 size={15} />
                          </button>
                        </Tooltip>

                        <Tooltip content="Configurar preços personalizados de mensalidade (Mensal, Trimestral, Anual) cobrados especificamente desta loja.">
                          <button 
                            onClick={() => setTenantToEditPrices({ 
                              id: t.id, 
                              name: t.store_name, 
                              monthly: t.custom_monthly_price, 
                              quarterly: t.custom_quarterly_price, 
                              yearly: t.custom_yearly_price 
                            })}
                            className="p-2 sm:p-2.5 bg-blue-500/10 text-blue-500 rounded-lg sm:rounded-xl hover:bg-blue-500 hover:text-white transition-all active:scale-90 cursor-pointer"
                          >
                            <DollarSign size={15} />
                          </button>
                        </Tooltip>

                        <Tooltip content="Editar manualmente a data de expiração da assinatura, status ativo/expirado e plano contratado.">
                          <button 
                            onClick={() => {
                              setTenantToEditSub({ 
                                id: t.id, 
                                name: t.store_name, 
                                expiresAt: t.subscription_expires_at || new Date().toISOString(),
                                status: t.subscription_status || 'trial',
                                planType: t.last_plan_type
                              });
                              const expRef = t.subscription_expires_at ? new Date(t.subscription_expires_at) : new Date();
                              const yyyy = expRef.getFullYear();
                              const mm = String(expRef.getMonth() + 1).padStart(2, '0');
                              const dd = String(expRef.getDate()).padStart(2, '0');
                              setNewSubDate(`${yyyy}-${mm}-${dd}`);
                              setNewPlanType(t.last_plan_type || 'monthly');
                            }}
                            className={`p-2 sm:p-2.5 rounded-lg sm:rounded-xl text-[8px] font-black uppercase tracking-widest border transition-all active:scale-90 cursor-pointer ${
                              paymentCategory === 'expired'
                              ? 'bg-red-500/10 text-red-500 border-red-500/20 hover:bg-red-500 hover:text-white' 
                              : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20 hover:bg-emerald-500 hover:text-white'
                            }`}
                          >
                            <ShieldCheck size={15} />
                          </button>
                        </Tooltip>

                        {t.phone_number && (
                          <Tooltip content={`Enviar mensagem ou cobrança amigável via WhatsApp para o número cadastrado (${t.phone_number}).`}>
                            <a
                              href={`https://wa.me/55${t.phone_number.replace(/\D/g, '')}?text=Olá, ${encodeURIComponent(t.store_name)}! Estamos entrando em contato sobre a sua assinatura no sistema.`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-2 sm:p-2.5 bg-emerald-500/10 text-emerald-500 rounded-lg sm:rounded-xl hover:bg-emerald-500 hover:text-white transition-all active:scale-90 flex items-center justify-center cursor-pointer"
                            >
                              <Phone size={15} />
                            </a>
                          </Tooltip>
                        )}

                        <Tooltip content="Excluir permanentemente esta empresa, limpando todos os seus dados e usuários do banco de dados.">
                          <button 
                            onClick={() => setTenantToDelete({ id: t.id, name: t.store_name })}
                            className="p-2 sm:p-2.5 bg-red-500/10 text-red-500 rounded-lg sm:rounded-xl hover:bg-red-500 hover:text-white transition-all active:scale-90 cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                  </div>
                );
              })}

              {!isLoading && filteredTenants.length === 0 && (
                 <div className="text-center py-20 bg-white/5 rounded-[2rem] border-2 border-dashed border-white/10">
                    <p className="text-slate-400 font-black uppercase text-xs">Nenhuma empresa encontrada com os filtros selecionados</p>
                    <button
                      type="button"
                      onClick={() => { setTenantStatusFilter('all'); setSearchTerm(''); }}
                      className="mt-3 px-4 py-2 bg-blue-600/20 text-blue-400 hover:bg-blue-600 hover:text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
                    >
                      Limpar Filtros e Busca
                    </button>
                 </div>
              )}
            </div>
          </div>
        </main>
      )}

      {isRegisterModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-blue-600 w-full max-w-lg sm:max-w-xl rounded-2xl sm:rounded-[3rem] p-6 sm:p-10 space-y-6 sm:space-y-8 shadow-2xl border border-white/20 animate-in zoom-in-95 max-h-[90vh] overflow-y-auto relative">
            <button 
              onClick={() => setIsRegisterModalOpen(false)}
              className="absolute top-4 right-4 sm:top-6 sm:right-6 p-2 bg-white/10 text-white rounded-full hover:bg-white/20 transition-colors"
            >
              <X size={20} />
            </button>
            <div className="flex flex-col items-center">
              <button onClick={handleLogoUpload} className="relative group">
                <div className="w-20 h-20 sm:w-24 sm:h-24 bg-white/20 rounded-2xl sm:rounded-3xl flex items-center justify-center mb-2 shadow-inner overflow-hidden border-2 border-dashed border-white/30 group-hover:border-white transition-all">
                  {isCompressing ? <Loader2 className="animate-spin text-white" /> : formData.logoUrl ? <img src={formData.logoUrl} className="w-full h-full object-cover" /> : <Plus size={28} className="sm:hidden" />}
                  {!isCompressing && !formData.logoUrl && <Plus size={32} className="hidden sm:block" />}
                </div>
                <div className="absolute -bottom-1 -right-1 bg-white text-blue-600 p-1.5 rounded-lg shadow-lg"><Camera size={12} className="sm:hidden" /><Camera size={14} className="hidden sm:block" /></div>
              </button>
              <p className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-blue-100 mt-2">Logotipo da Loja</p>
            </div>

            <h2 className="text-xl sm:text-2xl font-black tracking-tighter text-center uppercase text-white">Cadastrar Loja</h2>
            
            {/* SELETOR INTELIGENTE DO RAMO / TIPO DE LOJA */}
            <div className="bg-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl shadow-lg border border-white/20 text-slate-900">
              <SegmentSelector 
                selectedSegment={formData.businessSegment}
                onSelectSegment={(seg) => setFormData({ ...formData, businessSegment: seg })}
                variant="grid"
                showDisabledNotice={true}
              />
            </div>

            <div className="space-y-4 sm:space-y-5">
              <div className="space-y-1 sm:space-y-2">
                <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-blue-200 ml-4">Nome da Loja</label>
                <input 
                  value={formData.storeName} 
                  onChange={e => setFormData({...formData, storeName: e.target.value})}
                  placeholder={formData.businessSegment === 'lojas_varejistas' ? 'Ex: Loja Central Varejo & Variedades' : 'Ex: Assistência do João'} 
                  className="w-full bg-white/10 border border-white/10 rounded-xl sm:rounded-2xl p-4 sm:p-5 font-bold outline-none uppercase text-xs sm:text-sm placeholder:text-blue-200/50 text-white" 
                />
              </div>
              <div className="space-y-1 sm:space-y-2">
                <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-blue-200 ml-4">Usuário para Login</label>
                <input 
                  value={formData.username} 
                  onChange={e => setFormData({...formData, username: e.target.value.toLowerCase()})}
                  placeholder="Ex: joao_adm" 
                  className="w-full bg-white/10 border border-white/10 rounded-xl sm:rounded-2xl p-4 sm:p-5 font-bold outline-none text-xs sm:text-sm placeholder:text-blue-200/50 text-white" 
                />
              </div>
              <div className="space-y-1 sm:space-y-2">
                <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-blue-200 ml-4">Senha</label>
                <input 
                  type="text"
                  value={formData.password} 
                  onChange={e => setFormData({...formData, password: e.target.value})}
                  placeholder="Ex: 123456" 
                  className="w-full bg-white/10 border border-white/10 rounded-xl sm:rounded-2xl p-4 sm:p-5 font-bold outline-none text-xs sm:text-sm placeholder:text-blue-200/50 text-white" 
                />
              </div>
              <div className="space-y-1 sm:space-y-2">
                <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-blue-200 ml-4">Telefone (WhatsApp)</label>
                <input 
                  value={formData.phoneNumber} 
                  onChange={e => setFormData({...formData, phoneNumber: e.target.value})}
                  placeholder="Ex: 11987654321" 
                  className="w-full bg-white/10 border border-white/10 rounded-xl sm:rounded-2xl p-4 sm:p-5 font-bold outline-none text-xs sm:text-sm placeholder:text-blue-200/50 text-white" 
                />
              </div>
              <div className="bg-white/10 border border-white/20 rounded-xl sm:rounded-2xl p-3 sm:p-4 flex items-center gap-3 text-white text-left">
                <Sparkles size={20} className="text-amber-300 shrink-0" />
                <div>
                  <p className="text-[10px] sm:text-xs font-black uppercase text-amber-300">Plano de Teste Inicial ({globalTrialDays} {globalTrialDays === 1 ? 'Dia' : 'Dias'})</p>
                  <p className="text-[8px] sm:text-[10px] text-blue-100 font-medium">A loja será cadastrada em período de testes com validade automática de {globalTrialDays} {globalTrialDays === 1 ? 'dia' : 'dias'} a partir do horário de criação.</p>
                </div>
              </div>
            </div>
            <button 
              onClick={handleCreateTenant} 
              disabled={isSaving || isCompressing}
              className="w-full bg-white text-blue-600 py-5 sm:py-6 rounded-xl sm:rounded-[2rem] font-black uppercase text-[10px] sm:text-xs tracking-[0.2em] shadow-2xl active:scale-95 transition-all mt-2 sm:mt-4 disabled:opacity-50 flex items-center justify-center gap-3"
            >
              {isSaving ? <Loader2 className="animate-spin" size={18} /> : 'Autorizar Acesso'}
            </button>
          </div>
        </div>
      )}

      {isEditingGlobal && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-lg sm:max-w-2xl rounded-2xl sm:rounded-[3rem] overflow-hidden shadow-2xl animate-in zoom-in-95 border border-slate-100 flex flex-col max-h-[90vh]">
            <div className="p-6 sm:p-8 pb-4 text-center shrink-0">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto">
                <Settings2 size={32} className="sm:hidden" />
                <Settings2 size={40} className="hidden sm:block" />
              </div>
              <h3 className="font-black text-slate-800 uppercase text-base sm:text-lg mt-4">Configurações dos Planos</h3>
            </div>
            
            <div className="px-4 sm:px-8 overflow-y-auto flex-grow">
              <div className="space-y-3 sm:space-y-4">
                <div className="bg-blue-50 p-4 rounded-2xl border border-blue-100 mb-4">
                  <h4 className="font-bold text-blue-600 uppercase text-[10px] sm:text-xs mb-3">Suporte Geral</h4>
                  <div className="space-y-1">
                    <label className="text-[8px] sm:text-[9px] font-bold text-slate-400">WhatsApp Suporte (com DDD)</label>
                    <div className="relative">
                      <Phone size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input 
                        type="text" 
                        value={globalPlans.supportPhone || ''} 
                        onChange={e => setGlobalPlans((prev: any) => ({ ...prev, supportPhone: e.target.value.replace(/\D/g, '') }))} 
                        placeholder="Ex: 11999999999" 
                        className="w-full bg-white border border-slate-200 rounded-lg p-2 pl-10 text-[10px] sm:text-xs text-slate-800 font-bold" 
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-100 mb-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <CreditCard size={16} className="text-emerald-600" />
                      <h4 className="font-bold text-emerald-800 uppercase text-[10px] sm:text-xs">Mercado Pago (Pagamentos & IA)</h4>
                    </div>
                    {globalPlans.mercadoPagoAccessToken && globalPlans.mercadoPagoAccessToken.trim().length > 10 ? (
                      <span className="px-2 py-0.5 bg-emerald-600 text-white rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider">
                        ✓ Configurado no Banco
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 bg-amber-500 text-white rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider">
                        Pendente
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-[8px] sm:text-[9px] font-bold text-slate-400">Access Token de Produção / Teste (APP_USR-...)</label>
                    <div className="relative">
                      <input 
                        type="text" 
                        value={globalPlans.mercadoPagoAccessToken || ''} 
                        onChange={e => setGlobalPlans((prev: any) => ({ ...prev, mercadoPagoAccessToken: e.target.value.trim() }))} 
                        placeholder="APP_USR-0000000000000000-000000-..." 
                        className="w-full bg-white border border-slate-200 rounded-lg p-2.5 text-[10px] sm:text-xs text-slate-800 font-mono" 
                      />
                    </div>
                    <p className="text-[8px] text-slate-500 mt-1">
                      Salve clicando no botão azul <strong>Salvar Planos Globais</strong> abaixo. Uma vez salvo aqui, o Vercel consulta o banco de dados mesmo que as variáveis de ambiente não tenham sido recarregadas.
                    </p>
                  </div>
                </div>

                <div className="bg-gradient-to-r from-purple-50/80 to-indigo-50/80 p-4 rounded-2xl border border-purple-100 mb-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-purple-600 text-white rounded-lg shadow-xs">
                        <Sparkles size={16} />
                      </div>
                      <div>
                        <h4 className="font-bold text-purple-900 uppercase text-[10px] sm:text-xs">Inteligência Artificial (Google Gemini)</h4>
                        <p className="text-[8px] text-slate-500">Chave de API da IA e controle global de ativação</p>
                      </div>
                    </div>
                    {globalPlans.aiDisabledGlobally ? (
                      <span className="px-2 py-0.5 bg-red-600 text-white rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider">
                        Desativada Globalmente
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 bg-emerald-600 text-white rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider">
                        Ativada no Sistema
                      </span>
                    )}
                  </div>

                  {/* Chave de API */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[8px] sm:text-[9px] font-bold text-slate-600 uppercase">Chave de API (Google Gemini)</label>
                      {globalPlans.aiApiKey && globalPlans.aiApiKey.length > 5 ? (
                        <span className="text-[8px] text-emerald-600 font-bold">✓ Salva no banco de dados</span>
                      ) : systemAiStatus?.keySource === 'env' ? (
                        <span className="text-[8px] text-blue-600 font-bold">ℹ️ Chave padrão em uso (.env)</span>
                      ) : (
                        <span className="text-[8px] text-amber-600 font-bold">⚠️ Nenhuma chave salva</span>
                      )}
                    </div>
                    <div className="relative">
                      <input 
                        type={showApiKey ? "text" : "password"}
                        value={globalPlans.aiApiKey || ''} 
                        onChange={e => setGlobalPlans((prev: any) => ({ ...prev, aiApiKey: e.target.value.trim() }))} 
                        placeholder="AIzaSy... (Cole aqui sua chave da API do Google Gemini)" 
                        className="w-full bg-white border border-purple-200 rounded-lg p-2.5 pr-20 text-[10px] sm:text-xs text-slate-800 font-mono" 
                      />
                      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setShowApiKey(!showApiKey)}
                          className="p-1 text-slate-400 hover:text-slate-600 transition-colors"
                          title={showApiKey ? "Ocultar Chave" : "Mostrar Chave"}
                        >
                          {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleTestApiKey(globalPlans.aiApiKey)}
                        disabled={isTestingKey}
                        className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[8px] sm:text-[9px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {isTestingKey ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                        <span>{isTestingKey ? 'Testando...' : 'Testar Chave de API'}</span>
                      </button>

                      {globalPlans.aiApiKey && (
                        <button
                          type="button"
                          onClick={() => setGlobalPlans((prev: any) => ({ ...prev, aiApiKey: '' }))}
                          className="text-[8px] text-red-500 hover:text-red-700 font-bold underline uppercase"
                        >
                          Limpar Chave do Banco
                        </button>
                      )}
                    </div>

                    {testKeyResult && (
                      <div className={`p-2.5 rounded-lg text-[9px] font-bold border ${testKeyResult.success ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                        {testKeyResult.message}
                      </div>
                    )}
                  </div>

                  {/* Opção para desativar IA no sistema todo */}
                  <div className="bg-white/80 p-3 rounded-xl border border-purple-100 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-black text-slate-800 uppercase">Desativar IA em Todo o Sistema</p>
                      <p className="text-[8px] text-slate-500">Bloqueia o uso da IA para todas as empresas e usuários</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGlobalPlans((prev: any) => ({ ...prev, aiDisabledGlobally: !prev.aiDisabledGlobally }))}
                      className={`px-3 py-1.5 rounded-lg font-black text-[9px] uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                        globalPlans.aiDisabledGlobally
                          ? 'bg-red-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Power size={12} />
                      <span>{globalPlans.aiDisabledGlobally ? 'IA Desativada' : 'IA Ativa'}</span>
                    </button>
                  </div>
                </div>

                <div className="bg-indigo-50/70 p-4 rounded-2xl border border-indigo-100 mb-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles size={16} className="text-indigo-600" />
                    <h4 className="font-bold text-indigo-800 uppercase text-[10px] sm:text-xs">Preços dos Pacotes de IA</h4>
                  </div>
                  <p className="text-[8px] sm:text-[9px] text-slate-500 mb-3">
                    Defina os valores que as lojas pagarão para recarregar créditos de leitura de fotos e descrições com IA:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="bg-white p-2.5 rounded-xl border border-indigo-100 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black text-indigo-900 uppercase">Pacote Básico</span>
                        <span className="text-[8px] font-bold text-indigo-600">50 Fotos</span>
                      </div>
                      <label className="text-[8px] text-slate-400 font-bold block">Preço (R$)</label>
                      <input 
                        type="number" 
                        step="0.01" 
                        value={globalPlans.aiPackages?.package50?.price ?? 14.90} 
                        onChange={e => setGlobalPlans((prev: any) => ({
                          ...prev,
                          aiPackages: {
                            ...prev.aiPackages,
                            package50: {
                              credits: 50,
                              price: parseFloat(e.target.value) || 0
                            }
                          }
                        }))} 
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-xs text-slate-800 font-bold" 
                      />
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-indigo-200 shadow-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black text-indigo-900 uppercase">Pacote Pro</span>
                        <span className="text-[8px] font-bold text-indigo-600">150 Fotos</span>
                      </div>
                      <label className="text-[8px] text-slate-400 font-bold block">Preço (R$)</label>
                      <input 
                        type="number" 
                        step="0.01" 
                        value={globalPlans.aiPackages?.package150?.price ?? 29.90} 
                        onChange={e => setGlobalPlans((prev: any) => ({
                          ...prev,
                          aiPackages: {
                            ...prev.aiPackages,
                            package150: {
                              credits: 150,
                              price: parseFloat(e.target.value) || 0
                            }
                          }
                        }))} 
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-xs text-slate-800 font-bold" 
                      />
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-indigo-100 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black text-indigo-900 uppercase">Pacote Turbo</span>
                        <span className="text-[8px] font-bold text-indigo-600">500 Fotos</span>
                      </div>
                      <label className="text-[8px] text-slate-400 font-bold block">Preço (R$)</label>
                      <input 
                        type="number" 
                        step="0.01" 
                        value={globalPlans.aiPackages?.package500?.price ?? 69.90} 
                        onChange={e => setGlobalPlans((prev: any) => ({
                          ...prev,
                          aiPackages: {
                            ...prev.aiPackages,
                            package500: {
                              credits: 500,
                              price: parseFloat(e.target.value) || 0
                            }
                          }
                        }))} 
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-xs text-slate-800 font-bold" 
                      />
                    </div>
                  </div>
                </div>

                {['trial', 'monthly', 'quarterly', 'yearly'].map(planId => {
                  const plan = globalPlans[planId as keyof typeof globalPlans] || {};
                  return (
                    <div key={planId} className="bg-slate-50 p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-slate-100">
                      <h4 className="font-bold text-blue-600 uppercase text-[10px] sm:text-xs mb-2 sm:mb-3">Plano {planId === 'trial' ? 'Teste' : planId.charAt(0).toUpperCase() + planId.slice(1)}</h4>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3">
                        {planId === 'trial' && (
                          <div className="space-y-1">
                            <label className="text-[8px] sm:text-[9px] font-bold text-slate-400">Dias de Teste</label>
                            <input type="number" value={plan.trialDays ?? 7} onChange={e => handlePlanChange(planId, 'trialDays', Number(e.target.value))} className="w-full bg-white border-slate-200 rounded-lg p-2 text-[10px] sm:text-xs text-slate-800 font-bold" />
                          </div>
                        )}
                        {planId !== 'trial' && (
                          <div className="space-y-1">
                            <label className="text-[8px] sm:text-[9px] font-bold text-slate-400">Preço (R$)</label>
                            <input type="number" value={plan.price || ''} onChange={e => handlePlanChange(planId, 'price', Number(e.target.value))} className="w-full bg-white border-slate-200 rounded-lg p-2 text-[10px] sm:text-xs text-slate-800 font-bold" />
                          </div>
                        )}
                        <div className="space-y-1">
                          <label className="text-[8px] sm:text-[9px] font-bold text-slate-400">Usuários</label>
                          <input type="number" value={plan.maxUsers || ''} onChange={e => handlePlanChange(planId, 'maxUsers', Number(e.target.value))} className="w-full bg-white border-slate-200 rounded-lg p-2 text-[10px] sm:text-xs text-slate-800 font-bold" />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[8px] sm:text-[9px] font-bold text-slate-400">O.S.</label>
                          <input type="number" value={plan.maxOS || ''} onChange={e => handlePlanChange(planId, 'maxOS', Number(e.target.value))} className="w-full bg-white border-slate-200 rounded-lg p-2 text-[10px] sm:text-xs text-slate-800 font-bold" />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[8px] sm:text-[9px] font-bold text-slate-400">Produtos</label>
                          <input type="number" value={plan.maxProducts || ''} onChange={e => handlePlanChange(planId, 'maxProducts', Number(e.target.value))} className="w-full bg-white border-slate-200 rounded-lg p-2 text-[10px] sm:text-xs text-slate-800 font-bold" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-6 sm:p-8 pt-4 sm:pt-6 mt-auto shrink-0 border-t border-slate-100 bg-white">
              <div className="flex flex-col sm:flex-row-reverse gap-2 sm:gap-3">
                <button onClick={handleUpdateGlobalPlans} disabled={isSaving} className="w-full py-4 sm:py-5 bg-blue-600 text-white rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest shadow-xl shadow-blue-500/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-3">
                  {isSaving ? <Loader2 className="animate-spin" size={18} /> : 'Salvar Planos Globais'}
                </button>
                <button onClick={() => setIsEditingGlobal(false)} disabled={isSaving} className="w-full sm:w-auto sm:px-10 py-4 sm:py-5 bg-slate-100 text-slate-500 rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest hover:bg-slate-200 transition-colors">
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EXCLUSIVO DE CONFIGURAÇÃO DA IA DO SISTEMA */}
      {isAiConfigModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-2xl sm:rounded-[2.5rem] overflow-hidden shadow-2xl animate-in zoom-in-95 border border-slate-100 my-auto flex flex-col max-h-[90vh]">
            <div className="p-6 sm:p-8 pb-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-gradient-to-r from-purple-50 via-white to-indigo-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 sm:w-12 sm:h-12 bg-purple-600 text-white rounded-2xl flex items-center justify-center shadow-lg shadow-purple-600/30">
                  <Sparkles size={22} className="animate-pulse" />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 uppercase text-sm sm:text-base tracking-tight">Inteligência Artificial (IA)</h3>
                  <p className="text-slate-400 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider">Chave da API Google Gemini & Controle Global</p>
                </div>
              </div>
              <button 
                onClick={() => setIsAiConfigModalOpen(false)} 
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-all"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 sm:p-8 space-y-6 overflow-y-auto flex-1">
              {/* 1. INTERRUPTOR GERAL DO SISTEMA */}
              <div className={`p-4 sm:p-5 rounded-2xl border transition-all ${
                globalPlans.aiDisabledGlobally 
                  ? 'bg-red-500/10 border-red-500/30 text-red-950' 
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-950'
              }`}>
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider ${
                        globalPlans.aiDisabledGlobally 
                          ? 'bg-red-600 text-white' 
                          : 'bg-emerald-600 text-white'
                      }`}>
                        {globalPlans.aiDisabledGlobally ? 'Status: IA DESATIVADA' : 'Status: IA ATIVA'}
                      </span>
                    </div>
                    <h4 className="font-black text-xs sm:text-sm text-slate-800 uppercase tracking-tight">
                      {globalPlans.aiDisabledGlobally 
                        ? 'A Inteligência Artificial está Desativada em Todo o Sistema' 
                        : 'A Inteligência Artificial está Habilitada no Sistema'}
                    </h4>
                    <p className="text-[9px] sm:text-[10px] text-slate-500 leading-relaxed max-w-md">
                      {globalPlans.aiDisabledGlobally
                        ? 'Nenhuma empresa ou colaborador conseguirá utilizar leitura de fotos, preenchimento por IA ou consumo de créditos enquanto esta opção estiver desativada.'
                        : 'Lojas autorizadas com o módulo de IA habilitado conseguem utilizar leitura de fotos de produtos, códigos de barras, dados fiscais e preenchimento automático.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setGlobalPlans((prev: any) => ({
                      ...prev,
                      aiDisabledGlobally: !prev.aiDisabledGlobally
                    }))}
                    className={`px-4 py-3 rounded-xl font-black text-[10px] uppercase tracking-wider flex items-center gap-2 transition-all shadow-md active:scale-95 shrink-0 ${
                      globalPlans.aiDisabledGlobally
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                        : 'bg-red-600 hover:bg-red-700 text-white shadow-red-600/20'
                    }`}
                  >
                    <Power size={14} />
                    <span>{globalPlans.aiDisabledGlobally ? 'Ativar IA no Sistema' : 'Desativar IA do Sistema Todo'}</span>
                  </button>
                </div>
              </div>

              {/* 2. CHAVE DE API DO GOOGLE GEMINI */}
              <div className="bg-slate-50 p-4 sm:p-5 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeySquare size={16} className="text-purple-600" />
                    <h4 className="font-black text-xs text-slate-800 uppercase tracking-tight">Chave da API (Google Gemini)</h4>
                  </div>
                  {globalPlans.aiApiKey && globalPlans.aiApiKey.length > 5 ? (
                    <span className="text-[8px] sm:text-[9px] text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      ✓ Salva no banco de dados
                    </span>
                  ) : systemAiStatus?.keySource === 'env' ? (
                    <span className="text-[8px] sm:text-[9px] text-blue-600 font-bold bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                      ℹ️ Chave padrão do .env ativa ({systemAiStatus.maskedKey || '••••'})
                    </span>
                  ) : (
                    <span className="text-[8px] sm:text-[9px] text-amber-600 font-bold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                      ⚠️ Nenhuma chave cadastrada
                    </span>
                  )}
                </div>

                <p className="text-[9px] sm:text-[10px] text-slate-500">
                  Insira abaixo a chave da API do <strong>Google Gemini</strong>. Esta chave é utilizada no backend para o processamento de imagens e catalogação de produtos.
                </p>

                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    value={globalPlans.aiApiKey || ''}
                    onChange={e => setGlobalPlans((prev: any) => ({ ...prev, aiApiKey: e.target.value.trim() }))}
                    placeholder="AIzaSy... (Cole sua API Key do Google Gemini aqui)"
                    className="w-full bg-white border border-slate-300 focus:border-purple-500 focus:ring-2 focus:ring-purple-200 rounded-xl p-3 pr-20 text-xs text-slate-800 font-mono transition-all outline-none"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      className="p-1.5 text-slate-400 hover:text-slate-600 transition-colors"
                      title={showApiKey ? 'Ocultar Chave' : 'Visualizar Chave'}
                    >
                      {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleTestApiKey(globalPlans.aiApiKey)}
                    disabled={isTestingKey}
                    className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-[9px] sm:text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-2 shadow-sm disabled:opacity-50 active:scale-95"
                  >
                    {isTestingKey ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    <span>{isTestingKey ? 'Testando no Google...' : 'Testar Chave de API'}</span>
                  </button>

                  {globalPlans.aiApiKey && (
                    <button
                      type="button"
                      onClick={() => setGlobalPlans((prev: any) => ({ ...prev, aiApiKey: '' }))}
                      className="text-[9px] text-red-500 hover:text-red-700 font-bold uppercase underline"
                    >
                      Remover Chave do Banco
                    </button>
                  )}
                </div>

                {testKeyResult && (
                  <div className={`p-3 rounded-xl text-[10px] font-bold border transition-all animate-in fade-in ${
                    testKeyResult.success 
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}>
                    {testKeyResult.message}
                  </div>
                )}

                <div className="bg-purple-50/50 p-3 rounded-xl border border-purple-100 text-[9px] text-purple-900 leading-relaxed flex items-start gap-2">
                  <div className="p-1 bg-purple-200 text-purple-800 rounded-md shrink-0">
                    <Sparkles size={12} />
                  </div>
                  <div>
                    <strong>Como obter a chave de API gratuita?</strong> Acesse{' '}
                    <a 
                      href="https://aistudio.google.com/app/apikey" 
                      target="_blank" 
                      rel="noreferrer" 
                      className="text-purple-700 underline font-black"
                    >
                      Google AI Studio (aistudio.google.com/app/apikey)
                    </a>
                    , faça login e crie uma API Key. Copie a chave gerada e cole no campo acima.
                  </div>
                </div>
              </div>

              {/* 3. PREÇOS DOS PACOTES DE CRÉDITOS */}
              <div className="bg-slate-50 p-4 sm:p-5 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center gap-2">
                  <CreditCard size={16} className="text-indigo-600" />
                  <h4 className="font-black text-xs text-slate-800 uppercase tracking-tight">Preços dos Pacotes de Créditos de IA</h4>
                </div>
                <p className="text-[9px] text-slate-500">
                  Preços cobrados dos lojistas quando eles recarregam créditos de fotos no painel:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black text-slate-800 uppercase">50 Fotos</span>
                      <span className="text-[8px] font-bold text-indigo-600 uppercase">Básico</span>
                    </div>
                    <label className="text-[8px] text-slate-400 font-bold block">Preço (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={globalPlans.aiPackages?.package50?.price ?? 14.90}
                      onChange={e => setGlobalPlans((prev: any) => ({
                        ...prev,
                        aiPackages: {
                          ...prev.aiPackages,
                          package50: { credits: 50, price: parseFloat(e.target.value) || 0 }
                        }
                      }))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs font-bold text-slate-800"
                    />
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-indigo-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black text-slate-800 uppercase">150 Fotos</span>
                      <span className="text-[8px] font-bold text-indigo-600 uppercase">Pro</span>
                    </div>
                    <label className="text-[8px] text-slate-400 font-bold block">Preço (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={globalPlans.aiPackages?.package150?.price ?? 29.90}
                      onChange={e => setGlobalPlans((prev: any) => ({
                        ...prev,
                        aiPackages: {
                          ...prev.aiPackages,
                          package150: { credits: 150, price: parseFloat(e.target.value) || 0 }
                        }
                      }))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs font-bold text-slate-800"
                    />
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black text-slate-800 uppercase">500 Fotos</span>
                      <span className="text-[8px] font-bold text-indigo-600 uppercase">Turbo</span>
                    </div>
                    <label className="text-[8px] text-slate-400 font-bold block">Preço (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={globalPlans.aiPackages?.package500?.price ?? 69.90}
                      onChange={e => setGlobalPlans((prev: any) => ({
                        ...prev,
                        aiPackages: {
                          ...prev.aiPackages,
                          package500: { credits: 500, price: parseFloat(e.target.value) || 0 }
                        }
                      }))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs font-bold text-slate-800"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-8 pt-4 border-t border-slate-100 bg-white shrink-0">
              <div className="flex flex-col sm:flex-row-reverse gap-3">
                <button
                  type="button"
                  onClick={handleSaveAiConfig}
                  disabled={isSaving}
                  className="w-full py-4 bg-purple-600 hover:bg-purple-700 text-white rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest shadow-xl shadow-purple-600/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-3 transition-all"
                >
                  {isSaving ? <Loader2 className="animate-spin" size={18} /> : 'Salvar Configurações de IA'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsAiConfigModalOpen(false)}
                  disabled={isSaving}
                  className="w-full sm:w-auto sm:px-8 py-4 bg-slate-100 text-slate-500 rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest hover:bg-slate-200 transition-colors"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tenantToEditPublicUrl && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-sm rounded-2xl sm:rounded-[3rem] overflow-hidden shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="p-6 sm:p-8 space-y-4">
              <div className="w-14 h-14 bg-cyan-100 text-cyan-600 rounded-full flex items-center justify-center mx-auto">
                <Link2 size={26} />
              </div>
              <div className="text-center space-y-1">
                <h3 className="text-sm font-black uppercase tracking-tight text-slate-800">Link público da loja</h3>
                <p className="text-xs text-slate-500">{tenantToEditPublicUrl.name}</p>
              </div>
              <input
                type="text"
                value={tenantToEditPublicUrl.url}
                onChange={(e) => setTenantToEditPublicUrl({ ...tenantToEditPublicUrl, url: e.target.value })}
                placeholder="https://seudominio.com.br"
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 outline-none focus:border-cyan-500"
              />
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Usado nos links que os clientes recebem (acompanhamento da O.S., cartão de visita e catálogo). Deixe vazio para usar o endereço padrão do sistema.
              </p>
              {errorMsg && <p className="text-xs text-red-600 font-bold">{errorMsg}</p>}
              <div className="flex gap-2 pt-2">
                <button onClick={() => { setTenantToEditPublicUrl(null); setErrorMsg(''); }} className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl text-xs font-black uppercase">Cancelar</button>
                <button onClick={handleUpdatePublicUrl} disabled={isSaving} className="flex-1 py-3 bg-cyan-600 text-white rounded-xl text-xs font-black uppercase disabled:opacity-60">{isSaving ? 'Salvando...' : 'Salvar'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tenantToEditPrices && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-sm rounded-2xl sm:rounded-[3rem] overflow-hidden shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="p-6 sm:p-8 text-center space-y-4 sm:space-y-6">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-2">
                <DollarSign size={32} className="sm:hidden" />
                <DollarSign size={40} className="hidden sm:block" />
              </div>
              <div className="space-y-2">
                <h3 className="font-black text-slate-800 uppercase text-base sm:text-lg">Preços Customizados</h3>
                <p className="text-slate-400 text-xs font-bold uppercase leading-tight px-4">Loja: <span className="text-blue-600 font-black">{tenantToEditPrices.name}</span></p>
                <p className="text-[8px] text-blue-400 font-black uppercase tracking-widest">Estes valores serão fixos para esta loja.</p>
              </div>
              
              <div className="space-y-3 sm:space-y-4 text-left">
                <div className="space-y-1">
                  <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-400 ml-4">Mensal (R$)</label>
                  <input type="number" value={tenantToEditPrices.monthly || ''} onChange={e => setTenantToEditPrices({...tenantToEditPrices, monthly: e.target.value ? Number(e.target.value) : undefined})} placeholder="Usar Global" className="w-full bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-xs sm:text-sm" />
                </div>
                <div className="space-y-1">
                  <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-400 ml-4">Trimestral (R$)</label>
                  <input type="number" value={tenantToEditPrices.quarterly || ''} onChange={e => setTenantToEditPrices({...tenantToEditPrices, quarterly: e.target.value ? Number(e.target.value) : undefined})} placeholder="Usar Global" className="w-full bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-xs sm:text-sm" />
                </div>
                <div className="space-y-1">
                  <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-400 ml-4">Anual (R$)</label>
                  <input type="number" value={tenantToEditPrices.yearly || ''} onChange={e => setTenantToEditPrices({...tenantToEditPrices, yearly: e.target.value ? Number(e.target.value) : undefined})} placeholder="Usar Global" className="w-full bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-xs sm:text-sm" />
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:gap-3 pt-4">
                <button onClick={handleUpdateCustomPrices} disabled={isSaving} className="w-full py-4 sm:py-5 bg-blue-600 text-white rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest shadow-xl shadow-blue-500/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-3">
                  {isSaving ? <Loader2 className="animate-spin" size={18} /> : 'Fixar Preços'}
                </button>
                <button onClick={() => setTenantToEditPrices(null)} disabled={isSaving} className="w-full py-4 sm:py-5 bg-slate-100 text-slate-500 rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest hover:bg-slate-200 transition-colors">
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tenantToEditSub && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-sm rounded-2xl sm:rounded-[3rem] overflow-hidden shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="p-6 sm:p-8 text-center space-y-4 sm:space-y-6">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-2">
                <Calendar size={32} className="sm:hidden" />
                <Calendar size={40} className="hidden sm:block" />
              </div>
              <div className="space-y-2">
                <h3 className="font-black text-slate-800 uppercase text-base sm:text-lg">Gerenciar Assinatura</h3>
                <p className="text-slate-400 text-xs font-bold uppercase leading-tight px-4">
                  Loja: <span className="text-blue-600 font-black">{tenantToEditSub.name}</span>
                </p>
              </div>
              
              <div className="space-y-3 sm:space-y-4 text-left">
                  <div className="space-y-1">
                    <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-400 ml-4">Expiração Atual</label>
                    <input 
                      type="text" 
                      value={formatDateTimeBR(tenantToEditSub.expiresAt)} 
                      disabled 
                      className="w-full bg-slate-100 border-slate-200 rounded-xl sm:rounded-2xl p-4 font-black text-slate-500 text-xs sm:text-sm cursor-not-allowed"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-400 ml-4">Nova Data de Expiração</label>
                    <DatePicker
                      selected={parseDate(newSubDate)}
                      onChange={(date: Date) => setNewSubDate(date.toISOString().split('T')[0])}
                      dateFormat="dd/MM/yyyy"
                      locale="pt-BR"
                      className="w-full bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-xs sm:text-sm"
                    />
                  </div>
                <div className="space-y-1">
                  <label className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-400 ml-4">Tipo de Plano</label>
                  <select 
                    value={newPlanType}
                    onChange={e => setNewPlanType(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-xs sm:text-sm"
                  >
                    <option value="monthly">Mensal</option>
                    <option value="quarterly">Trimestral</option>
                    <option value="yearly">Anual</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:gap-3 pt-4">
                <button 
                  onClick={handleUpdateSubscription} 
                  disabled={isSaving}
                  className="w-full py-4 sm:py-5 bg-blue-600 text-white rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest shadow-xl shadow-blue-500/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-3"
                >
                  {isSaving ? <Loader2 className="animate-spin" size={18} /> : 'Salvar Alteração'}
                </button>
                <button 
                  onClick={() => setTenantToEditSub(null)} 
                  disabled={isSaving}
                  className="w-full py-4 sm:py-5 bg-slate-100 text-slate-500 rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest hover:bg-slate-200 transition-colors"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tenantToEditFeatures && (
        <div className="fixed inset-0 bg-slate-950/80 z-[200] flex justify-end backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white w-full sm:max-w-md h-full flex flex-col shadow-2xl animate-in slide-in-from-right-full duration-300">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50">
              <div>
                <h3 className="font-black text-slate-800 uppercase text-sm sm:text-base">Recursos da Loja</h3>
                <p className="text-slate-400 text-[10px] sm:text-xs font-bold uppercase">{tenantToEditFeatures.name}</p>
              </div>
              <button onClick={() => setTenantToEditFeatures(null)} className="p-2 sm:p-3 bg-slate-200 rounded-full text-slate-500 hover:bg-slate-300 transition-colors">
                <X size={16} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-grow">
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <div className="space-y-1 sm:space-y-2 text-left">
                  <label className="text-[8px] sm:text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Limite de O.S.</label>
                  <input 
                    type="number" 
                    value={tenantToEditFeatures.maxOS} 
                    onChange={e => setTenantToEditFeatures({ ...tenantToEditFeatures, maxOS: parseInt(e.target.value) || 1 })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl p-3 sm:p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-xs sm:text-sm"
                  />
                </div>
                <div className="space-y-1 sm:space-y-2 text-left">
                  <label className="text-[8px] sm:text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Limite de Produtos</label>
                  <input 
                    type="number" 
                    value={tenantToEditFeatures.maxProducts} 
                    onChange={e => setTenantToEditFeatures({ ...tenantToEditFeatures, maxProducts: parseInt(e.target.value) || 1 })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-sm"
                  />
                </div>
              </div>

              <div className="space-y-2 text-left">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Tamanho da Impressora</label>
                  <select 
                    value={tenantToEditFeatures.printerSize} 
                    onChange={e => setTenantToEditFeatures({ ...tenantToEditFeatures, printerSize: parseInt(e.target.value) as 58 | 80 })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-sm"
                  >
                    <option value={58}>58mm (Padrão)</option>
                    <option value={80}>80mm (Larga)</option>
                  </select>
              </div>

              <div className="space-y-2 text-left">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Retenção de Dados (Meses)</label>
                  <input 
                    type="number" 
                    value={tenantToEditFeatures.retentionMonths} 
                    onChange={e => setTenantToEditFeatures({ ...tenantToEditFeatures, retentionMonths: parseInt(e.target.value) || 6 })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-sm"
                  />
              </div>

              <div className="space-y-3 text-left pt-2">
                  {[
                    { id: 'fiscalMode', label: 'Modo Fiscal (Obrigatório Emitir Notas em Vendas e OS)' },
                    { id: 'fiscalTab', label: 'Aba Fiscal no Menu Principal' },
                    { id: 'osTab', label: 'Aba Ordem de Serviço' },
                    { id: 'customersTab', label: 'Aba Clientes' },
                    { id: 'stockTab', label: 'Aba Estoque' },
                    { id: 'salesTab', label: 'Aba Vendas' },
                    { id: 'financeTab', label: 'Aba Financeira' },
                    { id: 'toolsTab', label: 'Aba Ferramentas (Limpeza ADB / Vírus)' },
                    { id: 'aiFeature', label: 'Inteligência Artificial (Reconhecimento & Fotos)' },
                    { id: 'hideFinancialReports', label: 'Ocultar Botão Relatórios' },
                    { id: 'profiles', label: 'Criar Perfis/Usuários' },
                    { id: 'xmlExportImport', label: 'Exportar/Importar XML' },
                    { id: 'promoBanner', label: 'Exibir Banner Promocional' },
                  ].map(feature => (
                    <label key={feature.id} className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl cursor-pointer hover:bg-slate-100 transition-colors">
                      <span className="text-xs font-black uppercase tracking-tight text-slate-700">{feature.label}</span>
                      <input 
                        type="checkbox" 
                        checked={
                          feature.id === 'toolsTab' 
                            ? tenantToEditFeatures.features.toolsTab !== false 
                            : feature.id === 'customersTab'
                            ? tenantToEditFeatures.features.customersTab !== false
                            : feature.id === 'aiFeature'
                            ? tenantToEditFeatures.features.aiFeature !== false
                            : !!tenantToEditFeatures.features[feature.id]
                        } 
                        onChange={e => {
                          const checked = e.target.checked;
                          const nextFeatures = { ...tenantToEditFeatures.features, [feature.id]: checked };
                          if (feature.id === 'fiscalMode') {
                            nextFeatures.fiscalTab = checked;
                          }
                          setTenantToEditFeatures({
                            ...tenantToEditFeatures,
                            features: nextFeatures
                          });
                        }}
                        className="w-5 h-5 rounded-lg border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </label>
                  ))}
                </div>

              <div className="space-y-2 text-left pt-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Limite de Usuários Ativos</label>
                <div className="flex items-center gap-3">
                  <input 
                    type="number" 
                    value={tenantToEditFeatures.maxUsers} 
                    onChange={e => setTenantToEditFeatures({ ...tenantToEditFeatures, maxUsers: parseInt(e.target.value) || 1 })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 font-bold text-slate-800 outline-none focus:border-blue-500 transition-colors text-sm"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <button onClick={() => setTenantToEditFeatures({ ...tenantToEditFeatures, maxUsers: 2, maxOS: 50, maxProducts: 50 })} className="px-3 py-2 bg-blue-50 text-blue-600 rounded-lg text-[8px] font-black uppercase">Start</button>
                  <button onClick={() => setTenantToEditFeatures({ ...tenantToEditFeatures, maxUsers: 5, maxOS: 200, maxProducts: 200 })} className="px-3 py-2 bg-blue-50 text-blue-600 rounded-lg text-[8px] font-black uppercase">Pro</button>
                  <button onClick={() => setTenantToEditFeatures({ ...tenantToEditFeatures, maxUsers: 999, maxOS: 999, maxProducts: 999 })} className="px-3 py-2 bg-slate-100 text-slate-600 rounded-lg text-[8px] font-black uppercase">Ilimitado</button>
                </div>
                <p className="text-[8px] text-slate-400 ml-4 pt-1">No Plano Start o limite é 2 (Admin + 1 Funcionário)</p>
              </div>
            </div>

            <div className="p-6 border-t border-slate-100 bg-white shrink-0">
              <button onClick={handleUpdateFeatures} disabled={isSaving} className="w-full py-5 bg-blue-600 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-xl shadow-blue-500/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-3">
                {isSaving ? <Loader2 className="animate-spin" size={18} /> : 'Salvar Permissões'}
              </button>
            </div>
          </div>
        </div>
      )}

      {tenantToDelete && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-sm rounded-2xl sm:rounded-[3rem] overflow-hidden shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="p-6 sm:p-8 text-center space-y-4 sm:space-y-6">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-2">
                <Trash2 size={32} className="sm:hidden" />
                <Trash2 size={40} className="hidden sm:block" />
              </div>
              <div className="space-y-2">
                <h3 className="font-black text-slate-800 uppercase text-base sm:text-lg">Excluir Loja?</h3>
                <p className="text-slate-400 text-xs sm:text-sm font-bold uppercase leading-tight px-4">
                  Deseja realmente apagar a loja <span className="text-red-600 font-black">"{tenantToDelete.name}"</span>?
                </p>
                <p className="text-[8px] sm:text-[10px] text-red-400 font-black uppercase tracking-widest animate-pulse mt-4">
                  Isso apagará todos os usuários, OS e estoque vinculados!
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:gap-3 pt-4">
                <button 
                  onClick={handleDeleteTenant} 
                  disabled={isDeleting}
                  className="w-full py-4 sm:py-5 bg-red-600 text-white rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest shadow-xl shadow-red-500/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-3"
                >
                  {isDeleting ? <Loader2 className="animate-spin" size={18} /> : 'Confirmar Exclusão'}
                </button>
                <button 
                  onClick={() => setTenantToDelete(null)} 
                  disabled={isDeleting}
                  className="w-full py-4 sm:py-5 bg-slate-100 text-slate-500 rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest hover:bg-slate-200 transition-colors"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO PARA BAIXA MANUAL E PRORROGAÇÃO (+30 DIAS) */}
      {tenantToConfirmRenew && (
        <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-sm sm:max-w-md rounded-2xl sm:rounded-[3rem] overflow-hidden shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="p-6 sm:p-8 space-y-4 sm:space-y-6">
              
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-2 shadow-inner">
                <Calendar size={32} className="sm:hidden" />
                <Calendar size={40} className="hidden sm:block" />
              </div>

              <div className="space-y-2 text-center">
                <h3 className="font-black text-slate-800 uppercase text-base sm:text-lg">
                  Dar Baixa Manual & Prorrogar?
                </h3>
                <p className="text-slate-500 text-xs sm:text-sm font-semibold leading-relaxed">
                  Confirma o recebimento manual do pagamento da loja{' '}
                  <span className="text-emerald-700 font-black">"{tenantToConfirmRenew.name}"</span>{' '}
                  e a prorrogação da mensalidade?
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5 text-xs text-left">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Loja / ID:</span>
                  <span className="font-mono text-slate-700 font-bold">{tenantToConfirmRenew.id}</span>
                </div>
                {tenantToConfirmRenew.monthlyPrice !== undefined && (
                  <div className="flex justify-between items-center border-t border-slate-200/60 pt-2">
                    <span className="text-slate-400 font-bold uppercase text-[10px]">Valor da Mensalidade:</span>
                    <span className="font-black text-slate-800">
                      R$ {tenantToConfirmRenew.monthlyPrice.toFixed(2)}/mês
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center border-t border-slate-200/60 pt-2">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Vencimento Atual:</span>
                  <span className="font-bold text-slate-700">
                    {formatDateBR(tenantToConfirmRenew.currentExpiryStr)}
                  </span>
                </div>
                <div className="flex justify-between items-center border-t border-emerald-200 pt-2 bg-emerald-500/10 -mx-4 -mb-4 p-3 rounded-b-2xl">
                  <span className="text-emerald-800 font-black uppercase text-[10px] sm:text-[11px]">
                    Novo Vencimento (+30 Dias):
                  </span>
                  <span className="font-black text-emerald-700 text-sm">
                    {formatDateBR(tenantToConfirmRenew.newExpiryStr)}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-xl flex items-start gap-2.5 text-left">
                <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <p className="text-[10px] sm:text-[11px] text-amber-800 font-medium leading-snug">
                  Ao confirmar, o status da loja será atualizado para <strong className="font-bold text-amber-900">Ativo</strong> e a data de expiração será estendida por mais 30 dias.
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleConfirmRenew}
                  disabled={quickProcessingId !== null}
                  className="w-full py-4 sm:py-5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest shadow-xl shadow-emerald-500/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  {quickProcessingId !== null ? (
                    <>
                      <Loader2 className="animate-spin" size={18} />
                      <span>Confirmando...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={18} />
                      <span>Confirmar Baixa (+30 Dias)</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setTenantToConfirmRenew(null)}
                  disabled={quickProcessingId !== null}
                  className="w-full py-3.5 sm:py-4 bg-slate-100 text-slate-600 hover:text-slate-800 rounded-xl sm:rounded-2xl font-black uppercase text-[10px] sm:text-xs tracking-widest hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

      {isPasswordModalOpen && (
        <div className="fixed inset-0 bg-slate-950/90 z-[300] flex items-center justify-center p-4 sm:p-6 backdrop-blur-xl animate-in fade-in">
          <div className="bg-white w-full max-w-xs rounded-2xl sm:rounded-[3rem] p-6 sm:p-8 shadow-2xl animate-in zoom-in-95 border border-slate-100">
            <div className="w-12 h-12 sm:w-16 sm:h-16 bg-blue-50 text-blue-600 rounded-xl sm:rounded-2xl flex items-center justify-center mx-auto mb-4 sm:mb-6 shadow-inner">
              <Shield size={24} className="sm:hidden" />
              <Shield size={32} className="hidden sm:block" />
            </div>
            <h3 className="text-center font-black text-slate-800 uppercase text-xs sm:text-sm mb-1">Senha Super Admin</h3>
            <p className="text-center text-[8px] sm:text-[9px] text-slate-400 font-bold uppercase tracking-widest mb-6 sm:mb-8 leading-tight">Altere a senha de acesso<br/>global do sistema</p>
            
            <div className="space-y-2 sm:space-y-3">
              <div className="space-y-1">
                <label className="text-[8px] sm:text-[9px] font-black text-slate-400 uppercase tracking-widest ml-4">Senha Atual</label>
                <div className="flex items-center gap-2 sm:gap-3 bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl px-4 sm:px-5 py-3 sm:py-4 focus-within:border-blue-500 transition-all">
                  <KeySquare size={16} className="text-slate-300 sm:hidden" />
                  <KeySquare size={18} className="text-slate-300 hidden sm:block" />
                  <input 
                    type="password" 
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    placeholder="SENHA ATUAL"
                    className="bg-transparent w-full outline-none font-black text-[10px] sm:text-xs uppercase placeholder:text-slate-200 text-slate-800"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[8px] sm:text-[9px] font-black text-slate-400 uppercase tracking-widest ml-4">Nova Senha</label>
                <div className="flex items-center gap-2 sm:gap-3 bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl px-4 sm:px-5 py-3 sm:py-4 focus-within:border-blue-500 transition-all">
                  <Shield size={16} className="text-slate-300 sm:hidden" />
                  <Shield size={18} className="text-slate-300 hidden sm:block" />
                  <input 
                    type="password" 
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="NOVA SENHA"
                    className="bg-transparent w-full outline-none font-black text-[10px] sm:text-xs uppercase placeholder:text-slate-200 text-slate-800"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[8px] sm:text-[9px] font-black text-slate-400 uppercase tracking-widest ml-4">Confirmar Nova Senha</label>
                <div className="flex items-center gap-2 sm:gap-3 bg-slate-50 border border-slate-100 rounded-xl sm:rounded-2xl px-4 sm:px-5 py-3 sm:py-4 focus-within:border-blue-500 transition-all">
                  <Check size={16} className="text-slate-300 sm:hidden" />
                  <Check size={18} className="text-slate-300 hidden sm:block" />
                  <input 
                    type="password" 
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="REPETIR SENHA"
                    className="bg-transparent w-full outline-none font-black text-[10px] sm:text-xs uppercase placeholder:text-slate-200 text-slate-800"
                  />
                </div>
              </div>
            </div>
            
            {passwordError && <p className="text-center text-[8px] sm:text-[9px] font-black text-red-500 uppercase mt-4 animate-bounce">{passwordError}</p>}

            <div className="flex flex-col gap-2 mt-6 sm:mt-8">
              <button 
                onClick={handleChangePassword} 
                disabled={isChangingPassword} 
                className="w-full py-4 sm:py-5 bg-blue-600 text-white rounded-xl sm:rounded-2xl font-black uppercase text-[9px] sm:text-[10px] tracking-widest shadow-xl shadow-blue-500/20 active:scale-95 transition-all flex items-center justify-center disabled:opacity-50"
              >
                {isChangingPassword ? <Loader2 size={18} className="animate-spin" /> : 'Atualizar Senha Global'}
              </button>
              <button 
                onClick={() => { setIsPasswordModalOpen(false); setOldPassword(''); setNewPassword(''); setConfirmPassword(''); setPasswordError(null); }} 
                className="w-full py-3 sm:py-4 text-slate-400 font-black uppercase text-[9px] sm:text-[10px] tracking-widest"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Gestão Fiscal Global (NCM, CEST, CFOP) */}
      <SuperAdminFiscalModal 
        isOpen={isFiscalConfigModalOpen} 
        onClose={() => setIsFiscalConfigModalOpen(false)} 
        tenants={tenants} 
        initialTab={fiscalInitialTab}
      />

      {/* Modal de Gestão e Repasse de Revendedores */}
      <SuperAdminResellerModal
        isOpen={isResellerModalOpen}
        onClose={() => setIsResellerModalOpen(false)}
      />
    </div>
  );
};

export default SuperAdminDashboard;
