import { AppSettings, NfceNfeItem, Product } from '../types';
import { formatCurrency, formatDateTime, getProductEffectivePrice } from '../utils';
import { db, SaleReceiptRecord } from './localDb';

export interface SaleReceiptCartItem {
  product: Product;
  quantity: number;
}

export interface SaleReceiptPaymentEntry {
  method: 'Dinheiro' | 'Cartão' | 'PIX' | string;
  amount: number;
  installments?: number;
}

export interface SaleReceiptPayload {
  tenantId: string;
  transactionId: string;
  saleDate: string;
  sellerName: string;
  items: SaleReceiptCartItem[];
  totalAmount: number;
  discount: number;
  surcharge: number;
  change: number;
  paymentEntries: SaleReceiptPaymentEntry[];
  notes?: string;
  customerPhone?: string;
  fiscalNote?: NfceNfeItem | null;
}

export interface GeneratedSaleReceiptImage {
  dataUrl: string;
  blob: Blob;
  file: File;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export function normalizeSaleWhatsAppNumber(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  const withoutZero = digits.replace(/^0+/, '');
  if (withoutZero.length <= 11 && !withoutZero.startsWith('55')) {
    return `55${withoutZero}`;
  }
  return withoutZero;
}

export function formatBrazilianPhoneMask(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = String(text || '').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let currentLine = '';
    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(testLine).width > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) lines.push(currentLine);
  }

  return lines;
}

/**
 * Gera uma imagem leve em WebP (com fallback automático para PNG apenas se o navegador não suportar WebP)
 * representando o comprovante da venda.
 */
