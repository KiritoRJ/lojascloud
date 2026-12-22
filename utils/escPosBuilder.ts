import { AppSettings, DeviceDiagnosticResults, ServiceOrder } from '../types';
import { formatCurrency, formatDateTime, getProductEffectivePrice } from '../utils';
import { formatBrazilianPhoneMask, SaleReceiptPayload } from './saleReceiptGenerator';

export type ThermalEncoding = 'cp850' | 'wpc1252' | 'ascii';
export type ThermalConnectionMode =
  | 'auto'
  | 'android_bt'
  | 'flutter_bt'
  | 'web_bluetooth'
  | 'web_serial'
  | 'browser_print';

export type SaleEscPosMode = 'full' | 'payment' | 'summary';

export interface ThermalPrinterConfig {
  model: string;
  deviceName: string;
  firmwareVersion: string;
  serialNumber: string;
  paperWidthMm: 58 | 80;
  printableWidthDots: number;
  columns: number;
  encoding: ThermalEncoding;
  baudRate: 9600 | 19200 | 38400 | 115200;
  chunkSize: number;
  chunkDelayMs: number;
  feedLinesAfter: number;
  printQrCode: boolean;
  printSignature: boolean;
  printChecklist: boolean;
  printDiagnostics: boolean;
  printWarranty: boolean;
  autoFallbackToBrowser: boolean;
  preferredMode: ThermalConnectionMode;
  defaultPrinterName?: string;
  defaultPrinterAddress?: string;
  defaultPrinterTransport?: 'android_bt' | 'flutter_bt' | 'web_bluetooth' | 'web_serial';
  lastDeviceName?: string;
  lastDeviceAddress?: string;
}

export const DEFAULT_THERMAL_PRINTER_CONFIG: ThermalPrinterConfig = {
  model: 'MPT-11 Mini Printer',
  deviceName: 'MPT-11_3086',
  firmwareVersion: '6020',
  serialNumber: '26L7060598',
  paperWidthMm: 58,
  printableWidthDots: 384, // 48mm úteis em bobina de 58mm @ 203 dpi
  columns: 32,             // Font A (12x24) => 384 / 12 = 32 colunas
  encoding: 'cp850',       // Padrão nativo da família MPT-11 / MPT-II / MPT-2-GZP
  baudRate: 9600,          // Padrão serial/BT SPP
  chunkSize: 64,           // Seguro para o buffer BLE/SPP
  chunkDelayMs: 20,        // Pausa curta entre pacotes para evitar perda de caracteres
  feedLinesAfter: 4,       // Avanço suficiente para destacar o cupom no serrilhado
  printQrCode: true,
  printSignature: true,
  printChecklist: true,
  printDiagnostics: true,
  printWarranty: true,
  autoFallbackToBrowser: true,
  preferredMode: 'auto',
};

const COMMON_DEFECTS_SET = new Set([
  'não liga',
  'tela quebrada',
  'bateria viciada',
  'conector de carga',
  'câmera com defeito',
  'botões falhando',
  'som baixo/mudo',
  'sinal de rede',
  'wi-fi não conecta',
  'software/travando',
  'oxidação/molhou',
  'vidro traseiro',
]);

// Mapa CP850 (ESC t 2) para caracteres em Português e símbolos úteis
const CP850_MAP: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87,
  'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f,
  'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97,
  'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, 'ø': 0x9b, '£': 0x9c, 'Ø': 0x9d, '×': 0x9e, 'ƒ': 0x9f,
  'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7,
  '¿': 0xa8, '®': 0xa9, '¬': 0xaa, '½': 0xab, '¼': 0xac, '¡': 0xad, '«': 0xae, '»': 0xaf,
  'Á': 0xb5, 'Â': 0xb6, 'À': 0xb7, '©': 0xb8, '¢': 0xbd, '¥': 0xbe,
  'ã': 0xc6, 'Ã': 0xc7, '¤': 0xcf, 'ð': 0xd0, 'Ð': 0xd1, 'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4,
  'Í': 0xd6, 'Î': 0xd7, 'Ï': 0xd8, 'Ì': 0xde,
  'Ó': 0xe0, 'ß': 0xe1, 'Ô': 0xe2, 'Ò': 0xe3, 'õ': 0xe4, 'Õ': 0xe5, 'µ': 0xe6,
  'Ú': 0xe9, 'Û': 0xea, 'Ù': 0xeb, 'ý': 0xec, 'Ý': 0xed, '°': 0xf8, '·': 0xfa, '²': 0xfd,
  '€': 0x45, '•': 0x2a, '●': 0x2a, '–': 0x2d, '—': 0x2d, '“': 0x22, '”': 0x22, '‘': 0x27, '’': 0x27, '…': 0x2e,
};

