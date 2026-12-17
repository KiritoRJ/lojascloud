import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Plus,
  Image as ImageIcon,
  Trash2,
  Save,
  Loader2,
  ExternalLink,
  Tag,
  Package,
  Settings,
  ChevronDown,
  ChevronUp,
  Video,
  Wrench,
  Sparkles,
  Upload,
  Check,
  Eye,
  EyeOff,
  Clock,
  Layers
} from 'lucide-react';
import { Product, AppSettings, CatalogService, CatalogHeroBanner } from '../types';
import { OnlineDB } from '../utils/api';
import { getAppBaseUrl } from '../utils';
import { DEFAULT_CATALOG_SERVICES, resolveCatalogServices } from '../utils/defaultCatalogServices';

interface CatalogManagerProps {
  products: Product[];
  setProducts: (products: Product[]) => void;
  settings: AppSettings;
  setSettings: (settings: AppSettings) => void;
  tenantId: string;
  onBack: () => void;
}

type ManagerTab = 'products' | 'services' | 'heroes';

const CatalogManager: React.FC<CatalogManagerProps> = ({
  products,
  setProducts,
  settings,
  setSettings,
  tenantId,
  onBack
}) => {
  const [activeTab, setActiveTab] = useState<ManagerTab>('products');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editingService, setEditingService] = useState<CatalogService | null>(null);
  const [editingHero, setEditingHero] = useState<CatalogHeroBanner | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [slugInput, setSlugInput] = useState(settings.catalogSlug || '');
  const [isSavingSlug, setIsSavingSlug] = useState(false);
  const [showSlugConfig, setShowSlugConfig] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 3000);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const showToast = (msg: string) => setToastMessage(msg);

  const services: CatalogService[] = resolveCatalogServices(settings.catalogServices);
  const heroes: CatalogHeroBanner[] = settings.catalogHeroes || [];

  const persistSettings = async (newSettings: AppSettings, successMessage: string) => {
    setIsSaving(true);
    try {
      const res = await OnlineDB.syncPush(tenantId, 'settings', newSettings);
      setSettings(newSettings);
      if (res?.success) {
        showToast(successMessage);
      } else {
        showToast('Salvo localmente. Verifique a conexão para sincronizar.');
      }
    } catch {
      setSettings(newSettings);
      showToast('Salvo localmente.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSlug = async () => {
    const formattedSlug = slugInput.toLowerCase().replace(/[^a-z0-9-]/g, '');
    setSlugInput(formattedSlug);
    setIsSavingSlug(true);

    if (formattedSlug) {
      const existingTenant = await OnlineDB.getTenantIdBySlug(formattedSlug);
      if (existingTenant && existingTenant !== tenantId) {
        showToast('Este link já está sendo usado por outra loja. Escolha outro.');
        setIsSavingSlug(false);
        return;
      }
    }

    const newSettings = { ...settings, catalogSlug: formattedSlug };
    await OnlineDB.syncPush(tenantId, 'settings', newSettings);
    setSettings(newSettings);
    setIsSavingSlug(false);
    showToast('Link personalizado atualizado!');
  };

  const handleSaveProduct = async () => {
    if (!editingProduct) return;
    setIsSaving(true);

    const updatedProducts = products.map(p => (p.id === editingProduct.id ? editingProduct : p));
    setProducts(updatedProducts);
    await OnlineDB.upsertProducts(tenantId, [editingProduct]);

    setIsSaving(false);
    setEditingProduct(null);
    showToast('Produto atualizado no catálogo!');
  };

  const compressImage = (base64Str: string, size = 800, quality = 0.8): Promise<string> => {
    return new Promise(resolve => {
      const img = new Image();
      img.src = base64Str;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > size) {
            height *= size / width;
            width = size;
          }
        } else {
          if (height > size) {
            width *= size / height;
            height = size;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', quality));
      };
      img.onerror = () => resolve(base64Str);
    });
  };

  const pickImageFile = (size: number, onLoaded: (compressed: string) => void) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async event => {
        const base64 = event.target?.result as string;
        if (base64) {
          const compressed = await compressImage(base64, size, 0.82);
          onLoaded(compressed);
        }
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const handleAddProductPhoto = () => {
    pickImageFile(700, compressed => {
      setEditingProduct(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          additionalPhotos: [...(prev.additionalPhotos || []), compressed]
        };
      });
    });
  };

  const removeProductPhoto = (index: number) => {
    setEditingProduct(prev => {
      if (!prev) return prev;
      const newPhotos = [...(prev.additionalPhotos || [])];
      newPhotos.splice(index, 1);
      return { ...prev, additionalPhotos: newPhotos };
    });
  };

  // --- Services CRUD ---
  const startNewService = () => {
    setEditingService({
      id: `srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: '',
      category: 'Assistência Técnica',
      description: '',
      price: undefined,
      promotionalPrice: undefined,
      priceDisplayMode: 'starting_at',
      turnaroundTime: '',
      imageUrl: null,
      additionalImages: [],
      isHeroFeatured: services.length === 0,
      isActive: true
    });
  };

  const handleSaveService = async () => {
    if (!editingService) return;
    if (!editingService.title.trim()) {
      showToast('Informe o nome do serviço antes de salvar.');
      return;
    }

    const exists = services.some(s => s.id === editingService.id);
    const cleanedService: CatalogService = {
      ...editingService,
      title: editingService.title.trim(),
      category: editingService.category?.trim() || 'Serviço Especializado',
      turnaroundTime: editingService.turnaroundTime?.trim() || '',
      description: editingService.description?.trim() || ''
    };

    const nextServices = exists
      ? services.map(s => (s.id === cleanedService.id ? cleanedService : s))
      : [cleanedService, ...services];

    await persistSettings(
      { ...settings, catalogServices: nextServices },
      exists ? 'Serviço atualizado no catálogo!' : 'Serviço adicionado ao catálogo!'
    );
    setEditingService(null);
  };

  const handleDeleteService = async (serviceId: string) => {
    const nextServices = services.filter(s => s.id !== serviceId);
    await persistSettings(
      { ...settings, catalogServices: nextServices },
      'Serviço removido do catálogo.'
    );
  };

  const handleToggleServiceActive = async (serviceId: string) => {
    const nextServices = services.map(s =>
      s.id === serviceId ? { ...s, isActive: !s.isActive } : s
    );
    await persistSettings(
      { ...settings, catalogServices: nextServices },
      'Visibilidade do serviço atualizada.'
    );
  };

  const handleToggleServiceHero = async (serviceId: string) => {
    const nextServices = services.map(s =>
      s.id === serviceId ? { ...s, isHeroFeatured: !s.isHeroFeatured } : s
    );
    await persistSettings(
      { ...settings, catalogServices: nextServices },
      'Destaque de Herói de Serviço atualizado.'
    );
  };

  // --- Heroes CRUD ---
  const startNewHero = () => {
    setEditingHero({
      id: `hero_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      eyebrow: 'Destaque da Loja',
      title: '',
      subtitle: '',
      ctaLabel: 'Ver Ofertas',
      ctaAction: 'offers',
      imageUrl: null,
      isActive: true
    });
  };

  const handleSaveHero = async () => {
    if (!editingHero) return;
    if (!editingHero.title.trim()) {
      showToast('Informe o título principal do banner.');
      return;
    }

    const exists = heroes.some(h => h.id === editingHero.id);
    const cleanedHero: CatalogHeroBanner = {
      ...editingHero,
      title: editingHero.title.trim(),
      eyebrow: editingHero.eyebrow?.trim() || 'Campanha Especial',
      subtitle: editingHero.subtitle?.trim() || '',
      ctaLabel: editingHero.ctaLabel?.trim() || 'Explorar Agora'
    };

    const nextHeroes = exists
      ? heroes.map(h => (h.id === cleanedHero.id ? cleanedHero : h))
      : [cleanedHero, ...heroes];

    await persistSettings(
      { ...settings, catalogHeroes: nextHeroes },
      exists ? 'Banner Herói atualizado!' : 'Banner Herói adicionado ao catálogo!'
    );
    setEditingHero(null);
  };

  const handleDeleteHero = async (heroId: string) => {
    const nextHeroes = heroes.filter(h => h.id !== heroId);
    await persistSettings(
      { ...settings, catalogHeroes: nextHeroes },
      'Banner Herói removido.'
    );
  };

  const handleToggleHeroActive = async (heroId: string) => {
    const nextHeroes = heroes.map(h =>
      h.id === heroId ? { ...h, isActive: !h.isActive } : h
    );
    await persistSettings(
      { ...settings, catalogHeroes: nextHeroes },
      'Status do banner atualizado.'
    );
  };

  const baseUrl = getAppBaseUrl(settings);
  const catalogUrl = `${baseUrl}/catalogo/${encodeURIComponent(settings.catalogSlug || tenantId)}`;

  // 1. PRODUCT EDITOR VIEW
  if (editingProduct) {
    return (
      <div className="space-y-6 animate-in slide-in-from-right-10 duration-500 pb-20">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setEditingProduct(null)}
              className="p-3 bg-white shadow-sm border border-slate-100 rounded-2xl text-slate-600 active:scale-90 transition-all cursor-pointer"
            >
              <ArrowLeft size={22} />
            </button>
            <h2 className="text-xl font-black text-slate-800 tracking-tight uppercase">
              Editar Produto
            </h2>
          </div>
          <button
            onClick={handleSaveProduct}
            disabled={isSaving}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center gap-2 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Salvar
          </button>
        </div>

        <div className="bg-white rounded-[2.5rem] p-6 sm:p-8 space-y-6 shadow-sm border border-slate-100">
          <div className="flex items-center gap-4 mb-4">
            <div className="w-20 h-20 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-center overflow-hidden shrink-0">
              {editingProduct.photo ? (
                <img src={editingProduct.photo} alt={editingProduct.name} className="w-full h-full object-cover" />
              ) : (
                <ImageIcon size={24} className="text-slate-300" />
              )}
            </div>
            <div>
              <h3 className="font-black text-slate-800 text-lg">{editingProduct.name}</h3>
              <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">
                Estoque: {editingProduct.quantity}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">
                Preço Normal (R$)
              </label>
              <input
                type="number"
                value={editingProduct.salePrice || ''}
                onChange={e => setEditingProduct({ ...editingProduct, salePrice: Number(e.target.value) })}
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-black text-slate-800"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-emerald-600 uppercase tracking-widest ml-2">
                Preço Promocional (R$)
              </label>
              <input
                type="number"
                value={editingProduct.promotionalPrice || ''}
                onChange={e =>
                  setEditingProduct({ ...editingProduct, promotionalPrice: Number(e.target.value) })
                }
                className="w-full px-5 py-3.5 bg-emerald-50 border border-emerald-200/70 rounded-2xl outline-none text-sm font-black text-emerald-700 placeholder:text-emerald-300"
                placeholder="Opcional"
              />
            </div>
          </div>

          <label className="flex items-center gap-3 p-4 bg-slate-50 rounded-2xl cursor-pointer hover:bg-slate-100 transition-colors border border-slate-100">
            <input
              type="checkbox"
              checked={editingProduct.isPromotion || false}
              onChange={e => setEditingProduct({ ...editingProduct, isPromotion: e.target.checked })}
              className="w-5 h-5 rounded-lg border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs font-black uppercase tracking-tight text-slate-700 flex items-center gap-2">
              <Tag size={16} className="text-blue-500" />
              Destacar como Promoção no Catálogo
            </span>
          </label>

          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2 flex items-center gap-2">
              <Video size={12} /> Link do Vídeo (YouTube/TikTok)
            </label>
            <input
              type="text"
              value={editingProduct.videoUrl || ''}
              onChange={e => setEditingProduct({ ...editingProduct, videoUrl: e.target.value })}
              className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-medium text-slate-700 placeholder:text-slate-300"
              placeholder="https://..."
            />
            <p className="text-[10px] text-slate-400 ml-2">
              Suporta: YouTube (Vídeos e Shorts) e TikTok. Cole o link completo.
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">
              Descrição do Produto
            </label>
            <textarea
              value={editingProduct.description || ''}
              onChange={e => setEditingProduct({ ...editingProduct, description: e.target.value })}
              rows={4}
              placeholder="Detalhes, especificações, garantia..."
              className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-medium text-slate-700"
            />
          </div>

          <div className="space-y-4 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">
                Fotos Adicionais
              </label>
              <button
                type="button"
                onClick={handleAddProductPhoto}
                className="text-[10px] font-black text-blue-600 uppercase tracking-widest flex items-center gap-1 bg-blue-50 px-3 py-1.5 rounded-full hover:bg-blue-100 transition-colors cursor-pointer"
              >
                <Plus size={14} /> Anexar Foto
              </button>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
              {editingProduct.additionalPhotos?.map((photo, idx) => (
                <div
                  key={idx}
                  className="relative aspect-square bg-slate-50 rounded-2xl border border-slate-100 overflow-hidden group"
                >
                  <img src={photo} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removeProductPhoto(idx)}
                    className="absolute top-2 right-2 p-1.5 bg-red-500 text-white rounded-lg shadow-lg cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {(!editingProduct.additionalPhotos || editingProduct.additionalPhotos.length === 0) && (
                <div className="col-span-full py-8 text-center border-2 border-dashed border-slate-200 rounded-3xl">
                  <ImageIcon size={32} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Nenhuma foto adicional
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. SERVICE EDITOR VIEW (Serviços + Heróis de Serviços + Anexar Imagens)
  if (editingService) {
    return (
      <div className="space-y-6 animate-in slide-in-from-right-10 duration-500 pb-20">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setEditingService(null)}
              className="p-3 bg-white shadow-sm border border-slate-100 rounded-2xl text-slate-600 active:scale-90 transition-all cursor-pointer"
            >
              <ArrowLeft size={22} />
            </button>
            <div>
              <h2 className="text-xl font-black text-slate-800 tracking-tight uppercase">
                {services.some(s => s.id === editingService.id) ? 'Editar Serviço' : 'Novo Serviço no Catálogo'}
              </h2>
              <p className="text-xs text-slate-500">
                Anexe imagens chamativas para destacar este serviço no site de vendas
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveService}
            disabled={isSaving}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center gap-2 active:scale-95 transition-all disabled:opacity-50 cursor-pointer shadow-md"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Salvar Serviço
          </button>
        </div>

        <div className="bg-white rounded-[2.5rem] p-6 sm:p-8 space-y-6 shadow-sm border border-slate-100">
          {/* Imagem Principal / Capa do Serviço */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                Imagem Principal / Capa do Serviço
              </label>
              <button
                type="button"
                onClick={() =>
                  pickImageFile(1000, compressed =>
                    setEditingService(prev => (prev ? { ...prev, imageUrl: compressed } : prev))
                  )
                }
                className="text-[10px] font-black text-blue-600 uppercase tracking-widest flex items-center gap-1.5 bg-blue-50 px-3.5 py-2 rounded-xl hover:bg-blue-100 transition-colors cursor-pointer"
              >
                <Upload size={14} />
                <span>{editingService.imageUrl ? 'Trocar Imagem' : 'Anexar Imagem'}</span>
              </button>
            </div>

            {editingService.imageUrl ? (
              <div className="relative aspect-[16/9] max-h-72 w-full rounded-3xl overflow-hidden border border-slate-200 bg-slate-100 group">
                <img
                  src={editingService.imageUrl}
                  alt={editingService.title || 'Prévia do serviço'}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setEditingService({ ...editingService, imageUrl: null })}
                  className="absolute top-3 right-3 px-3 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-[10px] font-black uppercase flex items-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <Trash2 size={13} /> Remover
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  pickImageFile(1000, compressed =>
                    setEditingService(prev => (prev ? { ...prev, imageUrl: compressed } : prev))
                  )
                }
                className="w-full py-10 border-2 border-dashed border-slate-300 hover:border-blue-400 hover:bg-blue-50/30 rounded-3xl flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Upload size={22} />
                </div>
                <span className="text-xs font-black text-slate-700 uppercase">
                  Clique para anexar a imagem do serviço
                </span>
                <span className="text-[11px] text-slate-400">
                  Recomendado: foto horizontal ou quadrada de alta qualidade (JPG, PNG, WebP)
                </span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Nome do Serviço *
              </label>
              <input
                type="text"
                value={editingService.title}
                onChange={e => setEditingService({ ...editingService, title: e.target.value })}
                placeholder="Ex: Troca de Tela Original, Formatação Gamer..."
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-bold text-slate-800 focus:bg-white focus:border-blue-500"
              />
            </div>

            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Categoria / Especialidade
              </label>
              <input
                type="text"
                value={editingService.category || ''}
                onChange={e => setEditingService({ ...editingService, category: e.target.value })}
                placeholder="Ex: Assistência Técnica, Instalação, Estética..."
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-bold text-slate-800 focus:bg-white focus:border-blue-500"
              />
            </div>
          </div>

          {/* Pricing Config */}
          <div className="p-4 sm:p-5 bg-slate-50 rounded-3xl border border-slate-200/70 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                Exibição de Preço no Catálogo
              </span>
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200">
                {[
                  { id: 'fixed', label: 'Valor Fixo' },
                  { id: 'starting_at', label: 'A partir de' },
                  { id: 'quote', label: 'Sob Consulta' }
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setEditingService({
                        ...editingService,
                        priceDisplayMode: opt.id as CatalogService['priceDisplayMode']
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-colors cursor-pointer ${
                      (editingService.priceDisplayMode || 'starting_at') === opt.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {editingService.priceDisplayMode !== 'quote' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                    Valor Normal (R$)
                  </label>
                  <input
                    type="number"
                    value={editingService.price || ''}
                    onChange={e =>
                      setEditingService({ ...editingService, price: Number(e.target.value) || 0 })
                    }
                    placeholder="0,00"
                    className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl outline-none text-sm font-black text-slate-800"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-emerald-600 uppercase tracking-widest ml-1">
                    Valor Promocional (R$)
                  </label>
                  <input
                    type="number"
                    value={editingService.promotionalPrice || ''}
                    onChange={e =>
                      setEditingService({
                        ...editingService,
                        promotionalPrice: Number(e.target.value) || 0
                      })
                    }
                    placeholder="Opcional"
                    className="w-full px-4 py-3 bg-emerald-50/70 border border-emerald-200 rounded-xl outline-none text-sm font-black text-emerald-700"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1.5">
              <Clock size={12} /> Prazo de Entrega / Garantia (Opcional)
            </label>
            <input
              type="text"
              value={editingService.turnaroundTime || ''}
              onChange={e => setEditingService({ ...editingService, turnaroundTime: e.target.value })}
              placeholder="Ex: Pronto em 40 min · Garantia de 90 dias"
              className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-medium text-slate-700 focus:bg-white focus:border-blue-500"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
              Descrição do Serviço
            </label>
            <textarea
              value={editingService.description || ''}
              onChange={e => setEditingService({ ...editingService, description: e.target.value })}
              rows={4}
              placeholder="Explique o que está incluso no serviço, diferenciais, qualidade das peças ou atendimento..."
              className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-medium text-slate-700 focus:bg-white focus:border-blue-500"
            />
          </div>

          {/* Toggles: Herói de Serviço + Ativo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center gap-3 p-4 bg-blue-50/70 rounded-2xl cursor-pointer hover:bg-blue-50 transition-colors border border-blue-200/70">
              <input
                type="checkbox"
                checked={editingService.isHeroFeatured || false}
                onChange={e =>
                  setEditingService({ ...editingService, isHeroFeatured: e.target.checked })
                }
                className="w-5 h-5 rounded-lg border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <span className="text-xs font-black uppercase tracking-tight text-blue-900 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-blue-600" />
                  Destacar como Herói de Serviço
                </span>
                <span className="block text-[10px] text-blue-700/80 mt-0.5">
                  Aparece com banner grande em destaque no catálogo
                </span>
              </div>
            </label>

            <label className="flex items-center gap-3 p-4 bg-slate-50 rounded-2xl cursor-pointer hover:bg-slate-100 transition-colors border border-slate-200/70">
              <input
                type="checkbox"
                checked={editingService.isActive !== false}
                onChange={e => setEditingService({ ...editingService, isActive: e.target.checked })}
                className="w-5 h-5 rounded-lg border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <div>
                <span className="text-xs font-black uppercase tracking-tight text-slate-800 block">
                  Visível no Catálogo Online
                </span>
                <span className="block text-[10px] text-slate-500 mt-0.5">
                  Desmarque para pausar temporariamente
                </span>
              </div>
            </label>
          </div>

          {/* Fotos Adicionais do Serviço */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Galeria Extra do Serviço (Opcional)
              </label>
              <button
                type="button"
                onClick={() =>
                  pickImageFile(800, compressed =>
                    setEditingService(prev =>
                      prev
                        ? { ...prev, additionalImages: [...(prev.additionalImages || []), compressed] }
                        : prev
                    )
                  )
                }
                className="text-[10px] font-black text-blue-600 uppercase tracking-widest flex items-center gap-1 bg-blue-50 px-3 py-1.5 rounded-full hover:bg-blue-100 transition-colors cursor-pointer"
              >
                <Plus size={14} /> Anexar Foto Extra
              </button>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
              {editingService.additionalImages?.map((photo, idx) => (
                <div
                  key={idx}
                  className="relative aspect-square bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden group"
                >
                  <img src={photo} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...(editingService.additionalImages || [])];
                      next.splice(idx, 1);
                      setEditingService({ ...editingService, additionalImages: next });
                    }}
                    className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-lg shadow-lg cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {(!editingService.additionalImages || editingService.additionalImages.length === 0) && (
                <div className="col-span-full py-6 text-center border-2 border-dashed border-slate-200 rounded-2xl">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Nenhuma foto extra anexada (ex: fotos de antes e depois)
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. HERO BANNER EDITOR VIEW
  if (editingHero) {
    return (
      <div className="space-y-6 animate-in slide-in-from-right-10 duration-500 pb-20">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setEditingHero(null)}
              className="p-3 bg-white shadow-sm border border-slate-100 rounded-2xl text-slate-600 active:scale-90 transition-all cursor-pointer"
            >
              <ArrowLeft size={22} />
            </button>
            <div>
              <h2 className="text-xl font-black text-slate-800 tracking-tight uppercase">
                {heroes.some(h => h.id === editingHero.id) ? 'Editar Banner Herói' : 'Novo Banner Herói'}
              </h2>
              <p className="text-xs text-slate-500">
                Imagem de capa exibida no carrossel principal do catálogo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveHero}
            disabled={isSaving}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center gap-2 active:scale-95 transition-all disabled:opacity-50 cursor-pointer shadow-md"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Salvar Banner
          </button>
        </div>

        <div className="bg-white rounded-[2.5rem] p-6 sm:p-8 space-y-6 shadow-sm border border-slate-100">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                Imagem Chamativa do Banner (Formato Paisagem 16:9)
              </label>
              <button
                type="button"
                onClick={() =>
                  pickImageFile(1280, compressed =>
                    setEditingHero(prev => (prev ? { ...prev, imageUrl: compressed } : prev))
                  )
                }
                className="text-[10px] font-black text-blue-600 uppercase tracking-widest flex items-center gap-1.5 bg-blue-50 px-3.5 py-2 rounded-xl hover:bg-blue-100 transition-colors cursor-pointer"
              >
                <Upload size={14} />
                <span>{editingHero.imageUrl ? 'Trocar Imagem' : 'Anexar Banner'}</span>
              </button>
            </div>

            {editingHero.imageUrl ? (
              <div className="relative aspect-[16/9] max-h-72 w-full rounded-3xl overflow-hidden border border-slate-200 bg-slate-900">
                <img
                  src={editingHero.imageUrl}
                  alt={editingHero.title || 'Prévia do banner'}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setEditingHero({ ...editingHero, imageUrl: null })}
                  className="absolute top-3 right-3 px-3 py-2 bg-red-600 text-white rounded-xl text-[10px] font-black uppercase flex items-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <Trash2 size={13} /> Remover
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  pickImageFile(1280, compressed =>
                    setEditingHero(prev => (prev ? { ...prev, imageUrl: compressed } : prev))
                  )
                }
                className="w-full py-12 border-2 border-dashed border-slate-300 hover:border-blue-400 hover:bg-blue-50/30 rounded-3xl flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Upload size={22} />
                </div>
                <span className="text-xs font-black text-slate-700 uppercase">
                  Anexar imagem de capa do banner
                </span>
                <span className="text-[11px] text-slate-400">
                  Ideal: fotos largas (1200x675 ou 16:9) com bom contraste
                </span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Rótulo Superior
              </label>
              <input
                type="text"
                value={editingHero.eyebrow || ''}
                onChange={e => setEditingHero({ ...editingHero, eyebrow: e.target.value })}
                placeholder="Ex: Super Semana de Ofertas"
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-bold text-slate-800"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Título Principal *
              </label>
              <input
                type="text"
                value={editingHero.title}
                onChange={e => setEditingHero({ ...editingHero, title: e.target.value })}
                placeholder="Ex: Até 30% OFF em toda linha de acessórios"
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-bold text-slate-800"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
              Subtítulo / Chamada
            </label>
            <textarea
              value={editingHero.subtitle || ''}
              onChange={e => setEditingHero({ ...editingHero, subtitle: e.target.value })}
              rows={2}
              placeholder="Ex: Peça agora pelo catálogo e receba no mesmo dia com atendimento exclusivo no WhatsApp."
              className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-medium text-slate-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Texto do Botão
              </label>
              <input
                type="text"
                value={editingHero.ctaLabel || ''}
                onChange={e => setEditingHero({ ...editingHero, ctaLabel: e.target.value })}
                placeholder="Ex: Conferir Ofertas"
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-bold text-slate-800"
              />
            </div>

            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Ao clicar no botão
              </label>
              <select
                value={editingHero.ctaAction || 'offers'}
                onChange={e =>
                  setEditingHero({
                    ...editingHero,
                    ctaAction: e.target.value as CatalogHeroBanner['ctaAction']
                  })
                }
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl outline-none text-sm font-bold text-slate-800"
              >
                <option value="offers">Filtrar Ofertas e Promoções</option>
                <option value="services">Ir para Serviços</option>
                <option value="products">Ir para Produtos</option>
                <option value="whatsapp">Abrir WhatsApp da Loja</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-3 p-4 bg-slate-50 rounded-2xl cursor-pointer border border-slate-200/70">
            <input
              type="checkbox"
              checked={editingHero.isActive !== false}
              onChange={e => setEditingHero({ ...editingHero, isActive: e.target.checked })}
              className="w-5 h-5 rounded-lg border-slate-300 text-blue-600"
            />
            <span className="text-xs font-black uppercase text-slate-800">
              Banner Ativo no Carrossel do Catálogo
            </span>
          </label>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in slide-in-from-right-10 duration-500 pb-20">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="p-3 bg-white shadow-sm border border-slate-100 rounded-2xl text-slate-600 active:scale-90 transition-all cursor-pointer"
          >
            <ArrowLeft size={24} />
          </button>
          <div>
            <h2 className="text-2xl font-black text-slate-800 tracking-tight uppercase">
              Catálogo Online
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              Gerencie produtos, serviços com imagens e banners de destaque
            </p>
          </div>
        </div>
        <a
          href={catalogUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-4 py-3 bg-slate-900 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center gap-2 hover:bg-slate-800 transition-colors shadow-lg shrink-0"
        >
          <ExternalLink size={16} />
          <span className="hidden sm:inline">Ver Catálogo</span>
        </a>
      </div>

      {/* Custom Link Configuration */}
      <div className="bg-slate-50 rounded-3xl p-1">
        <button
          onClick={() => setShowSlugConfig(!showSlugConfig)}
          className="w-full py-3 px-4 bg-white rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between text-slate-600 font-black uppercase text-[10px] tracking-widest hover:bg-slate-50 transition-all cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Settings size={14} />
            Configurar Link Personalizado
          </span>
          {showSlugConfig ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {showSlugConfig && (
          <div className="pt-4 px-2 pb-2 space-y-4 animate-in slide-in-from-top-2 fade-in duration-300">
            <div className="bg-blue-50 border border-blue-100 rounded-3xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex-1 w-full">
                <h3 className="font-black text-blue-800 uppercase text-sm mb-1">
                  Link do seu Catálogo
                </h3>
                <p className="text-blue-600/80 text-xs font-medium mb-4">
                  Personalize o link para compartilhar com seus clientes.
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full">
                  <div className="flex-1 flex items-center bg-white border border-blue-200 rounded-xl overflow-hidden focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
                    <span className="pl-4 pr-1 py-3 text-xs font-mono text-slate-400 bg-slate-50 border-r border-blue-100 shrink-0 max-w-[140px] sm:max-w-[240px] truncate">
                      {(() => {
                        try {
                          return new URL(baseUrl).host;
                        } catch {
                          return typeof window !== 'undefined' ? window.location.host : '';
                        }
                      })()}
                      /catalogo/
                    </span>
                    <input
                      type="text"
                      value={slugInput}
                      onChange={e =>
                        setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                      }
                      placeholder="nomedaloja"
                      className="w-full px-3 py-3 text-xs font-mono text-slate-700 outline-none min-w-0"
                    />
                  </div>
                  <button
                    onClick={handleSaveSlug}
                    disabled={isSavingSlug || slugInput === settings.catalogSlug}
                    className="px-6 py-3 bg-blue-600 text-white rounded-xl font-black uppercase text-[10px] tracking-widest shrink-0 hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isSavingSlug ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    Salvar Link
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-2 w-full">
                <input
                  type="text"
                  readOnly
                  value={catalogUrl}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs font-mono text-slate-600 w-full outline-none"
                />
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(catalogUrl);
                    showToast('Link copiado para a área de transferência!');
                  }}
                  className="px-6 py-3 bg-slate-800 text-white rounded-xl font-black uppercase text-[10px] tracking-widest shrink-0 hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  Copiar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Navigation Tabs: Produtos | Serviços | Banners Heróis */}
      <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-2xl overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('products')}
          className={`flex-1 min-w-[120px] py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'products'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <Package size={15} />
          <span>Produtos ({products.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('services')}
          className={`flex-1 min-w-[130px] py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'services'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <Wrench size={15} />
          <span>Serviços ({services.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('heroes')}
          className={`flex-1 min-w-[140px] py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'heroes'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <Layers size={15} />
          <span>Banners Heróis ({heroes.length})</span>
        </button>
      </div>

      {/* TAB 1: PRODUCTS */}
      {activeTab === 'products' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {products.map(product => (
            <div
              key={product.id}
              onClick={() => setEditingProduct(product)}
              className="bg-white rounded-[2rem] p-4 border border-slate-100 shadow-sm hover:shadow-md transition-all cursor-pointer group flex gap-4 items-center"
            >
              <div className="w-20 h-20 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-center overflow-hidden shrink-0 relative">
                {product.photo ? (
                  <img src={product.photo} alt={product.name} className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={24} className="text-slate-300" />
                )}
                {product.isPromotion && (
                  <div className="absolute top-0 right-0 bg-red-500 text-white p-1 rounded-bl-lg">
                    <Tag size={12} />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-800 text-sm truncate mb-1 group-hover:text-blue-600 transition-colors">
                  {product.name}
                </h3>
                <div className="flex items-baseline gap-2">
                  {product.isPromotion && product.promotionalPrice ? (
                    <>
                      <span className="font-black text-emerald-500 text-sm">
                        R$ {product.promotionalPrice.toFixed(2)}
                      </span>
                      <span className="font-bold text-slate-400 text-[10px] line-through">
                        R$ {product.salePrice.toFixed(2)}
                      </span>
                    </>
                  ) : (
                    <span className="font-black text-slate-800 text-sm">
                      R$ {product.salePrice.toFixed(2)}
                    </span>
                  )}
                </div>
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-1">
                  Estoque: {product.quantity}
                </p>
              </div>
            </div>
          ))}
          {products.length === 0 && (
            <div className="col-span-full py-12 text-center bg-white rounded-[2.5rem] border border-slate-100">
              <Package size={48} className="mx-auto text-slate-200 mb-4" />
              <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight mb-2">
                Nenhum produto no estoque
              </h3>
              <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">
                Cadastre produtos na aba Estoque ou adicione Serviços na aba ao lado.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SERVICES (Heróis de Serviços + Anexar Imagens) */}
      {activeTab === 'services' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                <Wrench size={18} className="text-blue-600" />
                Serviços e Heróis de Atendimento
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Adicione seus serviços com fotos chamativas, valores e prazos. Serviços marcados como Herói ganham destaque especial no topo da vitrine.
              </p>
            </div>
            <button
              type="button"
              onClick={startNewService}
              className="px-5 py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase text-[11px] tracking-widest flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 shrink-0 cursor-pointer"
            >
              <Plus size={16} />
              <span>Adicionar Serviço</span>
            </button>
          </div>

          {services.length === 0 ? (
            <div className="bg-white rounded-[2.5rem] border border-slate-200/80 p-10 text-center">
              <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-4">
                <Wrench size={28} />
              </div>
              <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                Nenhum serviço cadastrado no catálogo
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-2 mb-6 leading-relaxed">
                Crie serviços como troca de tela, manutenção preventiva, instalação ou atendimento personalizado e anexe imagens reais para atrair mais clientes pelo WhatsApp.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    persistSettings(
                      { ...settings, catalogServices: DEFAULT_CATALOG_SERVICES },
                      'Serviços padrão restaurados com imagens!'
                    )
                  }
                  className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase text-[11px] tracking-widest inline-flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles size={16} />
                  <span>Restaurar Serviços Padrão</span>
                </button>
                <button
                  type="button"
                  onClick={startNewService}
                  className="px-6 py-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl font-black uppercase text-[11px] tracking-widest inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus size={16} />
                  <span>Cadastrar Primeiro Serviço</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {services.map(service => (
                <div
                  key={service.id}
                  className={`bg-white rounded-3xl border p-4 flex flex-col gap-4 transition-all ${
                    service.isActive === false
                      ? 'border-slate-200 opacity-65'
                      : service.isHeroFeatured
                        ? 'border-blue-300 shadow-sm'
                        : 'border-slate-200/80'
                  }`}
                >
                  <div className="flex gap-4 items-start">
                    <div
                      onClick={() => setEditingService(service)}
                      className="w-24 h-24 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer relative"
                    >
                      {service.imageUrl ? (
                        <img
                          src={service.imageUrl}
                          alt={service.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon size={26} className="text-slate-300" />
                      )}
                      {service.isHeroFeatured && (
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-black uppercase">
                          Herói
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                            {service.category || 'Serviço'}
                          </span>
                          <h4
                            onClick={() => setEditingService(service)}
                            className="font-black text-slate-900 text-sm sm:text-base truncate cursor-pointer hover:text-blue-600"
                          >
                            {service.title}
                          </h4>
                        </div>
                      </div>

                      <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                        {service.priceDisplayMode === 'quote' || !service.price ? (
                          <span className="text-xs font-black text-emerald-700">Sob consulta</span>
                        ) : (
                          <>
                            <span className="text-sm font-black text-slate-900">
                              {service.priceDisplayMode === 'starting_at' ? 'A partir de ' : ''}
                              R${' '}
                              {(service.promotionalPrice && service.promotionalPrice < service.price
                                ? service.promotionalPrice
                                : service.price
                              )
                                .toFixed(2)
                                .replace('.', ',')}
                            </span>
                            {service.promotionalPrice && service.promotionalPrice < service.price && (
                              <span className="text-[11px] text-slate-400 line-through">
                                R$ {service.price.toFixed(2).replace('.', ',')}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      {service.turnaroundTime && (
                        <p className="text-[11px] font-semibold text-slate-500 mt-1 truncate">
                          {service.turnaroundTime}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleServiceHero(service.id)}
                        className={`px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          service.isHeroFeatured
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <Sparkles size={12} />
                        <span>{service.isHeroFeatured ? 'Herói Ativo' : 'Marcar Herói'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleServiceActive(service.id)}
                        className={`px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          service.isActive !== false
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {service.isActive !== false ? <Eye size={12} /> : <EyeOff size={12} />}
                        <span>{service.isActive !== false ? 'Ativo' : 'Pausado'}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingService(service)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-black uppercase cursor-pointer"
                      >
                        Editar / Foto
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteService(service.id)}
                        className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                        title="Excluir serviço"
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
      )}

      {/* TAB 3: HERO BANNERS */}
      {activeTab === 'heroes' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                <Layers size={18} className="text-blue-600" />
                Banners Heróis do Topo (Carrossel)
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Personalize as capas gigantes no topo do catálogo com suas próprias campanhas e fotos. Se nenhum banner for cadastrado, o catálogo exibe capas profissionais padrão automaticamente.
              </p>
            </div>
            <button
              type="button"
              onClick={startNewHero}
              className="px-5 py-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl font-black uppercase text-[11px] tracking-widest flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 shrink-0 cursor-pointer"
            >
              <Plus size={16} />
              <span>Novo Banner Herói</span>
            </button>
          </div>

          {heroes.length === 0 ? (
            <div className="bg-white rounded-[2.5rem] border border-slate-200/80 p-10 text-center">
              <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-4">
                <Layers size={28} />
              </div>
              <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                Capas Profissionais Automáticas Ativas
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-2 mb-6 leading-relaxed">
                Seu catálogo já exibe banners comerciais chamativos com o nome da sua loja. Quer colocar suas próprias artes e promoções? Adicione um banner abaixo.
              </p>
              <button
                type="button"
                onClick={startNewHero}
                className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase text-[11px] tracking-widest inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus size={16} />
                <span>Criar Banner Personalizado</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {heroes.map(hero => (
                <div
                  key={hero.id}
                  className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden flex flex-col"
                >
                  <div
                    onClick={() => setEditingHero(hero)}
                    className="aspect-[16/9] bg-slate-900 relative overflow-hidden cursor-pointer"
                  >
                    {hero.imageUrl ? (
                      <img src={hero.imageUrl} alt={hero.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-500">
                        <ImageIcon size={32} />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent p-4 flex flex-col justify-end">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-blue-300">
                        {hero.eyebrow || 'Campanha'}
                      </span>
                      <h4 className="text-base font-black text-white line-clamp-1">{hero.title}</h4>
                    </div>
                  </div>
                  <div className="p-4 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleHeroActive(hero.id)}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase inline-flex items-center gap-1 cursor-pointer ${
                        hero.isActive !== false
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {hero.isActive !== false ? <Eye size={12} /> : <EyeOff size={12} />}
                      <span>{hero.isActive !== false ? 'Ativo' : 'Oculto'}</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingHero(hero)}
                        className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-[10px] font-black uppercase cursor-pointer"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteHero(hero.id)}
                        className="p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer"
                        title="Excluir banner"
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
      )}

      {/* Toast Feedback */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2 border border-slate-700">
          <Check size={15} className="text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

export default CatalogManager;