export async function generateSaleReceiptWebP(
  payload: SaleReceiptPayload,
  settings: AppSettings
): Promise<GeneratedSaleReceiptImage> {
  const width = 520;
  const paddingX = 28;
  const contentWidth = width - paddingX * 2;
  const maxHeight = 3200;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = maxHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível inicializar o canvas para gerar o comprovante.');
  }

  // Fundo estilo cupom claro limpo
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, maxHeight);

  let y = 30;
  const storeName = (settings?.storeName || 'LOJA').toUpperCase();

  // Cabeçalho da loja
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px sans-serif';
  const storeNameLines = wrapTextLines(ctx, storeName, contentWidth);
  for (const line of storeNameLines) {
    ctx.fillText(line, width / 2, y);
    y += 24;
  }

  ctx.fillStyle = '#475569';
  ctx.font = '13px sans-serif';
  if (settings?.storeCnpj) {
    ctx.fillText(`CNPJ: ${settings.storeCnpj}`, width / 2, y);
    y += 18;
  }
  if (settings?.storeStateRegistration) {
    ctx.fillText(`IE: ${settings.storeStateRegistration}`, width / 2, y);
    y += 18;
  }
  if (settings?.storeAddress) {
    const addrLines = wrapTextLines(ctx, settings.storeAddress, contentWidth);
    for (const line of addrLines) {
      ctx.fillText(line, width / 2, y);
      y += 17;
    }
  }
  if (settings?.storePhone) {
    ctx.fillText(`Tel: ${settings.storePhone}`, width / 2, y);
    y += 18;
  }

  y += 6;
  // Linha divisória superior
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(paddingX, y, contentWidth, 2);
  y += 20;

  // Título do documento
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(
    payload.fiscalNote ? `COMPROVANTE DE VENDA • NFC-e Nº ${payload.fiscalNote.number}` : 'CUPOM DE VENDA',
    width / 2,
    y
  );
  y += 18;

  ctx.font = '11px sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.fillText(
    payload.fiscalNote ? `Série ${payload.fiscalNote.series} • Documento Auxiliar` : 'Comprovante de Compra / Não Fiscal',
    width / 2,
    y
  );
  y += 12;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(paddingX, y, contentWidth, 2);
  y += 22;

  // Metadados da venda
  const drawMetaRow = (label: string, value: string) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(label, paddingX, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(value, width - paddingX, y);
    y += 18;
  };

  drawMetaRow('CUPOM / PEDIDO:', `#${payload.transactionId || '---'}`);
  drawMetaRow('DATA / HORA:', formatDateTime(payload.saleDate || new Date().toISOString()));
  drawMetaRow('VENDEDOR:', (payload.sellerName || 'SISTEMA').toUpperCase().slice(0, 26));
  if (payload.customerPhone && payload.customerPhone.replace(/\D/g, '').length >= 8) {
    drawMetaRow('WHATSAPP CLIENTE:', formatBrazilianPhoneMask(payload.customerPhone));
  }

  y += 4;
  // Separador tracejado
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(paddingX, y);
  ctx.lineTo(width - paddingX, y);
  ctx.stroke();
  ctx.restore();
  y += 20;

  // Cabeçalho dos itens
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('DESCRIÇÃO', paddingX, y);
  ctx.textAlign = 'right';
  ctx.fillText('TOTAL', width - paddingX, y);
  y += 16;

  // Lista de itens
  const subtotal = payload.items.reduce(
    (acc, item) => acc + getProductEffectivePrice(item.product) * item.quantity,
    0
  );

  payload.items.forEach((item, index) => {
    const effPrice = getProductEffectivePrice(item.product);
    const lineTotal = effPrice * item.quantity;
    const itemTitle = `${String(index + 1).padStart(3, '0')} - ${(item.product?.name || 'Produto').toUpperCase()}`;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px sans-serif';
    const titleLines = wrapTextLines(ctx, itemTitle, contentWidth - 10);
    for (const line of titleLines) {
      ctx.fillText(line, paddingX, y);
      y += 16;
    }

    ctx.font = '12px monospace';
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'left';
    ctx.fillText(`${item.quantity} UN x ${formatCurrency(effPrice)}`, paddingX + 8, y);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(formatCurrency(lineTotal), width - paddingX, y);
    y += 20;
  });

  // Separador tracejado
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(paddingX, y);
  ctx.lineTo(width - paddingX, y);
  ctx.stroke();
  ctx.restore();
  y += 20;

  // Totais
  const drawSummaryRow = (label: string, val: string, color = '#0f172a', bold = false) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = color;
    ctx.font = `${bold ? 'bold ' : ''}13px monospace`;
    ctx.fillText(label, paddingX, y);

    ctx.textAlign = 'right';
    ctx.fillText(val, width - paddingX, y);
    y += 19;
  };

  drawSummaryRow('SUBTOTAL:', formatCurrency(subtotal), '#334155');
  if (payload.discount > 0) {
    drawSummaryRow('DESCONTO:', `-${formatCurrency(payload.discount)}`, '#dc2626');
  }
  if (payload.surcharge > 0) {
    drawSummaryRow('ACRÉSCIMO:', `+${formatCurrency(payload.surcharge)}`, '#059669');
  }

  y += 4;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(paddingX, y - 8, contentWidth, 1.5);
  y += 12;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('TOTAL:', paddingX, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#059669';
  ctx.fillText(formatCurrency(payload.totalAmount), width - paddingX, y);
  y += 22;

  // Separador tracejado pagamento
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(paddingX, y);
  ctx.lineTo(width - paddingX, y);
  ctx.stroke();
  ctx.restore();
  y += 18;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('FORMA DE PAGAMENTO:', paddingX, y);
  y += 18;

  const entries = payload.paymentEntries?.length
    ? payload.paymentEntries
    : [{ method: 'Dinheiro', amount: payload.totalAmount }];

  for (const entry of entries) {
    const label =
      entry.method === 'Cartão' && entry.installments && entry.installments > 1
        ? `CARTÃO (${entry.installments}x de ${formatCurrency(entry.amount / entry.installments)})`
        : String(entry.method || 'OUTROS').toUpperCase();
    drawSummaryRow(label, formatCurrency(entry.amount), '#0f172a', false);
  }

  if (payload.change > 0) {
    const totalReceived = entries.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    drawSummaryRow('VALOR RECEBIDO:', formatCurrency(totalReceived), '#475569');
    drawSummaryRow('TROCO:', formatCurrency(payload.change), '#0f172a', true);
  }

  if (payload.fiscalNote?.accessKey) {
    y += 4;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('CHAVE DE ACESSO NFC-e:', paddingX, y);
    y += 15;
    ctx.fillStyle = '#0f172a';
    ctx.font = '11px monospace';
    const keyLines = wrapTextLines(ctx, payload.fiscalNote.accessKey, contentWidth);
    for (const line of keyLines) {
      ctx.fillText(line, paddingX, y);
      y += 14;
    }
  }

  if (payload.notes && payload.notes.trim()) {
    y += 6;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('OBSERVAÇÕES:', paddingX, y);
    y += 15;
    ctx.fillStyle = '#1e293b';
    ctx.font = '12px sans-serif';
    const noteLines = wrapTextLines(ctx, payload.notes.trim(), contentWidth);
    for (const line of noteLines) {
      ctx.fillText(line, paddingX, y);
      y += 16;
    }
  }

  y += 16;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('OBRIGADO PELA PREFERÊNCIA!', width / 2, y);
  y += 16;
  ctx.fillStyle = '#64748b';
  ctx.font = '11px sans-serif';
  ctx.fillText('VOLTE SEMPRE!', width / 2, y);
  y += 28;

  // Recorta exatamente na altura usada
  const finalHeight = Math.min(maxHeight, y);
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = width;
  finalCanvas.height = finalHeight;
  const finalCtx = finalCanvas.getContext('2d');
  if (!finalCtx) {
    throw new Error('Não foi possível finalizar o canvas do comprovante.');
  }
  finalCtx.drawImage(canvas, 0, 0, width, finalHeight, 0, 0, width, finalHeight);

  // Tenta gerar em WebP leve (qualidade 0.78 -> tipicamente 15KB a 40KB). Fallback para PNG se não suportado.
  const webpDataUrl = finalCanvas.toDataURL('image/webp', 0.78);
  const supportsWebp = webpDataUrl.startsWith('data:image/webp');
  const mimeType = supportsWebp ? 'image/webp' : 'image/png';
  const ext = supportsWebp ? 'webp' : 'png';
  const dataUrl = supportsWebp ? webpDataUrl : finalCanvas.toDataURL('image/png');

  const blob: Blob = await new Promise((resolve, reject) => {
    finalCanvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Erro ao gerar arquivo do comprovante.'));
      },
      mimeType,
      supportsWebp ? 0.78 : undefined
    );
  });

  const safeTxId = (payload.transactionId || String(Date.now())).replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `comprovante_venda_${safeTxId}.${ext}`;
  const file = new File([blob], fileName, { type: mimeType });

  return {
    dataUrl,
    blob,
    file,
    fileName,
    mimeType,
    sizeBytes: blob.size,
  };
}