// Mapa Windows-1252 (ESC t 16)
const WPC1252_MAP: Record<string, number> = {
  '€': 0x80, '•': 0x95, '●': 0x95, '–': 0x96, '—': 0x97,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '…': 0x2e,
  '¡': 0xa1, '¢': 0xa2, '£': 0xa3, '©': 0xa9, 'ª': 0xaa, '«': 0xab, '®': 0xae, '°': 0xb0,
  '²': 0xb2, '³': 0xb3, '·': 0xb7, 'º': 0xba, '»': 0xbb, '¼': 0xbc, '½': 0xbd, '¿': 0xbf,
  'À': 0xc0, 'Á': 0xc1, 'Â': 0xc2, 'Ã': 0xc3, 'Ä': 0xc4, 'Å': 0xc5, 'Æ': 0xc6, 'Ç': 0xc7,
  'È': 0xc8, 'É': 0xc9, 'Ê': 0xca, 'Ë': 0xcb, 'Ì': 0xcc, 'Í': 0xcd, 'Î': 0xce, 'Ï': 0xcf,
  'Ð': 0xd0, 'Ñ': 0xd1, 'Ò': 0xd2, 'Ó': 0xd3, 'Ô': 0xd4, 'Õ': 0xd5, 'Ö': 0xd6, '×': 0xd7,
  'Ø': 0xd8, 'Ù': 0xd9, 'Ú': 0xda, 'Û': 0xdb, 'Ü': 0xdc, 'Ý': 0xdd, 'ß': 0xdf,
  'à': 0xe0, 'á': 0xe1, 'â': 0xe2, 'ã': 0xe3, 'ä': 0xe4, 'å': 0xe5, 'æ': 0xe6, 'ç': 0xe7,
  'è': 0xe8, 'é': 0xe9, 'ê': 0xea, 'ë': 0xeb, 'ì': 0xec, 'í': 0xed, 'î': 0xee, 'ï': 0xef,
  'ð': 0xf0, 'ñ': 0xf1, 'ò': 0xf2, 'ó': 0xf3, 'ô': 0xf4, 'õ': 0xf5, 'ö': 0xf6,
  'ø': 0xf8, 'ù': 0xf9, 'ú': 0xfa, 'û': 0xfb, 'ü': 0xfc, 'ý': 0xfd, 'ÿ': 0xff,
};

export function stripToAscii(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[•●▪▸]/g, '*')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/[ª]/g, 'a')
    .replace(/[º°]/g, 'o')
    .replace(/[^\x20-\x7e\n]/g, ' ');
}

export function encodeEscPosText(text: string, encoding: ThermalEncoding): number[] {
  const input = String(text || '');
  if (encoding === 'ascii') {
    const safe = stripToAscii(input);
    const out: number[] = [];
    for (let i = 0; i < safe.length; i++) {
      out.push(safe.charCodeAt(i));
    }
    return out;
  }

  const map = encoding === 'wpc1252' ? WPC1252_MAP : CP850_MAP;
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      out.push(code);
    } else if (code === 0x0a) {
      out.push(0x0a);
    } else if (map[ch] !== undefined) {
      out.push(map[ch]);
    } else {
      const fallback = stripToAscii(ch);
      for (let j = 0; j < fallback.length; j++) {
        out.push(fallback.charCodeAt(j));
      }
    }
  }
  return out;
}

class EscPosBuffer {
  private bytes: number[] = [];
  private encoding: ThermalEncoding;
  private columns: number;

  constructor(encoding: ThermalEncoding, columns: number) {
    this.encoding = encoding;
    this.columns = columns;
  }

