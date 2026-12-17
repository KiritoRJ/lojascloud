import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  ShoppingBag,
  MessageCircle,
  Loader2,
  Image as ImageIcon,
  Tag,
  Share2,
  ChevronRight,
  ChevronLeft,
  PlayCircle,
  Plus,
  Minus,
  Trash2,
  X,
  Check,
  MapPin,
  Phone,
  ShieldCheck,
  Truck,
  ArrowUpDown,
  Package,
  ExternalLink,
  Wrench,
  Clock
} from 'lucide-react';
import { motion, AnimatePresence, type PanInfo } from 'motion/react';
import { Product, AppSettings, CatalogService } from '../types';
import { OnlineDB } from '../utils/api';
import { resolveCatalogServices } from '../utils/defaultCatalogServices';

import heroRetailImg from '../src/assets/images/hero_retail_showcase_1797423887948.jpg';
import heroTechServicesImg from '../src/assets/images/hero_tech_services_1797423887470.jpg';
import heroFlashDealsImg from '../src/assets/images/hero_flash_deals_1797423888151.jpg';
import serviceSmartphoneRepairImg from '../src/assets/images/service_smartphone_repair_1797423888763.jpg';
import serviceMaintenanceImg from '../src/assets/images/service_maintenance_upgrade_1797423890531.jpg';

interface CustomerCatalogProps {
  tenantId?: string | null;
  catalogSlug?: string | null;
  deferredPrompt?: any;
}

interface CartItem {
  product: Product;
  quantity: number;
}

interface ResolvedHeroSlide {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaAction: 'offers' | 'services' | 'products' | 'whatsapp';
  imageUrl: string;
  serviceRef?: CatalogService;
}

type SortOption = 'featured' | 'discount' | 'price_asc' | 'price_desc' | 'name_asc';

const formatBRL = (value: number): string =>
  (Number(value) || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });

const getPricingInfo = (product: Product) => {
  const salePrice = Number(product.salePrice || 0);
  const promoPrice = Number(product.promotionalPrice || 0);
  const hasLowerPromo = promoPrice > 0 && salePrice > 0 && promoPrice < salePrice;
  const isPromo = Boolean(hasLowerPromo || product.isPromotion);
  const currentPrice = hasLowerPromo
    ? promoPrice
    : product.isPromotion && promoPrice > 0
      ? promoPrice
      : salePrice;
  const originalPrice = hasLowerPromo ? salePrice : null;
  const discountPercent = hasLowerPromo
    ? Math.max(1, Math.round(((salePrice - promoPrice) / salePrice) * 100))
    : 0;
  const savingsAmount = hasLowerPromo ? salePrice - promoPrice : 0;

  return {
    currentPrice,
    originalPrice,
    discountPercent,
    savingsAmount,
    isPromo
  };
};

const getServicePricingInfo = (service: CatalogService) => {
  const normal = Number(service.price || 0);
  const promo = Number(service.promotionalPrice || 0);
  const mode = service.priceDisplayMode || 'starting_at';
  const isQuote = mode === 'quote' || (normal <= 0 && promo <= 0);
  const hasDiscount = !isQuote && promo > 0 && normal > 0 && promo < normal;
  const current = hasDiscount ? promo : promo > 0 ? promo : normal;
  const original = hasDiscount ? normal : null;
  const discountPercent = hasDiscount ? Math.max(1, Math.round(((normal - promo) / normal) * 100)) : 0;
  const prefix = !isQuote && mode === 'starting_at' ? 'A partir de ' : '';

  return {
    isQuote,
    current,
    original,
    discountPercent,
    prefix
  };
};

const normalizeWhatsAppPhone = (rawPhone?: string | null): string | null => {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits || digits.length < 10) return null;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  return `55${digits}`;
};

const buildWhatsAppHref = (rawPhone: string | undefined | null, message: string): string | null => {
  const phone = normalizeWhatsAppPhone(rawPhone);
  if (!phone) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
};