/**
 * Salva automaticamente o comprovante leve (.webp/.png) no armazenamento local (IndexedDB).
 */
export async function saveSaleReceiptToStorage(
  payload: SaleReceiptPayload,
  image: GeneratedSaleReceiptImage
): Promise<SaleReceiptRecord> {
  const id = `${payload.tenantId || 'local'}_${payload.transactionId || Date.now()}`;
  const record: SaleReceiptRecord = {
    id,
    tenantId: payload.tenantId || 'local',
    transactionId: payload.transactionId,
    customerPhone: payload.customerPhone || undefined,
    fileName: image.fileName,
    mimeType: image.mimeType,
    sizeBytes: image.sizeBytes,
    dataUrl: image.dataUrl,
    totalAmount: payload.totalAmount,
    saleDate: payload.saleDate,
    createdAt: new Date().toISOString(),
  };

  try {
    await db.saleReceipts.put(record);
    // Mantém armazenamento enxuto (últimos 200 comprovantes por loja)
    const allForTenant = await db.saleReceipts
      .where('tenantId')
      .equals(record.tenantId)
      .toArray();
    if (allForTenant.length > 200) {
      const sortedOld = allForTenant
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        .slice(0, allForTenant.length - 200);
      await db.saleReceipts.bulkDelete(sortedOld.map((r) => r.id));
    }
  } catch (err) {
    console.warn('Aviso ao salvar comprovante no IndexedDB:', err);
  }

  return record;
}