  raw(...values: number[]): this {
    this.bytes.push(...values);
    return this;
  }

  rawBytes(arr: Uint8Array | number[]): this {
    for (let i = 0; i < arr.length; i++) {
      this.bytes.push(arr[i]);
    }
    return this;
  }

  init(): this {
    // ESC @ - Reset da impressora
    this.raw(0x1b, 0x40);
    // Garante espaçamento de linha compacto e nítido (ESC 3 26 dots ~ 3.25mm)
    this.raw(0x1b, 0x33, 26);
    // Seleciona fonte A (12x24 -> 32 colunas em 58mm)
    this.raw(0x1b, 0x4d, 0x00);
    // Seleciona tabela de caracteres compatível com MPT-2-GZP v6020
    if (this.encoding === 'cp850') {
      this.raw(0x1b, 0x74, 0x02);
    } else if (this.encoding === 'wpc1252') {
      this.raw(0x1b, 0x74, 0x10);
    } else {
      this.raw(0x1b, 0x74, 0x00);
    }
    return this;
  }

  align(mode: 'left' | 'center' | 'right'): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    return this.raw(0x1b, 0x61, n);
  }

  bold(on: boolean): this {
    return this.raw(0x1b, 0x45, on ? 1 : 0);
  }

  invert(on: boolean): this {
    return this.raw(0x1d, 0x42, on ? 1 : 0);
  }

  size(widthMult: 1 | 2 = 1, heightMult: 1 | 2 = 1): this {
    const n = ((widthMult - 1) << 4) | (heightMult - 1);
    return this.raw(0x1d, 0x21, n);
  }

  font(which: 'A' | 'B'): this {
    return this.raw(0x1b, 0x4d, which === 'B' ? 1 : 0);
  }

  text(str: string): this {
    this.bytes.push(...encodeEscPosText(str, this.encoding));
    return this;
  }

  line(str = ''): this {
    if (str) {
      this.text(str);
    }
    return this.raw(0x0a);
  }

  wrapped(str: string, maxCols = this.columns, prefix = ''): this {
    const lines = wrapText(str, maxCols, prefix);
    for (const l of lines) {
      this.line(l);
    }
    return this;
  }

  pair(left: string, right: string, maxCols = this.columns): this {
    this.line(formatPair(left, right, maxCols));
    return this;
  }

  hr(char = '-', maxCols = this.columns): this {
    return this.line(char.repeat(maxCols));
  }

  feed(lines = 1): this {
    if (lines <= 0) return this;
    return this.raw(0x1b, 0x64, Math.min(255, Math.max(1, Math.round(lines))));
  }

  raster(rasterBytes: Uint8Array | null): this {
    if (!rasterBytes || rasterBytes.length === 0) return this;
    this.align('center');
    this.rawBytes(rasterBytes);
    this.raw(0x0a);
    this.align('left');
    return this;
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

export function wrapText(text: string, maxCols = 32, prefix = ''): string[] {
  const clean = String(text || '').replace(/\r/g, '');
  const paragraphs = clean.split('\n');
  const result: string[] = [];
  const effectiveMax = Math.max(8, maxCols - prefix.length);

  for (const rawPara of paragraphs) {
    const para = rawPara.trim();
    if (!para) {
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';

    for (const word of words) {
      if (word.length > effectiveMax) {
        if (current) {
          result.push(prefix + current);
          current = '';
        }
        let idx = 0;
        while (idx < word.length) {
          result.push(prefix + word.slice(idx, idx + effectiveMax));
          idx += effectiveMax;
        }
        continue;
      }
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= effectiveMax) {
        current += ' ' + word;
      } else {
        result.push(prefix + current);
        current = word;
      }
    }
    if (current) {
      result.push(prefix + current);
    }
  }

  return result;
}

export function formatPair(left: string, right: string, maxCols = 32): string {
  const l = String(left || '').replace(/\s+/g, ' ').trim();
  const r = String(right || '').replace(/\s+/g, ' ').trim();
  if (!r) return l.slice(0, maxCols);
  if (l.length + r.length + 1 <= maxCols) {
    return l + ' '.repeat(maxCols - l.length - r.length) + r;
  }
  const availableLeft = Math.max(1, maxCols - r.length - 1);
  return l.slice(0, availableLeft) + ' ' + r.slice(0, maxCols);
}

/**
 * Converte um DataURL (QR Code ou assinatura) para comando raster GS v 0
 * monocromático 1-bit — método mais confiável no firmware 6020 da MPT-2-GZP.
 */
export async function imageDataUrlToEscPosRaster(
  dataUrl: string,
  maxWidthDots = 384,
  targetWidthDots = 192,
  threshold = 180
): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !dataUrl) {
    return null;
  }

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), 3500);
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const safeMax = Math.max(64, Math.min(maxWidthDots, targetWidthDots));
        const scale = Math.min(1, safeMax / Math.max(1, img.width));
        let drawW = Math.max(8, Math.round(img.width * scale));
        let drawH = Math.max(8, Math.round(img.height * scale));
        // Largura precisa ser múltiplo de 8 bits para GS v 0
        drawW = Math.max(8, Math.floor(drawW / 8) * 8);
        if (drawH > 260) {
          const hScale = 260 / drawH;
          drawH = 260;
          drawW = Math.max(8, Math.floor((drawW * hScale) / 8) * 8);
        }

        const canvas = document.createElement('canvas');
        canvas.width = drawW;
        canvas.height = drawH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        // Fundo branco puro para transparências (assinaturas PNG)
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, drawW, drawH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, drawW, drawH);

        const imgData = ctx.getImageData(0, 0, drawW, drawH).data;
        const widthBytes = drawW / 8;
        const payload = new Uint8Array(8 + widthBytes * drawH);

        // Cabeçalho GS v 0 m xL xH yL yH
        payload[0] = 0x1d;
        payload[1] = 0x76;
        payload[2] = 0x30;
        payload[3] = 0x00; // Modo normal (1x)
        payload[4] = widthBytes & 0xff;
        payload[5] = (widthBytes >> 8) & 0xff;
        payload[6] = drawH & 0xff;
        payload[7] = (drawH >> 8) & 0xff;

        let offset = 8;
        for (let y = 0; y < drawH; y++) {
          for (let xb = 0; xb < widthBytes; xb++) {
            let byteVal = 0;
            for (let bit = 0; bit < 8; bit++) {
              const x = xb * 8 + bit;
              const idx = (y * drawW + x) * 4;
              const r = imgData[idx];
              const g = imgData[idx + 1];
              const b = imgData[idx + 2];
              const a = imgData[idx + 3];
              const luminance = a < 128 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
              if (luminance < threshold) {
                byteVal |= 1 << (7 - bit);
              }
            }
            payload[offset++] = byteVal;
          }
        }
        resolve(payload);
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };

    img.src = dataUrl;
  });
}