const CustomerCatalog: React.FC<CustomerCatalogProps> = ({
  tenantId,
  catalogSlug
}) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [resolvedTenantKey, setResolvedTenantKey] = useState<string>('default');
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [activeHeroIndex, setActiveHeroIndex] = useState(0);
  const [heroDirection, setHeroDirection] = useState<1 | -1>(1);
  const [isHeroPaused, setIsHeroPaused] = useState(false);
  const [isDraggingHero, setIsDraggingHero] = useState(false);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);
  const [modalViewTab, setModalViewTab] = useState<'photos' | 'video'>('photos');
  const [modalQty, setModalQty] = useState(1);

  const [selectedService, setSelectedService] = useState<CatalogService | null>(null);
  const [activeServiceMediaIndex, setActiveServiceMediaIndex] = useState(0);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'retirada' | 'entrega'>('entrega');
  const [orderNotes, setOrderNotes] = useState('');

  const [resolvedTikToks, setResolvedTikToks] = useState<Record<string, string>>({});
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 2800);
    return () => clearTimeout(t);
  }, [toastMessage]);

  useEffect(() => {
    const loadCatalog = async () => {
      try {
        let activeTenantId = tenantId;

        if (catalogSlug) {
          activeTenantId = await OnlineDB.getTenantIdBySlug(catalogSlug);
        } else if (
          activeTenantId &&
          !activeTenantId.startsWith('LOJA_') &&
          !activeTenantId.startsWith('T_')
        ) {
          const resolved = await OnlineDB.getTenantIdBySlug(activeTenantId);
          if (resolved) activeTenantId = resolved;
        }

        if (activeTenantId) {
          setResolvedTenantKey(activeTenantId);
          const data = await OnlineDB.getPublicCatalog(activeTenantId);
          if (data) {
            setSettings(data.settings);
            const available = data.products.filter(p => Number(p.quantity || 0) > 0);
            setProducts(available);

            if (typeof window !== 'undefined') {
              const params = new URLSearchParams(window.location.search);
              const targetProductId = params.get('produto');
              if (targetProductId) {
                const found = available.find(p => p.id === targetProductId);
                if (found) {
                  setSelectedProduct(found);
                  setActiveMediaIndex(0);
                  setModalViewTab('photos');
                  setModalQty(1);
                }
              }
            }
          }
        }
      } catch (e) {
        console.error('Erro ao carregar catálogo:', e);
      } finally {
        setLoading(false);
      }
    };
    loadCatalog();
  }, [tenantId, catalogSlug]);

  // Restore saved cart for this store
  useEffect(() => {
    if (!resolvedTenantKey || products.length === 0) return;
    try {
      const saved = localStorage.getItem(`catalog_cart_${resolvedTenantKey}`);
      if (!saved) return;
      const parsed: Array<{ id: string; quantity: number }> = JSON.parse(saved);
      if (!Array.isArray(parsed)) return;
      const hydrated: CartItem[] = [];
      for (const entry of parsed) {
        const prod = products.find(p => p.id === entry.id);
        if (prod && entry.quantity > 0) {
          hydrated.push({
            product: prod,
            quantity: Math.min(entry.quantity, prod.quantity)
          });
        }
      }
      if (hydrated.length > 0) setCart(hydrated);
    } catch {
      // ignore storage parse error
    }
  }, [resolvedTenantKey, products]);

  // Persist cart changes
  useEffect(() => {
    if (!resolvedTenantKey || loading) return;
    try {
      const compact = cart.map(item => ({ id: item.product.id, quantity: item.quantity }));
      localStorage.setItem(`catalog_cart_${resolvedTenantKey}`, JSON.stringify(compact));
    } catch {
      // ignore storage quota errors
    }
  }, [cart, resolvedTenantKey, loading]);

  // Resolve TikTok video IDs
  useEffect(() => {
    const resolveTikToks = async () => {
      const tiktokProducts = products.filter(
        p => p.videoUrl && (p.videoUrl.includes('tiktok.com') || p.videoUrl.includes('vt.tiktok.com'))
      );

      for (const product of tiktokProducts) {
        if (!product.videoUrl) continue;
        const match = product.videoUrl.match(/\/video\/(\d+)/);
        if (match) {
          setResolvedTikToks(prev => ({ ...prev, [product.videoUrl!]: match[1] }));
          continue;
        }
        try {
          const res = await fetch(`/api/resolve-tiktok?url=${encodeURIComponent(product.videoUrl)}`);
          if (!res.ok) continue;
          const data = await res.json();
          if (data.videoId) {
            setResolvedTikToks(prev => ({ ...prev, [product.videoUrl!]: data.videoId }));
          }
        } catch (err) {
          console.error('Error resolving TikTok:', err);
        }
      }
    };

    if (products.length > 0) {
      resolveTikToks();
    }
  }, [products]);

  const activeServices = useMemo(() => {
    const list = resolveCatalogServices(settings?.catalogServices).filter(s => s.isActive !== false);
    return [...list].sort((a, b) => Number(Boolean(b.isHeroFeatured)) - Number(Boolean(a.isHeroFeatured)));
  }, [settings?.catalogServices]);

  const categories = useMemo(() => {
    const map = new Map<string, number>();
    products.forEach(p => {
      const cat = p.category?.trim();
      if (cat) {
        map.set(cat, (map.get(cat) || 0) + 1);
      }
    });
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [products]);

  const promoProducts = useMemo(() => {
    return products
      .filter(p => getPricingInfo(p).isPromo)
      .sort((a, b) => getPricingInfo(b).discountPercent - getPricingInfo(a).discountPercent);
  }, [products]);

  const hasVideoProducts = useMemo(() => products.some(p => Boolean(p.videoUrl)), [products]);

  const storeDisplayName = settings?.storeTradeName || settings?.storeName || 'Loja Oficial';
  const brandAccent = settings?.themePrimary || '#2563EB';
  const storeLocation = [settings?.storeCity, settings?.storeState].filter(Boolean).join(' - ');

  const generalWhatsAppHref = buildWhatsAppHref(
    settings?.storePhone,
    `Olá! Estou vendo o catálogo online da *${storeDisplayName}* e gostaria de tirar uma dúvida.`
  );

  // Build unified top Hero Carousel cycling automatically through ALL services (plus any custom banners)
  const heroSlides = useMemo<ResolvedHeroSlide[]>(() => {
    const slides: ResolvedHeroSlide[] = [];
    const customHeroes = (settings?.catalogHeroes || []).filter(h => h.isActive !== false);

    activeServices.forEach((srv, idx) => {
      const sp = getServicePricingInfo(srv);
      slides.push({
        id: `srv-hero-${srv.id}`,
        eyebrow: `${srv.category || 'Serviço Especializado'}${srv.turnaroundTime ? ` · ${srv.turnaroundTime}` : ''}`,
        title: srv.title,
        subtitle:
          srv.description ||
          (sp.isQuote
            ? 'Solicite diagnóstico e orçamento personalizado direto no WhatsApp da loja.'
            : `${sp.prefix}${formatBRL(sp.current)} · Qualidade e garantia na ${storeDisplayName}.`),
        ctaLabel: 'Solicitar Orçamento',
        ctaAction: 'services',
        imageUrl: srv.imageUrl || (idx % 2 === 0 ? heroTechServicesImg : serviceSmartphoneRepairImg),
        serviceRef: srv
      });
    });

    customHeroes.forEach((h, idx) => {
      slides.push({
        id: h.id,
        eyebrow: h.eyebrow || 'Campanha Oficial',
        title: h.title,
        subtitle:
          h.subtitle ||
          `Confira condições exclusivas e atendimento imediato na ${storeDisplayName}.`,
        ctaLabel: h.ctaLabel || 'Ver Agora',
        ctaAction: h.ctaAction || 'offers',
        imageUrl: h.imageUrl || (idx % 2 === 0 ? heroRetailImg : heroFlashDealsImg)
      });
    });

    if (slides.length === 0) {
      slides.push({
        id: 'default-retail-hero',
        eyebrow: storeLocation ? `Vitrine Oficial · ${storeLocation}` : 'Vitrine Oficial Online',
        title:
          promoProducts.length > 0
            ? `Ofertas imperdíveis com até ${promoProducts[0] ? getPricingInfo(promoProducts[0]).discountPercent || 20 : 20}% OFF na ${storeDisplayName}`
            : `Lançamentos e destaques exclusivos na ${storeDisplayName}`,
        subtitle:
          'Produtos selecionados com estoque em tempo real, entrega rápida ou retirada e atendimento direto no WhatsApp.',
        ctaLabel: promoProducts.length > 0 ? 'Ver Ofertas em Destaque' : 'Explorar Produtos',
        ctaAction: promoProducts.length > 0 ? 'offers' : 'products',
        imageUrl: settings?.salesBannerUrl || heroRetailImg
      });
    }

    return slides;
  }, [
    activeServices,
    settings?.catalogHeroes,
    settings?.salesBannerUrl,
    storeLocation,
    promoProducts,
    storeDisplayName
  ]);

  useEffect(() => {
    if (activeHeroIndex >= heroSlides.length) {
      setActiveHeroIndex(0);
    }
  }, [heroSlides.length, activeHeroIndex]);

  const goToHeroIndex = (targetIdx: number, explicitDir?: 1 | -1) => {
    if (heroSlides.length <= 1) return;
    const normalized = ((targetIdx % heroSlides.length) + heroSlides.length) % heroSlides.length;
    if (normalized === activeHeroIndex) return;
    const inferredDir: 1 | -1 =
      explicitDir ?? (normalized > activeHeroIndex ? 1 : -1);
    setHeroDirection(inferredDir);
    setActiveHeroIndex(normalized);
  };

  const goToNextHero = () => {
    if (heroSlides.length <= 1) return;
    setHeroDirection(1);
    setActiveHeroIndex(prev => (prev + 1) % heroSlides.length);
  };

  const goToPrevHero = () => {
    if (heroSlides.length <= 1) return;
    setHeroDirection(-1);
    setActiveHeroIndex(prev => (prev - 1 + heroSlides.length) % heroSlides.length);
  };

  const handleHeroDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    setIsDraggingHero(false);
    if (heroSlides.length <= 1) return;
    if (info.offset.x < -48 || info.velocity.x < -320) {
      goToNextHero();
    } else if (info.offset.x > 48 || info.velocity.x > 320) {
      goToPrevHero();
    }
  };

  useEffect(() => {
    if (heroSlides.length <= 1 || isHeroPaused || isDraggingHero) return;
    const timer = setInterval(() => {
      setHeroDirection(1);
      setActiveHeroIndex(prev => (prev + 1) % heroSlides.length);
    }, 5500);

    return () => clearInterval(timer);
  }, [heroSlides.length, isHeroPaused, isDraggingHero]);

  const filteredServices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return activeServices;
    return activeServices.filter(
      s =>
        s.title.toLowerCase().includes(query) ||
        (s.category && s.category.toLowerCase().includes(query)) ||
        (s.description && s.description.toLowerCase().includes(query))
    );
  }, [activeServices, searchQuery]);

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const list = products.filter(p => {
      if (selectedCategory === 'services') return false;
      if (selectedCategory === 'ofertas' && !getPricingInfo(p).isPromo) return false;
      if (selectedCategory === 'videos' && !p.videoUrl) return false;
      if (
        selectedCategory !== 'all' &&
        selectedCategory !== 'ofertas' &&
        selectedCategory !== 'videos' &&
        selectedCategory !== 'products' &&
        p.category?.trim() !== selectedCategory
      ) {
        return false;
      }

      if (!query) return true;
      return (
        p.name.toLowerCase().includes(query) ||
        (p.description && p.description.toLowerCase().includes(query)) ||
        (p.category && p.category.toLowerCase().includes(query)) ||
        (p.barcode && p.barcode.toLowerCase().includes(query))
      );
    });

    return [...list].sort((a, b) => {
      const pa = getPricingInfo(a);
      const pb = getPricingInfo(b);
      if (sortBy === 'discount') {
        if (pb.discountPercent !== pa.discountPercent) return pb.discountPercent - pa.discountPercent;
        return Number(pb.isPromo) - Number(pa.isPromo);
      }
      if (sortBy === 'price_asc') return pa.currentPrice - pb.currentPrice;
      if (sortBy === 'price_desc') return pb.currentPrice - pa.currentPrice;
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name, 'pt-BR');
      if (Number(pb.isPromo) !== Number(pa.isPromo)) return Number(pb.isPromo) - Number(pa.isPromo);
      if (pb.discountPercent !== pa.discountPercent) return pb.discountPercent - pa.discountPercent;
      return Number(Boolean(b.photo)) - Number(Boolean(a.photo));
    });
  }, [products, searchQuery, selectedCategory, sortBy]);

  const cartTotals = useMemo(() => {
    let totalItems = 0;
    let totalCurrent = 0;
    let totalSavings = 0;

    cart.forEach(item => {
      const pricing = getPricingInfo(item.product);
      totalItems += item.quantity;
      totalCurrent += pricing.currentPrice * item.quantity;
      totalSavings += pricing.savingsAmount * item.quantity;
    });

    return { totalItems, totalCurrent, totalSavings };
  }, [cart]);

  const addToCart = (product: Product, qty = 1) => {
    setCart(prev => {
      const existing = prev.find(i => i.product.id === product.id);
      if (existing) {
        const nextQty = Math.min(product.quantity, existing.quantity + qty);
        return prev.map(i => (i.product.id === product.id ? { ...i, quantity: nextQty } : i));
      }
      return [...prev, { product, quantity: Math.min(product.quantity, qty) }];
    });
    showToast(`"${product.name}" adicionado à sacola`);
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart(prev =>
      prev
        .map(item => {
          if (item.product.id !== productId) return item;
          const next = item.quantity + delta;
          if (next <= 0) return null;
          return { ...item, quantity: Math.min(item.product.quantity, next) };
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.product.id !== productId));
  };

  const getCartQuantityForProduct = (productId: string) => {
    return cart.find(i => i.product.id === productId)?.quantity || 0;
  };

  const openProductModal = (product: Product) => {
    setSelectedProduct(product);
    setActiveMediaIndex(0);
    setModalViewTab('photos');
    setModalQty(1);
  };

  const openServiceModal = (service: CatalogService) => {
    setSelectedService(service);
    setActiveServiceMediaIndex(0);
  };

  const handleShare = async (product?: Product) => {
    if (typeof window === 'undefined') return;
    const shareUrl = product
      ? `${window.location.origin}${window.location.pathname}?produto=${encodeURIComponent(product.id)}`
      : window.location.href;
    const title = product ? `${product.name} — ${storeDisplayName}` : storeDisplayName;
    const text = product
      ? `Confira ${product.name} por ${formatBRL(getPricingInfo(product).currentPrice)} na ${storeDisplayName}`
      : `Confira o catálogo completo da ${storeDisplayName}!`;

    if (navigator.share) {
      try {
        await navigator.share({ title, text, url: shareUrl });
        return;
      } catch {
        // user canceled
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(product ? 'Link do produto copiado!' : 'Link da loja copiado!');
    } catch {
      showToast('Copie o link na barra do navegador.');
    }
  };

  const getEmbedUrl = (url: string) => {
    if (!url) return '';
    if (url.includes('youtube.com') || url.includes('youtu.be')) {
      let videoId = '';
      if (url.includes('shorts/')) {
        videoId = url.split('shorts/')[1].split('?')[0];
      } else if (url.includes('v=')) {
        videoId = url.split('v=')[1].split('&')[0];
      } else {
        videoId = url.split('/').pop() || '';
      }
      return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`;
    }
    if (url.includes('tiktok.com')) {
      const videoId = resolvedTikToks[url] || url.match(/\/video\/(\d+)/)?.[1];
      if (videoId) {
        return `https://www.tiktok.com/embed/v2/${videoId}?lang=pt-BR`;
      }
    }
    return url;
  };

  const buildProductWhatsAppHref = (product: Product, qty = 1) => {
    const pricing = getPricingInfo(product);
    const total = pricing.currentPrice * qty;
    const lines = [
      `Olá, *${storeDisplayName}*! Tenho interesse neste produto do catálogo:`,
      ``,
      `• *${product.name}*`,
      `• Quantidade: ${qty} un.`,
      pricing.originalPrice
        ? `• Preço promocional: ${formatBRL(pricing.currentPrice)} (de ${formatBRL(pricing.originalPrice)} • -${pricing.discountPercent}% OFF)`
        : `• Preço: ${formatBRL(pricing.currentPrice)}`,
      qty > 1 ? `• Total: *${formatBRL(total)}*` : '',
      ``,
      `Ainda está disponível?`
    ].filter(Boolean);
    return buildWhatsAppHref(settings?.storePhone, lines.join('\n'));
  };

  const buildServiceWhatsAppHref = (service: CatalogService) => {
    const sp = getServicePricingInfo(service);
    const lines = [
      `Olá, *${storeDisplayName}*! Gostaria de solicitar orçamento/atendimento para este serviço:`,
      ``,
      `• *${service.title}*`,
      service.category ? `• Categoria: ${service.category}` : '',
      sp.isQuote
        ? `• Valor: Sob consulta`
        : `• Valor informado: ${sp.prefix}${formatBRL(sp.current)}`,
      service.turnaroundTime ? `• Prazo/Garantia: ${service.turnaroundTime}` : '',
      ``,
      `Como podemos agendar?`
    ].filter(Boolean);
    return buildWhatsAppHref(settings?.storePhone, lines.join('\n'));
  };

  const buildCartWhatsAppHref = () => {
    if (cart.length === 0) return null;
    const itemLines = cart.map(item => {
      const pricing = getPricingInfo(item.product);
      const subtotal = pricing.currentPrice * item.quantity;
      return `• ${item.quantity}x *${item.product.name}* — ${formatBRL(subtotal)}`;
    });

    const lines = [
      `Olá, *${storeDisplayName}*! Gostaria de finalizar meu pedido pelo catálogo:`,
      ``,
      ...itemLines,
      ``,
      cartTotals.totalSavings > 0
        ? `• Descontos aplicados: -${formatBRL(cartTotals.totalSavings)}`
        : '',
      `• *Total do Pedido: ${formatBRL(cartTotals.totalCurrent)}*`,
      `• Recebimento: ${deliveryMethod === 'entrega' ? 'Entrega' : 'Retirada na loja'}`,
      customerName.trim() ? `• Cliente: ${customerName.trim()}` : '',
      orderNotes.trim() ? `• Observação: ${orderNotes.trim()}` : ''
    ].filter(Boolean);

    return buildWhatsAppHref(settings?.storePhone, lines.join('\n'));
  };

  const renderWhatsAppMissingNotice = () => {
    showToast('O lojista ainda não configurou o número de WhatsApp nas configurações.');
  };

  const handleHeroAction = (slide: ResolvedHeroSlide) => {
    if (slide.serviceRef) {
      openServiceModal(slide.serviceRef);
      return;
    }
    if (slide.ctaAction === 'offers') {
      setSelectedCategory('ofertas');
      document.getElementById('catalogo-produtos')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (slide.ctaAction === 'services') {
      if (activeServices.length > 0) {
        setSelectedCategory('services');
        document.getElementById('catalogo-servicos')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        document.getElementById('catalogo-produtos')?.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }
    if (slide.ctaAction === 'products') {
      setSelectedCategory('all');
      document.getElementById('catalogo-produtos')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (slide.ctaAction === 'whatsapp' && !generalWhatsAppHref) {
      renderWhatsAppMissingNotice();
    }
  };

  if (loading) {
    return (
      <div
        className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6 text-slate-700"
        style={{ fontFamily: "'Plus Jakarta Sans', 'DM Sans', sans-serif" }}
      >
        <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center justify-center mb-4">
          <Loader2 size={24} className="animate-spin text-blue-600" />
        </div>
        <p className="text-sm font-semibold text-slate-800">Carregando vitrine da loja...</p>
        <p className="text-xs text-slate-500 mt-1">Buscando produtos, serviços e ofertas disponíveis</p>
      </div>
    );
  }

  const customHeroesCount = (settings?.catalogHeroes || []).filter(h => h.isActive !== false).length;

  if (!settings || (products.length === 0 && activeServices.length === 0 && customHeroesCount === 0)) {
    return (
      <div
        className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6 text-center text-slate-900"
        style={{ fontFamily: "'Plus Jakarta Sans', 'DM Sans', sans-serif" }}
      >
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-5 text-slate-400">
            <ShoppingBag size={30} />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 mb-2">
            {settings ? `${storeDisplayName} está atualizando a vitrine` : 'Catálogo indisponível'}
          </h1>
          <p className="text-sm text-slate-500 leading-relaxed mb-6">
            {settings
              ? 'No momento não há produtos ou serviços publicados na vitrine online. Fale direto com nossa equipe pelo WhatsApp.'
              : 'Verifique se o link do catálogo está correto ou peça um novo link ao lojista.'}
          </p>
          {generalWhatsAppHref && (
            <a
              href={generalWhatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3.5 px-5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <MessageCircle size={18} />
              Chamar no WhatsApp
            </a>
          )}
        </div>
      </div>
    );
  }

  const selectedProductPhotos = selectedProduct
    ? [selectedProduct.photo, ...(selectedProduct.additionalPhotos || [])].filter(
        (src): src is string => Boolean(src)
      )
    : [];

  const selectedServicePhotos = selectedService
    ? [selectedService.imageUrl, ...(selectedService.additionalImages || [])].filter(
        (src): src is string => Boolean(src)
      )
    : [];

  const cartWhatsAppHref = buildCartWhatsAppHref();
  const currentHero = heroSlides[activeHeroIndex] || heroSlides[0];
  const showServicesDirectory = activeServices.length > 0 && selectedCategory === 'services';
  const showProductsSection = products.length > 0 && selectedCategory !== 'services';

  return (
    <div
      className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col selection:bg-blue-100 selection:text-blue-900"
      style={{ fontFamily: "'Plus Jakarta Sans', 'DM Sans', sans-serif" }}
    >
      {/* Slim Sticky Storefront Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/75">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8">
          <div className="h-14 md:h-16 flex items-center justify-between gap-3 md:gap-8">
            {/* Brand Zone */}
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSearchQuery('');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group shrink-0"
            >
              <div className="w-8 h-8 md:w-9 md:h-9 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                {settings.logoUrl ? (
                  <img
                    src={settings.logoUrl}
                    alt={storeDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ShoppingBag size={18} style={{ color: brandAccent }} />
                )}
              </div>
              <span className="font-extrabold text-sm md:text-base text-slate-900 tracking-tight truncate max-w-[160px] sm:max-w-[240px] group-hover:text-blue-600 transition-colors whitespace-nowrap">
                {storeDisplayName}
              </span>
            </button>

            {/* Desktop Search */}
            <div className="hidden md:flex flex-1 max-w-lg">
              <div className="relative w-full">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Buscar produtos, peças ou serviços..."
                  className="w-full h-10 pl-9 pr-9 bg-slate-100/90 hover:bg-slate-100 focus:bg-white border border-slate-200/80 focus:border-blue-500 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Limpar busca"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsMobileSearchOpen(prev => !prev)}
                className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-700 cursor-pointer"
                aria-label="Buscar"
              >
                {isMobileSearchOpen ? <X size={16} /> : <Search size={16} />}
              </button>

              {generalWhatsAppHref ? (
                <a
                  href={generalWhatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                  title="Chamar loja no WhatsApp"
                >
                  <MessageCircle size={15} />
                  <span className="hidden sm:inline">WhatsApp</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={renderWhatsAppMissingNotice}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3.5 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageCircle size={15} />
                  <span className="hidden sm:inline">WhatsApp</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleShare()}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors shrink-0 cursor-pointer"
                title="Compartilhar catálogo"
                aria-label="Compartilhar catálogo"
              >
                <Share2 size={15} />
              </button>

              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className="relative inline-flex items-center gap-2 h-9 px-3 sm:px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingBag size={15} />
                <span className="hidden sm:inline">Sacola</span>
                <span
                  className="min-w-[18px] h-[18px] px-1 rounded-md text-[11px] font-extrabold flex items-center justify-center tabular-nums"
                  style={{
                    backgroundColor:
                      cartTotals.totalItems > 0 ? brandAccent : 'rgba(255,255,255,0.16)',
                    color: '#FFFFFF'
                  }}
                >
                  {cartTotals.totalItems}
                </span>
              </button>
            </div>
          </div>

          {/* Expandable Mobile Search */}
          <AnimatePresence>
            {isMobileSearchOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="md:hidden overflow-hidden pb-2.5"
              >
                <div className="relative w-full pt-1">
                  <Search
                    size={15}
                    className="absolute left-3 top-[54%] -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Buscar produto ou serviço..."
                    autoFocus
                    className="w-full h-10 pl-9 pr-9 bg-slate-100 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-[54%] -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Limpar busca"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      <main className="flex-1">
        {/* FULL-BLEED TOP HERO — All Services Auto-Cycling with Assembling Motion + Drag/Swipe */}
        {selectedCategory === 'all' && !searchQuery.trim() && currentHero && (
          <section
            id="catalogo-servicos"
            className="relative w-full overflow-hidden bg-slate-950 h-[76dvh] min-h-[480px] sm:h-[80vh] lg:h-[84vh] max-h-[800px] select-none"
            onMouseEnter={() => setIsHeroPaused(true)}
            onMouseLeave={() => setIsHeroPaused(false)}
          >
            <motion.div
              key={`drag-stage-${heroSlides.length}`}
              drag={heroSlides.length > 1 ? 'x' : false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.18}
              dragMomentum={false}
              onDragStart={() => setIsDraggingHero(true)}
              onDragEnd={handleHeroDragEnd}
              className={`relative w-full h-full touch-pan-y ${
                heroSlides.length > 1 ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              <AnimatePresence initial={false} custom={heroDirection}>
                <motion.div
                  key={currentHero.id}
                  custom={heroDirection}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.42, ease: 'easeOut' }}
                  className="absolute inset-0 w-full h-full flex items-end sm:items-center"
                >
                  {/* Animated Background Photography with Directional Reveal & Ken Burns Settle */}
                  <motion.div
                    initial={{
                      opacity: 0,
                      scale: 1.12,
                      x: heroDirection * 56,
                      clipPath: heroDirection > 0 ? 'inset(0 0 0 12%)' : 'inset(0 12% 0 0)'
                    }}
                    animate={{
                      opacity: 1,
                      scale: 1.02,
                      x: 0,
                      clipPath: 'inset(0 0% 0 0%)'
                    }}
                    exit={{
                      opacity: 0,
                      scale: 0.98,
                      x: heroDirection * -56
                    }}
                    transition={{
                      duration: 0.68,
                      ease: [0.16, 1, 0.3, 1]
                    }}
                    className="absolute inset-0 w-full h-full"
                  >
                    <img
                      src={currentHero.imageUrl}
                      alt={currentHero.title}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="w-full h-full object-cover object-center pointer-events-none"
                    />
                  </motion.div>

                  {/* Measured High-Contrast Editorial Scrim */}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/35 lg:bg-gradient-to-r lg:from-slate-950 lg:via-slate-950/80 lg:to-slate-950/35 pointer-events-none" />

                  {/* Hero Main Content Grid */}
                  <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pb-14 pt-8 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
                    {/* Left Stage: Word-by-Word Assembling Typography */}
                    <div className="lg:col-span-7 max-w-2xl">
                      {/* Index + Service Eyebrow */}
                      <motion.div
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.45, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                        className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-blue-300 mb-3"
                      >
                        <span className="font-mono tabular-nums text-white/80">
                          {String(activeHeroIndex + 1).padStart(2, '0')}/
                          {String(heroSlides.length).padStart(2, '0')}
                        </span>
                        <span aria-hidden="true" className="text-white/30">
                          ·
                        </span>
                        <span className="truncate">{currentHero.eyebrow}</span>
                      </motion.div>

                      {/* Word-by-Word Self-Constructing Headline */}
                      <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight leading-[1.06] text-white text-balance">
                        {currentHero.title.split(' ').map((word, wIdx) => (
                          <span
                            key={`${currentHero.id}-w-${wIdx}`}
                            className="inline-block overflow-hidden align-bottom mr-[0.26em] pb-1"
                          >
                            <motion.span
                              initial={{ y: '115%', opacity: 0, rotate: 2.5 }}
                              animate={{ y: '0%', opacity: 1, rotate: 0 }}
                              exit={{ y: '-85%', opacity: 0 }}
                              transition={{
                                duration: 0.55,
                                delay: 0.08 + wIdx * 0.06,
                                ease: [0.16, 1, 0.3, 1]
                              }}
                              className="inline-block"
                            >
                              {word}
                            </motion.span>
                          </span>
                        ))}
                      </h1>

                      {/* Animated Architectural Accent Rule */}
                      <motion.div
                        initial={{ scaleX: 0, opacity: 0 }}
                        animate={{ scaleX: 1, opacity: 1 }}
                        exit={{ scaleX: 0, opacity: 0 }}
                        transition={{ duration: 0.55, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
                        className="origin-left h-[3px] w-20 rounded-full mt-4 mb-4"
                        style={{ backgroundColor: brandAccent }}
                      />

                      {/* Assembling Description */}
                      <motion.p
                        initial={{ opacity: 0, y: 16 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.5, delay: 0.26, ease: [0.16, 1, 0.3, 1] }}
                        className="text-sm sm:text-base lg:text-lg text-slate-200/95 leading-relaxed max-w-xl line-clamp-3"
                      >
                        {currentHero.subtitle}
                      </motion.p>

                      {/* Assembling Service Price & Actions */}
                      <motion.div
                        initial={{ opacity: 0, y: 18 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.5, delay: 0.34, ease: [0.16, 1, 0.3, 1] }}
                        onPointerDown={e => e.stopPropagation()}
                        className="mt-5 sm:mt-7 flex flex-col gap-4"
                      >
                        {currentHero.serviceRef && (() => {
                          const sp = getServicePricingInfo(currentHero.serviceRef);
                          return (
                            <div className="flex items-baseline gap-3 flex-wrap">
                              <span className="text-lg sm:text-xl font-extrabold text-white tabular-nums">
                                {sp.isQuote ? 'Orçamento sob consulta' : `${sp.prefix}${formatBRL(sp.current)}`}
                              </span>
                              {sp.original && (
                                <span className="text-xs sm:text-sm text-slate-400 line-through tabular-nums">
                                  {formatBRL(sp.original)}
                                </span>
                              )}
                              {sp.discountPercent > 0 && (
                                <span className="text-xs font-bold text-rose-400 tabular-nums">
                                  -{sp.discountPercent}% OFF
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                          {currentHero.serviceRef ? (
                            <>
                              {(() => {
                                const srvWa = buildServiceWhatsAppHref(currentHero.serviceRef);
                                return srvWa ? (
                                  <a
                                    href={srvWa}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="h-11 sm:h-12 px-5 sm:px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-lg whitespace-nowrap"
                                  >
                                    <MessageCircle size={17} />
                                    <span>Solicitar no WhatsApp</span>
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={renderWhatsAppMissingNotice}
                                    className="h-11 sm:h-12 px-5 sm:px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <MessageCircle size={17} />
                                    <span>Solicitar no WhatsApp</span>
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                onClick={() => openServiceModal(currentHero.serviceRef!)}
                                className="h-11 sm:h-12 px-4 sm:px-5 rounded-xl bg-white/12 hover:bg-white/22 backdrop-blur-md border border-white/20 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <span>Ver Detalhes</span>
                                <ChevronRight size={15} />
                              </button>
                            </>
                          ) : (
                            <>
                              {currentHero.ctaAction === 'whatsapp' && generalWhatsAppHref ? (
                                <a
                                  href={generalWhatsAppHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-11 sm:h-12 px-5 sm:px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-lg whitespace-nowrap"
                                >
                                  <MessageCircle size={17} />
                                  <span>{currentHero.ctaLabel}</span>
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleHeroAction(currentHero)}
                                  className="h-11 sm:h-12 px-5 sm:px-6 rounded-xl text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-transform active:scale-[0.98] cursor-pointer shadow-lg whitespace-nowrap"
                                  style={{ backgroundColor: brandAccent }}
                                >
                                  <span>{currentHero.ctaLabel}</span>
                                  <ChevronRight size={16} />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </motion.div>
                    </div>

                    {/* Right Stage (Desktop): Crisp Assembling Service Image Showcase Frame */}
                    <div className="hidden lg:flex lg:col-span-5 justify-end">
                      <motion.div
                        initial={{ opacity: 0, y: 28, scale: 0.92, rotate: heroDirection * 1.5 }}
                        animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, y: -20, scale: 0.94 }}
                        transition={{ duration: 0.65, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
                        onPointerDown={e => e.stopPropagation()}
                        onClick={() =>
                          currentHero.serviceRef
                            ? openServiceModal(currentHero.serviceRef)
                            : handleHeroAction(currentHero)
                        }
                        className="w-full max-w-[460px] rounded-3xl overflow-hidden border border-white/20 bg-slate-900/70 backdrop-blur-md shadow-2xl cursor-pointer group"
                      >
                        <motion.div
                          initial={{ clipPath: 'inset(0 100% 0 0)' }}
                          animate={{ clipPath: 'inset(0 0% 0 0)' }}
                          transition={{ duration: 0.72, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="aspect-[4/3] w-full overflow-hidden relative"
                        >
                          <img
                            src={currentHero.imageUrl}
                            alt={currentHero.title}
                            referrerPolicy="no-referrer"
                            draggable={false}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
                          <motion.div
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.45, delay: 0.36 }}
                            className="absolute bottom-4 left-5 right-5 flex items-center justify-between gap-3 text-white"
                          >
                            <div className="min-w-0">
                              <p className="text-[11px] font-medium text-blue-300 truncate">
                                {currentHero.serviceRef?.category || 'Atendimento Especializado'}
                              </p>
                              <p className="text-sm font-bold truncate">{currentHero.title}</p>
                            </div>
                            <span className="w-9 h-9 rounded-full bg-white/15 group-hover:bg-white/25 backdrop-blur-sm flex items-center justify-center shrink-0 transition-colors">
                              <ChevronRight size={16} />
                            </span>
                          </motion.div>
                        </motion.div>
                      </motion.div>
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>
            </motion.div>

            {/* Left / Right Navigation Arrows on Desktop */}
            {heroSlides.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={goToPrevHero}
                  className="hidden md:flex absolute left-4 lg:left-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 border border-white/20 text-white items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
                  aria-label="Serviço anterior"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  onClick={goToNextHero}
                  className="hidden md:flex absolute right-4 lg:right-6 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 border border-white/20 text-white items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
                  aria-label="Próximo serviço"
                >
                  <ChevronRight size={20} />
                </button>

                {/* Live Service Switcher & Auto-Advance Progress Bars */}
                <div className="absolute bottom-4 sm:bottom-6 inset-x-0 z-20">
                  <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 flex items-end justify-between gap-4">
                    <div className="flex-1 grid grid-flow-col auto-cols-fr gap-2 sm:gap-3 max-w-2xl">
                      {heroSlides.map((slide, idx) => {
                        const isActive = activeHeroIndex === idx;
                        return (
                          <button
                            key={slide.id}
                            type="button"
                            onClick={() => goToHeroIndex(idx)}
                            className="group text-left py-1.5 cursor-pointer"
                            aria-label={`Ver ${slide.title}`}
                          >
                            <span
                              className={`hidden sm:block text-[11px] font-semibold truncate mb-1.5 transition-colors ${
                                isActive ? 'text-white' : 'text-white/55 group-hover:text-white/85'
                              }`}
                            >
                              {slide.title}
                            </span>
                            <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                              {isActive ? (
                                <motion.div
                                  key={`prog-${slide.id}-${activeHeroIndex}`}
                                  initial={{ scaleX: 0 }}
                                  animate={{ scaleX: isHeroPaused || isDraggingHero ? 0.45 : 1 }}
                                  transition={{
                                    duration: isHeroPaused || isDraggingHero ? 0.3 : 5.5,
                                    ease: 'linear'
                                  }}
                                  className="h-full w-full bg-white origin-left rounded-full"
                                />
                              ) : (
                                <div
                                  className={`h-full rounded-full ${
                                    idx < activeHeroIndex ? 'w-full bg-white/60' : 'w-0'
                                  }`}
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <span className="hidden sm:inline-block text-[11px] font-medium text-white/65 whitespace-nowrap shrink-0 pb-1">
                      Arraste ou clique para alternar
                    </span>
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {/* Clean Category Navigation & Quick Trust Strip Below Hero */}
        <section className="bg-white border-b border-slate-200/80">
          <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-4">
            <nav
              className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto py-1 hide-scrollbar [&::-webkit-scrollbar]:hidden"
              aria-label="Categorias do catálogo"
            >
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                Todos os Produtos
              </button>

              {activeServices.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('services')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    selectedCategory === 'services'
                      ? 'bg-blue-600 text-white'
                      : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                  }`}
                >
                  <Wrench size={12} />
                  <span>Serviços ({activeServices.length})</span>
                </button>
              )}

              {promoProducts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ofertas')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    selectedCategory === 'ofertas'
                      ? 'bg-rose-600 text-white'
                      : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                  }`}
                >
                  <Tag size={12} />
                  <span>Ofertas ({promoProducts.length})</span>
                </button>
              )}

              {hasVideoProducts && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('videos')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    selectedCategory === 'videos'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  <PlayCircle size={12} />
                  <span>Com Vídeo</span>
                </button>
              )}

              {categories.map(cat => (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setSelectedCategory(cat.name)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    selectedCategory === cat.name
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {cat.name} ({cat.count})
                </button>
              ))}
            </nav>

            <div className="hidden lg:flex items-center gap-4 text-xs text-slate-500 whitespace-nowrap shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <Truck size={14} className="text-blue-600" />
                <span>Entrega rápida ou retirada</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-600" />
                <span>Garantia da loja</span>
              </span>
            </div>
          </div>
        </section>

        {/* Services Directory View (only when user explicitly selects "Serviços" tab) */}
        {showServicesDirectory && (
          <section className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Serviços Especializados
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  Toque em qualquer serviço para ver os detalhes ou solicitar orçamento no WhatsApp
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className="text-xs font-bold text-blue-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Voltar ao início
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {filteredServices.map((service, idx) => {
                const srvPricing = getServicePricingInfo(service);
                const srvWa = buildServiceWhatsAppHref(service);
                return (
                  <article
                    key={service.id}
                    className="bg-white border border-slate-200/80 hover:border-slate-300 rounded-2xl overflow-hidden flex flex-col hover:shadow-md transition-all group"
                  >
                    <div
                      onClick={() => openServiceModal(service)}
                      className="aspect-[4/3] bg-slate-900 relative overflow-hidden cursor-pointer"
                    >
                      <img
                        src={
                          service.imageUrl ||
                          (idx % 2 === 0 ? serviceMaintenanceImg : serviceSmartphoneRepairImg)
                        }
                        alt={service.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="p-4 flex-1 flex flex-col">
                      <span className="text-[11px] font-semibold text-blue-600 truncate">
                        {service.category || 'Serviço'}
                      </span>
                      <h3
                        onClick={() => openServiceModal(service)}
                        className="mt-1 text-base font-bold text-slate-900 cursor-pointer group-hover:text-blue-600"
                      >
                        {service.title}
                      </h3>
                      {service.description && (
                        <p className="mt-1.5 text-xs text-slate-500 line-clamp-2 leading-relaxed">
                          {service.description}
                        </p>
                      )}
                      <p className="mt-auto pt-3 text-base font-extrabold text-slate-950 tabular-nums">
                        {srvPricing.isQuote
                          ? 'Sob consulta'
                          : `${srvPricing.prefix}${formatBRL(srvPricing.current)}`}
                      </p>
                      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openServiceModal(service)}
                          className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          Detalhes
                        </button>
                        {srvWa ? (
                          <a
                            href={srvWa}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 flex-1 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                          >
                            <MessageCircle size={14} />
                            <span>WhatsApp</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={renderWhatsAppMissingNotice}
                            className="h-9 flex-1 px-3 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <MessageCircle size={14} />
                            <span>WhatsApp</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Main Compact Modern Products Grid Directly Below Hero */}
        {showProductsSection && (
          <section
            id="catalogo-produtos"
            className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8"
          >
            {/* Compact Filter / Sort Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-200/75">
              <div className="flex items-center flex-wrap gap-2">
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                  {selectedCategory === 'all'
                    ? 'Produtos à Venda'
                    : selectedCategory === 'ofertas'
                      ? 'Ofertas e Promoções'
                      : selectedCategory === 'videos'
                        ? 'Produtos com Vídeo'
                        : selectedCategory}
                </h2>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  · {filteredProducts.length}{' '}
                  {filteredProducts.length === 1 ? 'item' : 'itens'}
                </span>
                {(selectedCategory !== 'all' || searchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('all');
                      setSearchQuery('');
                    }}
                    className="ml-1 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <ArrowUpDown size={14} className="text-slate-400 shrink-0" />
                <label htmlFor="catalog-sort" className="text-xs font-medium text-slate-500">
                  Ordenar:
                </label>
                <select
                  id="catalog-sort"
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value as SortOption)}
                  className="h-9 px-3 bg-white border border-slate-200/90 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value="featured">Destaques</option>
                  <option value="discount">Maior Desconto</option>
                  <option value="price_asc">Menor Preço</option>
                  <option value="price_desc">Maior Preço</option>
                  <option value="name_asc">Nome (A–Z)</option>
                </select>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="bg-white border border-slate-200/80 rounded-2xl p-10 text-center max-w-md mx-auto my-8">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                  <Search size={22} />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Nenhum produto encontrado
                </h3>
                <p className="text-xs text-slate-500 mt-1 mb-5">
                  Tente outra busca ou limpe o filtro atual para ver toda a vitrine.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                  }}
                  className="h-10 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Ver Todos os Produtos
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                {filteredProducts.map(product => {
                  const pricing = getPricingInfo(product);
                  const qtyInCart = getCartQuantityForProduct(product.id);
                  const productWaHref = buildProductWhatsAppHref(product);

                  return (
                    <article
                      key={product.id}
                      className="bg-white border border-slate-200/75 hover:border-slate-300 rounded-2xl overflow-hidden flex flex-col hover:-translate-y-0.5 hover:shadow-[0_10px_28px_-12px_rgba(15,23,42,0.12)] transition-all duration-200 group"
                    >
                      {/* Compact Light Photo Stage */}
                      <div
                        onClick={() => openProductModal(product)}
                        className="relative aspect-square bg-slate-50/90 overflow-hidden cursor-pointer flex items-center justify-center p-2.5 sm:p-3"
                      >
                        {product.photo ? (
                          <img
                            src={product.photo}
                            alt={product.name}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <ImageIcon size={30} className="text-slate-300" />
                        )}

                        {pricing.discountPercent > 0 ? (
                          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold tabular-nums">
                            -{pricing.discountPercent}%
                          </span>
                        ) : pricing.isPromo ? (
                          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold">
                            Oferta
                          </span>
                        ) : null}

                        {product.videoUrl && (
                          <span
                            className="absolute top-2 right-2 w-7 h-7 rounded-full bg-slate-900/75 text-white flex items-center justify-center backdrop-blur-xs"
                            title="Ver vídeo do produto"
                          >
                            <PlayCircle size={14} />
                          </span>
                        )}
                      </div>

                      {/* Lightweight Product Metadata & Single-Row Action Bar */}
                      <div className="p-2.5 sm:p-3 flex-1 flex flex-col">
                        <div
                          onClick={() => openProductModal(product)}
                          className="cursor-pointer flex-1 flex flex-col"
                        >
                          <span className="text-[11px] font-medium text-slate-400 truncate">
                            {product.category || storeDisplayName}
                          </span>

                          <h3 className="mt-0.5 text-[13px] font-semibold text-slate-900 line-clamp-2 leading-snug min-h-[2.25rem] group-hover:text-blue-600 transition-colors">
                            {product.name}
                          </h3>

                          <div className="mt-auto pt-2">
                            {pricing.originalPrice && (
                              <p className="text-[11px] text-slate-400 line-through tabular-nums leading-none mb-0.5">
                                {formatBRL(pricing.originalPrice)}
                              </p>
                            )}
                            <p className="text-[15px] sm:text-base font-extrabold text-slate-950 tabular-nums leading-tight">
                              {formatBRL(pricing.currentPrice)}
                            </p>
                          </div>
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center gap-1.5">
                          {qtyInCart > 0 ? (
                            <div className="h-9 flex-1 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between px-1">
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, -1)}
                                className="w-7 h-7 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
                                aria-label="Diminuir quantidade"
                              >
                                <Minus size={13} />
                              </button>
                              <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                                {qtyInCart}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, 1)}
                                disabled={qtyInCart >= product.quantity}
                                className="w-7 h-7 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                                aria-label="Aumentar quantidade"
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addToCart(product, 1)}
                              className="h-9 flex-1 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                            >
                              <ShoppingBag size={13} />
                              <span>Adicionar</span>
                            </button>
                          )}

                          {productWaHref ? (
                            <a
                              href={productWaHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200/70 inline-flex items-center justify-center transition-colors shrink-0"
                              title={`Chamar no WhatsApp sobre ${product.name}`}
                              aria-label={`Chamar no WhatsApp sobre ${product.name}`}
                            >
                              <MessageCircle size={15} />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={renderWhatsAppMissingNotice}
                              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                              title="WhatsApp"
                              aria-label="WhatsApp"
                            >
                              <MessageCircle size={15} />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Store Footer */}
      <footer
        className={`bg-white border-t border-slate-200 mt-8 ${
          cartTotals.totalItems > 0 ? 'pb-24 md:pb-10' : 'pb-10'
        } pt-10`}
      >
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-5 flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                {settings.logoUrl ? (
                  <img
                    src={settings.logoUrl}
                    alt={storeDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ShoppingBag size={22} style={{ color: brandAccent }} />
                )}
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">{storeDisplayName}</h3>
                {settings.storeCorporateName &&
                  settings.storeCorporateName !== storeDisplayName && (
                    <p className="text-xs text-slate-500 mt-0.5">{settings.storeCorporateName}</p>
                  )}
                <p className="text-xs text-slate-500 mt-2 leading-relaxed max-w-sm">
                  Vitrine oficial de produtos e serviços. Faça seu pedido direto pela sacola ou solicite orçamento pelo WhatsApp.
                </p>
              </div>
            </div>

            <div className="md:col-span-4 space-y-2.5 text-xs text-slate-600">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                Informações da Loja
              </h4>
              {settings.storePhone && (
                <div className="flex items-center gap-2">
                  <Phone size={14} className="text-emerald-600 shrink-0" />
                  <span className="font-medium">{settings.storePhone}</span>
                </div>
              )}
              {(settings.storeAddress || storeLocation) && (
                <div className="flex items-start gap-2">
                  <MapPin size={14} className="text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    {[settings.storeAddress, storeLocation].filter(Boolean).join(' • ')}
                  </span>
                </div>
              )}
            </div>

            <div className="md:col-span-3 flex flex-col gap-2.5">
              {generalWhatsAppHref && (
                <a
                  href={generalWhatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle size={16} />
                  <span>Atendimento via WhatsApp</span>
                </a>
              )}
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              © {new Date().getFullYear()} {storeDisplayName}. Todos os direitos reservados.
            </span>
            <span>Preços e disponibilidade sujeitos a alteração de estoque.</span>
          </div>
        </div>
      </footer>

      {/* Mobile Floating Sacola Bar */}
      {cartTotals.totalItems > 0 && !selectedProduct && !selectedService && !isCartOpen && (
        <div className="md:hidden fixed bottom-3 left-3 right-3 z-30">
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="w-full h-14 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white shadow-xl shadow-slate-900/25 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-xs tabular-nums"
                style={{ backgroundColor: brandAccent }}
              >
                {cartTotals.totalItems}
              </div>
              <div className="text-left">
                <p className="text-xs font-bold leading-tight">Ver minha sacola</p>
                <p className="text-[11px] text-slate-300 tabular-nums">
                  Total: {formatBRL(cartTotals.totalCurrent)}
                </p>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5">
              <MessageCircle size={14} />
              <span>Finalizar</span>
            </span>
          </button>
        </div>
      )}

      {/* Service Detail Modal */}
      {selectedService && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-6"
          onClick={() => setSelectedService(null)}
        >
          <div
            className="bg-white w-full md:max-w-4xl h-[90dvh] md:h-auto md:max-h-[90vh] rounded-t-3xl md:rounded-3xl shadow-2xl overflow-hidden flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 h-14 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
              <span className="text-xs font-bold text-blue-600 uppercase tracking-wider truncate">
                {selectedService.category || 'Serviço Especializado'}
              </span>
              <button
                type="button"
                onClick={() => setSelectedService(null)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Fechar serviço"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                <div className="md:col-span-7 space-y-3">
                  <div className="relative aspect-[16/10] w-full bg-slate-900 rounded-2xl overflow-hidden border border-slate-200">
                    <img
                      src={
                        selectedServicePhotos[activeServiceMediaIndex] ||
                        serviceSmartphoneRepairImg
                      }
                      alt={selectedService.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {selectedServicePhotos.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {selectedServicePhotos.map((src, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActiveServiceMediaIndex(idx)}
                          className={`w-20 h-14 rounded-xl border-2 overflow-hidden shrink-0 cursor-pointer ${
                            activeServiceMediaIndex === idx
                              ? 'border-blue-600'
                              : 'border-slate-200 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={src} alt="" className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="md:col-span-5 flex flex-col">
                  {(() => {
                    const sp = getServicePricingInfo(selectedService);
                    const waHref = buildServiceWhatsAppHref(selectedService);
                    return (
                      <>
                        {selectedService.turnaroundTime && (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-3 py-1 rounded-md self-start">
                            <Clock size={13} />
                            <span>{selectedService.turnaroundTime}</span>
                          </div>
                        )}
                        <h2 className="mt-3 text-xl sm:text-2xl font-extrabold text-slate-900 leading-tight">
                          {selectedService.title}
                        </h2>

                        <div className="mt-4 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
                          {sp.original && (
                            <p className="text-xs text-slate-400 line-through tabular-nums">
                              De {formatBRL(sp.original)}
                            </p>
                          )}
                          <p className="text-2xl font-extrabold text-slate-950 tabular-nums">
                            {sp.isQuote ? 'Orçamento Sob Consulta' : `${sp.prefix}${formatBRL(sp.current)}`}
                          </p>
                        </div>

                        <div className="hidden md:block mt-5">
                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-12 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                            >
                              <MessageCircle size={18} />
                              <span>Solicitar Orçamento no WhatsApp</span>
                              <ExternalLink size={14} />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={renderWhatsAppMissingNotice}
                              className="h-12 w-full rounded-xl bg-slate-100 text-slate-600 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <MessageCircle size={18} />
                              <span>Solicitar Orçamento no WhatsApp</span>
                            </button>
                          )}
                        </div>

                        <div className="mt-5 pt-5 border-t border-slate-100">
                          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                            Detalhes do Serviço
                          </h3>
                          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                            {selectedService.description ||
                              'Atendimento técnico realizado pela equipe da loja com transparência, avaliação rápida e garantia.'}
                          </p>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>

            <div className="md:hidden p-3.5 bg-white border-t border-slate-200 shrink-0">
              {(() => {
                const waHref = buildServiceWhatsAppHref(selectedService);
                return waHref ? (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-12 w-full rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
                  >
                    <MessageCircle size={17} />
                    <span>Solicitar Orçamento no WhatsApp</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={renderWhatsAppMissingNotice}
                    className="h-12 w-full rounded-xl bg-slate-100 text-slate-600 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MessageCircle size={17} />
                    <span>Solicitar Orçamento no WhatsApp</span>
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Modal */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-6"
          onClick={() => setSelectedProduct(null)}
        >
          <div
            className="bg-white w-full md:max-w-4xl h-[92dvh] md:h-auto md:max-h-[90vh] rounded-t-3xl md:rounded-3xl shadow-2xl overflow-hidden flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 h-14 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
              <div className="min-w-0 flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500 truncate">
                  {selectedProduct.category || storeDisplayName}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleShare(selectedProduct)}
                  className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 size={14} />
                  <span className="hidden sm:inline">Compartilhar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedProduct(null)}
                  className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                  aria-label="Fechar detalhes"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                <div className="md:col-span-7 space-y-3">
                  {selectedProduct.videoUrl && (
                    <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
                      <button
                        type="button"
                        onClick={() => setModalViewTab('photos')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          modalViewTab === 'photos'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Fotos ({Math.max(1, selectedProductPhotos.length)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalViewTab('video')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          modalViewTab === 'video'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <PlayCircle size={14} />
                        <span>Vídeo</span>
                      </button>
                    </div>
                  )}

                  {modalViewTab === 'video' && selectedProduct.videoUrl ? (
                    <div className="aspect-video w-full bg-slate-950 rounded-2xl overflow-hidden border border-slate-200">
                      <iframe
                        src={getEmbedUrl(selectedProduct.videoUrl)}
                        title={selectedProduct.name}
                        className="w-full h-full"
                        allow="autoplay; encrypted-media; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  ) : (
                    <>
                      <div className="relative aspect-[4/3] w-full bg-slate-50 rounded-2xl border border-slate-200/80 overflow-hidden flex items-center justify-center p-4">
                        {selectedProductPhotos.length > 0 ? (
                          <img
                            src={
                              selectedProductPhotos[activeMediaIndex] || selectedProductPhotos[0]
                            }
                            alt={selectedProduct.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ImageIcon size={48} className="text-slate-300" />
                        )}

                        {selectedProductPhotos.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveMediaIndex(prev =>
                                  prev === 0 ? selectedProductPhotos.length - 1 : prev - 1
                                )
                              }
                              className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 cursor-pointer"
                              aria-label="Foto anterior"
                            >
                              <ChevronLeft size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveMediaIndex(prev =>
                                  prev === selectedProductPhotos.length - 1 ? 0 : prev + 1
                                )
                              }
                              className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 cursor-pointer"
                              aria-label="Próxima foto"
                            >
                              <ChevronRight size={18} />
                            </button>
                          </>
                        )}
                      </div>

                      {selectedProductPhotos.length > 1 && (
                        <div className="flex items-center gap-2 overflow-x-auto pb-1">
                          {selectedProductPhotos.map((src, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setActiveMediaIndex(idx)}
                              className={`w-16 h-16 rounded-xl border-2 overflow-hidden shrink-0 bg-slate-50 p-1 cursor-pointer transition-all ${
                                activeMediaIndex === idx
                                  ? 'border-blue-600 shadow-xs'
                                  : 'border-slate-200 opacity-70 hover:opacity-100'
                              }`}
                            >
                              <img src={src} alt="" className="w-full h-full object-contain" />
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="md:col-span-5 flex flex-col">
                  {(() => {
                    const pricing = getPricingInfo(selectedProduct);
                    const waHref = buildProductWhatsAppHref(selectedProduct, modalQty);
                    return (
                      <>
                        <div className="flex items-center gap-2 flex-wrap">
                          {pricing.discountPercent > 0 && (
                            <span className="px-2.5 py-1 rounded-md bg-rose-600 text-white text-xs font-extrabold tabular-nums">
                              -{pricing.discountPercent}% OFF
                            </span>
                          )}
                          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
                            {selectedProduct.quantity} em estoque
                          </span>
                        </div>

                        <h2 className="mt-3 text-xl sm:text-2xl font-extrabold text-slate-900 leading-tight">
                          {selectedProduct.name}
                        </h2>

                        <div className="mt-4 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
                          {pricing.originalPrice && (
                            <p className="text-xs text-slate-400 line-through tabular-nums">
                              De {formatBRL(pricing.originalPrice)}
                            </p>
                          )}
                          <p className="text-2xl sm:text-3xl font-extrabold text-slate-950 tabular-nums mt-0.5">
                            {formatBRL(pricing.currentPrice)}
                          </p>
                          {pricing.savingsAmount > 0 && (
                            <p className="text-xs font-bold text-emerald-700 mt-1">
                              Você economiza {formatBRL(pricing.savingsAmount)} nesta oferta
                            </p>
                          )}
                        </div>

                        <div className="mt-4 flex items-center justify-between gap-4">
                          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Quantidade
                          </span>
                          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200">
                            <button
                              type="button"
                              onClick={() => setModalQty(q => Math.max(1, q - 1))}
                              className="w-9 h-9 rounded-lg bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer"
                              aria-label="Diminuir"
                            >
                              <Minus size={15} />
                            </button>
                            <span className="w-8 text-center text-sm font-extrabold tabular-nums">
                              {modalQty}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setModalQty(q => Math.min(selectedProduct.quantity, q + 1))
                              }
                              disabled={modalQty >= selectedProduct.quantity}
                              className="w-9 h-9 rounded-lg bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 flex items-center justify-center cursor-pointer"
                              aria-label="Aumentar"
                            >
                              <Plus size={15} />
                            </button>
                          </div>
                        </div>

                        <div className="hidden md:flex flex-col gap-2.5 mt-5">
                          <button
                            type="button"
                            onClick={() => {
                              addToCart(selectedProduct, modalQty);
                              setSelectedProduct(null);
                              setIsCartOpen(true);
                            }}
                            className="h-12 w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            <ShoppingBag size={17} />
                            <span>
                              Adicionar à Sacola • {formatBRL(pricing.currentPrice * modalQty)}
                            </span>
                          </button>

                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-12 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                            >
                              <MessageCircle size={18} />
                              <span>Comprar Agora no WhatsApp</span>
                              <ExternalLink size={14} />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={renderWhatsAppMissingNotice}
                              className="h-12 w-full rounded-xl bg-slate-100 text-slate-600 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <MessageCircle size={18} />
                              <span>Comprar Agora no WhatsApp</span>
                            </button>
                          )}
                        </div>

                        <div className="mt-5 pt-5 border-t border-slate-100">
                          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                            Descrição do Produto
                          </h3>
                          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                            {selectedProduct.description ||
                              'Produto disponível para pronta entrega ou retirada na loja. Clique em WhatsApp para tirar dúvidas técnicas ou solicitar fotos adicionais.'}
                          </p>
                          {selectedProduct.barcode && (
                            <p className="mt-3 text-[11px] font-mono text-slate-400">
                              Código: {selectedProduct.barcode}
                            </p>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>

            <div className="md:hidden p-3.5 bg-white border-t border-slate-200 grid grid-cols-2 gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  addToCart(selectedProduct, modalQty);
                  setSelectedProduct(null);
                  setIsCartOpen(true);
                }}
                className="h-12 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ShoppingBag size={16} />
                <span>Adicionar</span>
              </button>
              {(() => {
                const waHref = buildProductWhatsAppHref(selectedProduct, modalQty);
                return waHref ? (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-12 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle size={16} />
                    <span>WhatsApp</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={renderWhatsAppMissingNotice}
                    className="h-12 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageCircle size={16} />
                    <span>WhatsApp</span>
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Shopping Bag / Sacola Drawer */}
      {isCartOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex justify-end"
          onClick={() => setIsCartOpen(false)}
        >
          <aside
            className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 h-16 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <ShoppingBag size={20} style={{ color: brandAccent }} />
                <h2 className="text-base font-extrabold text-slate-900">
                  Minha Sacola ({cartTotals.totalItems})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Fechar sacola"
              >
                <X size={18} />
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-4">
                  <Package size={28} />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">Sua sacola está vazia</h3>
                <p className="text-xs text-slate-500 mt-1.5 max-w-xs">
                  Adicione produtos do catálogo para montar seu pedido e enviar direto para o WhatsApp da loja.
                </p>
                <button
                  type="button"
                  onClick={() => setIsCartOpen(false)}
                  className="mt-6 h-11 px-6 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  Explorar Produtos
                </button>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {cart.map(({ product, quantity }) => {
                    const pricing = getPricingInfo(product);
                    return (
                      <div
                        key={product.id}
                        className="flex gap-3 p-3 rounded-2xl border border-slate-200/80 bg-slate-50/60"
                      >
                        <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center p-1">
                          {product.photo ? (
                            <img
                              src={product.photo}
                              alt={product.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon size={20} className="text-slate-300" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 flex flex-col justify-between">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-2">
                              {product.name}
                            </h4>
                            <button
                              type="button"
                              onClick={() => removeFromCart(product.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                              aria-label="Remover item"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-2">
                            <div>
                              <span className="text-sm font-extrabold text-slate-950 tabular-nums">
                                {formatBRL(pricing.currentPrice * quantity)}
                              </span>
                              {quantity > 1 && (
                                <span className="block text-[10px] text-slate-500 tabular-nums">
                                  {formatBRL(pricing.currentPrice)} cada
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-0.5">
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, -1)}
                                className="w-7 h-7 rounded flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                                aria-label="Diminuir"
                              >
                                <Minus size={13} />
                              </button>
                              <span className="w-6 text-center text-xs font-extrabold tabular-nums">
                                {quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, 1)}
                                disabled={quantity >= product.quantity}
                                className="w-7 h-7 rounded flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                aria-label="Aumentar"
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Dados para o Pedido
                    </h4>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDeliveryMethod('entrega')}
                        className={`h-10 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          deliveryMethod === 'entrega'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Quero Entrega
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeliveryMethod('retirada')}
                        className={`h-10 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          deliveryMethod === 'retirada'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Retirar na Loja
                      </button>
                    </div>

                    <input
                      type="text"
                      value={customerName}
                      onChange={e => setCustomerName(e.target.value)}
                      placeholder="Seu nome (opcional)"
                      className="w-full h-10 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:border-blue-500"
                    />

                    <input
                      type="text"
                      value={orderNotes}
                      onChange={e => setOrderNotes(e.target.value)}
                      placeholder="Observação, bairro ou forma de pagamento (opcional)"
                      className="w-full h-10 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="p-5 border-t border-slate-200 bg-white space-y-3 shrink-0">
                  {cartTotals.totalSavings > 0 && (
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
                      <span>Descontos aplicados</span>
                      <span className="tabular-nums">-{formatBRL(cartTotals.totalSavings)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-600">Total do Pedido</span>
                    <span className="text-xl font-extrabold text-slate-950 tabular-nums">
                      {formatBRL(cartTotals.totalCurrent)}
                    </span>
                  </div>

                  {cartWhatsAppHref ? (
                    <a
                      href={cartWhatsAppHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-12 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                    >
                      <MessageCircle size={18} />
                      <span>Enviar Pedido no WhatsApp</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={renderWhatsAppMissingNotice}
                      className="h-12 w-full rounded-xl bg-slate-100 text-slate-600 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <MessageCircle size={18} />
                      <span>Enviar Pedido no WhatsApp</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* In-Page Toast */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2 border border-slate-700 max-w-[90vw]">
          <Check size={15} className="text-emerald-400 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

export default CustomerCatalog;