export function triggerReceiptDownload(image: GeneratedSaleReceiptImage): void {
  const url = URL.createObjectURL(image.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = image.fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function copyReceiptToClipboard(image: GeneratedSaleReceiptImage): Promise<boolean> {
  try {
    if (!navigator.clipboard || !(window as any).ClipboardItem) return false;
    // ClipboardItem padronizado exige image/png na maioria dos navegadores desktop
    const pngBlob = await new Promise<Blob | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx?.drawImage(img, 0, 0);
        c.toBlob(resolve, 'image/png');
      };
      img.onerror = () => resolve(null);
      img.src = image.dataUrl;
    });
    if (!pngBlob) return false;
    await navigator.clipboard.write([new (window as any).ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

export function buildSaleWhatsAppText(payload: SaleReceiptPayload, settings: AppSettings): string {
  const storeName = (settings?.storeName || 'Nossa Loja').toUpperCase();
  const itemsLines = payload.items.map((item, idx) => {
    const eff = getProductEffectivePrice(item.product);
    return `• ${item.quantity}x ${item.product.name} (${formatCurrency(eff * item.quantity)})`;
  });

  const paymentSummary = payload.paymentEntries
    ?.map((p) =>
      p.method === 'Cartão' && p.installments && p.installments > 1
        ? `${p.method} (${p.installments}x)`
        : p.method
    )
    .join(', ') || 'Dinheiro';

  const lines: string[] = [
    `*${storeName}* 🧾`,
    `*COMPROVANTE DE VENDA #${payload.transactionId}*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📅 *Data:* ${formatDateTime(payload.saleDate)}`,
    `👤 *Vendedor:* ${payload.sellerName || 'Sistema'}`,
  ];

  if (payload.fiscalNote) {
    lines.push(`📄 *NFC-e:* Nº ${payload.fiscalNote.number} (Série ${payload.fiscalNote.series})`);
  }

  lines.push(
    ``,
    `🛍️ *ITENS:*`,
    ...itemsLines,
    ``,
    `💳 *Pagamento:* ${paymentSummary}`
  );

  if (payload.discount > 0) {
    lines.push(`🏷️ *Desconto:* -${formatCurrency(payload.discount)}`);
  }
  lines.push(`💰 *TOTAL PAGO:* ${formatCurrency(payload.totalAmount)}`);

  if (payload.change > 0) {
    lines.push(`💵 *Troco:* ${formatCurrency(payload.change)}`);
  }

  if (payload.notes?.trim()) {
    lines.push(`📝 *Obs:* ${payload.notes.trim()}`);
  }

  if (payload.fiscalNote?.accessKey) {
    lines.push(`🔑 *Chave:* ${payload.fiscalNote.accessKey}`);
  }

  lines.push(
    ``,
    `📎 _O comprovante em imagem foi gerado e salvo._`,
    `Agradecemos pela preferência! 🤝`
  );

  return lines.join('\n');
}

export async function shareSaleReceiptNativeFile(
  image: GeneratedSaleReceiptImage,
  text?: string
): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof File === 'undefined') {
      return false;
    }
    const file = new File([image.blob], image.fileName, { type: image.mimeType });
    const shareData: ShareData = {
      files: [file],
      title: 'Comprovante de Venda',
      text: text || 'Segue o comprovante da sua compra.'
    };
    if (typeof navigator.canShare === 'function' && !navigator.canShare(shareData)) {
      return false;
    }
    await navigator.share(shareData);
    return true;
  } catch {
    return false;
  }
}

export async function downloadSaveAndShareSaleReceipt(
  payload: SaleReceiptPayload,
  settings: AppSettings,
  whatsappPhone: string
): Promise<{
  image: GeneratedSaleReceiptImage;
  copiedToClipboard: boolean;
  usedAndroidBridge: boolean;
  waUrl: string;
}> {
  const image = await generateSaleReceiptWebP(payload, settings);

  // 1. Salva automaticamente no armazenamento local (IndexedDB)
  await saveSaleReceiptToStorage(payload, image);

  // 2. Copia imagem para a área de transferência (Ctrl+V rápido no WhatsApp Web/Desktop)
  const copiedToClipboard = await copyReceiptToClipboard(image);

  const normalizedPhone = normalizeSaleWhatsAppNumber(whatsappPhone);
  const text = buildSaleWhatsAppText(payload, settings);
  const waUrl = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;

  // 3. Baixa no PC ou Celular
  const androidBridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
  if (androidBridge?.shareFile) {
    // No APK Android, salva em Downloads e abre o compartilhamento nativo com o arquivo anexado
    const base64 = image.dataUrl.split(',')[1] || '';
    androidBridge.shareFile(base64, image.fileName, image.mimeType);
    return {
      image,
      copiedToClipboard,
      usedAndroidBridge: true,
      waUrl,
    };
  }

  // Navegador PC, Electron e Celular (Web)
  triggerReceiptDownload(image);

  // 4. Abre a conversa no WhatsApp do cliente informado
  try {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  } catch {}

  return {
    image,
    copiedToClipboard,
    usedAndroidBridge: false,
    waUrl,
  };
}