function getCleanChecklist(order: ServiceOrder): string[] {
  return (order.checklist || []).filter((c) => {
    if (typeof c !== 'string') return false;
    const trimmed = c.trim();
    if (!trimmed || trimmed.startsWith('__DIAG_JSON__:') || trimmed.startsWith('🔍 [TESTE]')) return false;
    if (/^[📱✌️🎤🔊📞📶👁️🔐]/u.test(trimmed)) return false;
    return COMMON_DEFECTS_SET.has(trimmed.toLowerCase());
  });
}

function extractOrderDiagnostics(order: ServiceOrder): DeviceDiagnosticResults | null {
  if (order.diagnosticTests) return order.diagnosticTests;
  if (Array.isArray(order.checklist)) {
    for (const item of order.checklist) {
      if (typeof item === 'string' && item.startsWith('__DIAG_JSON__:')) {
        try {
          return JSON.parse(item.substring(14));
        } catch {
          // ignore
        }
      }
    }
  }
  try {
    const token = order.trackingToken || order.id;
    const cached = localStorage.getItem(`os_diag_${token}`) || localStorage.getItem(`os_diag_${order.id}`);
    if (cached) return JSON.parse(cached);
  } catch {
    // ignore
  }
  return null;
}

function sanitizeWarrantyText(raw?: string): string {
  return String(raw || '')
    .replace(/\[\/?(B|C|J|COLOR.*?|U)\]/g, '')
    .replace(/\r/g, '')
    .trim();
}

