import { CatalogService } from '../types';

import trocaTelasImg from '../src/assets/images/service_troca_telas_1797449489723.jpg';
import trocaBateriaImg from '../src/assets/images/service_troca_bateria_1797449490673.jpg';
import trocaConectoresImg from '../src/assets/images/service_troca_conectores_1797449490424.jpg';
import limpezaVirusImg from '../src/assets/images/service_limpeza_virus_1797449490782.jpg';

export const DEFAULT_CATALOG_SERVICES: CatalogService[] = [
  {
    id: 'srv_default_troca_telas',
    title: 'Troca de Telas',
    category: 'Assistência Técnica',
    description:
      'Substituição de telas OLED, AMOLED e LCD com peças selecionadas, alinhamento preciso, vedação e testes completos de toque, cores e sensores.',
    priceDisplayMode: 'quote',
    turnaroundTime: 'Pronto no mesmo dia · Garantia de 90 dias',
    imageUrl: trocaTelasImg,
    additionalImages: [],
    isHeroFeatured: true,
    isActive: true
  },
  {
    id: 'srv_default_troca_bateria',
    title: 'Troca de Bateria',
    category: 'Assistência Técnica',
    description:
      'Substituição de bateria viciada, estufada ou com baixa autonomia por componente de alta durabilidade com calibração e teste de carregamento.',
    priceDisplayMode: 'quote',
    turnaroundTime: 'Instalação rápida · Saúde 100%',
    imageUrl: trocaBateriaImg,
    additionalImages: [],
    isHeroFeatured: false,
    isActive: true
  },
  {
    id: 'srv_default_troca_conectores',
    title: 'Troca de Conectores',
    category: 'Microsoldagem & Reparo',
    description:
      'Substituição e recuperação de conector de carga USB-C, Lightning ou Micro-USB com microsoldagem de precisão para carregamento turbo e dados.',
    priceDisplayMode: 'quote',
    turnaroundTime: 'Reparo de precisão · Teste de carga',
    imageUrl: trocaConectoresImg,
    additionalImages: [],
    isHeroFeatured: false,
    isActive: true
  },
  {
    id: 'srv_default_limpeza_virus',
    title: 'Limpeza de Vírus',
    category: 'Software & Otimização',
    description:
      'Remoção completa de vírus, malwares, anúncios indesejados e lentidão em celulares, notebooks e computadores sem apagar seus arquivos importantes.',
    priceDisplayMode: 'quote',
    turnaroundTime: 'Atendimento ágil · Sistema seguro',
    imageUrl: limpezaVirusImg,
    additionalImages: [],
    isHeroFeatured: false,
    isActive: true
  }
];

const DEFAULT_SERVICE_IMAGES: Record<string, string> = {
  srv_default_troca_telas: trocaTelasImg,
  srv_default_troca_bateria: trocaBateriaImg,
  srv_default_troca_conectores: trocaConectoresImg,
  srv_default_limpeza_virus: limpezaVirusImg
};

export function resolveCatalogServices(savedServices?: CatalogService[] | null): CatalogService[] {
  if (!savedServices) {
    return DEFAULT_CATALOG_SERVICES;
  }
  return savedServices.map(service => {
    const defaultImg = DEFAULT_SERVICE_IMAGES[service.id];
    if (!defaultImg) return service;
    const isBundledAssetRef =
      !service.imageUrl ||
      service.imageUrl.includes('/src/assets/images/service_') ||
      service.imageUrl.includes('/assets/service_');
    return isBundledAssetRef ? { ...service, imageUrl: defaultImg } : service;
  });
}