export async function buildServiceOrderEscPos(
  order: ServiceOrder,
  settings: AppSettings,
  config: ThermalPrinterConfig,
  currentUserName?: string,
  qrCodeDataUrl?: string | null
): Promise<Uint8Array> {
  const cols = config.paperWidthMm === 80 ? 48 : 32;
  const maxDots = config.paperWidthMm === 80 ? 576 : config.printableWidthDots || 384;
  const b = new EscPosBuffer(config.encoding, cols);

  b.init();

  // === CABEÇALHO DA LOJA ===
  b.align('center');
  b.bold(true).size(1, 2);
  b.wrapped((settings.storeName || 'ASSISTENCIA TECNICA').toUpperCase(), cols);
  b.size(1, 1).bold(false);

  if (settings.storeCnpj) {
    b.wrapped(`CNPJ: ${settings.storeCnpj}`, cols);
  }
  if (settings.storeStateRegistration) {
    b.wrapped(`IE: ${settings.storeStateRegistration}`, cols);
  }
  if (settings.storeAddress) {
    b.wrapped(settings.storeAddress, cols);
  }
  if (settings.storePhone) {
    b.bold(true).wrapped(`TEL: ${settings.storePhone}`, cols).bold(false);
  }

  // === TÍTULO DO DOCUMENTO ===
  b.hr('=');
  b.bold(true).line('ORDEM DE SERVICO').bold(false);
  const statusUpper = String(order.status || 'Recebido').toUpperCase();
  const docLabel =
    order.status === 'Pendente' || order.status === 'Recebido'
      ? 'COMPROVANTE DE ENTRADA'
      : order.status === 'Concluído' || order.status === 'Entregue'
      ? 'COMPROVANTE DE ENTREGA'
      : `STATUS: ${statusUpper}`;
  b.line(docLabel);
  b.line('DOCUMENTO NAO FISCAL');
  b.hr('=');

  // === PROTOCOLO & ATENDENTE ===
  b.align('left');
  b.bold(true).pair('O.S. / PROTOCOLO:', `#${order.id}`).bold(false);
  if (currentUserName) {
    b.pair('ATENDENTE:', currentUserName.toUpperCase());
  }
  b.hr('-');

  // === CLIENTE ===
  b.bold(true).line('CLIENTE:').bold(false);
  b.bold(true).wrapped(order.customerName || 'Consumidor', cols).bold(false);
  b.line(`TEL: ${order.phoneNumber || 'Nao informado'}`);
  if (order.address) {
    b.wrapped(`END: ${order.address}`, cols);
  }
  b.hr('-');

  // === APARELHO E DATAS ===
  b.bold(true).line('APARELHO:').bold(false);
  b.bold(true).wrapped(`${order.deviceBrand || ''} ${order.deviceModel || ''}`.trim().toUpperCase(), cols).bold(false);
  b.pair('ENTRADA:', order.entryDate || formatDateTime(order.date));
  if (order.exitDate) {
    b.pair('SAIDA:', order.exitDate);
  }
  b.hr('-');

  // === CHECKLIST DE ENTRADA ===
  if (config.printChecklist) {
    const cleanChecklist = getCleanChecklist(order);
    if (cleanChecklist.length > 0) {
      b.bold(true).line('CHECKLIST DE ENTRADA:').bold(false);
      for (const item of cleanChecklist) {
        b.wrapped(`[!] ${item}`, cols);
      }
      b.hr('-');
    }
  }

  // === TESTES DE HARDWARE ===
  if (config.printDiagnostics) {
    const diag = extractOrderDiagnostics(order);
    const executed = diag?.tests
      ? Object.values(diag.tests).filter((t) => t.status === 'passed' || t.status === 'failed')
      : [];
    if (executed.length > 0) {
      b.bold(true).line('TESTES REALIZADOS:').bold(false);
      for (const t of executed) {
        b.pair(t.name, t.status === 'failed' ? 'OFF' : 'ON');
      }
      b.hr('-');
    }
  }

  // === DEFEITO INFORMADO ===
  b.bold(true).line('DEFEITO INFORMADO:').bold(false);
  b.wrapped(order.defect || 'Nenhum defeito detalhado', cols, '> ');

  // === REPARO REALIZADO ===
  if (order.repairDetails && (order.status === 'Concluído' || order.status === 'Entregue')) {
    b.hr('-');
    b.bold(true).line('REPARO REALIZADO:').bold(false);
    b.wrapped(order.repairDetails, cols, '> ');
  }

  // === TOTAL E PAGAMENTO ===
  b.hr('=');
  b.bold(true).size(1, 2);
  b.pair('TOTAL:', formatCurrency(order.total || 0), cols);
  b.size(1, 1).bold(false);

  if (order.paymentMethod) {
    const installSuffix =
      order.paymentInstallments && order.paymentInstallments > 1
        ? ` (${order.paymentInstallments}x)`
        : '';
    b.pair('PAGAMENTO:', `${order.paymentMethod.toUpperCase()}${installSuffix}`);
  }
  b.hr('=');

  // === QR CODE DE ACOMPANHAMENTO (RASTER GS v 0) ===
  if (config.printQrCode && qrCodeDataUrl) {
    const qrRaster = await imageDataUrlToEscPosRaster(qrCodeDataUrl, maxDots, 184, 170);
    if (qrRaster) {
      b.align('center');
      b.bold(true).line('ACOMPANHAMENTO ONLINE').bold(false);
      b.raster(qrRaster);
      b.wrapped('Aponte a camera para acompanhar status e fotos da O.S.', cols);
      b.align('left');
      b.hr('-');
    }
  }

  // === TERMO DE GARANTIA ===
  if (config.printWarranty && settings.pdfWarrantyText) {
    const cleanWarranty = sanitizeWarrantyText(settings.pdfWarrantyText);
    if (cleanWarranty) {
      b.bold(true).line('TERMO DE GARANTIA:').bold(false);
      b.font('B');
      b.wrapped(cleanWarranty, cols === 32 ? 42 : 64);
      b.font('A');
      b.hr('-');
    }
  }

  // === ASSINATURA ===
  b.align('center');
  let printedSig = false;
  if (config.printSignature && order.signature) {
    const sigRaster = await imageDataUrlToEscPosRaster(order.signature, maxDots, 240, 200);
    if (sigRaster) {
      b.raster(sigRaster);
      printedSig = true;
    }
  }
  if (!printedSig) {
    b.feed(2);
  }
  b.line('_'.repeat(Math.min(26, cols - 4)));
  b.bold(true).wrapped((order.customerName || 'ASSINATURA DO CLIENTE').toUpperCase(), cols).bold(false);
  b.line('CLIENTE / RESPONSAVEL');

  // === RODAPÉ ===
  b.hr('-');
  b.bold(true).line('OBRIGADO PELA PREFERENCIA!').bold(false);
  b.line(formatDateTime(new Date().toISOString()));
  if (settings.storeName) {
    b.wrapped(settings.storeName, cols);
  }

  b.align('left');
  b.feed(config.feedLinesAfter || 4);

  return b.toUint8Array();
}

export function buildPrinterTestPageEscPos(
  config: ThermalPrinterConfig,
  storeName?: string
): Uint8Array {
  const cols = config.paperWidthMm === 80 ? 48 : 32;
  const b = new EscPosBuffer(config.encoding, cols);

  b.init();
  b.align('center');
  b.bold(true).size(1, 2).line('TESTE DE IMPRESSAO').size(1, 1).bold(false);
  if (storeName) {
    b.wrapped(storeName.toUpperCase(), cols);
  }
  b.hr('=');
  b.align('left');
  b.pair('MODELO:', config.model);
  b.pair('DISPOSITIVO:', config.deviceName);
  b.pair('FIRMWARE:', config.firmwareVersion);
  b.pair('SERIAL:', config.serialNumber);
  b.pair('BOBINA:', `${config.paperWidthMm}mm (${cols} col)`);
  b.pair('CODIFICACAO:', config.encoding.toUpperCase());
  b.hr('-');
  b.bold(true).line('NEGRITO: OK').bold(false);
  b.line('ACENTOS: aeiou AEIOU çÇ ãÃ õÕ');
  b.line('EXEMPLO: Assistência Técnica O.S.');
  b.line('12345678901234567890123456789012'.slice(0, cols));
  b.hr('=');
  b.align('center');
  b.bold(true).line('IMPRESSORA PRONTA!').bold(false);
  b.line(formatDateTime(new Date().toISOString()));
  b.align('left');
  b.feed(config.feedLinesAfter || 4);

  return b.toUint8Array();
}

export function buildSaleReceiptEscPos(
  payload: SaleReceiptPayload,
  settings: AppSettings,
  config: ThermalPrinterConfig,
  options?: {
    mode?: SaleEscPosMode;
    copyLabel?: string;
  }
): Uint8Array {
  const mode: SaleEscPosMode = options?.mode || 'full';
  const copyLabel = options?.copyLabel?.trim();
  const cols = config.paperWidthMm === 80 ? 48 : 32;
  const b = new EscPosBuffer(config.encoding, cols);

  b.init();

  // === CABEÇALHO DA LOJA ===
  b.align('center');
  b.bold(true).size(1, 2);
  b.wrapped((settings.storeTradeName || settings.storeName || 'LOJA').toUpperCase(), cols);
  b.size(1, 1).bold(false);

  if (settings.storeCnpj) {
    b.wrapped(`CNPJ: ${settings.storeCnpj}`, cols);
  }
  if (settings.storeStateRegistration) {
    b.wrapped(`IE: ${settings.storeStateRegistration}`, cols);
  }
  if (settings.storeAddress) {
    b.wrapped(settings.storeAddress, cols);
  }
  if (settings.storePhone) {
    b.bold(true).wrapped(`TEL: ${settings.storePhone}`, cols).bold(false);
  }

  // === TÍTULO DO DOCUMENTO ===
  b.hr('=');
  const title =
    mode === 'payment'
      ? 'COMPROVANTE DE PAGAMENTO'
      : mode === 'summary'
      ? 'RESUMO DA VENDA'
      : payload.fiscalNote
      ? `CUPOM VENDA NFC-e ${payload.fiscalNote.number}`
      : 'CUPOM DE VENDA';
  b.bold(true).wrapped(title, cols).bold(false);

  if (copyLabel) {
    b.bold(true).line(`*** ${copyLabel.toUpperCase()} ***`).bold(false);
  }
  if (payload.fiscalNote) {
    b.line(`Serie ${payload.fiscalNote.series} - Doc. Auxiliar`);
  } else {
    b.line('DOCUMENTO NAO FISCAL');
  }
  b.hr('=');

  // === METADADOS DA VENDA ===
  b.align('left');
  b.bold(true).pair('CUPOM:', `#${payload.transactionId || '---'}`).bold(false);
  b.pair('DATA:', formatDateTime(payload.saleDate || new Date().toISOString()));
  b.pair('VENDEDOR:', (payload.sellerName || 'SISTEMA').toUpperCase());
  if (payload.customerPhone && payload.customerPhone.replace(/\D/g, '').length >= 8) {
    b.pair('CLIENTE:', formatBrazilianPhoneMask(payload.customerPhone));
  }
  b.hr('-');

  const items = Array.isArray(payload.items) ? payload.items : [];
  const subtotal = items.reduce(
    (acc, item) => acc + getProductEffectivePrice(item.product) * item.quantity,
    0
  );
  const totalQty = items.reduce((acc, item) => acc + (Number(item.quantity) || 0), 0);
  const entries =
    payload.paymentEntries && payload.paymentEntries.length > 0
      ? payload.paymentEntries
      : [{ method: 'Dinheiro', amount: payload.totalAmount }];

  // === MODO COMPLETO (CUPOM DE VENDA / SEGUNDA VIA) ===
  if (mode === 'full') {
    b.bold(true).pair('ITEM / DESCRICAO', 'TOTAL').bold(false);
    b.hr('-');
    items.forEach((item, index) => {
      const effPrice = getProductEffectivePrice(item.product);
      const lineTotal = effPrice * item.quantity;
      const itemLabel = `${String(index + 1).padStart(3, '0')} ${(item.product?.name || 'Produto').toUpperCase()}`;
      b.bold(true).wrapped(itemLabel, cols).bold(false);
      b.pair(`  ${item.quantity}x ${formatCurrency(effPrice)}`, formatCurrency(lineTotal));
    });
    b.hr('-');
    b.pair('SUBTOTAL:', formatCurrency(subtotal));
    if (payload.discount > 0) {
      b.pair('DESCONTO:', `-${formatCurrency(payload.discount)}`);
    }
    if (payload.surcharge > 0) {
      b.pair('ACRESCIMO:', `+${formatCurrency(payload.surcharge)}`);
    }
    b.hr('=');
    b.bold(true).size(1, 2);
    b.pair('TOTAL:', formatCurrency(payload.totalAmount || 0), cols);
    b.size(1, 1).bold(false);
    b.hr('=');
  }

  // === MODO RESUMO DA VENDA ===
  if (mode === 'summary') {
    b.bold(true).pair('ITENS NA VENDA:', `${items.length} (${totalQty} un)`).bold(false);
    items.forEach((item) => {
      const effPrice = getProductEffectivePrice(item.product);
      b.pair(`${item.quantity}x ${(item.product?.name || 'Item').slice(0, cols - 12)}`, formatCurrency(effPrice * item.quantity));
    });
    b.hr('-');
    if (payload.discount > 0) {
      b.pair('DESCONTO:', `-${formatCurrency(payload.discount)}`);
    }
    if (payload.surcharge > 0) {
      b.pair('ACRESCIMO:', `+${formatCurrency(payload.surcharge)}`);
    }
    b.hr('=');
    b.bold(true).size(1, 2);
    b.pair('TOTAL:', formatCurrency(payload.totalAmount || 0), cols);
    b.size(1, 1).bold(false);
    b.hr('=');
  }

  // === MODO COMPROVANTE DE PAGAMENTO ===
  if (mode === 'payment') {
    b.pair('QTD. ITENS:', `${totalQty} un`);
    b.pair('SUBTOTAL:', formatCurrency(subtotal));
    if (payload.discount > 0) {
      b.pair('DESCONTO:', `-${formatCurrency(payload.discount)}`);
    }
    if (payload.surcharge > 0) {
      b.pair('ACRESCIMO:', `+${formatCurrency(payload.surcharge)}`);
    }
    b.hr('=');
    b.bold(true).size(1, 2);
    b.pair('VALOR PAGO:', formatCurrency(payload.totalAmount || 0), cols);
    b.size(1, 1).bold(false);
    b.hr('=');
  }

  // === DETALHES DE PAGAMENTO (TODOS OS MODOS) ===
  b.bold(true).line('FORMA DE PAGAMENTO:').bold(false);
  for (const entry of entries) {
    const label =
      entry.method === 'Cartão' && entry.installments && entry.installments > 1
        ? `CARTAO (${entry.installments}x)`
        : String(entry.method || 'OUTROS').toUpperCase();
    b.pair(label, formatCurrency(entry.amount || 0));
    if (mode === 'payment' && entry.method === 'Cartão' && entry.installments && entry.installments > 1) {
      b.line(`  ${entry.installments}x de ${formatCurrency((entry.amount || 0) / entry.installments)}`);
    }
  }

  if (payload.change > 0) {
    const totalReceived = entries.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    b.pair('VALOR RECEBIDO:', formatCurrency(totalReceived));
    b.bold(true).pair('TROCO:', formatCurrency(payload.change)).bold(false);
  }

  if (payload.fiscalNote?.accessKey) {
    b.hr('-');
    b.bold(true).line('CHAVE NFC-e:').bold(false);
    b.font('B');
    b.wrapped(payload.fiscalNote.accessKey, cols === 32 ? 42 : 64);
    b.font('A');
  }

  if (payload.notes && payload.notes.trim()) {
    b.hr('-');
    b.bold(true).line('OBSERVACOES:').bold(false);
    b.wrapped(payload.notes.trim(), cols);
  }

  // === RODAPÉ ===
  b.hr('-');
  b.align('center');
  b.bold(true).line('OBRIGADO PELA PREFERENCIA!').bold(false);
  b.line('VOLTE SEMPRE!');
  b.align('left');
  b.feed(config.feedLinesAfter || 4);

  return b.toUint8Array();
}

